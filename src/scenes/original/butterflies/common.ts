// Original scene for this project (not derived from any other work).
// Shared constants of the moonlit meadow: loop length, lights, camera offset and a periodic value noise.
import { TAU, mulberry32 } from '../../kit/math.js';

export const LOOP = 60; // seconds; every motion closes after one loop
export const W = TAU / LOOP;

export type Rgb = [number, number, number];

const nrm = (x: number, y: number, z: number): Rgb => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
/** Key light: soft sky light from the upper left, towards the viewer. */
export const KEY = nrm(-0.5, 0.72, -0.5);
/** Back light: the moon, behind the meadow at the upper right. */
export const MOON = nrm(0.45, 0.42, 0.78);

/** Camera offset of the current frame (a slow truck and lift); every projection subtracts it. */
export const cam = { x: 0, y: 0, z: 0 };

/** The meadow's wind at a world x: travelling gusts, periodic in the loop. */
export function wind(x: number, t: number): number {
  const g = Math.sin(2 * W * t - 0.32 * x + 0.4);
  return 0.5 * Math.sin(5 * W * t - 0.9 * x) + 0.28 * Math.sin(9 * W * t - 1.7 * x + 1.3) + 0.7 * (g > 0 ? g * g * g : 0) + 0.15;
}

// value noise from a seeded lattice (a table lookup instead of trig per sample)
const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0xb077e5);
  for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
}
export function noise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | x0], b = LAT[y0 | x1], c = LAT[y1 | x0], d = LAT[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Integer hash to 0..1. */
export function h01(a: number, b = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x85ebca6b);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
