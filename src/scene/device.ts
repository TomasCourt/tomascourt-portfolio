// What machine this is. The number of cores says little about how fast it draws: a laptop with
// eight of them may have the slowest GPU of all, and a phone with eight has another one.

export interface Device {
  /** The name the browser gives to the GPU. Empty when it cannot draw in 3D at all. */
  gpu: string;
  /** Draws without a GPU, which is hundreds of times slower. */
  software: boolean;
  phone: boolean;
  /** Old enough to need the light version of the world. */
  weak: boolean;
}

let known: Device | undefined;

/**
 * Opens the context the river is drawn on, and asks it. Three finds it already open on the canvas.
 * Opening another one only to ask made the visitor wait twice, up to half a second each.
 * Three asks for these same attributes: keep them alike.
 */
const context = (phone: boolean) =>
  document.querySelector<HTMLCanvasElement>("#scene")?.getContext("webgl2", {
    alpha: true, depth: true, stencil: false, antialias: phone, powerPreference: "default",
  });

export function device(): Device {
  if (known) return known;
  const phone = matchMedia("(pointer: coarse)").matches || Math.min(screen.width, screen.height) < 700;
  let gpu = "";
  try {
    const gl = context(phone);
    if (gl) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) || "unknown";
    }
  } catch { /* no 3D here */ }
  return (known = {
    gpu,
    phone,
    software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu),
    // Intel before Iris Xe and UHD, and the phones of ten years ago
    weak: /HD Graphics( [2-5]\d{2,3})?\b(?!.*UHD)|GMA|Mali-[4T]|Adreno \(TM\) [2-4]\d\d|PowerVR (SGX|Rogue G)/i.test(gpu),
  });
}

/** Someone who would rather not download or move a 3D world, or whose machine cannot draw one. */
export function prefersStill(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  return Boolean(connection?.saveData) || /2g/.test(connection?.effectiveType ?? "")
    || matchMedia("(prefers-reduced-motion: reduce)").matches || !device().gpu || device().software;
}
