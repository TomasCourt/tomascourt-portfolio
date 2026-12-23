// The places along the river that carry content: a village with a dock for each company,
// a floating lantern for each project, an open-air cinema screen for each pitch, and the
// lighthouse at the mouth.

import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  Object3D,
  PlaneGeometry, Points, PointsMaterial, Quaternion, TorusGeometry,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
  VideoTexture,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Atmosphere } from "./atmosphere";
import { GlowField } from "./glow";
import { dockS, dockSide, lanternS, milestoneS, S, screenS } from "./layout";
import { rng, smoothstep } from "./math";
import { WATERFALLS, addZone, frameAt, halfWidth, heightAt, riverDepth, waterLevel } from "./river";
import { wasmProp, type PropKey } from "./wasmAssets";
import { loadAtlas } from "./assets";
import { createScanMaterial, scanGeometry } from "./scanPack";
import { labelTexture, signTexture } from "./textures";
import { paint, rockGeometry } from "./vegetation";
import { WaterLights } from "./water";

function propGeometry(key: PropKey, seed = 0, slope = 0, indexed = false): BufferGeometry {
  return wasmProp(key, seed, slope, indexed).geometry;
}

function addPropWindows(key: PropKey, m: Matrix4, windows: BufferGeometry[], seed = 0, slope = 0) {
  const list = wasmProp(key, seed, slope, false).windows;
  for (const [x, y, z, w, h, rotY] of list) {
    windows.push(new PlaneGeometry(w, h).rotateY(rotY).translate(x, y, z).applyMatrix4(m));
  }
}

const HOUSE_KEYS: readonly PropKey[] = ["house_valley", "house_cabin", "house_cottage"];

const EMBLEM_BY_ID: Record<string, PropKey> = {
  loop: "emblem_loop",
  loomwool: "emblem_loomwool",
  "un-pituto": "emblem_un_pituto",
  didactate: "emblem_didactate",
  nowinvest: "emblem_nowinvest",
  hope: "emblem_hope",
  "the-right-life": "emblem_the_right_life",
  lontra: "emblem_lontra",
};

const STATION_BY_ID: Record<string, PropKey> = {
  tres60: "station_tres60",
  tecton: "station_tecton",
  didactate: "station_didactate",
  yom: "station_yom",
};

export interface SceneData {
  milestones: { year: string; title: string }[];
  companies: { id: string; name: string; sign: string; accent: string; kind: "village" | "bridge" | "station" }[];
  projects: { id: string; name: string; year: string }[];
  pitches: { id: string; title: string; year: string; poster: string; loop: string; aspect: number }[];
}

export type PickType = "company" | "project" | "pitch" | "contact";
export interface Pickable {
  object: Object3D;
  type: PickType;
  id: string;
}

/** A point of interest the camera turns towards as it passes. */
export interface POI {
  s: number;
  pos: Vector3;
  side: number;
  range: number;
  strength: number;
}

const UP = new Vector3(0, 1, 0);
const WARM = new Color("#ffb45e");
const LAMP = new Color("#ffcf8a");

function villageCenterV(s: number, side: number) {
  return side * (halfWidth(s) + 23);
}
function screenCenterV(s: number, side: number) {
  return side * (halfWidth(s) + 17);
}
export function lighthouseV() {
  return halfWidth(S.lighthouse) + 30;
}

/** Ground edits must exist before the terrain is generated. */
export function registerZones(data: SceneData) {
  data.companies.forEach((c, i) => {
    if (c.kind === "bridge") return; // a footbridge needs no plot
    const s = dockS(i);
    addZone({ s, v: villageCenterV(s, dockSide(i)), r: 25, lift: 1.35, top: 0.58 });
  });
  data.pitches.forEach((_, i) => {
    const s = screenS(i);
    addZone({ s, v: screenCenterV(s, i % 2 === 0 ? -1 : 1), r: 24, lift: 1.3 });
  });
  addZone({ s: S.lighthouse, v: lighthouseV() + 6, r: 46, lift: 19, top: 0.62 });
}

/** Matrix whose X axis runs downstream, Y up, Z towards the right bank, origin at (s, v, y). */
function riverMatrix(s: number, v: number, y: number, out = new Matrix4()) {
  const f = frameAt(s);
  const t = new Vector3(f.tx, 0, f.tz);
  const r = new Vector3(f.rx, 0, f.rz);
  out.makeBasis(t, UP, r);
  out.setPosition(f.x + f.rx * v, y, f.z + f.rz * v);
  return out;
}

function worldPoint(s: number, v: number, y: number) {
  const f = frameAt(s);
  return new Vector3(f.x + f.rx * v, y, f.z + f.rz * v);
}

/** Prism roof lying along X, apex up. */
function roofGeometry(length: number, width: number) {
  const r = (width / Math.sqrt(3)) * 1.12;
  const g = new CylinderGeometry(r, r, length * 1.08, 3);
  g.rotateZ(Math.PI / 2);
  g.rotateX(-Math.PI / 2);
  g.translate(0, r * 0.5, 0);
  return g;
}

function boatGeometry(hex: string) {
  const hull = new BoxGeometry(4, 0.55, 1.5, 4, 1, 1);
  const p = hull.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const k = 1 - Math.pow(Math.abs(x) / 2, 3) * 0.85;
    p.setZ(i, p.getZ(i) * k);
    if (p.getY(i) < 0) p.setZ(i, p.getZ(i) * 0.7);
  }
  hull.computeVertexNormals();
  return mergeGeometries([paint(hull, hex), paint(new BoxGeometry(0.4, 0.12, 1.1).translate(0.4, 0.2, 0), "#7a5a3f")])!;
}

