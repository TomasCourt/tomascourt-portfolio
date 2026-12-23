// The river: its path across the map and the shape of the valley around it.
// Everything is expressed in river coordinates: s = metres downstream from the spring,
// v = metres across (positive = right bank looking downstream).
// -Z is west (the Pacific), +Z is east (the Andes): the river runs like the rivers of Chile.

import { clamp, fbm, keyed, lerp, ridged, smoothstep } from "./math";

/** [length in metres, total turn in degrees]. Arc radius stays above the terrain half-width. */
const SEGMENTS: ReadonlyArray<readonly [number, number]> = [
  [140, 0],
  [160, 28],
  [150, -40],
  [130, 22],
  [240, -24],
  [260, 34],
  [260, -30],
  [260, 22],
  [240, -18],
  [280, 30],
  [260, -26],
  [260, 18],
  [220, -8],
  [700, 0],
];

export const S_MIN = -440;
export const S_MAX = SEGMENTS.reduce((a, [len]) => a + len, 0);
const STEP = 1;
const COUNT = Math.round((S_MAX - S_MIN) / STEP) + 1;

const px = new Float32Array(COUNT);
const pz = new Float32Array(COUNT);
const hd = new Float32Array(COUNT); // heading, radians

{
  // Upstream of the spring the path keeps the initial heading (straight east).
  const i0 = Math.round(-S_MIN / STEP);
  for (let i = 0; i <= i0; i++) {
    const s = S_MIN + i * STEP;
    px[i] = 0;
    pz[i] = -s; // s < 0  ->  z > 0
    hd[i] = 0;
  }
  let x = 0;
  let z = 0;
  let theta = 0;
  let i = i0;
  for (const [len, turn] of SEGMENTS) {
    const steps = Math.round(len / STEP);
    const dTheta = ((turn * Math.PI) / 180) / steps;
    for (let k = 0; k < steps && i < COUNT - 1; k++) {
      theta += dTheta * 0.5;
      x += Math.sin(theta) * STEP;
      z += -Math.cos(theta) * STEP;
      theta += dTheta * 0.5;
      i++;
      px[i] = x;
      pz[i] = z;
      hd[i] = theta;
    }
  }
}

export interface Frame {
  x: number;
  z: number;
  /** unit tangent, pointing downstream */
  tx: number;
  tz: number;
  /** unit vector to the right bank */
  rx: number;
  rz: number;
}

const _f: Frame = { x: 0, z: 0, tx: 0, tz: -1, rx: 1, rz: 0 };

/** Position and orientation of the river centreline at s. Reuses one object: copy what you keep. */
export function frameAt(s: number, out: Frame = _f): Frame {
  const f = clamp((s - S_MIN) / STEP, 0, COUNT - 1.0001);
  const i = Math.floor(f);
  const t = f - i;
  out.x = lerp(px[i], px[i + 1], t);
  out.z = lerp(pz[i], pz[i + 1], t);
  const th = lerp(hd[i], hd[i + 1], t);
  out.tx = Math.sin(th);
  out.tz = -Math.cos(th);
  out.rx = -out.tz;
  out.rz = out.tx;
  return out;
}

export function headingAt(s: number): number {
  const f = clamp((s - S_MIN) / STEP, 0, COUNT - 1.0001);
  const i = Math.floor(f);
  return lerp(hd[i], hd[i + 1], f - i);
}

/** World XZ of a point given in river coordinates. */
export function toWorld(s: number, v: number): { x: number; z: number } {
  const f = frameAt(s);
  return { x: f.x + f.rx * v, z: f.z + f.rz * v };
}

// ---------------------------------------------------------------------------
// Valley profile

/** Water surface height. Three waterfalls in the quebradas; the river slips under the sea at the end. */
const WATER: ReadonlyArray<readonly [number, number]> = [
  [S_MIN, 241], [0, 241], [45, 240], [110, 236], [168, 228], [184, 203], [292, 190], [308, 161],
  [424, 143], [438, 121], [580, 93], [710, 83], [960, 69], [1210, 56], [1460, 45], [1600, 39],
  [1840, 31], [2120, 22], [2380, 14], [2640, 6.5], [2800, 1.8], [2900, 0.35], [2930, 0.3],
  [2990, -1.5], [S_MAX, -1.5],
];
export const WATERFALLS = [176, 300, 431];

const WIDTH: ReadonlyArray<readonly [number, number]> = [
  [S_MIN, 0], [-12, 0], [-4, 9], [25, 13], [55, 10], [95, 5.2], [300, 4.4], [580, 5.5], [700, 9],
  [1000, 13], [1460, 18], [1600, 22], [1840, 26], [2380, 34], [2640, 46], [2780, 82], [2880, 170],
  [2960, 420],
];
const DEPTH: ReadonlyArray<readonly [number, number]> = [[0, 1.4], [600, 2], [1600, 3], [2600, 4]];
const PLAIN: ReadonlyArray<readonly [number, number]> = [
  [S_MIN, 4], [0, 6], [100, 9], [300, 10], [560, 12], [650, 24], [710, 44], [1600, 44], [1840, 30], [2120, 36], [2380, 52],
  [2640, 40], [2860, 12],
];
const HILLS: ReadonlyArray<readonly [number, number]> = [
  [S_MIN, 120], [-20, 110], [10, 92], [120, 96], [320, 100], [560, 86], [700, 64], [1600, 54], [2400, 46],
  [2640, 38], [2900, 10],
];
const BANK: ReadonlyArray<readonly [number, number]> = [
  [S_MIN, 150], [0, 150], [120, 135], [200, 125], [560, 108], [700, 88], [2640, 96],
];

