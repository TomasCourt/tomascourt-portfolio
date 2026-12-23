// C++20 WebAssembly asset & procedural world engine loader and bridge.
import { BufferAttribute, BufferGeometry } from "three";
import { asset } from "./assets";
import type { Zone } from "./river";
import { initScanPack, isScanPackReady } from "./scanPack";
import { initConifers } from "./conifers";
import type { Quality } from "./terrain";

export const SPECIMEN_KEYS = [
  "pines", "araucaria", "leafy", "poplar", "peumo",
  "rocks", "shrub", "log", "grass", "rush",
] as const;
export type SpecimenKey = (typeof SPECIMEN_KEYS)[number];
export type ScatterKey = SpecimenKey | "shade";

export const PROP_KEYS = [
  "house_valley", "house_cabin", "house_cottage",
  "emblem_loop", "emblem_loomwool", "emblem_un_pituto", "emblem_didactate",
  "emblem_nowinvest", "emblem_hope", "emblem_the_right_life", "emblem_lontra",
  "station_tres60", "station_tecton", "station_csiro", "station_didactate", "station_yom",
  "cairn_easel", "cairn_kiosk", "cairn_techo",
  "cinema_bench", "cinema_projector",
  "lighthouse_keeper", "condor", "seagull",
] as const;
export type PropKey = (typeof PROP_KEYS)[number];
export type PropWindow = readonly [number, number, number, number, number, number];

interface WasmExports {
  memory: WebAssembly.Memory;
  _initialize?: () => void;
  wasm_init_world: () => void;
  wasm_clear_zones: () => void;
  wasm_add_zone: (s: number, v: number, r: number, lift: number, top: number) => void;
  wasm_height_at: (s: number, v: number) => number;
  wasm_build_terrain_chunk: (qualityHigh: number, r0: number, r1: number) => number;
  wasm_scatter: (qualityHigh: number, sMin: number, sMax: number) => number;
  wasm_build_specimen: (speciesId: number, detailed: number) => number;
  wasm_build_prop: (propId: number, seed: number, slope: number, indexed: number) => number;
}

let wasm: WasmExports | null = null;
let loading: Promise<void> | null = null;

const specimenCache = new Map<string, { geom: BufferGeometry; sprays?: number[][] }>();
const propCache = new Map<string, { geom: BufferGeometry; windows: PropWindow[] }>();

function makeImports() {
  const noop = () => 0;
  return {
    wasi_snapshot_preview1: new Proxy(
      {
        proc_exit: noop,
        fd_write: noop,
        fd_seek: noop,
        fd_close: noop,
        environ_sizes_get: noop,
        environ_get: noop,
        clock_time_get: noop,
      },
      { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : noop) },
    ),
  };
}

export function isWasmReady(): boolean {
  return wasm !== null && isScanPackReady();
}

async function initWasmOnly(): Promise<void> {
  if (wasm) return;
  let instance: WebAssembly.Instance;
  const imports = makeImports();
  const nodeProc = (globalThis as {
    process?: { versions?: { node?: string }; getBuiltinModule?: (id: string) => Record<string, (...args: any[]) => any> };
  }).process;
  if (nodeProc?.versions?.node && nodeProc.getBuiltinModule) {
    const { readFileSync } = nodeProc.getBuiltinModule("node:fs");
    const { resolve } = nodeProc.getBuiltinModule("node:path");
    const bytes = readFileSync(resolve("public/wasm/river_assets.wasm"));
    const mod = await WebAssembly.instantiate(bytes, imports);
    instance = mod.instance;
  } else {
    const res = await fetch(asset("/wasm/river_assets.wasm"));
    if (!res.ok) throw new Error(`Failed to fetch river_assets.wasm: ${res.status}`);
    if (WebAssembly.instantiateStreaming) {
      try {
        const mod = await WebAssembly.instantiateStreaming(res, imports);
        instance = mod.instance;
      } catch {
        const fallback = await fetch(asset("/wasm/river_assets.wasm"));
        const bytes = await fallback.arrayBuffer();
        const mod = await WebAssembly.instantiate(bytes, imports);
        instance = mod.instance;
      }
    } else {
      const bytes = await res.arrayBuffer();
      const mod = await WebAssembly.instantiate(bytes, imports);
      instance = mod.instance;
    }
  }
  const exports = instance.exports as unknown as WasmExports;
  exports._initialize?.();
  exports.wasm_init_world();
  wasm = exports;
}

