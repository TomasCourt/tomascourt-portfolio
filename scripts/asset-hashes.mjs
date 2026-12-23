import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

/** @returns {Record<string, string>} content hash of each file the 3D scene loads from public/ */
export function assetHashes() {
  const hashes = {};
  for (const dir of ["media", "wasm"]) {
    const url = new URL(`../public/${dir}/`, import.meta.url);
    for (const name of readdirSync(url).filter((name) => name.startsWith("river"))) {
      hashes[`/${dir}/${name}`] = createHash("sha256").update(readFileSync(new URL(name, url))).digest("hex").slice(0, 10);
    }
  }
  return hashes;
}
