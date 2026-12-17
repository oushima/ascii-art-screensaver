// Original scene for this project (not derived from any other work).
// Shared pieces of the water scenes (Rat of Water, Pig of Water): a camera that can cast rays back
// into the world, value noise that repeats exactly in x (the world scrolls one period per loop),
// and a small spring integrator used to precompute smooth, lagging motion channels at create().
import { Raster, CH, CW } from '../../dragon/raster.js';
import { mulberry32 } from '../../kit/math.js';
import type { Grid } from '../../scene.js';

export type Rgb = [number, number, number];

// ---- value noise on a 256x256 lattice; x may wrap with an integer lattice period
const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0x7a7e5);
  for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
}
/** Value noise in [0,1]. `px` is the period of the lattice in x (integer, 1..256). */
export function noiseP(x: number, y: number, px: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  let x0 = xi % px; if (x0 < 0) x0 += px;
  const x1 = x0 + 1 === px ? 0 : x0 + 1;
  const y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | x0], b = LAT[y0 | x1], c = LAT[y1 | x0], d = LAT[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Plain value noise (no wrap needed: screen space or sky). */
export function noise(x: number, y: number): number { return noiseP(x, y, 256); }

/** Integer hash to [0,1). */
export function ihash(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const frac = (x: number) => x - Math.floor(x);
export const wrapT = (t: number, L: number) => ((t % L) + L) % L;

/**
 * Camera: a point it looks at (cx, cy, cz), yaw and pitch (Raster conventions), the projection scale
 * and the camera distance. Also casts rays from a screen pixel back into the world.
 */
export class Cam {
  cx = 0; cy = 0; cz = 0; yaw = 0; pitch = 0; scale = 100; camD = 10;
  midX = 0; midY = 0;
  // world-space eye and rotation
  ex = 0; ey = 0; ez = 0;
  private cyw = 1; private syw = 0; private cp = 1; private sp = 0;
  /** world direction pointing from the scene towards the eye */
  vx = 0; vy = 0; vz = -1;
  /** world-space right and up vectors of the screen */
  rx = 1; ry = 0; rz = 0;

  begin(r: Raster, g: Grid) {
    r.camD = this.camD;
    r.begin(g, this.scale, this.yaw, this.pitch, 0);
    this.midX = (g.cols * CW) / 2; this.midY = (g.rows * CH) / 2;
    this.cyw = Math.cos(this.yaw); this.syw = Math.sin(this.yaw);
    this.cp = Math.cos(this.pitch); this.sp = Math.sin(this.pitch);
    // eye = C + Rinv (0, 0, -camD)
    this.toWorld(0, 0, -this.camD);
    this.ex = this.cx + this.o0; this.ey = this.cy + this.o1; this.ez = this.cz + this.o2;
    this.toWorld(0, 0, -1); this.vx = this.o0; this.vy = this.o1; this.vz = this.o2;
    this.toWorld(1, 0, 0); this.rx = this.o0; this.ry = this.o1; this.rz = this.o2;
  }
  o0 = 0; o1 = 0; o2 = 0;
  /** Rotate a view-space vector back to world space into o0..o2. */
  toWorld(x1: number, y1: number, z2: number) {
    const y = this.cp * y1 + this.sp * z2;
    const z1 = -this.sp * y1 + this.cp * z2;
    this.o0 = this.cyw * x1 - this.syw * z1;
    this.o1 = y;
    this.o2 = this.syw * x1 + this.cyw * z1;
  }
  /** Ray direction (not normalised) through screen pixel (px, py) into o0..o2. */
  ray(px: number, py: number) {
    const k = 1 / (this.scale * this.camD);
    this.toWorld((px - this.midX) * k, (this.midY - py) * k, 1);
  }
}

/**
 * Critically damped / underdamped springs integrated over several loops so the last loop is
 * periodic. `targets(t, out)` writes the target of each channel. Returns a table of channels x samples.
 */
export function springTable(L: number, hz: number, n: number, freq: number[], damp: number[], targets: (t: number, out: Float64Array) => void): Float32Array {
  const N = Math.round(L * hz);
  const tab = new Float32Array(N * n);
  const x = new Float64Array(n), v = new Float64Array(n), tg = new Float64Array(n);
  targets(0, tg);
  for (let c = 0; c < n; c++) x[c] = tg[c];
  const sub = 4, dt = 1 / (hz * sub);
  for (let lap = 0; lap < 4; lap++) {
    for (let i = 0; i < N; i++) {
      if (lap === 3) for (let c = 0; c < n; c++) tab[i * n + c] = x[c];
      for (let s = 0; s < sub; s++) {
        targets((i * sub + s) * dt, tg);
        for (let c = 0; c < n; c++) {
          const w = TAU_ * freq[c], z = damp[c];
          const a = w * w * (tg[c] - x[c]) - 2 * z * w * v[c];
          v[c] += a * dt; x[c] += v[c] * dt;
        }
      }
    }
  }
  return tab;
}
const TAU_ = Math.PI * 2;

/** Sample channel c of a spring table at time t (linear interpolation, wraps). */
export function sampleTab(tab: Float32Array, n: number, hz: number, L: number, t: number, c: number): number {
  const N = tab.length / n;
  const f = wrapT(t, L) * hz;
  const i0 = Math.floor(f) % N, i1 = (i0 + 1) % N, a = f - Math.floor(f);
  return tab[i0 * n + c] * (1 - a) + tab[i1 * n + c] * a;
}

/** Smooth keyframe track: value at t from (time, value) pairs, eased between keys, periodic in L. */
export function track(keys: number[], L: number, t: number): number {
  const n = keys.length / 2;
  t = wrapT(t, L);
  for (let i = 0; i < n; i++) {
    const ta = keys[i * 2], tb = i + 1 < n ? keys[i * 2 + 2] : keys[0] + L;
    if (t >= ta && t < tb) {
      const va = keys[i * 2 + 1], vb = keys[((i + 1) % n) * 2 + 1];
      const x = (t - ta) / (tb - ta);
      return va + (vb - va) * x * x * (3 - 2 * x);
    }
  }
  // before the first key: interpolate from the last key across the wrap
  const ta = keys[(n - 1) * 2] - L, tb = keys[0];
  const va = keys[(n - 1) * 2 + 1], vb = keys[1];
  const x = (t - ta) / (tb - ta);
  return va + (vb - va) * x * x * (3 - 2 * x);
}

/** Step track: value of the last key at or before t (periodic). Good spring targets. */
export function step(keys: number[], L: number, t: number): number {
  const n = keys.length / 2;
  t = wrapT(t, L);
  let v = keys[(n - 1) * 2 + 1];
  for (let i = 0; i < n; i++) if (t >= keys[i * 2]) v = keys[i * 2 + 1];
  return v;
}
