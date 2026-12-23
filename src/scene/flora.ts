// Everything that is planted: trees, ground cover, boulders and cliffs, about 22,600 pieces.
//
// Their poses live in one texture that never changes. Each mesh only carries the list of pieces
// it has to draw, four bytes apiece, so choosing what is in view and how detailed it is costs a
// few kilobytes instead of moving whole buffers of matrices.

import {
  BufferAttribute,
  DataTexture,
  DynamicDrawUsage,
  FloatType,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  NearestFilter,
  RGBAFormat,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Material,
  type PerspectiveCamera,
  type WebGLProgramParametersWithUniforms,
} from "three";

/** Side of the square cells that are tested against the view, in metres. */
const CELL = 24;
const ROW = 256;
const TEXELS = 4;

export const FLORA_KEYS = [
  "pines", "araucaria", "leafy", "poplar", "peumo",
  "rocks", "shrub", "log", "grass", "rush", "shade", "cliff", "quay",
  // Other shapes of the ones above
  "pines_b", "araucaria_b", "leafy_b", "poplar_b", "peumo_b", "rocks_b", "rocks_c", "chagual", "cliff_b", "headland",
] as const;
export type FloraKey = (typeof FLORA_KEYS)[number];
export type Planting = { key: FloraKey; poses: Float32Array; colors: Float32Array }[];

/** Height of each mesh at scale 1. It decides how many pixels a piece takes. */
const HEIGHT: Record<FloraKey, number> = {
  pines: 11.8, pines_b: 11.8, araucaria: 12.6, araucaria_b: 12.6, leafy: 10.1, leafy_b: 10.1,
  poplar: 13.7, poplar_b: 13.7, peumo: 8.9, peumo_b: 8.9,
  rocks: 1.55, rocks_b: 1.35, rocks_c: 1.35, shrub: 1.6, chagual: 1.5, log: 1.1, grass: 1, rush: 1.6,
  shade: 1.5, cliff: 2.6, cliff_b: 2.6, quay: 1.25, headland: 26,
};
/** Taller than this is a tree, and there can be thousands of one in view. */
const TREE = 8;

export interface Batch {
  /** pose rows, tint and height of each piece: 16 floats */
  texels: Float32Array;
  /** x, y, z, radius, species, first piece, pieces, tallest */
  cells: Float32Array;
}

/** Sorts a stretch into cells. Pure, so it can run in the worker. */
export function plant(planting: Planting): Batch {
  const total = planting.reduce((n, g) => n + g.poses.length / 16, 0);
  const texels = new Float32Array(total * 16);
  const cells: number[] = [];
  let at = 0;
  for (const { key, poses, colors } of planting) {
    const species = FLORA_KEYS.indexOf(key);
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < poses.length / 16; i++) {
      const name = `${Math.floor(poses[i * 16 + 12] / CELL)} ${Math.floor(poses[i * 16 + 14] / CELL)}`;
      const list = buckets.get(name);
      if (list) list.push(i);
      else buckets.set(name, [i]);
    }
    for (const list of buckets.values()) {
      const first = at;
      let x = 0, y = 0, z = 0, tallest = 0;
      for (const i of list) {
        const p = i * 16, o = at++ * 16;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) texels[o + r * 4 + c] = poses[p + c * 4 + r];
        texels.set(colors.subarray(i * 3, i * 3 + 3), o + 12);
        const height = HEIGHT[key] * Math.hypot(poses[p + 4], poses[p + 5], poses[p + 6]);
        texels[o + 15] = height;
        tallest = Math.max(tallest, height);
        x += poses[p + 12] / list.length;
        y += poses[p + 13] / list.length;
        z += poses[p + 14] / list.length;
      }
      let radius = 0;
      for (let k = first; k < at; k++) {
        const o = k * 16;
        radius = Math.max(radius, Math.hypot(texels[o + 3] - x, texels[o + 7] - y, texels[o + 11] - z) + texels[o + 15] * 1.1);
      }
      cells.push(x, y, z, radius, species, first, at - first, tallest);
    }
  }
  return { texels, cells: new Float32Array(cells) };
}

const uniforms = {
  uFlora: { value: null as DataTexture | null },
  uEye: { value: new Vector3() },
  /** Metres at which a piece one metre tall disappears. */
  uReach: { value: 100 },
};

