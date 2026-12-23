// The ground: a mesh that follows the river, built in chunks so the GPU only draws what is near.

import {
  BufferGeometry,
  BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  SRGBColorSpace,
  type Texture,
  type Vector3,
} from "three";
import { loadAtlas } from "./assets";
import { NOISE, noise } from "./noise";
import { S_MIN, terrainZones } from "./river";
import { syncZonesToWasm, wasmTerrainChunk } from "./wasmAssets";

export const TERRAIN_END = 3010;

/** Seconds, for the foam that comes and goes on the bank. */
export const tide = { value: 0 };

export type Quality = "high" | "low";

/** One stretch, packed as it travels from the worker to the GPU: 32 bytes per vertex. */
export interface TerrainArrays {
  position: Float32Array;
  normal: Int16Array;
  color: Uint16Array;
  biome: Uint8Array;
  rows: number;
}

export function terrainJobs(quality: Quality) {
  syncZonesToWasm(terrainZones());
  const jobs: { s: number; build: () => TerrainArrays }[] = [];
  const stepS = quality === "low" ? 3.1 : 1.86;
  const rowsTotal = Math.ceil((TERRAIN_END - S_MIN) / stepS) + 1;
  const rowsPerChunk = Math.round(130 / stepS);

  for (let r0 = 0; r0 < rowsTotal - 1; r0 += rowsPerChunk) {
    const r1 = Math.min(rowsTotal - 1, r0 + rowsPerChunk);
    // The 0.01 keeps these apart from the centres of the planted stretches.
    jobs.push({ s: S_MIN + (r0 + r1) * stepS / 2 + 0.01, build: () => pack(quality, r0, r1) });
  }
  return jobs;
}

function pack(quality: Quality, r0: number, r1: number): TerrainArrays {
  const from = wasmTerrainChunk(quality, r0, r1);
  const count = from.position.length / 3;
  const normal = new Int16Array(count * 4), color = new Uint16Array(count * 4), biome = new Uint8Array(count * 4);
  const unit = (v: number) => Math.min(1, Math.max(0, v));
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      normal[i * 4 + k] = Math.round(from.normal[i * 3 + k] * 32767);
      color[i * 4 + k] = Math.round(unit(from.color[i * 3 + k]) * 65535);
    }
    for (let k = 0; k < 4; k++) biome[i * 4 + k] = Math.round(unit(from.biome[i * 4 + k]) * 255);
    color[i * 4 + 3] = 65535;
  }
  return { position: from.position, normal, color, biome, rows: r1 - r0 + 1 };
}

export function terrainMesh(material: MeshStandardMaterial, { position, normal, color, biome, rows }: TerrainArrays, s: number) {
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(position, 3));
  geo.setAttribute("normal", new BufferAttribute(normal, 4, true));
  geo.setAttribute("color", new BufferAttribute(color, 4, true));
  geo.setAttribute("aBiome", new BufferAttribute(biome, 4, true));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const mesh = new Mesh(geo, material);
  mesh.name = "terrain";
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.layers.enable(1);
  mesh.renderOrder = 3; // after everything that may cover it: its shader is the dearest one
  mesh.userData.s = s;
  mesh.userData.steps = [1, 2, 4].map((step) => gridIndex(rows, position.length / 3 / rows, step));
  geo.setIndex(mesh.userData.steps[0]);
  return mesh;
}

const grids = new Map<string, BufferAttribute>();

/**
 * Triangles over every nth row and column. The first and last rows keep all their columns, so
 * neighbours at different levels meet without cracks. Stretches of the same size share it.
 */
