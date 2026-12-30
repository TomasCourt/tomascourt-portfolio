// Builds the world and runs the render loop. The page tells it where the reader is (s along
// the river) and gets told when something in the world is clicked.

import {
  AgXToneMapping,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PerspectiveCamera,
  Frustum,
  Matrix4,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2, Vector3,
  WebGLRenderer,
  DoubleSide, FrontSide, InstancedMesh, PCFShadowMap, Group, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Texture, Material, VideoTexture,
  WebGLRenderTarget, HalfFloatType, BufferGeometry, BufferAttribute,
} from "three";
import { atlasesReady, fullAtlases, sharpen } from "./assets";
import { createAtmosphere, sampleAtmosphere } from "./atmosphere";
import { CameraRig } from "./camera";
import { Flora, plant, type Batch } from "./flora";
import { device } from "./device";
import { FrameClock } from "./frameClock";
import { GlowField } from "./glow";
import { createIBL } from "./ibl";
import { Landmarks, lighthouseV, loadCraft, registerZones, type PickType, type SceneData } from "./landmarks";
import { smoothstep } from "./math";
import "./look";
import { bakeNoise } from "./noise";
import { Particles } from "./particles";
import { Post } from "./post";
import { Governor, GpuTimer, rememberedTier, rememberTier } from "./quality";
import { createSky, updateSky } from "./sky";
import { textureTerrain, terrainDetail, tide, terrainJobs, terrainMesh, createTerrainMaterial, type Quality } from "./terrain";
import { S_MIN, terrainZones, frameAt, waterLevel } from "./river";
import { fontsReady } from "./textures";
import { buildVegetation, breeze, deal, disposeForest, forestSpecies } from "./vegetation";
import { initHeadland } from "./nature";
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

/** Lets the page answer to the reader between two pieces of work. */
const breathe = () => new Promise<void>((r) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); r(); };
  port2.postMessage(0);
});

