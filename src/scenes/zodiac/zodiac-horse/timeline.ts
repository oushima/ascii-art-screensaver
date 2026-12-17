// Original scene for this project (not derived from any other work).
// The story of one loop, as tables: running speed, distance run (the ground scroll), the gallop
// phase (an integer number of strides per loop) and the two big moments, the rear with its ring of
// fire and the leap over a wall of flame.
import { LOOP, smooth, wrapT } from './common.js';

const HZ = 120;
const N = LOOP * HZ;

// [time, speed] keys (world units per second); the loop wraps from the last key to the first
const SPEED: number[] = [
  0, 2.3, 16.5, 2.3, 19.6, 1.0, 20.9, 0.12, 24.9, 0.12, 25.9, 1.0, 28.2, 2.3,
  36.6, 2.3, 38.3, 2.75, 41.2, 2.75, 43.4, 2.3, 60, 2.3,
];

// the big moments (seconds in the loop)
export const REAR_IN0 = 20.6, REAR_IN1 = 21.9, REAR_OUT0 = 24.25, REAR_OUT1 = 25.15;
export const RING_T = 22.15; // the ring of fire erupts at the top of the rear
export const STRIKE_T = 25.1; // forehooves slam down
export const TAKEOFF = 39.25, LAND = 40.75; // the leap
export const LEAP_MID = (TAKEOFF + LAND) / 2;
export const WALL_RISE = 36.8; // the wall of flame bursts out of the ground ahead
export const DUTY = 0.3; // fraction of a stride a hoof is on the ground
/** Stride offsets of the four hooves in a transverse gallop: near hind, far hind, near fore, far fore. */
export const LEG_OFF = [0.0, 0.11, 0.37, 0.48];

function speedAt(t: number): number {
  const k = SPEED;
  for (let i = 0; i + 2 < k.length; i += 2) {
    if (t <= k[i + 2]) return k[i + 1] + (k[i + 3] - k[i + 1]) * smooth(k[i], k[i + 2], t);
  }
  return k[1];
}

export class Timeline {
  readonly v = new Float64Array(N + 1);
  readonly S = new Float64Array(N + 1); // distance run since t = 0
  readonly P = new Float64Array(N + 1); // strides since t = 0
  readonly D: number; // distance per loop
  readonly strides: number; // strides per loop (integer)
  private fScale = 1;

  constructor() {
    for (let i = 0; i <= N; i++) this.v[i] = speedAt(i / HZ);
    const f = (i: number) => 0.9 + 0.28 * this.v[i];
    let s = 0, p = 0;
    this.S[0] = 0; this.P[0] = 0;
    for (let i = 1; i <= N; i++) {
      s += (0.5 * (this.v[i - 1] + this.v[i])) / HZ;
      p += (0.5 * (f(i - 1) + f(i))) / HZ;
      this.S[i] = s; this.P[i] = p;
    }
    this.D = s;
    this.strides = Math.round(p);
    this.fScale = this.strides / p;
    for (let i = 0; i <= N; i++) this.P[i] *= this.fScale;
  }

  private lookup(a: Float64Array, t: number, perLoop: number): number {
    const lap = Math.floor(t / LOOP);
    const x = (t - lap * LOOP) * HZ;
    const i = Math.min(N - 1, Math.floor(x)), f = x - i;
    return lap * perLoop + a[i] + (a[i + 1] - a[i]) * f;
  }
  speed(t: number): number { return this.lookup(this.v, t, 0); }
  dist(t: number): number { return this.lookup(this.S, t, this.D); }
  phase(t: number): number { return this.lookup(this.P, t, this.strides); }
  freq(t: number): number { return (0.9 + 0.28 * this.speed(t)) * this.fScale; }
  /** Time (any lap) at which the stride count reaches p. */
  phaseTime(p: number): number {
    const lap = Math.floor(p / this.strides);
    const q = p - lap * this.strides;
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.P[m] <= q) lo = m; else hi = m; }
    const seg = this.P[hi] - this.P[lo];
    return lap * LOOP + (lo + (seg > 1e-12 ? (q - this.P[lo]) / seg : 0)) / HZ;
  }
}

/** 0..1 weight of the rear pose. */
export function rearW(t: number): number {
  const u = wrapT(t);
  return smooth(REAR_IN0, REAR_IN1, u) * (1 - smooth(REAR_OUT0, REAR_OUT1, u));
}
/** 0..1 weight of the leap pose. */
export function leapW(t: number): number {
  const u = wrapT(t);
  return smooth(TAKEOFF - 0.45, TAKEOFF, u) * (1 - smooth(LAND, LAND + 0.42, u));
}
/** Progress through the air, 0 at takeoff and 1 at landing (clamped). */
export function leapU(t: number): number {
  const u = (wrapT(t) - TAKEOFF) / (LAND - TAKEOFF);
  return u < 0 ? 0 : u > 1 ? 1 : u;
}