export function gridIndex(rows: number, cols: number, step: number): BufferAttribute {
  const name = `${rows} ${cols} ${step}`;
  const known = grids.get(name);
  if (known) return known;
  const every = (n: number) => {
    const list = [];
    for (let i = 0; i < n - 1; i += step) list.push(i);
    return [...list, n - 1];
  };
  const R = every(rows), C = every(cols);
  const index: number[] = [];
  const at = (r: number, c: number) => r * cols + c;
  for (let i = 0; i < R.length - 1; i++) {
    for (let j = 0; j < C.length - 1; j++) {
      const [r, below, c, right] = [R[i], R[i + 1], C[j], C[j + 1]];
      const mid = (c + right) >> 1;
      if (step > 1 && i === 0) {
        for (let k = c; k < right; k++) index.push(at(r, k), at(r, k + 1), at(below, k < mid ? c : right));
        index.push(at(r, mid), at(below, right), at(below, c));
      } else if (step > 1 && i === R.length - 2) {
        for (let k = c; k < right; k++) index.push(at(r, k < mid ? c : right), at(below, k + 1), at(below, k));
        index.push(at(r, c), at(r, right), at(below, mid));
      } else if ((i + j) % 2 === 0) {
        index.push(at(r, c), at(r, right), at(below, c), at(r, right), at(below, right), at(below, c));
      } else {
        index.push(at(r, c), at(below, right), at(below, c), at(r, c), at(r, right), at(below, right));
      }
    }
  }
  const attribute = new BufferAttribute(rows * cols > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1);
  grids.set(name, attribute);
  return attribute;
}

/** Metres from the camera to a stretch at which it drops to half and to a quarter of its rows. */
const DETAIL = [[25, 220], [90, 460], [100, 760], [180, 1100]];

export function terrainDetail(mesh: Mesh, eye: Vector3, tier: number) {
  const { steps, step = 0 } = mesh.userData as { steps: BufferAttribute[]; step?: number };
  // Above the first bend the ground is stretched into mountains, and their crests are the picture.
  const d = mesh.geometry.boundingBox!.distanceToPoint(eye) * (mesh.userData.s < 135 ? 0.25 : 1);
  let next = 0;
  for (const limit of DETAIL[tier]) if (d > limit) next++;
  // Moving in and out of the limit must not flicker.
  if (next < step && d > DETAIL[tier][step - 1] * 0.92) next = step;
  if (next === step && mesh.geometry.index === steps[step]) return;
  mesh.userData.step = next;
  mesh.geometry.index = steps[next];
}

export function createTerrainMaterial() {
  return new MeshStandardMaterial({
    vertexColors: true,
    flatShading: false,
    roughness: 0.94,
    metalness: 0.02,
  });
}

