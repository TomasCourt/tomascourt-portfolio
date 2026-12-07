// Text drawn on canvases: painted village signs and floating labels.

import { CanvasTexture, SRGBColorSpace } from "three";

export const DISPLAY_FONT = '"Fraunces Variable", Georgia, serif';
export const BODY_FONT = '"Geist Variable", system-ui, sans-serif';

export async function fontsReady() {
  try {
    await Promise.all([
      document.fonts.load(`600 96px ${DISPLAY_FONT}`),
      document.fonts.load(`500 40px ${BODY_FONT}`),
    ]);
  } catch {
    /* fall back to system fonts */
  }
}

function fitText(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, maxW: number, startPx: number) {
  let px = startPx;
  ctx.font = font(px);
  while (ctx.measureText(text).width > maxW && px > 18) {
    px -= 4;
    ctx.font = font(px);
  }
  return px;
}

/** Painted wooden sign: cream board, dark ink, a thin accent rule. */
export function signTexture(title: string, subtitle: string, accent: string): CanvasTexture {
  const w = 1024;
  const h = 360;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d")!;
  // board
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#f4ecdc");
  g.addColorStop(1, "#e6d9c0");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // grain
  ctx.globalAlpha = 0.07;
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = i % 2 ? "#7a5a3a" : "#b08a60";
    ctx.fillRect(0, (i / 26) * h + Math.sin(i * 7) * 3, w, 2 + (i % 3));
  }
  ctx.globalAlpha = 1;
  // frame
  ctx.strokeStyle = "#5a4330";
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, w - 18, h - 18);
  // text
  ctx.fillStyle = "#231a14";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const px = fitText(ctx, title, (p) => `600 ${p}px ${DISPLAY_FONT}`, w - 120, 138);
  ctx.fillText(title, w / 2, h * 0.5 + px * 0.25);
  ctx.fillStyle = accent;
  ctx.fillRect(w / 2 - 70, h * 0.62, 140, 6);
  ctx.fillStyle = "#4a3a2e";
  fitText(ctx, subtitle, (p) => `500 ${p}px ${BODY_FONT}`, w - 140, 44);
  ctx.fillText(subtitle, w / 2, h * 0.82);
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Floating label for lanterns and screens: light text with a soft dark halo. */
export function labelTexture(title: string, subtitle?: string): { tex: CanvasTexture; aspect: number } {
  const w = 1024;
  const h = subtitle ? 300 : 200;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d")!;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(5, 8, 20, 0.85)";
  ctx.shadowBlur = 28;
  ctx.fillStyle = "#fff6e6";
  fitText(ctx, title, (p) => `600 ${p}px ${DISPLAY_FONT}`, w - 80, 120);
  ctx.fillText(title, w / 2, subtitle ? h * 0.38 : h / 2);
  if (subtitle) {
    ctx.fillStyle = "rgba(255, 236, 205, 0.86)";
    fitText(ctx, subtitle, (p) => `500 ${p}px ${BODY_FONT}`, w - 120, 50);
    ctx.fillText(subtitle, w / 2, h * 0.78);
  }
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  return { tex, aspect: w / h };
}
