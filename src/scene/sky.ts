// Sky dome: gradient, sun and its halo, a few high clouds, stars and the moon at night.

import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import type { Atmosphere } from "./atmosphere";

const vertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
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

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.02, 0.62, h), 0.65));
    col = mix(col, uGround, (1.0 - smoothstep(-0.3, 0.0, h)));

    float sunUp = smoothstep(-0.25, 0.05, uSunDir.y);
    float sd = max(dot(d, uSunDir), 0.0);
    if (sunUp > 0.005) {
      // Rayleigh warm horizon belt + Henyey-Greenstein Mie forward scattering around the sun
      float horizonGlow = pow(1.0 - clamp(abs(h), 0.0, 1.0), 4.8);
      float band = horizonGlow * pow(sd * 0.5 + 0.5, 2.8);
      float gMie = 0.78;
      float mieDenom = max(1.0 + gMie * gMie - 2.0 * gMie * sd, 0.04);
      float miePhase = (1.0 - gMie * gMie) / (4.0 * 3.14159 * mieDenom * sqrt(mieDenom));
      col += uSunColor * band * 0.22 * sunUp;
      col += uSunColor * min(miePhase * 0.085, 0.90) * (0.35 + 0.65 * horizonGlow) * sunUp;
      col += uSunColor * (pow(sd, 6.0) * 0.20 + pow(sd, 72.0) * 0.52) * sunUp;
      col += uSunColor * smoothstep(0.99935, 0.99968, sd) * 3.4 * smoothstep(-0.02, 0.02, uSunDir.y);
    }

    // Dramatic backlit Patagonian cloud strata (4-octave FBM, fast-skipped at night uNight >= 0.85)
    float c = 0.0;
    float cloudMask = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.28, 0.78, h));
    if (cloudMask > 0.005 && uNight < 0.85) {
      vec2 cp = d.xz / max(h + 0.09, 0.04) * vec2(0.75, 1.35) + vec2(uTime * 0.004, uTime * 0.002);
      float cNoise = fbm(cp * 0.78);
      float detailNoise = fbm(cp * 1.95 - vec2(uTime * 0.003, 0.0));
      float strata = cNoise * 0.72 + detailNoise * 0.28;
      c = smoothstep(0.50, 0.84, strata);
      float rim = pow(sd, 4.5) * (1.0 - smoothstep(0.54, 0.86, strata)) * smoothstep(0.42, 0.66, strata);
      vec3 cloudShadow = mix(uZenith * 0.76, uHorizon * 0.84, 0.45);
      vec3 cloudLit = mix(uHorizon * 1.04, uSunColor * 1.12, 0.42 + 0.44 * pow(sd, 3.0));
      vec3 cloudCol = mix(cloudShadow, cloudLit, smoothstep(0.35, 0.85, detailNoise) * 0.7 + 0.2) * (1.0 - uNight * 0.85);
      cloudCol += uSunColor * rim * 0.62 * sunUp * (1.0 - uNight);
      col = mix(col, cloudCol, c * cloudMask * 0.62);

      float bank = smoothstep(0.44, 0.76, detailNoise);
      col = mix(col, cloudShadow * 0.88 * (1.0 - uNight * 0.85), bank * cloudMask * 0.24);
      float shafts = pow(max(0.0, sd), 8.0) * sunUp * (1.0 - uNight);
      if (shafts > 0.005) {
        float streak = 0.72 + 0.28 * fbm(vec2(d.x * 3.5 - d.z * 1.8, h * 2.5 - uTime * 0.008));
        col += uSunColor * shafts * 0.12 * streak * (1.0 - c);
      }
    }
    // stars (primary bright + faint secondary field)
    if (uStars > 0.001 && h > 0.02) {
      vec3 sp = d * 260.0;
      vec3 cell = floor(sp);
      float r = hash3(cell);
      if (r > 0.982) {
        vec3 q = fract(sp) - 0.5;
        float tw = 0.68 + 0.32 * sin(uTime * (1.5 + r * 3.0) + r * 80.0);
        float st = (1.0 - smoothstep(0.0, 0.16, length(q))) * tw;
        col += vec3(0.9, 0.93, 1.0) * st * uStars * smoothstep(0.03, 0.28, h) * (1.0 - c * 0.8);
      }
      vec3 sp2 = d * 410.0 + 19.3;
      vec3 cell2 = floor(sp2);
      float r2 = hash3(cell2);
      if (r2 > 0.986) {
        vec3 q2 = fract(sp2) - 0.5;
        float st2 = (1.0 - smoothstep(0.0, 0.18, length(q2))) * 0.42;
        col += vec3(0.84, 0.89, 1.0) * st2 * uStars * smoothstep(0.05, 0.34, h) * (1.0 - c * 0.85);
      }
    }

    if (uNight > 0.01 && h > 0.0) {
      float dust = dot(d, normalize(vec3(0.42, 0.65, 0.63)));
      float dustBand = exp(-36.0 * dust * dust);
      if (dustBand > 0.01) {
        col += vec3(0.035, 0.027, 0.064) * dustBand
          * fbm(d.xz * 6.0) * uNight * smoothstep(0.0, 0.25, h);
      }
    }
    // moon
    float md = dot(d, uMoonDir);
    col += vec3(0.95, 0.96, 1.0) * smoothstep(0.99955, 0.99975, md) * 2.4 * uNight;
    col += vec3(0.45, 0.55, 0.8) * pow(max(md, 0.0), 180.0) * 0.35 * uNight;

    // Two distant ridges fade out as the valley opens to the sea.
    float inland = 1.0-smoothstep(1500.0,2300.0,-cameraPosition.z);
    if (inland > 0.0 && h < 0.23) {
      float ridge = fbm(d.xz*11.0)*0.185;
      float foot = fbm(d.xz*16.0+4.6)*0.112;
      float snow = smoothstep(0.092,0.15,h + 0.015*vnoise(d.xz*110.0));
      vec3 haze = mix(uZenith, uHorizon, 0.72);
      col = mix(col, haze*mix(vec3(0.64,0.72,0.84),vec3(0.96,0.98,1.04),snow),
        inland*(1.0-smoothstep(ridge-0.002,ridge+0.002,h)));
      col = mix(col, haze*vec3(0.50,0.59,0.72),inland*(1.0-smoothstep(foot-0.002,foot+0.002,h)));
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
  mesh.renderOrder = 10;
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
