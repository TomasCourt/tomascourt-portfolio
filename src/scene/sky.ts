// Sky dome: multi-stop gradient (with twilight violet band), sun/Mie halo, animated
// crepuscular god-ray shafts, backlit clouds, stars, Milky Way dust band, moon,
// ocean-horizon atmospheric shimmer, and smooth 3-layer shaded Andean mountain silhouettes.
// Reflected directly in planar water via layer 1.

import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3, NoBlending } from "three";
import type { Atmosphere } from "./atmosphere";

const vertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;

/**
 * The colour of the dome below at h = 0, for whatever has to meet the sky there. Keep both in
 * step. It uses the same uniforms: uZenith, uHorizon, uSunDir, uSunColor and uNight.
 */
export const SKYLINE = /* glsl */ `
  vec3 skyline(vec3 view) {
    float sd = max(dot(normalize(vec3(view.x, 0.0, view.z)), uSunDir), 0.0);
    float sunUp = smoothstep(-0.25, 0.05, uSunDir.y);
    float mieDenom = max(1.6084 - 1.56 * sd, 0.04);
    float miePhase = 0.3916 / (4.0 * 3.14159 * mieDenom * sqrt(mieDenom));
    vec3 col = mix(uHorizon, uZenith, 0.022);
    col += uSunColor * sunUp * (pow(sd * 0.5 + 0.5, 2.8) * 0.24 + min(miePhase * 0.088, 0.92)
      + pow(sd, 6.0) * 0.20 + pow(sd, 72.0) * 0.48);
    vec3 shimmer = mix(uHorizon * 1.12, uSunColor * 0.85, sunUp * 0.45 * sd * sd);
    shimmer = mix(shimmer, vec3(0.20, 0.34, 0.62), smoothstep(0.65, 1.0, uNight));
    return col + shimmer * 0.81 * smoothstep(1600.0, 2450.0, -cameraPosition.z) * mix(0.22, 0.16, uNight);
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uMoonDir;
  uniform float uStars;
  uniform float uNight;
  uniform float uTime;
  varying vec3 vDir;

  float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
               mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.533;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.07; a *= 0.5; }
    return s;
  }
  float ridgedFbm(vec2 p) {
    float s = 0.0, a = 0.54;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
      s += a * n * n;
      p *= 2.05;
      a *= 0.46;
    }
    return s;
  }

  float ridgeProfile(float az, float freq, float seed) {
    vec2 uv = vec2(sin(az) * freq + seed, cos(az) * freq - seed * 0.6);
    float macro = ridgedFbm(uv);
    float soft = fbm(uv * 1.45 + seed * 1.3);
    return mix(soft, macro, 0.58);
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float gradT = pow(smoothstep(-0.02, 0.62, h), 0.65);
    vec3 col = mix(uHorizon, uZenith, gradT);

    // Multi-stop twilight violet/magenta mid-band (Ghibli blue-hour & ember sunset)
    float twilightBand = smoothstep(0.16, 0.44, uNight) * (1.0 - smoothstep(0.76, 0.96, uNight));
    if (twilightBand > 0.005) {
      vec3 midViolet = mix(vec3(0.075, 0.044, 0.155), vec3(0.150, 0.044, 0.125), smoothstep(0.32, 0.68, uNight));
      float midMask = smoothstep(0.01, 0.14, h) * (1.0 - smoothstep(0.24, 0.56, h));
      col = mix(col, midViolet, midMask * twilightBand * 0.72);
    }

    col = mix(col, uGround, 1.0 - smoothstep(-0.3, 0.0, h));

    // Precompute distant mountain layers so the hard sun disc is properly occluded behind peaks
    float inland = 1.0 - smoothstep(1450.0, 2280.0, -cameraPosition.z);
    float az = atan(d.x, d.z);
    float r1 = 0.0, r2 = 0.0, r3 = 0.0;
    float ridgeMax = 0.0;
    if (inland > 0.001 && h < 0.28) {
      r1 = ridgeProfile(az, 3.4, 2.1) * 0.165 + 0.014;
      r2 = ridgeProfile(az, 5.2, 7.4) * 0.108 + 0.008;
      r3 = ridgeProfile(az, 7.6, 13.9) * 0.064 + 0.002;
      ridgeMax = max(r1, max(r2, r3));
    }

    float sunUp = smoothstep(-0.25, 0.05, uSunDir.y);
    float sd = max(dot(d, uSunDir), 0.0);
    float horizonGlow = pow(1.0 - clamp(abs(h), 0.0, 1.0), 4.8);
    if (sunUp > 0.005) {
      // Rayleigh warm horizon belt + Henyey-Greenstein Mie forward scattering around the sun
      float band = horizonGlow * pow(sd * 0.5 + 0.5, 2.8);
      float gMie = 0.78;
      float mieDenom = max(1.0 + gMie * gMie - 2.0 * gMie * sd, 0.04);
      float miePhase = (1.0 - gMie * gMie) / (4.0 * 3.14159 * mieDenom * sqrt(mieDenom));
      col += uSunColor * band * 0.24 * sunUp;
      col += uSunColor * min(miePhase * 0.088, 0.92) * (0.35 + 0.65 * horizonGlow) * sunUp;
      col += uSunColor * (pow(sd, 6.0) * 0.20 + pow(sd, 72.0) * 0.48) * sunUp;
      // Occlude the hard sun disc smoothly behind distant mountain ridges (prevents X-ray disc in #proyectos)
      float sunAboveRidge = smoothstep(ridgeMax - 0.004, ridgeMax + 0.016, h);
      float discVis = mix(1.0, sunAboveRidge, smoothstep(0.08, 0.45, inland));
      col += uSunColor * smoothstep(0.99935, 0.99968, sd) * 3.2 * smoothstep(-0.02, 0.02, uSunDir.y) * discVis;
    }

    // Dramatic backlit Patagonian cloud strata (4-octave FBM, skipped at deep night)
    float c = 0.0;
    float cloudMask = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.28, 0.78, h));
    if (cloudMask > 0.005 && uNight < 0.85) {
      vec2 cp = d.xz / max(h + 0.09, 0.04) * vec2(0.75, 1.35) + vec2(uTime * 0.004, uTime * 0.002);
      float cNoise = fbm(cp * 0.78);
      float detailNoise = fbm(cp * 1.95 - vec2(uTime * 0.003, 0.0));
      float strata = cNoise * 0.72 + detailNoise * 0.28;
      c = smoothstep(0.50, 0.84, strata);
      float rim = pow(sd, 4.5) * (1.0 - smoothstep(0.54, 0.86, strata)) * smoothstep(0.42, 0.66, strata);
      vec3 cloudShadow = mix(uZenith * 0.78, uHorizon * 0.72, 0.40);
      vec3 cloudLit = mix(uHorizon * 1.06, uSunColor * 1.15, 0.42 + 0.44 * pow(sd, 3.0));
      vec3 cloudCol = mix(cloudShadow, cloudLit, smoothstep(0.35, 0.85, detailNoise) * 0.7 + 0.2) * (1.0 - uNight * 0.68);
      cloudCol += uSunColor * rim * 0.68 * sunUp * (1.0 - uNight * 0.5);
      col = mix(col, cloudCol, c * cloudMask * 0.62);

      float bank = smoothstep(0.44, 0.76, detailNoise);
      col = mix(col, cloudShadow * 0.86 * (1.0 - uNight * 0.72), bank * cloudMask * 0.22);
    }

    // Animated crepuscular god-ray shafts fanning softly from the low sun (#top notch & #pitches sunset)
    float lowSun = smoothstep(-0.10, 0.03, uSunDir.y) * (1.0 - smoothstep(0.20, 0.34, uSunDir.y));
    if (lowSun > 0.005 && h > -0.02 && h < 0.56) {
      vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir + vec3(0.0001, 0.0, 0.0)));
      vec3 sunUpV = normalize(cross(uSunDir, sunRight));
      vec3 rel = d - uSunDir * dot(d, uSunDir);
      float rayAng = atan(dot(rel, sunUpV), dot(rel, sunRight));
      float rayFan = pow(max(0.0, sd), 3.6);
      float raysA = fbm(vec2(rayAng * 4.2 + uTime * 0.012, sd * 2.1 - uTime * 0.018));
      float raysB = fbm(vec2(rayAng * 9.5 - uTime * 0.009, 1.7 + h * 1.8));
      float shaft = smoothstep(0.42, 0.86, raysA * 0.68 + raysB * 0.32);
      float heightFade = smoothstep(-0.02, 0.05, h) * (1.0 - smoothstep(0.28, 0.55, h));
      col += uSunColor * shaft * rayFan * heightFade * lowSun * 0.22 * (1.0 - c * 0.45);
    }

    // Ocean-horizon atmospheric shimmer at #pitches / #contacto (breaks ruler-flat horizon line)
    float seaward = smoothstep(1600.0, 2450.0, -cameraPosition.z);
    if (seaward > 0.005 && h > -0.04 && h < 0.09) {
      float band = exp(-pow((h - 0.008) / 0.026, 2.0));
      float shimmer = 0.78 + 0.22 * vnoise(vec2(az * 18.0 + uTime * 0.08, h * 90.0 - uTime * 0.05));
      vec3 shimCol = mix(uHorizon * 1.12, uSunColor * 0.85, sunUp * 0.45 * pow(sd, 2.0));
      shimCol = mix(shimCol, vec3(0.20, 0.34, 0.62), smoothstep(0.65, 1.0, uNight));
      col += shimCol * band * shimmer * seaward * mix(0.22, 0.16, uNight);
    }

    // Stars (primary bright + faint secondary field)
    if (uStars > 0.001 && h > 0.02) {
      vec3 sp = d * 260.0;
      vec3 cell = floor(sp);
      float r = hash3(cell);
      if (r > 0.980) {
        vec3 q = fract(sp) - 0.5;
        float tw = 0.68 + 0.32 * sin(uTime * (1.5 + r * 3.0) + r * 80.0);
        float st = (1.0 - smoothstep(0.0, 0.16, length(q))) * tw;
        col += vec3(0.9, 0.93, 1.0) * st * uStars * smoothstep(0.03, 0.28, h) * (1.0 - c * 0.8);
      }
      vec3 sp2 = d * 410.0 + 19.3;
      vec3 cell2 = floor(sp2);
      float r2 = hash3(cell2);
      if (r2 > 0.984) {
        vec3 q2 = fract(sp2) - 0.5;
        float st2 = (1.0 - smoothstep(0.0, 0.18, length(q2))) * 0.46;
        col += vec3(0.84, 0.89, 1.0) * st2 * uStars * smoothstep(0.05, 0.34, h) * (1.0 - c * 0.85);
      }
    }

    if (uNight > 0.01 && h > 0.0) {
      float dust = dot(d, normalize(vec3(0.42, 0.65, 0.63)));
      float dustBand = exp(-36.0 * dust * dust);
      if (dustBand > 0.01) {
        col += vec3(0.048, 0.038, 0.088) * dustBand
          * fbm(d.xz * 6.0) * uNight * smoothstep(0.0, 0.25, h);
      }
    }

    // Moon
    float md = dot(d, uMoonDir);
    col += vec3(0.95, 0.96, 1.0) * smoothstep(0.99955, 0.99975, md) * 2.5 * uNight;
    col += vec3(0.45, 0.58, 0.88) * pow(max(md, 0.0), 160.0) * 0.40 * uNight;

    // 3 smooth layered distant Andean ranges (2D ridge/strata shading + aerial perspective — zero vertical stripes!)
    if (inland > 0.001 && h < 0.28) {
      vec3 skyHaze = mix(uHorizon, uZenith, 0.34);
      vec3 sunTint = mix(uHorizon, uSunColor, 0.52) * (0.48 + 0.52 * sunUp);
      float sunAzBoost = 0.45 + 0.55 * pow(max(0.0, sd), 1.8);

      // Layer 1: farthest snowy cordillera (soft cool blue-violet rock + snow caps fading into horizon mist)
      float m1 = inland * (1.0 - smoothstep(r1 - 0.003, r1 + 0.003, h));
      if (m1 > 0.001) {
        float hNorm1 = clamp(h / max(r1, 0.02), 0.0, 1.0);
        float tex1 = fbm(vec2(az * 14.0 + h * 18.0, h * 34.0 + 1.3));
        float snow1 = smoothstep(0.085, 0.145, h + 0.030 * (tex1 - 0.5));
        float rim1 = smoothstep(0.76, 1.0, hNorm1) * sunAzBoost * sunUp;
        vec3 rock1 = mix(skyHaze * vec3(0.68, 0.75, 0.88), skyHaze * vec3(0.56, 0.64, 0.78), tex1 * 0.65);
        vec3 peak1 = mix(vec3(0.90, 0.94, 1.02), mix(uHorizon, sunTint, 0.45) * 1.12, 0.32 * sunUp);
        vec3 base1 = mix(rock1, peak1, snow1 * 0.68);
        base1 += sunTint * rim1 * 0.26;
        // Strong valley aerial haze near the foot of the range
        base1 = mix(skyHaze * 0.96, base1, smoothstep(0.05, 0.78, hNorm1));
        col = mix(col, base1, m1);
      }

      // Layer 2: mid-range alpine spine (smoother blue-slate mass separated by mist)
      float m2 = inland * (1.0 - smoothstep(r2 - 0.0025, r2 + 0.0025, h));
      if (m2 > 0.001) {
        float hNorm2 = clamp(h / max(r2, 0.015), 0.0, 1.0);
        float tex2 = fbm(vec2(az * 19.0 - h * 15.0 + 5.1, h * 42.0 + 2.7));
        float rim2 = smoothstep(0.78, 1.0, hNorm2) * sunAzBoost * sunUp;
        vec3 deep2 = mix(uZenith, skyHaze, 0.48) * vec3(0.58, 0.66, 0.78);
        vec3 ridge2 = mix(uZenith, skyHaze, 0.62) * vec3(0.72, 0.78, 0.88);
        vec3 base2 = mix(deep2, ridge2, tex2 * 0.55 + hNorm2 * 0.35);
        base2 += sunTint * rim2 * 0.22;
        base2 = mix(mix(uHorizon, skyHaze, 0.42) * 0.90, base2, smoothstep(0.04, 0.72, hNorm2));
        col = mix(col, base2, m2);
      }

      // Layer 3: nearest soft foothill band (muted atmospheric slate-olive silhouette)
      float m3 = inland * (1.0 - smoothstep(r3 - 0.002, r3 + 0.002, h));
      if (m3 > 0.001) {
        float hNorm3 = clamp(h / max(r3, 0.01), 0.0, 1.0);
        float tex3 = fbm(vec2(az * 24.0 + h * 12.0 + 9.4, h * 55.0));
        float rim3 = smoothstep(0.80, 1.0, hNorm3) * sunAzBoost * sunUp;
        vec3 base3 = mix(uZenith * vec3(0.42, 0.49, 0.58), skyHaze * vec3(0.52, 0.58, 0.68), hNorm3 * 0.55 + tex3 * 0.28);
        base3 += sunTint * rim3 * 0.16;
        base3 = mix(mix(uHorizon, skyHaze, 0.55) * 0.72, base3, smoothstep(0.0, 0.68, hNorm3));
        col = mix(col, base3, m3);
      }
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSky() {
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    side: BackSide,
    depthWrite: false,
    // In the transparent queue, though it blends nothing: it has to come after the river banks,
    // or it would be painted, and paid for, under all the water.
    transparent: true,
    blending: NoBlending,
    uniforms: {
      uZenith: { value: new Color() },
      uHorizon: { value: new Color() },
      uGround: { value: new Color() },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uSunColor: { value: new Color() },
      uMoonDir: { value: new Vector3(0, 1, 0) },
      uStars: { value: 0 },
      uNight: { value: 0 },
      uTime: { value: 0 },
    },
  });
  const mesh = new Mesh(new SphereGeometry(1000, 48, 24), material);
  mesh.name = "sky";
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  mesh.layers.enable(1); // Reflect sky directly in planar water
  return mesh;
}

export function updateSky(sky: Mesh, a: Atmosphere, camPos: Vector3, time: number) {
  sky.position.copy(camPos);
  const u = (sky.material as ShaderMaterial).uniforms;
  u.uZenith.value.copy(a.zenith);
  u.uHorizon.value.copy(a.horizon);
  u.uGround.value.copy(a.ground);
  u.uSunDir.value.copy(a.sunDir);
  u.uSunColor.value.copy(a.sun);
  u.uMoonDir.value.copy(a.moonDir);
  u.uStars.value = a.stars;
  u.uNight.value = a.night;
  u.uTime.value = time;
}
