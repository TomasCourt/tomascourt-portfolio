/** Slowest cadence the river may settle to when nobody is scrolling. */
const IDLE_MS = 1000 / 30;
/** A gap this long is a background tab or a debugger, not a slow frame. */
const PAUSE_MS = 1000;
const WINDOW_MS = 900;

export interface FrameWindow {
  /** 90th percentile of the time between frames, in ms */
  p90: number;
  /** how long the window lasted, in ms */
  ms: number;
}

const percentile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
};

/** Decides which display refreshes get drawn, and measures the ones that matter. */
export class FrameClock {
  /** time between display refreshes, in ms */
  period = 1000 / 60;
  private tick = -Infinity;
  private drew = true;
  private refreshes: number[] = [];
  private skipped = 0;
  private previous = -Infinity;
  private intervals: number[] = [];
  private sampled = 0;

  /** Forget everything measured. Use after a pause. */
  reset() {
    this.tick = this.previous = -Infinity;
    this.refreshes.length = this.intervals.length = 0;
    this.sampled = this.skipped = 0;
  }

  /** Leave the next interval out: this frame loaded something or changed quality. */
  skip() {
    this.previous = -Infinity;
  }

  /** Call on every display refresh. True when this one should be drawn. */
  due(now: number, active: boolean, force: boolean) {
    // Only refreshes that follow an undrawn one show the real rate of the display:
    // after a heavy frame the browser may have missed one.
    const gap = now - this.tick;
    if (!this.drew && gap > 2 && gap < 60) {
      this.refreshes.push(gap);
      if (this.refreshes.length === 16) {
        this.period = percentile(this.refreshes, 0.5);
        this.refreshes.length = 0;
      }
    }
    this.tick = now;
    this.skipped++;
    // Idle frames land on whole refreshes. A fixed 24 fps alternated 33 and 50 ms at 60 Hz.
    // The bias keeps 75 and 165 Hz, which fall right between two counts, from flickering.
    const every = Math.max(1, Math.round(IDLE_MS / this.period - 0.1));
    this.drew = force || active || this.skipped >= every;
    if (this.drew) this.skipped = 0;
    return this.drew;
  }

  /** Call after drawing. Returns a window of measurements about once per second of movement. */
  sample(now: number, active: boolean): FrameWindow | undefined {
    if (!active) {
      this.previous = -Infinity;
      return;
    }
    const elapsed = now - this.previous;
    this.previous = now;
    // The first frame of each gesture has no useful interval.
    if (!Number.isFinite(elapsed) || elapsed <= 0) return;
    if (elapsed > PAUSE_MS) {
      this.intervals.length = this.sampled = 0;
      return;
    }
    this.intervals.push(elapsed);
    this.sampled += elapsed;
    if (this.sampled < WINDOW_MS) return;
    const window = { p90: percentile(this.intervals, 0.9), ms: this.sampled };
    this.intervals.length = this.sampled = 0;
    return window;
  }
}