const HEAD = /* glsl */ `
  #define USE_INSTANCING
  #define USE_INSTANCING_COLOR
  uniform highp sampler2D uFlora;
  uniform vec3 uEye;
  uniform float uReach;
  attribute float aPiece;
  mat4 instanceMatrix;
  vec3 instanceColor;
  float floraSize;
  void readFlora() {
    int i = int(aPiece + 0.5);
    ivec2 at = ivec2((i % ${ROW}) * ${TEXELS}, i / ${ROW});
    vec4 a = texelFetch(uFlora, at, 0);
    vec4 b = texelFetch(uFlora, at + ivec2(1, 0), 0);
    vec4 c = texelFetch(uFlora, at + ivec2(2, 0), 0);
    vec4 d = texelFetch(uFlora, at + ivec2(3, 0), 0);
    instanceMatrix = mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
    instanceColor = d.rgb;
    // Shrinks into the ground before it is dropped, so nothing pops out of view.
    floraSize = 1.0 - smoothstep(0.78, 1.0, distance(vec3(a.w, b.w, c.w), uEye) / max(0.01, d.a * uReach));
  }
`;

/** Makes a material read its poses from the shared texture. Call it last in onBeforeCompile. */
export function planted(shader: WebGLProgramParametersWithUniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = HEAD + shader.vertexShader
    .replace("void main() {", "void main() {\n  readFlora();")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\n  transformed *= floraSize;");
}

type Part = { geometry: BufferGeometry; material: Material };
/**
 * The parts to draw while a piece is taller than `above` pixels. First match wins. With `as`, it
 * goes with the pieces of that species: from far away two shapes of one tree are the same.
 */
export type Step = { above: number; parts: Part[]; as?: FloraKey };
export interface Species {
  steps: Step[];
  /** Drawn in the shadow pass from this quality level up. */
  cast?: { geometry: BufferGeometry; material: Material; from: number; as?: FloraKey };
  mirrored?: boolean;
  shaded?: boolean;
}

/** The pieces one or more meshes have to draw. */
class List {
  readonly pieces: InstancedBufferAttribute;
  readonly meshes: Mesh<InstancedBufferGeometry>[] = [];
  private parts: BufferGeometry[] = [];
  count = 0;
  private lo = Infinity;
  private hi = -1;

  constructor(capacity: number) {
    this.pieces = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.pieces.setUsage(DynamicDrawUsage);
  }

  add(part: Part): Mesh<InstancedBufferGeometry> {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("aPiece", this.pieces);
    geometry.instanceCount = 0;
    this.parts.push(part.geometry);
    const mesh = new Mesh(geometry, part.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.meshes.push(mesh);
    this.dress();
    return mesh;
  }

  /** Takes the shape from its model, now or when a late one arrives. */
  dress() {
    this.meshes.forEach(({ geometry }, i) => {
      geometry.index = this.parts[i].index;
      for (const [name, a] of Object.entries(this.parts[i].attributes)) geometry.setAttribute(name, a as BufferAttribute);
    });
  }

  push(piece: number) {
    const { array } = this.pieces;
    if (this.count >= array.length) return;
    if (array[this.count] !== piece) {
      array[this.count] = piece;
      if (this.count < this.lo) this.lo = this.count;
      this.hi = this.count;
    }
    this.count++;
  }

  /** Only what changed travels to the GPU. */
  flush() {
    if (this.hi < 0) return;
    this.pieces.clearUpdateRanges();
    this.pieces.addUpdateRange(this.lo, this.hi - this.lo + 1);
    this.pieces.needsUpdate = true;
    this.lo = Infinity;
    this.hi = -1;
  }
}

/** Pixels below which a piece is dropped, by quality level. */
const CUT = [14, 9, 8, 6];
/** Detail steps start this much earlier or later than at level 2. */
const EAGER = [1.7, 1.15, 1, 0.78];
const LONGEST = 1500;

export class Flora {
  readonly group = new Group();
  pieces = 0;
  private data = new Float32Array(0);
  private texture?: DataTexture;
  private cells: Float32Array[] = [];
  private lists: List[][] = [];
  private casts: (List | undefined)[] = [];
  private level = new Uint8Array(0);
  private frustum = new Frustum();
  private view = new Matrix4();
  private sphere = new Sphere();
  private eye = new Vector3(Infinity, 0, 0);
  private aim = new Vector3();
  private seen: { d: number; batch: number; cell: number }[] = [];
  private stale = true;
  private tier = -1;
  private height = 0;

