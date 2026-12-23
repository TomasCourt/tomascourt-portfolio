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
  /** how much brighter the sky is than its colours say */
  sky: number;
}

const KEYS: Key[] = [
  // #top (sunrise canyon origin): rose-amber haze, golden rim vs cool alpine shadow
  { s: -100, elev: 6.5, az: -8, zenith: "#30479c", horizon: "#f4ae82", ground: "#3a3040", fog: "#c08f86", fogNear: 110, fogFar: 1320, sun: "#ffc080", sunI: 4.6, hemiSky: "#7389c8", hemiGround: "#54403a", hemiI: 0.5, deep: "#0b202c", shallow: "#1c4a52", stars: 0.14, night: 0.12, exposure: 1.62, sky: 1.35 },
  { s: 160, elev: 13.5, az: 38, zenith: "#2f63c0", horizon: "#e6c3a2", ground: "#383838", fog: "#b9a39c", fogNear: 170, fogFar: 1380, sun: "#ffd6a4", sunI: 5.4, hemiSky: "#7f98cc", hemiGround: "#4c4a38", hemiI: 0.44, deep: "#0b2430", shallow: "#1f5358", stars: 0, night: 0, exposure: 1.4, sky: 1.45 },
  // The docks: clear day, pale sky, sage and tile
  { s: 520, elev: 18.0, az: 52, zenith: "#1d5fca", horizon: "#86bff0", ground: "#3c4436", fog: "#9dbad4", fogNear: 330, fogFar: 1480, sun: "#fff0d6", sunI: 6.0, hemiSky: "#92b2dc", hemiGround: "#56583c", hemiI: 0.42, deep: "#0c3444", shallow: "#2f7d80", stars: 0, night: 0, exposure: 1.42, sky: 2.0 },
  { s: 1150, elev: 14.5, az: 126, zenith: "#1d5dc6", horizon: "#93c2ec", ground: "#3e4436", fog: "#a2bcd2", fogNear: 340, fogFar: 1520, sun: "#fff0d8", sunI: 6.2, hemiSky: "#92b2dc", hemiGround: "#585a3e", hemiI: 0.42, deep: "#0c3444", shallow: "#2f7d80", stars: 0, night: 0, exposure: 1.4, sky: 2.0 },
  // #proyectos (s=1720..1960): Studio Ghibli Blue-Hour Lantern Twilight
  { s: 1720, elev: 4.5, az: 158, zenith: "#2f3f8c", horizon: "#ff9a5a", ground: "#2c2a3e", fog: "#76608c", fogNear: 180, fogFar: 1120, sun: "#ffb87c", sunI: 3.6, hemiSky: "#6a7fc0", hemiGround: "#40384a", hemiI: 0.55, deep: "#0a1c2e", shallow: "#1b3f50", stars: 0.12, night: 0.34, exposure: 1.46, sky: 1.15 },
  { s: 1880, elev: 3.2, az: 166, zenith: "#23347c", horizon: "#ff8648", ground: "#282840", fog: "#5e5488", fogNear: 170, fogFar: 1050, sun: "#ffa86c", sunI: 3.2, hemiSky: "#6579bc", hemiGround: "#3c364e", hemiI: 0.56, deep: "#081728", shallow: "#183649", stars: 0.24, night: 0.48, exposure: 1.48, sky: 1.1 },
  // #pitches (s=2200..2560): vivid ember sunset with lifted cobalt shadow fill (monotone night, no flicker)
  { s: 2200, elev: 2.6, az: 176, zenith: "#2a2f7c", horizon: "#ff7a34", ground: "#342c44", fog: "#80506f", fogNear: 160, fogFar: 980, sun: "#ff9c5c", sunI: 3.7, hemiSky: "#6a7cc0", hemiGround: "#463850", hemiI: 0.62, deep: "#0b1828", shallow: "#1a3346", stars: 0.18, night: 0.58, exposure: 1.48, sky: 1.05 },
  { s: 2400, elev: 1.6, az: 182, zenith: "#22306e", horizon: "#ff7038", ground: "#302a44", fog: "#674a76", fogNear: 150, fogFar: 950, sun: "#ff9252", sunI: 3.1, hemiSky: "#6a80c6", hemiGround: "#443a54", hemiI: 0.66, deep: "#091729", shallow: "#183044", stars: 0.36, night: 0.68, exposure: 1.5, sky: 1.05 },
  { s: 2560, elev: -4.5, az: 188, zenith: "#17224f", horizon: "#d8604c", ground: "#24243c", fog: "#4a4470", fogNear: 115, fogFar: 920, sun: "#ff8f5c", sunI: 0.55, hemiSky: "#5874b6", hemiGround: "#303248", hemiI: 0.7, deep: "#081426", shallow: "#16293d", stars: 0.62, night: 0.82, exposure: 1.42, sky: 1.0 },
  // #contacto (s=2700..2900): moonlit marine cobalt, lifted shadow detail
  { s: 2700, elev: -14, az: 196, zenith: "#0d1838", horizon: "#263866", ground: "#161f30", fog: "#182b4d", fogNear: 115, fogFar: 940, sun: "#ff9a6a", sunI: 0, hemiSky: "#4c6ca8", hemiGround: "#243044", hemiI: 0.74, deep: "#0c2140", shallow: "#1b3858", stars: 0.90, night: 0.94, exposure: 1.28, sky: 1 },
  { s: 2900, elev: -20, az: 202, zenith: "#0b1533", horizon: "#22345f", ground: "#141c2c", fog: "#182b4d", fogNear: 115, fogFar: 940, sun: "#ff9a6a", sunI: 0, hemiSky: "#4c6ca8", hemiGround: "#243044", hemiI: 0.74, deep: "#0c2040", shallow: "#1b3858", stars: 1, night: 1, exposure: 1.28, sky: 1 },
];

const COLOR_FIELDS = ["zenith", "horizon", "ground", "fog", "sun", "hemiSky", "hemiGround", "deep", "shallow"] as const;
const NUM_FIELDS = ["elev", "az", "fogNear", "fogFar", "sunI", "hemiI", "stars", "night", "exposure", "sky"] as const;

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
  /** the same light, split between its two sources */
  sunKeyI: number;
  moonKeyI: number;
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
  a.lightI = a.sunKeyI = a.moonKeyI = 0;
  a.lamps = 0;
  return a;
}

export const MOON_COLOR = new Color("#b0c9ff");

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
  out.zenith.multiplyScalar(out.sky);
  out.horizon.multiplyScalar(out.sky);

  dirFrom(out.elev, out.az, out.sunDir);
  dirFrom(34, 210, out.moonDir);
  // Continuous C1 crossfade between sunset sun key and moonlit key (zero binary snap or flicker)
  const sunUp = smoothstep(-3.5, 4.5, out.elev);
  const sunBlend = smoothstep(-3.0, 5.5, out.elev);
  out.sunKeyI = out.sunI * sunUp * sunBlend;
  out.moonKeyI = 1.05 * out.night * (1 - sunBlend);
  out.lightDir.lerpVectors(out.moonDir, out.sunDir, sunBlend);
  if (out.lightDir.y < 0.10) out.lightDir.y = 0.10;
  out.lightDir.normalize();
  out.lightColor.copy(MOON_COLOR).lerp(out.sun, sunBlend);
  out.lightI = Math.max(0.55, out.sunKeyI + out.moonKeyI);
  // Reaches ~0.90 at blue hour (night = 0.48) so lanterns & reflections sing immediately
  out.lamps = smoothstep(0.03, 0.64, out.night);
  return out;
}
