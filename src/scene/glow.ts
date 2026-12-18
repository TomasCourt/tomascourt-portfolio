// Soft additive halos (lamps, lanterns, fireflies, the lighthouse) drawn as one point cloud.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  ShaderMaterial,
  Vector3,
} from "three";

const vertex = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uScale;
  uniform float uTime;
  uniform float uLevel;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float flicker = 0.89 + 0.11 * sin(uTime * (1.8 + aPhase * 2.8) + aPhase * 40.0);
    vColor = aColor * uLevel * (aPhase < 0.0 ? 1.0 : flicker);
    gl_PointSize = clamp(aSize * 1.12 * uScale / max(-mv.z, 1.0), 0.0, 180.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragment = /* glsl */ `
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c) * 2.0;
    if (r > 1.0) discard;
    // Smooth zero-derivative window kills hard circular disc edge on bright lamps & lighthouse
    float w = 1.0 - r * r;
    float softWindow = w * w;
    float core = exp(-r * r * 24.0) * 1.15;
    float mid = exp(-r * r * 8.0) * 0.30;
    float halo = exp(-r * r * 3.8) * 0.14;
    gl_FragColor = vec4(vColor * (core + mid + halo) * softWindow, 1.0);
  }
`;

export class GlowField {
  readonly points: Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private phase: Float32Array;
  private count = 0;
  private dirty = false;
  readonly material: ShaderMaterial;

  constructor(private capacity: number) {
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.phase = new Float32Array(capacity);
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(this.pos, 3));
    geo.setAttribute("aColor", new BufferAttribute(this.col, 3));
    geo.setAttribute("aSize", new BufferAttribute(this.size, 1));
    geo.setAttribute("aPhase", new BufferAttribute(this.phase, 1));
    geo.setDrawRange(0, 0);
    this.material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { uScale: { value: 600 }, uTime: { value: 0 }, uLevel: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.points = new Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** phase < 0 disables flicker (electric lights). Returns the glow's index. */
  add(p: Vector3, color: Color, size: number, intensity = 1, phase = Math.random()): number {
    if (this.count >= this.capacity) return -1;
    const i = this.count++;
    this.set(i, p);
    this.col[i * 3] = color.r * intensity;
    this.col[i * 3 + 1] = color.g * intensity;
    this.col[i * 3 + 2] = color.b * intensity;
    this.size[i] = size;
    this.phase[i] = phase;
    const g = this.points.geometry;
    g.setDrawRange(0, this.count);
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aPhase.needsUpdate = true;
    return i;
  }

  set(i: number, p: Vector3) {
    this.pos[i * 3] = p.x;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z;
    this.dirty = true;
  }

  setIntensity(i: number, color: Color, intensity: number) {
    this.col[i * 3] = color.r * intensity;
    this.col[i * 3 + 1] = color.g * intensity;
    this.col[i * 3 + 2] = color.b * intensity;
    this.points.geometry.attributes.aColor.needsUpdate = true;
  }

  update(time: number, level: number, viewportHeight: number, fovDeg: number) {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uLevel.value = level;
    // world-size points: pixels = size * (h / 2) / tan(fov/2) / depth
    u.uScale.value = viewportHeight / 2 / Math.tan((fovDeg * Math.PI) / 360);
    if (this.dirty) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.dirty = false;
    }
  }
}
