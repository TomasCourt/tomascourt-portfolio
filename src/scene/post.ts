// The picture after the scene is drawn: glow, colour grade, tone mapping and grain, all in one
// pass over the screen. As separate passes they cost two more full-size half-float copies.

import {
  BufferGeometry,
  Float32BufferAttribute,
  HalfFloatType,
  Mesh,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Texture,
  type WebGLRenderer,
} from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

const BLUR = { x: new Vector2(1, 0), y: new Vector2(0, 1) };

/** Three's bloom, without the last step: it hands over the glow instead of adding it. */
class Glow extends UnrealBloomPass {
  private quad = new FullScreenQuad();

  draw(renderer: WebGLRenderer, input: Texture): Texture {
    const pass = (material: ShaderMaterial, target: WebGLRenderTarget) => {
      this.quad.material = material;
      renderer.setRenderTarget(target);
      this.quad.render(renderer);
      return target.texture;
    };
    const high = this.materialHighPassFilter.uniforms;
    high.tDiffuse.value = input;
    high.luminosityThreshold.value = this.threshold;
    let texture = pass(this.materialHighPassFilter, this.renderTargetBright);
    this.separableBlurMaterials.forEach((blur, i) => {
      for (const [axis, targets] of [["x", this.renderTargetsHorizontal], ["y", this.renderTargetsVertical]] as const) {
        blur.uniforms.colorTexture.value = texture;
        blur.uniforms.direction.value = BLUR[axis];
        texture = pass(blur, targets[i]);
      }
    });
    const mix = this.compositeMaterial.uniforms;
    mix.bloomStrength.value = this.strength;
    mix.bloomRadius.value = this.radius;
    return pass(this.compositeMaterial, this.renderTargetsHorizontal[0]);
  }

  get materials(): ShaderMaterial[] {
    return [this.materialHighPassFilter, ...this.separableBlurMaterials, this.compositeMaterial];
  }

  dispose() {
    super.dispose();
    this.quad.dispose();
  }
}

const finish = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tGlow;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec3 col = max(texture2D(tScene, vUv).rgb + texture2D(tGlow, vUv).rgb, vec3(0.0));
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float sLuma = pow(max(luma, 0.0001), 1.0 / 2.2);
    col = max(mix(vec3(luma), col, 1.06), vec3(0.0));
    col *= mix(vec3(0.95, 0.99, 1.05), vec3(1.04, 1.01, 0.96), smoothstep(0.18, 0.82, sLuma));
    col *= mix(0.97, 1.05, smoothstep(0.12, 0.72, sLuma));
    vec2 d = vUv - 0.5;
    col *= 1.0 - dot(d, d) * 0.20;
    float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 13.7) * 137.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    col += n * 0.008 * max(luma, 0.02);
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Post {
  readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  private glow = new Glow(new Vector2(1, 1), 0.22, 0.55, 0.92);
  private quad = new FullScreenQuad(new ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }",
    fragmentShader: finish,
    uniforms: { tScene: { value: this.target.texture }, tGlow: { value: null }, uTime: { value: 0 } },
    depthTest: false,
    depthWrite: false,
  }));

  constructor(private renderer: WebGLRenderer) {}

  /** How much the lights glow, and how bright something has to be to count as one. */
  setGlow(strength: number, threshold: number) {
    this.glow.strength = strength;
    this.glow.threshold = threshold;
  }

  /** Samples per pixel along the edges. The leaves are solid, so this is all they need. */
  set samples(count: number) {
    if (this.target.samples === count) return;
    this.target.dispose();
    this.target.samples = count;
  }

  setSize(width: number, height: number, dpr: number) {
    this.target.setSize(Math.round(width * dpr), Math.round(height * dpr));
    this.glow.setSize(Math.round(width / 2), Math.round(height / 2));
  }

  /** Builds its shaders all at once, off to the side. The first picture waited for them one by one. */
  async compile(camera: Camera) {
    const { renderer } = this;
    // Same attributes as the triangle they are drawn with, or it would be another shader
    const shape = new BufferGeometry();
    shape.setAttribute("position", new Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
    shape.setAttribute("uv", new Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
    const build = (materials: ShaderMaterial[], target: WebGLRenderTarget | null) => {
      const scene = new Scene();
      for (const material of materials) scene.add(new Mesh(shape, material));
      renderer.setRenderTarget(target);
      return renderer.compileAsync(scene, camera);
    };
    await Promise.all([
      build(this.glow.materials, this.glow.renderTargetBright),
      build([this.quad.material as ShaderMaterial], null),
    ]);
  }

  render(scene: Scene, camera: Camera, time: number) {
    const { renderer } = this;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    const { uniforms } = this.quad.material as ShaderMaterial;
    uniforms.tGlow.value = this.glow.draw(renderer, this.target.texture);
    uniforms.uTime.value = time;
    renderer.setRenderTarget(null);
    this.quad.render(renderer);
  }

  dispose() {
    this.target.dispose();
    this.glow.dispose();
    (this.quad.material as ShaderMaterial).dispose();
    this.quad.dispose();
  }
}
