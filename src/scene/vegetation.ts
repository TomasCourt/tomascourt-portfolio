// Forests, orchards and ground cover: where they grow, and what each species looks like from
// near and from far. flora.ts draws them.

import { BufferAttribute, BufferGeometry, Color, MeshBasicMaterial, type MeshStandardMaterial, type Texture } from "three";
import { plant, planted, type Batch, type FloraKey, type Planting, type Species } from "./flora";
import { createPlantMaterial, createStoneMaterial, natureGeometry } from "./nature";
import { terrainZones } from "./river";
import type { Quality } from "./terrain";
import { syncZonesToWasm, wasmScatter } from "./wasmAssets";

/** What a surface is made of, in the order the shader of the props knows them. */
const CRAFTS = ["wood", "plaster", "stone", "roof", "plain"] as const;
export type Craft = (typeof CRAFTS)[number];

/** The same rule as craft_of in cpp/src/mesh_builder.cpp. */
function craftOf(hex: string): Craft {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const high = Math.max(r, g, b), chroma = (high - Math.min(r, g, b)) / Math.max(high, 0.05);
  if (g > r + 0.02 || b > r + 0.02 || chroma > 0.74) return "plain";
  if (high < 0.22 && r - b < 0.07) return "plain";
  if (chroma < 0.2) return high > 0.74 ? "plaster" : "stone";
  return high > 0.8 && chroma < 0.34 ? "plaster" : "wood";
}

/** One colour and one material for a whole piece. */
export function paint(geo: BufferGeometry, hex: string, craft = craftOf(hex)) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b, CRAFTS.indexOf(craft) / 8], i * 4);
  g.setAttribute("color", new BufferAttribute(arr, 4));
  if (g.attributes.uv) g.deleteAttribute("uv");
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

/** A stone to merge with the props, which carry plain normals and colours. */
export function rockGeometry(): BufferGeometry {
  const from = natureGeometry("rocks_a1");
  const g = new BufferGeometry();
  const { position, normal } = from.attributes;
  g.setAttribute("position", new BufferAttribute(position.array.slice(), 3));
  const flat = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) flat.set([normal.getX(i), normal.getY(i), normal.getZ(i)], i * 3);
  g.setAttribute("normal", new BufferAttribute(flat, 3));
  g.setIndex(from.index);
  return g;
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

/** Species with more than one shape. They are dealt out so that neighbours differ. */
const SHAPES: Partial<Record<FloraKey, FloraKey[]>> = {
  pines: ["pines", "pines_b"],
  araucaria: ["araucaria", "araucaria_b"],
  leafy: ["leafy", "leafy_b"],
  poplar: ["poplar", "poplar_b"],
  peumo: ["peumo", "peumo_b"],
  rocks: ["rocks", "rocks_b", "rocks_c"],
  shrub: ["shrub", "shrub", "chagual"],
  cliff: ["cliff", "cliff_b"],
};

const TREES = new Set<FloraKey>(["pines", "araucaria", "leafy", "poplar", "peumo"]);
/** Spreads the numbers 0, 1, 2… evenly over 0 to 1, without a rhythm the eye can follow. */
const spread = (i: number, step: number) => (i * step) % 1;

export function deal(planting: Planting): Planting {
  return planting.flatMap(({ key, poses, colors }) => {
    const shapes = SHAPES[key];
    if (!shapes) return [{ key, poses, colors }];
    const tree = TREES.has(key);
    const turn = (i: number) => shapes[Math.floor(spread(i, 0.6180339887) * shapes.length * 2) % shapes.length];
    if (tree) {
      // Half of the trees are mirrored and each has its own proportions: four outlines and more
      // for every species, without another model.
      poses = poses.slice();
      for (let i = 0; i < poses.length / 16; i++) {
        if (spread(i, 0.6180339887) >= 0.5) for (let c = 0; c < 3; c++) poses[i * 16 + c] *= -1;
        const tall = 0.88 + 0.26 * spread(i, 0.7548776662);
        for (let c = 4; c < 7; c++) poses[i * 16 + c] *= tall;
      }
    }
    return [...new Set(shapes)].map((shape) => ({
      key: shape,
      poses: poses.filter((_, i) => turn(Math.floor(i / 16)) === shape),
      colors: colors.filter((_, i) => turn(Math.floor(i / 3)) === shape),
    }));
  });
}

