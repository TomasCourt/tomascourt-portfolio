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
const waterForCamera = (s: number) => camWater[clamp(Math.round(s - CW_MIN), 0, camWater.length - 1)];

/** Height above the water, by place on the river. */
const HEIGHT: ReadonlyArray<readonly [number, number]> = [
  [0, 20], [110, 12], [220, 10.5], [560, 11.5], [700, 10.5], [1600, 10], [1900, 9], [2350, 11],
  [2650, 14], [2800, 19], [2930, 24],
];
const BACK = 38;
const HERO_AT = 72;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class CameraRig {
  s = 0;
  private px = 0;
  private py = 0;
  private tx = 0;
  private ty = 0;
  private intro = 1;
  private pos = new Vector3();
  private target = new Vector3();
  private heroTarget = new Vector3();
  private dir = new Vector3();
  private lat = 0;

  constructor(
    readonly camera: PerspectiveCamera,
    private pois: POI[],
  ) {
    const f = frameAt(-120);
    this.heroTarget.set(f.x, 288, f.z);
  }

  setPointer(x: number, y: number) {
    this.tx = x;
    this.ty = y;
  }

  jump(s: number) {
    this.s = s;
  }

  update(targetS: number, dt: number, time: number, reducedMotion: boolean) {
    this.s += (targetS - this.s) * (reducedMotion ? 1 : damp(4.2, dt));
    this.intro = Math.max(0, this.intro - dt / 3.2);
    this.px += (this.tx - this.px) * damp(2.5, dt);
    this.py += (this.ty - this.py) * damp(2.5, dt);
    const s = this.s;

    // which point of interest are we passing?
    let poi: POI | null = null;
    let w = 0;
    for (const p of this.pois) {
      const k = (1 - smoothstep(p.range * 0.3, p.range, Math.abs(s - p.s))) * p.strength;
      if (k > w) {
        w = k;
        poi = p;
      }
    }

    const camS = Math.max(s - BACK, HERO_AT);
    const f = frameAt(camS);
    const R = halfWidth(camS);
    const wantLat = poi ? -poi.side * Math.min(R * 0.45, 7) * (w / Math.max(poi.strength, 0.01)) : 0;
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
    this.pos.y += Math.sin(time * 0.6) * 0.12;

    // downstream view, pulled towards the point of interest
    const ahead = s + 12;
    const fa = frameAt(ahead);
    this.target.set(fa.x, waterForCamera(ahead) + keyed(HEIGHT, s) * 0.42, fa.z);
    if (poi) this.target.lerp(poi.pos, w);

    // blend from the hero shot (looking back up at the peak) by turning, not by sliding the target
    this.dir.copy(this.target).sub(this.pos).normalize();
    let yaw = Math.atan2(this.dir.x, this.dir.z);
    let pitch = Math.asin(clamp(this.dir.y, -1, 1));
    if (heroW > 0) {
      const hd = this.heroTarget.clone().sub(this.pos).normalize();
      const yawH = Math.atan2(hd.x, hd.z);
      const pitchH = Math.asin(clamp(hd.y, -1, 1));
      let delta = wrap(yaw - yawH);
      if (delta < 0) delta += Math.PI * 2;
      yaw = yawH + delta * turn;
      pitch = lerp(pitchH, pitch, turn);
    }
    yaw -= this.px * 0.06;
    pitch += this.py * 0.04;
    this.dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    this.camera.position.copy(this.pos);
    this.target.copy(this.pos).add(this.dir);
    this.camera.lookAt(this.target);
  }
}

function intro(t: number) {
  return t * t * (3 - 2 * t);
}
