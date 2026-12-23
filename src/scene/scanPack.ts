// Binary Quixel photogrammetry mesh decoder (RSCN v1) + shared PBR scan materials.

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  FrontSide,
  MeshStandardMaterial,
  NoColorSpace,
  SRGBColorSpace,
  type Texture,
} from "three";
import { asset, loadAtlas } from "./assets";
import { planted } from "./flora";

export interface ScanTextures {
  scans?: Texture;
  scansPbr?: Texture;
  leaves?: Texture;
}

const cache = new Map<string, BufferGeometry>();
let loading: Promise<void> | null = null;
let loaded = false;

let sharedScans: Texture | undefined;
let sharedScansPbr: Texture | undefined;
let sharedLeaves: Texture | undefined;

export function isScanPackReady(): boolean {
  return loaded;
}

export async function initScanPack(): Promise<void> {
  if (loaded) return;
  if (loading) return loading;
  loading = (async () => {
    const nodeProc = (globalThis as {
      process?: { versions?: { node?: string }; getBuiltinModule?: (id: string) => Record<string, (...args: any[]) => any> };
    }).process;
    let buf: ArrayBuffer;
    if (nodeProc?.versions?.node && nodeProc.getBuiltinModule) {
      const { readFileSync } = nodeProc.getBuiltinModule("node:fs");
      const { resolve } = nodeProc.getBuiltinModule("node:path");
      const raw: Uint8Array = readFileSync(resolve("public/media/river-scans.bin"));
      buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    } else if (typeof window === "undefined") {
      // Dedicated terrain/scatter WebWorker only needs C++ height/scatter math, not scan meshes.
      loaded = true;
      return;
    } else {
      const res = await fetch(asset("/media/river-scans.bin"));
      if (!res.ok) throw new Error(`Failed to fetch river-scans.bin: ${res.status}`);
      buf = await res.arrayBuffer();
    }
    decodeRscn(buf);
    loaded = true;
  })();
  return loading;
}

function decodeRscn(buf: ArrayBuffer): void {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== "RSCN") throw new Error(`Invalid scan pack magic: ${magic}`);
  const version = dv.getUint16(4, true);
  if (version !== 1) throw new Error(`Unsupported RSCN version: ${version}`);
  const count = dv.getUint16(6, true);

  let off = 8;
  const dec = new TextDecoder();
  const entries: {
    name: string;
    bmin: [number, number, number];
    bsiz: [number, number, number];
    vertCount: number;
    idxCount: number;
    dataOff: number;
  }[] = [];

  for (let i = 0; i < count; i++) {
    const nLen = dv.getUint8(off++);
    const name = dec.decode(new Uint8Array(buf, off, nLen));
    off += nLen;
    const bmin: [number, number, number] = [dv.getFloat32(off, true), dv.getFloat32(off + 4, true), dv.getFloat32(off + 8, true)];
    const bsiz: [number, number, number] = [dv.getFloat32(off + 12, true), dv.getFloat32(off + 16, true), dv.getFloat32(off + 20, true)];
    const vertCount = dv.getUint32(off + 24, true);
    const idxCount = dv.getUint32(off + 28, true);
    const dataOff = dv.getUint32(off + 36, true);
    off += 40;
    entries.push({ name, bmin, bsiz, vertCount, idxCount, dataOff });
  }

  const chunkBase = off;
  for (const e of entries) {
    let p = chunkBase + e.dataOff;
    const vc = e.vertCount;
    const pos = new Float32Array(vc * 3);
    const norm = new Float32Array(vc * 3);
    const uv = new Float32Array(vc * 2);
    const col = new Float32Array(vc * 3);

    const inv65535 = 1 / 65535;
    for (let i = 0; i < vc; i++) {
      pos[i * 3] = e.bmin[0] + dv.getUint16(p, true) * inv65535 * e.bsiz[0];
      pos[i * 3 + 1] = e.bmin[1] + dv.getUint16(p + 2, true) * inv65535 * e.bsiz[1];
      pos[i * 3 + 2] = e.bmin[2] + dv.getUint16(p + 4, true) * inv65535 * e.bsiz[2];
      p += 6;
    }
    const inv127 = 1 / 127;
    for (let i = 0; i < vc; i++) {
      const nx = dv.getInt8(p) * inv127;
      const ny = dv.getInt8(p + 1) * inv127;
      const nz = dv.getInt8(p + 2) * inv127;
      const len = Math.hypot(nx, ny, nz) || 1;
      norm[i * 3] = nx / len;
      norm[i * 3 + 1] = ny / len;
      norm[i * 3 + 2] = nz / len;
      p += 3;
    }
    for (let i = 0; i < vc; i++) {
      uv[i * 2] = dv.getUint16(p, true) * inv65535;
      uv[i * 2 + 1] = dv.getUint16(p + 2, true) * inv65535;
      p += 4;
    }
    const inv255Scale = 1.0 / 255;
    for (let i = 0; i < vc; i++) {
      const ao = Math.max(0.62, dv.getUint8(p++) * inv255Scale);
      col[i * 3] = ao;
      col[i * 3 + 1] = ao;
      col[i * 3 + 2] = ao;
    }
    if ((p - (chunkBase + e.dataOff)) % 2 !== 0) p++;
    const idx = new Uint16Array(e.idxCount);
    for (let i = 0; i < e.idxCount; i++) {
      idx[i] = dv.getUint16(p, true);
      p += 2;
    }

    const geom = new BufferGeometry();
    geom.setAttribute("position", new BufferAttribute(pos, 3));
    geom.setAttribute("normal", new BufferAttribute(norm, 3));
    geom.setAttribute("uv", new BufferAttribute(uv, 2));
    geom.setAttribute("color", new BufferAttribute(col, 3));
    geom.setIndex(new BufferAttribute(idx, 1));
    cache.set(e.name, geom);
  }
}

