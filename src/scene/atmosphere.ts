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
  { s: -100, elev: 8, az: -11, zenith: "#293d6e", horizon: "#f2ac7a", ground: "#221e28", fog: "#9e7c7a", fogNear: 210, fogFar: 1450, sun: "#ffb074", sunI: 2.85, hemiSky: "#566b96", hemiGround: "#26221e", hemiI: 0.68, deep: "#0d222e", shallow: "#1c4850", stars: 0.12, night: 0.1, exposure: 1.02 },
  { s: 160, elev: 16, az: 42, zenith: "#22407c", horizon: "#e8b48b", ground: "#24252a", fog: "#9b8b88", fogNear: 220, fogFar: 1480, sun: "#ffc084", sunI: 3.10, hemiSky: "#5872a2", hemiGround: "#262820", hemiI: 0.62, deep: "#0b2430", shallow: "#1f5358", stars: 0, night: 0, exposure: 1.04 },
  { s: 520, elev: 22, az: 48, zenith: "#285399", horizon: "#d8c6b4", ground: "#262b22", fog: "#8498ac", fogNear: 235, fogFar: 1520, sun: "#ffdeb8", sunI: 3.25, hemiSky: "#5878a8", hemiGround: "#262b22", hemiI: 0.62, deep: "#0b2430", shallow: "#1f5358", stars: 0, night: 0, exposure: 1.06 },
  { s: 1150, elev: 26, az: 102, zenith: "#2257ab", horizon: "#b9cde0", ground: "#262b22", fog: "#7e98b4", fogNear: 255, fogFar: 1620, sun: "#ffefd6", sunI: 3.35, hemiSky: "#5878a8", hemiGround: "#262b22", hemiI: 0.64, deep: "#0b2430", shallow: "#1f5358", stars: 0, night: 0, exposure: 1.06 },
  { s: 1720, elev: 14, az: 158, zenith: "#334d8c", horizon: "#ebb27c", ground: "#2a231c", fog: "#a4897c", fogNear: 220, fogFar: 1400, sun: "#ffb970", sunI: 3.10, hemiSky: "#5e6e98", hemiGround: "#2a251e", hemiI: 0.58, deep: "#0b212c", shallow: "#1d4a4f", stars: 0, night: 0.05, exposure: 1.05 },
  { s: 2200, elev: 2.5, az: 178, zenith: "#1f224d", horizon: "#f0804e", ground: "#22191e", fog: "#8f5f58", fogNear: 160, fogFar: 1100, sun: "#ff7844", sunI: 2.35, hemiSky: "#525888", hemiGround: "#261b1c", hemiI: 0.54, deep: "#0c1b28", shallow: "#1a3542", stars: 0.08, night: 0.3, exposure: 1.06 },
  { s: 2520, elev: -7, az: 186, zenith: "#0e1534", horizon: "#463664", ground: "#12101c", fog: "#2e2a4a", fogNear: 110, fogFar: 860, sun: "#ff9a6a", sunI: 0, hemiSky: "#3e4b80", hemiGround: "#14121c", hemiI: 0.48, deep: "#081220", shallow: "#152538", stars: 0.65, night: 0.78, exposure: 1.08 },
  { s: 2900, elev: -22, az: 200, zenith: "#050918", horizon: "#141d38", ground: "#080a12", fog: "#10172d", fogNear: 100, fogFar: 820, sun: "#ff9a6a", sunI: 0, hemiSky: "#364a7e", hemiGround: "#0d1019", hemiI: 0.44, deep: "#050c18", shallow: "#0e1b2c", stars: 1, night: 1, exposure: 1.10 },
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
    out.lightI = 0.62 * out.night;
  }
  out.lamps = smoothstep(0.05, 0.75, out.night);
  return out;
}
