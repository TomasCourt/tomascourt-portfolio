// Time of day as a function of the place on the river: rose-amber dawn at the spring,
// crisp raking morning/afternoon through the villages, blue-hour lantern twilight in the
// canyon, vivid ember sunset at the screens, and moonlit cobalt night at the lighthouse.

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
  // #top (sunrise canyon origin): rose-amber haze, golden rim vs cool alpine shadow
  { s: -100, elev: 6.5, az: -8, zenith: "#1b2f5e", horizon: "#e8a878", ground: "#221e28", fog: "#b58c82", fogNear: 80, fogFar: 1320, sun: "#ffc080", sunI: 3.45, hemiSky: "#4f6ca6", hemiGround: "#2a2320", hemiI: 0.56, deep: "#0b202c", shallow: "#1c4a52", stars: 0.14, night: 0.12, exposure: 1.05 },
  { s: 160, elev: 13.5, az: 38, zenith: "#1f3f82", horizon: "#e6b38a", ground: "#222428", fog: "#a88e88", fogNear: 120, fogFar: 1380, sun: "#ffc98d", sunI: 3.55, hemiSky: "#4d6ca3", hemiGround: "#262820", hemiI: 0.52, deep: "#0b2430", shallow: "#1f5358", stars: 0, night: 0, exposure: 1.05 },
  // #job-tecton & #job-didactate: raking sculptural key sun, crisp blue shadow fill, warm horizon
  { s: 520, elev: 18.0, az: 52, zenith: "#214b92", horizon: "#e8d0b5", ground: "#232920", fog: "#8fa0b0", fogNear: 185, fogFar: 1480, sun: "#ffe0b3", sunI: 3.62, hemiSky: "#4f72a8", hemiGround: "#242920", hemiI: 0.48, deep: "#0a2330", shallow: "#1e545a", stars: 0, night: 0, exposure: 1.06 },
  { s: 1150, elev: 14.5, az: 126, zenith: "#1f4b96", horizon: "#f0caa0", ground: "#242820", fog: "#95a1b0", fogNear: 205, fogFar: 1520, sun: "#ffe4bd", sunI: 3.85, hemiSky: "#4f72a8", hemiGround: "#252820", hemiI: 0.48, deep: "#0a2330", shallow: "#1f555c", stars: 0, night: 0, exposure: 1.06 },
  // #proyectos (s=1720..1960): Studio Ghibli Blue-Hour Lantern Twilight
  { s: 1720, elev: 4.5, az: 158, zenith: "#1a295c", horizon: "#e89868", ground: "#1a1b2a", fog: "#4d4368", fogNear: 145, fogFar: 1120, sun: "#ffae6e", sunI: 2.05, hemiSky: "#425894", hemiGround: "#222332", hemiI: 0.60, deep: "#0a1c2e", shallow: "#1b3f50", stars: 0.12, night: 0.42, exposure: 1.08 },
  { s: 1880, elev: 3.2, az: 166, zenith: "#121e4a", horizon: "#e6895a", ground: "#181a28", fog: "#3d385e", fogNear: 135, fogFar: 1050, sun: "#ff9d62", sunI: 1.65, hemiSky: "#425a96", hemiGround: "#222434", hemiI: 0.64, deep: "#081728", shallow: "#183649", stars: 0.24, night: 0.52, exposure: 1.09 },
  // #pitches (s=2200..2520): vivid ember sunset with lifted cobalt shadow fill (no dead-zone crush)
  { s: 2200, elev: 3.0, az: 176, zenith: "#141942", horizon: "#ff8444", ground: "#221d2e", fog: "#5e3e58", fogNear: 120, fogFar: 980, sun: "#ff9454", sunI: 2.45, hemiSky: "#4b5e9c", hemiGround: "#2b2334", hemiI: 0.72, deep: "#0b1828", shallow: "#1a3346", stars: 0.14, night: 0.42, exposure: 1.10 },
  { s: 2400, elev: 2.0, az: 182, zenith: "#12183f", horizon: "#f07c4a", ground: "#221e30", fog: "#4d3b5c", fogNear: 118, fogFar: 950, sun: "#ff9252", sunI: 2.05, hemiSky: "#4d63a6", hemiGround: "#2d2638", hemiI: 0.78, deep: "#091729", shallow: "#183044", stars: 0.34, night: 0.50, exposure: 1.12 },
  { s: 2560, elev: -4.5, az: 188, zenith: "#11183d", horizon: "#c2644e", ground: "#1c1c2e", fog: "#363052", fogNear: 115, fogFar: 920, sun: "#ff8f5c", sunI: 0.55, hemiSky: "#4860a0", hemiGround: "#232538", hemiI: 0.72, deep: "#081426", shallow: "#16293d", stars: 0.62, night: 0.76, exposure: 1.14 },
  // #contacto (s=2700..2900): moonlit marine cobalt, lifted shadow detail
  { s: 2700, elev: -14, az: 196, zenith: "#0d1838", horizon: "#263866", ground: "#161f30", fog: "#182b4d", fogNear: 115, fogFar: 940, sun: "#ff9a6a", sunI: 0, hemiSky: "#4c6ca8", hemiGround: "#243044", hemiI: 0.74, deep: "#09192e", shallow: "#172e48", stars: 0.90, night: 0.92, exposure: 1.18 },
  { s: 2900, elev: -20, az: 202, zenith: "#0b1533", horizon: "#22345f", ground: "#141c2c", fog: "#182b4d", fogNear: 115, fogFar: 940, sun: "#ff9a6a", sunI: 0, hemiSky: "#4c6ca8", hemiGround: "#243044", hemiI: 0.74, deep: "#09182c", shallow: "#162c46", stars: 1, night: 1, exposure: 1.18 },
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

const MOON_COLOR = new Color("#b0c9ff");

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
  // Smooth crossfade between sunset sun key and moonlit key with zero dark dead-zone
  const sunUp = smoothstep(-3.5, 4.5, out.elev);
  const sunKeyI = out.sunI * sunUp;
  const moonKeyI = 1.05 * out.night;
  const useSun = smoothstep(0.05, 0.55, sunUp) * (sunKeyI >= moonKeyI * 0.65 ? 1 : 0);
  if (useSun > 0.02) {
    out.lightDir.copy(out.sunDir);
    if (out.lightDir.y < 0.08) out.lightDir.y = 0.08;
    out.lightDir.normalize();
    out.lightColor.copy(out.sun).lerp(MOON_COLOR, (1 - useSun) * 0.35);
    out.lightI = Math.max(sunKeyI, moonKeyI * 0.72);
  } else {
    out.lightDir.copy(out.moonDir);
    out.lightColor.copy(MOON_COLOR);
    out.lightI = Math.max(moonKeyI, 0.45);
  }
  // Reaches ~0.90 at blue hour (night = 0.52) so lanterns & reflections sing immediately
  out.lamps = smoothstep(0.03, 0.64, out.night);
  return out;
}
