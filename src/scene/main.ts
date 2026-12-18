// Builds the world and runs the render loop. The page tells it where the reader is (s along
// the river) and gets told when something in the world is clicked.

import {
  AgXToneMapping,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2, Vector3, Frustum, Matrix4,
  WebGLRenderer, TextureLoader,
  InstancedMesh, PCFSoftShadowMap, Group, Mesh, Texture, Material, WebGLRenderTarget, HalfFloatType, BufferGeometry, BufferAttribute,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { createAtmosphere, sampleAtmosphere } from "./atmosphere";
import { CameraRig } from "./camera";
import { FrameClock } from "./frameClock";
import { GlowField } from "./glow";
import { createIBL } from "./ibl";
import { Landmarks, lighthouseV, registerZones, type PickType, type SceneData } from "./landmarks";
import { smoothstep } from "./math";
import { Particles } from "./particles";
import { disposeSharedScanTextures, ensureScanTextures } from "./scanPack";
import { createSky, updateSky } from "./sky";
import { textureTerrain, terrainJobs, createTerrainMaterial, type Quality } from "./terrain";
import { S_MIN, terrainZones, frameAt, waterLevel } from "./river";
import { fontsReady } from "./textures";
import { type ForestMaps, buildVegetation, makeGrove, groveDetail, breeze } from "./vegetation";
import { initWasmAssets } from "./wasmAssets";
import { waterRange, buildRiver, buildSea, createWaterMaterial, updateWaterMaterial, WaterLights } from "./water";

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  data: SceneData;
  getTargetS: () => number;
  onPick: (type: PickType, id: string) => void;
  onProgress?: (p: number) => void;
}

