#!/usr/bin/env node
/**
 * Visual, UX, telemetry, and pixel-quality evaluation harness.
 * Zero-dependency Node 24 CDP client over isolated headless Edge + Python PIL/numpy/cv2 pass.
 *
 * Usage:
 *   node scripts/eval_visuals.mjs --out <abs-dir> [--label baseline|after] [--url http://127.0.0.1:4321/]
 */
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const EDGE_PROFILE = path.join(REPO_ROOT, ".cache", "qa-eval-edge");
const PYTHON_EXE = "C:\\Python311\\python.exe";
const EDGE_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

const VIEWPORTS = [
  {
    name: "desktop",
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
    stops: ["#top", "#job-tecton", "#job-didactate", "#proyectos", "#pitches", "#contacto"],
  },
  {
    name: "tablet",
    width: 768,
    height: 1024,
    deviceScaleFactor: 1,
    mobile: false,
    stops: ["#top", "#job-didactate"],
  },
  {
    name: "mobile",
    width: 375,
    height: 812,
    deviceScaleFactor: 1,
    mobile: true,
    stops: ["#top", "#job-didactate"],
  },
];

function parseArgs(argv) {
  const args = { label: "baseline", url: "http://127.0.0.1:4321/", out: "" };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--out" && argv[i + 1]) args.out = path.resolve(argv[++i]);
    else if (k === "--label" && argv[i + 1]) args.label = argv[++i];
    else if (k === "--url" && argv[i + 1]) args.url = argv[++i];
    else throw new Error(`Unknown or incomplete arg: ${k}`);
  }
  if (!args.out) {
    throw new Error("Missing required --out <dir> argument (must be outside the git repo).");
  }
  const rel = path.relative(REPO_ROOT, args.out);
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
    throw new Error(`Refusing to write screenshots inside git repo: ${args.out}`);
  }
  if (!/^[a-z0-9_-]+$/i.test(args.label)) {
    throw new Error(`Invalid --label "${args.label}" (use alphanumeric, _, -).`);
  }
  return args;
}

