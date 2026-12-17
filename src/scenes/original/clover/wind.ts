// Original scene for this project (not derived from any other work).
//
// The breeze over the meadow: a few travelling waves plus gust bands that roll across the field.
// Every term is an integer harmonic of the loop, so the wind at t and t + LOOP is the same.
import { TAU } from '../../kit/math.js';

export const LOOP = 60;
export const W = TAU / LOOP;

// amplitude, harmonic n, spatial wavenumber k (per world unit), phase
const BREEZE = [
  [0.46, 3, 0.55, 0.3],
  [0.28, 5, 1.05, 1.7],
  [0.15, 8, 1.8, 4.1],
  [0.07, 13, 3.0, 2.2],
];

/** Travelling breeze, about -1..1. Waves move to the right (+x). */
export function breeze(x: number, t: number): number {
  let s = 0;
  for (let i = 0; i < BREEZE.length; i++) {
    const h = BREEZE[i];
    s += h[0] * Math.sin(h[2] * x - h[1] * W * t + h[3]);
  }
  return s;
}

/** Gust bands: narrow ridges of stronger wind travelling right, 0..1. */
export function gust(x: number, t: number): number {
  const s = Math.sin(0.42 * x - 2 * W * t + 0.8);
  if (s <= 0) return 0;
  const s2 = s * s;
  return s2 * s2 * s2;
}

/** Total lean of the wind at x: a mean drift to the right, the breeze and the gusts. */
export function wind(x: number, t: number): number {
  return 0.3 + breeze(x, t) + 0.85 * gust(x, t);
}

/**
 * Steady-state answer of a damped spring driven by the breeze at one place: every breeze harmonic is
 * scaled and delayed by the spring's transfer function, so the plant lags and rings like a real stem
 * yet stays an exact function of t.
 */
export class SpringSway {
  private amp: Float64Array;
  private n: Float64Array;
  private ph: Float64Array;
  constructor(x: number, periodS: number, zeta: number) {
    const w0 = TAU / periodS;
    const m = BREEZE.length;
    this.amp = new Float64Array(m); this.n = new Float64Array(m); this.ph = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const [a, n, k, p] = BREEZE[i];
      const r = (n * W) / w0;
      const re = 1 - r * r, im = 2 * zeta * r;
      const gain = 1 / Math.hypot(re, im);
      const lag = Math.atan2(im, re);
      // a sin(kx - nWt + p) = a sin(nWt + (pi - kx - p))
      this.amp[i] = a * gain;
      this.n[i] = n;
      this.ph[i] = Math.PI - k * x - p - lag;
    }
  }
  at(t: number): number {
    let s = 0;
    for (let i = 0; i < this.amp.length; i++) s += this.amp[i] * Math.sin(this.n[i] * W * t + this.ph[i]);
    return s;
  }
}

/** Distance from a to b going forward around the loop, 0..LOOP. */
export function since(t: number, t0: number): number {
  const d = (t - t0) % LOOP;
  return d < 0 ? d + LOOP : d;
}
