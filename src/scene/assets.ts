// Where the scene's files come from. Everything in public/ keeps its name between deploys and is
// cached for a day, so a new script could meet an old atlas or an old wasm. The build stamps each
// file's content hash (see astro.config.mjs) and the address changes only when the file does.

import { TextureLoader, type ColorSpace, type Texture } from "three";

declare const __ASSET_HASHES__: Record<string, string> | undefined;

export function asset(path: string): string {
  const hash = typeof __ASSET_HASHES__ === "undefined" ? undefined : __ASSET_HASHES__[path];
  return hash ? `${path}?v=${hash}` : path;
}

const loads: Promise<void>[] = [];

/** Start downloading an atlas. The texture can go on a material straight away. */
export function loadAtlas(path: string, colorSpace: ColorSpace, anisotropy: number, onReady: () => void): Texture | undefined {
  let done = () => {};
  loads.push(new Promise((resolve) => { done = resolve; }));
  const tex: Texture | undefined = new TextureLoader().load(
    asset(path),
    () => {
      onReady();
      done();
    },
    undefined,
    () => done(),
  );
  if (tex) {
    tex.colorSpace = colorSpace;
    tex.anisotropy = anisotropy;
  }
  return tex;
}

/** Resolves when every atlas asked for so far is in, or after `ms`. */
export function atlasesReady(ms: number): Promise<unknown> {
  return Promise.race([Promise.all(loads), new Promise((resolve) => setTimeout(resolve, ms))]);
}
