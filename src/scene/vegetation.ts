// Forests, orchards and boulders, scattered with a fixed seed and drawn as instanced meshes,
// grouped by stretch of river so stretches out of view are culled.

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fbm, rng, smoothstep } from "./math";
import { halfWidth, HALF_SPAN, heightAt, inZone, S_MIN, toWorld, waterLevel } from "./river";
import type { Quality } from "./terrain";

export function paint(geo: BufferGeometry, hex: string) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new BufferAttribute(arr, 3));
  if (g.attributes.uv) g.deleteAttribute("uv");
  return g;
}

export function pineGeometry() {
  return mergeGeometries([
    paint(new CylinderGeometry(0.25, 0.4, 3.4, 5).translate(0, 1.1, 0), "#5a3f2b"),
    paint(new ConeGeometry(2.55, 3.5, 7).rotateZ(0.08).translate(0, 3.7, 0), "#355b52"),
    paint(new ConeGeometry(2.05, 3.7, 6).rotateY(0.54).translate(0.14, 5.3, 0), "#487362"),
    paint(new ConeGeometry(1.36, 3.9, 5).rotateZ(-0.07).translate(0, 7.1, 0), "#64896a"),
  ])!;
}

export function broadleafGeometry() {
  return mergeGeometries([
    paint(new CylinderGeometry(0.22, 0.34, 2.6, 5).translate(0, 1.3, 0), "#5f4430"),
    paint(new IcosahedronGeometry(2.4, 0).scale(1, 0.85, 1).translate(0, 4.1, 0), "#658751"),
    paint(new IcosahedronGeometry(1.6, 0).translate(1.1, 4.9, 0.4), "#8b9f59"),
  ])!;
}

export function rockGeometry() {
  return paint(new DodecahedronGeometry(1, 0).scale(1.2, 0.75, 1), "#8a817a");
}

type Key = "pines" | "leafy" | "rocks" | "rush";
function rushGeometry() {
  return mergeGeometries(Array.from({ length: 5 }, (_, i) =>
    paint(new ConeGeometry(0.12, 1.5 + i * 0.14, 3)
      .translate(0, 0.79, 0).rotateZ(0.12 + 0.13 * i).rotateY(2.4 * i), "#a4b65d")))!;
}

