// Forests, orchards and ground cover: where they grow, and what each species looks like from
// near and from far. flora.ts draws them.

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Texture,
} from "three";
import { plant, planted, type Batch, type FloraKey, type Planting, type Species, type Step } from "./flora";
import { terrainZones } from "./river";
import { createScanMaterial, scanGeometry } from "./scanPack";
import type { Quality } from "./terrain";
import { createConiferMaterial, coniferGeometry } from "./conifers";
import { syncZonesToWasm, wasmScatter } from "./wasmAssets";

// Matches 1:1 with Cycles orthographic tree renders in public/media/river-silhouettes.webp
const SILHOUETTES: Record<string, { ortho: number; u0: number; v0: number; scale: number }> = {
  pines: { ortho: 12.4, u0: 0, v0: 0.5, scale: 1 },
  araucaria: { ortho: 12.7, u0: 0.5, v0: 0.5, scale: 1 },
  poplar: { ortho: 14.69, u0: 0, v0: 0, scale: 1 },
  leafy: { ortho: 10.81, u0: 0.5, v0: 0, scale: 1 },
  peumo: { ortho: 10.81, u0: 0.5, v0: 0, scale: 0.88 },
};

function crossedTreeGeometry(key: string): BufferGeometry {
  const spec = SILHOUETTES[key] ?? SILHOUETTES.leafy;
  const s = spec.ortho * spec.scale;
  const hw = s * 0.5;
  const y0 = -0.065 * s;
  const y1 = 0.935 * s;
  const pad = 0.002;
  const ua = spec.u0 + pad;
  const ub = spec.u0 + 0.5 - pad;
  const va = spec.v0 + pad;
  const vb = spec.v0 + 0.5 - pad;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  // 4-plane radial star (45 deg spacing) with gentle top taper and NO horizontal cap slice
  for (let p = 0; p < 4; p++) {
    const a = (p * Math.PI) / 4;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const nx = cx * 0.42;
    const nz = cz * 0.42;
    const base = pos.length / 3;
    for (const [sx, y, u, v, taper] of [
      [-1, y0, ua, va, 1.0],
      [1, y0, ub, va, 1.0],
      [1, y1, ub, vb, 0.92],
      [-1, y1, ua, vb, 0.92],
    ]) {
      pos.push(cx * hw * sx * taper, y, cz * hw * sx * taper);
      const len = Math.hypot(nx * sx, 0.82, nz * sx);
      norm.push((nx * sx) / len, 0.82 / len, (nz * sx) / len);
      uv.push(u, v);
      col.push(1, 1, 1);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  geo.setIndex(idx);
  return geo;
}

export function paint(geo: BufferGeometry, hex: string) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new BufferAttribute(arr, 3));
  if (g.attributes.uv) g.deleteAttribute("uv");
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

export function rockGeometry() {
  return scanGeometry("rocks_far");
}

export const breeze = { value: 0 };

/** A soft dark disc under each plant. The fragment shader fades it, so four triangles do. */
function shadeGeometry(): BufferGeometry {
  const r = 1 / Math.cos(Math.PI / 6);
  const pos = Array.from({ length: 6 }, (_, i) => [r * Math.cos((i * Math.PI) / 3), 0, -r * Math.sin((i * Math.PI) / 3)]).flat();
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]);
  return g;
}

export function scatter(quality: Quality, sMin: number, sMax: number): Planting {
  syncZonesToWasm(terrainZones());
  // Two shapes of each conifer, dealt out so that neighbours differ.
  return wasmScatter(quality, sMin, sMax).flatMap(({ key, poses, colors }): Planting => {
    if (key !== "pines" && key !== "araucaria") return [{ key, poses, colors }];
    const half = (odd: number) => {
      const pick = (from: Float32Array, size: number) =>
        from.filter((_, i) => ((Math.floor(i / size) * 7 + Math.floor(i / size / 3)) & 1) === odd);
      return { poses: pick(poses, 16), colors: pick(colors, 3) };
    };
    return [{ key, ...half(0) }, { key: `${key}_b` as const, ...half(1) }];
  });
}

