// Forests, orchards and boulders, scattered with a fixed seed and drawn as instanced meshes,
// grouped by stretch of river so stretches out of view are culled.

import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
  type Texture,
} from "three";
import { terrainZones } from "./river";
import { createScanMaterial, scanGeometry } from "./scanPack";
import type { Quality } from "./terrain";
import {
  syncZonesToWasm,
  wasmScatter,
  type ScatterKey,
  type SpecimenKey,
} from "./wasmAssets";

const TREE_KEYS = new Set(["pines", "araucaria", "leafy", "poplar", "peumo"]);
const isTree = (key: string) => TREE_KEYS.has(key);

// Matches 1:1 with Cycles orthographic tree renders in public/media/river-silhouettes.webp
const SILHOUETTES: Record<string, { ortho: number; u0: number; v0: number; scale: number }> = {
  pines: { ortho: 12.26, u0: 0, v0: 0.5, scale: 1 },
  araucaria: { ortho: 12.51, u0: 0.5, v0: 0.5, scale: 1 },
  leafy: { ortho: 9.55, u0: 0, v0: 0, scale: 1 },
  peumo: { ortho: 9.55, u0: 0, v0: 0, scale: 0.88 },
  poplar: { ortho: 14.84, u0: 0.5, v0: 0, scale: 1 },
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
  for (let p = 0; p < 3; p++) {
    const a = (p * Math.PI) / 3;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const nx = cx * 0.42;
    const nz = cz * 0.42;
    const base = pos.length / 3;
    for (const [sx, y, u, v] of [
      [-1, y0, ua, va],
      [1, y0, ub, va],
      [1, y1, ub, vb],
      [-1, y1, ua, vb],
    ]) {
      pos.push(cx * hw * sx, y, cz * hw * sx);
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

type Key = ScatterKey;

function nearDetailGeometry(key: SpecimenKey): BufferGeometry {
  if (isTree(key)) return scanGeometry(`${key}_trunk`);
  return scanGeometry(`${key}_near`);
}

export function rockGeometry() {
  return scanGeometry("rocks_far");
}

export type Grove = { key: Key; poses: Float32Array; colors: Float32Array }[];
export const breeze = { value: 0 };

function shadeGeometry(): BufferGeometry {
  const g = new CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    col[i * 4] = 1;
    col[i * 4 + 1] = 1;
    col[i * 4 + 2] = 1;
    col[i * 4 + 3] = Math.max(0, 1 - r);
  }
  g.setAttribute("color", new BufferAttribute(col, 4));
  return g;
}

function shape(key: Key, far = false): BufferGeometry {
  if (key === "shade") return shadeGeometry();
  if (isTree(key)) return crossedTreeGeometry(key);
  return scanGeometry(`${key}_${far ? "far" : "near"}`);
}

export function scatter(quality: Quality, sMin: number, sMax: number): Grove {
  syncZonesToWasm(terrainZones());
  return wasmScatter(quality, sMin, sMax);
}

export function makeGrove(data: Grove, center: number) {
  const group = new Group();
  group.name = "vegetation";
  group.userData.s = center;
  group.userData.grove = data;

  const solid = createScanMaterial({ kind: "solid", roughness: 0.88, tintWeight: 0.24, normalScale: 0.85 });
  const moving = createScanMaterial({
    kind: "foliage",
    wind: breeze,
    roughness: 0.90,
    tintWeight: 0.30,
    alphaTest: 0.28,
    normalScale: 0.65,
  });
  const canopy = createScanMaterial({
    kind: "canopy",
    wind: breeze,
    roughness: 0.94,
    tintWeight: 0.34,
    alphaTest: 0.32,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });

  const card = new MeshStandardMaterial({
    color: new Color(0xffffff),
    vertexColors: true,
    side: DoubleSide,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.16,
    alphaTest: 0.38,
    alphaToCoverage: false,
    emissive: new Color(0x000000),
    emissiveIntensity: 0,
  });
  card.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = breeze;
    shader.vertexShader =
      "uniform float uWind;\nvarying float vLocalY;\n" +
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
          "#include <color_vertex>",
          `#include <color_vertex>
           #ifdef USE_INSTANCING_COLOR
             vColor.xyz = mix(vec3(1.0), instanceColor.xyz, 0.36);
           #endif`,
        );
    // Undo DoubleSide backface flip, blend toward spherized dome normal, apply vertical AO + backlit SSS
    shader.fragmentShader =
      "varying float vLocalY;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
           diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0001)), vec3(0.82)) * 1.22;
           diffuseColor.rgb *= mix(0.64, 1.0, vLocalY);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
           float fdir = gl_FrontFacing ? 1.0 : -1.0;
           normal *= fdir;
           vec3 viewUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
           vec3 domeBias = normalize(viewUp + normalize(vViewPosition) * 0.14);
           normal = normalize(mix(normal, domeBias, 0.36));`,
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
           reflectedLight.directSpecular *= 0.08;
           reflectedLight.indirectSpecular *= 0.08;
           #if ( NUM_DIR_LIGHTS > 0 )
             float backSss = pow(saturate(dot(geometryViewDir, -directionalLights[0].direction)), 3.0);
             reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * vec3(0.42, 0.56, 0.14) * backSss * RECIPROCAL_PI;
           #endif`,
        );
  };

  group.userData.treeMat = solid;
  group.userData.canopyMat = canopy;
  group.userData.cardMat = card;

  for (const { key, poses, colors } of data) {
    const small = ["shade", "grass", "rush", "shrub", "log"].includes(key);
    const mat =
      key === "shade"
        ? new MeshBasicMaterial({
            color: 0x18211b,
            vertexColors: true,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          })
        : key === "rocks" || key === "log"
          ? solid
          : isTree(key)
            ? card
            : moving;
    const mesh = new InstancedMesh(shape(key), mat, poses.length / 16);
    mesh.instanceMatrix.array.set(poses);
    mesh.instanceColor = new InstancedBufferAttribute(colors, 3);
    mesh.name = key;
    mesh.userData.small = small;
    mesh.userData.near = mesh.geometry;
    mesh.userData.s = center;
    mesh.computeBoundingSphere();
    group.add(mesh);
    if (key !== "shade") mesh.userData.source = { poses, colors };
  }
  return group;
}

