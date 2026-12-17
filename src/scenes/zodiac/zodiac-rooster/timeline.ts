// Original scene for this project (not derived from any other work).
// The rooster's loop as a path: strut to the right, turn round facing us, strut back to the middle,
// turn a little towards us, flap and crow, then strut off to the left and turn round again.
// Tables give position, heading, speed and the step phase (an integer number of strides per loop).
import { LOOP, smooth, wrapT } from './common.js';

const HZ = 120;
const N = LOOP * HZ;
const PI = Math.PI;

export const FLAP0 = 25.0, FLAP1 = 26.6;
export const CROW_IN0 = 26.5, CROW_IN1 = 27.2, CROW_OUT0 = 29.7, CROW_OUT1 = 30.7;
export const CROW_T = 27.25; // the shock of light and the burst of feathers
export const DUTY = 0.62;

interface Seg { t0: number; t1: number; x0: number; x1: number; h0: number; h1: number; act: number }

function trap(u: number, a = 0.12) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const k = 1 / (2 * a * (1 - a));
  if (u < a) return u * u * k * 0.5 * 2 * 0.5 * 2;
  if (u > 1 - a) return 1 - (1 - u) * (1 - u) * k * 0.5 * 2 * 0.5 * 2;
  return (u - a / 2) / (1 - a);
}

export class Timeline {
  readonly x = new Float64Array(N + 1);
  readonly h = new Float64Array(N + 1);
  readonly act = new Float64Array(N + 1); // walking activity 0..1 (0.5 = stepping in place)
  readonly v = new Float64Array(N + 1);
  readonly P = new Float64Array(N + 1);
  readonly strides: number;

  constructor(A: number) {
    const turnA = -PI + 0.55;
    const segs: Seg[] = [
      { t0: 0, t1: 13, x0: -A, x1: A, h0: 0, h1: 0, act: 1 },
      { t0: 13, t1: 15.5, x0: A, x1: A, h0: 0, h1: -PI, act: 0.55 },
      { t0: 15.5, t1: 23, x0: A, x1: 0, h0: -PI, h1: -PI, act: 1 },
      { t0: 23, t1: 24.6, x0: 0, x1: 0, h0: -PI, h1: turnA, act: 0.45 },
      { t0: 24.6, t1: 31, x0: 0, x1: 0, h0: turnA, h1: turnA, act: 0 },
      { t0: 31, t1: 32.6, x0: 0, x1: 0, h0: turnA, h1: -PI, act: 0.45 },
      { t0: 32.6, t1: 45, x0: 0, x1: -A, h0: -PI, h1: -PI, act: 1 },
      { t0: 45, t1: 48, x0: -A, x1: -A, h0: -PI, h1: 0, act: 0.55 },
      { t0: 48, t1: 51, x0: -A, x1: -0.62 * A, h0: 0, h1: 0, act: 1 },
      { t0: 51, t1: 53, x0: -0.62 * A, x1: -0.62 * A, h0: 0, h1: -PI, act: 0.55 },
      { t0: 53, t1: 56.5, x0: -0.62 * A, x1: -A, h0: -PI, h1: -PI, act: 1 },
      { t0: 56.5, t1: LOOP, x0: -A, x1: -A, h0: -PI, h1: 0, act: 0.55 },
    ];
    let si = 0;
    for (let i = 0; i <= N; i++) {
      const t = i / HZ;
      while (si < segs.length - 1 && t > segs[si].t1) si++;
      const s = segs[si];
      const u = (t - s.t0) / (s.t1 - s.t0);
      this.x[i] = s.x0 + (s.x1 - s.x0) * trap(u);
      this.h[i] = s.h0 + (s.h1 - s.h0) * smooth(0, 1, u);
      // activity eases between segments
      const prev = segs[(si + segs.length - 1) % segs.length].act, next = segs[(si + 1) % segs.length].act;
      let a = s.act;
      if (u < 0.08) a = prev + (s.act - prev) * smooth(-0.08, 0.08, u);
      else if (u > 0.92) a = s.act + (next - s.act) * smooth(-0.08, 0.08, u - 1);
      this.act[i] = a;
    }
    for (let i = 0; i <= N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N, i + 1);
      this.v[i] = Math.abs(this.x[b] - this.x[a]) / ((b - a) / HZ);
    }
    let p = 0;
    this.P[0] = 0;
    const f = (i: number) => 1.45 * this.act[i];
    for (let i = 1; i <= N; i++) { p += (0.5 * (f(i - 1) + f(i))) / HZ; this.P[i] = p; }
    this.strides = Math.max(1, Math.round(p));
    const k = this.strides / p;
    for (let i = 0; i <= N; i++) this.P[i] *= k;
    this.fk = k;
  }
  private fk = 1;

  private look(a: Float64Array, t: number) {
    const tt = wrapT(t) * HZ;
    const i = Math.min(N - 1, Math.floor(tt)), f = tt - i;
    return a[i] + (a[i + 1] - a[i]) * f;
  }
  posX(t: number) { return this.look(this.x, t); }
  heading(t: number) { return this.look(this.h, t); }
  speed(t: number) { return this.look(this.v, t); }
  activity(t: number) { return this.look(this.act, t); }
  freq(t: number) { return 1.45 * this.look(this.act, t) * this.fk; }
  phase(t: number) {
    const lap = Math.floor(t / LOOP);
    return lap * this.strides + this.look(this.P, t);
  }
}

export function crowW(t: number) {
  const u = wrapT(t);
  return smooth(CROW_IN0, CROW_IN1, u) * (1 - smooth(CROW_OUT0, CROW_OUT1, u));
}
/** Wing opening 0..1: three beats before the crow, a half spread at the top of the crow. */
export function wingOpen(t: number) {
  const u = wrapT(t);
  const win = smooth(FLAP0 - 0.2, FLAP0 + 0.2, u) * (1 - smooth(FLAP1 - 0.2, FLAP1 + 0.1, u));
  const beat = 0.5 - 0.5 * Math.cos(2 * Math.PI * 1.9 * (u - FLAP0));
  return Math.max(win * beat, 0.35 * crowW(t));
}
