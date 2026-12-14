// Time of day as a function of the place on the river: dawn at the spring, midday among the
// villages, golden hour on the calm stretch, sunset with the lanterns, night at the sea.

import { Color, Vector3 } from "three";
import { clamp, smoothstep } from "./math";

interface Key {
  s: number;
  /** degrees above the horizon */
  elev: number;
  /** degrees; 0 = east (+Z, the Andes), 180 = west (-Z, the Pacific) */
  az: number;
  zenith: string;
  horizon: string;
  ground: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  sun: string;
  sunI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  deep: string;
  shallow: string;
  stars: number;
  night: number;
  exposure: number;
}

const KEYS: Key[] = [
  { s: -100, elev: 6, az: -11, zenith: "#435886", horizon: "#ffc293", ground: "#3a3245", fog: "#c99d92", fogNear: 80, fogFar: 1000, sun: "#ffb47c", sunI: 2.6, hemiSky: "#9aa8d0", hemiGround: "#8a6a58", hemiI: 1.83, deep: "#164957", shallow: "#589e9e", stars: 0.12, night: 0.1, exposure: 0.95 },
  { s: 160, elev: 15, az: 40, zenith: "#30528f", horizon: "#f2c4a0", ground: "#454556", fog: "#d2b3a2", fogNear: 80, fogFar: 1000, sun: "#ffc890", sunI: 2.9, hemiSky: "#a6b8da", hemiGround: "#7c6a5a", hemiI: 1.4, deep: "#1c4356", shallow: "#47808a", stars: 0, night: 0, exposure: 0.98 },
  { s: 520, elev: 22, az: 45, zenith: "#3c6cb4", horizon: "#e6d6c6", ground: "#50564a", fog: "#c9d0d2", fogNear: 90, fogFar: 1050, sun: "#ffe6c8", sunI: 3.0, hemiSky: "#a9c4e6", hemiGround: "#6e624c", hemiI: 1.25, deep: "#1f4855", shallow: "#58887f", stars: 0, night: 0, exposure: 1.0 },
  { s: 1150, elev: 44, az: 105, zenith: "#2e6ec4", horizon: "#cfe2ef", ground: "#5f6a55", fog: "#bfd4e0", fogNear: 100, fogFar: 1150, sun: "#fff4e4", sunI: 3.2, hemiSky: "#b6d2f0", hemiGround: "#6d6a50", hemiI: 1.22, deep: "#1c4a57", shallow: "#4f8c86", stars: 0, night: 0, exposure: 1.0 },
  { s: 1720, elev: 13, az: 160, zenith: "#4964a6", horizon: "#f6c48c", ground: "#5a4a3c", fog: "#dfb48c", fogNear: 80, fogFar: 980, sun: "#ffc27c", sunI: 2.9, hemiSky: "#a0b0d6", hemiGround: "#6a5440", hemiI: 1.12, deep: "#1f4050", shallow: "#5a7f78", stars: 0, night: 0.05, exposure: 1.0 },
  { s: 2200, elev: 1.5, az: 178, zenith: "#2a2c5c", horizon: "#ff8c58", ground: "#3c2d34", fog: "#c47a68", fogNear: 60, fogFar: 820, sun: "#ff7e4a", sunI: 2.2, hemiSky: "#7a76a6", hemiGround: "#4a3030", hemiI: 0.78, deep: "#1d2c40", shallow: "#4a4a5a", stars: 0.08, night: 0.3, exposure: 1.02 },
  { s: 2520, elev: -7, az: 186, zenith: "#121a3d", horizon: "#4e3c6c", ground: "#1a1626", fog: "#3a3358", fogNear: 45, fogFar: 680, sun: "#ff9a6a", sunI: 0, hemiSky: "#4a5288", hemiGround: "#1a1424", hemiI: 0.6, deep: "#0e1a2c", shallow: "#23304a", stars: 0.65, night: 0.78, exposure: 1.06 },
  { s: 2900, elev: -22, az: 200, zenith: "#060a1a", horizon: "#18223f", ground: "#0a0c16", fog: "#151c35", fogNear: 45, fogFar: 640, sun: "#ff9a6a", sunI: 0, hemiSky: "#3a4a7a", hemiGround: "#0c0c14", hemiI: 0.5, deep: "#070f1d", shallow: "#142238", stars: 1, night: 1, exposure: 1.1 },
];

const COLOR_FIELDS = ["zenith", "horizon", "ground", "fog", "sun", "hemiSky", "hemiGround", "deep", "shallow"] as const;
const NUM_FIELDS = ["elev", "az", "fogNear", "fogFar", "sunI", "hemiI", "stars", "night", "exposure"] as const;

type ColorField = (typeof COLOR_FIELDS)[number];
type NumField = (typeof NUM_FIELDS)[number];

const parsed = KEYS.map((k) => {
  const colors = {} as Record<ColorField, Color>;
  for (const f of COLOR_FIELDS) colors[f] = new Color(k[f]);
  return { k, colors };
});

export interface Atmosphere extends Record<ColorField, Color>, Record<NumField, number> {
  sunDir: Vector3;
  moonDir: Vector3;
  /** direction and colour of the key light (sun by day, moon by night) */
  lightDir: Vector3;
  lightColor: Color;
  lightI: number;
  /** 0..1 how lit the lamps, windows and lanterns are */
  lamps: number;
}

export function createAtmosphere(): Atmosphere {
  const a = {} as Atmosphere;
  for (const f of COLOR_FIELDS) a[f] = new Color();
  for (const f of NUM_FIELDS) a[f] = 0;
  a.sunDir = new Vector3();
  a.moonDir = new Vector3();
  a.lightDir = new Vector3();
  a.lightColor = new Color();
  a.lightI = 0;
  a.lamps = 0;
  return a;
}

const MOON_COLOR = new Color("#9fb6ff");

function dirFrom(elevDeg: number, azDeg: number, out: Vector3) {
  const e = (elevDeg * Math.PI) / 180;
  const z = (azDeg * Math.PI) / 180;
  return out.set(Math.sin(z) * Math.cos(e), Math.sin(e), Math.cos(z) * Math.cos(e)).normalize();
}

export function sampleAtmosphere(s: number, out: Atmosphere): Atmosphere {
  let i = 0;
  while (i < parsed.length - 2 && s > parsed[i + 1].k.s) i++;
  const A = parsed[i];
  const B = parsed[i + 1];
  let t = clamp((s - A.k.s) / (B.k.s - A.k.s), 0, 1);
  t = t * t * (3 - 2 * t);
  for (const f of COLOR_FIELDS) out[f].copy(A.colors[f]).lerp(B.colors[f], t);
  for (const f of NUM_FIELDS) out[f] = A.k[f] + (B.k[f] - A.k[f]) * t;

  dirFrom(out.elev, out.az, out.sunDir);
  dirFrom(34, 210, out.moonDir);
  const sunUp = smoothstep(-3, 5, out.elev);
  if (sunUp > 0.02) {
    out.lightDir.copy(out.sunDir);
    if (out.lightDir.y < 0.06) out.lightDir.y = 0.06;
    out.lightDir.normalize();
    out.lightColor.copy(out.sun);
    out.lightI = out.sunI * sunUp;
  } else {
    out.lightDir.copy(out.moonDir);
    out.lightColor.copy(MOON_COLOR);
    out.lightI = 0.55 * out.night;
  }
  out.lamps = smoothstep(0.05, 0.75, out.night);
  return out;
}
