// Dynamic time-of-day Image-Based Lighting (PMREM cubemaps precomputed once from atmosphere keyframes).

import {
  BackSide,
  Color,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
  type HemisphereLight,
  type WebGLRenderTarget,
} from "three";
import { createAtmosphere, sampleAtmosphere, type Atmosphere } from "./atmosphere";
import { smoothstep } from "./math";

export interface IBLHandle {
  update(scene: Scene, s: number, atmo: Atmosphere, hemi: HemisphereLight): void;
  dispose(): void;
}

const PRESET_S = [40, 650, 1200, 2000, 2480, 2850] as const;

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Linear HDR sky dome used exclusively inside PMREMGenerator.fromScene
const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uNight;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.04, 0.65, h), 0.7));
    col = mix(col, uGround * 0.65, 1.0 - smoothstep(-0.28, 0.0, h));
    float sd = max(dot(d, uSunDir), 0.0);
    float sunUp = smoothstep(-0.2, 0.08, uSunDir.y);
    col += uSunColor * (pow(sd, 8.0) * 0.34 + pow(sd, 64.0) * 1.55) * sunUp;
    col *= mix(1.0, 0.40, uNight);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createIBL(renderer: WebGLRenderer): IBLHandle {
  if (typeof PMREMGenerator === "undefined") {
    return { update() {}, dispose() {} };
  }
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const mat = new ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uZenith: { value: new Color() },
      uHorizon: { value: new Color() },
      uGround: { value: new Color() },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uSunColor: { value: new Color() },
      uNight: { value: 0 },
    },
  });
  const dome = new Mesh(new SphereGeometry(20, 32, 16), mat);
  const envScene = new Scene();
  envScene.add(dome);

  const probe = createAtmosphere();
  const targets: WebGLRenderTarget[] = [];
  for (const s of PRESET_S) {
    sampleAtmosphere(s, probe);
    mat.uniforms.uZenith.value.copy(probe.zenith);
    mat.uniforms.uHorizon.value.copy(probe.horizon);
    mat.uniforms.uGround.value.copy(probe.ground);
    mat.uniforms.uSunDir.value.copy(probe.sunDir);
    mat.uniforms.uSunColor.value.copy(probe.sun);
    mat.uniforms.uNight.value = probe.night;
    targets.push(pmrem.fromScene(envScene, 0.035));
  }

  dome.geometry.dispose();
  mat.dispose();
  pmrem.dispose();

  return {
    update(scene: Scene, s: number, atmo: Atmosphere, hemi: HemisphereLight) {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < PRESET_S.length; i++) {
        const d = Math.abs(s - PRESET_S[i]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      const nextTex = targets[best]?.texture ?? null;
      if (scene.environment !== nextTex) scene.environment = nextTex;
      const golden = Math.exp(-Math.pow((s - 2000) / 360, 2));
      const dayMid = 1 - smoothstep(0.25, 0.9, atmo.night);
      const baseEnv = 0.24 + 0.08 * dayMid + 0.04 * golden;
      scene.environmentIntensity = Math.min(0.36, Math.max(0.24, baseEnv));
      hemi.intensity = atmo.hemiI * 0.82;
    },
    dispose() {
      for (const rt of targets) rt.dispose();
      targets.length = 0;
    },
  };
}