export async function initWasmAssets(): Promise<void> {
  if (isWasmReady()) return;
  if (loading) return loading;
  loading = Promise.all([initWasmOnly(), initScanPack(), initConifers()]).then(() => {});
  return loading;
}

function assertWasm(): WasmExports {
  if (!wasm) throw new Error("Wasm assets accessed before initWasmAssets() resolved");
  return wasm;
}

function readMeshDesc(ptr: number) {
  const w = assertWasm();
  const buf = w.memory.buffer;
  const u32 = new Uint32Array(buf, ptr, 8);
  const posPtr = u32[0];
  const normPtr = u32[1];
  const colPtr = u32[2];
  const idxPtr = u32[3];
  const vertCount = u32[4];
  const idxCount = u32[5];
  const auxPtr = u32[6];
  const auxCount = u32[7];

  const pos = new Float32Array(buf, posPtr, vertCount * 3).slice();
  const norm = new Float32Array(buf, normPtr, vertCount * 3).slice();
  const col = new Float32Array(buf, colPtr, vertCount * 3).slice();
  const idx = idxPtr && idxCount > 0 ? new Uint32Array(buf, idxPtr, idxCount).slice() : null;
  return { pos, norm, col, idx, vertCount, auxPtr, auxCount, buf };
}

export function syncZonesToWasm(zones: readonly Zone[]): void {
  const w = assertWasm();
  w.wasm_clear_zones();
  for (const z of zones) {
    w.wasm_add_zone(z.s, z.v, z.r, z.lift, z.top ?? 0.55);
  }
}

export function wasmHeightAt(s: number, v: number): number {
  return assertWasm().wasm_height_at(s, v);
}

export function wasmTerrainChunk(quality: Quality, r0: number, r1: number) {
  const w = assertWasm();
  const ptr = w.wasm_build_terrain_chunk(quality === "high" ? 1 : 0, r0, r1);
  const { pos, norm, col, idx, vertCount, auxPtr, buf } = readMeshDesc(ptr);
  const biome = new Float32Array(buf, auxPtr, vertCount * 3).slice();
  const index = vertCount <= 65535 && idx ? new Uint16Array(idx) : idx!;
  return { position: pos, color: col, normal: norm, index, biome };
}

export function wasmScatter(quality: Quality, sMin: number, sMax: number): { key: ScatterKey; poses: Float32Array; colors: Float32Array }[] {
  const w = assertWasm();
  const ptr = w.wasm_scatter(quality === "high" ? 1 : 0, sMin, sMax);
  const buf = w.memory.buffer;
  const header = new Uint32Array(buf, ptr, 2);
  const bucketsPtr = header[0];
  const bucketCount = header[1];
  const result: { key: ScatterKey; poses: Float32Array; colors: Float32Array }[] = [];
  const meta = new Uint32Array(buf, bucketsPtr, bucketCount * 4);
  for (let b = 0; b < bucketCount; b++) {
    const speciesId = meta[b * 4 + 0];
    const count = meta[b * 4 + 1];
    const matsPtr = meta[b * 4 + 2];
    const colsPtr = meta[b * 4 + 3];
    const key: ScatterKey = speciesId === 10 ? "shade" : SPECIMEN_KEYS[speciesId];
    result.push({
      key,
      poses: new Float32Array(buf, matsPtr, count * 16).slice(),
      colors: new Float32Array(buf, colsPtr, count * 3).slice(),
    });
  }
  return result;
}