export function scatter(quality: Quality, sMin: number, sMax: number): Planting {
  syncZonesToWasm(terrainZones());
  return deal(wasmScatter(quality, sMin, sMax));
}

interface ForestMaterials {
  plant: MeshStandardMaterial;
  stone: MeshStandardMaterial;
  shade: MeshBasicMaterial;
}
let forest: ForestMaterials | undefined;

/** One set for the whole river. */
function forestMaterials(ground?: Texture, relief?: Texture): ForestMaterials {
  if (forest) return forest;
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
  return (forest = { plant: createPlantMaterial(breeze), stone: createStoneMaterial(ground, relief), shade });
}

/** Call with the scene: the next one needs materials bound to its own textures. */
export function disposeForest() {
  if (forest) for (const mat of Object.values(forest)) mat.dispose();
  forest = undefined;
}

/** What each species looks like, by how many pixels tall it is on screen. */
export function forestSpecies(ground?: Texture, relief?: Texture): Record<FloraKey, Species> {
  const { plant: leaf, stone, shade } = forestMaterials(ground, relief);
  /** `cast` is the quality level from which it throws a shadow. */
  const model = (name: string, material: MeshStandardMaterial, cuts: number[], cast?: number, as?: FloraKey): Species => {
    const at = (level: number) => ({ geometry: natureGeometry(`${name}${level}`), material });
    return {
      steps: [...cuts, 0].map((above, level) => ({ above, parts: [at(level)], as: level > 1 ? as : undefined })),
      cast: cast === undefined ? undefined : { ...at(Math.min(2, cuts.length)), from: cast, as },
      shaded: true,
    };
  };
  const tree = [200, 84, 34];
  return {
    pines: model("pines_a", leaf, tree, 1),
    pines_b: model("pines_b", leaf, tree, 1, "pines"),
    araucaria: model("araucaria_a", leaf, tree, 1),
    araucaria_b: model("araucaria_b", leaf, tree, 1, "araucaria"),
    leafy: model("leafy_a", leaf, tree, 1),
    leafy_b: model("leafy_b", leaf, tree, 1, "leafy"),
    poplar: model("poplar_a", leaf, tree, 1),
    poplar_b: model("poplar_b", leaf, tree, 1, "poplar"),
    peumo: model("peumo_a", leaf, tree, 1),
    peumo_b: model("peumo_b", leaf, tree, 1, "peumo"),
    shrub: model("shrub_a", leaf, [42, 18]),
    chagual: model("chagual_a", leaf, [42, 18]),
    grass: model("grass_a", leaf, [38, 16]),
    rush: model("rush_a", leaf, [42, 18]),
    log: model("log_a", stone, [80, 28], 2),
    rocks: model("rocks_a", stone, [64, 22], 2),
    rocks_b: model("rocks_b", stone, [64, 22], 2, "rocks"),
    rocks_c: model("rocks_c", stone, [64, 22], 2, "rocks"),
    cliff: { ...model("cliff_a", stone, [250, 80], 2), mirrored: true },
    cliff_b: { ...model("cliff_b", stone, [250, 80], 2, "cliff"), mirrored: true },
    quay: { ...model("quay_a", stone, [110, 34], 2), mirrored: true },
    headland: { ...model("headland_a", stone, [230], 2), mirrored: true },
    shade: { steps: [{ above: 0, parts: [{ geometry: shadeGeometry(), material: shade }] }] },
  };
}

export function buildVegetation(quality: Quality, start: number, end: number): Batch {
  return plant(scatter(quality, start, end));
}