export function scanGeometry(name: string): BufferGeometry {
  const g = cache.get(name);
  if (!g) throw new Error(`Unknown scan geometry: ${name}`);
  return g.clone();
}

const readyListeners = new Set<() => void>();

export function ensureScanTextures(onReady?: () => void): ScanTextures {
  if (onReady) readyListeners.add(onReady);
  const fireReady = () => {
    for (const fn of readyListeners) fn();
  };
  if (!sharedScans) {
    sharedScans = loadAtlas("/media/river-scans.webp", SRGBColorSpace, 4, fireReady);
    sharedScansPbr = loadAtlas("/media/river-scans-pbr.webp", NoColorSpace, 4, fireReady);
    sharedLeaves = loadAtlas("/media/river-leaves.webp", SRGBColorSpace, 4, fireReady);
  }
  return { scans: sharedScans, scansPbr: sharedScansPbr, leaves: sharedLeaves };
}

export function disposeSharedScanTextures(): void {
  sharedScans?.dispose();
  sharedScansPbr?.dispose();
  sharedLeaves?.dispose();
  sharedScans = undefined;
  sharedScansPbr = undefined;
  sharedLeaves = undefined;
  readyListeners.clear();
}

export interface ScanMaterialOptions {
  kind: "solid" | "foliage" | "canopy";
  /** Drawn by flora.ts, which keeps the poses in a texture. */
  planted?: boolean;
  wind?: { value: number };
  tintWeight?: number;
  roughness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  alphaTest?: number;
  normalScale?: number;
}

/**
 * Create a Three.js MeshStandardMaterial backed by our Quixel photogrammetry maps,
 * screen-space cotangent normal + roughness unpacking, subtle vertex/instance tinting, and optional wind.
 */