interface ForestMaterials {
  solid: MeshStandardMaterial;
  cliff: MeshStandardMaterial;
  moving: MeshStandardMaterial;
  canopy: MeshStandardMaterial;
  card: MeshStandardMaterial;
  shade: MeshBasicMaterial;
  tree: MeshStandardMaterial;
}
let forest: ForestMaterials | undefined;

/** One set for the whole river. Each stretch used to carry its own five copies. */
export function forestMaterials(silhouettes?: Texture): ForestMaterials {
  if (forest) return forest;
  const solid = createScanMaterial({ kind: "solid", planted: true, roughness: 0.88, tintWeight: 0.24, normalScale: 0.85 });
  const cliff = createScanMaterial({ kind: "solid", planted: true, roughness: 0.94, tintWeight: 0.72, normalScale: 0.95 });
  const moving = createScanMaterial({
    kind: "foliage",
    planted: true,
    wind: breeze,
    roughness: 0.86,
    tintWeight: 0.28,
    alphaTest: 0.24,
    normalScale: 0.60,
  });
  const canopy = createScanMaterial({
    kind: "canopy",
    planted: true,
    wind: breeze,
    roughness: 0.86,
    tintWeight: 0.30,
    alphaTest: 0.16,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });

  const card = new MeshStandardMaterial({
    color: new Color(0xffffff),
    vertexColors: true,
    map: silhouettes ?? null,
    side: DoubleSide,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.20,
    alphaTest: 0.24,
    alphaToCoverage: false,
    emissive: new Color(0x000000),
    emissiveIntensity: 0,
  });
  card.customProgramCacheKey = () => "tree-card";
  card.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = breeze;
    shader.vertexShader =
      "uniform float uWind;\nvarying float vLocalY;\nvarying vec3 vViewCrownDir;\n" +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
           vLocalY = clamp((uv.y - floor(uv.y * 2.0) * 0.5 - 0.002) / 0.496, 0.0, 1.0);
           #ifdef USE_INSTANCING
             float phase = instanceMatrix[3].x * 0.14 + instanceMatrix[3].z * 0.06;
             float gust = sin(phase + uWind * 1.7) - sin(phase);
             transformed.x += gust * max(0.0, position.y - 0.7) * 0.017;
             transformed.z += gust * min(1.0, max(0.0, position.y - 0.66)) * 0.054;
           #endif`,
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
           vec3 crownLocal = normalize(vec3(position.x, max(0.35, position.y * 0.40 + 1.4), position.z));
           #ifdef USE_INSTANCING
             vec3 crownWorld = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * crownLocal));
           #else
             vec3 crownWorld = normalize(mat3(modelMatrix) * crownLocal);
           #endif
           vViewCrownDir = normalize((viewMatrix * vec4(crownWorld, 0.0)).xyz);`,
        )
        .replace(
          "#include <color_vertex>",
          `#include <color_vertex>
           #ifdef USE_INSTANCING_COLOR
             vec3 instCol = clamp(instanceColor.xyz, vec3(0.45), vec3(0.88));
             float instLuma = dot(instCol, vec3(0.2126, 0.7152, 0.0722));
             instCol = mix(instCol, instCol * (0.76 / max(instLuma, 0.001)), smoothstep(0.74, 0.88, instLuma));
             vColor.xyz = mix(vec3(1.0), instCol, 0.38);
           #endif`,
        );
    // Three.js normal_fragment_begin already flips DoubleSide backfaces toward camera.
    // Blend toward spherized outward crown + world-up normal with soft vertical AO, mip alpha compensation, and backlit SSS.
    shader.fragmentShader =
      "varying float vLocalY;\nvarying vec3 vViewCrownDir;\n" +
      shader.fragmentShader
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
           diffuseColor.rgb = max(diffuseColor.rgb * 1.08, vec3(0.0));
           diffuseColor.rgb *= mix(0.66, 1.0, vLocalY);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
           vec3 viewUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
           vec3 crownDome = normalize(vViewCrownDir + viewUp * 0.65);
           normal = normalize(mix(normal, crownDome, 0.72));`,
        )
        .replace(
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
    planted(shader);
  };

  const shade = new MeshBasicMaterial({
    color: 0x18211b,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  shade.customProgramCacheKey = () => "shade";
  shade.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec2 vDisc;\n" + shader.vertexShader
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vDisc = position.xz;")
      // The tint is for the plant, not for its shade.
      .replace("#include <color_vertex>", "#include <color_vertex>\n  vColor = vec4(1.0);");
    shader.fragmentShader = "varying vec2 vDisc;\n" + shader.fragmentShader
      .replace("#include <color_fragment>", "diffuseColor.a *= max(0.0, 1.0 - length(vDisc));");
    planted(shader);
  };
  return (forest = { solid, cliff, moving, canopy, card, shade, tree: createConiferMaterial(breeze) });
}

/** Call with the scene: the next one needs materials bound to its own textures. */
export function disposeForest() {
  if (forest) for (const mat of Object.values(forest)) mat.dispose();
  forest = undefined;
}

const TREES = ["leafy", "poplar", "peumo"] as const;
const CONIFERS = ["pines", "araucaria"] as const;

/** What each species looks like, by how many pixels tall it is on screen. */
export function forestSpecies(silhouettes?: Texture): Record<FloraKey, Species> {
  const { solid, cliff, moving, canopy, card, shade, tree } = forestMaterials(silhouettes);
  const steps = (material: typeof solid, ...list: [above: number, name: string][]): Step[] =>
    list.map(([above, name]) => ({ above, parts: [{ geometry: scanGeometry(name), material }] }));
  const casts = (name: string, from: number, material = solid) => ({ geometry: scanGeometry(name), material, from });
  const trees = Object.fromEntries(TREES.map((key): [FloraKey, Species] => [key, {
    steps: [
      { above: 100, parts: [
        { geometry: scanGeometry(`${key}_trunk`), material: solid },
        { geometry: scanGeometry(`${key}_canopy`), material: canopy },
      ] },
      { above: 0, parts: [{ geometry: crossedTreeGeometry(key), material: card }] },
    ],
    cast: casts(`${key}_cast`, 1),
  }])) as Record<(typeof TREES)[number], Species>;
  const conifers = Object.fromEntries(CONIFERS.flatMap((name) => (["a", "b"] as const).map((letter): [FloraKey, Species] => {
    const at = (level: number) => ({ geometry: coniferGeometry(`${name}_${letter}${level}`), material: tree });
    return [letter === "a" ? name : `${name}_b`, {
      steps: [{ above: 190, parts: [at(0)] }, { above: 76, parts: [at(1)] }, { above: 0, parts: [at(2)] }],
      cast: { ...at(2), from: 1 },
      shaded: true,
    }];
  }))) as Record<(typeof CONIFERS)[number] | "pines_b" | "araucaria_b", Species>;
  return {
    ...trees,
    ...conifers,
    rocks: { steps: steps(solid, [64, "rocks_near"], [22, "rocks_far"], [0, "rocks_tiny"]), cast: casts("rocks_tiny", 2), shaded: true },
    log: { steps: steps(solid, [80, "log_near"], [28, "log_far"], [0, "log_tiny"]), cast: casts("log_tiny", 2), shaded: true },
    shrub: { steps: steps(moving, [42, "shrub_near"], [18, "shrub_far"], [0, "shrub_tiny"]), shaded: true },
    grass: { steps: steps(moving, [38, "grass_near"], [16, "grass_far"], [0, "grass_tiny"]), shaded: true },
    rush: { steps: steps(moving, [42, "rush_near"], [18, "rush_far"], [0, "rush_tiny"]), shaded: true },
    shade: { steps: [{ above: 0, parts: [{ geometry: shadeGeometry(), material: shade }] }] },
    cliff: { steps: steps(cliff, [250, "cliff_hero"], [80, "cliff_far"], [0, "cliff_tiny"]), cast: casts("cliff_far", 2, cliff), shaded: true, mirrored: true },
    quay: { steps: steps(solid, [110, "quay_boulder"], [0, "quay_far"]), cast: casts("quay_far", 2), shaded: true, mirrored: true },
  };
}

export function buildVegetation(quality: Quality, start: number, end: number): Batch {
  return plant(scatter(quality, start, end));
}
