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
  { s: -100, elev: 6, az: -11, zenith: "#405482", horizon: "#f5b88a", ground: "#362f42", fog: "#c4988d", fogNear: 105, fogFar: 1150, sun: "#ffb278", sunI: 2.15, hemiSky: "#7f94c6", hemiGround: "#5a463b", hemiI: 1.18, deep: "#154452", shallow: "#4c8f90", stars: 0.12, night: 0.1, exposure: 0.92 },
  { s: 160, elev: 15, az: 40, zenith: "#2e508c", horizon: "#ecc09b", ground: "#424252", fog: "#cca996", fogNear: 100, fogFar: 1120, sun: "#ffc48b", sunI: 2.48, hemiSky: "#94aad2", hemiGround: "#665648", hemiI: 1.06, deep: "#1a4153", shallow: "#447b85", stars: 0, night: 0, exposure: 0.94 },
  { s: 520, elev: 22, az: 45, zenith: "#3a6ab0", horizon: "#e2d2c2", ground: "#4c5246", fog: "#c4ccce", fogNear: 100, fogFar: 1120, sun: "#ffe2c2", sunI: 2.68, hemiSky: "#9ebade", hemiGround: "#665a46", hemiI: 1.02, deep: "#1e4653", shallow: "#52827a", stars: 0, night: 0, exposure: 0.96 },
  { s: 1150, elev: 44, az: 105, zenith: "#2d6bc0", horizon: "#cbe0ed", ground: "#5a6550", fog: "#bbd0dc", fogNear: 110, fogFar: 1200, sun: "#fff2e0", sunI: 2.86, hemiSky: "#aed0ee", hemiGround: "#64614a", hemiI: 1.04, deep: "#1b4855", shallow: "#4c8882", stars: 0, night: 0, exposure: 0.96 },
  { s: 1720, elev: 13, az: 160, zenith: "#4660a0", horizon: "#efc08a", ground: "#544638", fog: "#d6ad88", fogNear: 90, fogFar: 1040, sun: "#ffbe78", sunI: 2.46, hemiSky: "#98a8cf", hemiGround: "#5e4b39", hemiI: 0.92, deep: "#1d3d4d", shallow: "#547972", stars: 0, night: 0.05, exposure: 0.96 },
  { s: 2200, elev: 1.5, az: 178, zenith: "#282a58", horizon: "#f48856", ground: "#382a31", fog: "#b87464", fogNear: 70, fogFar: 860, sun: "#ff7c48", sunI: 1.98, hemiSky: "#7672a2", hemiGround: "#452d2d", hemiI: 0.72, deep: "#1b2a3e", shallow: "#444656", stars: 0.08, night: 0.3, exposure: 0.98 },
  { s: 2520, elev: -7, az: 186, zenith: "#121a3d", horizon: "#4e3c6c", ground: "#1a1626", fog: "#3a3358", fogNear: 50, fogFar: 700, sun: "#ff9a6a", sunI: 0, hemiSky: "#4c568c", hemiGround: "#1a1524", hemiI: 0.56, deep: "#0e1a2c", shallow: "#23304a", stars: 0.65, night: 0.78, exposure: 1.04 },
  { s: 2900, elev: -22, az: 200, zenith: "#060a1a", horizon: "#18223f", ground: "#0a0c16", fog: "#151c35", fogNear: 50, fogFar: 660, sun: "#ff9a6a", sunI: 0, hemiSky: "#3e5288", hemiGround: "#10121e", hemiI: 0.48, deep: "#070f1d", shallow: "#142238", stars: 1, night: 1, exposure: 1.08 },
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
