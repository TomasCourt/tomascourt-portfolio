// The boat: the camera follows the river a little upstream of the point the page is showing,
// turns towards whatever is on the bank, and starts the trip looking back at the spring.

import { PerspectiveCamera, Vector3 } from "three";
import type { POI } from "./landmarks";
import { S } from "./layout";
import { clamp, damp, keyed, lerp, smoothstep } from "./math";
import { frameAt, halfWidth, heightAt, waterLevel } from "./river";

const CW_MIN = -120;
const CW_MAX = 3500;
const camWater = new Float32Array(CW_MAX - CW_MIN + 1);
{
  // highest water slightly upstream, then smoothed: the boat glides over the waterfalls
  const raw = new Float32Array(camWater.length);
  for (let i = 0; i < raw.length; i++) raw[i] = waterLevel(CW_MIN + i - 18);
  const k = 26;
  for (let i = 0; i < raw.length; i++) {
    let sum = 0;
    let n = 0;
    for (let j = -k; j <= k; j++) {
      const idx = i + j;
      if (idx < 0 || idx >= raw.length) continue;
      sum += raw[idx];
      n++;
    }
    camWater[i] = Math.max(sum / n, waterLevel(CW_MIN + i) + 0.5);
  }
}
/** Interpolated, so the boat glides instead of stepping a little every metre. */
const waterForCamera = (s: number) => {
  const f = clamp(s - CW_MIN, 0, camWater.length - 1.0001);
  const i = Math.floor(f);
  return camWater[i] + (camWater[i + 1] - camWater[i]) * (f - i);
};

/** Height above the water, by place on the river. */
const HEIGHT: ReadonlyArray<readonly [number, number]> = [
  [0, 17], [110, 11], [168, 15], [212, 8.5], [293, 14], [340, 9], [424, 14], [484, 8.5], [560, 11.5], [700, 10.5], [1600, 9.6], [1700, 6.2], [1844, 6.4], [1950, 7.6], [2100, 6.8], [2350, 9.2], [2490, 8.0],
  [2650, 14], [2800, 19], [2930, 24],
];
const BACK = 38;
const HERO_AT = 72;
/** Metres over which the boat eases away from the opening mooring, instead of starting at full speed. */
const CAST_OFF = 34;
/** Fastest the view may turn, in radians per second (4.2 degrees per frame at 60 Hz). */
const MAX_TURN = (252 * Math.PI) / 180;
/** Below this the view counts as settled, in radians per second. */
const SETTLED = (0.25 * Math.PI) / 180;

/** How far the opening view turns away from the peak, in radians. */
const ASIDE = 0.23;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** max(a, b) with a rounded corner `k` wide on each side. Exact outside it. */
const softMax = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1);
  return lerp(b, a, h) + k * h * (1 - h);
};

export class CameraRig {
  s = 0;
  private px = 0;
  private py = 0;
  private tx = 0;
  private ty = 0;
  private intro = 1;
  private pos = new Vector3();
  private target = new Vector3();
  private peakDir = new Vector3();
  private heroTarget = new Vector3();
  private dir = new Vector3();
  private lat = 0;
  private poiMix = new Vector3();
  /** the way the boat is actually facing: turns towards the wanted view at a bounded rate */
  private gazeYaw = 0;
  private gazePitch = 0;
  private gazeReady = false;
  /** false while the view is still visibly turning */
  settled = true;

  constructor(
    readonly camera: PerspectiveCamera,
    private pois: POI[],
  ) {
    const f = frameAt(-120);
    this.heroTarget.set(f.x - 12, 269, f.z);
  }

  setPointer(x: number, y: number) {
    this.tx = x;
    this.ty = y;
  }

  jump(s: number) {
    this.s = s;
    this.gazeReady = false;
  }

