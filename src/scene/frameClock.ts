const idleInterval = 1000 / 24;

/** Keep the idle clock independent of the active performance samples. */
export class FrameClock {
  private deadline = -Infinity;
  private previous = -Infinity;
  private lastActive = -Infinity;
  private sampleMs = 0;
  private frames = 0;
  private stable = 0;
  private low = 0;

  reset() {
    this.deadline = this.previous = this.lastActive = -Infinity;
    this.sampleMs = this.frames = this.stable = this.low = 0;
  }

  due(now: number, active: boolean, force: boolean) {
    if (force || active || now - this.deadline > idleInterval) this.deadline = now;
    if (!active && now + 0.5 < this.deadline) return false;
    // Preserve fractional time between display refreshes.
    this.deadline += idleInterval;
    return true;
  }

  sample(now: number, active: boolean) {
    if (!active) {
      this.previous = -Infinity;
      return;
    }
    const elapsed = now - this.previous;
    if (now - this.lastActive > 3000 || (Number.isFinite(elapsed) && elapsed > 350)) this.reset();
    this.previous = this.lastActive = now;
    // Skip the first frame of each gesture, keeping short bursts in the same window.
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 350) return;
    this.sampleMs += elapsed;
    this.frames++;
    if (this.sampleMs < 900) return;
    const fps = 1000 * this.frames / this.sampleMs;
    this.sampleMs = this.frames = 0;
    return fps;
  }

  nextTier(fps: number, tier: number, ceiling: number, floor = 0) {
    this.stable = fps > 55 ? this.stable + 1 : 0;
    if (fps < (tier > 1 ? 35 : 25)) {
      this.low++;
      if (this.low >= 2) {
        this.low = 0;
        return Math.max(floor, tier - 1);
      }
      return tier;
    }
    this.low = 0;
    if (this.stable < 2) return tier;
    this.stable = 0;
    return Math.min(ceiling, tier + 1);
  }
}
