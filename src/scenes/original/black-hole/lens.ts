// Original scene for this project (not derived from any other work).
// Light bending around a non-spinning black hole, in units of the horizon radius (Rs = 1).
// A photon leaving radius r at angle psi from the line of sight reaches the viewer with impact parameter
// b(r, psi), using the cosine relation 1 - cos(alpha) = (1 - cos(psi)) (1 - 1/r). The scene needs both
// directions: screen -> disk radius (a table r(b, psi), built once) and 3D point -> screen (forward).
import { TAU, mulberry32 } from '../../kit/math.ts';

export const LOOP = 72;
export const W = TAU / LOOP;
/** critical impact parameter: the edge of the shadow */
export const BC = 1.5 * Math.sqrt(3);

export function wrapTime(t: number): number {
  let tt = t % LOOP;
  if (tt < 0) tt += LOOP;
  tt = Math.round(tt * 4096) / 4096;
  if (tt >= LOOP) tt -= LOOP;
  return tt;
}

export function bOf(r: number, psi: number): number {
  const u = 1 - 1 / r;
  const ca = 1 - (1 - Math.cos(psi)) * u;
  const sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  return (r * sa) / Math.sqrt(u);
}

const NB = 384, NP = 192, BMAX = 48;
const RT = new Float32Array(NB * NP);
{
  for (let j = 0; j < NP; j++) {
    const psi = (j / (NP - 1)) * Math.PI;
    for (let i = 0; i < NB; i++) {
      const b = (i / (NB - 1)) * BMAX;
      let lo = 1.02, hi = 400;
      if (bOf(lo, psi) > b) { RT[j * NB + i] = 1.0; continue; }
      if (bOf(hi, psi) < b) { RT[j * NB + i] = 400; continue; }
      for (let k = 0; k < 40; k++) {
        const m = 0.5 * (lo + hi);
        if (bOf(m, psi) < b) lo = m; else hi = m;
      }
      RT[j * NB + i] = 0.5 * (lo + hi);
    }
  }
}

/** Disk radius whose light arrives at impact parameter b from angle psi (1 = swallowed, 400 = beyond). */
export function rOf(b: number, psi: number): number {
  let x = (b / BMAX) * (NB - 1);
  if (x >= NB - 1.001) return 400;
  if (x < 0) x = 0;
  let y = (psi / Math.PI) * (NP - 1);
  if (y < 0) y = 0; else if (y > NP - 1.001) y = NP - 1.001;
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const a = RT[j * NB + i], c = RT[j * NB + i + 1], d = RT[(j + 1) * NB + i], e = RT[(j + 1) * NB + i + 1];
  return (a + (c - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
}

/** Forward: a 3D point (camera frame, z towards the viewer) to its primary image. out = [X, Y, b]. */
export function project(px: number, py: number, pz: number, out: Float64Array): boolean {
  const r = Math.sqrt(px * px + py * py + pz * pz);
  if (r < 1.05) return false;
  const q = Math.sqrt(px * px + py * py) || 1e-9;
  const psi = Math.acos(Math.max(-1, Math.min(1, pz / r)));
  const b = bOf(r, psi);
  out[0] = (px / q) * b; out[1] = (py / q) * b; out[2] = b;
  return true;
}

// ---- noise (seeded lattice, periodic variant for drifts that close the loop)
const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0xb1ac4);
  for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
}
export function noise2p(x: number, y: number, p: number): number {
  const m = p - 1;
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = xi & m, x1 = (xi + 1) & m, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | x0], b = LAT[y0 | x1], c = LAT[y1 | x0], d = LAT[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function ihash(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x9e3779b9, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Black body-ish colour for a temperature index (0 cold red .. 1 white .. 1.5 blue-white) into out. */
export function heat(x: number, out: Float64Array) {
  if (x < 0) x = 0;
  if (x < 0.35) { const f = x / 0.35; out[0] = 0.35 + 0.3 * f; out[1] = 0.03 + 0.07 * f; out[2] = 0.04 + 0.02 * f; return; }
  if (x < 0.7) { const f = (x - 0.35) / 0.35; out[0] = 0.65 + 0.35 * f; out[1] = 0.1 + 0.32 * f; out[2] = 0.06 + 0.04 * f; return; }
  if (x < 1.0) { const f = (x - 0.7) / 0.3; out[0] = 1; out[1] = 0.42 + 0.4 * f; out[2] = 0.1 + 0.35 * f; return; }
  if (x < 1.3) { const f = (x - 1.0) / 0.3; out[0] = 1 - 0.1 * f; out[1] = 0.82 + 0.12 * f; out[2] = 0.45 + 0.45 * f; return; }
  const f = Math.min(1, (x - 1.3) / 0.4);
  out[0] = 0.9 - 0.25 * f; out[1] = 0.94 - 0.08 * f; out[2] = 0.9 + 0.1 * f;
}
