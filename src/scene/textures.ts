// Text drawn on canvases: carved cedar harbor plaques and floating labels.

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
  // Width grows with size, so one measure says about how many steps down it is. Each measure at a
  // new size costs a millisecond.
  const steps = Math.ceil((startPx - (startPx * maxW) / ctx.measureText(text).width) / 4) - 1;
  if (steps > 0) {
    px -= 4 * Math.min(steps, Math.floor((startPx - 18) / 4));
    ctx.font = font(px);
  }
  while (ctx.measureText(text).width > maxW && px > 18) {
    px -= 4;
    ctx.font = font(px);
  }
  return px;
}

/** Carved weathered cedar harbor plaque: rich dark wood grain, aged brass inlay & rivets, warm ivory lettering. */
export function signTexture(title: string, subtitle: string, accent: string): CanvasTexture {
  const w = 1024;
  const h = 360;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d")!;

  // Rich Patagonian cedar plank base (top-lit warm tone fading to deeper oiled walnut)
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#4a3222");
  g.addColorStop(0.5, "#3b2619");
  g.addColorStop(1, "#2a1a10");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Fine organic wood-grain striations & plank seams
  for (let i = 0; i < 42; i++) {
    const y = (i / 42) * h;
    ctx.globalAlpha = 0.08 + (i % 5) * 0.015;
    ctx.fillStyle = i % 3 === 0 ? "#7a5338" : i % 2 === 0 ? "#1f120a" : "#5e3e28";
    ctx.fillRect(0, y + Math.sin(i * 4.3) * 3, w, 1.5 + (i % 4));
  }
  // Subtle horizontal board seam joints
  ctx.globalAlpha = 0.34;
  ctx.fillStyle = "#140b06";
  ctx.fillRect(0, h * 0.33, w, 3);
  ctx.fillRect(0, h * 0.67, w, 3);
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = "#9c704c";
  ctx.fillRect(0, h * 0.33 + 3, w, 2);
  ctx.fillRect(0, h * 0.67 + 3, w, 2);
  ctx.globalAlpha = 1;

  // Inner carved shadow frame & aged brass double pinstripe inlay
  ctx.strokeStyle = "#1a0f09";
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, w - 22, h - 22);
  ctx.strokeStyle = "#c9a468";
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 4;
  ctx.strokeRect(30, 30, w - 60, h - 60);
  ctx.globalAlpha = 0.32;
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, w - 84, h - 84);
  ctx.globalAlpha = 1;

  // Corner forged-brass square-head mounting rivets (authentic timber joinery)
  const bolts: [number, number][] = [
    [60, 60],
    [w - 60, 60],
    [60, h - 60],
    [w - 60, h - 60],
  ];
  for (const [bx, by] of bolts) {
    ctx.fillStyle = "#180d07";
    ctx.fillRect(bx - 7, by - 7, 18, 18);
    ctx.fillStyle = "#b89056";
    ctx.fillRect(bx - 8, by - 8, 16, 16);
    ctx.fillStyle = "#e6c992";
    ctx.fillRect(bx - 6, by - 6, 5, 5);
  }

  // Engraved warm-ivory serif title
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(8, 4, 2, 0.90)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  const px = fitText(ctx, title, (p) => `600 ${p}px ${DISPLAY_FONT}`, w - 160, 128);
  ctx.fillStyle = "#f4e6cc";
  ctx.fillText(title, w / 2, h * 0.49 + px * 0.24);

  // Subtle accent inlay bar flanked by muted brass rules
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = "rgba(201, 164, 104, 0.45)";
  ctx.fillRect(w / 2 - 190, h * 0.635, 95, 2);
  ctx.fillRect(w / 2 + 95, h * 0.635, 95, 2);
  ctx.fillStyle = accent;
  ctx.fillRect(w / 2 - 68, h * 0.632, 136, 6);

  // Refined subtitle
  ctx.fillStyle = "rgba(238, 219, 186, 0.88)";
  ctx.shadowColor = "rgba(8, 4, 2, 0.78)";
  ctx.shadowBlur = 6;
  fitText(ctx, subtitle, (p) => `500 ${p}px ${BODY_FONT}`, w - 180, 40);
  ctx.fillText(subtitle, w / 2, h * 0.815);

  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Floating label for lanterns and screens: warm ivory typography on a soft indigo-obsidian pill. */
export function labelTexture(title: string, subtitle?: string): { tex: CanvasTexture; aspect: number } {
  const w = 1024;
  const h = subtitle ? 310 : 210;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d")!;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 120px ${DISPLAY_FONT}`;
  fitText(ctx, title, (p) => `600 ${p}px ${DISPLAY_FONT}`, w - 120, 118);
  const titleW = ctx.measureText(title).width;
  let subW = 0;
  if (subtitle) {
    fitText(ctx, subtitle, (p) => `500 ${p}px ${BODY_FONT}`, w - 160, 48);
    subW = ctx.measureText(subtitle).width;
  }
  const pillW = Math.min(w - 24, Math.max(titleW, subW) + 124);
  const pillH = h - 24;
  const px = (w - pillW) / 2;
  const py = 12;
  const rad = Math.min(48, pillH * 0.35);
  ctx.fillStyle = "rgba(9, 13, 28, 0.62)";
  ctx.strokeStyle = "rgba(255, 228, 184, 0.22)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(px + rad, py);
  ctx.lineTo(px + pillW - rad, py);
  ctx.quadraticCurveTo(px + pillW, py, px + pillW, py + rad);
  ctx.lineTo(px + pillW, py + pillH - rad);
  ctx.quadraticCurveTo(px + pillW, py + pillH, px + pillW - rad, py + pillH);
  ctx.lineTo(px + rad, py + pillH);
  ctx.quadraticCurveTo(px, py + pillH, px, py + pillH - rad);
  ctx.lineTo(px, py + rad);
  ctx.quadraticCurveTo(px, py, px + rad, py);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.shadowColor = "rgba(4, 7, 16, 0.88)";
  ctx.shadowBlur = 18;
  ctx.fillStyle = "#fff5e2";
  fitText(ctx, title, (p) => `600 ${p}px ${DISPLAY_FONT}`, w - 120, 118);
  ctx.fillText(title, w / 2, subtitle ? h * 0.38 : h / 2);
  if (subtitle) {
    ctx.fillStyle = "rgba(255, 232, 194, 0.88)";
    fitText(ctx, subtitle, (p) => `500 ${p}px ${BODY_FONT}`, w - 160, 48);
    ctx.fillText(subtitle, w / 2, h * 0.76);
  }
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  return { tex, aspect: w / h };
}
