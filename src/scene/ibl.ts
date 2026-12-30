// Dynamic time-of-day Image-Based Lighting: PMREM cubemaps from atmosphere keyframes. The one for the
// opening view is made first; the rest, once the river is running.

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
  /** Makes one of the skies still missing. Call it once per frame, before drawing. */
  advance(): void;
  dispose(): void;
}

const PRESET_S = [40, 650, 1200, 1520, 1840, 2140, 2420, 2720] as const;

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
    // Gentle ground bounce without crushing undersides to black
    col = mix(col, uGround * 0.92 + uHorizon * 0.08, 1.0 - smoothstep(-0.28, 0.0, h));
    float sd = max(dot(d, uSunDir), 0.0);
    float sunUp = smoothstep(-0.2, 0.08, uSunDir.y);
    col += uSunColor * (pow(sd, 8.0) * 0.36 + pow(sd, 64.0) * 1.65) * sunUp;
    // Keep blue-hour and coastal night cubemaps luminous so shadow sides hold cobalt detail
    col *= mix(1.0, 0.74, uNight);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** The keyframe nearest to a place on the river. */
const nearest = (s: number) =>
  PRESET_S.reduce((best, p, i) => (Math.abs(p - s) < Math.abs(PRESET_S[best] - s) ? i : best), 0);

export function createIBL(renderer: WebGLRenderer, from: number): IBLHandle {
  if (typeof PMREMGenerator === "undefined") {
    return { update() {}, advance() {}, dispose() {} };
  }
  const pmrem = new PMREMGenerator(renderer);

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
  const targets: (WebGLRenderTarget | undefined)[] = PRESET_S.map(() => undefined);
  let working = true;
  const make = (i: number) => {
    sampleAtmosphere(PRESET_S[i], probe);
    mat.uniforms.uZenith.value.copy(probe.zenith);
    mat.uniforms.uHorizon.value.copy(probe.horizon);
    mat.uniforms.uGround.value.copy(probe.ground);
    mat.uniforms.uSunDir.value.copy(probe.sunDir);
    mat.uniforms.uSunColor.value.copy(probe.sun);
    mat.uniforms.uNight.value = probe.night;
    return (targets[i] = pmrem.fromScene(envScene, 0.035));
  };
  const finish = () => {
    if (!working) return;
    working = false;
    dome.geometry.dispose();
    mat.dispose();
    pmrem.dispose();
  };
  make(nearest(from));

  return {
    update(scene: Scene, s: number, atmo: Atmosphere, hemi: HemisphereLight) {
      const best = nearest(s);
      const { texture } = targets[best] ?? make(best);
      if (scene.environment !== texture) scene.environment = texture;
      // The sky fills the shadows: more by day, less as the lamps take over.
      scene.environmentIntensity = 0.30 + 0.04 * (1 - smoothstep(0.55, 0.95, atmo.night));
      hemi.intensity = atmo.hemiI;
    },
    advance() {
      if (!working) return;
      const missing = targets.indexOf(undefined);
      if (missing < 0) finish();
      else make(missing);
    },
    dispose() {
      finish();
      for (const rt of targets) rt?.dispose();
      targets.length = 0;
    },
  };
}
