// River and sea surfaces: one shader that flows with the current, reflects the sky,
// catches the sun and mirrors the nearest lamps and lanterns at night.

import {
  BufferGeometry,
  CircleGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector3,
  Vector4,
} from "three";
import type { Atmosphere } from "./atmosphere";
import { clamp, smoothstep } from "./math";
import { frameAt, halfWidth, S_MAX, waterLevel } from "./river";
import type { Quality } from "./terrain";

export const MAX_WATER_LIGHTS = 8;

const vertex = /* glsl */ `
  attribute vec3 aFlow;   // xz direction, speed
  attribute float aEdge;  // 0 centre .. 1 bank
  attribute float aFoam;  // white water on falls and rapids
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vFlow;
  varying float vEdge;
  varying float vFoam;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float open = 1.0 - smoothstep(0.0, 0.4, aFlow.z);
    wp.y += open * (sin(wp.x * 0.021 + uTime * 0.55) * 0.22 + sin(wp.z * 0.033 - uTime * 0.75) * 0.18);
    vWorld = wp.xyz;
    vFlow = aFlow;
    vEdge = aEdge;
    vFoam = aFoam;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const fragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uLightDir;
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

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  vec2 grad(vec2 p) {
    const float e = 0.08;
    return vec2(vnoise(p + vec2(e, 0.0)) - vnoise(p - vec2(e, 0.0)),
                vnoise(p + vec2(0.0, e)) - vnoise(p - vec2(0.0, e))) / (2.0 * e);
  }

  void main() {
    vec2 p = vWorld.xz;
    vec2 off = vFlow.xy * uTime * vFlow.z;
    vec2 drift = vec2(uTime * 0.07, uTime * 0.045);
    vec2 g = grad(p * 0.32 - off * 0.32) * 0.55
           + grad(p * 0.95 - off * 0.95 + 17.0) * 0.3
           + grad(p * 0.09 + drift) * 0.7;
    vec3 N = normalize(vec3(-g.x * 0.28, 1.0, -g.y * 0.28));
    vec3 toCam = cameraPosition - vWorld;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    // flatten the normals with distance to avoid shimmering
    N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(80.0, 420.0, dist)));

    float fres = 0.06 + 0.9 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 R = reflect(-V, N);
    vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.55, R.y));
    vec3 base = mix(uDeep, uShallow, smoothstep(0.15, 1.0, vEdge)) * uAmbient;
    vec3 col = mix(base, sky, fres);

    float sd = max(dot(R, uLightDir), 0.0);
    col += uLightColor * uLightI * (pow(sd, 260.0) * 2.4 + pow(sd, 22.0) * 0.06);

    // lamps and lanterns reflected as soft streaks
    for (int i = 0; i < ${MAX_WATER_LIGHTS}; i++) {
      vec4 L = uLights[i];
      if (L.w <= 0.0) continue;
      vec3 toL = L.xyz - vWorld;
      float dl = length(toL);
      float r = max(dot(R, toL / dl), 0.0);
      float streak = pow(r, 40.0) * 1.6 + pow(r, 400.0) * 3.0;
      col += uLightCols[i] * L.w * streak / (1.0 + dl * dl * 0.0012);
    }

    float n = vnoise(p * 1.3 - off * 1.3) * 0.6 + vnoise(p * 4.1 - off * 3.2) * 0.4;
    float edgeFoam = smoothstep(0.82, 1.02, vEdge + (n - 0.5) * 0.3) * 0.55;
    float fallFoam = vFoam * smoothstep(0.2, 0.7, n + vFoam * 0.35);
    float foam = clamp(max(edgeFoam, fallFoam), 0.0, 1.0);
    vec3 foamCol = vec3(0.93, 0.96, 0.98) * (uAmbient * 0.9 + 0.1);
    col = mix(col, foamCol, foam * 0.85);

    float fog = smoothstep(uFogNear, uFogFar, dist);
    col = mix(col, uFogColor, fog);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createWaterMaterial() {
  const lights = Array.from({ length: MAX_WATER_LIGHTS }, () => new Vector4(0, 0, 0, 0));
  const lightCols = Array.from({ length: MAX_WATER_LIGHTS }, () => new Color(0, 0, 0));
  return new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uTime: { value: 0 },
      uLightDir: { value: new Vector3(0, 1, 0) },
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
  u.uLightDir.value.copy(a.lightDir);
  u.uLightColor.value.copy(a.lightColor);
  u.uLightI.value = Math.min(1.4, a.lightI * 0.5);
  u.uZenith.value.copy(a.zenith);
  u.uHorizon.value.copy(a.horizon);
  u.uDeep.value.copy(a.deep);
  u.uShallow.value.copy(a.shallow);
  u.uFogColor.value.copy(a.fog);
  u.uFogNear.value = a.fogNear;
  u.uFogFar.value = a.fogFar;
  u.uAmbient.value = 0.35 + 0.65 * (1 - a.night);
}

export const WATER_START = -6;
const WATER_END = 3000;

export function buildRiver(material: ShaderMaterial, quality: Quality): Mesh {
  const stepS = quality === "low" ? 3.5 : 2.2;
  const across = 12;
  const rows = Math.ceil((WATER_END - WATER_START) / stepS) + 1;
  const pos = new Float32Array(rows * (across + 1) * 3);
  const flow = new Float32Array(rows * (across + 1) * 3);
  const edge = new Float32Array(rows * (across + 1));
  const foam = new Float32Array(rows * (across + 1));
  for (let r = 0; r < rows; r++) {
    const s = Math.min(WATER_END, WATER_START + r * stepS);
    const f = frameAt(s);
    const W = waterLevel(s);
    const R = Math.max(0.5, halfWidth(s));
    const half = R + 2.6;
    const slope = Math.abs(waterLevel(s + 3) - waterLevel(s - 3)) / 6;
    const speed = clamp(0.7 + slope * 16, 0.7, 7);
    const white = smoothstep(0.12, 0.55, slope);
    for (let c = 0; c <= across; c++) {
      const v = -half + (2 * half * c) / across;
      const i = r * (across + 1) + c;
      pos[i * 3] = f.x + f.rx * v;
      pos[i * 3 + 1] = W;
      pos[i * 3 + 2] = f.z + f.rz * v;
      flow[i * 3] = f.tx;
      flow[i * 3 + 1] = f.tz;
      flow[i * 3 + 2] = speed * (1 - smoothstep(2780, 2920, s));
      edge[i] = Math.abs(v) / R;
      foam[i] = white;
    }
  }
  const index: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < across; c++) {
      const a = r * (across + 1) + c;
      const b = a + 1;
      const d = a + across + 1;
      const e = d + 1;
      index.push(a, b, d, b, e, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("aFlow", new Float32BufferAttribute(flow, 3));
  geo.setAttribute("aEdge", new Float32BufferAttribute(edge, 1));
  geo.setAttribute("aFoam", new Float32BufferAttribute(foam, 1));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  const mesh = new Mesh(geo, material);
  mesh.name = "river";
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export function buildSea(material: ShaderMaterial): Mesh {
  const geo = new CircleGeometry(7000, 96);
  geo.rotateX(-Math.PI / 2);
  const f = frameAt(Math.min(S_MAX, 2950));
  geo.translate(f.x, 0, f.z);
  const n = geo.attributes.position.count;
  geo.setAttribute("aFlow", new Float32BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("aEdge", new Float32BufferAttribute(new Float32Array(n), 1));
  geo.setAttribute("aFoam", new Float32BufferAttribute(new Float32Array(n), 1));
  const mesh = new Mesh(geo, material);
  mesh.name = "sea";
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

  update(m: ShaderMaterial, camPos: Vector3, lamps: number) {
    const lights = m.uniforms.uLights.value as Vector4[];
    const cols = m.uniforms.uLightCols.value as Color[];
    this.order.length = 0;
    for (let i = 0; i < this.items.length; i++) this.order.push(i);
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