function ensureSpecimen(key: SpecimenKey, detailed: boolean) {
  const cacheKey = `${key}:${detailed ? 1 : 0}`;
  const hit = specimenCache.get(cacheKey);
  if (hit) return hit;

  const id = SPECIMEN_KEYS.indexOf(key);
  if (id < 0) throw new Error(`Unknown specimen key: ${key}`);
  const ptr = assertWasm().wasm_build_specimen(id, detailed ? 1 : 0);
  const { pos, norm, col, idx, auxPtr, auxCount, buf } = readMeshDesc(ptr);

  const geom = new BufferGeometry();
  geom.setAttribute("position", new BufferAttribute(pos, 3));
  geom.setAttribute("normal", new BufferAttribute(norm, 3));
  geom.setAttribute("color", new BufferAttribute(col, 3));
  if (idx) geom.setIndex(new BufferAttribute(idx.length <= 65535 && pos.length / 3 <= 65535 ? new Uint16Array(idx) : idx, 1));

  let sprays: number[][] | undefined;
  if (detailed && auxPtr && auxCount > 0) {
    const raw = new Float32Array(buf, auxPtr, auxCount * 7);
    sprays = [];
    for (let i = 0; i < auxCount; i++) {
      const o = i * 7;
      sprays.push([raw[o], raw[o + 1], raw[o + 2], raw[o + 3], raw[o + 4], raw[o + 5], raw[o + 6]]);
    }
  }
  const entry = { geom, sprays };
  specimenCache.set(cacheKey, entry);
  return entry;
}

export function wasmSpecimenGeometry(key: SpecimenKey, detailed = false): BufferGeometry {
  return ensureSpecimen(key, detailed).geom.clone();
}

export function wasmSprays(key: string): number[][] | undefined {
  if (!SPECIMEN_KEYS.includes(key as SpecimenKey)) return undefined;
  const spec = key as SpecimenKey;
  if (!["pines", "araucaria", "leafy", "poplar", "peumo", "shrub"].includes(spec)) return undefined;
  return ensureSpecimen(spec, true).sprays;
}

export function wasmProp(
  key: PropKey,
  seed = 0,
  slope = 0,
  indexed = false,
): { geometry: BufferGeometry; windows: PropWindow[] } {
  const id = PROP_KEYS.indexOf(key);
  if (id < 0) throw new Error(`Unknown prop key: ${key}`);
  const cacheable = seed === 0 && slope === 0;
  const cacheKey = `${key}:${indexed ? 1 : 0}`;
  if (cacheable) {
    const hit = propCache.get(cacheKey);
    if (hit) return { geometry: hit.geom.clone(), windows: hit.windows };
  }

  const ptr = assertWasm().wasm_build_prop(id, seed >>> 0, slope, indexed ? 1 : 0);
  const { pos, norm, col, idx, auxPtr, auxCount, buf } = readMeshDesc(ptr);

  const geom = new BufferGeometry();
  geom.setAttribute("position", new BufferAttribute(pos, 3));
  geom.setAttribute("normal", new BufferAttribute(norm, 3));
  geom.setAttribute("color", new BufferAttribute(col, 3));
  if (idx) geom.setIndex(new BufferAttribute(pos.length / 3 <= 65535 ? new Uint16Array(idx) : idx, 1));

  const windows: PropWindow[] = [];
  if (auxPtr && auxCount > 0) {
    const raw = new Float32Array(buf, auxPtr, auxCount * 6);
    for (let i = 0; i < auxCount; i++) {
      const o = i * 6;
      windows.push([raw[o], raw[o + 1], raw[o + 2], raw[o + 3], raw[o + 4], raw[o + 5]]);
    }
  }
  if (cacheable) {
    propCache.set(cacheKey, { geom: geom.clone(), windows });
  }
  return { geometry: geom, windows };
}
