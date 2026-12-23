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

export function device(): Device {
  if (known) return known;
  let gpu = "";
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (gl) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) || "unknown";
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch { /* no 3D here */ }
  const phone = matchMedia("(pointer: coarse)").matches || Math.min(screen.width, screen.height) < 700;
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
