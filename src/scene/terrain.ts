// The ground: a mesh that follows the river, built in chunks so the GPU only draws what is near.

import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
} from "three";
import { fbm, lerp, smoothstep } from "./math";
import { frameAt, HALF_SPAN, heightAt, S_MIN, waterLevel } from "./river";

export const TERRAIN_END = 3010;

export type Quality = "high" | "low";

/**
 * Upstream of the first bend the river runs straight, so the mesh can spread much wider there
 * and frame the cordillera behind the spring. Columns past 60 m are pushed outwards.
 */
const WIDE_SPAN = 480;
function stretch(v: number, s: number): number {
  const k = 1 - smoothstep(-30, 135, s);
  const a = Math.abs(v);
  if (k <= 0 || a <= 60) return v;
  const f = 1 + k * ((WIDE_SPAN - 60) / (HALF_SPAN - 60) - 1);
  return Math.sign(v) * (60 + (a - 60) * f);
}

function lateralColumns(quality: Quality): number[] {
  const k = quality === "low" ? 1.6 : 1;
  const half: number[] = [];
  let v = 0;
  while (v < HALF_SPAN) {
    const step = (v < 12 ? 0.9 : v < 50 ? 1.7 : v < 105 ? 4.2 : 9) * k;
    v = Math.min(HALF_SPAN, v + step);
    half.push(v);
  }
  return [...half.slice().reverse().map((x) => -x), 0, ...half];
}

const C = {
  sand: new Color("#c8b48c"),
  mud: new Color("#6d5c48"),
  grass: new Color("#84975c"),
  lush: new Color("#577d52"),
  dry: new Color("#a39a5a"),
  forest: new Color("#3d5a29"),
  rock: new Color("#7c7068"),
  andes: new Color("#997766"),
  darkRock: new Color("#534d57"),
  snow: new Color("#eef2f7"),
};

const tmp = new Color();
const tmp2 = new Color();

function groundColor(s: number, x: number, z: number, h: number, slope: number, out: Color) {
  const W = waterLevel(s);
  const above = h - W;
  const n = fbm(x * 0.02, z * 0.02, 3);
  const n2 = fbm(x * 0.004 + 9.1, z * 0.004 - 3.3, 3);

  // meadows, drier with height, darker forest patches
  out.copy(C.grass).lerp(C.lush, smoothstep(-0.3, 0.5, n2));
  out.lerp(C.dry, smoothstep(25, 110, above + n * 30) * 0.8);
  out.lerp(C.forest, smoothstep(0.15, 0.55, n) * 0.6);

  // the Andes upstream: reddish rock and scree
  const andes = 1 - smoothstep(380, 700, s);
  tmp.copy(C.rock).lerp(C.andes, smoothstep(-0.2, 0.6, n2));
  const rockiness = Math.max(smoothstep(0.42, 0.68, slope), andes * smoothstep(20, 70, above) * 0.85);
  out.lerp(tmp, rockiness);
  out.lerp(C.darkRock, smoothstep(0.75, 0.95, slope) * 0.6);

  // banks: wet mud near the water, sand on the floodplain edge downstream
  if (above < 2.2) {
    tmp2.copy(C.mud).lerp(C.sand, smoothstep(600, 1200, s) * 0.75);
    out.lerp(tmp2, 1 - smoothstep(0.4, 2.2, above));
  }
  // beaches at the mouth
  if (s > 2600 && h < 3.5 && h > -3) out.lerp(C.sand, smoothstep(2600, 2760, s) * (1 - smoothstep(1.5, 3.5, h)));

  // snow on the high peaks, not on cliffs
  const snowLine = 322 + n * 34 + n2 * 18;
  const snow = smoothstep(snowLine, snowLine + 31, h) * (1 - smoothstep(0.52, 0.86, slope));
  out.lerp(C.snow, snow);

  // subtle value noise so faces do not look flat-painted
  const v = 0.92 + 0.16 * (n * 0.5 + 0.5);
  out.multiplyScalar(v);
  return out;
}

