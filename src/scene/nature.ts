// Trees, grasses and stones modelled in Blender (blender/assets/nature.py): solid leaves, normals
// that belong to the crown, and colour in the vertices. None of them needs a texture of its own.

import { BufferAttribute, BufferGeometry, DoubleSide, MeshStandardMaterial, type Texture } from "three";
import { asset } from "./assets";
import { planted } from "./flora";

const cache = new Map<string, BufferGeometry>();

/** Everything but the rock under the lighthouse, which is at the far end and weighs a third of it all. */
export async function initNature(): Promise<void> {
  if (cache.has("rocks_a0")) return;
  await load("/media/river-nature.bin");
}

/** The lighthouse's rock. Until it is in, a speck stands in for it. */
export async function initHeadland(): Promise<void> {
  const rock = cache.get("headland_a0");
  if (rock && !rock.userData.speck) return;
  await load("/media/river-headland.bin");
}

async function load(path: string): Promise<void> {
  const node = (globalThis as {
    process?: { versions?: { node?: string }; getBuiltinModule?: (id: string) => Record<string, (...args: any[]) => any> };
  }).process;
  if (node?.versions?.node && node.getBuiltinModule) {
    const raw: Uint8Array = node.getBuiltinModule("node:zlib").gunzipSync(
      node.getBuiltinModule("node:fs").readFileSync(`public${path}`));
    return decode(raw.slice().buffer as ArrayBuffer);
  }
  if (typeof window === "undefined") return; // the worker only needs to know where they stand
  const res = await fetch(asset(path));
  if (!res.ok || !res.body) throw new Error(`Failed to fetch ${path}: ${res.status}`);
  decode(await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

/** Columns of each vertex: position, normal, colour, and how much the wind moves it. */
const COLUMNS = 10;

function decode(buf: ArrayBuffer) {
  const view = new DataView(buf), bytes = new Uint8Array(buf), text = new TextDecoder();
  if (text.decode(bytes.subarray(0, 4)) !== "RNAT" || view.getUint16(4, true) !== 2) throw new Error("Invalid nature pack");
  const meshes: { name: string; low: number[]; size: number[]; verts: number; indices: number }[] = [];
  let at = 8, verts = 0, indices = 0;
  for (let i = 0; i < view.getUint16(6, true); i++) {
    const length = bytes[at++], name = text.decode(bytes.subarray(at, at + length));
    at += length;
    const f = Array.from({ length: 6 }, (_, k) => view.getFloat32(at + k * 4, true));
    meshes.push({ name, low: f.slice(0, 3), size: f.slice(3), verts: view.getUint32(at + 24, true), indices: view.getUint32(at + 28, true) });
    verts += meshes[i].verts;
    indices += meshes[i].indices;
    at += 32;
  }
  // One plane per byte, in the order the columns come: two for a position, one for the rest.
  const plane = (n: number) => bytes.subarray(at + n * verts, at + (n + 1) * verts);
  const lo = Array.from({ length: COLUMNS }, (_, c) => plane(c < 3 ? c * 2 : c + 3));
  const hi = [plane(1), plane(3), plane(5)];
  const order = at + 13 * verts;
  const signed = (v: number) => (v & 1 ? -(v + 1) >> 1 : v >> 1);
  let v0 = 0, i0 = 0;
  for (const { name, low, size, verts: count, indices: corners } of meshes) {
    const position = new Float32Array(count * 3), normal = new Int8Array(count * 4), color = new Uint8Array(count * 4);
    for (let c = 0; c < COLUMNS; c++) {
      let value = 0;
      for (let i = 0; i < count; i++) {
        value += signed(lo[c][v0 + i] | (c < 3 ? hi[c][v0 + i] << 8 : 0));
        if (c < 3) position[i * 3 + c] = low[c] + (value / 4095) * size[c];
        else if (c < 6) normal[i * 4 + c - 3] = Math.round((value / 31) * 127);
        else color[i * 4 + c - 6] = Math.round((value / (c < 9 ? 63 : 31)) * 255);
      }
    }
    const index = new Uint16Array(corners);
    for (let i = 0, value = 0; i < corners; i++) {
      value += signed(bytes[order + i0 + i] | (bytes[order + indices + i0 + i] << 8));
      index[i] = value;
    }
    v0 += count;
    i0 += corners;
    dress(name, position, normal, color, index);
  }
}

function dress(name: string, position: Float32Array, normal: Int8Array, color: Uint8Array, index: Uint16Array): BufferGeometry {
  const g = cache.get(name) ?? new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(position, 3));
  g.setAttribute("normal", new BufferAttribute(normal, 4, true));
  // rgb is the square root of the colour
  g.setAttribute("color", new BufferAttribute(color, 4, true));
  g.setIndex(new BufferAttribute(index, 1));
  g.userData.speck = false;
  cache.set(name, g);
  return g;
}

export function natureGeometry(name: string): BufferGeometry {
  const g = cache.get(name);
  if (g) return g;
  if (!name.startsWith("headland")) throw new Error(`Unknown plant or stone: ${name}`);
  const speck = dress(name, new Float32Array(9), new Int8Array(12), new Uint8Array(12), new Uint16Array([0, 1, 2]));
  speck.userData.speck = true;
  return speck;
}

export function createPlantMaterial(wind: { value: number }): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.95, metalness: 0, envMapIntensity: 0.9 });
  mat.customProgramCacheKey = () => "plant";
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = "uniform float uWind;\n" + shader.vertexShader
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float phase = instanceMatrix[3].x * 0.14 + instanceMatrix[3].z * 0.06;
        float gust = sin(phase + uWind * 1.7) * 0.7 + sin(phase * 2.3 + uWind * 3.1 + position.y * 0.6) * 0.3;
        transformed.xz += gust * color.a * position.y * vec2(0.008, 0.017);`)
      .replace("#include <color_vertex>", `#include <color_vertex>
        // The planted tint shifts each tree a little: greener, drier, darker.
        vec3 tint = instanceColor / max(dot(instanceColor, vec3(0.2126, 0.7152, 0.0722)), 0.05);
        vColor = vec4(color.rgb * color.rgb * mix(vec3(1.0), tint, 0.22) * mix(0.82, 1.18, fract(instanceMatrix[3].x * 0.37)), 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      // The normals belong to the crown, not to each leaf: both sides of a leaf share them.
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);")
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        reflectedLight.directSpecular *= 0.08;
        reflectedLight.indirectSpecular *= 0.08;
        #if ( NUM_DIR_LIGHTS > 0 )
          // Light through the leaves when the sun is behind the tree
          float through = pow(saturate(dot(geometryViewDir, -directionalLights[0].direction)), 3.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * min(directionalLights[0].color, vec3(2.0)) * vec3(0.30, 0.42, 0.10) * through * RECIPROCAL_PI;
        #endif`);
    planted(shader);
  };
  return mat;
}

