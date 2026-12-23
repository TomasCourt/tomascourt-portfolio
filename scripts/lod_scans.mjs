// Lighter versions of the scanned meshes. Run after bake_fab_scans.py, which writes the pack:
//   node scripts/lod_scans.mjs
// It thins the tree trunks in place and adds `_tiny`, `_far` and `_cast` (shadow) meshes. Running
// it twice changes nothing: trunks already at their target are left alone and the rest is rebuilt.
import { readFileSync, writeFileSync } from "node:fs";
import { MeshoptSimplifier } from "meshoptimizer";

const PACK = new URL("../public/media/river-scans.bin", import.meta.url);
await MeshoptSimplifier.ready;

/** Triangles left in the mesh itself. */
const THIN = { araucaria_trunk: 1500, leafy_trunk: 640, peumo_trunk: 380, pines_trunk: 300, poplar_trunk: 260 };
/** New mesh: [source, triangles]. */
const SOLID = {
  araucaria_cast: ["araucaria_trunk", 260], leafy_cast: ["leafy_trunk", 160], peumo_cast: ["peumo_trunk", 110],
  pines_cast: ["pines_trunk", 90], poplar_cast: ["poplar_trunk", 60],
  rocks_tiny: ["rocks_far", 44], log_tiny: ["log_far", 40],
  cliff_far: ["cliff_hero", 300], cliff_tiny: ["cliff_hero", 90], quay_far: ["quay_boulder", 130],
};
/** Foliage is loose blades: keep some of them, larger, so the clump covers the same ground. */
const LEAFY = { shrub_tiny: ["shrub_far", 84], grass_tiny: ["grass_far", 30], rush_tiny: ["rush_far", 36] };

const file = readFileSync(PACK);
const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
const meshes = new Map();
{
  const count = view.getUint16(6, true);
  let at = 8;
  const entries = [];
  for (let i = 0; i < count; i++) {
    const length = file[at++];
    const name = file.toString("utf8", at, at + length);
    at += length;
    const f = (k) => view.getFloat32(at + k * 4, true), u = (k) => view.getUint32(at + k * 4, true);
    entries.push({ name, min: [f(0), f(1), f(2)], size: [f(3), f(4), f(5)], verts: u(6), indices: u(7), reserved: u(8), offset: u(9) });
    at += 40;
  }
  for (const e of entries) {
    let p = at + e.offset;
    const take = (n) => file.subarray(p, (p += n));
    const mesh = { ...e, pos: take(e.verts * 6), rest: [take(e.verts * 3), take(e.verts * 4), take(e.verts)] };
    p += (p - at - e.offset) % 2;
    mesh.index = Uint32Array.from({ length: e.indices }, (_, i) => view.getUint16(p + i * 2, true));
    meshes.set(e.name, mesh);
  }
}

const metres = (m) => Float32Array.from({ length: m.verts * 3 }, (_, i) =>
  m.min[i % 3] + (m.pos.readUInt16LE(i * 2) / 65535) * m.size[i % 3]);

/** Drops unused vertices and packs positions again. */
function pack(source, name, index, pos = metres(source)) {
  const map = new Map();
  const next = index.map((i) => map.get(i) ?? (map.set(i, map.size), map.size - 1));
  const used = [...map.keys()];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const i of used) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], pos[i * 3 + k]);
    max[k] = Math.max(max[k], pos[i * 3 + k]);
  }
  const size = max.map((v, k) => Math.fround(Math.max(1e-6, v - min[k])));
  const out = Buffer.alloc(used.length * 6);
  used.forEach((i, n) => {
    for (let k = 0; k < 3; k++) out.writeUInt16LE(Math.round(((pos[i * 3 + k] - min[k]) / size[k]) * 65535), n * 6 + k * 2);
  });
  const rest = source.rest.map((buf, r) => {
    const stride = [3, 4, 1][r];
    return Buffer.concat(used.map((i) => buf.subarray(i * stride, (i + 1) * stride)));
  });
  return { name, min, size, verts: used.length, indices: next.length, reserved: source.reserved, pos: out, rest, index: Uint32Array.from(next) };
}

