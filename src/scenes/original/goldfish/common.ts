// Original scene for this project (not derived from any other work).
// Shared constants of the pond: loop length, light, view direction, camera offset and noise helpers.
import { TAU, mulberry32 } from '../../kit/math.js';
export { h01 } from '../butterflies/common.js';

export const LOOP = 72; // seconds; every motion closes after one loop
export const W = TAU / LOOP;
export type Rgb = [number, number, number];

/** The camera looks down on the pond at this angle (radians below the horizontal). */
export const TILT = 0.62;

const nrm = (x: number, y: number, z: number): Rgb => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
/** Key light: high moon, a little to the left and behind the viewer. */
export const KEY = nrm(-0.35, 1, -0.25);
/** Towards the camera (for rims and speculars). */
export const VIEW = nrm(0, Math.sin(TILT), -Math.cos(TILT));
/** Half vector for a tight specular. */
export const HALF = nrm(KEY[0] + VIEW[0], KEY[1] + VIEW[1], KEY[2] + VIEW[2]);

/** Camera offset of the current frame; every projection subtracts it. */
export const cam = { x: 0, y: 0, z: 0 };

// value noise from a seeded lattice
const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0x60df15);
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

/** Value noise whose x lattice wraps every P cells, so scrolling by P per loop closes the loop. */
export function noiseP(x: number, y: number, P: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % P) + P) % P, x1 = (x0 + 1) % P;
  const y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | (x0 & 255)], b = LAT[y0 | (x1 & 255)], c = LAT[y1 | (x0 & 255)], d = LAT[y1 | (x1 & 255)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// offsets of the caustic web for the current frame (set once per frame)
const CO = new Float64Array(4);
export function causticTime(t: number) {
  CO[0] = 1.6 * Math.cos(W * t) + 40; CO[1] = 1.6 * Math.sin(W * t) + 40;
  CO[2] = -1.3 * Math.sin(2 * W * t) + 90; CO[3] = 1.3 * Math.cos(2 * W * t) + 10;
}
/** Caustic light on things under the surface: a bright web that wanders, 0..1. */
export function caustic(x: number, z: number): number {
  const a = noise(x * 2.2 + CO[0], z * 2.2 + CO[1]);
  const b = noise(x * 2.9 + CO[2], z * 2.9 + CO[3]);
  const d = 1 - Math.abs(a - b) * 3.2;
  return d > 0 ? d * d * d : 0;
}
