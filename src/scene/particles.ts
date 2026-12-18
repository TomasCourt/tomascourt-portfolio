// Atmospheric life: golden fireflies, instanced low-lying river mist sheets,
// merged ambient particles (waterfall spray, sunlit dust/pollen motes, village
// chimney smoke plumes, coastal sea-foam spray), and a banking 3-bird flock.
// Total new VFX draw calls vs baseline: +2 (1 mist InstancedMesh + 1 flock InstancedMesh).

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  NormalBlending,
  Object3D,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector3,
} from "three";
import { createAtmosphere, sampleAtmosphere } from "./atmosphere";
import { S, dockS, dockSide } from "./layout";
import { rng } from "./math";
import { frameAt, halfWidth, heightAt, waterLevel, WATERFALLS } from "./river";
import type { Quality } from "./terrain";

// ---------------------------------------------------------------------------
// 1. Fireflies across #proyectos .. #pitches reeds (s=1450..2650)

const fireflyVertex = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  uniform float uScale;
  varying float vAlpha;
  varying float vWarm;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.55 + aPhase * 11.0) * 1.05;
    p.y += sin(uTime * 0.85 + aPhase * 7.0) * 0.65;
    p.z += cos(uTime * 0.48 + aPhase * 5.0) * 1.05;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float blink = smoothstep(0.32, 1.0, sin(uTime * (1.1 + aPhase * 1.2) + aPhase * 30.0));
    vAlpha = 0.22 + 0.78 * blink;
    vWarm = fract(aPhase * 7.31);
    gl_PointSize = clamp((0.52 + 0.34 * vWarm) * uScale / max(-mv.z, 1.0), 1.5, 28.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const fireflyFragment = /* glsl */ `
  uniform float uLevel;
  varying float vAlpha;
  varying float vWarm;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float core = exp(-r * r * 14.0);
    float halo = exp(-r * r * 3.8) * 0.42;
    vec3 tint = mix(vec3(1.0, 0.78, 0.34), vec3(1.0, 0.92, 0.54), vWarm);
    gl_FragColor = vec4(tint * (core + halo) * vAlpha * uLevel * 2.4, 1.0);
  }
`;

// ---------------------------------------------------------------------------
// 2. Merged Ambient Points (0 = waterfall/spring mist, 1 = sunlit dust/pollen,
//    2 = village chimney smoke plume, 3 = coastal sea-foam spray)

const ambientVertex = /* glsl */ `
  attribute float aPhase;
  attribute float aKind;
  uniform float uTime;
  uniform float uScale;
  uniform float uNight;
  uniform float uCamS;
  varying float vAlpha;
  varying float vKind;
  void main() {
    vec3 p = position;
    float t = fract(uTime * (aKind > 1.5 && aKind < 2.5 ? 0.09 : aKind > 2.5 ? 0.19 : aKind > 0.5 ? 0.065 : 0.13) + aPhase);
    float alpha = 0.0;
    float sz = 1.0;

    if (aKind < 0.5) {
      // Waterfall landing spray & alpine spring mist
      p.y += t * 7.8;
      p.x += sin(aPhase * 40.0 + uTime * 0.3) * t * 3.4;
      p.z += cos(aPhase * 25.0 + uTime * 0.25) * t * 3.4;
      alpha = sin(t * 3.14159) * 0.22 * (1.0 - smoothstep(560.0, 740.0, uCamS));
      sz = 1.8 + t * 4.2;
    } else if (aKind < 1.5) {
      // Sunlit pollen & dust motes near daytime banks (#top..#job-didactate)
      p.x += sin(uTime * 0.35 + aPhase * 19.0) * 2.2;
      p.y += sin(uTime * 0.42 + aPhase * 13.0) * 1.1;
      p.z += cos(uTime * 0.29 + aPhase * 17.0) * 2.2;
      float dayMask = (1.0 - smoothstep(0.28, 0.65, uNight)) * (1.0 - smoothstep(1550.0, 1850.0, uCamS));
      float pulse = 0.55 + 0.45 * sin(uTime * 1.4 + aPhase * 27.0);
      alpha = pulse * 0.42 * dayMask;
      sz = 0.26 + 0.20 * fract(aPhase * 11.7);
    } else if (aKind < 2.5) {
      // Curling hearth chimney smoke plumes over village cottages
      float rise = t * 14.5;
      p.y += rise;
      p.x += t * 4.8 + sin(t * 5.2 + aPhase * 18.0 + uTime * 0.45) * (0.4 + t * 1.6);
      p.z += t * 2.1 + cos(t * 4.1 + aPhase * 11.0 + uTime * 0.38) * (0.3 + t * 1.2);
      float villageVis = smoothstep(500.0, 680.0, uCamS) * (1.0 - smoothstep(1720.0, 1980.0, uCamS));
      alpha = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.38, 1.0, t)) * 0.15 * villageVis;
      sz = 1.2 + t * 5.4;
    } else {
      // Sea-foam spray around #contacto lighthouse rocks
      p.y += sin(t * 3.14159) * 3.8 + t * 1.4;
      p.x += cos(aPhase * 31.0) * t * 3.2;
      p.z += sin(aPhase * 23.0) * t * 3.2;
      float seaVis = smoothstep(2480.0, 2650.0, uCamS);
      alpha = sin(t * 3.14159) * 0.24 * seaVis;
      sz = 1.5 + t * 3.8;
    }

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vAlpha = alpha;
    vKind = aKind;
    gl_PointSize = clamp(sz * uScale / max(-mv.z, 1.0), 0.0, 72.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const ambientFragment = /* glsl */ `
  uniform vec3 uMistColor;
  uniform vec3 uSunColor;
  uniform vec3 uSmokeColor;
  varying float vAlpha;
  varying float vKind;
  void main() {
    if (vAlpha <= 0.002) discard;
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    vec3 col;
    float falloff;
    if (vKind > 0.5 && vKind < 1.5) {
      // Crisp sunlit pollen mote
      col = mix(vec3(1.0, 0.94, 0.78), uSunColor, 0.45);
      falloff = exp(-r * r * 7.5);
    } else if (vKind > 1.5 && vKind < 2.5) {
      // Soft cool-warm woodsmoke wisp
      col = uSmokeColor;
      falloff = exp(-r * r * 2.6);
    } else if (vKind > 2.5) {
      // Cool moonlit sea spray
      col = mix(uMistColor, vec3(0.68, 0.80, 0.96), 0.55);
      falloff = exp(-r * r * 2.8);
    } else {
      col = uMistColor;
      falloff = exp(-r * r * 3.0);
    }
    gl_FragColor = vec4(col, falloff * vAlpha);
  }
`;

// ---------------------------------------------------------------------------
// 3. Instanced Low-Lying River Mist Sheets (1 draw call, depthWrite: false)

const mistSheetVertex = /* glsl */ `
  attribute vec4 aParams; // x = baseY, y = fadeHeight, z = density, w = phase
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec4 vParams;
  void main() {
    vUv = uv;
    vParams = aParams;
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const mistSheetFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uFogColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uNight;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec4 vParams;

  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
               mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.54;
    for (int i = 0; i < 3; i++) { s += a * vnoise(p); p *= 2.09; a *= 0.48; }
    return s;
  }

  void main() {
    vec2 c = (vUv - 0.5) * 2.0;
    float edge = 1.0 - smoothstep(0.32, 1.0, length(c * vec2(1.0, 1.15)));
    if (edge <= 0.004) discard;

    float phase = vParams.w;
    vec2 flowUv = vWorldPos.xz * 0.022 + vec2(uTime * 0.028 + phase * 5.0, -uTime * 0.015 + phase * 3.0);
    float n1 = fbm(flowUv);
    float n2 = fbm(flowUv * 1.9 - vec2(uTime * 0.018, uTime * 0.012));
    float wisps = smoothstep(0.28, 0.86, n1 * 0.68 + n2 * 0.32);

    // Soft world-height fade and camera proximity fade so we never slice harshly
    float hFade = clamp(1.0 - abs(vWorldPos.y - vParams.x) / max(vParams.y, 1.0), 0.25, 1.0);
    vec3 toFrag = vWorldPos - cameraPosition;
    float dist = length(toFrag);
    float camFade = smoothstep(10.0, 42.0, dist) * (1.0 - smoothstep(420.0, 820.0, dist));
    float alpha = edge * wisps * hFade * camFade * vParams.z;
    if (alpha <= 0.003) discard;

    // Henyey-Greenstein sun forward scattering (clamped <= 0.18 so sunset never washes trees pale)
    vec3 viewDir = toFrag / max(dist, 0.001);
    float cosTheta = max(dot(viewDir, uSunDir), 0.0);
    float g = 0.66;
    float denom = max(1.0 + g * g - 2.0 * g * cosTheta, 0.10);
    float fwd = (1.0 - g * g) / (4.0 * 3.14159 * denom * sqrt(denom));
    float sunUp = smoothstep(-0.15, 0.14, uSunDir.y) * (1.0 - uNight * 0.72);
    float scatter = clamp(fwd * sunUp * 0.14, 0.0, 0.18);

    vec3 baseCol = mix(uFogColor, vec3(0.84, 0.89, 0.96), 0.22 * (1.0 - uNight * 0.6));
    vec3 col = baseCol + uSunColor * scatter;
    gl_FragColor = vec4(col, alpha);
  }
`;

// ---------------------------------------------------------------------------
// 4. Graceful Banking 3-Bird Flock (1 InstancedMesh draw call)

const birdVertex = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  varying float vShade;
  void main() {
    vec3 p = position;
    float span = abs(p.x);
    float flap = sin(uTime * 5.2 + aPhase * 6.28318);
    float glide = smoothstep(-0.2, 0.6, sin(uTime * 0.55 + aPhase * 4.1));
    p.y += span * span * flap * mix(0.28, 0.09, glide);
    p.z -= span * 0.12 * abs(flap);
    vShade = clamp(0.4 + 0.6 * normal.y, 0.25, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  }
`;

const birdFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uRim;
  varying float vShade;
  void main() {
    vec3 col = mix(uColor, uRim, smoothstep(0.65, 1.0, vShade) * 0.45);
    gl_FragColor = vec4(col, 1.0);
  }
`;

function buildBirdGeometry(): BufferGeometry {
  // Sculpted swept-wing silhouette facing +Z, wingspan ~3.6m (scaled per instance)
  const verts = new Float32Array([
    // Body center spine (narrow dart)
     0.00,  0.04,  0.90,  -0.22, -0.02, -0.10,   0.22, -0.02, -0.10,
     0.00,  0.00, -0.95,   0.22, -0.02, -0.10,  -0.22, -0.02, -0.10,
    // Left inner wing
    -0.18,  0.02,  0.34,  -1.10,  0.08, -0.06,  -0.18, -0.02, -0.24,
    // Left outer swept tip
    -1.10,  0.08, -0.06,  -1.85,  0.14, -0.58,  -0.96,  0.02, -0.44,
    -1.10,  0.08, -0.06,  -0.96,  0.02, -0.44,  -0.18, -0.02, -0.24,
    // Right inner wing
     0.18,  0.02,  0.34,   0.18, -0.02, -0.24,   1.10,  0.08, -0.06,
    // Right outer swept tip
     1.10,  0.08, -0.06,   0.96,  0.02, -0.44,   1.85,  0.14, -0.58,
     1.10,  0.08, -0.06,   0.18, -0.02, -0.24,   0.96,  0.02, -0.44,
    // Tail fan
    -0.28,  0.00, -0.98,   0.00,  0.03, -0.42,   0.28,  0.00, -0.98,
  ]);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

export class Particles {
  readonly group = new Group();
  private fireflies: ShaderMaterial;
  private ambient: ShaderMaterial;
  private mistSheets: InstancedMesh;
  private mistMat: ShaderMaterial;
  private flock: InstancedMesh;
  private flockMat: ShaderMaterial;
  private atmo = createAtmosphere();
  private birdPos = new Vector3();
  private birdScale = new Vector3();
  private birdObj = new Object3D();
  private birdMat = new Matrix4();

  constructor(quality: Quality) {
    const r = rng(9);

    // 1. Fireflies across #proyectos .. #pitches reeds (s=1450..2650)
    const n = quality === "low" ? 180 : 460;
    const pos = new Float32Array(n * 3);
    const phase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = 1450 + r() * 1200;
      const side = r() < 0.5 ? -1 : 1;
      const v = side * (halfWidth(s) + 1.5 + r() * 34);
      const f = frameAt(s);
      const h = heightAt(s, v);
      pos[i * 3] = f.x + f.rx * v;
      pos[i * 3 + 1] = Math.max(h, waterLevel(s)) + 0.55 + r() * 3.8;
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

    // 2. Merged ambient points: waterfall spray + sunlit pollen motes + village chimney smoke + sea spray
    const perWf = quality === "low" ? 20 : 50;
    const springPer = quality === "low" ? 14 : 30;
    const pollenPer = quality === "low" ? 65 : 160;
    const smokePer = quality === "low" ? 14 : 26;
    const seaPer = quality === "low" ? 24 : 52;
    const chimneys = S.docks.length;
    const total = WATERFALLS.length * perWf + springPer + pollenPer + chimneys * smokePer + seaPer;
    const ap = new Float32Array(total * 3);
    const aph = new Float32Array(total);
    const ak = new Float32Array(total);
    let idx = 0;

    // Kind 0: waterfall landing spray
    WATERFALLS.forEach((sf) => {
      for (let i = 0; i < perWf; i++) {
        const s = sf + 9 + r() * 9;
        const f = frameAt(s);
        const v = (r() * 2 - 1) * halfWidth(s);
        ap[idx * 3] = f.x + f.rx * v;
        ap[idx * 3 + 1] = waterLevel(s) + 0.35;
        ap[idx * 3 + 2] = f.z + f.rz * v;
        aph[idx] = r();
        ak[idx] = 0;
        idx++;
      }
    });
    // Kind 0: alpine spring plunge-pool mist
    for (let i = 0; i < springPer; i++) {
      const s = -18 + r() * 34;
      const f = frameAt(s);
      const v = (r() * 2 - 1) * Math.max(3, halfWidth(s) * 0.9);
      ap[idx * 3] = f.x + f.rx * v;
      ap[idx * 3 + 1] = waterLevel(s) + 0.4 + r() * 2.5;
      ap[idx * 3 + 2] = f.z + f.rz * v;
      aph[idx] = r();
      ak[idx] = 0;
      idx++;
    }
    // Kind 1: sunlit pollen / dust motes near daytime banks (#top..#job-didactate)
    for (let i = 0; i < pollenPer; i++) {
      const s = -10 + r() * 1550;
      const f = frameAt(s);
      const side = r() < 0.5 ? -1 : 1;
      const v = side * (halfWidth(s) * 0.25 + r() * 26);
      const base = Math.max(waterLevel(s), heightAt(s, v));
      ap[idx * 3] = f.x + f.rx * v;
      ap[idx * 3 + 1] = base + 1.4 + r() * 9.5;
      ap[idx * 3 + 2] = f.z + f.rz * v;
      aph[idx] = r();
      ak[idx] = 1;
      idx++;
    }
    // Kind 2: hearth chimney smoke plumes over each village
    S.docks.forEach((ds, ci) => {
      const side = dockSide(ci);
      const R = halfWidth(ds);
      const f = frameAt(ds + 4);
      const v = side * (R + 12.5);
      const y = waterLevel(ds) + 9.2;
      for (let i = 0; i < smokePer; i++) {
        ap[idx * 3] = f.x + f.rx * v + (r() - 0.5) * 1.4;
        ap[idx * 3 + 1] = y;
        ap[idx * 3 + 2] = f.z + f.rz * v + (r() - 0.5) * 1.4;
        aph[idx] = i / smokePer + r() * 0.04;
        ak[idx] = 2;
        idx++;
      }
    });
    // Kind 3: coastal sea-foam spray along #contacto lighthouse rock base
    for (let i = 0; i < seaPer; i++) {
      const s = 2690 + r() * 115;
      const f = frameAt(s);
      const v = halfWidth(S.lighthouse) + 4 + r() * 34;
      ap[idx * 3] = f.x + f.rx * v;
      ap[idx * 3 + 1] = waterLevel(s) + 0.5 + r() * 2.4;
      ap[idx * 3 + 2] = f.z + f.rz * v;
      aph[idx] = r();
      ak[idx] = 3;
      idx++;
    }

    const ag = new BufferGeometry();
    ag.setAttribute("position", new BufferAttribute(ap, 3));
    ag.setAttribute("aPhase", new BufferAttribute(aph, 1));
    ag.setAttribute("aKind", new BufferAttribute(ak, 1));
    this.ambient = new ShaderMaterial({
      vertexShader: ambientVertex,
      fragmentShader: ambientFragment,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 600 },
        uNight: { value: 0 },
        uCamS: { value: 0 },
        uMistColor: { value: new Color("#e8eef6") },
        uSunColor: { value: new Color("#ffd098") },
        uSmokeColor: { value: new Color("#d8dde4") },
      },
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    });
    const ambientPoints = new Points(ag, this.ambient);
    ambientPoints.frustumCulled = false;
    ambientPoints.renderOrder = 4;
    this.group.add(ambientPoints);

    // 3. Instanced low-lying river mist sheet (1 draw call)
    interface MistSpec {
      s: number;
      v: number;
      yOff: number;
      w: number;
      l: number;
      fadeH: number;
      density: number;
    }
    const specs: MistSpec[] = [];
    // #top plunge pool & sunrise canyon mist (visible layered haze over spring source)
    for (let s = -22; s <= 175; s += 26) {
      const hw = Math.max(12, halfWidth(s));
      const nearSpring = s < 55 ? 0.44 : 0.34;
      specs.push({ s, v: (r() - 0.5) * 10, yOff: (s < 35 ? 0.8 : 1.5) + r() * 2.8, w: hw * 4.6, l: 48 + r() * 22, fadeH: 9, density: nearSpring });
    }
    // #job-tecton & #job-didactate soft morning bank mist
    for (let s = 610; s <= 1370; s += 55) {
      const hw = Math.max(14, halfWidth(s));
      const bank = (r() < 0.5 ? -1 : 1) * (hw * 0.45 + r() * 14);
      specs.push({ s, v: bank, yOff: 1.0 + r() * 2.2, w: hw * 3.4, l: 64 + r() * 28, fadeH: 7, density: 0.23 });
    }
    // #proyectos .. #pitches soft twilight canyon mist (kept gentle so sunset trees stay rich)
    for (let s = 1620; s <= 2460; s += 56) {
      const hw = Math.max(18, halfWidth(s));
      const sunsetFade = s > 2050 ? 0.10 : 0.14;
      specs.push({ s, v: (r() - 0.5) * 16, yOff: 1.2 + r() * 2.4, w: hw * 3.6, l: 64 + r() * 28, fadeH: 8, density: sunsetFade });
    }
    // #contacto sea-cliff base spray veil
    for (let s = 2645; s <= 2845; s += 38) {
      const hw = halfWidth(S.lighthouse);
      specs.push({ s, v: hw + 10 + (r() - 0.5) * 26, yOff: 1.6 + r() * 4.2, w: 66 + r() * 26, l: 68 + r() * 24, fadeH: 10, density: 0.30 });
    }

    const sheetGeo = new PlaneGeometry(1, 1, 2, 2);
    sheetGeo.rotateX(-Math.PI / 2);
    const params = new Float32Array(specs.length * 4);
    this.mistMat = new ShaderMaterial({
      vertexShader: mistSheetVertex,
      fragmentShader: mistSheetFragment,
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: new Color("#9caab8") },
        uSunColor: { value: new Color("#ffc98d") },
        uSunDir: { value: new Vector3(0, 0.3, 1) },
        uNight: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: NormalBlending,
    });
    this.mistSheets = new InstancedMesh(sheetGeo, this.mistMat, specs.length);
    this.mistSheets.name = "river-mist-sheets";
    this.mistSheets.frustumCulled = false;
    this.mistSheets.renderOrder = 3;

    const dummy = new Object3D();
    specs.forEach((sp, i) => {
      const f = frameAt(sp.s);
      const y = waterLevel(sp.s) + sp.yOff;
      dummy.position.set(f.x + f.rx * sp.v, y, f.z + f.rz * sp.v);
      dummy.rotation.set(0, Math.atan2(f.tx, f.tz), 0);
      dummy.scale.set(sp.w, 1, sp.l);
      dummy.updateMatrix();
      this.mistSheets.setMatrixAt(i, dummy.matrix);
      params[i * 4] = y;
      params[i * 4 + 1] = sp.fadeH;
      params[i * 4 + 2] = sp.density;
      params[i * 4 + 3] = r();
    });
    sheetGeo.setAttribute("aParams", new InstancedBufferAttribute(params, 4));
    this.mistSheets.instanceMatrix.needsUpdate = true;
    this.group.add(this.mistSheets);

    // 4. Graceful banking 3-bird flock (1 draw call)
    const birdGeo = buildBirdGeometry();
    const birdPhases = new Float32Array([0.0, 0.34, 0.69]);
    birdGeo.setAttribute("aPhase", new InstancedBufferAttribute(birdPhases, 1));
    this.flockMat = new ShaderMaterial({
      vertexShader: birdVertex,
      fragmentShader: birdFragment,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color("#1a2230") },
        uRim: { value: new Color("#ffc890") },
      },
      side: DoubleSide,
    });
    this.flock = new InstancedMesh(birdGeo, this.flockMat, 3);
    this.flock.name = "bird-flock";
    this.flock.frustumCulled = false;
    this.group.add(this.flock);
  }

  update(time: number, scale: number, fireflyLevel: number, s: number) {
    sampleAtmosphere(s, this.atmo);

    // Fireflies twinkle richly from #proyectos twilight onward
    const ffBoost = Math.max(fireflyLevel, s > 1520 && s < 2680 ? 0.52 * this.atmo.night : 0);
    this.group.children[0].visible = ffBoost > 0.02;
    this.fireflies.uniforms.uTime.value = time;
    this.fireflies.uniforms.uScale.value = scale;
    this.fireflies.uniforms.uLevel.value = ffBoost;

    // Merged ambient motes/smoke/spray stay alive all along the river
    this.ambient.uniforms.uTime.value = time;
    this.ambient.uniforms.uScale.value = scale;
    this.ambient.uniforms.uNight.value = this.atmo.night;
    this.ambient.uniforms.uCamS.value = s;
    this.ambient.uniforms.uMistColor.value.copy(this.atmo.fog).lerp(new Color("#eef4fc"), 0.35 * (1 - this.atmo.night * 0.5));
    this.ambient.uniforms.uSunColor.value.copy(this.atmo.sun);
    this.ambient.uniforms.uSmokeColor.value.copy(this.atmo.fog).lerp(new Color("#e4e8f0"), 0.25);

    // Instanced river mist sheets
    this.mistMat.uniforms.uTime.value = time;
    this.mistMat.uniforms.uFogColor.value.copy(this.atmo.fog);
    this.mistMat.uniforms.uSunColor.value.copy(this.atmo.sun);
    this.mistMat.uniforms.uSunDir.value.copy(this.atmo.sunDir);
    this.mistMat.uniforms.uNight.value = this.atmo.night;

    // Banking 3-bird flock at #top sunrise notch and #pitches sunset horizon
    const atTop = s < 340;
    const atPitches = s >= 1980 && s <= 2680;
    this.flock.visible = atTop || atPitches;
    if (this.flock.visible) {
      this.flockMat.uniforms.uTime.value = time;
      this.flockMat.uniforms.uColor.value.set(atTop ? "#1e2636" : "#1c1828");
      this.flockMat.uniforms.uRim.value.copy(this.atmo.sun);

      const center = atTop
        ? { x: 8, y: 278, z: 128, rx: 32, rz: 20, speed: 0.14, sc: 1.25 }
        : (() => {
            const f = frameAt(2435);
            return { x: f.x + f.rx * -18, y: waterLevel(2435) + 46, z: f.z + f.rz * -18, rx: 48, rz: 32, speed: 0.13, sc: 1.05 };
          })();
      const offsets: [number, number, number, number][] = [
        [0.0, 0.0, 0.0, 1.0],
        [-5.8, -1.6, -5.2, 0.86],
        [4.9, 1.8, -6.5, 0.92],
      ];
      for (let i = 0; i < 3; i++) {
        const [ox, oy, oz, os] = offsets[i];
        const a = time * center.speed + i * 0.11;
        const x = center.x + Math.sin(a) * center.rx + ox;
        const y = center.y + Math.sin(a * 2.0 + i * 0.9) * 3.8 + oy;
        const z = center.z + Math.cos(a) * center.rz + oz;
        const vx = Math.cos(a) * center.rx;
        const vz = -Math.sin(a) * center.rz;
        const yaw = Math.atan2(vx, vz);
        const bank = 0.28 * Math.cos(a);
        this.birdPos.set(x, y, z);
        this.birdObj.position.copy(this.birdPos);
        this.birdObj.rotation.set(0.04 * Math.sin(a * 2.0), yaw, bank);
        this.birdScale.setScalar(center.sc * os);
        this.birdObj.scale.copy(this.birdScale);
        this.birdObj.updateMatrix();
        this.birdMat.copy(this.birdObj.matrix);
        this.flock.setMatrixAt(i, this.birdMat);
      }
      this.flock.instanceMatrix.needsUpdate = true;
    }
  }
}