export interface SceneHandle {
  jump(s: number): void;
  dispose(): void;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

const FilmicGradeShader = {
  uniforms: {
    tDiffuse: { value: null as Texture | null },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = max(texel.rgb, vec3(0.0));
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float sLuma = pow(max(luma, 0.0001), 1.0 / 2.2);
      col = max(mix(vec3(luma), col, 1.06), vec3(0.0));
      col *= mix(vec3(0.95, 0.99, 1.05), vec3(1.04, 1.01, 0.96), smoothstep(0.18, 0.82, sLuma));
      col *= mix(0.97, 1.05, smoothstep(0.12, 0.72, sLuma));
      vec2 d = vUv - 0.5;
      col *= 1.0 - dot(d, d) * 0.20;
      float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 13.7) * 137.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += n * 0.008 * max(luma, 0.02);
      gl_FragColor = vec4(max(col, vec3(0.0)), texel.a);
    }
  `,
};

export function detectQuality(): Quality {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const small = Math.min(screen.width, screen.height) < 700;
  const cores = navigator.hardwareConcurrency || 4;
  return coarse || small || cores <= 4 ? "low" : "high";
}

export async function startScene(opts: SceneOptions): Promise<SceneHandle> {
  const { canvas, data } = opts;
  const quality = detectQuality();
  const mobile = quality === "low";
  const floor = mobile ? 0 : 1;
  let tier = mobile ? 1 : window.devicePixelRatio > 1.5 ? 3 : 2;
  try {
    const saved = sessionStorage.getItem("river-quality-v3");
    if (saved && /^[0-3]$/.test(saved)) tier = Math.max(floor, Math.min(tier, Number(saved)));
  } catch { /* storage may be blocked */ }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const progress = (p: number) => opts.onProgress?.(p);

  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "default" });
  const limit = (inMotion: boolean) => {
    void inMotion;
    const pixels = [580000, 1296000, 1950000, 2900000][tier];
    return Math.min(window.devicePixelRatio || 1, [1, 1, 1.25, 1.5][tier],
      Math.sqrt(pixels / Math.max(1, innerWidth * innerHeight)));
  };
  let dpr = limit(false);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new Scene();
  scene.fog = new Fog(0xffffff, 60, 900);
  const camera = new PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 7000);

  const fonts = fontsReady();
  await initWasmAssets();
  registerZones(data);
  const ground = new Group();
  scene.add(ground);
  const terrainMaterial = createTerrainMaterial();
  const terrain = terrainJobs(terrainMaterial, quality);
  const queue: { s: number; build: () => Mesh | Group }[] = [...terrain];
  let worker: Worker | undefined;
  let workerTimeout = 0;
  const groves: [number,number][] = [];
  const pending = new Set<number>();
  const stopWorker = () => {
    clearTimeout(workerTimeout);
    worker?.terminate();
    worker = undefined;
    pending.clear();
  };
  const startWorker = () => {
    if (typeof Worker === "undefined") return;
    const centers = queue.map(j => j.s).reverse();
    // A failed worker leaves every unfinished job available for local execution.
    if (!centers.length) return;
    try {
      worker = new Worker(new URL("./terrain.worker.ts", import.meta.url), { type: "module" });
      centers.forEach(s => pending.add(s));
      worker.onerror = stopWorker;
      worker.onmessage = ({ data }) => {
        if (!data) return stopWorker();
        const { s, arrays } = data;
        if (!pending.delete(s)) return;
        const index = queue.findIndex(j => j.s === s);
        if (index < 0) return;
        if (data.grove) {
          queue.splice(index, 1);
          ground.add(makeGrove(data.grove,s));
          invalid = true;
          return;
        }
        const g = new BufferGeometry();
        for (const [i, name] of ["position", "color", "normal"].entries()) {
          g.setAttribute(name, new BufferAttribute(arrays[i], 3));
        }
        g.setIndex(new BufferAttribute(arrays[3], 1));
        g.setAttribute("aBiome",new BufferAttribute(arrays[4],3));
        g.computeBoundingSphere();
        const mesh = new Mesh(g, terrainMaterial);
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        mesh.userData.s = s;
        queue.splice(index, 1);
        ground.add(mesh);
        invalid = true;
      };
      workerTimeout = window.setTimeout(stopWorker, 12000);
      worker.postMessage({ centers, groves, quality, zones: terrainZones() });
    } catch {
      stopWorker();
    }
  };
  for (let start = S_MIN + 30; start < 2880; start += 420) {
    const end = Math.min(2880, start + 420);
    groves.push([start,end]);
    queue.push({ s: (start + end) / 2, build: () => buildVegetation(quality, start, end) });
  }
  function prepare(s: number, initial = false) {
    queue.sort((a, b) => Math.abs(b.s - s) - Math.abs(a.s - s));
    const until = performance.now() + 4;
    for (let i = queue.length - 1; i >= 0; i--) {
      const job = queue[i];
      const distance = Math.abs(job.s - s);
      if (initial && distance > 620) break;
      if (!initial && distance > 540 && performance.now() >= until) break;
      if (pending.has(job.s) && distance > 540) continue;
      pending.delete(job.s);
      queue.splice(i, 1);
      ground.add(job.build());
    }
  }
  progress(0.1);
  await nextFrame();
  const water = createWaterMaterial();
  const river = buildRiver(water, quality);
  scene.add(river);
  const sea = buildSea(water,quality);
  const shore = frameAt(2735);
  water.uniforms.uShore.value.set(shore.x+shore.rx*(lighthouseV()+6),shore.z+shore.rz*(lighthouseV()+6));
  scene.add(sea);
  prepare(opts.getTargetS(), true);
  await fonts;
  progress(0.75);
  await nextFrame();

  const glow = new GlowField(1200);
  const lights = new WaterLights();
  let invalid = true;
  const invalidate = () => { invalid = true; };
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const applyAniso = (t?: Texture) => {
    if (!t || t.anisotropy === maxAniso) return;
    t.anisotropy = maxAniso;
    if (t.image) t.needsUpdate = true;
  };
  const maps: ForestMaps = {};
  const { ground: soil, pbr: soilPbr } = textureTerrain(terrainMaterial, () => {
    applyAniso(soil);
    applyAniso(soilPbr);
    maps.ground = soil;
    invalidate();
  });
  applyAniso(soil);
  applyAniso(soilPbr);
  maps.ground = soil;
  const scanTex = ensureScanTextures(() => {
    applyAniso(scanTex.scans);
    applyAniso(scanTex.scansPbr);
    applyAniso(scanTex.leaves);
    maps.leaves = scanTex.leaves;
    invalidate();
  });
  applyAniso(scanTex.scans);
  applyAniso(scanTex.scansPbr);
  applyAniso(scanTex.leaves);
  maps.leaves = scanTex.leaves;
  const silhouettes = new TextureLoader().load("/media/river-silhouettes.webp", (t) => {
    t.colorSpace = SRGBColorSpace;
    applyAniso(t);
    maps.silhouettes = t;
    invalidate();
  });
  applyAniso(silhouettes);
  const landmarks = new Landmarks(data, glow, lights, quality, invalidate);
  scene.add(landmarks.group);
  landmarks.group.traverse(o => {
    if (o instanceof Mesh && !o.material.transparent && !(o instanceof InstancedMesh)) {
      o.layers.enable(1);
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  const reflection = new WebGLRenderTarget(1,1);
  const reflected = new PerspectiveCamera();
  reflected.layers.set(1);
  const aim = new Vector3();
  let reflectedAt = -Infinity, reflectedS = -Infinity;
  let waterSpeed = 0, oldS = opts.getTargetS();
  scene.add(glow.points);
  const particles = new Particles(quality);
  scene.add(particles.group);
  const sky = createSky();
  sky.layers.enable(1);
  scene.add(sky);

  const key = new DirectionalLight(0xffffff, 2);
  key.layers.enable(1);
  scene.add(key, key.target);
  // Only nearby casters enter the sun pass. Snap its origin to avoid crawl.
  renderer.shadowMap.enabled = !mobile && tier >= 1;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  key.shadow.mapSize.setScalar(tier >= 3 ? 2048 : 1024);
  Object.assign(key.shadow.camera, { left: -54, right: 54, top: 54, bottom: -54, near: 1, far: 850 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.08;
  key.shadow.bias = -0.00025;
  key.shadow.intensity = 0.86;
  let shadowS = -Infinity;
  const hemi = new HemisphereLight(0xffffff, 0x444444, 1);
  scene.add(hemi);
  hemi.layers.enable(1);
  const ibl = createIBL(renderer);
  progress(0.9);

  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;
  const canBloom = !mobile && renderer.extensions.has("EXT_color_buffer_float");
  const bloomRatio = () => dpr;
  const fitBloom = (w: number, h: number) => {
    if (!bloom) return;
    const bw = Math.max(1, Math.round(w * 0.5));
    const bh = Math.max(1, Math.round(h * 0.5));
    bloom.resolution.set(bw, bh);
    bloom.setSize(bw, bh);
  };
  function initBloom() {
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    const bw = Math.max(1, Math.round(innerWidth * 0.5));
    const bh = Math.max(1, Math.round(innerHeight * 0.5));
    bloom = new UnrealBloomPass(new Vector2(bw, bh), 0.22, 0.55, 0.92);
    composer.addPass(bloom);
    gradePass = new ShaderPass(FilmicGradeShader);
    composer.addPass(gradePass);
    composer.addPass(new OutputPass());
    composer.setPixelRatio(bloomRatio());
    composer.setSize(innerWidth, innerHeight);
    fitBloom(innerWidth, innerHeight);
  }

  const rig = new CameraRig(camera, landmarks.pois);
  const atmo = createAtmosphere();

  let moving = false;
  let prevW = 0;
  let prevH = 0;
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 68 : w / h < 1.2 ? 62 : 55;
    camera.updateProjectionMatrix();
    dpr = limit(moving);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    if (composer) {
      if (w === prevW && h === prevH) {
        composer.setPixelRatio(bloomRatio());
      } else {
        composer.setPixelRatio(bloomRatio());
        composer.setSize(w, h);
      }
      fitBloom(w, h);
    }
    prevW = w;
    prevH = h;
  };
  resize();
  window.addEventListener("resize", resize);

  // pointer: parallax and picking
  const ray = new Raycaster();
  const ndc = new Vector2();
  const pickTargets = landmarks.pickables.map((p) => p.object);
  let hoverDirty = false;
  let lastEvent: PointerEvent | null = null;
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse") rig.setPointer((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
    lastEvent = e;
    hoverDirty = true;
  };
  const pickAt = (x: number, y: number) => {
    ndc.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickTargets, false)[0];
    if (!hit || hit.distance > 260) return null;
    return landmarks.pickables.find((p) => p.object === hit.object) ?? null;
  };
  let downAt: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if (e.target === canvas) downAt = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    if (!downAt || e.target !== canvas) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 8) return;
    const p = pickAt(e.clientX, e.clientY);
    if (p) opts.onPick(p.type, p.id);
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", onDown, { passive: true });
  window.addEventListener("pointerup", onUp, { passive: true });

  // loop
  let raf = 0;
  let last = performance.now();
  let time = 0;
  let changed = -Infinity, previous = NaN, lastResize = -Infinity;
  let ready = false;
  const clock = new FrameClock();
  let lost = false;
  const onLoss = (event: Event) => {
    event.preventDefault();
    lost = true;
    clock.reset();
    landmarks.pauseAll();
    document.documentElement.classList.add("no-webgl");
  };
  const onRestore = () => {
    lost = false;
    invalid = true;
    last = performance.now();
    document.documentElement.classList.remove("no-webgl");
  };
  canvas.addEventListener("webglcontextlost", onLoss);
  canvas.addEventListener("webglcontextrestored", onRestore);
  const player = document.querySelector<HTMLDialogElement>("#player");
  const stats = new URLSearchParams(location.search).has("riverStats");
  const panel = stats ? document.createElement("div") : null;
  const observers: PerformanceObserver[] = [];
  const timings: number[] = [];
  const history: number[] = [];
  let peakCalls = 0;
  let tour: {fps:number; p95:number; peakCalls:number} | undefined;
  const benchmarking = stats && !reduced && new URLSearchParams(location.search).has("riverTour");
  let first = 0, lastReport = 0, lcp = 0, eventMax = 0, cls = 0, shiftStart = -Infinity, lastShift = -Infinity, shifts = 0;
  if (panel) {
    panel.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:99;padding:7px 10px;color:white;background:#081120df;font:11px/1.5 monospace;white-space:pre;pointer-events:none";
    panel.setAttribute("aria-hidden","true");
    document.body.append(panel);
    if (typeof PerformanceObserver !== "undefined") {
      for (const type of ["largest-contentful-paint","layout-shift","event"]) {
        if (!PerformanceObserver.supportedEntryTypes?.includes(type)) continue;
        const observer = new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            if (type==="largest-contentful-paint") lcp = entry.startTime;
            if (type==="event") eventMax = Math.max(eventMax,entry.duration);
            if (type==="layout-shift") {
              const shift = entry as PerformanceEntry & {hadRecentInput:boolean; value:number};
              if (shift.hadRecentInput) continue;
              if (entry.startTime-lastShift >= 1000 || entry.startTime-shiftStart >= 5000) {
                shifts=0;
                shiftStart=entry.startTime;
              }
              lastShift=entry.startTime;
              shifts+=shift.value;
              cls=Math.max(cls,shifts);
            }
          }
        });
        observer.observe({type,buffered:true});
        observers.push(observer);
      }
    }
  }
  renderer.info.autoReset = false;
  const buffer = new Vector2();
  window.addEventListener("resize", invalidate);
  let watching = false;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (lost) return;
    const target = opts.getTargetS();
    if (target !== previous || hoverDirty) changed = now;
    previous = target;
    const elapsed = now - last;
    const active = now - changed < 850 || Math.abs(target - rig.s) > 0.12 || (!reduced && time < 3.3);
    if (player?.open) {
      if (!watching) landmarks.pauseAll();
      clock.reset();
      watching = true;
      last = now;
      return;
    }
    if (watching) { watching = false; invalid = true; }
    const force = invalid || queue.length > 0;
    if (!force && reduced && !hoverDirty && Math.abs(target - rig.s) < 0.01) return;
    if (!clock.due(now, active, force)) return;
    invalid = false;
    if (!reduced && moving !== active && now - lastResize > 1000) {
      moving = active;
      if (Math.abs(dpr - limit(active)) > 0.08) resize();
      lastResize = now;
    }
    const dt = Math.max(0, Math.min(0.075, elapsed / 1000));
    last = now;
    if (!reduced) time += dt;
    renderer.info.reset();
    rig.update(target, dt, time, reduced);
    if (ready && queue.length) prepare(rig.s);
    // Fog hides the boundaries of these coarse visibility bands.
    breeze.value = time;
    for (let i = ground.children.length - 1; i >= 0; i--) {
      const chunk = ground.children[i];
      const center = chunk.userData.s ?? chunk.children[0]?.userData.s;
      const distance = Math.abs(center - rig.s);
      const show = distance < 1470;
      if (show) {
        if (chunk.userData.resident === false) {
          if (chunk.name === "vegetation" && chunk.userData.grove) {
            const rebuilt = makeGrove(chunk.userData.grove, center);
            ground.remove(chunk);
            ground.add(rebuilt);
            rebuilt.userData.resident = true;
            groveDetail(rebuilt, rig.s, tier, camera.position, maps);
            continue;
          }
          const job = terrain.find((j) => j.s === center);
          if (job) {
            const rebuilt = job.build();
            ground.remove(chunk);
            ground.add(rebuilt);
            rebuilt.userData.resident = true;
            continue;
          }
        }
        chunk.visible = true;
        chunk.userData.resident = true;
        if (chunk.name === "vegetation") groveDetail(chunk as Group,rig.s,tier,camera.position,maps);
      } else {
        chunk.visible = false;
        if (distance > 1670 && chunk.userData.resident) {
          // Release GPU buffers. CPU arrays are reusable on reverse navigation.
          chunk.userData.resident = false;
          chunk.traverse(o => {
            if (!(o instanceof Mesh)) return;
            o.geometry.dispose();
            o.userData.near?.dispose();
            o.userData.far?.dispose();
            if (o instanceof InstancedMesh) o.dispose();
            if (chunk.name === "vegetation" && o.material) {
              for (const m of [o.material].flat()) m.dispose();
            }
          });
        }
      }
    }
    sea.visible = rig.s > 1950;
    sampleAtmosphere(rig.s, atmo);

    const fog = scene.fog as Fog;
    fog.color.copy(atmo.fog);
    fog.near = atmo.fogNear;
    fog.far = atmo.fogFar;
    waterRange(river,rig.s,fog.far);
    renderer.toneMappingExposure = Math.max(1.02, Math.min(1.20, atmo.exposure * 1.02));
    key.color.copy(atmo.lightColor);
    key.intensity = atmo.lightI;
    const sun = !mobile && tier >= 1 && atmo.night < 0.64;
    const switched = key.castShadow !== sun;
    key.castShadow = sun;
    key.shadow.intensity = 0.86 * smoothstep(0.62, 0.28, atmo.night);
    if (sun && (switched || force || Math.abs(rig.s - shadowS) > 10)) {
      shadowS = rig.s;
      camera.getWorldDirection(aim).multiplyScalar(38).add(camera.position);
      const texel = 108 / key.shadow.mapSize.x;
      key.target.position.set(
        Math.round(aim.x / texel) * texel,
        Math.round(aim.y / texel) * texel,
        Math.round(aim.z / texel) * texel,
      );
      renderer.shadowMap.needsUpdate = true;
    }
    if (!sun) key.target.position.copy(camera.position);
    key.position.copy(key.target.position).addScaledVector(atmo.lightDir,400);
    hemi.color.copy(atmo.hemiSky);
    hemi.groundColor.copy(atmo.hemiGround);
    hemi.intensity = atmo.hemiI;
    ibl.update(scene, rig.s, atmo, hemi);

    updateSky(sky, atmo, camera.position, time);
    updateWaterMaterial(water, atmo, time);
    lights.update(water, camera.position, atmo.lamps, [1, 3, 5, 8][tier]);
    landmarks.update(time, camera.position, atmo, rig.s, !reduced && tier > 0);
    const bufferH = renderer.getDrawingBufferSize(buffer).y;
    const boat = frameAt(rig.s - 38);
    const u = water.uniforms;
    u.uBoat.value.set(camera.position.x,camera.position.z);
    u.uAxis.value.set(boat.tx,boat.tz);
    waterSpeed += (Math.min(1, Math.abs(rig.s-oldS)/Math.max(0.01,dt*28))-waterSpeed)*Math.min(1,dt*5);
    oldS = rig.s;
    u.uWake.value = reduced || rig.s < 110 || rig.s > 2690 ? 0 : waterSpeed;
    const mirror = !lost && tier >= 3 && !mobile && rig.s > 520;
    u.uReflect.value = mirror ? 1 : 0;
    if (mirror && (force || now - reflectedAt > 85 || Math.abs(reflectedS - rig.s) > 6)) {
      reflectedAt = now;
      reflectedS = rig.s;
      const plane = waterLevel(Math.min(2690,rig.s));
      const factor = 0.36;
      reflection.setSize(Math.max(1,Math.round(buffer.x*factor)),Math.max(1,Math.round(bufferH*factor)));
      reflected.position.copy(camera.position);
      reflected.position.y = 2*plane - camera.position.y;
      camera.getWorldDirection(aim);
      aim.y *= -1;
      reflected.lookAt(aim.add(reflected.position));
      reflected.projectionMatrix.copy(camera.projectionMatrix);
      reflected.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      reflected.updateMatrixWorld();
      u.uMirrorVP.value.multiplyMatrices(reflected.projectionMatrix,reflected.matrixWorldInverse);
      const redraw = renderer.shadowMap.needsUpdate;
      renderer.shadowMap.needsUpdate = false;
      const alpha = renderer.getClearAlpha();
      renderer.setClearAlpha(0);
      renderer.setRenderTarget(reflection);
      renderer.render(scene,reflected);
      renderer.setRenderTarget(null);
      renderer.setClearAlpha(alpha);
      renderer.shadowMap.needsUpdate = redraw;
      u.uMirror.value = reflection.texture;
    }
    glow.update(time, 0.35 + 0.75 * atmo.lamps, bufferH, camera.fov);
    particles.update(time, bufferH / 2 / Math.tan((camera.fov * Math.PI) / 360), atmo.lamps, rig.s);
    if (!composer && canBloom && tier >= 1) initBloom();
    if (composer && tier < 1) {
      composer.passes.forEach(p => p.dispose());
      composer.dispose();
      composer = null;
      bloom = null;
      gradePass = null;
    }
    if (bloom) bloom.strength = 0.22 + 0.14 * atmo.lamps + 0.08 * atmo.night;
    if (gradePass) gradePass.uniforms.uTime.value = reduced ? 0 : time;

    if (hoverDirty && lastEvent) {
      hoverDirty = false;
      const over = lastEvent.target === canvas && pickAt(lastEvent.clientX, lastEvent.clientY);
      canvas.style.cursor = over ? "pointer" : "";
    }

    if (composer && tier >= 1) {
      composer.render();
    } else renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      first = Math.round(performance.now());
      performance.mark("river:first-frame");
      startWorker();
      progress(1);
    }
    if (panel) {
      if (active && !force && !reduced && elapsed > 0) {
        timings.push(elapsed);
        if (benchmarking && now-first<61000) {
          history.push(elapsed);
          peakCalls = Math.max(peakCalls,renderer.info.render.calls);
        }
      }
      if (now-lastReport >= 750 || !lastReport || reduced) {
        lastReport = now;
        timings.sort((a,b)=>a-b);
        const fps = timings.length ? Math.round(1000*timings.length/timings.reduce((a,b)=>a+b,0)) : null;
        const p95 = timings.length ? Math.round(timings[Math.ceil(timings.length*.95)-1]) : null;
        if (history.length && now-first>=61000 && canvas.dataset.tour==="finished") {
          history.sort((a,b)=>a-b);
          tour = {
            fps:Math.round(1000*history.length/history.reduce((a,b)=>a+b,0)),
            p95:Math.round(history[Math.ceil(history.length*.95)-1]), peakCalls
          };
          history.length = 0;
        }
        timings.length = 0;
        const {render,memory} = renderer.info;
        const s = Math.round(rig.s);
        canvas.dataset.stats = JSON.stringify({fps,p95,tier,dpr,s,first,lcp,cls,eventMax,tour,...render,...memory});
        panel.textContent = [
          `s ${s} · Q${tier} · DPR ${dpr.toFixed(2)} · ${fps??"–"} fps · p95 ${p95??"–"} ms`,
          `${render.calls} calls · ${Math.round(render.triangles/1000)}k tri · ${memory.geometries} geo · ${memory.textures} tex`,
          `3D ${first} ms · LCP ${Math.round(lcp)||"–"} · CLS ${cls.toFixed(3)} · event max ${eventMax||"–"}`
        ].join("\n") + (tour ? `\nΣ ${tour.fps} fps · p95 ${tour.p95} ms · max ${tour.peakCalls} calls` : "");
      }
    }
    if (force || reduced || now - first < 2200) {
      clock.reset();
      return;
    }
    const fps = clock.sample(now, active);
    if (fps !== undefined) {
      const before = tier;
      tier = clock.nextTier(fps, tier, mobile ? 1 : 3, floor);
      if (tier !== before) {
        const shadowSize = tier >= 3 ? 2048 : 1024;
        if (key.shadow.mapSize.x !== shadowSize) {
          key.shadow.mapSize.setScalar(shadowSize);
          key.shadow.dispose();
          key.shadow.map = null;
          shadowS = -Infinity;
        }
        resize();
        if (tier >= 2) {
          try { sessionStorage.setItem("river-quality-v3", String(tier)); } catch { /* optional */ }
        }
      }
    }
  };

  const onVisibility = () => {
    if (document.hidden) {
      clock.reset();
      cancelAnimationFrame(raf);
      landmarks.pauseAll();
    } else {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  // dev only: lets a test read the camera from the console
  if (import.meta.env.DEV) (window as unknown as { __camera: PerspectiveCamera }).__camera = camera;

  rig.jump(opts.getTargetS());
  rig.update(rig.s, 0, 0, reduced);
  camera.updateMatrixWorld();
  // Compile just the initial frustum, under the static cover.
  if (renderer.extensions.has("KHR_parallel_shader_compile")) {
    const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const nearby = new Group();
    scene.traverseVisible(o => {
      if (o instanceof Mesh && frustum.intersectsObject(o)) nearby.children.push(o);
    });
    await renderer.compileAsync(nearby, camera, scene).catch(() => {});
    nearby.children.length = 0;
  }
  last = performance.now();
  frame(last);
  return {
    jump: (s: number) => rig.jump(s),
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", invalidate);
      canvas.removeEventListener("webglcontextlost", onLoss);
      canvas.removeEventListener("webglcontextrestored", onRestore);
      stopWorker();
      panel?.remove();
      observers.forEach(observer => observer.disconnect());
      landmarks.dispose();
      const materials = new Set<Material>();
      const textures = new Set<Texture>();
      scene.traverse(obj => {
        const mesh = obj as Mesh;
        mesh.geometry?.dispose();
        mesh.userData.near?.dispose();
        mesh.userData.far?.dispose();
        if ("isInstancedMesh" in obj && "dispose" in obj && typeof obj.dispose === "function") obj.dispose();
        if (mesh.material) for (const m of [mesh.material].flat()) materials.add(m);
      });
      for (const mat of materials) {
        for (const value of Object.values(mat)) if (value instanceof Texture) textures.add(value);
        mat.dispose();
      }
      for (const tex of textures) tex.dispose();
      water.uniforms.uRipples.value.dispose();
      composer?.passes.forEach(p => p.dispose());
      composer?.dispose();
      ibl.dispose();
      disposeSharedScanTextures();
      if (!textures.has(silhouettes)) silhouettes?.dispose();
      soil?.dispose();
      soilPbr?.dispose();
      reflection.dispose();
      key.shadow.dispose();
      renderer.dispose();
    },
  };
}