export async function startScene(opts: SceneOptions): Promise<SceneHandle> {
  const { canvas, data } = opts;
  const params = new URLSearchParams(location.search);
  const { phone: mobile, weak } = device();
  const quality: Quality = mobile || weak ? "low" : "high";
  const floor = mobile || weak ? 0 : 1;
  const ceiling = mobile ? 2 : 3;
  let tier = mobile || weak ? 1 : 2;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const progress = (p: number) => opts.onProgress?.(p);

  const renderer = new WebGLRenderer({ canvas, antialias: mobile, powerPreference: "default" });
  const machine = (() => {
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return `${name} @${window.devicePixelRatio || 1}`;
  })();
  // ?riverTier=2 holds one level, to compare or to take pictures
  const held = params.has("riverTier") ? Math.max(0, Math.min(3, Number(params.get("riverTier")) || 0)) : undefined;
  const remembered0 = held ?? rememberedTier(machine);
  tier = held ?? Math.max(floor, Math.min(ceiling, remembered0 ?? tier));
  const governor = new Governor(tier, floor, ceiling);
  const gpu = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
  const limit = () => {
    // A phone packs three dots where a computer has one, and it is held closer
    const pixels = (mobile ? [430000, 750000, 1320000] : [580000, 1296000, 1950000, 2900000])[tier] ?? 1320000;
    return Math.min(window.devicePixelRatio || 1, (mobile ? [1.1, 1.5, 2] : [1, 1, 1.25, 1.5])[tier] ?? 2,
      Math.sqrt(pixels / Math.max(1, innerWidth * innerHeight)));
  };
  let dpr = limit();
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.05;
  // Reading each shader's log back waits for the GPU.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;

  let dropNoise = bakeNoise(renderer, mobile ? 512 : 1024);
  const scene = new Scene();
  scene.fog = new Fog(0xffffff, 60, 900);
  const camera = new PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 7000);

  const fonts = fontsReady();
  // Ask for the atlases before the world is built: that work blocks the page, and requests made
  // after it only left once it was done.
  let invalid = true, shadowS = -Infinity;
  const invalidate = () => { invalid = true; };
  const crisp = sharpen(renderer);
  fullAtlases(!mobile);
  const terrainMaterial = createTerrainMaterial();
  const { ground: soil, pbr: soilPbr } = textureTerrain(terrainMaterial, invalidate);
  const water = createWaterMaterial(invalidate);
  const craft = loadCraft(invalidate);

  // None of this needs what is being downloaded.
  const sky = createSky();
  sky.layers.enable(1);
  scene.add(sky);

  const key = new DirectionalLight(0xffffff, 2);
  key.layers.enable(1);
  scene.add(key, key.target);
  // Only nearby casters enter the sun pass. Snap its origin to avoid crawl.
  renderer.shadowMap.enabled = !mobile;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  key.shadow.mapSize.setScalar(tier >= 3 ? 2048 : 1024);
  Object.assign(key.shadow.camera, { left: -54, right: 54, top: 54, bottom: -54, near: 1, far: 850 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.08;
  key.shadow.bias = -0.00025;
  key.shadow.intensity = 0.86;
  // Never toggled. Dropping the shadow at nightfall recompiled every lit material in one frame;
  // its intensity already reaches zero before that.
  key.castShadow = !mobile;
  const hemi = new HemisphereLight(0xffffff, 0x444444, 1);
  scene.add(hemi);
  hemi.layers.enable(1);
  const atmo = createAtmosphere();
  let ibl = createIBL(renderer, opts.getTargetS());
  // Phones draw straight to the canvas, with its own antialiasing.
  const post = !mobile && renderer.extensions.has("EXT_color_buffer_float") ? new Post(renderer) : null;
  /** Shaders depend on the buffer drawn into: half floats on a computer, the canvas on a phone.
      A few pixels are enough either way. */
  const stage = post ? new WebGLRenderTarget(4, 4, { type: HalfFloatType }) : null;
  /** Builds every shader the scene needs so far. It does not hold the page: resolves when they are in. */
  const compile = () => {
    ibl.update(scene, opts.getTargetS(), sampleAtmosphere(opts.getTargetS(), atmo), hemi);
    renderer.setRenderTarget(stage);
    const built = renderer.compileAsync(scene, camera).catch(() => {});
    renderer.setRenderTarget(null);
    return built;
  };
  const finishing = post?.compile(camera).catch(() => {});

  await initWasmAssets();
  registerZones(data);
  const ground = new Group();
  scene.add(ground);
  // Materials get their maps from the start. Adding one later means another shader.
  const flora = new Flora(forestSpecies(soil, soilPbr), mobile ? 7680 : 23040, !mobile);
  scene.add(flora.group);
  // The rock under the lighthouse can arrive once the trip has begun, unless it begins there.
  const headland = () => initHeadland().then(() => {
    flora.dress("headland");
    invalid = true;
    shadowS = -Infinity;
  }, () => {});
  const near = opts.getTargetS() > 1500 ? headland() : undefined;
  const queue: { s: number; add: () => void }[] = terrainJobs(quality).map(({ s, build }) => ({
    s, add: () => addGround(terrainMesh(terrainMaterial, build(), s)),
  }));
  let worker: Worker | undefined;
  let workerTimeout = 0;
  const groves: [number,number][] = [];
  let ready = false;
  const pending = new Set<number>();
  const redraw = (s: number) => {
    invalid = true;
    // Only stretches inside the shadow box change the shadows.
    if (Math.abs(s - rig.s) < 420) shadowS = -Infinity;
  };
  const fresh: Mesh[] = [];
  const addGround = (chunk: Mesh) => {
    ground.add(chunk);
    fresh.push(chunk);
    if (ready) redraw(chunk.userData.s);
  };
  const addGrove = (batch: Batch, s: number) => {
    flora.add(batch);
    if (ready) redraw(s);
  };
  const stopWorker = () => {
    clearTimeout(workerTimeout);
    worker?.terminate();
    worker = undefined;
    pending.clear();
  };
  const startWorker = () => {
    if (typeof Worker === "undefined") return;
    // The stretches around the reader come first
    const from = opts.getTargetS();
    const centers = queue.map(j => j.s).sort((a, b) => Math.abs(a - from) - Math.abs(b - from));
    // A failed worker leaves every unfinished job available for local execution.
    if (!centers.length) return;
    try {
      worker = new Worker(new URL("./terrain.worker.ts", import.meta.url), { type: "module" });
      centers.forEach(s => pending.add(s));
      worker.onerror = stopWorker;
      worker.onmessage = ({ data }) => {
        if (!data) return stopWorker();
        const { s } = data;
        if (!pending.delete(s)) return;
        const index = queue.findIndex(j => j.s === s);
        if (index < 0) return;
        queue.splice(index, 1);
        if (data.grove) addGrove(data.grove, s);
        else addGround(terrainMesh(terrainMaterial, data.ground, s));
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
    const s = (start + end) / 2;
    queue.push({ s, add: () => addGrove(buildVegetation(quality, start, end), s) });
  }
  /** Builds here what the worker did not get to. One per frame: each takes tens of milliseconds. */
  function prepare(s: number) {
    queue.sort((a, b) => Math.abs(b.s - s) - Math.abs(a.s - s));
    for (let i = queue.length - 1; i >= 0; i--) {
      const job = queue[i];
      if (pending.has(job.s) && Math.abs(job.s - s) > 540) continue;
      pending.delete(job.s);
      queue.splice(i, 1);
      job.add();
      break;
    }
  }
  /** Waits for the ground around the opening view, and takes over if the worker is not there. */
  async function surroundings(s: number) {
    const missing = () => queue.some((job) => Math.abs(job.s - s) <= 620);
    const patience = performance.now() + 4000;
    while (missing()) {
      if (worker && performance.now() < patience) await new Promise((r) => setTimeout(r, 8));
      else {
        prepare(s);
        await breathe();
      }
    }
  }
  startWorker();
  progress(0.35);
  await nextFrame();
  const river = buildRiver(water, quality);
  scene.add(river);
  const sea = buildSea(water,quality);
  const shore = frameAt(2735);
  water.uniforms.uShore.value.set(shore.x+shore.rx*(lighthouseV()+6),shore.z+shore.rz*(lighthouseV()+6));
  scene.add(sea);
  await fonts;
  progress(0.5);
  await nextFrame();

  const glow = new GlowField(1200);
  const lights = new WaterLights();
  const landmarks = new Landmarks(data, glow, lights, quality, invalidate, craft);
  scene.add(landmarks.group);
  const sunlit = () => landmarks.group.traverse(o => {
    if (o instanceof Mesh && !o.material.transparent && !(o instanceof InstancedMesh)) {
      o.layers.enable(1);
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  let slice = performance.now(), begun = false;
  for (const _ of landmarks.build()) {
    if (performance.now() - slice < 12) continue;
    await breathe();
    // With the first stretch of ground in, almost every material is on stage. The GPU builds the
    // shaders while the rest of the landmarks go up.
    if (!begun && ground.children.length) {
      begun = true;
      sunlit();
      void compile();
      progress(0.65);
    }
    slice = performance.now();
  }
  sunlit();
  flora.add(plant(deal(landmarks.crags())));
  const reflection = new WebGLRenderTarget(1,1);
  const reflected = new PerspectiveCamera();
  reflected.layers.set(1);
  const aim = new Vector3();
  let reflectedAt = -Infinity, reflectedS = -Infinity;
  let waterSpeed = 0, oldS = opts.getTargetS();
  scene.add(glow.points);
  const particles = new Particles(quality);
  scene.add(particles.group);
  await surroundings(opts.getTargetS());
  progress(0.8);

  const rig = new CameraRig(camera, landmarks.pois);

  let drawn = "";
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 68 : w / h < 1.2 ? 62 : 55;
    camera.updateProjectionMatrix();
    dpr = limit();
    // Setting a canvas size clears it, even to the same size.
    const size = `${w} ${h} ${dpr}`;
    if (size === drawn) return;
    drawn = size;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    post?.setSize(w, h, dpr);
  };
  const smoothEdges = () => { if (post) post.samples = [0, 0, 2, 4][tier]; };
  smoothEdges();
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
  let changed = -Infinity, previous = NaN;
  const clock = new FrameClock();
  let lost = false;
  const onLoss = (event: Event) => {
    event.preventDefault();
    lost = true;
    clock.reset();
    gpu.lost();
    landmarks.pauseAll();
    document.documentElement.classList.add("no-webgl");
  };
  const onRestore = () => {
    lost = false;
    // Everything else is uploaded again on demand, but these were drawn once on the old context.
    ibl.dispose();
    ibl = createIBL(renderer, rig.s);
    dropNoise();
    dropNoise = bakeNoise(renderer, mobile ? 512 : 1024);
    shadowS = -Infinity;
    invalid = true;
    last = performance.now();
    document.documentElement.classList.remove("no-webgl");
  };
  canvas.addEventListener("webglcontextlost", onLoss);
  canvas.addEventListener("webglcontextrestored", onRestore);
  const player = document.querySelector<HTMLDialogElement>("#player");
  const stats = params.has("riverStats");
  const panel = stats ? document.createElement("div") : null;
  const observers: PerformanceObserver[] = [];
  const timings: number[] = [];
  const history: number[] = [];
  let peakCalls = 0;
  let gpuMs: number | undefined;
  let tour: {fps:number; p95:number; peakCalls:number} | undefined;
  const benchmarking = stats && !reduced && params.has("riverTour");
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
  const view = new Frustum(), clip = new Matrix4();
  window.addEventListener("resize", invalidate);
  let watching = false;
  // One loop, whoever asks for it: returning to the tab while the scene was still compiling
  // used to leave two running for the rest of the visit.
  const schedule = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  };
  let applied = tier, remembered = -1;
  /** Blurring what is behind the cards costs as much as another pass over the screen. */
  const plainCards = () => document.documentElement.classList.toggle("plain-cards", mobile || tier < 2);
  plainCards();
  /** Before drawing, never after: resizing clears the canvas, and an empty frame was shown. */
  const applyTier = () => {
    applied = tier;
    plainCards();
    const size = tier >= 3 ? 2048 : 1024;
    if (key.shadow.mapSize.x !== size) {
      key.shadow.mapSize.setScalar(size);
      key.shadow.dispose();
      key.shadow.map = null;
    }
    shadowS = -Infinity;
    smoothEdges();
    resize();
    clock.skip();
  };
  const frame = (now: number) => {
    schedule();
    if (lost) return;
    const target = opts.getTargetS();
    if (target !== previous || hoverDirty) changed = now;
    previous = target;
    const elapsed = now - last;
    const active = now - changed < 850 || Math.abs(target - rig.s) > 0.12 || !rig.settled || (!reduced && time < 3.3);
    if (player?.open) {
      if (!watching) landmarks.pauseAll();
      clock.reset();
      watching = true;
      last = now;
      return;
    }
    if (watching) { watching = false; invalid = true; }
    if (ready && tier >= 2 && !queue.length && !fresh.length && crisp()) invalid = true;
    const force = invalid || queue.length > 0;
    if (!force && reduced && !hoverDirty && Math.abs(target - rig.s) < 0.01) return;
    if (!clock.due(now, active, force)) return;
    invalid = false;
    if (held === undefined && !active && !reduced && governor.rise(now)) tier = governor.tier;
    if (tier !== applied) applyTier();
    const dt = Math.max(0, Math.min(0.075, elapsed / 1000));
    last = now;
    if (!reduced) time += dt;
    if (ready) ibl.advance();
    renderer.info.reset();
    rig.update(target, dt, time, reduced);
    if (ready && queue.length) prepare(rig.s);
    breeze.value = tide.value = time;
    flora.update(camera, renderer.getDrawingBufferSize(buffer).y, tier);
    view.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const chunk of ground.children as Mesh[]) {
      // Hidden, not released: the buffers of the whole river take less memory than one atlas.
      // Fog hides where the last one ends. The mirror looks up and needs all that are near.
      chunk.visible = Math.abs(chunk.userData.s - rig.s) < 1470
        && (tier >= 3 || view.intersectsBox(chunk.geometry.boundingBox!));
      if (chunk.visible) terrainDetail(chunk, camera.position, tier);
    }
    // Uploads a new stretch as soon as it arrives, one per frame, and not on the frame in which
    // it comes into view.
    const next = fresh.pop();
    if (next) {
      next.visible = true;
      next.frustumCulled = false;
      if (fresh.length) invalid = true;
    }
    sea.visible = rig.s > 1950;
    sampleAtmosphere(rig.s, atmo);

    const fog = scene.fog as Fog;
    fog.color.copy(atmo.fog);
    fog.near = atmo.fogNear;
    fog.far = atmo.fogFar;
    waterRange(river,rig.s,fog.far);
    renderer.toneMappingExposure = atmo.exposure;
    key.color.copy(atmo.lightColor);
    key.intensity = atmo.lightI;
    key.shadow.intensity = 0.86 * smoothstep(0.62, 0.28, atmo.night);
    const shaded = !mobile && key.shadow.intensity > 0;
    if (!shaded) {
      shadowS = -Infinity;
      key.target.position.copy(camera.position);
    } else if (Math.abs(rig.s - shadowS) > 10) {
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
    key.position.copy(key.target.position).addScaledVector(atmo.lightDir,400);
    if (renderer.shadowMap.needsUpdate) {
      key.updateMatrixWorld();
      key.target.updateMatrixWorld();
      key.shadow.updateMatrices(key);
      flora.cast(key.shadow.getFrustum(), tier);
    }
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
    gpu.begin();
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
    glow.update(time, (0.35 + 0.75 * atmo.lamps) * 0.78 / atmo.exposure, bufferH, camera.fov);
    particles.update(time, bufferH / 2 / Math.tan((camera.fov * Math.PI) / 360), atmo.lamps, rig.s);
    // Only lamps and the sun glow. By day the sky is as bright as a lamp is at night.
    if (post) post.setGlow(0.20 + 0.16 * atmo.lamps + 0.08 * atmo.night, 3.4 - 2.3 * atmo.lamps);

    if (hoverDirty && lastEvent) {
      hoverDirty = false;
      const over = lastEvent.target === canvas && pickAt(lastEvent.clientX, lastEvent.clientY);
      canvas.style.cursor = over ? "pointer" : "";
    }

    if (post) post.render(scene, camera, reduced ? 0 : time);
    else renderer.render(scene, camera);
    gpu.end();
    if (next) next.frustumCulled = true;
    if (!ready) {
      ready = true;
      first = Math.round(performance.now());
      performance.mark("river:first-frame");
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
        canvas.dataset.stats = JSON.stringify({fps,p95,gpu:gpuMs,tier,dpr,s,first,lcp,cls,eventMax,tour,...render,...memory});
        panel.textContent = [
          `s ${s} · Q${tier} · DPR ${dpr.toFixed(2)} · ${fps??"–"} fps · p95 ${p95??"–"} ms · GPU ${gpuMs?.toFixed(1)??"–"} ms`,
          `${render.calls} calls · ${Math.round(render.triangles/1000)}k tri · ${memory.geometries} geo · ${memory.textures} tex`,
          `3D ${first} ms · LCP ${Math.round(lcp)||"–"} · CLS ${cls.toFixed(3)} · event max ${eventMax||"–"}`
        ].join("\n") + (tour ? `\nΣ ${tour.fps} fps · p95 ${tour.p95} ms · max ${tour.peakCalls} calls` : "");
      }
    }
    if (force || reduced || now - first < 2200) {
      clock.skip();
      return;
    }
    const measured = clock.sample(now, active);
    if (!measured) return;
    gpuMs = gpu.take();
    if (held !== undefined) return;
    if (governor.read(measured, clock.period, now, gpuMs)) tier = governor.tier;
    else if (!governor.proven) return;
    if (tier !== remembered) rememberTier(machine, remembered = tier);
  };

  const onVisibility = () => {
    if (document.hidden) {
      clock.reset();
      cancelAnimationFrame(raf);
      landmarks.pauseAll();
    } else {
      last = performance.now();
      if (ready) schedule();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  /**
   * Three draws all opaque casters with a single depth material, and only picks its shader again
   * when a plain mesh follows an instanced one. Which variants exist therefore depends on the
   * order things are drawn in, so this goes through all of them.
   */
  function shadowCasters() {
    const group = new Group();
    const shape = new PlaneGeometry(0.01, 0.01);
    const kinds = [FrontSide, DoubleSide].flatMap(side => [null, soil ?? null].map(map =>
      new MeshBasicMaterial({ side, map })));
    for (const material of [...kinds, kinds[0]]) {
      for (const mesh of [new InstancedMesh(shape, material, 1), new Mesh(shape, material)]) {
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        group.add(mesh);
      }
    }
    return group;
  }

  /**
   * Build every shader and upload every buffer behind the static cover. What is left for later
   * shows up as a frozen frame halfway down the river: one shader can take over 100 ms.
   */
  async function warmUp() {
    // Shaders depend on the lights, the environment and the shadows, so the scene has to be in the
    // state it will be drawn in.
    // Something that only exists further down: a playing screen.
    const spare = new Group();
    const playing = new VideoTexture(document.createElement("video"));
    playing.colorSpace = SRGBColorSpace;
    spare.add(new Mesh(new PlaneGeometry(), new MeshBasicMaterial({ map: playing, toneMapped: false })));
    scene.add(spare);
    const uploaded = fresh.length;
    const shown = new Map<Object3D, boolean>();
    const culled: Object3D[] = [];
    const drawn = new Map<BufferGeometry, { start: number; count: number }>();
    const instances = new Map<InstancedMesh, number>();
    scene.traverse(o => {
      shown.set(o, o.visible);
      o.visible = true;
      if (o.frustumCulled) culled.push(o);
      o.frustumCulled = false;
      // One triangle each. The whole buffer is uploaded anyway.
      const { geometry } = o as Mesh;
      if (geometry?.isBufferGeometry && !drawn.has(geometry)) {
        drawn.set(geometry, { ...geometry.drawRange });
        geometry.setDrawRange(0, 3);
      }
      if (o instanceof InstancedMesh) {
        instances.set(o, o.count);
        o.count = Math.min(1, o.count);
      }
    });
    const compiled = Promise.all([compile(), finishing]);
    await Promise.race([compiled, new Promise(resolve => setTimeout(resolve, 6000))]);
    if (!mobile) spare.add(shadowCasters());
    // Drawing is what uploads the buffers and builds the shadow shaders.
    renderer.shadowMap.needsUpdate = !mobile;
    renderer.setRenderTarget(stage);
    renderer.setScissor(0, 0, 4, 4);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    renderer.setRenderTarget(null);
    stage?.dispose();
    for (const [o, visible] of shown) o.visible = visible;
    for (const [geometry, { start, count }] of drawn) geometry.setDrawRange(start, count);
    for (const [mesh, count] of instances) mesh.count = count;
    for (const o of culled) o.frustumCulled = true;
    // Kept, hidden, so that its shaders are not freed.
    spare.visible = false;
    fresh.splice(0, uploaded); // these have just been uploaded; more may have come in the meantime
    flora.invalidate();
  }

  /**
   * First visit: draws the opening view under the cover, up to 30 times, to find the level this
   * machine can hold. Reading a pixel back waits for the GPU, so the time is the real one.
   */
  async function probe() {
    const gl = renderer.getContext(), pixel = new Uint8Array(4);
    const until = performance.now() + 600;
    const cost = () => {
      const start = performance.now();
      if (post) post.render(scene, camera, 0);
      else renderer.render(scene, camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return performance.now() - start;
    };
    let holds = floor, rising = true;
    for (let frames = 0; frames < 30 && performance.now() < until; frames += 5) {
      applyTier();
      flora.update(camera, renderer.getDrawingBufferSize(buffer).y, tier);
      cost(); // the first one after a change of size pays for the new buffers
      const typical = [cost(), cost(), cost(), cost()].sort((a, b) => a - b)[1];
      if (typical > 11) {
        rising = false;
        if (tier === floor) break;
        tier--;
        continue;
      }
      holds = tier;
      if (!rising || typical > 4.5 || tier === ceiling) break;
      tier++;
      await breathe();
    }
    tier = holds;
    governor.tier = tier;
    applyTier();
  }

  // dev only: lets a test read the camera from the console
  if (import.meta.env.DEV) (window as unknown as { __camera: PerspectiveCamera }).__camera = camera;

  rig.jump(opts.getTargetS());
  rig.update(rig.s, 0, 0, reduced);
  camera.updateMatrixWorld();
  await Promise.all([atlasesReady(3000), near]);
  await warmUp();
  if (remembered0 === undefined) await probe();
  last = performance.now();
  frame(last);
  if (!near) headland();
  if (document.hidden) cancelAnimationFrame(raf);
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
      flora.dispose();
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
      post?.dispose();
      dropNoise();
      ibl.dispose();
      disposeForest();
      soil?.dispose();
      soilPbr?.dispose();
      reflection.dispose();
      key.shadow.dispose();
      renderer.dispose();
    },
  };
}