// Mirrored coordinates avoid sampling across atlas boundaries. Explicit gradients
// preserve the mip level at each fold while blending dual-scale Megascans albedo, normal, roughness & shoreline wetness.
export const groundGLSL = /* glsl */ `
  uniform sampler2D uGroundAtlas;
  uniform sampler2D uGroundPbrAtlas;
  varying vec3 vSoilPoint;
  varying vec4 vBiome;
  uniform float uTide;
  varying vec3 vWorldNormal;
  ${NOISE}
  vec3 groundSampleGrad(sampler2D atlas, vec2 uv, vec2 duvdx, vec2 duvdy, vec2 cell) {
    vec2 t = abs(fract(uv * 0.5) * 2.0 - 1.0);
    vec2 st = cell * 0.5 + 0.012 + t * 0.476;
    return textureGrad(atlas, st, duvdx * 0.476, duvdy * 0.476).rgb;
  }
  void evalGround(
    vec3 base, vec3 p, vec3 biome, vec3 worldN,
    out vec3 outCol, out vec3 outNormWorld, out float outRough, out float outWet
  ) {
    vec3 wn = normalize(worldN);
    vec2 drift = vec2(sin(p.z * 0.48 + p.x * 0.16), sin(p.x * 0.31 - p.y * 0.18)) * 0.24;
    vec2 q = p.xz + drift;
    // Compute derivatives in uniform control flow so gated textureGrad lookups stay quad-safe.
    vec2 qdx = dFdx(q);
    vec2 qdy = dFdy(q);
    vec3 pdx = dFdx(p);
    vec3 pdy = dFdy(p);
    float concav = -(dot(dFdx(wn), pdx) + dot(dFdy(wn), pdy));
    float gully = smoothstep(0.01, 0.16, concav);

    // Smooth triplanar weights from interpolated world normal avoid flat triangle facet seams.
    vec3 weight = pow(abs(wn), vec3(5.0));
    weight = max(weight / max(dot(weight, vec3(1.0)), 1e-6) - 0.1, vec3(0.0));
    weight /= dot(weight, vec3(1.0));

    // Enrich flat village terraces & break up hillside shading bands with multi-scale FBM.
    float flatMask = smoothstep(0.84, 0.97, wn.y) * (1.0 - smoothstep(0.15, 0.55, biome.y));
    float slopeMask = smoothstep(0.08, 0.45, 1.0 - wn.y);
    float cliffFace = 1.0 - smoothstep(0.68, 0.84, wn.y);
    // Four reads for six patterns: the channels are independent, and brought to the same mean.
    vec3 fine = noiseAt(vec2(p.x * 0.060 + p.y * 0.014, p.z * 0.060 - p.y * 0.012));
    vec3 broad = noiseAt(mat2(0.707, -0.707, 0.707, 0.707) * p.xz * 0.024 + vec2(11.3, 4.7));
    float nStrata = fine.g;
    float nTerrace = fine.b * 0.948;
    float nSlope = broad.g;
    float nMacroPatch = broad.b * 0.948;
    float nMeadow = noiseAt(p.xz * 0.19 - vec2(5.4, 8.2)).g;
    // Meadow, heather and paths, tens of metres wide, so that no slope is one flat olive
    float nMacroBiome = noiseAt(mat2(0.866, -0.5, 0.5, 0.866) * p.xz * 0.0095 + vec2(4.2, -7.8)).g;

    float bX = clamp(biome.x * mix(1.0, 0.35 + 0.72 * smoothstep(0.32, 0.72, nTerrace), flatMask)
      - flatMask * 0.24 * smoothstep(0.46, 0.76, nMeadow), 0.0, 1.0);
    float bZ = clamp(mix(biome.z, smoothstep(0.28, 0.76, nMeadow), 0.48 * flatMask)
      + slopeMask * (nSlope - 0.48) * 0.65
      + (nMacroBiome - 0.5) * 0.45 * (1.0 - bX), 0.0, 1.0);

    // Steep snow-peak crag breakthrough (worldNormal.y < 0.76) reveals dark Andean cliff rock.
    float snow = smoothstep(0.42, 0.78, base.b);
    float steepRock = 1.0 - smoothstep(0.58, 0.78, wn.y);
    float rockBreak = snow * steepRock;
    float effSnow = snow * (1.0 - steepRock);
    // Force triplanar cliff rock weight strongly on steep slopes (wn.y < 0.80) so cliffs never fade flat grey
    float bY = clamp(max(max(biome.y + slopeMask * (nStrata - 0.56) * 0.42, rockBreak), cliffFace * 0.92), 0.0, 1.0);

    float floorW = 1.0 - bX;
    float turfW = floorW * (1.0 - bY) * (1.0 - bZ);
    float loamW = floorW * (1.0 - bY) * bZ;
    float cliffW = floorW * bY;
    float gravelW = bX;
    // Every sample costs. A material that adds less than a tenth leaves its share to the others,
    // so most pixels read one or two of the four.
    vec4 share = max(vec4(turfW, loamW, cliffW, gravelW) - 0.1, vec4(0.0));
    share /= dot(share, vec4(1.0));
    turfW = share.x;
    loamW = share.y;
    cliffW = share.z;
    gravelW = share.w;

    float dist = length(p - cameraPosition);
    float microFade = 1.0 - smoothstep(45.0, 260.0, dist);
    float macroFade = 1.0 - smoothstep(1050.0, 1550.0, dist);

    // Gated Micro Megascans detail (0..240 m)
    vec3 detailMicro = vec3(0.0);
    vec3 pbrMicro = vec3(0.5, 0.5, 0.9);
    if (microFade > 0.01) {
      vec3 accA = vec3(0.0);
      vec3 accP = vec3(0.0);
      float wSum = 0.0;
      if (turfW > 0.0) {
        vec2 uv = q * 0.22;
        accA += groundSampleGrad(uGroundAtlas, uv, qdx * 0.22, qdy * 0.22, vec2(0.0, 1.0)) * turfW;
        accP += groundSampleGrad(uGroundPbrAtlas, uv, qdx * 0.22, qdy * 0.22, vec2(0.0, 1.0)) * turfW;
        wSum += turfW;
      }
      if (loamW > 0.0) {
        mat2 mLoam = mat2(0.87, 0.5, -0.5, 0.87) * 0.29;
        vec2 uv = mLoam * q;
        vec2 dux = mLoam * qdx;
        vec2 duy = mLoam * qdy;
        accA += groundSampleGrad(uGroundAtlas, uv, dux, duy, vec2(1.0, 0.0)) * loamW;
        accP += groundSampleGrad(uGroundPbrAtlas, uv, dux, duy, vec2(1.0, 0.0)) * loamW;
        wSum += loamW;
      }
      if (cliffW > 0.0) {
        vec3 cA = vec3(0.0);
        vec3 cP = vec3(0.0);
        float cw = 0.0;
        if (weight.x > 0.0) {
          cA += groundSampleGrad(uGroundAtlas, p.zy * 0.118 + drift * 0.12, pdx.zy * 0.118, pdy.zy * 0.118, vec2(1.0, 1.0)) * weight.x;
          cP += groundSampleGrad(uGroundPbrAtlas, p.zy * 0.118 + drift * 0.12, pdx.zy * 0.118, pdy.zy * 0.118, vec2(1.0, 1.0)) * weight.x;
          cw += weight.x;
        }
        if (weight.y > 0.0) {
          cA += groundSampleGrad(uGroundAtlas, p.xz * 0.126 + drift * 0.08, pdx.xz * 0.126, pdy.xz * 0.126, vec2(1.0, 1.0)) * weight.y;
          cP += groundSampleGrad(uGroundPbrAtlas, p.xz * 0.126 + drift * 0.08, pdx.xz * 0.126, pdy.xz * 0.126, vec2(1.0, 1.0)) * weight.y;
          cw += weight.y;
        }
        if (weight.z > 0.0) {
          cA += groundSampleGrad(uGroundAtlas, p.xy * 0.111 + drift * 0.16, pdx.xy * 0.111, pdy.xy * 0.111, vec2(1.0, 1.0)) * weight.z;
          cP += groundSampleGrad(uGroundPbrAtlas, p.xy * 0.111 + drift * 0.16, pdx.xy * 0.111, pdy.xy * 0.111, vec2(1.0, 1.0)) * weight.z;
          cw += weight.z;
        }
        float invCw = 1.0 / max(cw, 1e-4);
        accA += (cA * invCw) * cliffW;
        accP += (cP * invCw) * cliffW;
        wSum += cliffW;
      }
      if (gravelW > 0.0) {
        vec2 uv = q * 0.33;
        accA += groundSampleGrad(uGroundAtlas, uv, qdx * 0.33, qdy * 0.33, vec2(0.0, 0.0)) * gravelW;
        accP += groundSampleGrad(uGroundPbrAtlas, uv, qdx * 0.33, qdy * 0.33, vec2(0.0, 0.0)) * gravelW;
        wSum += gravelW;
      }
      float invW = 1.0 / max(wSum, 1e-4);
      detailMicro = accA * invW;
      pbrMicro = accP * invW;
    }

    // Gated Rotated Macro geological rock/meadow octave (q * 0.034) extending out to 1,450 m
    vec3 detailMacro = base;
    vec3 pbrMacro = vec3(0.5, 0.5, 0.9);
    // Far relief shows on bare rock alone, and up close the fine one replaces it.
    bool relief = cliffW > 0.0 && microFade < 0.99;
    if (macroFade > 0.01) {
      mat2 mMacro = mat2(0.80, -0.60, 0.60, 0.80) * 0.034;
      vec2 qMacro = mMacro * q;
      vec2 dmx = mMacro * qdx;
      vec2 dmy = mMacro * qdy;
      vec3 accA = vec3(0.0);
      vec3 accP = vec3(0.0);
      float wSum = 0.0;
      if (turfW > 0.0) {
        accA += groundSampleGrad(uGroundAtlas, qMacro, dmx, dmy, vec2(0.0, 1.0)) * turfW;
        wSum += turfW;
      }
      if (loamW > 0.0) {
        mat2 mLoamM = mat2(0.55, 0.835, -0.835, 0.55) * 0.034;
        vec2 uv = mLoamM * q;
        vec2 dux = mLoamM * qdx;
        vec2 duy = mLoamM * qdy;
        accA += groundSampleGrad(uGroundAtlas, uv, dux, duy, vec2(1.0, 0.0)) * loamW;
        wSum += loamW;
      }
      if (cliffW > 0.0) {
        vec3 cA = vec3(0.0);
        vec3 cP = vec3(0.0);
        float cw = 0.0;
        if (weight.x > 0.0) {
          vec2 uv = vec2(p.z * 0.034 + p.y * 0.011, p.y * 0.044) + drift * 0.05;
          vec2 dux = vec2(pdx.z * 0.034 + pdx.y * 0.011, pdx.y * 0.044);
          vec2 duy = vec2(pdy.z * 0.034 + pdy.y * 0.011, pdy.y * 0.044);
          cA += groundSampleGrad(uGroundAtlas, uv, dux, duy, vec2(1.0, 1.0)) * weight.x;
          if (relief) cP += groundSampleGrad(uGroundPbrAtlas, uv, dux, duy, vec2(1.0, 1.0)) * weight.x;
          cw += weight.x;
        }
        if (weight.y > 0.0) {
          vec2 uv = qMacro * 0.94;
          cA += groundSampleGrad(uGroundAtlas, uv, dmx * 0.94, dmy * 0.94, vec2(1.0, 1.0)) * weight.y;
          if (relief) cP += groundSampleGrad(uGroundPbrAtlas, uv, dmx * 0.94, dmy * 0.94, vec2(1.0, 1.0)) * weight.y;
          cw += weight.y;
        }
        if (weight.z > 0.0) {
          vec2 uv = vec2(p.x * 0.034 - p.y * 0.011, p.y * 0.044) + drift * 0.05;
          vec2 dux = vec2(pdx.x * 0.034 - pdx.y * 0.011, pdx.y * 0.044);
          vec2 duy = vec2(pdy.x * 0.034 - pdy.y * 0.011, pdy.y * 0.044);
          cA += groundSampleGrad(uGroundAtlas, uv, dux, duy, vec2(1.0, 1.0)) * weight.z;
          if (relief) cP += groundSampleGrad(uGroundPbrAtlas, uv, dux, duy, vec2(1.0, 1.0)) * weight.z;
          cw += weight.z;
        }
        float invCw = 1.0 / max(cw, 1e-4);
        accA += (cA * invCw) * cliffW;
        accP = mix(pbrMacro, cP * invCw, cliffW);
        wSum += cliffW;
      }
      if (gravelW > 0.0) {
        vec2 uv = qMacro * 1.18;
        accA += groundSampleGrad(uGroundAtlas, uv, dmx * 1.18, dmy * 1.18, vec2(0.0, 0.0)) * gravelW;
        wSum += gravelW;
      }
      float invW = 1.0 / max(wSum, 1e-4);
      detailMacro = accA * invW;
      if (relief) pbrMacro = accP;
    }

    vec3 detail = mix(detailMacro, detailMicro, 0.74 * microFade);
    vec3 pbrMix = mix(pbrMacro, pbrMicro, microFade);

    // Restrict shoreline dampness strictly to immediate water-line fringe (biome.x > 0.65 & dark bank vertex attenuation).
    float luma = dot(base, vec3(0.35, 0.45, 0.2));
    float springEase = smoothstep(232.0, 241.5, p.y);
    float wetBand = smoothstep(0.65, 0.94, biome.x) * (1.0 - smoothstep(0.14, 0.29, luma));
    outWet = clamp(wetBand * (1.0 - springEase * 0.72), 0.0, 1.0);

    // The strip the water has just left: dark, and it shines
    float above = (vBiome.w - 0.2) * 5.0;
    float soaked = 1.0 - smoothstep(0.10, 0.62, above + (nMeadow - 0.5) * 0.5);
    outWet = max(outWet, soaked);

    vec3 rockBase = mix(base, vec3(0.14, 0.14, 0.16), rockBreak * 0.92);
    // Smooth damp rim around high #top spring inflow so bowl mud doesn't read as a soot ring
    float springRim = smoothstep(236.5, 241.0, p.y) * smoothstep(0.30, 0.80, biome.x) * (1.0 - smoothstep(0.18, 0.34, luma));
    rockBase = mix(rockBase, vec3(0.24, 0.21, 0.185), springRim * 0.82);

    // Replace Play-Doh olive turf with macro meadow / russet heather / subtle earthen game-trail patches
    float isTurf = (1.0 - snow) * (1.0 - bX) * (1.0 - bY * 0.75);
    vec3 mossEmerald = vec3(0.058, 0.142, 0.036);
    vec3 alpineHeath = vec3(0.140, 0.150, 0.044);
    vec3 russetHeather = vec3(0.135, 0.092, 0.072);
    vec3 trailEarth = vec3(0.165, 0.135, 0.105);
    float elevMix = smoothstep(65.0, 210.0, p.y + (nSlope - 0.5) * 46.0 + (nStrata - 0.5) * 26.0);
    vec3 patagonianTurf = mix(mossEmerald, alpineHeath, clamp(smoothstep(0.26, 0.74, nSlope) * 0.58 + elevMix * 0.42, 0.0, 1.0));
    patagonianTurf = mix(patagonianTurf, russetHeather, smoothstep(0.56, 0.80, nMacroBiome) * 0.62);
    float pathRibbon = smoothstep(0.46, 0.495, nMacroPatch) * (1.0 - smoothstep(0.505, 0.54, nMacroPatch)) * slopeMask * (1.0 - cliffFace);
    patagonianTurf = mix(patagonianTurf, trailEarth, pathRibbon * 0.52);
    rockBase = mix(rockBase, patagonianTurf, isTurf * 0.78);

    // Patagonian slate-granite & vertical/tilted sedimentary cliff strata banding
    float strataCoord = p.y * 0.24 + (nStrata - 0.5) * 4.2 + sin(p.x * 0.018 + p.z * 0.016) * 2.2;
    float strataBand = 0.5 + 0.5 * sin(strataCoord);
    float strataCrack = smoothstep(0.08, 0.28, abs(fract(strataCoord * 0.35 + nStrata * 0.4) - 0.5));
    vec3 alpineRock = mix(vec3(0.095, 0.10, 0.12), vec3(0.23, 0.185, 0.155), smoothstep(0.24, 0.80, strataBand * 0.62 + nStrata * 0.38));
    rockBase = mix(rockBase, alpineRock, clamp(max(bY * (1.0 - snow) * 0.52, cliffFace * (1.0 - effSnow) * 0.70), 0.0, 1.0));

    // Lush moss overhang on horizontal rock ledges & cliff shoulders (wn.y > 0.65)
    float ledgeMoss = smoothstep(0.62, 0.82, wn.y) * smoothstep(0.10, 0.52, max(bY, slopeMask * 0.6)) * (1.0 - snow) * (1.0 - bX);
    ledgeMoss *= smoothstep(0.30, 0.70, nMeadow * 0.55 + nSlope * 0.45);
    vec3 overhangCol = mix(vec3(0.048, 0.125, 0.055), vec3(0.092, 0.142, 0.052), nTerrace);
    rockBase = mix(rockBase, overhangCol, ledgeMoss * 0.68);

    // Organic FBM mottling on hillside meadows & flat village terraces
    float hillPatch = mix(0.78, 1.16, nSlope * 0.48 + nMacroPatch * 0.30 + nStrata * 0.22);
    rockBase *= mix(1.0, hillPatch, slopeMask * (1.0 - snow));
    vec3 terraceTint = mix(vec3(0.112, 0.178, 0.046), vec3(0.200, 0.166, 0.078), smoothstep(0.35, 0.72, nTerrace));
    rockBase = mix(rockBase, mix(rockBase, terraceTint, 0.58), flatMask * (1.0 - snow) * (1.0 - outWet));

    vec3 shadedDetail = mix(rockBase * (0.46 + detail * 1.38), detail * 0.88, 0.34);
    // Dark wet shoreline cobbles at water-line fringe (softer at high alpine spring rim)
    vec3 wetCobble = mix(shadedDetail * mix(0.80, 0.90, springEase), vec3(0.075, 0.075, 0.072), 0.45 * (1.0 - 0.65 * springEase));
    shadedDetail = mix(shadedDetail, wetCobble, outWet);
    shadedDetail *= 1.0 - 0.42 * soaked;
    // Gully cavity, strata-crack & micro-crevice darkening (kept gentle enough to preserve coastal cliff detail)
    float crevice = smoothstep(0.55, 0.22, detail.r) * 0.22;
    float rockCrackShade = mix(1.0, mix(0.74, 1.0, strataCrack), cliffFace * (1.0 - effSnow));
    shadedDetail *= rockCrackShade * clamp(1.0 - gully * 0.28 - crevice * (1.0 - effSnow), 0.58, 1.0);

    // Force triplanar rock/albedo strength >= 0.88 on cliff faces (wn.y < 0.80) so cliffs never turn flat grey
    float baseDMix = mix(0.64, 1.0, microFade) * macroFade * (1.0 - effSnow * 0.78);
    float dMix = max(baseDMix, cliffFace * 0.88 * macroFade);
    outCol = mix(rockBase, shadedDetail, dMix);

    // Raised tangent-plane normal relief: 1.10 near -> 0.74 far; >= 0.92 on steep cliff faces
    float baseNormGain = mix(0.74, 1.10, microFade) * macroFade * (1.0 - effSnow * 0.52);
    float normGain = max(baseNormGain, cliffFace * 0.92 * macroFade);
    vec3 upRef = abs(wn.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
    vec3 tX = normalize(cross(upRef, wn));
    vec3 tY = cross(wn, tX);
    vec2 nXY = pbrMix.xy * 2.0 - 1.0;
    outNormWorld = (tX * nXY.x + tY * nXY.y) * normGain;

    // Wet matte stone/sand roughness >= 0.46 (never mirror-gloss 0.18).
    float baseRough = clamp(pbrMix.z, 0.46, 0.98);
    outRough = mix(0.92, baseRough, max(mix(0.62, 1.0, microFade), cliffFace * 0.88) * macroFade);
    outRough = max(0.46, mix(outRough, 0.48, outWet * 0.72));
    outRough = mix(outRough, 0.30, soaked * 0.85);
    // Foam that the last wave pushed up, on the same line where the water ends
    if (above < 0.35 && above > -0.25) {
      float lap = above - 0.05 - 0.045 * sin(uTide * 1.15 + p.x * 0.33 + p.z * 0.27) - (nMeadow - 0.5) * 0.16;
      float foam = (1.0 - smoothstep(0.02, 0.09, abs(lap))) * smoothstep(0.34, 0.62, noiseAt(p.xz * 0.9).g) * (1.0 - springEase);
      outCol = mix(outCol, vec3(0.62, 0.66, 0.67), foam * 0.75);
    }
  }
`;