export type ForestMaps = { leaves?: Texture; ground?: Texture; silhouettes?: Texture };

function detailSurface(g: Group, m: InstancedMesh, near: InstancedMesh, maps: ForestMaps) {
  if (isTree(m.name) && maps.leaves && !near.children.length) {
    const mat = (g.userData.canopyMat as MeshStandardMaterial) ?? (m.material as MeshStandardMaterial);
    if (mat.map !== maps.leaves) {
      mat.map = maps.leaves;
      mat.needsUpdate = true;
    }
    const fans = new InstancedMesh(scanGeometry(`${m.name}_canopy`), mat, 0);
    fans.name = "leaves";
    fans.castShadow = true;
    fans.receiveShadow = false;
    fans.boundingSphere = near.boundingSphere;
    fans.instanceMatrix = near.instanceMatrix;
    fans.instanceColor = near.instanceColor;
    near.add(fans);
  }
}

// Only repartition when the camera has moved appreciably. The broad bounding
// sphere covers both levels, including reverse travel and direct chapter jumps.
function splitNear(g: Group, m: InstancedMesh, eye: Vector3, tier: number, maps: ForestMaps) {
  const meta = m.userData;
  const { poses, colors } = meta.source as Grove[number];
  const total = poses.length / 16;
  const treeInst = isTree(m.name);
  const range = treeInst
    ? [65, 115, 165, 210][tier]
    : [46, 62, 82, 100][tier] * (meta.small ? 0.62 : m.name === "rocks" ? 0.72 : 1);
  let near: InstancedMesh | undefined = meta.detail;
  let midCount = 0;
  let nearCount = 0;
  for (let i = 0; i < total; i++) {
    const j = i * 16;
    const dist2 = (poses[j + 12] - eye.x) ** 2 + (poses[j + 13] - eye.y) ** 2 + (poses[j + 14] - eye.z) ** 2;
    const close = dist2 < range * range;
    if (close && !near) {
      const mat = isTree(m.name) ? (g.userData.treeMat as MeshStandardMaterial) : m.material;
      near = new InstancedMesh(nearDetailGeometry(m.name as SpecimenKey), mat, total);
      near.instanceColor = new InstancedBufferAttribute(new Float32Array(colors.length), 3);
      near.userData.isDetail = true;
      near.userData.s = meta.s;
      near.name = `${m.name}-close`;
      near.boundingSphere = m.boundingSphere!.clone();
      near.boundingSphere.radius += 5;
      meta.detail = near;
      g.add(near);
    }
    const dest = close ? near! : m;
    const slot = close ? nearCount++ : midCount++;
    const matrices = dest.instanceMatrix.array;
    for (let k = 0; k < 16; k++) matrices[slot * 16 + k] = poses[j + k];
    const tints = dest.instanceColor!.array;
    for (let k = 0; k < 3; k++) tints[slot * 3 + k] = colors[i * 3 + k];
  }
  m.count = midCount;
  m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true;
  if (near) {
    if (nearCount) detailSurface(g, m, near, maps);
    near.count = nearCount;
    near.visible = nearCount > 0;
    near.castShadow = treeInst ? tier >= 1 : tier >= 2;
    near.receiveShadow = !treeInst;
    if (near.children.length) {
      const fans = near.children[0] as InstancedMesh;
      fans.count = nearCount;
      fans.castShadow = tier >= 1;
      fans.receiveShadow = false;
    }
    near.instanceMatrix.needsUpdate = near.instanceColor!.needsUpdate = true;
  }
}