function findEdge() {
  for (const p of EDGE_CANDIDATES) {
    if (existsSync(p)) return p;
  }
  throw new Error("msedge.exe not found in standard Program Files paths.");
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect(timeoutMs = 10000) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP WebSocket connect timeout")), timeoutMs);
      this.ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      this.ws.addEventListener("error", (ev) => {
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${ev.message || "unknown"}`));
      }, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(timer);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method);
        if (handlers) for (const fn of handlers) fn(msg.params);
      }
    });
    this.ws.addEventListener("close", () => {
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error("CDP WebSocket closed"));
      }
      this.pending.clear();
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method} (${timeoutMs}ms)`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, timeoutMs = 30000) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    }, timeoutMs);
    if (res.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || "JS exception";
      throw new Error(`Page eval error: ${msg}`);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function waitForDevTools(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (r.ok) {
        const targets = await r.json();
        const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Edge DevTools did not respond on port ${port} within ${timeoutMs}ms`);
}

function killEdgeTree(pid) {
  if (!pid) return;
  try {
    execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
  } catch {
    // already exited
  }
}

function cleanupStrayProfileEdge() {
  try {
    const psCmd = `
      $procs = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*qa-eval-edge*' }
      foreach ($p in $procs) {
        try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
      }
      @($procs).Count
    `;
    const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", psCmd], { encoding: "utf8" }).trim();
    return Number(out) || 0;
  } catch {
    return 0;
  }
}

function countRemainingProfileEdge() {
  try {
    const psCmd = `@(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*qa-eval-edge*' }).Count`;
    const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", psCmd], { encoding: "utf8" }).trim();
    return Number(out) || 0;
  } catch {
    return -1;
  }
}

function runPythonPixelAnalysis(pngPaths) {
  const py = `
import json, sys
import numpy as np
import cv2
from PIL import Image

paths = json.loads(sys.argv[1])
results = {}
for p in paths:
    img = Image.open(p).convert("RGB")
    arr = np.asarray(img, dtype=np.float32)
    h, w, _ = arr.shape
    # Rec.709 luminance in [0, 255]
    lum = 0.2126 * arr[:, :, 0] + 0.7152 * arr[:, :, 1] + 0.0722 * arr[:, :, 2]
    lum_p5, lum_p50, lum_p95 = [round(float(x), 2) for x in np.percentile(lum, [5, 50, 95])]
    rms_contrast = round(float(np.std(lum)), 2)

    # HSV saturation via OpenCV [0..255] -> [0..1]
    u8 = np.clip(arr, 0, 255).astype(np.uint8)
    hsv = cv2.cvtColor(u8, cv2.COLOR_RGB2HSV)
    sat = hsv[:, :, 1].astype(np.float32) / 255.0
    mean_sat = round(float(np.mean(sat)), 4)

    blowout_pct = round(float(np.mean(lum > 245.0) * 100.0), 3)
    shadow_crush_pct = round(float(np.mean(lum < 10.0) * 100.0), 3)

    # Focus below upper sky band (y >= 0.28 * h) to detect washed white/pale tree & terrain cast
    lower = slice(int(h * 0.28), h)
    lum_l = lum[lower, :]
    sat_l = sat[lower, :]
    white_pale_tree_cast_pct = round(float(np.mean((lum_l >= 155.0) & (lum_l <= 245.0) & (sat_l < 0.22)) * 100.0), 3)
    midtone_clip_pct = round(float(np.mean((lum_l >= 110.0) & (lum_l <= 170.0) & (sat_l < 0.12)) * 100.0), 3)

    # Laplacian sharpness on grayscale
    gray = np.clip(lum, 0, 255).astype(np.uint8)
    lap_var = round(float(cv2.Laplacian(gray, cv2.CV_64F).var()), 2)

    # Upper sky vs lower half mean luminance (diagnostic)
    sky_mean = round(float(np.mean(lum[:int(h * 0.28), :])), 2)
    ground_mean = round(float(np.mean(lum[int(h * 0.55):, :])), 2)

    results[p] = {
        "width": w,
        "height": h,
        "lum_p5": lum_p5,
        "lum_p50": lum_p50,
        "lum_p95": lum_p95,
        "rms_contrast": rms_contrast,
        "mean_saturation": mean_sat,
        "highlight_blowout_pct": blowout_pct,
        "shadow_crush_pct": shadow_crush_pct,
        "white_pale_tree_cast_pct": white_pale_tree_cast_pct,
        "midtone_clip_pct": midtone_clip_pct,
        "laplacian_sharpness": lap_var,
        "sky_mean_lum": sky_mean,
        "ground_mean_lum": ground_mean,
    }
print(json.dumps(results))
`;
  const stdout = execFileSync(PYTHON_EXE, ["-c", py, JSON.stringify(pngPaths)], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

async function waitForSceneReady(cdp, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const state = await cdp.eval(`(() => {
      const root = document.documentElement;
      if (!root || !location.protocol.startsWith("http")) return { ready: false, noWebgl: false, hasCanvas: false, stats: null, scrollY: 0 };
      return {
        ready: root.classList.contains("scene-ready") || root.classList.contains("no-webgl"),
        noWebgl: root.classList.contains("no-webgl"),
        hasCanvas: !!document.querySelector("canvas"),
        stats: document.querySelector("canvas")?.dataset?.stats || null,
        scrollY: Math.round(window.scrollY),
      };
    })()`);
    if (state?.noWebgl) throw new Error("Page fell back to no-webgl mode!");
    if (state?.ready && state?.hasCanvas && state?.stats) return state;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for .scene-ready and stats after ${timeoutMs}ms`);
}

async function collectStopMetrics(cdp, stopHash) {
  return await cdp.eval(`(async () => {
    const stopId = ${JSON.stringify(stopHash.slice(1))};
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const docEl = document.documentElement;
    const overflowX = docEl.scrollWidth - docEl.clientWidth;

    const canvas = document.querySelector("canvas");
    let hud = null;
    try { hud = canvas?.dataset?.stats ? JSON.parse(canvas.dataset.stats) : null; } catch {}

    const section = document.getElementById(stopId);
    const targetS = section?.dataset?.s ? Number(section.dataset.s) : null;

    // Independent rAF frame-interval sample (~1.0s)
    const rafDeltas = await new Promise((resolve) => {
      const ds = [];
      let prev = performance.now();
      const start = prev;
      const tick = (now) => {
        ds.push(now - prev);
        prev = now;
        if (now - start >= 1000 && ds.length >= 6) resolve(ds.slice(1));
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    rafDeltas.sort((a, b) => a - b);
    const rafSum = rafDeltas.reduce((a, b) => a + b, 0);
    const rafFps = rafSum > 0 ? Math.round((1000 * rafDeltas.length) / rafSum) : null;
    const rafP95 = rafDeltas.length ? Math.round(rafDeltas[Math.ceil(rafDeltas.length * 0.95) - 1]) : null;

    const isVisible = (el) => {
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      // Must intersect viewport
      return r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh;
    };

    // Touch targets (< 44x44px) on visible interactive elements
    const interactive = Array.from(document.querySelectorAll('a, button, summary, input, select, textarea, [role="button"]'))
      .filter((el) => {
        if (!isVisible(el)) return false;
        if (el.closest('[aria-hidden="true"]')) return false;
        // Skip full-viewport invisible skip links shifted offscreen
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.right < 0) return false;
        return true;
      });
    const smallTargets = [];
    for (const el of interactive) {
      const r = el.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) {
        smallTargets.push({
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 32),
          w: Math.round(r.width * 10) / 10,
          h: Math.round(r.height * 10) / 10,
        });
      }
    }

    // Visible heading bounding boxes
    const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
      .filter(isVisible)
      .map((el) => {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return {
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 48),
          x: Math.round(r.left),
          y: Math.round(r.top),
          w: Math.round(r.width),
          h: Math.round(r.height),
          fontSize: st.fontSize,
          opacity: Number(st.opacity),
          clippedX: r.left < -1 || r.right > vw + 1,
          clippedY: r.top < -1 || r.bottom > vh + 1,
        };
      });

    // Image naturalWidth / renderedWidth ratio (> 1.25x check)
    const imgs = Array.from(document.querySelectorAll("img"))
      .filter(isVisible)
      .map((el) => {
        const r = el.getBoundingClientRect();
        const natW = el.naturalWidth;
        const natH = el.naturalHeight;
        const renW = Math.round(r.width);
        const renH = Math.round(r.height);
        const widthRatio = renW > 0 ? Math.round((natW / renW) * 100) / 100 : null;
        const heightRatio = renH > 0 ? Math.round((natH / renH) * 100) / 100 : null;
        const natAspect = natH > 0 ? natW / natH : null;
        const renAspect = renH > 0 ? renW / renH : null;
        const aspectDelta = natAspect && renAspect ? Math.round((Math.abs(natAspect / renAspect - 1)) * 1000) / 1000 : null;
        return {
          src: el.getAttribute("src") || "",
          complete: el.complete,
          natW,
          natH,
          renW,
          renH,
          widthRatio,
          heightRatio,
          over125: widthRatio !== null && widthRatio > 1.25,
          aspectDelta,
          broken: el.complete && natW === 0,
        };
      });

    return {
      stopId,
      viewport: { vw, vh, dpr: window.devicePixelRatio },
      scrollY: Math.round(window.scrollY),
      overflowX,
      targetS,
      hud,
      rafFps,
      rafP95,
      touchTargetTotal: interactive.length,
      touchTargetUnder44Count: smallTargets.length,
      touchTargetUnder44Sample: smallTargets.slice(0, 6),
      headings,
      images: imgs,
      imagesOver125Count: imgs.filter((i) => i.over125).length,
      brokenImagesCount: imgs.filter((i) => i.broken).length,
    };
  })()`);
}

async function setStatsOverlayVisible(cdp, visible) {
  await cdp.eval(`(() => {
    const panels = Array.from(document.querySelectorAll('div[aria-hidden="true"]'));
    for (const p of panels) {
      if (p.style.position === "fixed" && p.style.left === "8px" && p.style.bottom === "8px") {
        p.style.visibility = ${JSON.stringify(visible ? "visible" : "hidden")};
      }
    }
  })()`);
}

async function main() {
  const args = parseArgs(process.argv);
  mkdirSync(args.out, { recursive: true });
  mkdirSync(EDGE_PROFILE, { recursive: true });
  const edgeExe = findEdge();
  const port = await getFreePort();

  // Ensure clean starting state for isolated profile
  cleanupStrayProfileEdge();

  const edgeArgs = [
    "--headless=new",
    "--use-gl=angle",
    "--use-angle=d3d11",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${EDGE_PROFILE}`,
    "about:blank",
  ];

  const proc = spawn(edgeExe, edgeArgs, { stdio: "ignore", windowsHide: true });
  let cdp = null;
  const allConsoleErrors = [];
  const stopResults = [];

  try {
    const target = await waitForDevTools(port, 15000);
    cdp = new CDPClient(target.webSocketDebuggerUrl);
    await cdp.connect();

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");

    let currentErrors = [];
    cdp.on("Runtime.consoleAPICalled", (ev) => {
      if (ev.type === "error") {
        const text = (ev.args || []).map((a) => a.value ?? a.description ?? "").join(" ").trim();
        const item = { source: "console", text: text.slice(0, 300) };
        currentErrors.push(item);
        allConsoleErrors.push(item);
      }
    });
    cdp.on("Runtime.exceptionThrown", (ev) => {
      const text = ev.exceptionDetails?.exception?.description || ev.exceptionDetails?.text || "uncaught exception";
      const item = { source: "exception", text: String(text).slice(0, 300) };
      currentErrors.push(item);
      allConsoleErrors.push(item);
    });
    cdp.on("Log.entryAdded", (ev) => {
      if (ev.entry?.level === "error") {
        const item = { source: "log", text: `${ev.entry.text} (${ev.entry.url || ""})`.slice(0, 300) };
        currentErrors.push(item);
        allConsoleErrors.push(item);
      }
    });

    const baseUrl = args.url.endsWith("/") ? args.url : args.url + "/";

    for (const vp of VIEWPORTS) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.deviceScaleFactor,
        mobile: vp.mobile,
      });
      await cdp.send("Emulation.setTouchEmulationEnabled", vp.mobile ? {
        enabled: true,
        maxTouchPoints: 5,
      } : {
        enabled: false,
      });

      for (const stop of vp.stops) {
        currentErrors = [];
        const stopSlug = stop.slice(1);
        const navUrl = `${baseUrl}?riverStats${stop}`;
        process.stdout.write(`[eval] ${args.label} ${vp.name} (${vp.width}x${vp.height}) ${stop} ... `);

        // Full reload to guarantee clean entry anchor + terrain streaming + active riverStats window
        await cdp.send("Page.navigate", { url: "about:blank" });
        await sleep(120);
        await cdp.send("Page.navigate", { url: navUrl });
        await waitForSceneReady(cdp, 25000);

        // Wait ~2.5s for terrain worker chunks, fonts, and shader warmup; sample live active metrics
        await sleep(2500);

        // Ensure fonts settled and hide loader if still fading
        await cdp.eval(`document.fonts ? document.fonts.ready : Promise.resolve()`);
        // Collect telemetry + independent rAF sample (keeps riverStats active during check)
        const metrics = await collectStopMetrics(cdp, stop);

        // Hide debug stats overlay so screenshot reflects pure user view
        await setStatsOverlayVisible(cdp, false);
        // Wait 2 warm paint frames before capture
        await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);

        const shot = await cdp.send("Page.captureScreenshot", { format: "png" }, 30000);
        const pngName = `${args.label}_${vp.name}_${stopSlug}.png`;
        const pngPath = path.join(args.out, pngName);
        writeFileSync(pngPath, Buffer.from(shot.data, "base64"));

        await setStatsOverlayVisible(cdp, true);

        const rec = {
          label: args.label,
          viewportName: vp.name,
          stop,
          url: navUrl,
          pngPath,
          consoleErrors: [...currentErrors],
          consoleErrorCount: currentErrors.length,
          ...metrics,
        };
        stopResults.push(rec);

        const h = metrics.hud || {};
        console.log(
          `ok | s=${h.s ?? "?"} Q${h.tier ?? "?"} dpr=${h.dpr?.toFixed?.(2) ?? "?"} ` +
          `hudFps=${h.fps ?? "-"} rafFps=${metrics.rafFps ?? "-"} p95=${h.p95 ?? "-"}ms ` +
          `calls=${h.calls ?? "-"} tri=${h.triangles ? Math.round(h.triangles / 1000) + "k" : "-"} ` +
          `ovfX=${metrics.overflowX} touch<44=${metrics.touchTargetUnder44Count} errs=${currentErrors.length}`
        );
      }
    }
  } finally {
    if (cdp) cdp.close();
    killEdgeTree(proc.pid);
    await sleep(300);
    cleanupStrayProfileEdge();
  }

  // Run Python pixel-quality pass on all captured PNGs
  console.log("[eval] Running Python pixel-quality pass...");
  const pngPaths = stopResults.map((r) => r.pngPath);
  const pixelMap = runPythonPixelAnalysis(pngPaths);
  for (const r of stopResults) {
    r.pixels = pixelMap[r.pngPath] || null;
  }

  const remainingEdge = countRemainingProfileEdge();
  const report = {
    label: args.label,
    url: args.url,
    timestamp: new Date().toISOString(),
    totalConsoleErrors: allConsoleErrors.length,
    allConsoleErrors,
    remainingEvalEdgePids: remainingEdge,
    stops: stopResults,
  };

  const reportPath = path.join(args.out, `${args.label}_report.json`);
  writeFileSync(reportPath, JSON.stringify(report, null, 2));

  console.log(`\n[eval] Wrote report: ${reportPath}`);
  console.log(`[eval] Remaining qa-eval-edge msedge.exe PIDs: ${remainingEdge}`);
  console.log(`[eval] Total console errors: ${allConsoleErrors.length}`);
  if (remainingEdge !== 0) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error("[eval] FAILED:", err);
  cleanupStrayProfileEdge();
  process.exit(1);
});