export function buildVegetation(quality: Quality, sMin: number, sMax: number): Group {
  const group = new Group();
  group.name = "vegetation";
  const scale = quality === "low" ? 0.4 : 1;
  const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  const geos: Record<Key, BufferGeometry> = { pines: pineGeometry(), leafy: broadleafGeometry(), rocks: rockGeometry(), rush: rushGeometry() };
  const caps: Record<Key, number> = { pines: Math.round(3200 * scale), leafy: Math.round(1900 * scale), rocks: Math.round(1100 * scale), rush: 500 };
  const counts: Record<Key, number> = { pines: 0, leafy: 0, rocks: 0, rush: 0 };
  const CHUNK = 420;
  const buckets = new Map<string, { key: Key; mats: number[]; cols: number[] }>();

  const r = rng(4242 + Math.floor(sMin));
  const o = new Object3D();
  const c = new Color();

  const slopeAt = (s: number, v: number, h: number) => {
    const hx = heightAt(s, v + 1.5) - h;
    const hz = heightAt(s + 1.5, v) - h;
    return Math.sqrt(hx * hx + hz * hz) / 1.5;
  };

  const place = (key: Key, s: number, v: number, h: number, size: number, tint: Color) => {
    if (counts[key] >= caps[key]) return;
    const { x, z } = toWorld(s, v);
    o.position.set(x, h - (key === "rocks" ? 0.44 : 0.65) * size, z);
    if (key === "rocks") o.rotation.set(r() * 0.6, r() * Math.PI * 2, r() * 0.6);
    else o.rotation.set(0, r() * Math.PI * 2, 0);
    o.scale.set(size * (0.79 + 0.48 * r()), size * (0.8 + 0.54 * r()), size);
    o.updateMatrix();
    const id = `${key}:${Math.floor((s - S_MIN) / CHUNK)}`;
    let b = buckets.get(id);
    if (!b) buckets.set(id, (b = { key, mats: [], cols: [] }));
    for (let i = 0; i < 16; i++) b.mats.push(o.matrix.elements[i]);
    b.cols.push(tint.r, tint.g, tint.b);
    counts[key]++;
  };

  const attempts = Math.round(26000 * scale * (sMax - sMin) / (2880 - S_MIN - 30));
  for (let k = 0; k < attempts; k++) {
    const s = sMin + r() * (sMax - sMin);
    const R = halfWidth(s);
    const side = r() < 0.5 ? -1 : 1;
    const v = side * (R + 1.5 + Math.pow(r(), 1.5) * (HALF_SPAN - R - 8));
    const h = heightAt(s, v);
    const W = waterLevel(s);
    const above = h - W;
    if (above < 0.9 || h < 1.2) continue;
    if (inZone(s, v, 3)) continue;
    // keep the banks clear in the valley so trees don't fill the camera's frame
    if (s > 560 && Math.abs(v) < R + 8 + (s > 1700 ? 6 : 0)) continue;
    // and keep the opening shot of the spring uncluttered
    if (s > -95 && s < 150 && Math.abs(v) < R + 15) continue;
    const slope = slopeAt(s, v, h);
    if (slope > 1.1) continue;
    const { x, z } = toWorld(s, v);
    const forest = fbm(x * 0.006 + 2.1, z * 0.006 - 7.7, 3);
    const snow = smoothstep(320, 360, h);
    const andes = 1 - smoothstep(420, 760, s);
    const roll = r();

    // boulders: canyon floors, river banks upstream, scree
    if (roll < 0.12 + andes * 0.25 + smoothstep(0.6, 1.0, slope) * 0.3) {
      const near = above < 6;
      const size = 0.5 + r() * (near ? 1.6 : 2.6) + andes * r() * 2;
      c.setHSL(0.07 + r() * 0.03, 0.08 + andes * 0.12, 0.42 + r() * 0.16);
      place("rocks", s, v, h, size, c);
      continue;
    }
    if (snow > 0.5 || slope > 0.69) continue;
    // forests come in patches; meadows stay open, especially on the floodplain
    const keep = smoothstep(-0.25, 0.35, forest + (above > 25 ? 0.15 : -0.1));
    if (r() > keep) continue;

    const usePine = andes > 0.4 || above > 35 ? r() < 0.82 : r() < 0.35;
    if (usePine) {
      c.setHSL(0.3 + r() * 0.06, 0.35 + r() * 0.2, 0.45 + r() * 0.2).multiplyScalar(1.6);
      place("pines", s, v, h, 0.75 + r() * 0.75, c);
    } else {
      c.setHSL(0.18 + r() * 0.12, 0.45 + r() * 0.2, 0.42 + r() * 0.18).multiplyScalar(1.6);
      place("leafy", s, v, h, 0.7 + r() * 0.7, c);
    }
  }

  // Bank clusters break up the waterline. Avoid the plots, rapids and sea.
  for (let s = Math.max(0, sMin); s < Math.min(2640, sMax); s += 1.6 + r() * 6 / scale) {
    const side = r() < 0.5 ? 1 : -1;
    const n = 2 + Math.floor(4 * r());
    for (let k = 0; k < n; k++) {
      const t = s + 0.72 * k, v = side * (halfWidth(t) + r() * 2.4);
      if (inZone(t, v, 1) || Math.abs(waterLevel(t + 1) - waterLevel(t)) > 0.25) continue;
      const rock = k === 0 || t < 530;
      place(rock ? "rocks" : "rush", t, v, heightAt(t,v), 0.42 + r() * 0.93,
        c.setScalar(0.68 + 0.45 * r()));
    }
  }

  const m = new Matrix4();
  for (const b of buckets.values()) {
    const n = b.cols.length / 3;
    const mesh = new InstancedMesh(geos[b.key], material, n);
    for (let i = 0; i < n; i++) {
      m.fromArray(b.mats, i * 16);
      mesh.setMatrixAt(i, m);
      c.setRGB(b.cols[i * 3], b.cols[i * 3 + 1], b.cols[i * 3 + 2]);
      mesh.setColorAt(i, c);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.userData.s = (sMin + sMax) / 2;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