export function groveDetail(g: Group, s: number, tier: number, eye?: Vector3, maps: ForestMaps = {}) {
  if (maps.silhouettes && g.userData.cardMat && g.userData.cardMat.map !== maps.silhouettes) {
    g.userData.cardMat.map = maps.silhouettes;
    g.userData.cardMat.needsUpdate = true;
  }
  if (maps.leaves && g.userData.canopyMat && g.userData.canopyMat.map !== maps.leaves) {
    g.userData.canopyMat.map = maps.leaves;
    g.userData.canopyMat.needsUpdate = true;
  }
  const distance = Math.abs(s - g.userData.s);
  const last: Vector3 | undefined = g.userData.eye;
  const refresh =
    eye &&
    (distance < 540 || g.userData.wasNear) &&
    (g.userData.leaves !== maps.leaves ||
      g.userData.ground !== maps.ground ||
      g.userData.silhouettes !== maps.silhouettes ||
      !last ||
      last.distanceToSquared(eye) > 36 ||
      g.userData.tier !== tier);
  if (refresh) {
    (g.userData.eye ??= new Vector3()).copy(eye);
    g.userData.leaves = maps.leaves;
    g.userData.ground = maps.ground;
    g.userData.silhouettes = maps.silhouettes;
    g.userData.tier = tier;
    g.userData.wasNear = distance < 540;
  }
  for (const child of g.children) {
    const m = child as InstancedMesh;
    if (m.userData.isDetail) continue;
    if (refresh && m.userData.source) splitNear(g, m, eye, tier, maps);
    m.visible = m.count > 0 && (!m.userData.small || distance < 300 + tier * 50);
    m.castShadow = tier >= 2 && !m.userData.small && !isTree(m.name) && distance < 320;
    if (m.userData.small) continue;
    if (distance > 350 + tier * 85) {
      m.geometry = m.userData.far ??= shape(m.name as Key, true);
    } else m.geometry = m.userData.near;
  }
}

export function buildVegetation(quality: Quality, start: number, end: number) {
  return makeGrove(scatter(quality, start, end), (start + end) / 2);
}
