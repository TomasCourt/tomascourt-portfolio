// Pines and araucarias modelled in Blender (blender/assets/conifers.py): solid leaves, soft normals, no textures.

import { BufferAttribute, BufferGeometry, DoubleSide, MeshStandardMaterial } from "three";
import { asset } from "./assets";
import { planted } from "./flora";

const cache = new Map<string, BufferGeometry>();

export async function initConifers(): Promise<void> {
  if (cache.size) return;
  const node = (globalThis as {
    process?: { versions?: { node?: string }; getBuiltinModule?: (id: string) => Record<string, (...args: any[]) => any> };
  }).process;
  if (node?.versions?.node && node.getBuiltinModule) {
    const raw: Uint8Array = node.getBuiltinModule("node:fs").readFileSync("public/media/river-conifers.bin");
    return decode(raw.slice().buffer as ArrayBuffer);
  }
  if (typeof window === "undefined") return; // the worker only needs to know where they stand
  const res = await fetch(asset("/media/river-conifers.bin"));
  if (!res.ok) throw new Error(`Failed to fetch river-conifers.bin: ${res.status}`);
  decode(await res.arrayBuffer());
}

function decode(buf: ArrayBuffer) {
  const view = new DataView(buf);
  const text = new TextDecoder();
  if (text.decode(new Uint8Array(buf, 0, 4)) !== "RTRE" || view.getUint16(4, true) !== 1) throw new Error("Invalid conifer pack");
  const entries: { name: string; f: number[]; verts: number; indices: number; offset: number }[] = [];
  let at = 8;
  for (let i = 0; i < view.getUint16(6, true); i++) {
    const length = view.getUint8(at++);
    const name = text.decode(new Uint8Array(buf, at, length));
    at += length;
    const f = Array.from({ length: 6 }, (_, k) => view.getFloat32(at + k * 4, true));
    const [verts, indices, offset] = [0, 1, 2].map((k) => view.getUint32(at + 24 + k * 4, true));
    entries.push({ name, f, verts, indices, offset });
    at += 36;
  }
  for (const { name, f, verts, indices, offset } of entries) {
    const base = at + offset;
    const own = (start: number, bytes: number) => buf.slice(start, start + bytes);
    const step = (n: number) => (n + 3) & ~3;
    const packed = new Uint16Array(own(base, verts * 6));
    const position = Float32Array.from(packed, (v, i) => f[i % 3] + (v / 65535) * f[3 + (i % 3)]);
    const normals = base + step(verts * 6), colors = normals + verts * 4, index = colors + verts * 4;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    g.setAttribute("normal", new BufferAttribute(new Int8Array(own(normals, verts * 4)), 4, true));
    // rgb is the square root of the colour, a is how much the wind moves the vertex
    g.setAttribute("color", new BufferAttribute(new Uint8Array(own(colors, verts * 4)), 4, true));
    g.setIndex(new BufferAttribute(new Uint16Array(own(index, indices * 2)), 1));
    cache.set(name, g);
  }
}

export function coniferGeometry(name: string): BufferGeometry {
  const g = cache.get(name);
  if (!g) throw new Error(`Unknown tree: ${name}`);
  return g;
}

export function createConiferMaterial(wind: { value: number }): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.95, metalness: 0, envMapIntensity: 0.9 });
  mat.customProgramCacheKey = () => "tree";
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
