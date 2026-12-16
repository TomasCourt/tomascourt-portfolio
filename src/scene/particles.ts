// Fireflies over the banks at dusk and spray at the foot of each waterfall.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  NormalBlending,
  Points,
  ShaderMaterial,
} from "three";
import { rng } from "./math";
import { frameAt, halfWidth, heightAt, waterLevel, WATERFALLS } from "./river";
import type { Quality } from "./terrain";

const fireflyVertex = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  uniform float uScale;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.6 + aPhase * 11.0) * 0.8;
    p.y += sin(uTime * 0.9 + aPhase * 7.0) * 0.5;
    p.z += cos(uTime * 0.5 + aPhase * 5.0) * 0.8;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float blink = smoothstep(0.55, 1.0, sin(uTime * (1.2 + aPhase) + aPhase * 30.0));
    vAlpha = blink;
    gl_PointSize = 0.55 * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const fireflyFragment = /* glsl */ `
  uniform float uLevel;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float g = exp(-r * r * 6.0);
    gl_FragColor = vec4(vec3(1.0, 0.86, 0.45) * g * vAlpha * uLevel * 2.2, 1.0);
  }
`;

const mistVertex = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  uniform float uScale;
  varying float vAlpha;
  void main() {
    float t = fract(uTime * 0.12 + aPhase);
    vec3 p = position;
    p.y += t * 7.0;
    p.x += sin(aPhase * 40.0) * t * 3.0;
    p.z += cos(aPhase * 25.0) * t * 3.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vAlpha = sin(t * 3.14159) * 0.2;
    gl_PointSize = (1.6 + t * 3.6) * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const mistFragment = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    gl_FragColor = vec4(uColor, exp(-r * r * 3.0) * vAlpha);
  }
`;

export class Particles {
  readonly group = new Group();
  private fireflies: ShaderMaterial;
  private mist: ShaderMaterial;

  constructor(quality: Quality) {
    const r = rng(9);
    // fireflies along the banks of the dusk stretch
    const n = quality === "low" ? 160 : 420;
    const pos = new Float32Array(n * 3);
    const phase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = 1720 + r() * 1050;
      const side = r() < 0.5 ? -1 : 1;
      const v = side * (halfWidth(s) + 2 + r() * 34);
      const f = frameAt(s);
      const h = heightAt(s, v);
      pos[i * 3] = f.x + f.rx * v;
      pos[i * 3 + 1] = Math.max(h, waterLevel(s)) + 0.6 + r() * 3.5;
      pos[i * 3 + 2] = f.z + f.rz * v;
      phase[i] = r();
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("aPhase", new BufferAttribute(phase, 1));
    this.fireflies = new ShaderMaterial({
      vertexShader: fireflyVertex,
      fragmentShader: fireflyFragment,
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uLevel: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const ff = new Points(g, this.fireflies);
    ff.frustumCulled = false;
    this.group.add(ff);

    // spray rising where each waterfall lands + alpine spring mist
    const per = quality === "low" ? 24 : 60;
    const springPer = quality === "low" ? 12 : 28;
    const mp = new Float32Array((WATERFALLS.length * per + springPer) * 3);
    const mph = new Float32Array(WATERFALLS.length * per + springPer);
    WATERFALLS.forEach((sf, k) => {
      for (let i = 0; i < per; i++) {
        const s = sf + 10 + r() * 8;
        const f = frameAt(s);
        const v = (r() * 2 - 1) * halfWidth(s);
        const j = k * per + i;
        mp[j * 3] = f.x + f.rx * v;
        mp[j * 3 + 1] = waterLevel(s) + 0.3;
        mp[j * 3 + 2] = f.z + f.rz * v;
        mph[j] = r();
      }
    });
    for (let i = 0; i < springPer; i++) {
      const s = -18 + r() * 28;
      const f = frameAt(s);
      const v = (r() * 2 - 1) * Math.max(2, halfWidth(s) * 0.85);
      const j = WATERFALLS.length * per + i;
      mp[j * 3] = f.x + f.rx * v;
      mp[j * 3 + 1] = waterLevel(s) + 0.4 + r() * 2.2;
      mp[j * 3 + 2] = f.z + f.rz * v;
      mph[j] = r();
    }
    const mg = new BufferGeometry();
    mg.setAttribute("position", new BufferAttribute(mp, 3));
    mg.setAttribute("aPhase", new BufferAttribute(mph, 1));
    this.mist = new ShaderMaterial({
      vertexShader: mistVertex,
      fragmentShader: mistFragment,
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uColor: { value: [0.95, 0.96, 1.0] } },
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    });
    const mist = new Points(mg, this.mist);
    mist.frustumCulled = false;
    this.group.add(mist);
  }

  update(time: number, scale: number, fireflyLevel: number, s: number) {
    this.group.children[0].visible = fireflyLevel > 0.01;
    this.group.children[1].visible = s < 540;
    this.fireflies.uniforms.uTime.value = time;
    this.fireflies.uniforms.uScale.value = scale;
    this.fireflies.uniforms.uLevel.value = fireflyLevel;
    this.mist.uniforms.uTime.value = time;
    this.mist.uniforms.uScale.value = scale;
  }
}