/** Unlit cloth: what a cinema screen shows until its poster arrives. */
function blankScreen(): DataTexture {
  const tex = new DataTexture(new Uint8Array([238, 232, 222, 255]), 1, 1);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural window interior texture: draped linen curtains, warm room bounce, dark cedar mullions. */
function createWindowTexture(): CanvasTexture | undefined {
  if (typeof document === "undefined" || typeof CanvasTexture === "undefined") return undefined;
  const cv = document.createElement("canvas");
  const w = 256;
  const h = 256;
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext?.("2d");
  if (!ctx) return undefined;
  // Interior depth gradient (warm amber hearth glow low-center -> cool slate ceiling)
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#1f2b38");
  bg.addColorStop(0.45, "#594330");
  bg.addColorStop(1, "#e89d4e");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  // Subtle sky reflection sheen diagonal
  const refl = ctx.createLinearGradient(0, 0, w, h);
  refl.addColorStop(0, "rgba(180,210,240,0.22)");
  refl.addColorStop(0.42, "rgba(180,210,240,0.03)");
  refl.addColorStop(1, "rgba(180,210,240,0.0)");
  ctx.fillStyle = refl;
  ctx.fillRect(0, 0, w, h);
  // Draped linen side curtains
  const curt = ctx.createLinearGradient(0, 0, 0, h);
  curt.addColorStop(0, "rgba(220,204,178,0.42)");
  curt.addColorStop(1, "rgba(165,134,102,0.28)");
  ctx.fillStyle = curt;
  ctx.fillRect(10, 8, 42, h - 16);
  ctx.fillRect(w - 52, 8, 42, h - 16);
  // Dark cedar perimeter & cross mullions
  ctx.fillStyle = "#241911";
  ctx.fillRect(0, 0, w, 12);
  ctx.fillRect(0, h - 12, w, 12);
  ctx.fillRect(0, 0, 12, h);
  ctx.fillRect(w - 12, 0, 12, h);
  ctx.fillRect(w / 2 - 5, 0, 10, h);
  ctx.fillRect(0, h / 2 - 5, w, 10);
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class Landmarks {
  readonly group = new Group();
  readonly pickables: Pickable[] = [];
  readonly pois: POI[] = [];
  private bobbers: { obj: Object3D; base: Vector3; phase: number; glow: number; label?: Sprite }[] = [];
  private boats: { obj: Object3D; baseY: number; phase: number }[] = [];
  private screens: {
    panel: Mesh;
    center: Vector3;
    loop: string;
    video?: HTMLVideoElement;
    videoTex?: VideoTexture;
    poster?: Texture;
    still: string;
    requested?: boolean;
    denied?: boolean;
    playing: boolean;
  }[] = [];
  private labels: { sprite: Sprite; near: number; far: number }[] = [];
  private beams?: Object3D;
  private beamMat?: ShaderMaterial;
  private projBeamMats: ShaderMaterial[] = [];
  private drifters?: { mesh: InstancedMesh; s0: Float32Array; frac: Float32Array; glows: Int32Array; from: number; to: number };
  private windowTex?: CanvasTexture;
  private windowMat = new MeshStandardMaterial({
    color: "#c8d4de",
    roughness: 0.14,
    metalness: 0.48,
    envMapIntensity: 1.4,
    emissive: new Color("#ffba6a"),
    emissiveIntensity: 0.28,
  });
  private lanternMat = new MeshStandardMaterial({ color: "#f8dcae", emissive: "#ffae52", emissiveIntensity: 1.6, roughness: 0.6 });
  private emblemMat = new MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.55, emissive: "#4d3820", emissiveIntensity: 0.42 });
  private glassMat = new MeshBasicMaterial({ color: new Color(2.4, 2.0, 1.3) });
  private solid = new MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.85 });
  private instancedMat = new MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.85 });
  private craftTex?: Texture;
  private craftPbrTex?: Texture;
  private cliffTransforms: { m: Matrix4; c: Color }[] = [];
  private quayTransforms: Matrix4[] = [];
  private flecks: Points[] = [];
  private markers: Mesh[] = [];
  private lanterns: MeshStandardMaterial[] = [];
  private yacht = new Group();
  private yachtBeacon?: Vector3;
  private yachtBeaconIdx = -1;
  private condor = new Group();
  private gulls?: { mesh: InstancedMesh; center: Vector3 };
  private driftPose = new Object3D();
  private blankScreen = blankScreen();
  private tmp = new Vector3();

  constructor(
    private data: SceneData,
    private glow: GlowField,
    private lights: WaterLights,
    private quality: "high" | "low",
    private invalidate: () => void = () => {},
  ) {
    this.group.name = "landmarks";
    this.windowMat.toneMapped = false;
    this.glassMat.toneMapped = false;
    this.windowTex = createWindowTexture();
    if (this.windowTex) {
      this.windowMat.map = this.windowTex;
      this.windowMat.emissiveMap = this.windowTex;
      this.windowMat.needsUpdate = true;
    }
    const redraw = () => {
      if (!this.disposed) this.invalidate();
    };
    this.craftTex = loadAtlas("/media/river-craft.webp", SRGBColorSpace, 4, redraw);
    this.craftPbrTex = loadAtlas("/media/river-craft-pbr.webp", NoColorSpace, 4, redraw);
    const craftUniform = { value: this.craftTex };
    const craftPbrUniform = { value: this.craftPbrTex };
    this.solid.onBeforeCompile = (shader) => {
      shader.uniforms.uCraft = craftUniform;
      shader.uniforms.uCraftPbr = craftPbrUniform;
      shader.vertexShader =
        "varying vec3 vCraftP; varying vec3 vCraftN;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
           vCraftP = (modelMatrix * vec4(position, 1.0)).xyz;
           vCraftN = normalize(mat3(modelMatrix) * normal);`,
        );
      shader.fragmentShader =
        "uniform sampler2D uCraft; uniform sampler2D uCraftPbr; varying vec3 vCraftP; varying vec3 vCraftN;\n" +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `#include <color_fragment>
             vec3 cw = abs(vCraftN);
             cw = cw * cw;
             cw /= max(cw.x + cw.y + cw.z, 0.0001);
             vec2 cp = vCraftP.zy * cw.x + vCraftP.xz * cw.y + vCraftP.xy * cw.z;
             vec2 uvC = abs(fract(cp * 0.34 * 0.5) * 2.0 - 1.0);
             float sat = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) - min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
             float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
             float chroma = sat / max(luma, 0.05);
             bool slopedRoof = abs(vCraftN.y) > 0.46 && abs(vCraftN.y) < 0.985;
             vec2 cell = slopedRoof ? vec2(0.0, 0.5)
               : (chroma < 0.42 && luma < 0.46) ? vec2(0.0, 0.0)
               : (luma >= 0.46 && chroma < 0.52) ? vec2(0.5, 0.0)
               : vec2(0.5, 0.5);
             vec2 stCraft = cell + 0.015 + uvC * 0.47;
             vec3 texC = texture2D(uCraft, stCraft).rgb;
             vec3 craftPbr = texture2D(uCraftPbr, stCraft).rgb;
             float nearFade = 1.0 - smoothstep(135.0, 340.0, length(vCraftP - cameraPosition));
             float plinthStain = (chroma < 0.42 && luma < 0.46) ? (0.78 + 0.22 * (sin(vCraftP.x * 1.85 + vCraftP.z * 2.25) * 0.5 + 0.5)) : 1.0;
             diffuseColor.rgb *= mix(vec3(1.0), 0.54 + texC * 0.92, nearFade * 0.86) * plinthStain;`,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `#include <roughnessmap_fragment>
             roughnessFactor = mix(roughnessFactor, clamp(craftPbr.b, 0.35, 0.98), nearFade * 0.88);`,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `#include <normal_fragment_maps>
             vec2 cn = craftPbr.rg * 2.0 - 1.0;
             normal = normalize(normal + (viewMatrix * vec4(cn.x * cw.z + cn.y * cw.x, cn.y * cw.y, cn.x * cw.y + cn.y * cw.z, 0.0)).xyz * (1.30 * nearFade));`,
          );
    };
    this.solid.needsUpdate = true;
    data.milestones.forEach((m, i) => this.milestone(i, data.milestones.length, m));
    data.companies.forEach((c, i) => {
      if (c.kind === "bridge") this.bridge(i, c);
      else if (c.kind === "station") this.station(i, c);
      else this.village(i, c);
    });
    data.projects.forEach((p, i) => this.lantern(i, data.projects.length, p));
    this.drifting();
    data.pitches.forEach((p, i) => this.screen(i, p));
    this.lighthouse();
    this.horizon();
    this.rapids();
    // Four paired channel marks echo the four principles in the current.
    for (let i=0;i<4;i++) {
      const s = 1650+i*36;
      for (const side of [-1,1]) {
        const pos = worldPoint(s,side*(halfWidth(s)-4),waterLevel(s)+0.25);
        const mark = new Mesh(mergeGeometries([
          paint(new CylinderGeometry(0.49,0.77,0.64,8),"#27393e"),
          paint(new CylinderGeometry(0.06,0.09,2,5).translate(0,1,0),"#dddcc6"),
          paint(new ConeGeometry(0.46,0.91,4).translate(0,2,0),side>0?"#e26c47":"#448b77")
        ])!,this.solid);
        mark.position.copy(pos);
        mark.castShadow = true;
        mark.receiveShadow = true;
        this.markers.push(mark);
        this.group.add(mark);
      }
    }
    if (this.cliffTransforms.length) {
      const cliffs = new InstancedMesh(
        scanGeometry("cliff_hero"),
        createScanMaterial({ kind: "solid", tintWeight: 0.72, roughness: 0.94, normalScale: 0.95 }),
        this.cliffTransforms.length,
      );
      cliffs.name = "cliffs-photogrammetry";
      cliffs.castShadow = true;
      cliffs.receiveShadow = true;
      cliffs.layers.enable(1);
      this.cliffTransforms.forEach(({ m, c }, idx) => {
        cliffs.setMatrixAt(idx, m);
        cliffs.setColorAt(idx, c);
      });
      cliffs.instanceMatrix.needsUpdate = true;
      if (cliffs.instanceColor) cliffs.instanceColor.needsUpdate = true;
      cliffs.computeBoundingSphere();
      this.group.add(cliffs);
    }
    if (this.quayTransforms.length) {
      const quays = new InstancedMesh(
        scanGeometry("quay_boulder"),
        createScanMaterial({ kind: "solid", tintWeight: 0.16, roughness: 0.82, normalScale: 0.85 }),
        this.quayTransforms.length,
      );
      quays.name = "quays-photogrammetry";
      quays.castShadow = true;
      quays.receiveShadow = true;
      quays.layers.enable(1);
      this.quayTransforms.forEach((m, idx) => quays.setMatrixAt(idx, m));
      quays.instanceMatrix.needsUpdate = true;
      quays.computeBoundingSphere();
      this.group.add(quays);
    }
  }

  // -------------------------------------------------------------------------

  /** A stone cairn with a small lantern on the canyon bank, one per life milestone. */
  private milestone(i: number, count: number, m: SceneData["milestones"][number]) {
    const s = milestoneS(i, count);
    const side = i % 2 === 0 ? -1 : 1;
    const R = halfWidth(s);
    const v = side * (R + 2.4);
    const ground = heightAt(s, v);
    const M = riverMatrix(s, v, ground - 0.2);
    const L = new Matrix4();
    const parts: BufferGeometry[] = [];
    const stones: [number, number, number][] = [[0.9, 0.35, 0], [0.7, 0.95, 0.1], [0.5, 1.45, -0.05], [0.32, 1.85, 0.05]];
    stones.forEach(([r, y, x], k) => {
      L.makeRotationY(k * 1.3).setPosition(x, y, 0);
      parts.push(paint(rockGeometry().scale(r, r*.7, r), k % 2 ? "#8d8379" : "#a0958a").applyMatrix4(L.clone().premultiply(M)));
    });
    L.makeTranslation(0.95, 1.2, 0.4);
    parts.push(paint(new CylinderGeometry(0.07, 0.09, 2.4, 5), "#4a3626").applyMatrix4(L.clone().premultiply(M)));
    if (i === 0 || i === 2 || i === 4) {
      const propKey: PropKey = i === 0 ? "cairn_easel" : i === 2 ? "cairn_kiosk" : "cairn_techo";
      const prop = propGeometry(propKey);
      L.makeRotationY(side > 0 ? -0.4 : 0.4).setPosition(-1.45, 0.08, 0.35);
      parts.push(prop.applyMatrix4(L.clone().premultiply(M)));
    }
    const cairn = new Mesh(mergeGeometries(parts)!, this.solid);
    cairn.castShadow = true;
    cairn.receiveShadow = true;
    this.group.add(cairn);
    const lamp = new Vector3(0.95, 2.55, 0.4).applyMatrix4(M);
    const head = new Mesh(new BoxGeometry(0.3, 0.36, 0.3), this.glassMat);
    head.position.copy(lamp);
    this.group.add(head);
    this.glow.add(lamp, WARM, 2.2, 1.3);
    const { tex, aspect } = labelTexture(m.year, m.title);
    const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    sprite.scale.set(6.4, 6.4 / aspect, 1);
    sprite.position.copy(lamp).add(new Vector3(0, 2.6, 0));
    sprite.renderOrder = 8;
    this.group.add(sprite);
    this.labels.push({ sprite, near: 14, far: 85 });
    this.pois.push({ s, pos: lamp.clone().add(new Vector3(0, -1, 0)), side, range: 60, strength: 0.42 });
  }

  // -------------------------------------------------------------------------

  private village(i: number, c: SceneData["companies"][number]) {
    const s = dockS(i);
    const side = dockSide(i);
    const W = waterLevel(s);
    const R = halfWidth(s);
    const ground = W + 1.4;
    const r = rng(100 + i * 17);
    const solid: BufferGeometry[] = [];
    const windows: BufferGeometry[] = [];
    const M = new Matrix4();
    const L = new Matrix4();

    // dock: timber pier reaching into the river on cross-braced pilings
    const deckLen = Math.min(10.5, R * 0.55 + 3.8);
    const deckV = side * (R + 2.4 - deckLen / 2);
    riverMatrix(s, deckV, W + 0.85, M);
    solid.push(paint(new BoxGeometry(3.4, 0.28, deckLen), "#8a6a4a").applyMatrix4(M));
    for (const bx of [-1.58, 1.58]) {
      solid.push(paint(new BoxGeometry(0.14, 0.24, deckLen), "#5d432f").translate(bx, 0.24, 0).applyMatrix4(M));
    }
    const bed = W - riverDepth(s) - 0.4;
    for (const z of [-deckLen / 2 + 0.4, -deckLen / 6, deckLen / 6, deckLen / 2 - 0.4]) {
      for (const x of [-1.5, 1.5]) {
        const hgt = W + 1.5 - bed;
        L.makeTranslation(x, bed + hgt / 2 - (W + 0.85), z);
        solid.push(paint(new CylinderGeometry(0.16, 0.18, hgt, 6), "#5b4330").applyMatrix4(L.premultiply(M)));
      }
      // Bollards at the river tip of the pier
      if (Math.abs(z - (side > 0 ? -deckLen / 2 + 0.4 : deckLen / 2 - 0.4)) < 0.2) {
        for (const x of [-1.45, 1.45]) {
          solid.push(paint(new CylinderGeometry(0.14, 0.16, 0.65, 6), "#3e2f24").translate(x, 0.35, z).applyMatrix4(M));
        }
      }
    }
    // Stone riverfront quay boulders (Quixel Nordic Beach Boulder photogrammetry)
    for (let k = -3; k <= 3; k++) {
      const bs = s + k * 4.4 + (r() - 0.5) * 1.4;
      const bR = halfWidth(bs);
      const bW = waterLevel(bs);
      const sz = 0.8 + r() * 0.9;
      riverMatrix(bs, side * (bR + 1.1 + r() * 0.9), bW + 0.42, M);
      L.makeRotationY(r() * Math.PI).scale(new Vector3(sz * 1.05, sz * 0.85, sz));
      this.quayTransforms.push(L.clone().premultiply(M));
    }
    // Low stone-masonry quay terrace borders anchoring the bank & pier entrance
    for (const [segStart, segEnd] of [[-20.5, -2.3], [2.3, 21.0]] as const) {
      const len = segEnd - segStart;
      const midS = s + (segStart + segEnd) * 0.5;
      const midR = halfWidth(midS);
      riverMatrix(midS, side * (midR + 2.65), ground - 0.52, M);
      solid.push(paint(new BoxGeometry(len, 1.32, 0.68), "#6d675e").applyMatrix4(M));
      riverMatrix(midS, side * (midR + 2.65), ground + 0.19, M);
      solid.push(paint(new BoxGeometry(len + 0.12, 0.16, 0.82), "#878076").applyMatrix4(M));
    }
    for (const ps of [-2.25, 2.25]) {
      riverMatrix(s + ps, side * (halfWidth(s + ps) + 2.65), ground + 0.18, M);
      solid.push(paint(new BoxGeometry(0.56, 0.72, 0.56), "#766f66").applyMatrix4(M));
      solid.push(paint(new BoxGeometry(0.68, 0.14, 0.68).translate(0, 0.40, 0), "#8e877d").applyMatrix4(M));
    }
    // Weathered wooden quay bollards, cargo crates & barrels along the bank apron
    for (const bs of [-7.8, 8.6]) {
      const bR = halfWidth(s + bs);
      riverMatrix(s + bs, side * (bR + 2.65), ground + 0.36, M);
      solid.push(paint(new CylinderGeometry(0.14, 0.17, 0.68, 7), "#4a3524").applyMatrix4(M));
      solid.push(paint(new CylinderGeometry(0.17, 0.17, 0.10, 7).translate(0, 0.24, 0), "#2c3034").applyMatrix4(M));
    }
    riverMatrix(s + 3.2, side * (R + 4.3), ground + 0.26, M);
    solid.push(paint(new BoxGeometry(0.72, 0.56, 0.72), "#85603c").applyMatrix4(M));
    solid.push(paint(new BoxGeometry(0.54, 0.44, 0.54).translate(0.68, -0.06, 0.18), "#6e4d2f").applyMatrix4(M));
    solid.push(paint(new CylinderGeometry(0.24, 0.26, 0.64, 8).translate(-0.62, 0.04, 0.10), "#5e4128").applyMatrix4(M));
    riverMatrix(s - 3.4, side * (R + 4.1), ground + 0.24, M);
    solid.push(paint(new BoxGeometry(0.66, 0.50, 0.62), "#7a5636").applyMatrix4(M));
    solid.push(paint(new CylinderGeometry(0.22, 0.24, 0.58, 8).translate(0.56, 0.04, -0.14), "#62442a").applyMatrix4(M));

    // Gravel walkway from the pier to the hero station + stone courtyard apron & terrace curbs
    riverMatrix(s, side * (R + 6.4), ground - 0.04, M);
    solid.push(paint(new BoxGeometry(2.8, 0.10, 7.8), "#9e9484").applyMatrix4(M));
    for (const ex of [-1.48, 1.48]) {
      solid.push(paint(new BoxGeometry(0.24, 0.18, 7.8), "#736c63").translate(ex, 0.05, 0).applyMatrix4(M));
    }
    riverMatrix(s + 0.5, side * (R + 10.6), ground - 0.08, M);
    solid.push(paint(new BoxGeometry(13.2, 0.14, 7.8), "#968c7d").applyMatrix4(M));
    solid.push(paint(new BoxGeometry(13.6, 0.22, 0.36).translate(0, 0.07, side * 3.9), "#746d64").applyMatrix4(M));
    for (const cx of [-6.65, 6.65]) {
      solid.push(paint(new BoxGeometry(0.36, 0.22, 7.8), "#746d64").translate(cx, 0.07, 0).applyMatrix4(M));
    }
    // Rear terrace retaining curb & courtyard bench
    riverMatrix(s + 0.5, side * (R + 15.8), ground - 0.06, M);
    solid.push(paint(new BoxGeometry(14.0, 0.55, 0.46), "#6d675e").applyMatrix4(M));
    solid.push(paint(new BoxGeometry(14.2, 0.12, 0.58).translate(0, 0.32, 0), "#878076").applyMatrix4(M));
    riverMatrix(s - 4.4, side * (R + 7.2), ground + 0.22, M);
    solid.push(paint(new BoxGeometry(1.9, 0.12, 0.52), "#6e4e34").applyMatrix4(M));
    for (const bx of [-0.72, 0.72]) {
      solid.push(paint(new BoxGeometry(0.14, 0.44, 0.46).translate(bx, -0.18, 0), "#5b554d").applyMatrix4(M));
    }
    // Courtyard wooden planters with emerald shrubs beside the walkway entrance
    for (const ps of [-2.35, 2.35]) {
      riverMatrix(s + ps, side * (R + 6.8), ground + 0.14, M);
      solid.push(paint(new BoxGeometry(0.95, 0.42, 0.52), "#583c26").applyMatrix4(M));
      solid.push(paint(new BoxGeometry(0.76, 0.24, 0.38).translate(0, 0.26, 0), "#2e5429").applyMatrix4(M));
    }
    // Moored wooden rowboat bobbing gently beside the jetty
    const boatY = W + 0.12;
    riverMatrix(s + 3.6, side * (R - deckLen * 0.55), boatY, M);
    const boat = new Mesh(boatGeometry(["#d9d0be", "#2c4c63", "#8c4333", "#36593f"][i % 4]), this.solid);
    boat.applyMatrix4(M);
    boat.castShadow = true;
    boat.receiveShadow = true;
    boat.layers.enable(1);
    this.group.add(boat);
    this.boats.push({ obj: boat, baseY: boat.position.y, phase: i * 1.9 });

    // Self-contained hero station diorama centered behind the pier (no colliding box!)
    riverMatrix(s + 0.5, side * (R + 11.2), ground - 0.15, M);
    L.makeRotationY(side > 0 ? 0 : Math.PI);
    const bh = new Matrix4().multiplyMatrices(M, L);
    const stationKey = STATION_BY_ID[c.id];
    if (stationKey) {
      solid.push(propGeometry(stationKey).applyMatrix4(bh));
      addPropWindows(stationKey, bh, windows);
    }

    // Well-spaced flanking Blender houses (zero Monopoly cubes, zero overlap)
    const plots: [number, number, number][] = [
      [-16.5, R + 13.0, 0.16],
      [17.5, R + 13.5, -0.18],
      ...(this.quality === "high" ? [[10.0, R + 22.8, 0.08] as [number, number, number]] : []),
    ];
    plots.forEach(([ds, dv, yawJitter], k) => {
      const hKey = HOUSE_KEYS[(i + k) % HOUSE_KEYS.length];
      const hs = s + ds;
      const hv = side * dv;
      const h0 = heightAt(hs, hv);
      const slope = Math.hypot(heightAt(hs + 2, hv) - h0, heightAt(hs, hv + 2) - h0) / 2;
      const seed = 101 + i * 37 + k * 13;
      riverMatrix(hs, hv, ground - 0.15, M);
      L.makeRotationY((side > 0 ? 0 : Math.PI) + yawJitter);
      const hm = new Matrix4().multiplyMatrices(M, L);
      solid.push(propGeometry(hKey, seed, slope, false).applyMatrix4(hm));
      addPropWindows(hKey, hm, windows, seed, slope);
      // Courtyard gravel apron & stone stepping curb anchoring each house to the terrace
      L.makeTranslation(0, 0.08, 0.6);
      solid.push(paint(new BoxGeometry(7.2, 0.14, 6.4), "#948a7b").applyMatrix4(L.clone().premultiply(hm)));
      L.makeTranslation(0, 0.11, -2.6);
      solid.push(paint(new BoxGeometry(6.8, 0.18, 0.34), "#736c63").applyMatrix4(L.clone().premultiply(hm)));
      // Low split-rail timber fence beside front yard
      L.makeTranslation(0, 0.35, -3.6);
      solid.push(paint(new BoxGeometry(3.6, 0.09, 0.09), "#694c34").applyMatrix4(L.clone().premultiply(hm)));
      for (const fx of [-1.6, 0, 1.6]) {
        L.makeTranslation(fx, 0.35, -3.6);
        solid.push(paint(new BoxGeometry(0.11, 0.72, 0.11), "#563d29").applyMatrix4(L.clone().premultiply(hm)));
      }
    });

    const signS = c.id === "tecton" ? s - 14.2 : s - 11.5;
    const signBankOffset = c.id === "tecton" ? 5.2 : 3.4;
    const signPos = this.sign(signS, side, c, solid, signBankOffset);
    const heroFocus = worldPoint(s + 0.5, side * (R + 11.0), ground + 2.4);
    this.pois.push({ s, pos: signPos.clone().lerp(heroFocus, 0.5), side, range: 135, strength: 0.55 });

    // dockside timber lamp posts with stone plinths & slate lantern caps (downstream + upstream quay)
    for (const [ls, lvOff, hLamp] of [[5.0, 2.2, 3.6], [-7.2, 2.65, 2.9]] as const) {
      const lR = halfWidth(s + ls);
      const lampPos = worldPoint(s + ls, side * (lR + lvOff), ground + hLamp);
      riverMatrix(s + ls, side * (lR + lvOff), ground, M);
      solid.push(paint(new BoxGeometry(0.64, 0.28, 0.64).translate(0, 0.06, 0), "#6b655c").applyMatrix4(M));
      solid.push(paint(new CylinderGeometry(0.10, 0.14, hLamp, 6).translate(0, hLamp * 0.5, 0), "#3b2a1c").applyMatrix4(M));
      solid.push(paint(new ConeGeometry(0.38, 0.26, 6).translate(0, hLamp + 0.34, 0), "#2e363c").applyMatrix4(M));
      const lampHead = new Mesh(new BoxGeometry(0.42, 0.48, 0.42), this.glassMat);
      lampHead.position.copy(lampPos);
      this.group.add(lampHead);
      this.glow.add(lampPos, LAMP, ls > 0 ? 3.2 : 2.2, 1.2, -1);
      if (ls > 0) this.lights.add(lampPos, LAMP, 1.0);
    }

    const mesh = new Mesh(mergeGeometries(solid)!, this.solid);
    mesh.name = `village-${c.id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.layers.enable(1);
    this.group.add(mesh);
    if (windows.length) {
      const winMesh = new Mesh(mergeGeometries(windows)!, this.windowMat);
      winMesh.receiveShadow = true;
      this.group.add(winMesh);
    }
  }

  /** Refined carved dark-cedar harbor plaque with wrought-iron corner brackets. */
  private sign(signS: number, side: number, c: SceneData["companies"][number], solid: BufferGeometry[], bankOffset = 3.2) {
    const R = halfWidth(signS);
    const signV = side * (R + bankOffset);
    const signBase = waterLevel(signS) + 1.35;
    const signPos = worldPoint(signS, signV, signBase + 1.95);
    const f = frameAt(signS);
    const face = new Vector3(-f.tx * 0.85 - side * f.rx * 0.55, 0, -f.tz * 0.85 - side * f.rz * 0.55).normalize();
    const yaw = Math.atan2(face.x, face.z);
    const signM = new Matrix4().makeRotationY(yaw).setPosition(signPos);
    const L = new Matrix4();
    const bw = 3.8;
    const bhgt = 1.35;
    // Oiled dark-cedar backing & slate rain cap
    solid.push(paint(new BoxGeometry(bw + 0.28, bhgt + 0.28, 0.20), "#382618").applyMatrix4(signM));
    solid.push(paint(roofGeometry(bw + 0.48, 0.58).translate(0, bhgt * 0.5 + 0.14, 0), "#31383f").applyMatrix4(signM));
    // Wrought-iron corner scroll brackets
    for (const bx of [-bw * 0.5 - 0.08, bw * 0.5 + 0.08]) {
      for (const by of [-bhgt * 0.5 - 0.08, bhgt * 0.5 + 0.08]) {
        solid.push(paint(new BoxGeometry(0.18, 0.18, 0.25).translate(bx, by, 0.01), "#262b30").applyMatrix4(signM));
      }
    }
    for (const px of [-bw * 0.36, bw * 0.36]) {
      L.makeTranslation(px, -1.15, -0.04);
      solid.push(paint(new CylinderGeometry(0.10, 0.12, 2.7, 6), "#3a2719").applyMatrix4(L.premultiply(signM)));
    }
    // Use vfx-life's carved dark-cedar plaque texture (wood grain, plank seams, brass inlay, forged rivets) directly
    const tex = signTexture(c.name, c.sign, c.accent);
    tex.anisotropy = 4;
    const board = new Mesh(
      new PlaneGeometry(bw, bhgt),
      new MeshStandardMaterial({ map: tex, emissive: "#f7dfb6", emissiveMap: tex, emissiveIntensity: 0.18, roughness: 0.72 }),
    );
    board.position.copy(signPos).addScaledVector(face, 0.11);
    board.rotation.y = yaw;
    board.castShadow = true;
    board.receiveShadow = true;
    board.layers.enable(1);
    this.group.add(board);
    this.pickables.push({ object: board, type: "company", id: c.id });
    return signPos;
  }

  /**
   * A short stage between two places: an arched wooden footbridge across the river, with a lamp at
   * each end, a string of small lights along the upstream rail and a sign on the bank.
   */
  private bridge(i: number, c: SceneData["companies"][number]) {
    const s = dockS(i);
    const side = dockSide(i);
    const W = waterLevel(s);
    const R = halfWidth(s);
    const half = R + 6; // the deck lands on both banks
    const base = W + 2.1;
    const rise = 3.0;
    const deckW = 2.8;
    const yAt = (v: number) => base + rise * (1 - (v / half) ** 2);
    const solid: BufferGeometry[] = [];
    const M = riverMatrix(s, 0, 0); // local X downstream, Z across (= v), Y = world height
    const L = new Matrix4();
    const at = (g: BufferGeometry, hex: string, m: Matrix4) => solid.push(paint(g, hex).applyMatrix4(m.clone().premultiply(M)));
    const wood = ["#8a6a4a", "#94724f"];
    const N = 18;
    for (let k = 0; k < N; k++) {
      const v0 = -half + (2 * half * k) / N;
      const v1 = -half + (2 * half * (k + 1)) / N;
      const y0 = yAt(v0);
      const y1 = yAt(v1);
      const len = Math.hypot(v1 - v0, y1 - y0);
      const tilt = -Math.atan2(y1 - y0, v1 - v0);
      const ym = (y0 + y1) / 2;
      const vm = (v0 + v1) / 2;
      at(new BoxGeometry(deckW, 0.24, len * 1.03), wood[k % 2], L.makeRotationX(tilt).setPosition(0, ym, vm));
      for (const x of [-deckW / 2 + 0.08, deckW / 2 - 0.08]) {
        at(new BoxGeometry(0.12, 0.12, len * 1.03), "#5b4330", L.makeRotationX(tilt).setPosition(x, ym + 1.05, vm));
        at(new BoxGeometry(0.14, 1.1, 0.14), "#5b4330", L.makeTranslation(x, y0 + 0.55, v0));
      }
    }
    for (const x of [-deckW / 2 + 0.08, deckW / 2 - 0.08]) at(new BoxGeometry(0.14, 1.1, 0.14), "#5b4330", L.makeTranslation(x, yAt(half) + 0.55, half));
    // timber trestles in the water and stone abutments on the banks
    const bed = W - riverDepth(s) - 0.5;
    for (const sv of [-1, 1]) {
      const v = sv * R * 0.42;
      const top = yAt(v) - 0.12;
      for (const x of [-deckW / 2 + 0.25, deckW / 2 - 0.25]) at(new CylinderGeometry(0.17, 0.2, top - bed, 6), "#5b4330", L.makeTranslation(x, (top + bed) / 2, v));
      at(new BoxGeometry(deckW, 0.2, 0.2), "#5b4330", L.makeTranslation(0, W + 0.6, v));
      const va = sv * (R + 1.2);
      const ta = yAt(va) - 0.12;
      at(new BoxGeometry(deckW + 1.0, ta - (W - 0.6), 2.8), "#9a9186", L.makeTranslation(0, (ta + W - 0.6) / 2, va));
    }
    // lamps at both ends
    for (const sv of [-1, 1]) {
      const v = sv * (half - 0.7);
      const x = -deckW / 2 - 0.25;
      const y = yAt(v);
      at(new CylinderGeometry(0.08, 0.11, 3.0, 6), "#2c2a28", L.makeTranslation(x, y + 1.5, v));
      const lamp = new Vector3(x, y + 3.15, v).applyMatrix4(M);
      const head = new Mesh(new BoxGeometry(0.38, 0.44, 0.38), this.glassMat);
      head.position.copy(lamp);
      this.group.add(head);
      this.glow.add(lamp, LAMP, 3.0, 1.2, -1);
      this.lights.add(lamp, LAMP, 0.9);
    }
    // a string of small lights sagging between the rail posts, upstream side
    for (let k = 0; k < N; k++) {
      const v0 = -half + (2 * half * k) / N;
      const v1 = -half + (2 * half * (k + 1)) / N;
      for (const t of [0.33, 0.66]) {
        const v = v0 + (v1 - v0) * t;
        const sag = Math.sin(t * Math.PI) * 0.22;
        const p = new Vector3(-deckW / 2 + 0.02, yAt(v) + 1.12 - sag, v).applyMatrix4(M);
        this.glow.add(p, WARM, 0.75, 0.8, k * 0.37 + t);
      }
    }
    const signPos = this.sign(s - 9, side, c, solid);
    const mesh = new Mesh(mergeGeometries(solid)!, this.solid);
    mesh.name = `bridge-${c.id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.layers.enable(1);
    this.group.add(mesh);
    // the camera looks at the bridge's crown and drifts a little towards the sign's bank
    const crown = new Vector3(0, yAt(0), 0).applyMatrix4(M);
    this.pois.push({ s, pos: crown.lerp(signPos, 0.35), side, range: 135, strength: 0.55 });
  }

  /**
   * A small river research station: a cabin with a satellite dish pointed at the sky, a striped
   * staff gauge standing in the water and a short pier.
   */
  private station(i: number, c: SceneData["companies"][number]) {
    const s = dockS(i);
    const side = dockSide(i);
    const W = waterLevel(s);
    const R = halfWidth(s);
    const ground = W + 1.4;
    const solid: BufferGeometry[] = [];
    const windows: BufferGeometry[] = [];
    const M = new Matrix4();
    const L = new Matrix4();
    const bed = W - riverDepth(s) - 0.4;

    // short pier
    const deckLen = 6.5;
    riverMatrix(s + 6, side * (R + 1.8 - deckLen / 2), W + 0.85, M);
    solid.push(paint(new BoxGeometry(2.4, 0.26, deckLen), "#8a6a4a").applyMatrix4(M));
    for (const z of [-deckLen / 2 + 0.4, deckLen / 2 - 0.4]) {
      for (const x of [-1.05, 1.05]) {
        const hgt = W + 1.3 - bed;
        L.makeTranslation(x, bed + hgt / 2 - (W + 0.85), z);
        solid.push(paint(new CylinderGeometry(0.14, 0.16, hgt, 6), "#5b4330").applyMatrix4(L.premultiply(M)));
      }
    }
    // staff gauge in the water: red and white bands, one per half metre
    riverMatrix(s - 2, side * (R - 1.6), 0, M);
    const top = W + 2.6;
    const band = 0.5;
    for (let y = bed, k = 0; y < top; y += band, k++) {
      L.makeTranslation(0, y + band / 2, 0);
      solid.push(paint(new BoxGeometry(0.34, band, 0.1), k % 2 ? "#f0ebe1" : "#c4402f").applyMatrix4(L.premultiply(M)));
    }
    L.makeTranslation(0, (bed + top) / 2, -0.12);
    solid.push(paint(new BoxGeometry(0.12, top - bed, 0.12), "#3a3633").applyMatrix4(L.premultiply(M)));

    // Elevated Blender research station cabin + deck + instruments
    riverMatrix(s + 1, side * (R + 10.5), ground - 0.15, M);
    L.makeRotationY(side > 0 ? 0 : Math.PI);
    const cm = new Matrix4().multiplyMatrices(M, L);
    solid.push(propGeometry("station_csiro").applyMatrix4(cm));
    addPropWindows("station_csiro", cm, windows);
    // Dish mast beside the station deck
    riverMatrix(s - 5.2, side * (R + 9.2), ground - 0.15, M);
    solid.push(paint(new CylinderGeometry(0.12, 0.16, 4.2, 6).translate(0, 2.1, 0), "#6d6a66").applyMatrix4(M));
    const dish = new SphereGeometry(1.5, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.3);
    dish.scale(1, 0.7, 1).rotateX(Math.PI);
    const feed = new CylinderGeometry(0.05, 0.05, 1.2, 5).translate(0, 0.6, 0);
    const tilt = new Matrix4().makeRotationX(side > 0 ? -0.75 : 0.75).premultiply(new Matrix4().makeRotationY(0.6)).setPosition(0, 4.4, 0);
    solid.push(paint(dish, "#f2f0ec").applyMatrix4(tilt.clone().premultiply(M)));
    solid.push(paint(feed, "#6d6a66").applyMatrix4(tilt.clone().premultiply(M)));

    const signPos = this.sign(s - 11.5, side, c, solid);
    const stationFocus = worldPoint(s + 1, side * (R + 10.5), ground + 2.2);
    this.pois.push({ s, pos: signPos.clone().lerp(stationFocus, 0.5), side, range: 135, strength: 0.55 });

    // lamp at the end of the pier
    const lampPos = worldPoint(s + 6, side * (R - deckLen + 2.4), W + 3.4);
    riverMatrix(s + 6, side * (R - deckLen + 2.4), W + 0.95, M);
    solid.push(paint(new CylinderGeometry(0.08, 0.11, 2.4, 6).translate(0, 1.2, 0), "#2c2a28").applyMatrix4(M));
    const head = new Mesh(new BoxGeometry(0.38, 0.44, 0.38), this.glassMat);
    head.position.copy(lampPos);
    this.group.add(head);
    this.glow.add(lampPos, LAMP, 3.0, 1.2, -1);
    this.lights.add(lampPos, LAMP, 0.9);

    const mesh = new Mesh(mergeGeometries(solid)!, this.solid);
    mesh.name = `station-${c.id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.layers.enable(1);
    this.group.add(mesh);
    const winMesh = new Mesh(mergeGeometries(windows)!, this.windowMat);
    winMesh.receiveShadow = true;
    this.group.add(winMesh);
  }

  // -------------------------------------------------------------------------

  private lantern(i: number, count: number, p: SceneData["projects"][number]) {
    const s = lanternS(i, count);
    const side = i % 2 === 0 ? 1 : -1;
    const R = halfWidth(s);
    const v = side * R * 0.28;
    const W = waterLevel(s);
    const obj = new Group();
    obj.scale.setScalar(1.5);
    const emblemKey = EMBLEM_BY_ID[p.id];
    const raft = mergeGeometries([
      paint(new CylinderGeometry(1.88, 1.68, 0.36, 8), "#7a5a3c"),
      paint(new CylinderGeometry(1.94, 1.94, 0.08, 8).translate(0, 0.16, 0), "#5e432b"),
      paint(new CylinderGeometry(0.1, 0.1, 0.5, 5).translate(-0.56, 0.42, 0), "#3a2a1e"),
      ...Array.from({ length: 6 }, (_, k) => {
        const r = k * Math.PI / 3;
        return paint(new CylinderGeometry(0.035, 0.045, 1.2, 4)
          .translate(-0.56 + Math.cos(r) * 0.58, 1.23, Math.sin(r) * 0.58), "#573124");
      }),
      paint(new ConeGeometry(0.72, 0.42, 8).translate(-0.56, 2.05, 0), "#3a2a1e"),
      paint(new CylinderGeometry(0.66, 0.66, 0.08, 8).translate(-0.56, 0.64, 0), "#3a2a1e"),
    ])!;
    const raftMesh = new Mesh(raft, this.solid);
    raftMesh.castShadow = true;
    raftMesh.receiveShadow = true;
    raftMesh.layers.enable(1);
    obj.add(raftMesh);
    if (emblemKey) {
      const sculpture = new Mesh(propGeometry(emblemKey).scale(1.18, 1.18, 1.18).translate(0.66, 0.20, 0), this.emblemMat);
      sculpture.castShadow = true;
      sculpture.receiveShadow = true;
      sculpture.layers.enable(1);
      obj.add(sculpture);
      this.pickables.push({ object: sculpture, type: "project", id: p.id });
    }
    const tint = ["#ffb163","#ffe5a6","#ff9b6d","#f8ba79","#8ee6e8","#a2d8ff","#f5aac4","#ffda7a"][i%8];
    const paper = this.lanternMat.clone();
    paper.emissive.set(tint);
    paper.emissiveIntensity = 2.0;
    this.lanterns.push(paper);
    const body = new Mesh(new CylinderGeometry(0.49+0.05*(i%3),0.60,1.22,6+i%5).translate(-0.56,1.24,0),paper);
    body.layers.enable(1);
    obj.add(new Mesh(new TorusGeometry(0.62,0.036,4,16).rotateX(Math.PI/2).translate(-0.56,1.48,0),this.glassMat));
    obj.add(body);
    const base = worldPoint(s, v, W);
    obj.position.copy(base);
    this.group.add(obj);
    const glowPos = base.clone().add(new Vector3(0, 1.95, 0));
    const g = this.glow.add(glowPos, new Color(tint), 14, 2.0);
    this.lights.add(glowPos, new Color(tint), 2.4, false);

    const { tex, aspect } = labelTexture(p.name, p.year);
    const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    sprite.scale.set(7.5, 7.5 / aspect, 1);
    sprite.position.copy(base).add(new Vector3(0, 5.4, 0));
    sprite.renderOrder = 8;
    this.group.add(sprite);
    this.labels.push({ sprite, near: 24, far: 105 });

    this.bobbers.push({ obj, base, phase: i * 1.7, glow: g, label: sprite });
    this.pickables.push({ object: body, type: "project", id: p.id });
    this.pois.push({ s, pos: base.clone().add(new Vector3(0, 2.0, 0)), side, range: 54, strength: 0.44 });
  }

  /** Small candle boats drifting downstream through the dusk stretch. */
  private drifting() {
    const count = this.quality === "low" ? 60 : 150;
    const from = 1790;
    const to = 2800;
    const geo = mergeGeometries([
      paint(new ConeGeometry(0.42, 0.3, 4).rotateX(Math.PI).translate(0, 0.08, 0), "#efe2c8"),
    ])!;
    const mesh = new InstancedMesh(geo, this.instancedMat, count);
    mesh.frustumCulled = false;
    const r = rng(77);
    const s0 = new Float32Array(count);
    const frac = new Float32Array(count);
    const glows = new Int32Array(count);
    for (let k = 0; k < count; k++) {
      s0[k] = from + r() * (to - from);
      frac[k] = (r() * 2 - 1) * 0.85;
      glows[k] = this.glow.add(new Vector3(0, -1000, 0), WARM, 1.6, 1.3);
    }
    this.group.add(mesh);
    this.drifters = { mesh, s0, frac, glows, from, to };
  }

  // -------------------------------------------------------------------------

  private screen(i: number, p: SceneData["pitches"][number]) {
    const s = screenS(i);
    const side = i % 2 === 0 ? -1 : 1;
    const v = screenCenterV(s, side);
    const ground = waterLevel(s) + 1.3;
    // Size timber cinema frame tightly to media aspect (no dead black wing bars on portrait pitches!)
    const aspect = p.aspect || 16 / 9;
    const isPortrait = aspect < 1.0;
    const h = isPortrait ? 9.4 : 13.0 / aspect;
    const w = isPortrait ? Math.max(5.6, h * aspect) : 13.0;
    const frameW = w + (isPortrait ? 0.85 : 0.9);
    const frameH = h + (isPortrait ? 0.85 : 0.9);
    const lift = isPortrait ? 1.8 : 2.3;
    const f = frameAt(s);
    const face = new Vector3(-side * f.rx * 0.82 - f.tx * 0.57, 0, -side * f.rz * 0.82 - f.tz * 0.57).normalize();
    const yaw = Math.atan2(face.x, face.z);
    const center = worldPoint(s, v, ground + lift + frameH / 2);
    const M = new Matrix4().makeRotationY(yaw).setPosition(center);
    const L = new Matrix4();
    const solid: BufferGeometry[] = [];
    // Stone terrace stage pad anchoring the outdoor cinema
    L.makeTranslation(0, -frameH / 2 - lift + 0.08, 0.2);
    solid.push(paint(new BoxGeometry(frameW + 2.8, 0.28, 3.6), "#625d56").applyMatrix4(L.clone().premultiply(M)));
    // Warm cedar marquee trim backing hugging the screen tightly
    solid.push(paint(new BoxGeometry(frameW + 0.20, frameH + 0.20, 0.28).translate(0, 0, -0.22), "#3a2a1d").applyMatrix4(M));
    solid.push(paint(new BoxGeometry(w + 0.26, h + 0.26, 0.14).translate(0, 0, -0.06), "#d8b478").applyMatrix4(M));
    // Heavy timber truss columns, diagonal knee braces & crossbeams
    for (const px of [-(frameW / 2 + 0.38), frameW / 2 + 0.38]) {
      const ph = lift + frameH + 0.6;
      L.makeTranslation(px, -frameH / 2 - lift + ph / 2, -0.45);
      solid.push(paint(new BoxGeometry(0.42, ph, 0.42), "#473323").applyMatrix4(L.clone().premultiply(M)));
      L.makeRotationX(-0.36).setPosition(px, -frameH / 2 - lift + ph * 0.36, -1.9);
      solid.push(paint(new BoxGeometry(0.26, ph * 0.82, 0.26), "#473323").applyMatrix4(L.clone().premultiply(M)));
    }
    solid.push(paint(new BoxGeometry(frameW + 1.8, 0.38, 0.56).translate(0, frameH / 2 + 0.48, -0.34), "#563d29").applyMatrix4(M));
    solid.push(paint(new BoxGeometry(frameW + 1.2, 0.26, 0.42).translate(0, -frameH / 2 - 0.32, -0.34), "#4a3524").applyMatrix4(M));
    // Timber string-light poles flanking the lawn
    for (const px of [-frameW / 2 - 2.6, frameW / 2 + 2.6]) {
      L.makeTranslation(px, -frameH / 2 - lift + 2.4, 5.2);
      solid.push(paint(new CylinderGeometry(0.11, 0.14, 4.8, 6), "#3a291c").applyMatrix4(L.clone().premultiply(M)));
    }
    // Slatted wooden park benches for the audience
    for (let row = 0; row < 3; row++) {
      for (let k = -1; k <= 1; k++) {
        L.makeRotationY(-Math.PI * 0.5).setPosition(k * 3.6 + (row % 2) * 1.1, -frameH / 2 - lift, 8.2 + row * 2.7);
        solid.push(propGeometry("cinema_bench").applyMatrix4(L.clone().premultiply(M)));
      }
    }
    // projector on a stand behind the audience
    const projLocal = new Vector3(0, -frameH / 2 - lift + 1.6, 16);
    L.makeRotationY(-Math.PI / 2).setPosition(projLocal.x, -frameH / 2 - lift, projLocal.z);
    solid.push(propGeometry("cinema_projector").applyMatrix4(L.clone().premultiply(M)));
    const screenSolid = new Mesh(mergeGeometries(solid)!, this.solid);
    screenSolid.castShadow = true;
    screenSolid.receiveShadow = true;
    screenSolid.layers.enable(1);
    this.group.add(screenSolid);

    // Scrolling amber FBM dusty-light-cone projector beam (clearly visible at dusk)
    const proj = projLocal.clone().applyMatrix4(M);
    const dist = proj.distanceTo(center);
    const beamGeo = new CylinderGeometry(w * 0.56, 0.22, dist, 20, 1, true);
    beamGeo.translate(0, dist / 2, 0);
    const projBeamMat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new Color("#ffe2a8") } },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uColor;
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p){ vec2 i=floor(p),f=fract(p); vec2 u=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),u.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),u.x),u.y); }
        void main() {
          float t = vUv.y;
          float axial = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.75, 1.0, t)) * mix(1.25, 0.45, t);
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.75);
          float dust = 0.65 + 0.50 * n2(vec2(vUv.x * 8.0 + uTime * 0.14, t * 5.5 - uTime * 0.22));
          gl_FragColor = vec4(uColor * (axial * edge * dust * 0.56), 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      fog: false,
    });
    this.projBeamMats.push(projBeamMat);
    const beam = new Mesh(beamGeo, projBeamMat);
    beam.position.copy(proj);
    beam.quaternion.setFromUnitVectors(UP, center.clone().sub(proj).normalize());
    this.group.add(beam);
    const motes = [], random = rng(909+i);
    for(let j=0;j<115;j++) {
      const k = random();
      const point = proj.clone().lerp(center,k);
      motes.push(point.x+(random()-0.5)*k*w*0.45,point.y+(random()-0.5)*h*k,point.z+(random()-0.5)*k*3);
    }
    const dust = new Points(new BufferGeometry().setAttribute("position",new Float32BufferAttribute(motes,3)),
      new PointsMaterial({color:0xffedc5, size:0.06, transparent:true,opacity:0.62,depthWrite:false,blending:AdditiveBlending}));
    this.flecks.push(dust);
    this.group.add(dust);
    this.glow.add(proj.clone().addScaledVector(face, -0.6), new Color("#dfe8ff"), 2.6, 1.5, -1);

    // the screen itself (cleanly fitted inside the landscape frame)
    // Always textured, so that neither the poster nor the video needs a new shader on arrival.
    const mat = new MeshBasicMaterial({ color: new Color(1.18, 1.18, 1.18), map: this.blankScreen });
    mat.toneMapped = false;
    const panel = new Mesh(new PlaneGeometry(w, h), mat);
    panel.position.copy(center).addScaledVector(face, 0.03);
    panel.rotation.y = yaw;
    panel.layers.enable(1);
    this.group.add(panel);

    // string lights across the lawn
    const a = new Vector3(-frameW / 2 - 2.6, -frameH / 2 - lift + 4.7, 5.2).applyMatrix4(M);
    const b = new Vector3(frameW / 2 + 2.6, -frameH / 2 - lift + 4.7, 5.2).applyMatrix4(M);
    for (let k = 0; k <= 14; k++) {
      const t = k / 14;
      const pt = a.clone().lerp(b, t);
      pt.y -= Math.sin(t * Math.PI) * 1.1;
      this.glow.add(pt, new Color("#ffd99a"), 1.05, 1.5);
    }

    this.lights.add(center.clone(), new Color("#ffd39c"), 1.1, false);
    this.screens.push({ panel, center, still: p.poster, loop: p.loop, playing: false });
    this.pickables.push({ object: panel, type: "pitch", id: p.id });
    this.pois.push({ s, pos: center.clone(), side, range: 85, strength: 0.6 });

    const { tex, aspect: la } = labelTexture(p.title, p.year);
    const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    sprite.scale.set(8, 8 / la, 1);
    sprite.position.copy(center).add(new Vector3(0, frameH / 2 + 2.1, 0));
    sprite.renderOrder = 8;
    this.group.add(sprite);
    this.labels.push({ sprite, near: 30, far: 120 });
  }

  // -------------------------------------------------------------------------

  /** A detailed sailing reference to Hope and coastal gulls where the current meets the Pacific. */
  private horizon() {
    const cloth = new MeshStandardMaterial({
      color: "#fff1d2",
      emissive: "#384664",
      emissiveIntensity: 0.48,
      roughness: 0.72,
      side: DoubleSide,
    });
    const sail = new BufferGeometry();
    sail.setAttribute("position", new Float32BufferAttribute([
      0.15,1.1,0, 0.05,8.4,0, -1.8,1.15,-0.55,
      -1.8,1.15,-0.55, 0.05,8.4,0, -3.5,1.2,-0.55,
      0.35,1.1,0, 0.15,7.4,0, 1.7,1.08,-0.38,
      1.7,1.08,-0.38, 0.15,7.4,0, 3.1,1.05,-0.32,
    ], 3));
    sail.computeVertexNormals();
    const hull = new Mesh(mergeGeometries([
      boatGeometry("#faf1dc").scale(2.05, 1.65, 1.35),
      paint(new BoxGeometry(2.6, 0.45, 1.25).translate(-0.3, 0.62, 0), "#eee6d6"),
      paint(new CylinderGeometry(0.045, 0.075, 8.8, 6).translate(0.15, 4.4, 0), "#865730"),
      paint(new CylinderGeometry(0.035, 0.045, 3.7, 5).rotateZ(Math.PI / 2).translate(-1.65, 1.1, 0), "#734826"),
      paint(new CylinderGeometry(0.014, 0.014, 8.6, 4).rotateX(0.13).translate(0.15, 4.4, 0.6), "#b5ada0"),
      paint(new CylinderGeometry(0.014, 0.014, 8.6, 4).rotateX(-0.13).translate(0.15, 4.4, -0.6), "#b5ada0"),
    ])!, this.solid);
    const wakeMat = new MeshBasicMaterial({ color: "#cde8ee", transparent: true, opacity: 0.35, depthWrite: false, side: DoubleSide });
    const wake = new BufferGeometry();
    wake.setAttribute("position", new Float32BufferAttribute([
      -3.8, 0.04, 0.25, -10.5, 0.04, 1.9, -4.1, 0.04, 0,
      -3.8, 0.04, -0.25, -4.1, 0.04, 0, -10.5, 0.04, -1.9,
    ], 3));
    this.yacht.add(hull, new Mesh(sail, cloth), new Mesh(wake, wakeMat));
    this.yachtBeacon = new Vector3(0, -1000, 0);
    this.yachtBeaconIdx = this.glow.add(this.yachtBeacon, WARM, 2.2, 1.2, -1);
    this.condor.add(new Mesh(propGeometry("condor", 0, 0, true).scale(1.3, 1.3, 1.3), this.solid));
    const gullCount = this.quality === "low" ? 4 : 7;
    const gullMesh = new InstancedMesh(propGeometry("seagull", 0, 0, true), this.instancedMat, gullCount);
    gullMesh.frustumCulled = false;
    const coastF = frameAt(2790);
    this.gulls = { mesh: gullMesh, center: new Vector3(coastF.x, waterLevel(2790) + 18, coastF.z) };
    this.group.add(this.yacht, this.condor, gullMesh);
  }

  private rapids() {
    const rand = rng(673);
    const rock = new MeshStandardMaterial({vertexColors:true,roughness:0.39,flatShading:true});
    const white = new MeshBasicMaterial({color:"#c9edee", transparent:true, opacity:0.57, depthWrite:false, side:DoubleSide});
    // Two meltwater threads converging into the Andean spring upstream of the pool.
    const meltMat = new MeshBasicMaterial({ color: "#d5eff2", transparent: true, opacity: 0.44, depthWrite: false, side: DoubleSide });
    const meltStrips: number[] = [];
    for (const side of [-1, 1]) {
      for (let s = -40; s < -6; s += 2) {
        const s1 = s + 2;
        const t0 = (s + 40) / 34;
        const t1 = (s1 + 40) / 34;
        const v0 = side * Math.max(0.5, (-s) * 0.36 + Math.sin(s * 0.25) * 1.1);
        const v1 = side * Math.max(0.4, (-s1) * 0.36 + Math.sin(s1 * 0.25) * 1.1);
        const w0 = 0.04 + Math.sin(t0 * Math.PI) * 0.42;
        const w1 = 0.04 + Math.sin(t1 * Math.PI) * 0.42;
        const h0 = Math.max(waterLevel(s) + 0.06, heightAt(s, v0) + 0.08);
        const h1 = Math.max(waterLevel(s1) + 0.06, heightAt(s1, v1) + 0.08);
        const a0 = worldPoint(s, v0 - w0, h0);
        const b0 = worldPoint(s, v0 + w0, h0);
        const a1 = worldPoint(s1, v1 - w1, h1);
        const b1 = worldPoint(s1, v1 + w1, h1);
        meltStrips.push(...a0.toArray(), ...b0.toArray(), ...a1.toArray(), ...b0.toArray(), ...b1.toArray(), ...a1.toArray());
      }
    }
    this.group.add(new Mesh(new BufferGeometry().setAttribute("position", new Float32BufferAttribute(meltStrips, 3)), meltMat));
    // Overlapping mossy wet spring boulders & whitewater cascade ledge masking #top origin bowtie V-notch (s=-16..-3)
    const springRng = rng(404);
    const springRocks: [number, number, number][] = [
      [-14.5, -6.5, 2.8], [-14.0, -2.5, 3.2], [-14.5, 2.0, 3.1], [-14.0, 6.2, 2.9],
      [-12.2, -9.2, 2.6], [-11.5, -4.5, 2.5], [-11.2, 0.2, 2.4], [-11.8, 4.6, 2.6], [-12.0, 9.0, 2.7],
      [-9.2, -10.8, 2.5], [-8.8, -7.2, 2.1], [-8.6, 7.2, 2.2], [-9.0, 10.6, 2.6],
      [-6.4, -10.4, 2.3], [-6.2, 10.2, 2.4],
    ];
    springRocks.forEach(([ss, sv, sz]) => {
      const hR = Math.max(waterLevel(ss) - 0.1, heightAt(ss, sv) - sz * 0.22);
      const q = new Quaternion().setFromEuler(new Euler((springRng() - 0.5) * 0.35, springRng() * Math.PI * 2, (springRng() - 0.5) * 0.35));
      const m = new Matrix4().compose(worldPoint(ss, sv, hR), q, new Vector3(sz * 1.25, sz * 0.78, sz * 1.15));
      this.quayTransforms.push(m);
    });
    // Soft aerated cascading trickle sheet bridging meltwater threads across spring rock ledge
    const springFoam: number[] = [];
    for (let k = -3; k <= 3; k++) {
      const fv = k * 1.35 + (springRng() - 0.5) * 0.4;
      const wF = 0.55 + springRng() * 0.45;
      const a0 = worldPoint(-14.2, fv - wF, waterLevel(-14.2) + 0.35);
      const b0 = worldPoint(-14.2, fv + wF, waterLevel(-14.2) + 0.35);
      const a1 = worldPoint(-4.5, fv * 1.3 - wF * 1.4, waterLevel(-4.5) + 0.08);
      const b1 = worldPoint(-4.5, fv * 1.3 + wF * 1.4, waterLevel(-4.5) + 0.08);
      springFoam.push(...a0.toArray(), ...b0.toArray(), ...a1.toArray(), ...b0.toArray(), ...b1.toArray(), ...a1.toArray());
    }
    this.group.add(new Mesh(
      new BufferGeometry().setAttribute("position", new Float32BufferAttribute(springFoam, 3)),
      new MeshBasicMaterial({ color: "#d8eef0", transparent: true, opacity: 0.36, depthWrite: false, side: DoubleSide }),
    ));
    for (const s of WATERFALLS) {
      const parts: BufferGeometry[] = [];
      const strips: number[] = [];
      for (let i=0;i<32;i++) {
        const p = s-9+rand()*23, side = i%2?1:-1;
        const center = worldPoint(p,side*halfWidth(p)*(0.86+rand()*0.29),waterLevel(p)-0.25);
        const size = .34+rand()*1.1;
        const b = rockGeometry().rotateY(i*2.39).scale(size,size*.78,size*1.38);
        parts.push(paint(b.translate(center.x,center.y,center.z),i%3?"#5e6062":"#45494e"));
      }
      // Quixel granite cliff buttresses framing each waterfall lip
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const ps = s - 2.5 + k * 2.1;
          const R = halfWidth(ps);
          const center = worldPoint(ps, side * (R * 0.92 + k * 0.6), waterLevel(ps) - 0.65);
          const size = 1.4 + rand() * 1.5;
          const bm = new Matrix4()
            .makeRotationFromEuler(new Euler((rand() - 0.5) * 0.35, k * 1.4 + side, -side * (0.28 + rand() * 0.25)))
            .scale(new Vector3(size * 1.24, size * 0.88, size * 1.24));
          bm.setPosition(center);
          this.cliffTransforms.push({ m: bm, c: new Color("#646970") });
        }
      }
      for(let i=0;i<13;i++) {
        const v = (rand()-0.5)*6.8;
        const start = s-7+rand()*6;
        for(let j=0;j<9;j++) {
          const p = start+j*1.4, x=v+0.13*Math.sin(j*1.2+i);
          const a = worldPoint(p,x,waterLevel(p)+0.22);
          const b = worldPoint(p+1.4,x,waterLevel(p+1.4)+0.24);
          const w = 0.025+0.17*rand();
          strips.push(...a.toArray(),...b.toArray(),...worldPoint(p,x+w,a.y).toArray());
        }
      }
      this.group.add(new Mesh(mergeGeometries(parts)!,rock));
      this.group.add(new Mesh(new BufferGeometry().setAttribute("position",new Float32BufferAttribute(strips,3)),white));
    }
  }

  private lighthouse() {
    const s = S.lighthouse;
    const v = lighthouseV();
    const ground = waterLevel(s) + 19;
    const M = riverMatrix(s, v, ground);
    const solid: BufferGeometry[] = [];
    const tower = new CylinderGeometry(1.6, 2.3, 15, 14, 10).toNonIndexed();
    tower.translate(0, 7.5, 0);
    const pos = tower.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const red = new Color("#98342b");
    const white = new Color("#e4ddd2");
    for (let k = 0; k < pos.count; k += 3) {
      const y = (pos.getY(k) + pos.getY(k + 1) + pos.getY(k + 2)) / 3;
      const c = Math.floor(y / 2.5) % 2 === 0 ? white : red;
      for (let j = 0; j < 3; j++) cols.set([c.r, c.g, c.b], (k + j) * 3);
    }
    tower.setAttribute("color", new (pos.constructor as any)(cols, 3));
    tower.deleteAttribute("uv");
    solid.push(tower.applyMatrix4(M));
    const L = new Matrix4();
    const at = (g: BufferGeometry, hex: string, y: number) => {
      L.makeTranslation(0, y, 0);
      solid.push(paint(g, hex).applyMatrix4(L.clone().premultiply(M)));
    };
    at(new CylinderGeometry(2.5, 2.5, 0.4, 14), "#2d2b2b", 15.2);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      L.makeTranslation(Math.cos(a) * 2.35, 15.85, Math.sin(a) * 2.35);
      solid.push(paint(new CylinderGeometry(0.05, 0.05, 0.95, 5), "#2d2b2b").applyMatrix4(L.clone().premultiply(M)));
    }
    at(new CylinderGeometry(1.75, 1.75, 0.3, 12), "#2d2b2b", 17.6);
    at(new ConeGeometry(1.8, 1.6, 12), "#752a23", 18.6);
    // Unified, deeply embedded coastal granite/basalt crag clusters wrapping headland all the way below waterLevel - 1.5
    const Wcoast = waterLevel(s);
    const cliffRng = rng(881);
    const slopeQ = new Quaternion();
    const tiltQ = new Quaternion();
    const slopeNorm = new Vector3();
    const placeCrag = (cs: number, cv: number, sz: number, embedFrac: number, shadeHex: string, forceSubmerge = false) => {
      const h0 = heightAt(cs, cv);
      const f = frameAt(cs);
      const dhds = (heightAt(cs + 1.5, cv) - heightAt(cs - 1.5, cv)) / 3.0;
      const dhdv = (heightAt(cs, cv + 1.5) - heightAt(cs, cv - 1.5)) / 3.0;
      slopeNorm.set(-f.tx * dhds - f.rx * dhdv, 1.0, -f.tz * dhds - f.rz * dhdv).normalize();
      const hugNorm = new Vector3(0, 1, 0).lerp(slopeNorm, 0.72).normalize();
      slopeQ.setFromUnitVectors(UP, hugNorm);
      tiltQ.setFromEuler(new Euler((cliffRng() - 0.5) * 0.42, cliffRng() * Math.PI * 2, (cliffRng() - 0.5) * 0.42));
      slopeQ.multiply(tiltQ);
      const sx = sz * (1.28 + cliffRng() * 0.30);
      const sy = sz * (forceSubmerge ? (1.18 + cliffRng() * 0.34) : (0.96 + cliffRng() * 0.34));
      const szz = sz * (1.22 + cliffRng() * 0.30);
      const baseY = forceSubmerge ? Math.min(h0 - sy * 0.25, Wcoast + sy * 0.28) : (h0 - sy * embedFrac);
      const cr = worldPoint(cs, cv, baseY);
      const cm2 = new Matrix4().compose(cr, slopeQ, new Vector3(sx, sy, szz));
      this.cliffTransforms.push({ m: cm2, c: new Color(shadeHex) });
    };
    const wetPalette = ["#353a42", "#3b4049", "#424852", "#2f343b"];
    const granitePalette = ["#444952", "#4c515a", "#555a63", "#3e434b", "#5c616a"];
    // Continuous submerged/shoreline basalt skirt (dv: -38..-16 down to y = waterLevel - 1.5) eliminating exposed grey wedge
    const skirtBands: [number, number, number, number][] = [
      [-42, -16, 4.8, 2], [-38, -22, 5.2, 2], [-34, -29, 5.4, 2], [-28, -34, 5.6, 2],
      [-20, -37, 5.8, 3], [-12, -38, 5.8, 3], [-4, -37, 5.6, 3], [5, -36, 5.4, 2],
      [13, -34, 5.0, 2], [20, -30, 4.6, 2],
      // Secondary face wall plugging mid-wedge right beneath upper crag overhang
      [-26, -24, 5.2, 2], [-18, -25, 5.4, 2], [-10, -25, 5.5, 2], [-2, -25, 5.4, 2], [6, -24, 5.0, 2],
    ];
    skirtBands.forEach(([ds, dv, baseSz, count], bi) => {
      for (let c = 0; c < count; c++) {
        const cs = s + ds + (c - (count - 1) * 0.5) * 4.2 + (cliffRng() - 0.5) * 2.2;
        const cv = v + dv + (cliffRng() - 0.5) * 3.8;
        const sz = baseSz * (0.86 + cliffRng() * 0.30);
        placeCrag(cs, cv, sz, 0.44, wetPalette[(bi + c) % wetPalette.length], dv <= -30);
      }
    });
    // Mid-to-upper headland cliff wall & rim
    const cliffBands: [number, number, number, number, number][] = [
      [-32, -26, 3.8, 0.52, 2], [-25, -24, 4.3, 0.55, 3], [-18, -22, 4.5, 0.56, 3], [-10, -21, 4.6, 0.56, 3],
      [-2, -21, 4.7, 0.56, 3], [6, -21, 4.6, 0.56, 3], [14, -22, 4.4, 0.55, 3], [22, -24, 3.9, 0.53, 2],
      [-28, -14, 4.0, 0.58, 2], [-19, -12, 4.4, 0.60, 3], [-10, -10, 4.6, 0.62, 3], [0, -10, 4.5, 0.62, 3],
      [10, -11, 4.3, 0.60, 3], [20, -14, 3.9, 0.57, 2],
      [-16, -2, 3.6, 0.64, 2], [-6, 0, 3.7, 0.66, 2], [4, -1, 3.6, 0.64, 2], [14, -3, 3.4, 0.62, 2],
    ];
    cliffBands.forEach(([ds, dv, baseSz, embed, count], bi) => {
      for (let c = 0; c < count; c++) {
        const cs = s + ds + (c - (count - 1) * 0.5) * 3.8 + (cliffRng() - 0.5) * 2.2;
        const cv = v + dv + (cliffRng() - 0.5) * 4.4;
        const sz = baseSz * (0.82 + cliffRng() * 0.36);
        const shade = granitePalette[(bi + c) % granitePalette.length];
        placeCrag(cs, cv, sz, embed, shade, false);
      }
    });
    // Detailed Blender keeper's cottage
    L.makeRotationY(0.18).setPosition(5.8, -0.2, 2.8);
    const cm = L.clone().premultiply(M);
    solid.push(propGeometry("lighthouse_keeper").applyMatrix4(cm));
    const windows: BufferGeometry[] = [];
    addPropWindows("lighthouse_keeper", cm, windows);
    const lighthouseMesh = new Mesh(mergeGeometries(solid)!, this.solid);
    lighthouseMesh.name = "lighthouse-headland";
    lighthouseMesh.castShadow = true;
    lighthouseMesh.receiveShadow = true;
    lighthouseMesh.layers.enable(1);
    this.group.add(lighthouseMesh);
    if (windows.length) {
      const winMesh = new Mesh(mergeGeometries(windows)!, this.windowMat);
      winMesh.receiveShadow = true;
      this.group.add(winMesh);
    }

    const lamp = new Vector3(0, 16.5, 0).applyMatrix4(M);
    const glass = new Mesh(new CylinderGeometry(1.25, 1.25, 2.0, 12), this.glassMat);
    glass.position.copy(lamp);
    this.group.add(glass);
    // Tight core glow + smooth exponential-falloff radial halo (zero hard circular disc ring)
    this.glow.add(lamp, new Color("#ffe2a8"), 5.2, 1.35, -1);
    const haloMat = new ShaderMaterial({
      uniforms: { uColor: { value: new Color("#ffdfb0") } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mv.xy += position.xy;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float fall = pow(max(1.0 - r, 0.0), 3.0) * exp(-r * r * 3.8);
          gl_FragColor = vec4(uColor * fall * 0.55, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    const halo = new Mesh(new PlaneGeometry(34, 34), haloMat);
    halo.position.copy(lamp);
    halo.renderOrder = 6;
    this.group.add(halo);
    this.lights.add(lamp, new Color("#ffe2a8"), 3.2);

    // Dual soft volumetric FBM rotating lighthouse beams with coastal mist scatter
    const beams = new Group();
    const beamMat = new ShaderMaterial({
      uniforms: { uColor: { value: new Color("#ffefca") }, uLevel: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uLevel;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p){ vec2 i=floor(p),f=fract(p); vec2 u=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),u.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),u.x),u.y); }
        void main() {
          float t = vUv.y;
          float along = exp(-t * 2.8) * smoothstep(0.0, 0.04, t);
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
          float mist = 0.72 + 0.42 * n2(vec2(t * 7.0 - uTime * 0.16, vUv.x * 5.0 + uTime * 0.09));
          float core = mix(0.65, 1.45, pow(edge, 3.0) * (1.0 - t));
          gl_FragColor = vec4(uColor * along * edge * mist * core * uLevel, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
    });
    for (const dir of [1, -1]) {
      // radiusTop is the far end once translated: the cone opens away from the lamp
      const g = new CylinderGeometry(14, 0.45, 220, 24, 1, true);
      g.translate(0, 110, 0);
      g.rotateZ((dir * Math.PI) / 2);
      beams.add(new Mesh(g, beamMat));
    }
    this.beamMat = beamMat;
    beams.position.copy(lamp);
    this.group.add(beams);
    this.beams = beams;
    this.pickables.push({ object: glass, type: "contact", id: "contact" });
    this.pois.push({ s: S.mouth, pos: lamp.clone(), side: 1, range: 220, strength: 0.32 });
  }

  // -------------------------------------------------------------------------

  update(time: number, camPos: Vector3, a: Atmosphere, position: number, animate: boolean) {
    // Skip distant architecture and subpixel lamp heads. Animated groups
    // and explicitly managed effects keep their own visibility rules.
    for (const o of this.group.children) {
      if (!(o instanceof Mesh) || o instanceof InstancedMesh || o.material.transparent ||
          this.markers.includes(o)) continue;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const sphere = o.geometry.boundingSphere!;
      const range = sphere.radius < 1 ? 285 : a.fogFar;
      this.tmp.copy(sphere.center).applyQuaternion(o.quaternion).add(o.position);
      o.visible = this.tmp.distanceToSquared(camPos) < (range+sphere.radius)**2;
    }
    this.condor.visible = position < 85;
    if (this.condor.visible) {
      const arc = time * 0.15;
      this.condor.position.set(-14 + 42 * Math.sin(arc), 291 + 4 * Math.sin(2 * arc), 51 + 31 * Math.cos(arc));
      this.condor.rotation.set(0, arc, 0.24 * Math.cos(arc));
    }
    this.yacht.visible = position > 2350;
    if (this.yacht.visible) {
      const f = frameAt(2820);
      const v = 15 + 12 * Math.sin(time * 0.06);
      this.yacht.position.set(f.x + f.rx*v, waterLevel(2820) + 0.18 + 0.13*Math.sin(time), f.z + f.rz*v);
      this.yacht.rotation.set(0.14 + 0.04 * Math.cos(time), 0.42, 0.10 * Math.sin(time * 0.7));
      if (this.yachtBeaconIdx >= 0 && this.yachtBeacon) {
        this.yachtBeacon.copy(this.yacht.position).add(new Vector3(0, 1.5, 0));
        this.glow.set(this.yachtBeaconIdx, this.yachtBeacon);
      }
    }
    if (this.gulls) {
      this.gulls.mesh.visible = position > 2350;
      if (this.gulls.mesh.visible) {
        const o = this.driftPose;
        for (let k = 0; k < this.gulls.mesh.count; k++) {
          const ang = time * (0.18 + 0.03 * (k % 3)) + k * 1.05;
          const rad = 18 + (k % 3) * 11;
          o.position.set(
            this.gulls.center.x + Math.cos(ang) * rad,
            this.gulls.center.y + (k % 4) * 2.5 + Math.sin(time * 1.4 + k) * 0.9,
            this.gulls.center.z + Math.sin(ang) * rad,
          );
          o.rotation.set(0.08 * Math.sin(time * 2 + k), -ang, 0.22);
          o.scale.setScalar(1.25);
          o.updateMatrix();
          this.gulls.mesh.setMatrixAt(k, o.matrix);
        }
        this.gulls.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    const lamps = a.lamps;
    this.windowMat.emissiveIntensity = 0.28 + 2.0 * lamps;
    this.markers.forEach((o,i) => {o.visible = position>1190 && position<1920; o.rotation.z=0.08*Math.sin(time*1.2+i);});
    this.flecks.forEach((o,i) => {o.visible = Math.abs(position-screenS(i))<145; o.position.y=0.31*Math.sin(0.6*time+i);});
    this.projBeamMats.forEach(m => { m.uniforms.uTime.value = time; });
    this.lanterns.forEach((mat,i) => {
      const active = 1-smoothstep(5,35,Math.abs(position-lanternS(i,this.lanterns.length)));
      mat.emissiveIntensity = 1.25 + 1.8*lamps + active*2.4;
    });
    for (const bt of this.boats) {
      bt.obj.position.y = bt.baseY + Math.sin(time * 1.05 + bt.phase) * 0.07;
      bt.obj.rotation.z = Math.sin(time * 0.8 + bt.phase) * 0.025;
    }

    for (const b of this.bobbers) {
      b.obj.visible = b.base.distanceToSquared(camPos) <= 400 ** 2;
      if (!b.obj.visible) continue;
      const y = Math.sin(time * 1.1 + b.phase) * 0.12;
      b.obj.position.set(b.base.x, b.base.y + y, b.base.z);
      b.obj.rotation.set(Math.sin(time * 0.9 + b.phase) * 0.04, time * 0.05 + b.phase, Math.cos(time * 0.8 + b.phase) * 0.04);
      this.tmp.copy(b.obj.position).y += 1.95;
      this.glow.set(b.glow, this.tmp);
      if (b.label) b.label.position.set(b.base.x, b.base.y + 5.4 + y, b.base.z);
    }

    for (const l of this.labels) {
      const d = l.sprite.position.distanceTo(camPos);
      const o = smoothstep(l.far, l.far * 0.7, d) * smoothstep(l.near * 0.4, l.near, d);
      (l.sprite.material as SpriteMaterial).opacity = o;
      l.sprite.visible = o > 0.01;
    }

    if (this.drifters) this.drifters.mesh.visible = position > 1330;
    if (this.drifters?.mesh.visible) {
      const { mesh, s0, frac, glows, from, to } = this.drifters;
      const span = to - from;
      const o = this.driftPose;
      for (let k = 0; k < s0.length; k++) {
        const s = from + ((s0[k] - from + time * 1.15) % span);
        const R = halfWidth(s);
        const f = frameAt(s);
        const v = frac[k] * R;
        const W = waterLevel(s);
        o.position.set(f.x + f.rx * v, W + Math.sin(time * 1.3 + k) * 0.05, f.z + f.rz * v);
        o.rotation.set(0, k, 0);
        o.updateMatrix();
        mesh.setMatrixAt(k, o.matrix);
        this.tmp.copy(o.position).y += 0.45;
        this.glow.set(glows[k], this.tmp);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    if (this.beams) {
      this.beams.visible = position > 2030;
      if (this.beams.visible) this.beams.rotation.y = time * 0.36;
    }
    if (this.beamMat) {
      this.beamMat.uniforms.uLevel.value = 0.26 * a.lamps;
      this.beamMat.uniforms.uTime.value = time;
    }

    for (const sc of this.screens) {
      const d = sc.center.distanceTo(camPos);
      if (d < 550 && !sc.requested) {
        sc.requested = true;
        new TextureLoader().load(sc.still, t => {
          t.colorSpace = SRGBColorSpace;
          // Decoding happens off the main thread here, and inside a frame otherwise.
          const show = () => {
            if (this.disposed) return t.dispose();
            sc.poster = t;
            if (sc.videoTex) return;
            (sc.panel.material as MeshBasicMaterial).map = t;
            this.invalidate();
          };
          (t.image as HTMLImageElement).decode().then(show, show);
        });
      }
      if (sc.video && d > 440) {
        const mat = sc.panel.material as MeshBasicMaterial;
        mat.map = sc.poster ?? this.blankScreen;
        mat.needsUpdate = true;
        sc.video.pause();
        sc.video.removeAttribute("src");
        sc.video.load();
        sc.video = undefined;
        sc.videoTex?.dispose();
        sc.videoTex = undefined;
        sc.playing = false;
      }
      if (animate && d < 180 && !sc.playing && !sc.denied) this.playScreen(sc);
      else if ((!animate || d > 230) && sc.playing) {
        sc.video?.pause();
        sc.playing = false;
      }
    }
  }

  private playScreen(sc: Landmarks["screens"][number]) {
    sc.playing = true;
    if (!sc.video) {
      const v = document.createElement("video");
      v.src = sc.loop;
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.preload = "auto";
      v.setAttribute("muted", "");
      v.setAttribute("playsinline", "");
      sc.video = v;
      v.addEventListener(
        "playing",
        () => {
          if (this.disposed || sc.video !== v) return;
          if (!sc.videoTex) {
            sc.videoTex = new VideoTexture(v);
            sc.videoTex.colorSpace = SRGBColorSpace;
          }
          const m = sc.panel.material as MeshBasicMaterial;
          m.map = sc.videoTex;
          m.needsUpdate = true;
        },
        { once: true },
      );
    }
    const current = sc.video;
    current.play().catch(() => {
      if (!sc.playing || sc.video !== current) return;
      sc.denied = true;
      sc.playing = false;
    });
  }

  private disposed = false;
  dispose() {
    this.disposed = true;
    this.pauseAll();
    this.craftTex?.dispose();
    this.craftPbrTex?.dispose();
    this.windowTex?.dispose();
    this.blankScreen.dispose();
    this.projBeamMats.forEach(m => m.dispose());
    this.instancedMat.dispose();
    for (const sc of this.screens) {
      sc.video?.removeAttribute("src");
      sc.video?.load();
      if (sc.videoTex) sc.poster?.dispose();
    }
  }

  pauseAll() {
    for (const sc of this.screens) {
      sc.video?.pause();
      sc.playing = false;
    }
  }
}

