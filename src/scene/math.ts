// Small math helpers and a seeded 2D simplex noise, shared by every scene module.

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent damping factor for `x += (target - x) * damp(rate, dt)`. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Deterministic PRNG (mulberry32) so the world looks the same on every visit. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 2D simplex noise (Gustavson), returns roughly [-1, 1].
const GRAD = [
  [1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1],
];
const perm = new Uint8Array(512);
{
  const r = rng(1729);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

export function noise2(x: number, y: number): number {
  const s = (x + y) * F2;
  const i = Math.floor(x + s);
  const j = Math.floor(y + s);
  const t = (i + j) * G2;
  const x0 = x - (i - t);
  const y0 = y - (j - t);
  const i1 = x0 > y0 ? 1 : 0;
  const j1 = x0 > y0 ? 0 : 1;
  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2;
  const y2 = y0 - 1 + 2 * G2;
  const ii = i & 255;
  const jj = j & 255;
  let n = 0;
  let tt = 0.5 - x0 * x0 - y0 * y0;
  if (tt > 0) {
    const g = GRAD[perm[ii + perm[jj]] & 7];
    tt *= tt;
    n += tt * tt * (g[0] * x0 + g[1] * y0);
  }
  tt = 0.5 - x1 * x1 - y1 * y1;
  if (tt > 0) {
    const g = GRAD[perm[ii + i1 + perm[jj + j1]] & 7];
    tt *= tt;
    n += tt * tt * (g[0] * x1 + g[1] * y1);
  }
  tt = 0.5 - x2 * x2 - y2 * y2;
  if (tt > 0) {
    const g = GRAD[perm[ii + 1 + perm[jj + 1]] & 7];
    tt *= tt;
    n += tt * tt * (g[0] * x2 + g[1] * y2);
  }
  return 70 * n;
}

export function fbm(x: number, y: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise2(x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Ridged multifractal: sharp crests, good for mountain skylines. Returns [0, 1]. */
export function ridged(x: number, y: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(noise2(x * freq, y * freq));
    sum += amp * n * n;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

/** Piecewise curve through [s, value] keys, eased between keys. Keys must be sorted by s. */
export function keyed(keys: ReadonlyArray<readonly [number, number]>, s: number, ease = true): number {
  if (s <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (s >= last[0]) return last[1];
  let lo = 0;
  let hi = keys.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid][0] <= s) lo = mid;
    else hi = mid;
  }
  const [s0, v0] = keys[lo];
  const [s1, v1] = keys[hi];
  let t = (s - s0) / (s1 - s0);
  if (ease) t = t * t * (3 - 2 * t);
  return v0 + (v1 - v0) * t;
}
