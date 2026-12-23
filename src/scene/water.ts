// River and sea surfaces: one shader that flows with the current, reflects the sky,
// catches the sun and mirrors the nearest lamps and lanterns at night.

import {
  NoColorSpace, RepeatWrapping, type Texture,
  BufferGeometry,
  PlaneGeometry, Matrix4, Vector2,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  ShaderMaterial,
  Vector3,
  Vector4,
} from "three";
import { loadAtlas } from "./assets";
import { type Atmosphere, MOON_COLOR } from "./atmosphere";
import { clamp, smoothstep } from "./math";
import { frameAt, halfWidth, heightAt, S_MAX, WATERFALLS, waterLevel } from "./river";
import { SKYLINE } from "./sky";
import type { Quality } from "./terrain";

export const MAX_WATER_LIGHTS = 8;

const vertex = /* glsl */ `
  attribute vec3 aFlow;   // xz direction, speed
  attribute float aEdge;  // 0 centre .. 1 bank
  attribute float aFoam;  // white water on falls and rapids
  attribute float aCanyon; // 1 in upper canyon (s < 240) .. 0 downstream
  attribute float aHead;  // 0 at spring head (s = -12) .. 1 downstream
  attribute float aSea;   // 1 on open ocean, 0 on river
  attribute float aDepth; // metres of water over the ground, near the banks
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vFlow;
  varying float vEdge;
  varying float vFoam;
  varying float vCanyon;
  varying float vHead;
  varying float vSea;
  varying float vDepth;
  varying vec3 vSurfN;
  vec3 swellAt(vec2 p, vec2 dir, float k, float amp, float speed) {
    float phase = dot(p,dir)*k - speed*uTime;
    return vec3(dir.x*0.42*cos(phase),sin(phase),dir.y*0.42*cos(phase))*amp;
  }
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float open = 1.0 - smoothstep(0.0, 0.4, aFlow.z);
    if (open > 0.0) {
      wp.xyz += open * (swellAt(wp.xz,vec2(0.6,0.8),0.18,0.31,1.33)
        + swellAt(wp.xz,vec2(-0.28,0.96),0.31,0.16,1.74));
    }
    vWorld = wp.xyz;
    vFlow = aFlow;
    vEdge = aEdge;
    vFoam = aFoam;
    vCanyon = aCanyon;
    vHead = aHead;
    vSea = aSea;
    vDepth = aDepth;
    vSurfN = normal;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const fragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunI;
  uniform vec3 uMoonDir;
  uniform vec3 uMoonColor;
  uniform float uMoonI;
  uniform float uNight;
  uniform vec3 uLightColor;
  uniform float uLightI;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uAmbient;
  uniform vec4 uLights[${MAX_WATER_LIGHTS}];
  uniform vec3 uLightCols[${MAX_WATER_LIGHTS}];
  varying vec3 vWorld;
  varying vec3 vFlow;
  varying float vEdge;
  varying float vFoam;
  varying float vCanyon;
  varying float vHead;
  varying float vSea;
  varying float vDepth;
  varying vec3 vSurfN;

  uniform sampler2D uRipples;
  uniform int uCount;
  uniform vec2 uBoat;
  uniform vec2 uAxis;
  uniform float uWake;
  uniform mat4 uMirrorVP;
  uniform sampler2D uMirror;
  uniform float uReflect;
  uniform vec2 uShore;
  ${SKYLINE}

  // Slope towards +x and +z and height, each with a spread of one. Baked in blender/assets/water.py
  vec3 ripple(vec2 uv) { return (texture2D(uRipples, uv).rgb - 0.5) * 6.4; }

  // What the reflected sky gains around the sun or the moon.
  vec3 halo(vec3 R, float horizonBand, vec3 dir, vec3 color, float intensity) {
    vec2 flatR = R.xz * inversesqrt(max(dot(R.xz, R.xz), 1e-5));
    vec2 flatL = dir.xz * inversesqrt(max(dot(dir.xz, dir.xz), 1e-5));
    float side = pow(clamp(dot(flatR, flatL) * 0.5 + 0.5, 0.0, 1.0), 2.5);
    float r = max(dot(R, dir), 0.0);
    return mix(uHorizon, color, 0.42 * side) * horizonBand * (0.24 + 0.26 * side) * (0.45 + 0.55 * (1.0 - vCanyon))
      + color * (pow(r, 14.0) * 0.26 + pow(r, 52.0) * 0.18) * intensity
        * smoothstep(0.02, 0.24, dir.y) * smoothstep(0.0, 0.18, intensity);
  }

  // Smooth elevation-damped GGX sun/moon glints (no pop as the sun sets, moonlight <= 1.35)
  vec3 glint(vec3 N, vec3 V, vec3 dir, vec3 color, float intensity) {
    vec3 H = normalize(dir + V);
    float NoH = max(dot(N, H), 0.0);
    float NoL = max(dot(N, dir), 0.0);
    if (NoH <= 0.62 || NoL <= 0.0) return vec3(0.0);
    float lowAngle = smoothstep(0.04, 0.36, dir.y);
    float nightEase = smoothstep(0.38, 0.72, uAmbient);
    float rough = max(0.075, mix(0.115, 0.075, lowAngle)) + 0.065 * vFoam + 0.035 * vCanyon * (1.0 - lowAngle);
    float a2 = rough * rough;
    float denom = NoH * NoH * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159 * denom * denom);
    float omvh = 1.0 - max(dot(V, H), 0.0);
    float omvh2 = omvh * omvh;
    float Fh = 0.02 + 0.98 * (omvh2 * omvh2 * omvh);
    float gain = mix(0.28, 0.80, lowAngle) * (1.0 - 0.58 * vCanyon * (1.0 - lowAngle)) * (1.0 - 0.72 * vFoam);
    gain *= mix(0.36, 1.0, nightEase) * mix(1.0, smoothstep(0.02, 0.14, dir.y), nightEase);
    float most = mix(1.35, 2.2, nightEase);
    return min(color * intensity * min(D * Fh * NoL * gain, most), vec3(most));
  }

  void main() {
    vec3 toCam = cameraPosition - vWorld;
    float dist = length(toCam);
    if (vSea > 0.5 && dist >= uFogFar) {
      gl_FragColor = vec4(skyline(-toCam), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    vec2 p = vWorld.xz;

    // Calm sunset/twilight pools stay silky and glassy; rapids carry gentle crisp riffles
    float calmToRapid = clamp((vFlow.z - 0.65) / 2.8, 0.0, 1.0);
    float sunsetCalm = mix(0.80, 1.0, smoothstep(0.45, 0.85, uAmbient));
    float ampScale = (vSea < 0.5 ? mix(0.70, 1.45, calmToRapid) : 1.0) * sunsetCalm;

    // The wind blows down the valley, so one tile lies along it at two sizes. The small one also
    // rides the current: it moves with it for a moment and starts again under cover of a second
    // copy, because carrying it on forever stretches it wherever the speed changes.
    vec2 q = vec2(p.x, -p.y);
    vec3 swell = ripple(q * 0.0205 + vec2(uTime * 0.004, uTime * 0.016));
    float turn = uTime / 2.6;
    float phase = fract(turn), other = fract(turn + 0.5);
    vec2 carried = vec2(vFlow.x, -vFlow.y) * vFlow.z * 1.5;
    vec2 lean = vec2(uTime * 0.05, uTime * 0.22);
    const mat2 R1 = mat2(0.921, -0.391, 0.391, 0.921);
    vec2 jump = fract(floor(vec2(turn, turn + 0.5)) * 0.379);
    vec3 fineA = ripple(R1 * (q + lean - carried * (phase - 0.5)) * 0.076 + jump.x);
    vec3 fineB = ripple(R1 * (q + lean - carried * (other - 0.5)) * 0.076 + jump.y + 0.5);
    float share = abs(phase * 2.0 - 1.0);
    vec3 fine = mix(fineA, fineB, share) / sqrt(share * share + (1.0 - share) * (1.0 - share));
    vec2 back = vec2(fine.x, -fine.y) * R1;
    fine.xy = vec2(back.x, -back.y);
    vec2 g = (swell.xy * 0.020 + fine.xy * 0.026) * ampScale;
    // Foam breaks up along the crests
    float crest = 0.5 + 0.17 * fine.z, broad = 0.5 + 0.17 * swell.z;
    float vein = clamp(1.0 - 0.62 * abs(fine.z), 0.0, 1.0);

    vec3 baseN = normalize(vSurfN);
    vec3 N = normalize(baseN + vec3(-g.x, 0.0, -g.y));
    vec3 V = toCam / max(dist, 0.001);
    // Soften high-frequency ripples gently with distance while preserving crisp glancing shimmer
    N = normalize(mix(N, baseN, smoothstep(105.0, 580.0, dist) * 0.72));

    // Crisp Schlick Fresnel (water F0 = 0.02)
    float NoV = clamp(dot(N, V), 0.0, 1.0);
    float oneMinusNV = 1.0 - NoV;
    float oneMinusNV2 = oneMinusNV * oneMinusNV;
    float fres = 0.02 + 0.96 * (oneMinusNV2 * oneMinusNV2 * oneMinusNV);
    vec3 R = reflect(-V, N);

    // Rich analytic sky, warm sunset-azimuth band, and dark bank-silhouette reflections
    // (shines cleanly even when planar mirror RT is off on tier <= 2 or mobile!)
    float ry = clamp(R.y, 0.0, 1.0);
    vec3 sky = mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.56, ry), 0.78));
    float horizonBand = pow(1.0 - ry, 4.2);
    // Sun and moon are lit apart. One light sliding between them put a glare at sunset where
    // there was nothing in the sky.
    float day = uSunI / max(uSunI + uMoonI, 1e-4);
    if (day > 0.01) sky += halo(R, horizonBand, uSunDir, uSunColor, uSunI) * day;
    if (day < 0.99) sky += halo(R, horizonBand, uMoonDir, uMoonColor, uMoonI) * (1.0 - day);
    // Soft darkened tree/bank silhouettes reflected along valley shorelines
    float bankOcc = smoothstep(0.32, 0.96, vEdge) * (1.0 - smoothstep(0.0, 0.22, ry)) * (1.0 - vSea);
    vec3 shadowBank = uDeep * 0.42 + vec3(0.015, 0.025, 0.020) * uAmbient;
    sky = mix(sky, shadowBank, bankOcc * 0.48);
    if (vCanyon > 0.005) {
      vec3 canyonSky = mix(uDeep * (uAmbient * 0.95 + 0.14), uZenith * 0.76, smoothstep(0.05, 0.62, ry));
      sky = mix(sky, canyonSky, vCanyon * 0.48 * (1.0 - smoothstep(0.22, 0.72, ry)));
    }

    // On a strong GPU the banks and the trees are really mirrored, in place of the painted sky.
    // The picture is a little narrower than what the ripples ask for, so it fades at its edges.
    if (uReflect > 0.0 && dist < 260.0) {
      vec4 mirror = uMirrorVP * vec4(vWorld, 1.0);
      vec2 st = 0.5 + 0.5 * mirror.xy / max(mirror.w, 0.01) + g * vec2(0.30, 0.75);
      vec2 inside = smoothstep(vec2(0.0), vec2(0.10), st) * smoothstep(vec2(0.0), vec2(0.10), 1.0 - st);
      if (mirror.w > 0.0 && inside.x * inside.y > 0.0) {
        vec4 reflected = texture2D(uMirror, st);
        sky = mix(sky, reflected.rgb, reflected.a * uReflect * inside.x * inside.y * (1.0 - smoothstep(130.0, 260.0, dist)));
        fres = min(1.0, fres + 0.05 * uReflect);
      }
    }

    // Patagonian glacial-teal / slate-navy Beer-Lambert depth absorption
    float shallows = smoothstep(0.42, 0.98, vEdge);
    float optDepth = mix(mix(2.4, 0.08, smoothstep(0.15, 1.02, vEdge)), 3.5, vSea);
    vec3 transmit = exp(-vec3(1.15, 0.52, 0.44) * optDepth);
    vec3 deepWater = uDeep * uAmbient;
    vec3 shallowWater = uShallow * (uAmbient * 0.88 + 0.08);
    vec3 bedTint = vec3(0.12, 0.11, 0.09) * (uAmbient * 0.85 + 0.10);
    vec3 base = mix(deepWater, shallowWater, clamp(transmit.g, 0.0, 1.0));
    base = mix(base, bedTint, clamp(transmit.r * 0.62, 0.0, 0.62) * shallows * (1.0 - vSea));
    // Subtle sunlit mineral shimmer in river shallows (fine wavelet sparkle, zero repeating cyan caustics)
    if (shallows > 0.02 && uLightI > 0.05 && vSea < 0.5) {
      float twinkle = pow(clamp(crest * vein * 1.6, 0.0, 1.0), 3.0);
      base += mix(uShallow, uLightColor, 0.35) * twinkle * shallows * min(uLightI, 1.0) * 0.24 * smoothstep(0.02, 0.24, uSunDir.y);
    }
    vec3 col = mix(base, sky, fres);

    if (uSunI > 0.01) col += glint(N, V, uSunDir, uSunColor, uSunI);
    if (uMoonI > 0.01) col += glint(N, V, uMoonDir, uMoonColor, uMoonI);
    // The path of light under a low sun
    float path = smoothstep(-0.02, 0.05, uSunDir.y) * (1.0 - smoothstep(0.25, 0.5, uSunDir.y));
    if (path > 0.01) {
      float NoH = max(dot(N, normalize(uSunDir + V)), 0.0);
      col += uSunColor * (pow(NoH, 220.0) * 1.5 + pow(NoH, 48.0) * 0.28) * path * (1.0 - vCanyon) * (1.0 - vFoam);
    }

    // Crisp warm lantern & lamp reflections across twilight water
    for (int i = 0; i < ${MAX_WATER_LIGHTS}; i++) {
      if (i >= uCount) break;
      vec4 L = uLights[i];
      if (L.w <= 0.0) continue;
      vec3 toL = L.xyz - vWorld;
      float dl2 = dot(toL, toL);
      if (dl2 > 36000.0) continue;
      // Measured from the halfway vector, a lamp draws a path towards the reader instead of a disc
      float nh = max(dot(N, normalize(toL * inversesqrt(max(dl2, 0.01)) + V)), 0.0);
      if (nh > 0.94) {
        float streak = pow(nh, 210.0) * 0.95 + pow(nh, 1300.0) * 2.6;
        col += uLightCols[i] * L.w * streak / (1.0 + dl2 * 0.0012);
      }
    }

    float n = crest * 0.48 + vein * 0.52;

    // A line of foam where the water meets the ground, and a fainter one that the last wave left
    float edgeFoam = 0.0;
    if (vDepth < 0.9 && vSea < 0.5) {
      float reach = vDepth + 0.045 * sin(uTime * 1.15 + p.x * 0.33 + p.y * 0.27) + (crest - 0.5) * 0.10 + (broad - 0.5) * 0.24;
      float lace = 0.62 + 0.38 * smoothstep(0.20, 0.90, vein);
      float line = (1.0 - smoothstep(0.02, 0.26, reach)) * smoothstep(-0.18, -0.02, reach) * 0.86;
      float left = (1.0 - smoothstep(0.0, 0.16, abs(reach - 0.50))) * smoothstep(0.40, 0.62, broad) * 0.30;
      edgeFoam = max(line * lace, left) * mix(0.72, 1.0, calmToRapid);
    }
    float fallFoam = vFoam > 0.005 ? vFoam * smoothstep(0.18, 0.74, n * 0.85 + vein * 0.25 + vFoam * 0.32) : 0.0;

    float wake = 0.0;
    if (uWake > 0.005) {
      vec2 local = p - uBoat;
      float along = dot(local, uAxis);
      float across = abs(dot(local, vec2(-uAxis.y, uAxis.x)));
      wake = (1.0 - smoothstep(0.08, 0.56, abs(across - 0.86 - abs(along) * 0.21 + (n - 0.5) * 0.63)))
        * (1.0 - smoothstep(2.0, 14.0, abs(along))) * uWake;
    }
    // Organic patchy surf waves near the coastal headland (only computed within 90 m of uShore)
    float breaker = 0.0;
    vec2 toShore = p - uShore;
    float shoreDist2 = dot(toShore, toShore);
    if (shoreDist2 < 8100.0) {
      float shoreAngle = atan(toShore.y, toShore.x);
      float surfWarp = (broad - 0.5) * 14.0 + (crest - 0.5) * 6.5 + sin(shoreAngle * 3.0 + uTime * 0.35) * 3.2;
      float shore = sqrt(shoreDist2) + surfWarp;
      float surfPatch1 = smoothstep(0.24, 0.74, broad * 0.55 + crest * 0.45);
      float surfPatch2 = smoothstep(0.28, 0.78, vein * 0.5 + broad * 0.5);
      float b1 = (1.0 - smoothstep(-1.4, 3.8, abs(shore - 44.0 - 2.4 * sin(uTime * 0.9)))) * surfPatch1;
      float b2 = (1.0 - smoothstep(-1.6, 4.4, abs(shore - 61.0 - 2.2 * sin(uTime * 0.9 + 1.8)))) * 0.58 * surfPatch2;
      breaker = max(b1, b2) * 0.50;
    }
    float depth = (1.0-smoothstep(0.18, 0.96, vEdge))*(1.0-fres);
    col *= 1.0 - depth * 0.16;

    // Soft aerated whitewater foam filling the #top spring inlet (s = -16..-2) cleanly
    float springFoam = 0.0;
    if (vSea < 0.5 && vHead > 0.005 && vHead < 0.99) {
      float springMask = smoothstep(0.0, 0.16, vHead) * (1.0 - smoothstep(0.32, 0.95, vHead));
      springFoam = springMask * (0.42 + 0.58 * smoothstep(0.20, 0.74, crest * 0.55 + vein * 0.45)) * 0.78;
    }
    float foam = clamp(max(edgeFoam, max(fallFoam, springFoam)) + wake * 0.48 * n + breaker * (0.45 + 0.55 * n), 0.0, 1.0);
    if (foam > 0.002) {
      vec3 foamCol = mix(vec3(0.88, 0.93, 0.96) * (uAmbient * 0.82 + 0.10), uLightColor * 0.92, 0.16 * clamp(uLightI, 0.0, 1.0));
      foamCol = mix(foamCol, mix(uShallow * 1.35, foamCol, 0.65), clamp(springFoam, 0.0, 1.0));
      col = mix(col, foamCol, foam * 0.86);
    }

    // Smooth shoreline & spring-head alpha blending so meltwater dissolves seamlessly into the pool
    float alpha = 1.0;
    if (vSea < 0.5) {
      float headFade = smoothstep(0.0, 0.18, vHead + (n - 0.5) * 0.12);
      float shoreAlpha = smoothstep(-0.05, 0.30, vDepth + (n - 0.5) * 0.06);
      alpha = clamp(max(shoreAlpha, max(edgeFoam * 0.90, max(fallFoam * 0.92, springFoam * 0.92))), 0.0, 1.0) * headFade;
    }

    float fogDist = max(0.0, dist - uFogNear * 0.45);
    float fogSpan = max(1.0, uFogFar - uFogNear * 0.45);
    float fog = clamp(1.0 - exp(-pow(fogDist / (fogSpan * 0.72), 1.35) * 1.10), 0.0, 1.0);
    fog *= smoothstep(uFogNear * 0.35, uFogNear * 1.1, dist);
    vec3 aerialCol = uFogColor;
    // Open water fades into the sky right above it, so there is no band along the horizon.
    float open = max(vSea, 1.0 - smoothstep(0.0, 0.4, vFlow.z));
    if (open > 0.0) {
      fog = mix(fog, smoothstep(uFogFar * 0.25, uFogFar * 0.98, dist), open);
      aerialCol = mix(aerialCol, skyline(-toCam), open);
    }
    if (open < 1.0 && uSunI > 0.01) {
      float sunCos = max(dot(-V, uSunDir), 0.0);
      float mie = pow(sunCos, 6.0) * 0.20 + pow(sunCos, 32.0) * 0.14;
      aerialCol += uSunColor * min(uSunI, 1.0) * mie * 0.18 * (1.0 - open);
    }
    col = mix(col, aerialCol, fog);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Until it arrives the water is flat. */
function ripples(invalidate: () => void): Texture | null {
  const tex = loadAtlas("/media/river-water.webp", NoColorSpace, 8, invalidate, false);
  if (tex) tex.wrapS = tex.wrapT = RepeatWrapping;
  return tex ?? null;
}

export function createWaterMaterial(invalidate: () => void = () => {}) {
  const lights = Array.from({ length: MAX_WATER_LIGHTS }, () => new Vector4(0, 0, 0, 0));
  const lightCols = Array.from({ length: MAX_WATER_LIGHTS }, () => new Color(0, 0, 0));
  return new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uBoat: { value: new Vector2() }, uAxis: { value: new Vector2() }, uWake: { value: 0 },
      uMirrorVP: { value: new Matrix4() }, uMirror: { value: null }, uReflect: { value: 0 },
      uShore: { value: new Vector2() },
      uRipples: { value: ripples(invalidate) },
      uCount: { value: 0 },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uSunColor: { value: new Color() },
      uSunI: { value: 0 },
      uMoonDir: { value: new Vector3(0, 1, 0) },
      uMoonColor: { value: new Color() },
      uMoonI: { value: 0 },
      uNight: { value: 0 },
      uLightColor: { value: new Color() },
      uLightI: { value: 1 },
      uZenith: { value: new Color() },
      uHorizon: { value: new Color() },
      uDeep: { value: new Color() },
      uShallow: { value: new Color() },
      uFogColor: { value: new Color() },
      uFogNear: { value: 50 },
      uFogFar: { value: 800 },
      uAmbient: { value: 1 },
      uLights: { value: lights },
      uLightCols: { value: lightCols },
    },
  });
}

export function updateWaterMaterial(m: ShaderMaterial, a: Atmosphere, time: number) {
  const u = m.uniforms;
  u.uTime.value = time;
  u.uSunDir.value.copy(a.sunDir);
  u.uSunColor.value.copy(a.sun);
  u.uSunI.value = Math.min(1.15, a.sunKeyI * 0.42);
  u.uMoonDir.value.copy(a.moonDir);
  u.uMoonColor.value.copy(MOON_COLOR);
  u.uMoonI.value = a.moonKeyI * 0.42;
  u.uNight.value = a.night;
  u.uLightColor.value.copy(a.lightColor);
  u.uLightI.value = Math.min(1.15, a.lightI * 0.42);
  u.uZenith.value.copy(a.zenith);
  u.uHorizon.value.copy(a.horizon);
  u.uDeep.value.copy(a.deep);
  u.uShallow.value.copy(a.shallow);
  u.uFogColor.value.copy(a.fog);
  u.uFogNear.value = a.fogNear;
  u.uFogFar.value = a.fogFar;
  u.uAmbient.value = 0.36 + 0.64 * (1 - a.night);
}

export const WATER_START = -16;
const WATER_END = 3000;

export function buildRiver(material: ShaderMaterial, quality: Quality): Group {
  const stepS = quality === "low" ? 3.5 : 2.2;
  const across = 18;
  const rows = Math.ceil((WATER_END - WATER_START) / stepS) + 1;
  const verts = rows * (across + 1);
  const pos = new Float32Array(verts * 3);
  const norm = new Float32Array(verts * 3);
  const flow = new Float32Array(verts * 3);
  const edge = new Float32Array(verts);
  const foam = new Float32Array(verts);
  const canyon = new Float32Array(verts);
  const head = new Float32Array(verts);
  const sea = new Float32Array(verts);
  const depth = new Float32Array(verts).fill(4);
  for (let r = 0; r < rows; r++) {
    const s = Math.min(WATER_END, WATER_START + r * stepS);
    const f = frameAt(s);
    const W = waterLevel(s);
    const R = halfWidth(s);
    // Rounded plunge-basin nose at #top spring source (s = -16..-4)
    const noseT = clamp((s - WATER_START) / 12, 0, 1);
    const bankPad = 2.60 * Math.sin(noseT * Math.PI * 0.5) + 0.35 * smoothstep(-16, -12, s);
    const half = R + bankPad;
    const slope = Math.abs(waterLevel(s + 3) - waterLevel(s - 3)) / 6;
    const ds = (waterLevel(s - 2) - waterLevel(s + 2)) / 4;
    const invN = 1 / Math.hypot(1, ds);
    const nx = f.tx * ds * invN;
    const ny = invN;
    const nz = f.tz * ds * invN;
    const speed = clamp(0.7 + slope * 16, 0.7, 7);
    let plume = 0;
    for (const wf of WATERFALLS) {
      const distWf = s - wf;
      if (distWf >= -14 && distWf <= 34) {
        const w = distWf < 0 ? smoothstep(-14, -2, distWf) * 0.55 : 1 - smoothstep(8, 34, distWf);
        if (w > plume) plume = w;
      }
    }
    const white = Math.max(smoothstep(0.12, 0.52, slope), plume * 0.88);
    const canyonW = 1 - smoothstep(150, 260, s);
    const headW = smoothstep(-16, 4, s);
    // Wide apart in the middle and close together where the water ends
    const near = Math.min(1, R / 4.5);
    const bank = [R - 1.7 * near, R - 0.95 * near, R - 0.3 * near, R + 0.25 * near, R + 1.0 * near, half].map((v) => Math.min(v, half));
    const lane = (c: number) => {
      const from = Math.min(c, across - c);
      const v = from < 6 ? bank[5 - from] : (bank[0] * (across / 2 - from)) / (across / 2 - 5);
      return c * 2 < across ? -v : v;
    };
    for (let c = 0; c <= across; c++) {
      const v = lane(c);
      const i = r * (across + 1) + c;
      pos[i * 3] = f.x + f.rx * v;
      pos[i * 3 + 1] = W;
      pos[i * 3 + 2] = f.z + f.rz * v;
      norm[i * 3] = nx;
      norm[i * 3 + 1] = ny;
      norm[i * 3 + 2] = nz;
      flow[i * 3] = f.tx;
      flow[i * 3 + 1] = f.tz;
      flow[i * 3 + 2] = speed * (1 - smoothstep(2780, 2920, s));
      const edgeVal = Math.abs(v) / Math.max(R, 1.4);
      edge[i] = Math.max(edgeVal, (1 - smoothstep(-16, -12, s)) * 0.96);
      foam[i] = white;
      canyon[i] = canyonW;
      head[i] = headW;
      sea[i] = 0;
      if (Math.min(c, across - c) < 6) depth[i] = clamp(W - heightAt(s, v), -1, 4);
    }
  }
  // The shader lets the bed show near the banks and at the spring head. What is certain to be
  // opaque goes in its own mesh, drawn before the bed it hides.
  const solid = (i: number) => depth[i] >= 0.42 && head[i] >= 0.35;
  const strips = [{ index: [] as number[], rows: [0] }, { index: [] as number[], rows: [0] }];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < across; c++) {
      const a = r * (across + 1) + c;
      const b = a + 1;
      const d = a + across + 1;
      const e = d + 1;
      strips[[a, b, d, e].every(solid) ? 0 : 1].index.push(a, b, d, b, e, d);
    }
    for (const strip of strips) strip.rows.push(strip.index.length);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new Float32BufferAttribute(norm, 3));
  geo.setAttribute("aFlow", new Float32BufferAttribute(flow, 3));
  geo.setAttribute("aEdge", new Float32BufferAttribute(edge, 1));
  geo.setAttribute("aFoam", new Float32BufferAttribute(foam, 1));
  geo.setAttribute("aCanyon", new Float32BufferAttribute(canyon, 1));
  geo.setAttribute("aHead", new Float32BufferAttribute(head, 1));
  geo.setAttribute("aSea", new Float32BufferAttribute(sea, 1));
  geo.setAttribute("aDepth", new Float32BufferAttribute(depth, 1));
  geo.computeBoundingSphere();
  const river = new Group();
  river.name = "river";
  river.userData.stepS = stepS;
  strips.forEach(({ index, rows }, shallow) => {
    const part = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geo.attributes)) part.setAttribute(name, attribute);
    part.boundingSphere = geo.boundingSphere;
    part.setIndex(index);
    const mesh = new Mesh(part, shallow ? material : opaque(material));
    mesh.name = shallow ? "river-banks" : "river-deep";
    mesh.renderOrder = shallow ? -3 : 2;
    mesh.userData.rows = rows;
    mesh.matrixAutoUpdate = false;
    river.add(mesh);
  });
  return river;
}

const solidWater = new WeakMap<ShaderMaterial, ShaderMaterial>();
/** The same water without blending. It shares the uniforms. */
function opaque(material: ShaderMaterial): ShaderMaterial {
  let deep = solidWater.get(material);
  if (!deep) {
    deep = material.clone();
    deep.uniforms = material.uniforms;
    deep.transparent = false;
    material.addEventListener("dispose", () => deep!.dispose());
    solidWater.set(material, deep);
  }
  return deep;
}

// Rows are ordered along the river. Keep a margin for bends and camera setbacks,
// capped within terrain residency (~1,470 m) so draw-range stays lean.
export function waterRange(river: Group, s: number, fogFar: number) {
  const { stepS } = river.userData;
  const ahead = Math.min(fogFar * 1.08 + 60, 1600);
  for (const mesh of river.children as Mesh[]) {
    const rows = mesh.userData.rows as number[];
    const row = (at: number) => rows[clamp(Math.floor((at - WATER_START) / stepS), 0, rows.length - 1)];
    const first = row(s - 400);
    mesh.geometry.setDrawRange(first, row(s + ahead + stepS) - first);
  }
}

export function buildSea(material: ShaderMaterial, quality: Quality = "high"): Mesh {
  // Concentrate vertices under the camera and spread the edges to the horizon.
  const resolution = quality === "low" ? 80 : 128;
  const geo = new PlaneGeometry(2,2,resolution,resolution);
  const p = geo.attributes.position;
  const warp = (u: number) => 104*u + 540*u**3 + 6356*u**9;
  for (let i=0; i<p.count; i++) p.setXY(i,warp(p.getX(i)),warp(p.getY(i)));
  geo.rotateX(-Math.PI / 2);
  const f = frameAt(Math.min(S_MAX, 2950));
  geo.translate(f.x, 0, f.z);
  const n = geo.attributes.position.count;
  const sea = new Float32Array(n);
  sea.fill(1);
  const head = new Float32Array(n);
  head.fill(1);
  geo.setAttribute("aFlow", new Float32BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("aEdge", new Float32BufferAttribute(new Float32Array(n), 1));
  geo.setAttribute("aFoam", new Float32BufferAttribute(new Float32Array(n), 1));
  geo.setAttribute("aCanyon", new Float32BufferAttribute(new Float32Array(n), 1));
  geo.setAttribute("aHead", new Float32BufferAttribute(head, 1));
  geo.setAttribute("aSea", new Float32BufferAttribute(sea, 1));
  geo.setAttribute("aDepth", new Float32BufferAttribute(new Float32Array(n).fill(4), 1));
  const mesh = new Mesh(geo, opaque(material));
  mesh.name = "sea";
  mesh.renderOrder = 2;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Light sources that can be mirrored on the water; the nearest ones each frame win. */
export class WaterLights {
  private items: { pos: Vector3; color: Color; intensity: number; nightOnly: boolean }[] = [];
  private order: number[] = [];

  add(pos: Vector3, color: Color, intensity: number, nightOnly = true) {
    this.items.push({ pos, color, intensity, nightOnly });
  }

  update(m: ShaderMaterial, camPos: Vector3, lamps: number, limit = MAX_WATER_LIGHTS) {
    const lights = m.uniforms.uLights.value as Vector4[];
    const cols = m.uniforms.uLightCols.value as Color[];
    this.order.length = 0;
    for (let i = 0; i < this.items.length; i++) {
      const lamp = this.items[i];
      if ((!lamp.nightOnly || lamps > 0.01) && lamp.pos.distanceToSquared(camPos) < 260 ** 2) this.order.push(i);
    }
    m.uniforms.uCount.value = Math.min(limit, this.order.length);
    this.order.sort((a, b) => this.items[a].pos.distanceToSquared(camPos) - this.items[b].pos.distanceToSquared(camPos));
    for (let k = 0; k < MAX_WATER_LIGHTS; k++) {
      const it = this.items[this.order[k]];
      if (!it) {
        lights[k].w = 0;
        continue;
      }
      const level = it.nightOnly ? lamps : 1;
      lights[k].set(it.pos.x, it.pos.y, it.pos.z, it.intensity * level);
      cols[k].copy(it.color);
    }
  }
}
