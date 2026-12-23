// The river in pictures, for whoever does not load the 3D one: five views that change with the
// chapter. Each is downloaded when the reader gets near it.

const PLACES: [s: number, name: string][] = [
  [0, "source"],
  [880, "still-docks"],
  [2220, "still-lanterns"],
  [2475, "still-screens"],
  [2790, "still-lighthouse"],
];

/** Starts showing them. Returns a function that takes them away. */
export function stills(place: () => number, onlyCover: boolean): () => void {
  const cover = document.querySelector<HTMLElement>(".river-cover")!;
  const tall = matchMedia("(max-aspect-ratio: 4/5)");
  const shown = new Map<string, HTMLImageElement>([["source", cover.querySelector("img")!]]);
  let current = "source";
  const update = () => {
    const s = place();
    const next = PLACES.reduce((best, p) => (Math.abs(p[0] - s) < Math.abs(best[0] - s) ? p : best))[1];
    if (next === current) return;
    current = next;
    let img = shown.get(next);
    if (!img) {
      img = new Image();
      img.alt = "";
      img.className = "river-still";
      img.src = `/media/${next}${tall.matches ? "-portrait" : ""}.webp`;
      shown.set(next, img);
      cover.append(img);
    }
    // Only once it can be painted, so that a slow one never leaves the page empty
    img.decode().catch(() => {}).then(() => {
      if (current !== next) return;
      for (const [name, other] of shown) other.classList.toggle("is-shown", name === next);
    });
  };
  if (!onlyCover) window.addEventListener("scroll", update, { passive: true });
  if (!onlyCover) update();
  return () => window.removeEventListener("scroll", update);
}