/** Colour in the vertices, and the grain of the granite the hills are made of. */
export function createStoneMaterial(ground?: Texture, relief?: Texture): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  mat.customProgramCacheKey = () => "stone";
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundAtlas = { value: ground };
    shader.uniforms.uGroundPbrAtlas = { value: relief };
    shader.vertexShader = "varying vec3 vStoneP;\nvarying vec3 vStoneN;\n" + shader.vertexShader
      .replace("#include <project_vertex>", `vStoneP = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        vStoneN = mat3(instanceMatrix) * normal;
        #include <project_vertex>`)
      .replace("#include <color_vertex>", `#include <color_vertex>
        // Crags are tinted dark by hand and stones in the grass barely, both through the same value.
        float tone = dot(instanceColor, vec3(0.2126, 0.7152, 0.0722));
        vColor = vec4(color.rgb * color.rgb * mix(vec3(1.0), instanceColor / max(tone, 0.01), 0.35) * 1.12 * pow(tone, 0.22), 1.0);`);
    shader.fragmentShader = "uniform sampler2D uGroundAtlas;\nuniform sampler2D uGroundPbrAtlas;\nvarying vec3 vStoneP;\nvarying vec3 vStoneN;\n" + shader.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        // The face that looks most at one axis is painted along it
        vec3 stoneN = normalize(vStoneN), facing = abs(stoneN);
        vec3 px = dFdx(vStoneP) * 0.36, py = dFdy(vStoneP) * 0.36;
        vec2 st, sx, sy;
        vec3 along, across;
        if (facing.y > max(facing.x, facing.z)) { st = vStoneP.xz; sx = px.xz; sy = py.xz; along = vec3(1.0, 0.0, 0.0); across = vec3(0.0, 0.0, 1.0); }
        else if (facing.x > facing.z) { st = vStoneP.zy; sx = px.zy; sy = py.zy; along = vec3(0.0, 0.0, 1.0); across = vec3(0.0, 1.0, 0.0); }
        else { st = vStoneP.xy; sx = px.xy; sy = py.xy; along = vec3(1.0, 0.0, 0.0); across = vec3(0.0, 1.0, 0.0); }
        vec2 cell = 0.512 + abs(fract(st * 0.18) * 2.0 - 1.0) * 0.476;
        vec3 grain = textureGrad(uGroundAtlas, cell, sx * 0.476, sy * 0.476).rgb;
        vec3 bumps = textureGrad(uGroundPbrAtlas, cell, sx * 0.476, sy * 0.476).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), grain * vec3(2.6, 4.05, 8.0), 0.80);`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = clamp(bumps.b * 1.05, 0.5, 1.0);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal = normalize(normal + (viewMatrix * vec4(along * (bumps.r * 2.0 - 1.0) + across * (bumps.g * 2.0 - 1.0), 0.0)).xyz * 0.55);`);
    planted(shader);
  };
  return mat;
}