export function terrainJobs(material: MeshStandardMaterial, quality: Quality) {
  const jobs: { s: number; build: () => Mesh }[] = [];
  const cols = lateralColumns(quality);
  const nc = cols.length;
  const stepS = quality === "low" ? 3.6 : 2.4;
  const rowsTotal = Math.ceil((TERRAIN_END - S_MIN) / stepS) + 1;
  const rowsPerChunk = Math.round(260 / stepS);

  // Heights for one extra row on each side of a chunk so slope works across seams.
  for (let r0 = 0; r0 < rowsTotal - 1; r0 += rowsPerChunk) {
    const r1 = Math.min(rowsTotal - 1, r0 + rowsPerChunk);
    const s = S_MIN + (r0 + r1) * stepS / 2;
    jobs.push({ s, build: () => chunk(r0, r1, s) });
  }
  return jobs;

  function chunk(r0: number, r1: number, center: number) {
    const nr = r1 - r0 + 1;
    const pos = new Float32Array(nr * nc * 3);
    const col = new Float32Array(nr * nc * 3);
    const hs = new Float32Array((nr + 2) * nc);
    const vs = new Float32Array((nr + 2) * nc);
    const ss = new Float32Array(nr + 2);
    for (let rr = -1; rr <= nr; rr++) {
      const s = S_MIN + (r0 + rr) * stepS;
      ss[rr + 1] = s;
      for (let c = 0; c < nc; c++) {
        const v = stretch(cols[c], s);
        vs[(rr + 1) * nc + c] = v;
        hs[(rr + 1) * nc + c] = heightAt(s, v);
      }
    }
    for (let rr = 0; rr < nr; rr++) {
      const s = ss[rr + 1];
      const f = frameAt(s);
      const fx = f.x, fz = f.z, rx = f.rx, rz = f.rz;
      for (let c = 0; c < nc; c++) {
        const v = vs[(rr + 1) * nc + c];
        const h = hs[(rr + 1) * nc + c];
        const x = fx + rx * v;
        const z = fz + rz * v;
        const idx = (rr * nc + c) * 3;
        pos[idx] = x;
        pos[idx + 1] = h;
        pos[idx + 2] = z;
        // slope from neighbours (rise over run, mapped to 0..1)
        const cl = Math.max(0, c - 1), cr = Math.min(nc - 1, c + 1);
        const dv = (hs[(rr + 1) * nc + cr] - hs[(rr + 1) * nc + cl]) / Math.max(0.001, vs[(rr + 1) * nc + cr] - vs[(rr + 1) * nc + cl]);
        const ds = (hs[(rr + 2) * nc + c] - hs[rr * nc + c]) / (2 * stepS);
        const grad = Math.sqrt(dv * dv + ds * ds);
        const slope = 1 - 1 / Math.sqrt(1 + grad * grad);
        groundColor(s, x, z, h, lerp(slope, slope * 1.15, 0.5), tmp);
        // Bake soft occlusion into concave sections, including chunk borders.
        const basin = (hs[(rr + 2) * nc + c] + hs[rr * nc + c] - 2 * h) / stepS;
        tmp.multiplyScalar(1 - 0.19 * smoothstep(0, 0.75, basin));
        col[idx] = tmp.r;
        col[idx + 1] = tmp.g;
        col[idx + 2] = tmp.b;
      }
    }
    const index: number[] = [];
    for (let rr = 0; rr < nr - 1; rr++) {
      for (let c = 0; c < nc - 1; c++) {
        const a = rr * nc + c;
        const b = a + 1;
        const d = a + nc;
        const e = d + 1;
        // counter-clockwise seen from above; alternate the diagonal for a less regular facet pattern
        if ((rr + c) % 2 === 0) index.push(a, b, d, b, e, d);
        else index.push(a, e, d, a, b, e);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new Float32BufferAttribute(col, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new Mesh(geo, material);
    mesh.matrixAutoUpdate = false;
    mesh.userData.s = center;
    return mesh;
  }
}

export function createTerrainMaterial() {
  return new MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.96,
    metalness: 0,
  });
}
