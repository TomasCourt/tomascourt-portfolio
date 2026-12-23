// Noise, computed once. The sky, the ground and the mist used to add up to two hundred hashes
// per pixel, on every frame, for patterns that hardly change.

import {
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/** Lattice cells before the pattern repeats. */
const PERIOD = 32;

/** Shared by every material that reads the noise. */
export const noise = {
  uNoise: { value: null as Texture | null },
  uRidges: { value: null as Texture | null },
};

/** r: four octaves · g: three octaves · b: three octaves, another seed. Each averages about 0.5. */
export const NOISE = /* glsl */ `
  uniform sampler2D uNoise;
  vec3 noiseAt(vec2 p) { return texture2D(uNoise, p / ${PERIOD}.0).rgb; }
  /** For coordinates with a seam, like an angle, where the mip level cannot be trusted. */
  vec3 noiseSharp(vec2 p) { return textureLod(uNoise, p / ${PERIOD}.0, 0.0).rgb; }
`;

const bake = /* glsl */ `
  varying vec2 vUv;
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p, float period) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    vec2 a = mod(i, period), b = mod(i + 1.0, period);
    return mix(mix(hash2(a), hash2(vec2(b.x, a.y)), u.x), mix(hash2(vec2(a.x, b.y)), hash2(b), u.x), u.y);
  }
  float fbm(float amplitude, float gain, int octaves, vec2 shift) {
    float s = 0.0, period = ${PERIOD}.0;
    vec2 p = vUv * period + shift;
    for (int i = 0; i < octaves; i++) {
      s += amplitude * vnoise(p, period);
      // Moving each octave keeps their lattices from lining up. Turning them would not tile.
      p = p * 2.0 + vec2(5.0, 11.0) + 0.37;
      period *= 2.0;
      amplitude *= gain;
    }
    return s;
  }
  void main() {
    gl_FragColor = vec4(fbm(0.533, 0.5, 4, vec2(0.0)), fbm(0.5, 0.5, 3, vec2(3.0, 8.0)), fbm(0.54, 0.48, 3, vec2(17.0, 5.0)), 1.0);
  }
`;

/** Bakes the noise. Call it again after losing the context: a render target cannot be restored. */
export function bakeNoise(renderer: WebGLRenderer, size: number) {
  const target = new WebGLRenderTarget(size, size, {
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
    depthBuffer: false,
  });
  const quad = new FullScreenQuad(new ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }",
    fragmentShader: bake,
    depthTest: false,
    depthWrite: false,
  }));
  renderer.setRenderTarget(target);
  quad.render(renderer);
  renderer.setRenderTarget(null);
  (quad.material as ShaderMaterial).dispose();
  quad.dispose();
  noise.uNoise.value = target.texture;
  noise.uRidges.value ??= ridges();
  return () => {
    target.dispose();
    noise.uRidges.value?.dispose();
    noise.uNoise.value = noise.uRidges.value = null;
  };
}

/** Height of the three mountain ranges behind everything, by compass direction. */
function ridges(): DataTexture {
  const width = 4096;
  const hash = (x: number, y: number) => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const value = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
    const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
  };
  const profile = (az: number, freq: number, seed: number) => {
    const x = Math.sin(az) * freq + seed, y = Math.cos(az) * freq - seed * 0.6;
    let macro = 0, soft = 0;
    for (let k = 0, a = 0.54, p = 1; k < 4; k++, a *= 0.46, p *= 2.05) {
      const n = 1 - Math.abs(value(x * p, y * p) * 2 - 1);
      macro += a * n * n;
    }
    for (let k = 0, a = 0.533, p = 1; k < 4; k++, a *= 0.5, p *= 2.07) {
      soft += a * value((x * 1.45 + seed * 1.3) * p, (y * 1.45 + seed * 1.3) * p);
    }
    return soft + (macro - soft) * 0.58;
  };
  const data = new Uint16Array(width * 4);
  for (let i = 0; i < width; i++) {
    const az = ((i + 0.5) / width) * Math.PI * 2;
    data[i * 4] = DataUtils.toHalfFloat(profile(az, 3.4, 2.1) * 0.165 + 0.014);
    data[i * 4 + 1] = DataUtils.toHalfFloat(profile(az, 5.2, 7.4) * 0.108 + 0.008);
    data[i * 4 + 2] = DataUtils.toHalfFloat(profile(az, 7.6, 13.9) * 0.064 + 0.002);
  }
  const texture = new DataTexture(data, width, 1, RGBAFormat, HalfFloatType);
  texture.wrapS = RepeatWrapping;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
