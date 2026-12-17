// Original scene for this project (not derived from any other work).
// Time base of the snowman scene: the loop, the wind with its big gust, and spring responses that are
// simulated once at load (three laps, the last one kept) so render(t) only looks them up.
import { TAU, mulberry32 } from '../../kit/math.ts';

export const LOOP = 60;
export const W = TAU / LOOP;
export const HZ = 60;
const N = LOOP * HZ;

/** Wrap into the loop and snap to 1/4096 s so t and t + LOOP give bit-identical frames. */
export function wrapTime(t: number): number {
  let tt = t % LOOP;
  if (tt < 0) tt += LOOP;
  tt = Math.round(tt * 4096) / 4096;
  if (tt >= LOOP) tt -= LOOP;
  return tt;
}

/** Signed distance from c to t on the loop circle. */
export function pdist(t: number, c: number): number {
  let d = t - c;
  d -= LOOP * Math.round(d / LOOP);
  return d;
}
function pulse(t: number, c: number, up: number, down: number): number {
  const d = pdist(t, c);
  const s = d < 0 ? up : down;
  return Math.exp(-0.5 * (d / s) * (d / s));
}

export const GUST_T = 30.4;
export const LAND_T = 14.5;
export const LEAVE_T = 31.4;

function windRaw(t: number): number {
  return 0.3 + 0.1 * Math.sin(2 * W * t + 0.7) + 0.07 * Math.sin(5 * W * t + 2.1) + 0.04 * Math.sin(11 * W * t + 0.3)
    + 1.8 * pulse(t, GUST_T, 0.8, 2.1) + 0.45 * pulse(t, 47.5, 0.9, 1.4);
}

export const WIND = new Float32Array(N);
/** Integral of (wind - mean): zero after one loop, so drifts built from it close. */
export const OSC = new Float32Array(N);
export let WMEAN = 0;
export const SWAY = new Float32Array(N);
export const HEADLAG = new Float32Array(N);
export const HAT = new Float32Array(N);
export const HATTILT = new Float32Array(N);
export const LANT = new Float32Array(N);
export const SAG = new Float32Array(N);

{
  const sub = 8, dt = 1 / (HZ * sub);
  let sum = 0;
  for (let i = 0; i < N; i++) { WIND[i] = windRaw(i / HZ); sum += WIND[i]; }
  WMEAN = sum / N;
  let acc = 0;
  for (let i = 0; i < N; i++) { OSC[i] = acc; acc += (WIND[i] - WMEAN) / HZ; }
  // springs
  const wS = TAU / 3.2, zS = 0.18, gS = (0.12 * wS * wS) / 1.7;
  const wH = TAU / 1.4, zH = 0.3;
  const wHat = TAU / 0.85;
  const wT = TAU / 1.1;
  const wL = Math.sqrt(9.8 / 0.45);
  const wG = TAU / 0.55;
  let th = 0, thv = 0, hl = 0, hlv = 0, hat = 0, hatv = 0, ht = 0, htv = 0, ph = 0, phv = 0, sg = 0, sgv = 0;
  for (let lap = 0; lap < 4; lap++) for (let i = 0; i < N; i++) {
    if (lap === 3) { SWAY[i] = th; HEADLAG[i] = hl; HAT[i] = hat; HATTILT[i] = ht; LANT[i] = ph; SAG[i] = sg; }
    for (let s = 0; s < sub; s++) {
      const t = (i * sub + s) * dt;
      const w = windRaw(t) - WMEAN;
      const thA = -wS * wS * th - 2 * zS * wS * thv + gS * w;
      thv += thA * dt; th += thv * dt;
      const hlA = -wH * wH * (hl - th) - 2 * zH * wH * hlv;
      hlv += hlA * dt; hl += hlv * dt;
      const lift = w > 0.75 ? (w - 0.75) * (w - 0.75) : 0;
      const hatA = -wHat * wHat * hat - 2 * 0.25 * wHat * hatv + ((0.2 * wHat * wHat) / 1.0) * lift;
      hatv += hatA * dt; hat += hatv * dt;
      if (hat < 0) { hat = 0; if (hatv < 0) hatv *= -0.35; }
      const htA = -wT * wT * (ht + 0.22 * (w > 0 ? w : 0) * (w > 0.7 ? 1 : 0.3)) - 2 * 0.2 * wT * htv;
      htv += htA * dt; ht += htv * dt;
      const drive = 0.3 * (0.55 + 0.45 * Math.sin(3 * W * t + 0.4)) * Math.sin(45 * W * t);
      const phA = -wL * wL * Math.sin(ph) - 0.55 * phv + 2.4 * w + drive - thA * 6;
      phv += phA * dt; ph += phv * dt;
      const on = t >= LAND_T && t < LEAVE_T ? 1 : 0;
      const sgA = -wG * wG * (sg - on) - 2 * 0.12 * wG * sgv;
      sgv += sgA * dt; sg += sgv * dt;
    }
  }
}

/** Linear lookup in a loop table. */
export function tab(a: Float32Array, t: number): number {
  let x = (t * HZ) % N;
  if (x < 0) x += N;
  const i = Math.floor(x), f = x - i;
  const j = i + 1 >= N ? 0 : i + 1;
  return a[i] + (a[j] - a[i]) * f;
}

/** Smoothstep keyframes; T runs 0..LOOP and V[0] equals V[last]. */
export function keys(T: readonly number[], V: readonly number[], t: number): number {
  for (let i = 1; i < T.length; i++) if (t <= T[i]) {
    const u = (t - T[i - 1]) / (T[i] - T[i - 1]);
    const e = u * u * (3 - 2 * u);
    return V[i - 1] + (V[i] - V[i - 1]) * e;
  }
  return V[V.length - 1];
}

// ---- value noise from a seeded lattice (table lookups, no trig per sample)
const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0x5a0f11);
  for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
}
export function noise2(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | x0], b = LAT[y0 | x1], c = LAT[y1 | x0], d = LAT[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Noise that repeats every p lattice steps in x (p a power of two), for drifts that must close the loop. */
export function noise2p(x: number, y: number, p: number): number {
  const m = p - 1;
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = xi & m, x1 = (xi + 1) & m, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | x0], b = LAT[y0 | x1], c = LAT[y1 | x0], d = LAT[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Integer hash to 0..1. */
export function ihash(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x9e3779b9, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Moonlight dimmed by cloud shadows that sweep across the scene (one lattice period per loop). */
export function cloudLight(x: number, y: number, tt: number): number {
  return 0.62 + 0.55 * noise2p(x * 0.7 - (8 * tt) / LOOP, y * 0.45 + 3.7, 8);
}
