// Picks how much the scene draws. It aims for steady frames, not for the highest level that
// is merely watchable: a level that misses frames is dropped quickly and not retried for a
// while, and a richer one is only tried with proven headroom.

import type { FrameWindow } from "./frameClock";

/** Never chase more than 60 fps: a 144 Hz screen should not cost image quality. */
const FASTEST = 1000 / 60;
const KEY = "river-quality-v5";

export class Governor {
  private slow = 0;
  private steady = 0;
  private failures: number[] = [];
  private blockedUntil: number[] = [];

  constructor(
    public tier: number,
    readonly floor: number,
    readonly ceiling: number,
  ) {}

  /**
   * Feed one window of measurements. `gpu` is the time the GPU needed per frame, where the
   * browser can tell. Returns true when the level dropped.
   */
  read(window: FrameWindow, period: number, now: number, gpu?: number): boolean {
    const target = Math.max(period, FASTEST);
    if (window.p90 > target * 1.25) {
      this.steady = 0;
      if (++this.slow < 2 || this.tier <= this.floor) return false;
      this.slow = 0;
      const failed = this.tier--;
      this.failures[failed] = (this.failures[failed] ?? 0) + 1;
      // One bad spell may be another program. Twice is this machine.
      this.blockedUntil[failed] = this.failures[failed] > 1 ? Infinity : now + 60000;
      return true;
    }
    this.slow = 0;
    if (gpu !== undefined && gpu > target * 0.55) this.steady = 0;
    // Without GPU times a steady frame rate hides how close to the edge it is: ask for longer.
    else this.steady += window.ms * (gpu === undefined ? 0.5 : 1);
    return false;
  }

  /** Try the next level up. Call only while nothing moves, so the change is not seen as a hitch. */
  rise(now: number): boolean {
    if (this.steady < 5000 || this.tier >= this.ceiling) return false;
    if (now < (this.blockedUntil[this.tier + 1] ?? 0)) return false;
    this.steady = 0;
    this.tier++;
    return true;
  }

  /** The current level has held long enough to start there next time. */
  get proven() {
    return this.steady >= 3000;
  }
}

/** Remembered per GPU and pixel density: docking a laptop should not inherit the wrong level. */
export function rememberedTier(machine: string): number | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (saved?.machine === machine && Number.isInteger(saved.tier)) return saved.tier;
  } catch { /* storage may be blocked */ }
}

export function rememberTier(machine: string, tier: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ machine, tier }));
  } catch { /* optional */ }
}

/** Milliseconds of GPU work per frame, where the browser exposes them (Chrome and Edge on desktop). */
export class GpuTimer {
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private waiting: WebGLQuery[] = [];
  private free: WebGLQuery[] = [];
  private open?: WebGLQuery;
  private times: number[] = [];

  constructor(private gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }

  begin() {
    if (!this.ext || this.waiting.length > 3) return;
    this.open = this.free.pop() ?? this.gl.createQuery() ?? undefined;
    if (this.open) this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.open);
  }

  end() {
    if (!this.ext) return;
    if (this.open) {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.waiting.push(this.open);
      this.open = undefined;
    }
    const disjoint = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.waiting.length && this.gl.getQueryParameter(this.waiting[0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.waiting.shift()!;
      if (!disjoint) this.times.push(this.gl.getQueryParameter(query, this.gl.QUERY_RESULT) / 1e6);
      this.free.push(query);
    }
  }

  /** 90th percentile since the last call, or undefined without enough readings. */
  take(): number | undefined {
    const times = this.times.sort((a, b) => a - b);
    this.times = [];
    return times.length < 4 ? undefined : times[Math.floor(times.length * 0.9)];
  }

  /** The old queries died with the context. */
  lost() {
    this.waiting.length = this.free.length = this.times.length = 0;
    this.open = undefined;
  }
}
