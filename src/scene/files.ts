// Addresses of the scene's files. The ones the opening view needs are asked for in the page's head
// (Base.astro), long before the code that uses them has arrived.

declare const __ASSET_HASHES__: Record<string, string> | undefined;

/** Everything in public/ keeps its name between deploys: the build stamps each file's content hash
    (see astro.config.mjs), and the address changes only when the file does. */
export function asset(path: string): string {
  const hash = typeof __ASSET_HASHES__ === "undefined" ? undefined : __ASSET_HASHES__[path];
  return hash ? `${path}?v=${hash}` : path;
}

/** What the opening view cannot do without. */
export const OPENING = [
  "/wasm/river_assets.wasm",
  "/media/river-nature.bin",
  "/media/river-ground-s.webp",
  "/media/river-ground-pbr-s.webp",
  "/media/river-craft-s.webp",
  "/media/river-craft-pbr-s.webp",
  "/media/river-water.webp",
].map(asset);

/** Downloads the file, or takes the answer the head already asked for. */
export function request(path: string): Promise<Response> {
  const url = asset(path);
  const { early } = globalThis as { early?: Record<string, Promise<Response>> };
  const sent = early?.[url];
  if (sent) delete early![url];
  return sent ?? fetch(url);
}