export function createScanMaterial(opts: ScanMaterialOptions): MeshStandardMaterial {
  const tex = ensureScanTextures();
  const isSolid = opts.kind === "solid";
  const isCanopy = opts.kind === "canopy";
  const tintWeight = opts.tintWeight ?? (isSolid ? 0.24 : 0.26);
  const normalScale = opts.normalScale ?? (isSolid ? 0.85 : 0.55);

  const mapTex = isCanopy ? tex.leaves : tex.scans;
  const mat = new MeshStandardMaterial({
    ...(mapTex ? { map: mapTex } : {}),
    vertexColors: true,
    roughness: opts.roughness ?? (isSolid ? 0.88 : 0.90),
    metalness: 0.02,
    envMapIntensity: isSolid ? 1.0 : 0.20,
    side: isSolid ? FrontSide : DoubleSide,
    alphaTest: isSolid ? 0 : (opts.alphaTest ?? (isCanopy ? 0.16 : 0.24)),
    alphaToCoverage: false,
    emissive: opts.emissive !== undefined ? new Color(opts.emissive) : new Color(0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  });

  // Three keys programs on the source of onBeforeCompile, which is the same text for every kind.
  // Without this, canopies were drawn with whichever foliage program compiled first.
  mat.customProgramCacheKey = () => `scan:${opts.kind}:${opts.wind ? "wind" : "still"}:${opts.planted ? "planted" : "alone"}`;
  mat.onBeforeCompile = (shader) => {
    if (!isCanopy) shader.uniforms.uScanPbr = { value: tex.scansPbr };
    // Uniforms, not constants: rocks, cliffs and quays share one program.
    shader.uniforms.uTintWeight = { value: tintWeight };
    shader.uniforms.uNormalGain = { value: normalScale };
    shader.uniforms.uWind = opts.wind ?? { value: 0 };

    let vs = "uniform float uTintWeight;\n" + shader.vertexShader;
    if (!isSolid) {
      vs = "varying vec3 vViewCrownDir;\n" + vs;
    }
    if (opts.wind) {
      vs = "uniform float uWind;\n" + vs.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           float phase = instanceMatrix[3].x * 0.14 + instanceMatrix[3].z * 0.06;
           float gust = sin(phase + uWind * 1.7) - sin(phase);
           transformed.x += gust * max(0.0, position.y - 0.6) * 0.017;
           transformed.z += gust * min(1.0, max(0.0, position.y - 0.55)) * 0.052;
         #endif`,
      );
    }
    if (!isSolid) {
      vs = vs.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
         vec3 crownLocal = normalize(vec3(position.x, max(0.35, position.y * 0.40 + 1.4), position.z));
         #ifdef USE_INSTANCING
           vec3 crownWorld = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * crownLocal));
         #else
           vec3 crownWorld = normalize(mat3(modelMatrix) * crownLocal);
         #endif
         vViewCrownDir = normalize((viewMatrix * vec4(crownWorld, 0.0)).xyz);`,
      );
    }

    // Preserve AO in vColor while clamping bright instanceColor so backlit trees stay rich emerald under AgX
    vs = vs.replace(
      "#include <color_vertex>",
      `#include <color_vertex>
       #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
         #ifdef USE_INSTANCING_COLOR
           vec3 instCol = clamp(instanceColor.xyz, vec3(0.45), vec3(1.02));
           float instLuma = dot(instCol, vec3(0.2126, 0.7152, 0.0722));
           instCol = mix(instCol, instCol * (0.78 / max(instLuma, 0.001)), smoothstep(0.78, 1.0, instLuma));
           vColor.xyz = color.xyz * mix(vec3(1.0), instCol, uTintWeight);
         #endif
       #endif`,
    );
    shader.vertexShader = vs;

    let fs = shader.fragmentShader;
    if (!isSolid) {
      fs = "varying vec3 vViewCrownDir;\n" + fs;
    }
    if (!isCanopy) {
      fs =
        "uniform sampler2D uScanPbr;\nuniform float uNormalGain;\n" +
        fs.replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
           #ifdef USE_MAP
             vec3 scanPbr = texture2D(uScanPbr, vMapUv).rgb;
             roughnessFactor *= mix(0.62, 1.15, scanPbr.b);
           #endif`,
        );
    }

    const normalMapBody = isCanopy
      ? ""
      : `
           #ifdef USE_MAP
             vec2 sn = scanPbr.rg * 2.0 - 1.0;
             vec3 mapN = normalize(vec3(sn * uNormalGain, sqrt(max(0.01, 1.0 - dot(sn, sn)))));
             vec3 q0 = dFdx(-vViewPosition.xyz);
             vec3 q1 = dFdy(-vViewPosition.xyz);
             vec2 st0 = dFdx(vMapUv.st);
             vec2 st1 = dFdy(vMapUv.st);
             float det = st0.x * st1.y - st0.y * st1.x;
             if (abs(det) > 1e-8) {
               vec3 S = (q0 * st1.y - q1 * st0.y) / det;
               vec3 T = (-q0 * st1.x + q1 * st0.x) / det;
               float invMax = inversesqrt(max(dot(S, S), dot(T, T)));
               mat3 tbn = mat3(S * invMax, T * invMax, normal);
               normal = normalize(tbn * mapN);
             }
           #endif`;

    // Three.js normal_fragment_begin already flips DoubleSide backfaces toward camera.
    // Blend strongly toward spherized outward crown + world-up normal so foliage never shades pitch black.
    const foliageNormalFix = isSolid
      ? ""
      : `
           vec3 viewUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
           vec3 crownDome = normalize(vViewCrownDir + viewUp * 0.65);
           normal = normalize(mix(normal, crownDome, 0.72));`;

    fs = fs.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>${normalMapBody}${foliageNormalFix}`,
    );

    if (isCanopy) {
      fs = fs
        .replace(
          "#include <alphatest_fragment>",
          `#ifdef USE_MAP
             vec2 duvMip = max(abs(dFdx(vMapUv)), abs(dFdy(vMapUv))) * 1024.0;
             float mipEst = clamp(log2(max(max(duvMip.x, duvMip.y), 1.0)), 0.0, 5.0);
             diffuseColor.a = clamp(diffuseColor.a * (1.0 + mipEst * 0.22), 0.0, 1.0);
           #endif
           #include <alphatest_fragment>`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
           diffuseColor.rgb = max(diffuseColor.rgb * 1.12, vec3(0.0));`,
        );
    }

    if (!isSolid) {
      fs = fs.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
         reflectedLight.directSpecular *= 0.06;
         reflectedLight.indirectSpecular *= 0.06;
         #if ( NUM_DIR_LIGHTS > 0 )
           float sunHigh = smoothstep(0.08, 0.30, dot(directionalLights[0].direction, viewUp));
           float backSss = pow(saturate(dot(geometryViewDir, -directionalLights[0].direction)), 4.0) * sunHigh;
           vec3 sssLight = min(directionalLights[0].color, vec3(1.8));
           reflectedLight.directDiffuse += diffuseColor.rgb * sssLight * vec3(0.14, 0.24, 0.03) * backSss * RECIPROCAL_PI;
         #endif`,
      );
    }
    shader.fragmentShader = fs;
    if (opts.planted) planted(shader);
  };
  return mat;
}
