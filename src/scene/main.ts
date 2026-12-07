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
  type Object3D,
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
import { buildTerrain, createTerrainMaterial, type Quality } from "./terrain";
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
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const progress = (p: number) => opts.onProgress?.(p);

  const renderer = new WebGLRenderer({ canvas, antialias: quality === "high", powerPreference: "high-performance" });
  const maxDpr = quality === "high" ? 1.75 : 1.3;
  let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;

  const scene = new Scene();
  scene.fog = new Fog(0xffffff, 60, 900);
  const camera = new PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 7000);

  await fontsReady();
  progress(0.1);
  await nextFrame();

  registerZones(data);
  const terrain = buildTerrain(createTerrainMaterial(), quality);
  scene.add(terrain);
  progress(0.45);
  await nextFrame();

  const water = createWaterMaterial();
  scene.add(buildRiver(water, quality));
  scene.add(buildSea(water));
  scene.add(buildVegetation(quality));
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
  if (quality === "high") {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new Vector2(window.innerWidth, window.innerHeight), 0.5, 0.55, 0.86);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  const rig = new CameraRig(camera, landmarks.pois);
  const atmo = createAtmosphere();

  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 68 : w / h < 1.2 ? 62 : 55;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer?.setSize(w, h);
    composer?.setPixelRatio(dpr);
  };
  resize();
  window.addEventListener("resize", resize);

  // Warm-up: draw the whole world once with culling off, while the loader still covers the canvas,
  // so every buffer, texture and shader is already on the GPU. Without this, jumping far down the
  // river from the nav stalls for a moment the first time each stretch comes into view.
  {
    const unculled: Object3D[] = [];
    scene.traverse((o) => {
      if (o.frustumCulled) {
        o.frustumCulled = false;
        unculled.push(o);
      }
    });
    if (composer) composer.render();
    else renderer.render(scene, camera);
    for (const o of unculled) o.frustumCulled = true;
    await nextFrame();
  }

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
  // adaptive resolution, judged over windows of frames so a few hiccups spread over a long visit
  // don't add up to a resolution change in the middle of a scroll
  let windowFrames = 0;
  let slowFrames = 0;
  let goodWindows = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;

    rig.update(opts.getTargetS(), dt, time, reduced);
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
    lights.update(water, camera.position, atmo.lamps);
    landmarks.update(time, camera.position, atmo);
    const bufferH = renderer.getDrawingBufferSize(new Vector2()).y;
    glow.update(time, 0.35 + 0.75 * atmo.lamps, bufferH, camera.fov);
    particles.update(time, bufferH / 2 / Math.tan((camera.fov * Math.PI) / 360), atmo.lamps);
    if (bloom) bloom.strength = 0.42 + 0.35 * atmo.night;

    if (hoverDirty && lastEvent) {
      hoverDirty = false;
      const over = lastEvent.target === canvas && pickAt(lastEvent.clientX, lastEvent.clientY);
      canvas.style.cursor = over ? "pointer" : "";
    }

    if (composer) composer.render();
    else renderer.render(scene, camera);

    windowFrames++;
    if (dt > 1 / 40) slowFrames++;
    if (windowFrames >= 240) {
      if (slowFrames > 150 && dpr > 0.8) {
        // most of the last window ran under 40 fps
        dpr = Math.max(0.8, dpr - 0.2);
        renderer.setPixelRatio(dpr);
        resize();
        goodWindows = 0;
      } else if (slowFrames === 0 && ++goodWindows >= 5 && dpr < Math.min(window.devicePixelRatio || 1, maxDpr)) {
        dpr = Math.min(maxDpr, dpr + 0.15);
        renderer.setPixelRatio(dpr);
        resize();
        goodWindows = 0;
      } else if (slowFrames > 0) {
        goodWindows = 0;
      }
      windowFrames = slowFrames = 0;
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
  raf = requestAnimationFrame(frame);
  progress(1);

  return {
    jump: (s: number) => rig.jump(s),
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      document.removeEventListener("visibilitychange", onVisibility);
      renderer.dispose();
    },
  };
}
