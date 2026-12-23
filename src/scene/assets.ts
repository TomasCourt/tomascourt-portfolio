// Where the scene's files come from. Everything in public/ keeps its name between deploys and is
// cached for a day, so a new script could meet an old atlas or an old wasm. The build stamps each
// file's content hash (see astro.config.mjs) and the address changes only when the file does.

import { Box2, ImageLoader, Texture, Vector2, type ColorSpace, type WebGLRenderer } from "three";

declare const __ASSET_HASHES__: Record<string, string> | undefined;

export function asset(path: string): string {
  const hash = typeof __ASSET_HASHES__ === "undefined" ? undefined : __ASSET_HASHES__[path];
  return hash ? `${path}?v=${hash}` : path;
}

const loads: Promise<void>[] = [];
const blurred: { tex: Texture; path: string }[] = [];
let full = true;

/** Phones keep the half-size atlases. Call it before the first `loadAtlas`. */
export function fullAtlases(yes: boolean) {
  full = yes;
  blurred.length = 0;
}

const bitmap = async (path: string, side?: number) => {
  const res = await fetch(asset(path));
  if (!res.ok) throw new Error(`Failed to fetch ${path}: ${res.status}`);
  return createImageBitmap(await res.blob(), {
    imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
    ...(side ? { resizeWidth: side, resizeHeight: side, resizeQuality: "medium" as const } : {}),
  });
};

/**
 * Start downloading an atlas. The texture can go on a material straight away. What comes first is
 * the half-size copy (scripts/small-atlases.mjs), a fifth of the bytes. On a computer it is
 * stretched to the final size, so that `sharpen` can fill the same texture in later.
 */
export function loadAtlas(path: string, colorSpace: ColorSpace, anisotropy: number, onReady: () => void, half = true): Texture | undefined {
  if (typeof createImageBitmap === "undefined") return undefined;
  const tex = new Texture();
  tex.colorSpace = colorSpace;
  tex.anisotropy = anisotropy;
  tex.flipY = false; // the picture comes turned already
  const show = (image: ImageBitmap | HTMLImageElement) => {
    tex.image = image;
    tex.needsUpdate = true;
    onReady();
  };
  const first = half ? path.replace(/\.\w+$/, "-s.webp") : path;
  loads.push(bitmap(first, half && full ? 1024 : undefined).then((image) => {
    show(image);
    if (half && full) blurred.push({ tex, path });
  }).catch(async () => {
    // Older browsers cannot turn a bitmap over
    const image = await new ImageLoader().loadAsync(asset(first));
    tex.flipY = true;
    show(image);
  }).catch(() => {}));
  return tex;
}

/** Resolves when every atlas asked for so far is in, or after `ms`. */
export function atlasesReady(ms: number): Promise<unknown> {
  return Promise.race([Promise.all(loads), new Promise((resolve) => setTimeout(resolve, ms))]);
}

/** Rows of an atlas that travel to the GPU in one frame: 256 KB. */
const ROWS = 64;

/** Brings the full-size atlases in once the river is running. Each step uploads one strip. */
export function sharpen(renderer: WebGLRenderer): () => boolean {
  let source: Texture | undefined, row = 0, waiting = false, over = false;
  const strip = new Box2(), corner = new Vector2();
  const next = () => {
    const job = blurred[0];
    if (!job) return void (over = true);
    waiting = true;
    bitmap(job.path).then((image) => {
      source = new Texture(image);
      row = 0;
    }).catch(() => { blurred.shift(); }).finally(() => { waiting = false; });
  };
  /** True when something changed on screen. */
  return () => {
    if (over || waiting) return false;
    if (!source) {
      next();
      return false;
    }
    const { tex } = blurred[0], image = source.image as ImageBitmap;
    strip.min.set(0, row);
    strip.max.set(image.width, Math.min(image.height, row + ROWS));
    row = strip.max.y;
    // The smaller copies of the texture are made again once, at the end.
    tex.generateMipmaps = row >= image.height;
    renderer.copyTextureToTexture(source, tex, strip, corner.copy(strip.min));
    if (!tex.generateMipmaps) return true;
    // What to upload if the browser loses the context
    tex.image = image;
    source = undefined;
    blurred.shift();
    return true;
  };
}
