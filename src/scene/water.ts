// River and sea surfaces: one shader that flows with the current, reflects the sky,
// catches the sun and mirrors the nearest lamps and lanterns at night.

import {
  DataTexture, RepeatWrapping, LinearFilter, LinearMipmapLinearFilter,
  BufferGeometry,
  PlaneGeometry, Matrix4, Vector2,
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

  uniform sampler2D uRipples;
  uniform int uCount;
  uniform vec2 uBoat;
  uniform vec2 uAxis;
  uniform float uWake;
  uniform mat4 uMirrorVP;
  uniform sampler2D uMirror;
  uniform float uReflect;
  uniform vec2 uShore;

  void main() {
    vec2 p = vWorld.xz;
    vec2 off = vFlow.xy * uTime * vFlow.z;
    vec2 drift = vec2(uTime * 0.07, uTime * 0.045);
    vec4 a = texture2D(uRipples, (p - off) * 0.043);
    vec4 b = texture2D(uRipples, (mat2(0.8, -0.6, 0.6, 0.8) * (p - off * 0.72) + drift) * 0.105);
    vec4 swell = texture2D(uRipples, (p + drift * 3.0) * 0.014);
    vec2 g = (a.xy - 0.5) * 0.24 + (b.xy - 0.5) * 0.115 + (swell.xy - 0.5) * 0.28;
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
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

    // Project only nearby silhouettes. The river slopes, so fade distant samples.
    if (uReflect > 0.0 && dist < 145.0) {
      vec4 mirror = uMirrorVP * vec4(vWorld, 1.0);
      vec2 st = 0.5 + 0.5 * mirror.xy / max(mirror.w,0.01) + g * 0.083;
      if (mirror.w > 0.0 && all(greaterThan(st,vec2(0))) && all(lessThan(st,vec2(1)))) {
        vec4 reflected = texture2D(uMirror,st);
        col = mix(col, reflected.rgb, reflected.a * uReflect * (0.24 + 0.55*fres) * (1.0-smoothstep(65.0,145.0,dist)));
      }
    }
    float sd = max(dot(R, uLightDir), 0.0);
    col += uLightColor * uLightI * (pow(sd, 260.0) * 2.4 + pow(sd, 22.0) * 0.06);

    // lamps and lanterns reflected as soft streaks
    for (int i = 0; i < ${MAX_WATER_LIGHTS}; i++) {
      if (i >= uCount) break;
      vec4 L = uLights[i];
      if (L.w <= 0.0) continue;
      vec3 toL = L.xyz - vWorld;
      float dl = length(toL);
      float r = max(dot(R, toL / dl), 0.0);
      float streak = pow(r, 40.0) * 1.6 + pow(r, 400.0) * 3.0;
      col += uLightCols[i] * L.w * streak / (1.0 + dl * dl * 0.0012);
    }

    float n = a.z * 0.48 + b.w * 0.52;
    float shallows = smoothstep(0.48, 0.98, vEdge);
    float caustic = pow(max(0.0, 1.0 - abs(a.w - b.z) * 4.5), 3.0);
    col += vec3(0.16, 0.32, 0.26) * caustic * shallows * uLightI * (1.0 - fres);
    col = mix(col, uShallow * uAmbient, shallows * 0.28);
    float edgeFoam = smoothstep(0.9, 1.045, vEdge + (n - 0.5) * 0.3) * 0.55;
    float fallFoam = vFoam * smoothstep(0.2, 0.7, n + vFoam * 0.35);
    vec2 local = p - uBoat;
    float along = dot(local,uAxis);
    float across = abs(dot(local,vec2(-uAxis.y,uAxis.x)));
    float wake = (1.0-smoothstep(0.08,0.56,abs(across - 0.86 - abs(along)*0.21 + (n-0.5)*0.63)))
      * (1.0-smoothstep(2.0,14.0,abs(along))) * uWake;
    float shore = length(p-uShore);
    float breaker1 = 1.0 - smoothstep(0.4, 2.2, abs(shore - 44.0 - 2.4 * sin(uTime * 0.9) - n * 4.5));
    float breaker2 = (1.0 - smoothstep(0.5, 2.6, abs(shore - 61.0 - 2.2 * sin(uTime * 0.9 + 1.8) - n * 5.0))) * 0.62;
    float breaker = max(breaker1, breaker2);
    float depth = (1.0-smoothstep(0.18,1.0,vEdge))*(1.0-fres);
    col *= 1.0 - depth * 0.14;
    float foam = clamp(max(edgeFoam,fallFoam) + (wake*0.48+breaker*0.77)*n,0.0,1.0);
    vec3 foamCol = vec3(0.93, 0.96, 0.98) * (uAmbient * 0.9 + 0.1);
    col = mix(col, foamCol, foam * 0.85);

    float fog = smoothstep(uFogNear, uFogFar, dist);
    col = mix(col, uFogColor, fog);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Periodic slopes and two independent foam channels. Generated once, with
// trilinear filtering to keep distant ripples stable during motion.
function ripples() {
  const n = 128, data = new Uint8Array(n * n * 4);
  const byte = (v: number) => Math.round(255 * clamp(0.5 + v * 0.19, 0, 1));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x * Math.PI * 2 / n, v = y * Math.PI * 2 / n;
    const k = 4 * (y * n + x);
    const a = Math.sin(3*u + 7*v + 1.7*Math.sin(5*u - v));
    const b = Math.cos(7*u - 5*v + 2*Math.sin(4*v + u));
    const c = Math.sin(11*v + 2*u + 1.8*b);
    const d = Math.cos(15*u - 9*v + 2*a);
    data[k] = byte(b + 0.5*a + 0.45*d);
    data[k+1] = byte(a + 0.7*c - 0.55*b);
    data[k+2] = byte(a + b + d);
    data[k+3] = byte(c + d - b);
  }
  const tex = new DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = tex.needsUpdate = true;
  return tex;
}

export function createWaterMaterial() {
  const lights = Array.from({ length: MAX_WATER_LIGHTS }, () => new Vector4(0, 0, 0, 0));
  const lightCols = Array.from({ length: MAX_WATER_LIGHTS }, () => new Color(0, 0, 0));
  return new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uTime: { value: 0 },
      uBoat: { value: new Vector2() }, uAxis: { value: new Vector2() }, uWake: { value: 0 },
      uMirrorVP: { value: new Matrix4() }, uMirror: { value: null }, uReflect: { value: 0 },
      uShore: { value: new Vector2() },
      uRipples: { value: ripples() },
      uCount: { value: 0 },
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
    const half = R + 2.60;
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
  mesh.userData.stepS = stepS;
  mesh.userData.strip = across*6;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// Rows are ordered along the river. Keep a margin for bends and camera setbacks.
export function waterRange(mesh: Mesh, s: number, fogFar: number) {
  const {stepS,strip} = mesh.userData;
  const first = Math.max(0,Math.floor((s-400-WATER_START)/stepS))*strip;
  const end = Math.min(mesh.geometry.index!.count,Math.ceil((s+fogFar*1.25+100-WATER_START)/stepS)*strip);
  mesh.geometry.setDrawRange(first,end-first);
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