  constructor(private species: Record<FloraKey, Species>, capacity: number, shadows: boolean) {
    this.group.name = "flora";
    this.reserve(capacity);
    const materials: Material[] = [];
    FLORA_KEYS.forEach((key, k) => {
      const { steps, cast, mirrored, shaded } = species[key];
      this.lists[k] = steps.map(({ parts, as }, n) => {
        if (as) return this.lists[FLORA_KEYS.indexOf(as)][n];
        const list = new List(HEIGHT[key] > TREE || n === steps.length - 1 ? 3072 : 1024);
        for (const part of parts) {
          const mesh = list.add(part);
          mesh.name = `${key}:${n}`;
          mesh.receiveShadow = shaded ?? false;
          // Grouped by material, so that the GPU changes shaders a handful of times.
          let order = materials.indexOf(part.material);
          if (order < 0) order = materials.push(part.material) - 1;
          mesh.renderOrder = order - 20;
          if (mirrored) mesh.layers.enable(1);
          this.group.add(mesh);
        }
        return list;
      });
      if (!cast || !shadows) return;
      if (cast.as) {
        this.casts[k] = this.casts[FLORA_KEYS.indexOf(cast.as)];
        return;
      }
      const list = new List(512);
      const mesh = list.add(cast);
      mesh.name = `${key}:cast`;
      mesh.castShadow = true;
      mesh.customDepthMaterial = depthMaterial();
      // It belongs to the shadow pass alone, which picks its own pieces: a tree behind the
      // camera still throws its shadow into view.
      mesh.onBeforeShadow = () => { mesh.geometry.instanceCount = list.count; };
      mesh.onAfterShadow = () => { mesh.geometry.instanceCount = 0; };
      this.casts[k] = list;
      this.group.add(mesh);
    });
  }

  /** The model of this species has just arrived. */
  dress(key: FloraKey) {
    const k = FLORA_KEYS.indexOf(key);
    for (const list of this.lists[k]) list.dress();
    this.casts[k]?.dress();
  }

  private reserve(pieces: number) {
    const rows = Math.ceil(pieces / ROW);
    const data = new Float32Array(rows * ROW * TEXELS * 4);
    data.set(this.data);
    this.data = data;
    const level = new Uint8Array(rows * ROW);
    level.set(this.level);
    this.level = level;
    this.texture?.dispose();
    this.texture = new DataTexture(data, ROW * TEXELS, rows, RGBAFormat, FloatType);
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.texture.needsUpdate = true;
    uniforms.uFlora.value = this.texture;
  }

  add({ texels, cells }: Batch) {
    const count = texels.length / 16;
    if ((this.pieces + count) * 16 > this.data.length) this.reserve((this.pieces + count) * 1.5);
    this.data.set(texels, this.pieces * 16);
    const own = cells.slice();
    for (let c = 5; c < own.length; c += 8) own[c] += this.pieces;
    this.cells.push(own);
    const row = ROW * TEXELS * 4;
    for (let r = Math.floor((this.pieces * 16) / row); r <= Math.floor(((this.pieces + count) * 16 - 1) / row); r++) {
      this.texture!.addUpdateRange(r * row, row);
    }
    this.texture!.needsUpdate = true;
    this.pieces += count;
    this.stale = true;
  }

  /** Picks what is in view and how detailed it is. Does nothing until the view changes. */
  update(camera: PerspectiveCamera, height: number, tier: number) {
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.sphere.center);
    if (!this.stale && tier === this.tier && height === this.height
      && this.eye.distanceToSquared(camera.position) < 0.16 && this.aim.dot(this.sphere.center) > 0.99996) return;
    this.stale = false;
    this.tier = tier;
    this.height = height;
    this.eye.copy(camera.position);
    this.aim.copy(this.sphere.center);
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // pixels taken by one metre at one metre
    const focal = height / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const reach = focal / CUT[tier];
    uniforms.uEye.value.copy(this.eye);
    uniforms.uReach.value = reach;

