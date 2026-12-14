// The places along the river that carry content: a village with a dock for each company,
// a floating lantern for each project, an open-air cinema screen for each pitch, and the
// lighthouse at the mouth.

import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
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
import { addZone, frameAt, halfWidth, heightAt, riverDepth, waterLevel } from "./river";
import { labelTexture, signTexture } from "./textures";
import { paint } from "./vegetation";
import { WaterLights } from "./water";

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
    addZone({ s, v: villageCenterV(s, dockSide(i)), r: 36, lift: 1.4 });
  });
  data.pitches.forEach((_, i) => {
    const s = screenS(i);
    addZone({ s, v: screenCenterV(s, i % 2 === 0 ? -1 : 1), r: 26, lift: 1.3 });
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

export class Landmarks {
  readonly group = new Group();
  readonly pickables: Pickable[] = [];
  readonly pois: POI[] = [];
  private bobbers: { obj: Object3D; base: Vector3; phase: number; glow: number; label?: Sprite }[] = [];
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
  private drifters?: { mesh: InstancedMesh; s0: Float32Array; frac: Float32Array; glows: Int32Array; from: number; to: number };
  private windowMat = new MeshBasicMaterial({ color: WARM.clone() });
  private lanternMat = new MeshStandardMaterial({ color: "#f8dcae", emissive: "#ffae52", emissiveIntensity: 1.6, roughness: 0.6 });
  private glassMat = new MeshBasicMaterial({ color: new Color(2.4, 2.0, 1.3) });
  private solid = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 });
  private yacht = new Group();
  private condor = new Group();
  private driftPose = new Object3D();
  private tmp = new Vector3();

  constructor(
    private data: SceneData,
    private glow: GlowField,
    private lights: WaterLights,
    private quality: "high" | "low",
  ) {
    this.group.name = "landmarks";
    this.windowMat.toneMapped = false;
    this.glassMat.toneMapped = false;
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
      parts.push(paint(new DodecahedronGeometry(r, 0).scale(1.2, 0.7, 1.1), k % 2 ? "#8d8379" : "#a0958a").applyMatrix4(L.clone().premultiply(M)));
    });
    L.makeTranslation(0.95, 1.2, 0.4);
    parts.push(paint(new CylinderGeometry(0.07, 0.09, 2.4, 5), "#4a3626").applyMatrix4(L.clone().premultiply(M)));
    this.group.add(new Mesh(mergeGeometries(parts)!, this.solid));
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

    // dock: deck reaching into the river on posts
    const deckLen = Math.min(11, R * 0.6 + 4);
    const deckV = side * (R + 2.5 - deckLen / 2);
    riverMatrix(s, deckV, W + 0.85, M);
    solid.push(paint(new BoxGeometry(3.4, 0.28, deckLen), "#8a6a4a").applyMatrix4(M));
    const bed = W - riverDepth(s) - 0.4;
    for (const z of [-deckLen / 2 + 0.4, -deckLen / 6, deckLen / 6, deckLen / 2 - 0.4]) {
      for (const x of [-1.5, 1.5]) {
        const hgt = W + 1.4 - bed;
        L.makeTranslation(x, bed + hgt / 2 - (W + 0.85), z);
        solid.push(paint(new CylinderGeometry(0.16, 0.18, hgt, 6), "#5b4330").applyMatrix4(L.premultiply(M)));
      }
    }
    // moored boat
    riverMatrix(s + 3.6, side * (R - deckLen * 0.55), W + 0.12, M);
    solid.push(boatGeometry(["#e8e2d6", "#2f5d7c", "#b5503a", "#3f6b4a"][i % 4]).applyMatrix4(M));

    // boathouse on the bank
    riverMatrix(s - 1, side * (R + 9), ground, M);
    L.makeRotationY(side > 0 ? 0 : Math.PI);
    const bh = new Matrix4().multiplyMatrices(M, L);
    solid.push(paint(new BoxGeometry(5.2, 3.2, 5).translate(0, 1.6, 0), "#9b7653").applyMatrix4(bh));
    solid.push(paint(roofGeometry(5.6, 5.4).translate(0, 3.2, 0), "#5e3a2c").applyMatrix4(bh));

    // houses on the plot behind, facing the river
    const walls = ["#f1ebe0", "#ead9c4", "#dcc8b0", "#f4e6cf", "#e5ddd0"];
    const roofs = ["#b5543c", "#9a4632", "#7d5a48", "#a8604a"];
    const n = this.quality === "low" ? 4 : 6;
    for (let k = 0; k < n; k++) {
      const ds = -24 + (48 * k) / (n - 1) + (r() - 0.5) * 6;
      const dv = R + 15 + r() * 20;
      const w = 4 + r() * 2.4;
      const d = 4 + r() * 2;
      const h = 2.8 + r() * 1.6;
      riverMatrix(s + ds, side * dv, ground - 0.2, M);
      // face the river: local -Z points to the water for side > 0
      L.makeRotationY((side > 0 ? 0 : Math.PI) + (r() - 0.5) * 0.4);
      const hm = new Matrix4().multiplyMatrices(M, L);
      solid.push(paint(new BoxGeometry(w, h, d).translate(0, h / 2, 0), walls[(k + i) % walls.length]).applyMatrix4(hm));
      solid.push(paint(roofGeometry(w, d).translate(0, h, 0), roofs[(k * 3 + i) % roofs.length]).applyMatrix4(hm));
      solid.push(paint(new BoxGeometry(0.9, 1.7, 0.08).translate(-w * 0.18, 0.85, -d / 2 - 0.03), "#5a3e2a").applyMatrix4(hm));
      for (const wx of [w * 0.22, -w * 0.42]) {
        if (wx < 0 && w < 4.6) continue;
        const win = new PlaneGeometry(0.8, 0.85).rotateY(Math.PI).translate(wx, h * 0.58, -d / 2 - 0.04);
        windows.push(win.applyMatrix4(hm));
      }
    }

    const signPos = this.sign(s - 10, side, c, solid);
    this.pois.push({ s, pos: signPos.clone().add(new Vector3(0, -0.8, 0)), side, range: 135, strength: 0.55 });

    // lamp post by the dock
    const lampPos = worldPoint(s + 5, side * (R + 2.2), ground + 3.6);
    riverMatrix(s + 5, side * (R + 2.2), ground, M);
    solid.push(paint(new CylinderGeometry(0.1, 0.14, 3.6, 6).translate(0, 1.8, 0), "#2c2a28").applyMatrix4(M));
    const lampHead = new Mesh(new BoxGeometry(0.42, 0.5, 0.42), this.glassMat);
    lampHead.position.copy(lampPos);
    this.group.add(lampHead);
    this.glow.add(lampPos, LAMP, 3.2, 1.2, -1);
    this.lights.add(lampPos, LAMP, 1.0);

    const mesh = new Mesh(mergeGeometries(solid)!, this.solid);
    mesh.name = `village-${c.id}`;
    this.group.add(mesh);
    if (windows.length) this.group.add(new Mesh(mergeGeometries(windows)!, this.windowMat));
  }

  /** Painted board on two posts at the river's edge, turned towards boats coming downstream. */
  private sign(signS: number, side: number, c: SceneData["companies"][number], solid: BufferGeometry[]) {
    const R = halfWidth(signS);
    const signV = side * (R + 4.2);
    const signBase = waterLevel(signS) + 1.4;
    const signPos = worldPoint(signS, signV, signBase + 3.2);
    const f = frameAt(signS);
    const face = new Vector3(-f.tx * 0.85 - side * f.rx * 0.55, 0, -f.tz * 0.85 - side * f.rz * 0.55).normalize();
    const yaw = Math.atan2(face.x, face.z);
    const signM = new Matrix4().makeRotationY(yaw).setPosition(signPos);
    const L = new Matrix4();
    const bw = 8.2;
    const bhgt = 2.9;
    solid.push(paint(new BoxGeometry(bw + 0.4, bhgt + 0.4, 0.25), "#4a3626").applyMatrix4(signM));
    for (const px of [-bw * 0.36, bw * 0.36]) {
      L.makeTranslation(px, -2.2, -0.05);
      solid.push(paint(new CylinderGeometry(0.16, 0.18, 4.6, 6), "#4a3626").applyMatrix4(L.premultiply(signM)));
    }
    const tex = signTexture(c.name, c.sign, c.accent);
    const board = new Mesh(
      new PlaneGeometry(bw, bhgt),
      new MeshStandardMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.85 }),
    );
    board.position.copy(signPos).addScaledVector(face, 0.14);
    board.rotation.y = yaw;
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

    // cabin on the bank, facing the river
    riverMatrix(s + 2, side * (R + 13), ground - 0.2, M);
    L.makeRotationY(side > 0 ? 0 : Math.PI);
    const cm = new Matrix4().multiplyMatrices(M, L);
    const cw = 7;
    const cd = 4.6;
    const ch = 3.2;
    solid.push(paint(new BoxGeometry(cw, ch, cd).translate(0, ch / 2, 0), "#e9e3d6").applyMatrix4(cm));
    solid.push(paint(roofGeometry(cw, cd).translate(0, ch, 0), "#3f5f6e").applyMatrix4(cm));
    solid.push(paint(new BoxGeometry(0.95, 1.8, 0.08).translate(-cw * 0.28, 0.9, -cd / 2 - 0.03), "#4f3a2a").applyMatrix4(cm));
    for (const wx of [cw * 0.08, cw * 0.32]) windows.push(new PlaneGeometry(1.1, 0.8).rotateY(Math.PI).translate(wx, ch * 0.6, -cd / 2 - 0.04).applyMatrix4(cm));
    // satellite dish on a mast beside the cabin, tilted up towards the sky
    riverMatrix(s - 4, side * (R + 9.5), ground - 0.2, M);
    solid.push(paint(new CylinderGeometry(0.12, 0.16, 4.2, 6).translate(0, 2.1, 0), "#6d6a66").applyMatrix4(M));
    const dish = new SphereGeometry(1.6, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.3);
    dish.scale(1, 0.7, 1).rotateX(Math.PI); // a shallow bowl, open side up
    const feed = new CylinderGeometry(0.05, 0.05, 1.3, 5).translate(0, 0.65, 0);
    const tilt = new Matrix4().makeRotationX(side > 0 ? -0.75 : 0.75).premultiply(new Matrix4().makeRotationY(0.6)).setPosition(0, 4.5, 0);
    solid.push(paint(dish, "#f2f0ec").applyMatrix4(tilt.clone().premultiply(M)));
    solid.push(paint(feed, "#6d6a66").applyMatrix4(tilt.clone().premultiply(M)));

    const signPos = this.sign(s - 10, side, c, solid);
    this.pois.push({ s, pos: signPos.clone().add(new Vector3(0, -0.8, 0)), side, range: 135, strength: 0.55 });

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
    this.group.add(mesh);
    this.group.add(new Mesh(mergeGeometries(windows)!, this.windowMat));
  }

  // -------------------------------------------------------------------------

  private lantern(i: number, count: number, p: SceneData["projects"][number]) {
    const s = lanternS(i, count);
    const side = i % 2 === 0 ? 1 : -1;
    const R = halfWidth(s);
    const v = side * R * 0.4;
    const W = waterLevel(s);
    const obj = new Group();
    const raft = mergeGeometries([
      paint(new CylinderGeometry(1.35, 1.2, 0.34, 9), "#7a5a3c"),
      paint(new CylinderGeometry(0.1, 0.1, 0.5, 5).translate(0, 0.42, 0), "#3a2a1e"),
      ...Array.from({ length: 6 }, (_, k) => {
        const r = k * Math.PI / 3;
        return paint(new CylinderGeometry(0.035, 0.045, 1.2, 4)
          .translate(Math.cos(r) * 0.58, 1.23, Math.sin(r) * 0.58), "#573124");
      }),
      paint(new ConeGeometry(0.72, 0.42, 8).translate(0, 2.05, 0), "#3a2a1e"),
      paint(new CylinderGeometry(0.66, 0.66, 0.08, 8).translate(0, 0.64, 0), "#3a2a1e"),
    ])!;
    obj.add(new Mesh(raft, this.solid));
    const body = new Mesh(new CylinderGeometry(0.58, 0.58, 1.15, 10).translate(0, 1.22, 0), this.lanternMat);
    obj.add(body);
    const base = worldPoint(s, v, W);
    obj.position.copy(base);
    this.group.add(obj);
    const glowPos = base.clone().add(new Vector3(0, 1.3, 0));
    const g = this.glow.add(glowPos, WARM, 9, 1.6);
    this.lights.add(glowPos, WARM, 1.6, false);

    const { tex, aspect } = labelTexture(p.name, p.year);
    const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    sprite.scale.set(7, 7 / aspect, 1);
    sprite.position.copy(base).add(new Vector3(0, 4.1, 0));
    sprite.renderOrder = 8;
    this.group.add(sprite);
    this.labels.push({ sprite, near: 22, far: 95 });

    this.bobbers.push({ obj, base, phase: i * 1.7, glow: g, label: sprite });
    this.pickables.push({ object: body, type: "project", id: p.id });
    this.pois.push({ s, pos: base.clone().add(new Vector3(0, 1.4, 0)), side, range: 70, strength: 0.4 });
  }

  /** Small candle boats drifting downstream through the dusk stretch. */
  private drifting() {
    const count = this.quality === "low" ? 60 : 150;
    const from = 1790;
    const to = 2800;
    const geo = mergeGeometries([
      paint(new ConeGeometry(0.42, 0.3, 4).rotateX(Math.PI).translate(0, 0.08, 0), "#efe2c8"),
    ])!;
    const mesh = new InstancedMesh(geo, this.solid, count);
    mesh.frustumCulled = false;
    const r = rng(77);
    const s0 = new Float32Array(count);
    const frac = new Float32Array(count);
    const glows = new Int32Array(count);
    for (let k = 0; k < count; k++) {
      s0[k] = from + r() * (to - from);
      frac[k] = (r() * 2 - 1) * 0.85;
      glows[k] = this.glow.add(new Vector3(), WARM, 1.6, 1.3);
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
    const aspect = p.aspect || 16 / 9;
    const h = aspect >= 1 ? 13 / aspect : 10.5;
    const w = aspect >= 1 ? 13 : 10.5 * aspect;
    const lift = 2.2;
    const f = frameAt(s);
    const face = new Vector3(-side * f.rx * 0.82 - f.tx * 0.57, 0, -side * f.rz * 0.82 - f.tz * 0.57).normalize();
    const yaw = Math.atan2(face.x, face.z);
    const center = worldPoint(s, v, ground + lift + h / 2);
    const M = new Matrix4().makeRotationY(yaw).setPosition(center);
    const L = new Matrix4();
    const solid: BufferGeometry[] = [];
    solid.push(paint(new BoxGeometry(w + 0.7, h + 0.7, 0.3).translate(0, 0, -0.2), "#1b1a1d").applyMatrix4(M));
    for (const px of [-(w / 2 + 0.2), w / 2 + 0.2]) {
      const ph = lift + h + 0.4;
      L.makeTranslation(px, -h / 2 - lift + ph / 2, -0.45);
      solid.push(paint(new BoxGeometry(0.32, ph, 0.32), "#2a2725").applyMatrix4(L.clone().premultiply(M)));
    }
    // benches for the audience
    for (let row = 0; row < 3; row++) {
      for (let k = -1; k <= 1; k++) {
        L.makeTranslation(k * 3.4 + (row % 2) * 1.2, -h / 2 - lift + 0.25, 8 + row * 2.6);
        solid.push(paint(new BoxGeometry(2.4, 0.42, 0.7), "#6b4e36").applyMatrix4(L.clone().premultiply(M)));
      }
    }
    // projector on a stand behind the audience
    const projLocal = new Vector3(0, -h / 2 - lift + 1.6, 16);
    L.makeTranslation(projLocal.x, projLocal.y, projLocal.z);
    solid.push(paint(new BoxGeometry(0.8, 0.6, 1.1), "#2b2b30").applyMatrix4(L.clone().premultiply(M)));
    L.makeTranslation(projLocal.x, projLocal.y - 0.8, projLocal.z);
    solid.push(paint(new CylinderGeometry(0.07, 0.07, 1.0, 5), "#2b2b30").applyMatrix4(L.clone().premultiply(M)));
    this.group.add(new Mesh(mergeGeometries(solid)!, this.solid));

    // light beam from projector to screen
    const proj = projLocal.clone().applyMatrix4(M);
    const dist = proj.distanceTo(center);
    const beamGeo = new CylinderGeometry(w * 0.48, 0.12, dist, 20, 1, true);
    beamGeo.translate(0, dist / 2, 0);
    const beam = new Mesh(
      beamGeo,
      new MeshBasicMaterial({ color: "#cfdcff", transparent: true, opacity: 0.05, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false }),
    );
    beam.position.copy(proj);
    beam.quaternion.setFromUnitVectors(UP, center.clone().sub(proj).normalize());
    this.group.add(beam);
    this.glow.add(proj.clone().addScaledVector(face, -0.6), new Color("#dfe8ff"), 2.4, 1.4, -1);

    // the screen itself
    const mat = new MeshBasicMaterial({ color: new Color(1.15, 1.15, 1.15) });
    mat.toneMapped = false;
    const panel = new Mesh(new PlaneGeometry(w, h), mat);
    panel.position.copy(center).addScaledVector(face, 0.02);
    panel.rotation.y = yaw;
    this.group.add(panel);


    // string lights across the lawn
    const a = new Vector3(-w / 2 - 3, -h / 2 - lift + 4.2, 5).applyMatrix4(M);
    const b = new Vector3(w / 2 + 3, -h / 2 - lift + 4.2, 5).applyMatrix4(M);
    for (let k = 0; k <= 14; k++) {
      const t = k / 14;
      const pt = a.clone().lerp(b, t);
      pt.y -= Math.sin(t * Math.PI) * 1.1;
      this.glow.add(pt, new Color("#ffd99a"), 0.9, 1.4);
    }

    this.lights.add(center.clone(), new Color("#b9c8ff"), 0.9, false);
    this.screens.push({ panel, center, still: p.poster, loop: p.loop, playing: false });
    this.pickables.push({ object: panel, type: "pitch", id: p.id });
    this.pois.push({ s, pos: center.clone(), side, range: 85, strength: 0.6 });

    const { tex, aspect: la } = labelTexture(p.title, p.year);
    const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    sprite.scale.set(8, 8 / la, 1);
    sprite.position.copy(center).add(new Vector3(0, h / 2 + 2.2, 0));
    sprite.renderOrder = 8;
    this.group.add(sprite);
    this.labels.push({ sprite, near: 30, far: 120 });
  }

  // -------------------------------------------------------------------------

  /** A small reference to Hope where the current meets the Pacific. */
  private horizon() {
    const cloth = new MeshBasicMaterial({ color: "#ffe1ac", side: DoubleSide });
    const sail = new BufferGeometry();
    sail.setAttribute("position", new Float32BufferAttribute([
      0,1,0, 0,8,0, -3.2,1,0.45, 0.25,1,0, 0.25,6.8,0, 2.8,1,-0.28
    ], 3));
    const hull = new Mesh(boatGeometry("#faf1dc"), this.solid);
    hull.scale.set(1.85, 1.6, 1.3);
    this.yacht.add(hull, new Mesh(sail, cloth),
      new Mesh(paint(new CylinderGeometry(0.045, 0.07, 8.5, 5).translate(0, 4.25, 0), "#865730"), this.solid));
    const wing = new BufferGeometry();
    wing.setAttribute("position", new Float32BufferAttribute([
      0,0,0.45, -2.9,0.46,-0.45, -0.6,0,-0.55,
      0,0,0.45, 2.9,0.46,-0.45, 0.6,0,-0.55,
      -0.6,0,-0.55, 0.6,0,-0.55, 0,0,0.85
    ], 3));
    this.condor.add(new Mesh(wing, new MeshBasicMaterial({ color: "#30283a", side: DoubleSide })));
    this.group.add(this.yacht, this.condor);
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
    const red = new Color("#b8382e");
    const white = new Color("#f1ece4");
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
    at(new CylinderGeometry(1.75, 1.75, 0.3, 12), "#2d2b2b", 17.6);
    at(new ConeGeometry(1.8, 1.6, 12), "#8e2b24", 18.6);
    // keeper's cottage
    L.makeTranslation(5.5, 0, 3);
    const cm = L.clone().premultiply(M);
    solid.push(paint(new BoxGeometry(5, 3, 4).translate(0, 1.5, 0), "#ece6dc").applyMatrix4(cm));
    solid.push(paint(roofGeometry(5.2, 4.2).translate(0, 3, 0), "#8e2b24").applyMatrix4(cm));
    this.group.add(new Mesh(mergeGeometries(solid)!, this.solid));
    const win = new PlaneGeometry(0.8, 0.8).rotateY(Math.PI).translate(5.5 + 1.2, 1.6, 3 - 2.04).applyMatrix4(M);
    this.group.add(new Mesh(win, this.windowMat));

    const lamp = new Vector3(0, 16.5, 0).applyMatrix4(M);
    const glass = new Mesh(new CylinderGeometry(1.25, 1.25, 2.0, 12), this.glassMat);
    glass.position.copy(lamp);
    this.group.add(glass);
    this.glow.add(lamp, new Color("#ffe2a8"), 16, 1.6, -1);
    this.lights.add(lamp, new Color("#ffe2a8"), 3.2);

    // two soft cones of light, narrow at the lamp, fading with distance and at their silhouettes
    const beams = new Group();
    const beamMat = new ShaderMaterial({
      uniforms: { uColor: { value: new Color("#fff1cc") }, uLevel: { value: 0 } },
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
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float t = vUv.y; // 0 at the lamp, 1 at the far end
          float along = exp(-t * 3.2) * smoothstep(0.0, 0.03, t);
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
          gl_FragColor = vec4(uColor * along * edge * uLevel, 1.0);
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
      this.yacht.rotation.set(0.04 * Math.cos(time), 0.4, 0.11 * Math.sin(time * 0.7));
    }
    const lamps = a.lamps;
    this.windowMat.color.copy(WARM).multiplyScalar(0.12 + 2.2 * lamps);
    this.lanternMat.emissiveIntensity = 1.2 + 2.2 * lamps;

    for (const b of this.bobbers) {
      if (b.base.distanceToSquared(camPos) > 400 ** 2) continue;
      const y = Math.sin(time * 1.1 + b.phase) * 0.12;
      b.obj.position.set(b.base.x, b.base.y + y, b.base.z);
      b.obj.rotation.set(Math.sin(time * 0.9 + b.phase) * 0.04, time * 0.05 + b.phase, Math.cos(time * 0.8 + b.phase) * 0.04);
      this.tmp.copy(b.obj.position).y += 1.3;
      this.glow.set(b.glow, this.tmp);
      if (b.label) b.label.position.set(b.base.x, b.base.y + 4.1 + y, b.base.z);
    }

    for (const l of this.labels) {
      const d = l.sprite.position.distanceTo(camPos);
      const o = smoothstep(l.far, l.far * 0.7, d) * smoothstep(l.near * 0.4, l.near, d);
      (l.sprite.material as SpriteMaterial).opacity = o;
      l.sprite.visible = o > 0.01;
    }

    if (this.drifters) this.drifters.mesh.visible = position > 1330 && position < 3200;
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
    if (this.beamMat) this.beamMat.uniforms.uLevel.value = 0.22 * a.lamps;

    for (const sc of this.screens) {
      const d = sc.center.distanceTo(camPos);
      if (d < 550 && !sc.requested) {
        sc.requested = true;
        new TextureLoader().load(sc.still, t => {
          if (this.disposed) return t.dispose();
          t.colorSpace = SRGBColorSpace;
          sc.poster = t;
          if (sc.videoTex) return;
          const mat = sc.panel.material as MeshBasicMaterial;
          mat.map = t;
          mat.needsUpdate = true;
        });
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
    sc.video.play().catch(() => {
      sc.denied = !sc.video?.paused || sc.playing;
      sc.playing = false;
    });
  }

  private disposed = false;
  dispose() {
    this.disposed = true;
    this.pauseAll();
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