export const waterLevel = (s: number) => keyed(WATER, s, false);
export const halfWidth = (s: number) => {
  const base = keyed(WIDTH, s);
  const amp = Math.min(1.8, base * 0.085) * (1 - smoothstep(2560, 2730, s));
  return base + amp * (0.65 * Math.sin(s * 0.087) + 0.35 * Math.sin(s * 0.21));
};
export const riverDepth = (s: number) => keyed(DEPTH, s);
export const floodplain = (s: number) => keyed(PLAIN, s);

/** Lateral reach of the terrain mesh. */
export const HALF_SPAN = 180;

// ---------------------------------------------------------------------------
// Local edits: flat ground for villages and screens, a headland for the lighthouse.

export interface Zone {
  s: number;
  v: number;
  r: number;
  /** metres above the water level at zone.s */
  lift: number;
  /** 0..1, how much of the radius is a flat top (higher = steeper edge) */
  top?: number;
}
const zones: Zone[] = [];
export const terrainZones = () => zones.slice();
export function addZone(z: Zone) {
  zones.push(z);
}

/** True when (s, v) falls on a village plot, a screen lawn or the headland. */
export function inZone(s: number, v: number, pad = 0): boolean {
  for (const zn of zones) {
    const ds = s - zn.s;
    const dv = v - zn.v;
    if (ds * ds + dv * dv < (zn.r + pad) * (zn.r + pad)) return true;
  }
  return false;
}

const LIP = 1.2;

/** Terrain height at river coordinates (s, v). The single source of truth for the ground. */
export function heightAt(s: number, v: number): number {
  const f = frameAt(s);
  const x = f.x + f.rx * v;
  const z = f.z + f.rz * v;
  const W = waterLevel(s);
  const side = v < 0 ? -1 : 1;
  const R = halfWidth(s) + smoothstep(12,80,s)*(1-smoothstep(2500,2690,s))*
    (0.62*Math.sin(s*.37+side*1.45) + 0.35*Math.sin(s*.69+side*3.85));
  const a = Math.abs(v);
  let h: number;
  if (a < R) {
    const k = a / R;
    h = W - 0.35 - riverDepth(s) * (1 - k * k);
  } else {
    const d = a - R;
    const P = floodplain(s);
    const Hh = keyed(HILLS, s);
    const Bw = keyed(BANK, s);
    const plain = W + LIP * smoothstep(0, 2.5, d) + 0.8 * smoothstep(4, P + 6, d);
    // Leave a shallow, asymmetric shelf around the spring.
    const alpine = 1 - smoothstep(10, 175, s);
    const shelf = alpine * (15 + 10 * Math.sin(s * 0.034 + Math.sign(v)));
    const far = Math.max(0, d - P - shelf);
    const tier1 = Hh * smoothstep(0, Bw, far);
    const tier2 = Hh * 0.95 * smoothstep(Bw * 0.8, Bw * 2.7, far);
    const warp = fbm(x * 0.009, z * 0.007, 2);
    const ridge = ridged(x * 0.0032 + 11.3 + warp * 0.17, z * 0.0032 - 4.1 - warp * 0.11, 4);
    const ravine = Math.max(0, 1 - Math.abs(Math.sin(s * 0.077 + warp * 2 + v * 0.017)) * 3);
    const rough = fbm(x * 0.006, z * 0.006, 5);
    const bankFade = smoothstep(0, 6, d);
    h =
      plain +
      (fbm(x*.119,z*.119,2)*.34 + fbm(x*.038,z*.045,2)*.48)*smoothstep(.4,4,d) +
      (ridged(x*.042,z*.051,2)-.5)*smoothstep(6,38,far)*3.7 +
      (tier1 + tier2) * (0.7 + 0.6 * ridge - 0.115 * ravine * ravine) * (1 - alpine * 0.39) +
      rough * (1.0 + (tier1 + tier2) * 0.26) * bankFade +
      fbm(x * 0.03, z * 0.03, 3) * 0.55 * bankFade;
  }
  // Behind the spring the ground climbs into the cordillera: a low pass straight ahead
  // (where the dawn glows) between two snowy peaks.
  if (s < -10) {
    const rise = smoothstep(-10, -380, s);
    const pass = 0.12 + 0.59 * smoothstep(24, 225, Math.abs(v + 32 * Math.sin(s * 0.014)));
    h += rise * pass * (150 + ridged(x * 0.004 + 3.7, z * 0.004, 5) * 190);
  }
  // Staggered snow ridges above the source. Keep the skyline low enough
  // that the river is visible in the same frame as the peaks.
  if (s < -105) {
    const crest = Math.max(0, 1 - Math.abs(v + 63) / 106, 0.82 - Math.abs(v - 82) / 85);
    h += smoothstep(-105, -378, s) * crest * (82 + 58 * ridged(x * 0.018, z * 0.016, 3));
  }
  // Village plots, screen lawns and the lighthouse headland.
  if (a > R + 0.5) {
    for (let i = 0; i < zones.length; i++) {
      const zn = zones[i];
      const ds = s - zn.s;
      const dv = v - zn.v;
      const dist = Math.sqrt(ds * ds + dv * dv);
      if (dist < zn.r) {
        const t = 1 - smoothstep(zn.r * (zn.top ?? 0.55), zn.r, dist);
        const target = waterLevel(zn.s) + zn.lift;
        h = lerp(h, target, t * smoothstep(R + 0.5, R + 3, a));
      }
    }
  }
  // Near the mouth the land ends in two headlands, with open sea beyond.
  const seaward = smoothstep(2560, 2720, s);
  if (seaward > 0) h = lerp(h, -12, smoothstep(118, HALF_SPAN - 6, a) * seaward);
  return h;
}
