// The ground: a mesh that follows the river, built in chunks so the GPU only draws what is near.

import {
  BufferGeometry,
  BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from "three";
import { S_MIN, terrainZones } from "./river";
import { syncZonesToWasm, wasmTerrainChunk } from "./wasmAssets";

export const TERRAIN_END = 3010;

export type Quality = "high" | "low";

export function terrainJobs(material: MeshStandardMaterial, quality: Quality) {
  syncZonesToWasm(terrainZones());
  const jobs: { s: number; build: () => Mesh }[] = [];
  const stepS = quality === "low" ? 3.1 : 1.86;
  const rowsTotal = Math.ceil((TERRAIN_END - S_MIN) / stepS) + 1;
  const rowsPerChunk = Math.round(260 / stepS);

  for (let r0 = 0; r0 < rowsTotal - 1; r0 += rowsPerChunk) {
    const r1 = Math.min(rowsTotal - 1, r0 + rowsPerChunk);
    const s = S_MIN + (r0 + r1) * stepS / 2;
    jobs.push({ s, build: () => chunk(r0, r1, s) });
  }
  return jobs;

  function chunk(r0: number, r1: number, center: number) {
    const { position, color, normal, index, biome } = wasmTerrainChunk(quality, r0, r1);
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(position, 3));
    geo.setAttribute("color", new BufferAttribute(color, 3));
    geo.setIndex(new BufferAttribute(index, 1));
    geo.setAttribute("normal", new BufferAttribute(normal, 3));
    geo.setAttribute("aBiome", new BufferAttribute(biome, 3));
    geo.computeBoundingSphere();
    const mesh = new Mesh(geo, material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.userData.s = center;
    return mesh;
  }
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
  varying vec3 vBiome;
  varying vec3 vWorldNormal;
  float groundHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float groundNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), u.x),
      mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float groundFbm(vec2 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      s += a * groundNoise(p);
      p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.05;
      a *= 0.5;
    }
    return s;
  }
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
    vec3 weight = pow(abs(wn), vec3(4.0));
    weight /= max(dot(weight, vec3(1.0)), 1e-6);

    // Enrich flat village terraces & break up hillside shading bands with multi-scale FBM.
    float flatMask = smoothstep(0.84, 0.97, wn.y) * (1.0 - smoothstep(0.15, 0.55, biome.y));
    float slopeMask = smoothstep(0.08, 0.45, 1.0 - wn.y);
    float nTerrace = groundFbm(p.xz * 0.068 + vec2(3.7, -2.1));
    float nMeadow = groundFbm(p.xz * 0.19 - vec2(5.4, 8.2));
    float nSlope = groundFbm(mat2(0.707, -0.707, 0.707, 0.707) * p.xz * 0.026 + vec2(11.3, 4.7));
    float nStrata = groundFbm(vec2(p.x * 0.052 + p.y * 0.014, p.z * 0.052 - p.y * 0.012));

    float bX = clamp(biome.x * mix(1.0, 0.35 + 0.72 * smoothstep(0.32, 0.72, nTerrace), flatMask)
      - flatMask * 0.24 * smoothstep(0.46, 0.76, nMeadow), 0.0, 1.0);
    float bZ = clamp(mix(biome.z, smoothstep(0.28, 0.76, nMeadow), 0.48 * flatMask)
      + slopeMask * (nSlope - 0.48) * 0.65, 0.0, 1.0);

    // Steep snow-peak crag breakthrough (worldNormal.y < 0.76) reveals dark Andean cliff rock.
    float snow = smoothstep(0.42, 0.78, base.b);
    float steepRock = 1.0 - smoothstep(0.58, 0.78, wn.y);
    float rockBreak = snow * steepRock;
    float effSnow = snow * (1.0 - steepRock);
    float bY = clamp(max(biome.y + slopeMask * (nStrata - 0.56) * 0.42, rockBreak), 0.0, 1.0);

    float floorW = 1.0 - bX;
    float turfW = floorW * (1.0 - bY) * (1.0 - bZ);
    float loamW = floorW * (1.0 - bY) * bZ;
    float cliffW = floorW * bY;
    float gravelW = bX;

    float dist = length(p - cameraPosition);
    float microFade = 1.0 - smoothstep(40.0, 240.0, dist);
    float macroFade = 1.0 - smoothstep(950.0, 1450.0, dist);

    // Gated Micro Megascans detail (0..240 m)
    vec3 detailMicro = vec3(0.0);
    vec3 pbrMicro = vec3(0.5, 0.5, 0.9);
    if (microFade > 0.01) {
      vec3 accA = vec3(0.0);
      vec3 accP = vec3(0.0);
      float wSum = 0.0;
      if (turfW > 0.01) {
        vec2 uv = q * 0.22;
        accA += groundSampleGrad(uGroundAtlas, uv, qdx * 0.22, qdy * 0.22, vec2(0.0, 1.0)) * turfW;
        accP += groundSampleGrad(uGroundPbrAtlas, uv, qdx * 0.22, qdy * 0.22, vec2(0.0, 1.0)) * turfW;
        wSum += turfW;
      }
      if (loamW > 0.01) {
        mat2 mLoam = mat2(0.87, 0.5, -0.5, 0.87) * 0.29;
        vec2 uv = mLoam * q;
        vec2 dux = mLoam * qdx;
        vec2 duy = mLoam * qdy;
        accA += groundSampleGrad(uGroundAtlas, uv, dux, duy, vec2(1.0, 0.0)) * loamW;
        accP += groundSampleGrad(uGroundPbrAtlas, uv, dux, duy, vec2(1.0, 0.0)) * loamW;
        wSum += loamW;
      }
      if (cliffW > 0.01) {
        vec3 cA = vec3(0.0);
        vec3 cP = vec3(0.0);
        float cw = 0.0;
        if (weight.x > 0.04) {
          cA += groundSampleGrad(uGroundAtlas, p.zy * 0.118 + drift * 0.12, pdx.zy * 0.118, pdy.zy * 0.118, vec2(1.0, 1.0)) * weight.x;
          cP += groundSampleGrad(uGroundPbrAtlas, p.zy * 0.118 + drift * 0.12, pdx.zy * 0.118, pdy.zy * 0.118, vec2(1.0, 1.0)) * weight.x;
          cw += weight.x;
        }
        if (weight.y > 0.04) {
          cA += groundSampleGrad(uGroundAtlas, p.xz * 0.126 + drift * 0.08, pdx.xz * 0.126, pdy.xz * 0.126, vec2(1.0, 1.0)) * weight.y;
          cP += groundSampleGrad(uGroundPbrAtlas, p.xz * 0.126 + drift * 0.08, pdx.xz * 0.126, pdy.xz * 0.126, vec2(1.0, 1.0)) * weight.y;
          cw += weight.y;
        }
        if (weight.z > 0.04) {
          cA += groundSampleGrad(uGroundAtlas, p.xy * 0.111 + drift * 0.16, pdx.xy * 0.111, pdy.xy * 0.111, vec2(1.0, 1.0)) * weight.z;
          cP += groundSampleGrad(uGroundPbrAtlas, p.xy * 0.111 + drift * 0.16, pdx.xy * 0.111, pdy.xy * 0.111, vec2(1.0, 1.0)) * weight.z;
          cw += weight.z;
        }
        float invCw = 1.0 / max(cw, 1e-4);
        accA += (cA * invCw) * cliffW;
        accP += (cP * invCw) * cliffW;
        wSum += cliffW;
      }
      if (gravelW > 0.01) {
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
    if (macroFade > 0.01) {
      mat2 mMacro = mat2(0.80, -0.60, 0.60, 0.80) * 0.034;
      vec2 qMacro = mMacro * q;
      vec2 dmx = mMacro * qdx;
      vec2 dmy = mMacro * qdy;
      vec3 accA = vec3(0.0);
      vec3 accP = vec3(0.0);
      float wSum = 0.0;
      if (turfW > 0.01) {
        accA += groundSampleGrad(uGroundAtlas, qMacro, dmx, dmy, vec2(0.0, 1.0)) * turfW;
        accP += groundSampleGrad(uGroundPbrAtlas, qMacro, dmx, dmy, vec2(0.0, 1.0)) * turfW;
        wSum += turfW;
      }
      if (loamW > 0.01) {
        mat2 mLoamM = mat2(0.55, 0.835, -0.835, 0.55) * 0.034;
        vec2 uv = mLoamM * q;
        vec2 dux = mLoamM * qdx;
        vec2 duy = mLoamM * qdy;
        accA += groundSampleGrad(uGroundAtlas, uv, dux, duy, vec2(1.0, 0.0)) * loamW;
        accP += groundSampleGrad(uGroundPbrAtlas, uv, dux, duy, vec2(1.0, 0.0)) * loamW;
        wSum += loamW;
      }
      if (cliffW > 0.01) {
        vec3 cA = vec3(0.0);
        vec3 cP = vec3(0.0);
        float cw = 0.0;
        if (weight.x > 0.04) {
          vec2 uv = vec2(p.z * 0.034 + p.y * 0.011, p.y * 0.044) + drift * 0.05;
          vec2 dux = vec2(pdx.z * 0.034 + pdx.y * 0.011, pdx.y * 0.044);
          vec2 duy = vec2(pdy.z * 0.034 + pdy.y * 0.011, pdy.y * 0.044);
          cA += groundSampleGrad(uGroundAtlas, uv, dux, duy, vec2(1.0, 1.0)) * weight.x;
          cP += groundSampleGrad(uGroundPbrAtlas, uv, dux, duy, vec2(1.0, 1.0)) * weight.x;
          cw += weight.x;
        }
        if (weight.y > 0.04) {
          vec2 uv = qMacro * 0.94;
          cA += groundSampleGrad(uGroundAtlas, uv, dmx * 0.94, dmy * 0.94, vec2(1.0, 1.0)) * weight.y;
          cP += groundSampleGrad(uGroundPbrAtlas, uv, dmx * 0.94, dmy * 0.94, vec2(1.0, 1.0)) * weight.y;
          cw += weight.y;
        }
        if (weight.z > 0.04) {
          vec2 uv = vec2(p.x * 0.034 - p.y * 0.011, p.y * 0.044) + drift * 0.05;
          vec2 dux = vec2(pdx.x * 0.034 - pdx.y * 0.011, pdx.y * 0.044);
          vec2 duy = vec2(pdy.x * 0.034 - pdy.y * 0.011, pdy.y * 0.044);
          cA += groundSampleGrad(uGroundAtlas, uv, dux, duy, vec2(1.0, 1.0)) * weight.z;
          cP += groundSampleGrad(uGroundPbrAtlas, uv, dux, duy, vec2(1.0, 1.0)) * weight.z;
          cw += weight.z;
        }
        float invCw = 1.0 / max(cw, 1e-4);
        accA += (cA * invCw) * cliffW;
        accP += (cP * invCw) * cliffW;
        wSum += cliffW;
      }
      if (gravelW > 0.01) {
        vec2 uv = qMacro * 1.18;
        accA += groundSampleGrad(uGroundAtlas, uv, dmx * 1.18, dmy * 1.18, vec2(0.0, 0.0)) * gravelW;
        accP += groundSampleGrad(uGroundPbrAtlas, uv, dmx * 1.18, dmy * 1.18, vec2(0.0, 0.0)) * gravelW;
        wSum += gravelW;
      }
      float invW = 1.0 / max(wSum, 1e-4);
      detailMacro = accA * invW;
      pbrMacro = accP * invW;
    }

    vec3 detail = mix(detailMacro, mix(detailMacro, detailMicro, 0.74), microFade);
    vec3 pbrMix = mix(pbrMacro, mix(pbrMacro, pbrMicro, 0.76), microFade);

    // Restrict shoreline dampness strictly to immediate water-line fringe (biome.x > 0.65 & dark bank vertex attenuation).
    float luma = dot(base, vec3(0.35, 0.45, 0.2));
    float wetBand = smoothstep(0.65, 0.94, biome.x) * (1.0 - smoothstep(0.14, 0.29, luma));
    outWet = clamp(wetBand, 0.0, 1.0);

    vec3 rockBase = mix(base, vec3(0.14, 0.14, 0.16), rockBreak * 0.92);
    // Replace chartreuse-olive turf with deep Patagonian moss-emerald & subalpine heath (perturbed p.y prevents contour stripes)
    float isTurf = (1.0 - snow) * (1.0 - bX) * (1.0 - bY * 0.75);
    vec3 mossEmerald = vec3(0.055, 0.132, 0.058);
    vec3 alpineHeath = vec3(0.095, 0.118, 0.068);
    float elevMix = smoothstep(65.0, 210.0, p.y + (nSlope - 0.5) * 46.0 + (nStrata - 0.5) * 26.0);
    vec3 patagonianTurf = mix(mossEmerald, alpineHeath, clamp(smoothstep(0.26, 0.74, nSlope) * 0.58 + elevMix * 0.42, 0.0, 1.0));
    rockBase = mix(rockBase, patagonianTurf, isTurf * 0.72);
    // Patagonian slate-granite & mineral strata on alpine rock
    vec3 alpineRock = mix(vec3(0.14, 0.14, 0.16), vec3(0.21, 0.17, 0.15), smoothstep(0.32, 0.72, nStrata));
    rockBase = mix(rockBase, alpineRock, bY * (1.0 - snow) * 0.45);
    // Organic FBM mottling on hillside meadows & flat village terraces
    float hillPatch = mix(0.82, 1.14, nSlope * 0.62 + nStrata * 0.38);
    rockBase *= mix(1.0, hillPatch, slopeMask * (1.0 - snow));
    vec3 terraceTint = mix(vec3(0.11, 0.16, 0.08), vec3(0.15, 0.13, 0.10), smoothstep(0.35, 0.72, nTerrace));
    rockBase = mix(rockBase, mix(rockBase, terraceTint, 0.42), flatMask * (1.0 - snow) * (1.0 - outWet));

    vec3 shadedDetail = mix(rockBase * (0.48 + detail * 1.34), detail * 0.88, 0.32);
    // Dark wet shoreline cobbles at water-line fringe (softer at high alpine spring rim so meltwater blends cleanly)
    float springEase = smoothstep(236.0, 241.5, p.y);
    vec3 wetCobble = mix(shadedDetail * mix(0.80, 0.90, springEase), vec3(0.075, 0.075, 0.072), 0.45 * (1.0 - 0.65 * springEase));
    shadedDetail = mix(shadedDetail, wetCobble, outWet);
    // Gully cavity & micro-crevice darkening
    float crevice = smoothstep(0.55, 0.22, detail.r) * 0.20;
    shadedDetail *= clamp(1.0 - gully * 0.32 - crevice * (1.0 - effSnow), 0.52, 1.0);

    // Stronger macro contrast (62% far -> 100% near) out to 1,450 m; steep crags break cleanly through snow peaks.
    float dMix = mix(0.62, 1.0, microFade) * macroFade * (1.0 - effSnow * 0.78);
    outCol = mix(rockBase, shadedDetail, dMix);

    // Stronger tangent-plane normal relief: 1.05 near -> 0.68 far out to 1,450 m.
    float normGain = mix(0.68, 1.05, microFade) * macroFade * (1.0 - effSnow * 0.56);
    vec3 upRef = abs(wn.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
    vec3 tX = normalize(cross(upRef, wn));
    vec3 tY = cross(wn, tX);
    vec2 nXY = pbrMix.xy * 2.0 - 1.0;
    outNormWorld = (tX * nXY.x + tY * nXY.y) * normGain;

    // Wet matte stone/sand roughness >= 0.46 (never mirror-gloss 0.18).
    float baseRough = clamp(pbrMix.z, 0.46, 0.98);
    outRough = mix(0.92, baseRough, mix(0.62, 1.0, microFade) * macroFade);
    outRough = max(0.46, mix(outRough, 0.48, outWet * 0.72));
  }
`;

export function textureTerrain(material: MeshStandardMaterial, invalidate: () => void): { ground: Texture; pbr: Texture } {
  const loader = new TextureLoader();
  const atlas = loader.load("/media/river-ground.jpg", () => invalidate());
  const pbrAtlas = loader.load("/media/river-ground-pbr.webp", () => invalidate());
  if (atlas) {
    atlas.colorSpace = SRGBColorSpace;
    atlas.anisotropy = 2;
  }
  if (pbrAtlas) {
    pbrAtlas.colorSpace = NoColorSpace;
    pbrAtlas.anisotropy = 2;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundAtlas = { value: atlas };
    shader.uniforms.uGroundPbrAtlas = { value: pbrAtlas };
    shader.vertexShader =
      "attribute vec3 aBiome; varying vec3 vSoilPoint; varying vec3 vBiome; varying vec3 vWorldNormal;\n" +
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
           evalGround(diffuseColor.rgb, vSoilPoint, vBiome, vWorldNormal, diffuseColor.rgb, gNormWorld, gRough, gWet);`,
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