    for (const lists of this.lists) for (const list of lists) list.count = 0;
    const { eye, sphere, data, level, seen } = this;
    let found = 0;
    for (let b = 0; b < this.cells.length; b++) {
      const cells = this.cells[b];
      for (let c = 0; c < cells.length; c += 8) {
        const d = Math.hypot(cells[c] - eye.x, cells[c + 1] - eye.y, cells[c + 2] - eye.z);
        if (d - cells[c + 3] > Math.min(LONGEST, cells[c + 7] * reach)) continue;
        sphere.center.set(cells[c], cells[c + 1], cells[c + 2]);
        // The slack covers what the camera may move before the next pass.
        sphere.radius = cells[c + 3] + 0.5 + d * 0.01;
        if (!this.frustum.intersectsSphere(sphere)) continue;
        const slot = (seen[found++] ??= { d: 0, batch: 0, cell: 0 });
        slot.d = d;
        slot.batch = b;
        slot.cell = c;
      }
    }
    // Near first, so that what is behind fails the depth test.
    for (let i = found; i < seen.length; i++) seen[i].d = Infinity;
    seen.sort((a, b) => a.d - b.d);
    for (let n = 0; n < found; n++) {
      const cells = this.cells[seen[n].batch], c = seen[n].cell;
      const k = cells[c + 4], first = cells[c + 5], last = first + cells[c + 6];
      const { steps } = this.species[FLORA_KEYS[k]];
      const near = seen[n].d < 110;
      for (let i = first; i < last; i++) {
        const o = i * 16, size = data[o + 15];
        const x = data[o + 3], y = data[o + 7], z = data[o + 11];
        const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
        if (d > size * reach) continue;
        if (near) {
          sphere.center.set(x, y + size * 0.5, z);
          sphere.radius = size * 0.95 + 0.5 + d * 0.01;
          if (!this.frustum.intersectsSphere(sphere)) continue;
        }
        const px = (size * focal) / Math.max(d, 0.5) / EAGER[tier];
        // Once at a level, it takes an extra 8 % to leave it.
        let step = level[i];
        if (step >= steps.length || px < steps[step].above * 0.92 || (step > 0 && px > steps[step - 1].above * 1.08)) {
          step = 0;
          while (px < steps[step].above) step++;
          level[i] = step;
        }
        this.lists[k][step].push(i);
      }
    }
    for (const lists of this.lists) for (const list of lists) {
      list.flush();
      for (const mesh of list.meshes) {
        mesh.geometry.instanceCount = list.count;
        mesh.visible = list.count > 0;
      }
    }
  }

  /** Picks the pieces for a shadow pass. The frustum is the light's. */
  cast(light: Frustum, tier: number) {
    for (const list of this.casts) if (list) list.count = 0;
    const { sphere, data } = this;
    for (const cells of this.cells) for (let c = 0; c < cells.length; c += 8) {
      const list = this.casts[cells[c + 4]];
      if (!list || tier < this.species[FLORA_KEYS[cells[c + 4]]].cast!.from) continue;
      sphere.center.set(cells[c], cells[c + 1], cells[c + 2]);
      sphere.radius = cells[c + 3];
      if (!light.intersectsSphere(sphere)) continue;
      for (let i = cells[c + 5]; i < cells[c + 5] + cells[c + 6]; i++) {
        const o = i * 16, size = data[o + 15];
        sphere.center.set(data[o + 3], data[o + 7] + size * 0.5, data[o + 11]);
        sphere.radius = size * 0.95;
        if (light.intersectsSphere(sphere)) list.push(i);
      }
    }
    for (const list of this.casts) if (list) {
      list.flush();
      for (const mesh of list.meshes) mesh.visible = list.count > 0;
    }
  }

  invalidate() {
    this.stale = true;
  }

  dispose() {
    this.texture?.dispose();
    uniforms.uFlora.value = null;
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      mesh.geometry?.dispose();
      mesh.customDepthMaterial?.dispose();
    });
  }
}

function depthMaterial() {
  const material = new MeshDepthMaterial();
  material.customProgramCacheKey = () => "flora-depth";
  material.onBeforeCompile = planted;
  return material;
}