  update(targetS: number, dt: number, time: number, reducedMotion: boolean) {
    this.s += (targetS - this.s) * (reducedMotion ? 1 : damp(4.2, dt));
    this.intro = reducedMotion ? 0 : Math.max(0, this.intro - dt / 3.2);
    this.px += (this.tx - this.px) * damp(2.5, dt);
    this.py += (this.ty - this.py) * damp(2.5, dt);
    const s = this.s;

    // Points of interest nearby. Blend all of them by weight: picking only the strongest made the
    // view snap from one bank to the other where two neighbours' weights crossed.
    let wSum = 0;
    let miss = 1; // product of (1 - k): the combined pull stays below 1 and changes smoothly
    let missPortrait = 1;
    let side = 0;
    this.poiMix.set(0, 0, 0);
    for (const p of this.pois) {
      const d = Math.abs(s - p.s);
      if (d >= p.range) continue;
      const k = (1 - smoothstep(p.range * 0.3, p.range, d)) * p.strength;
      if (k <= 0) continue;
      wSum += k;
      miss *= 1 - k;
      // In portrait, boost pull on approach and release smoothly as the boat passes abeam.
      const ahead = 1 - smoothstep(p.s + 4, p.s + 42, s);
      const kp = Math.min(0.95, k + (1 - k) * 0.85 * (1 - smoothstep(p.range * 0.45, p.range, d)) * ahead);
      missPortrait *= 1 - kp;
      this.poiMix.addScaledVector(p.pos, k);
      side += p.side * k * (k / Math.max(p.strength, 0.01));
    }
    const w = 1 - miss;
    const wPortrait = 1 - missPortrait;

    const coast = smoothstep(2570, 2770, s);
    const portrait = 1 - smoothstep(0.65, 1.3, this.camera.aspect);
    const prox = keyed([[0, 0], [1620, 0], [1844, 14], [2080, 10], [2392, 8], [2580, 0]], s);
    const camS = softMax(s - (BACK - prox) - coast * (s - 2690), HERO_AT, CAST_OFF);
    const f = frameAt(camS);
    const R = halfWidth(camS);
    const wantLat = wSum > 0 ? -Math.min(R * 0.45, 7) * (side / wSum) : 0;
    this.lat += (wantLat - this.lat) * damp(1.5, dt);

    const heroW = 1 - smoothstep(0, S.origin, s);
    const turn = 1 - heroW;
    const ease = intro(this.intro);
    let y = waterForCamera(camS) + keyed(HEIGHT, s) + Math.sin(turn * Math.PI) * 4 + ease * 10;
    this.pos.set(f.x + f.rx * this.lat, y, f.z + f.rz * this.lat);
    // the boat drifts back a little during the intro
    this.pos.x -= f.tx * ease * 30;
    this.pos.z -= f.tz * ease * 30;
    const ground = heightAt(camS, this.lat);
    if (this.pos.y < ground + 3) this.pos.y = ground + 3;
    if (!reducedMotion) this.pos.y += Math.sin(time * 0.6) * 0.12;

    // downstream view, pulled towards the point of interest
    // The opening turn must never aim through the camera itself.
    const ahead = Math.max(camS + 32, s + 12);
    const fa = frameAt(ahead);
    this.target.set(fa.x, waterForCamera(ahead) + keyed(HEIGHT, s) * 0.42, fa.z);
    if (wSum > 0) {
      const pull = lerp(w, wPortrait, portrait * (1 - coast));
      this.target.lerp(this.poiMix.multiplyScalar(1 / wSum), pull);
    }
    // blend from the hero shot (looking back up at the peak) by turning, not by sliding the target
    this.dir.copy(this.target).sub(this.pos).normalize();
    let yaw = Math.atan2(this.dir.x, this.dir.z);
    let pitch = Math.asin(clamp(this.dir.y, -1, 1));
    if (heroW > 0) {
      const hd = this.peakDir.copy(this.heroTarget).sub(this.pos).normalize();
      // On a wide screen the name takes the left: turn so that the gap of light opens beside it.
      const yawH = Math.atan2(hd.x, hd.z) + ASIDE * (1 - portrait);
      const pitchH = Math.asin(clamp(hd.y, -1, 1));
      let delta = wrap(yaw - yawH);
      if (delta < 0) delta += Math.PI * 2;
      yaw = yawH + delta * turn;
      pitch = lerp(pitchH, pitch, turn);
    }
    // Keep the subject above the reading area in portrait (phone & tablet).
    pitch -= portrait * keyed([[0,0.08],[100,0.02],[600,0.125],[1220,0.135],[1660,0.075],[1940,0.15],[2580,0.12],[2730,0]],s);
    // Keep the lamp above the contact card, clear of the progress rail.
    const beacon = this.pois.find(p => p.s === S.mouth);
    if (coast && beacon) {
      const delta = this.peakDir.copy(beacon.pos).sub(this.pos);
      const half = Math.tan(this.camera.fov * Math.PI / 360);
      const offset = Math.atan(half * this.camera.aspect * lerp(0.64, 0.29, portrait));
      const bearing = Math.atan2(delta.x, delta.z) + offset;
      yaw += wrap(bearing - yaw) * coast;
      const lampPitch = Math.atan2(delta.y, Math.hypot(delta.x, delta.z) * Math.cos(offset));
      pitch = lerp(pitch, lampPitch - Math.atan(half * lerp(0.46, 0.62, portrait)), coast);
    }
    // Ease the final direction, not the point looked at. A point 30 m away sweeps past the boat
    // on a fast scroll, and chasing it swung the view by up to 97 degrees in one frame.
    if (!this.gazeReady || reducedMotion) {
      this.gazeYaw = yaw;
      this.gazePitch = pitch;
      this.gazeReady = this.settled = true;
    } else {
      const k = damp(5, dt);
      let turnYaw = wrap(yaw - this.gazeYaw) * k;
      let turnPitch = (pitch - this.gazePitch) * k;
      const turned = Math.hypot(turnYaw * Math.cos(this.gazePitch), turnPitch);
      const limit = MAX_TURN * dt;
      if (turned > limit) {
        turnYaw *= limit / turned;
        turnPitch *= limit / turned;
      }
      this.gazeYaw = wrap(this.gazeYaw + turnYaw);
      this.gazePitch += turnPitch;
      this.settled = turned < SETTLED * dt;
    }
    yaw = this.gazeYaw;
    pitch = this.gazePitch;
    if (!reducedMotion) {
      yaw -= this.px * 0.046;
      pitch += this.py * 0.028;
    }
    this.dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    this.camera.position.copy(this.pos);
    this.target.copy(this.pos).add(this.dir);
    this.camera.lookAt(this.target);
  }
}

function intro(t: number) {
  return t * t * (3 - 2 * t);
}