function simplify(source, name, triangles) {
  if (source.indices / 3 <= triangles) return source.name === name ? source : pack(source, name, [...source.index]);
  const pos = metres(source);
  let [index, error] = MeshoptSimplifier.simplify(source.index, pos, 3, triangles * 3, 0.5, []);
  // Loose pieces stop it early; past this size nobody can tell they were joined up wrong.
  if (index.length / 3 > triangles * 1.25) [index, error] = MeshoptSimplifier.simplifySloppy(source.index, pos, 3, null, triangles * 3, 0.5);
  console.log(name.padEnd(18), source.indices / 3, "->", index.length / 3, "error", (error * 100).toFixed(1) + "%");
  return pack(source, name, [...index]);
}

function thin(source, name, triangles) {
  const parent = Array.from({ length: source.verts }, (_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const { index } = source;
  for (let i = 0; i < index.length; i += 3) {
    parent[root(index[i])] = root(index[i + 1]);
    parent[root(index[i + 1])] = root(index[i + 2]);
  }
  const blades = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const r = root(index[i]);
    (blades.get(r) ?? blades.set(r, []).get(r)).push(index[i], index[i + 1], index[i + 2]);
  }
  // A fixed shuffle: neighbouring blades are next to each other in the file.
  const order = [...blades.values()].map((b, i) => [Math.imul(i + 1, 2654435761) >>> 0, b]).sort((a, b) => a[0] - b[0]);
  const kept = [], pos = metres(source);
  for (const [, blade] of order) if ((kept.length + blade.length) / 3 <= triangles) kept.push(...blade);
  const grow = Math.min(1.7, Math.sqrt(index.length / kept.length));
  const seen = new Set();
  for (const [, blade] of order) {
    if (seen.has(blade[0]) || !kept.includes(blade[0])) continue;
    const own = [...new Set(blade)];
    own.forEach((i) => seen.add(i));
    const mid = [0, 2].map((k) => own.reduce((a, i) => a + pos[i * 3 + k], 0) / own.length);
    const foot = Math.min(...own.map((i) => pos[i * 3 + 1]));
    for (const i of own) {
      pos[i * 3] = mid[0] + (pos[i * 3] - mid[0]) * grow;
      pos[i * 3 + 1] = foot + (pos[i * 3 + 1] - foot) * Math.min(1.15, grow);
      pos[i * 3 + 2] = mid[1] + (pos[i * 3 + 2] - mid[1]) * grow;
    }
  }
  console.log(name.padEnd(18), index.length / 3, "->", kept.length / 3, "blades", blades.size, "grown", grow.toFixed(2));
  return pack(source, name, kept, pos);
}

const source = (name) => meshes.get(name) ?? (() => { throw new Error(`${name} is not in the pack`); })();
for (const [name, n] of Object.entries(THIN)) meshes.set(name, simplify(source(name), name, n));
for (const [name, [from, n]] of Object.entries(SOLID)) meshes.set(name, simplify(source(from), name, n));
for (const [name, [from, n]] of Object.entries(LEAFY)) meshes.set(name, thin(source(from), name, n));

const head = [Buffer.alloc(8)], body = [];
head[0].write("RSCN");
head[0].writeUInt16LE(1, 4);
head[0].writeUInt16LE(meshes.size, 6);
let offset = 0;
for (const m of meshes.values()) {
  const index = Buffer.alloc(m.indices * 2);
  m.index.forEach((v, i) => index.writeUInt16LE(v, i * 2));
  let chunk = Buffer.concat([m.pos, ...m.rest]);
  chunk = Buffer.concat([chunk, Buffer.alloc(chunk.length % 2), index]);
  chunk = Buffer.concat([chunk, Buffer.alloc((4 - (chunk.length % 4)) % 4)]);
  const h = Buffer.alloc(41 + Buffer.byteLength(m.name));
  let at = h.writeUInt8(Buffer.byteLength(m.name), 0);
  at += h.write(m.name, at);
  for (const v of [...m.min, ...m.size]) at = h.writeFloatLE(v, at);
  for (const v of [m.verts, m.indices, m.reserved, offset]) at = h.writeUInt32LE(v, at);
  head.push(h);
  body.push(chunk);
  offset += chunk.length;
}
const out = Buffer.concat([...head, ...body]);
writeFileSync(PACK, out);
console.log("river-scans.bin", file.length, "->", out.length, "bytes,", meshes.size, "meshes");