export function textureTerrain(material: MeshStandardMaterial, invalidate: () => void): { ground?: Texture; pbr?: Texture } {
  const atlas = loadAtlas("/media/river-ground.jpg", SRGBColorSpace, 4, invalidate);
  const pbrAtlas = loadAtlas("/media/river-ground-pbr.webp", NoColorSpace, 1, invalidate);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundAtlas = { value: atlas };
    shader.uniforms.uGroundPbrAtlas = { value: pbrAtlas };
    shader.uniforms.uNoise = noise.uNoise;
    shader.uniforms.uTide = tide;
    shader.vertexShader =
      "attribute vec4 aBiome; varying vec3 vSoilPoint; varying vec4 vBiome; varying vec3 vWorldNormal;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         vSoilPoint = position;
         vBiome = aBiome;
         vWorldNormal = normalize(normal);`,
      );
    shader.fragmentShader =
      groundGLSL +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
           vec3 gNormWorld;
           float gRough;
           float gWet;
           evalGround(diffuseColor.rgb, vSoilPoint, vBiome.xyz, vWorldNormal, diffuseColor.rgb, gNormWorld, gRough, gWet);`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
           roughnessFactor = clamp(gRough, 0.46, 1.0);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
           normal = normalize(normal + (viewMatrix * vec4(gNormWorld, 0.0)).xyz);`,
        )
        .replace(
          "#include <fog_fragment>",
          `#ifdef USE_FOG
           float fogDist = max(0.0, vFogDepth - fogNear * 0.45);
           float fogSpan = max(1.0, fogFar - fogNear * 0.45);
           float hDensity = mix(0.60, 1.16, exp(-max(0.0, vSoilPoint.y - cameraPosition.y + 18.0) * 0.012));
           float fogFactor = clamp(1.0 - exp(-pow(fogDist / (fogSpan * 0.72), 1.35) * hDensity), 0.0, 1.0);
           fogFactor *= smoothstep(fogNear * 0.35, fogNear * 1.1, vFogDepth);
           vec3 aerialCol = fogColor;
           #if NUM_DIR_LIGHTS > 0
             float sunCos = max(dot(normalize(-vViewPosition), directionalLights[0].direction), 0.0);
             float mie = pow(sunCos, 6.0) * 0.22 + pow(sunCos, 32.0) * 0.16;
             vec3 sunTint = directionalLights[0].color / (1.0 + directionalLights[0].color);
             aerialCol += sunTint * mie * 0.18;
           #endif
           gl_FragColor.rgb = mix(gl_FragColor.rgb, aerialCol, fogFactor);
           #endif`,
        );
  };
  material.needsUpdate = true;
  return { ground: atlas, pbr: pbrAtlas };
}
