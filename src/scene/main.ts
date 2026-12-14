// Builds the world and runs the render loop. The page tells it where the reader is (s along
// the river) and gets told when something in the world is clicked.

import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
  Group, Mesh, Texture, Material, WebGLRenderTarget, HalfFloatType, BufferGeometry, BufferAttribute,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { createAtmosphere, sampleAtmosphere } from "./atmosphere";
import { CameraRig } from "./camera";
import { GlowField } from "./glow";
import { Landmarks, registerZones, type PickType, type SceneData } from "./landmarks";
import { Particles } from "./particles";
import { createSky, updateSky } from "./sky";
import { terrainJobs, createTerrainMaterial, type Quality } from "./terrain";
import { S_MIN, terrainZones } from "./river";
import { fontsReady } from "./textures";
import { buildVegetation } from "./vegetation";
import { buildRiver, buildSea, createWaterMaterial, updateWaterMaterial, WaterLights } from "./water";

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
  let tier = mobile ? 1 : window.devicePixelRatio > 1.5 ? 3 : 2;
  try {
    const saved = sessionStorage.getItem("river-quality");
    if (saved && /^[0-3]$/.test(saved)) tier = Math.min(tier, Number(saved));
  } catch { /* storage may be blocked */ }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const progress = (p: number) => opts.onProgress?.(p);

  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "default" });
  const limit = (inMotion: boolean) => {
    const pixels = [440000, 820000, 1760000, 2900000][tier] * (inMotion ? 0.78 : 1);
    return Math.min(window.devicePixelRatio || 1, [1, 1.25, 1.5, 2][tier],
      Math.sqrt(pixels / Math.max(1, innerWidth * innerHeight)));
  };
  let dpr = limit(false);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;

  const scene = new Scene();
  scene.fog = new Fog(0xffffff, 60, 900);
  const camera = new PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 7000);

  const fonts = fontsReady();
  registerZones(data);
  const ground = new Group();
  scene.add(ground);
  const terrainMaterial = createTerrainMaterial();
  const terrain = terrainJobs(terrainMaterial, quality);
  const queue: { s: number; build: () => Mesh | Group }[] = [...terrain];
  let worker: Worker | undefined;
  let workerTimeout = 0;
  const pending = new Set<number>();
  const stopWorker = () => {
    clearTimeout(workerTimeout);
    worker?.terminate();
    worker = undefined;
    pending.clear();
  };
  const startWorker = () => {
    if (typeof Worker === "undefined") return;
    const centers = queue.filter(j => terrain.some(t => t === j)).map(j => j.s).reverse();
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
        const g = new BufferGeometry();
        for (const [i, name] of ["position", "color", "normal"].entries()) {
          g.setAttribute(name, new BufferAttribute(arrays[i], 3));
        }
        g.setIndex(new BufferAttribute(arrays[3], 1));
        g.computeBoundingSphere();
        const mesh = new Mesh(g, terrainMaterial);
        mesh.matrixAutoUpdate = false;
        mesh.userData.s = s;
        queue.splice(index, 1);
        ground.add(mesh);
        invalid = true;
      };
      workerTimeout = window.setTimeout(stopWorker, 5000);
      worker.postMessage({ centers, quality, zones: terrainZones() });
    } catch {
      stopWorker();
    }
  };
  for (let start = S_MIN + 30; start < 2880; start += 420) {
    const end = Math.min(2880, start + 420);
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
  scene.add(buildRiver(water, quality));
  const sea = buildSea(water);
  scene.add(sea);
  prepare(opts.getTargetS(), true);
  await fonts;
  progress(0.75);
  await nextFrame();

  const glow = new GlowField(1200);
  const lights = new WaterLights();
  const landmarks = new Landmarks(data, glow, lights, quality);
  scene.add(landmarks.group);
  scene.add(glow.points);
  const particles = new Particles(quality);
  scene.add(particles.group);
  const sky = createSky();
  scene.add(sky);

  const key = new DirectionalLight(0xffffff, 2);
  scene.add(key, key.target);
  const hemi = new HemisphereLight(0xffffff, 0x444444, 1);
  scene.add(hemi);
  progress(0.9);

  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  if (!mobile && tier >= 2 && renderer.capabilities.maxSamples >= 2 && renderer.extensions.has("EXT_color_buffer_float")) {
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 2 });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new Vector2(window.innerWidth, window.innerHeight), 0.5, 0.55, 0.86);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  const rig = new CameraRig(camera, landmarks.pois);
  const atmo = createAtmosphere();

  let moving = false;
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 68 : w / h < 1.2 ? 62 : 55;
    camera.updateProjectionMatrix();
    dpr = limit(moving);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer?.setSize(w, h);
    composer?.setPixelRatio(dpr);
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
  let sampleMs = 0, frames = 0, stable = 0, ready = false;
  let invalid = true;
  let lost = false;
  const onLoss = (event: Event) => {
    event.preventDefault();
    lost = true;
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
  renderer.info.autoReset = false;
  const buffer = new Vector2();
  const invalidate = () => { invalid = true; };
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
      watching = true;
      last = now;
      return;
    }
    if (watching) { watching = false; invalid = true; }
    if (!invalid && !queue.length) {
      if (reduced && !hoverDirty && Math.abs(target - rig.s) < 0.01) return;
      if (!active && elapsed < 1000 / 24 - 1) return;
    }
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
    for (const chunk of ground.children) {
      const center = chunk.userData.s ?? chunk.children[0]?.userData.s;
      chunk.visible = center == null || Math.abs(center - rig.s) < 1480;
    }
    sea.visible = rig.s > 1520;
    sampleAtmosphere(rig.s, atmo);

    const fog = scene.fog as Fog;
    fog.color.copy(atmo.fog);
    fog.near = atmo.fogNear;
    fog.far = atmo.fogFar;
    renderer.toneMappingExposure = atmo.exposure;
    key.color.copy(atmo.lightColor);
    key.intensity = atmo.lightI;
    key.position.copy(camera.position).addScaledVector(atmo.lightDir, 400);
    key.target.position.copy(camera.position);
    hemi.color.copy(atmo.hemiSky);
    hemi.groundColor.copy(atmo.hemiGround);
    hemi.intensity = atmo.hemiI;

    updateSky(sky, atmo, camera.position, time);
    updateWaterMaterial(water, atmo, time);
    lights.update(water, camera.position, atmo.lamps, [1, 3, 5, 8][tier]);
    landmarks.update(time, camera.position, atmo, rig.s, !reduced && tier > 0);
    const bufferH = renderer.getDrawingBufferSize(buffer).y;
    glow.update(time, 0.35 + 0.75 * atmo.lamps, bufferH, camera.fov);
    particles.update(time, bufferH / 2 / Math.tan((camera.fov * Math.PI) / 360), atmo.lamps, rig.s);
    if (bloom) bloom.strength = 0.42 + 0.35 * atmo.night;

    if (hoverDirty && lastEvent) {
      hoverDirty = false;
      const over = lastEvent.target === canvas && pickAt(lastEvent.clientX, lastEvent.clientY);
      canvas.style.cursor = over ? "pointer" : "";
    }

    if (composer && tier >= 2 && atmo.lamps > 0.04) {
      if (bloom) bloom.strength *= Math.min(1, (atmo.lamps - 0.04) * 4);
      composer.render();
    } else renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      performance.mark("river:first-frame");
      startWorker();
      progress(1);
    }
    // Ignore idle throttling, loading and time spent in background tabs.
    if (!active || queue.length || elapsed > 350 || reduced) {
      sampleMs = frames = stable = 0;
      return;
    }
    sampleMs += elapsed;
    frames++;
    if (sampleMs >= 900) {
      const fps = 1000 * frames / sampleMs;
      if (stats) canvas.dataset.stats = JSON.stringify({
        fps: Math.round(fps), tier, dpr, s: Math.round(rig.s), ...renderer.info.render, ...renderer.info.memory
      });
      const before = tier;
      if (fps < (tier > 1 ? 42 : 27)) {
        tier = Math.max(0, tier - 1);
        stable = 0;
      } else if (fps > 55) {
        if (++stable >= 6) {
          tier = Math.min(mobile ? 1 : 3, tier + 1);
          stable = 0;
        }
      } else stable = 0;
      if (tier !== before) {
        resize();
        try { sessionStorage.setItem("river-quality", String(tier)); } catch { /* optional */ }
      }
      sampleMs = frames = 0;
    }
  };

  const onVisibility = () => {
    if (document.hidden) {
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
  frame(performance.now());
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
      landmarks.dispose();
      const materials = new Set<Material>();
      const textures = new Set<Texture>();
      scene.traverse(obj => {
        const mesh = obj as Mesh;
        mesh.geometry?.dispose();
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
      renderer.dispose();
    },
  };
}
