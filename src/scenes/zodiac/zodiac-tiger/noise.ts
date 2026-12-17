// Original scene for this project (not derived from any other work).
// Value noise on a 256 x 256 seeded lattice. The lattice wraps every 256 units on both axes, which the
// scenes use to make textures that repeat exactly over a scroll distance (loop closure).
import { mulberry32 } from '../../kit/math.js';

export class Noise {
  private lat = new Float32Array(256 * 256);
  constructor(seed: number) {
    const rnd = mulberry32(seed >>> 0);
    for (let i = 0; i < this.lat.length; i++) this.lat[i] = rnd();
  }
  /** Smooth value noise in 0..1. */
  at(x: number, y: number): number {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
    const L = this.lat;
    const a = L[y0 | x0], b = L[y0 | x1], c = L[y1 | x0], d = L[y1 | x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  fbm(x: number, y: number): number {
    return 0.6 * this.at(x, y) + 0.4 * this.at(x * 2.17 + 31.7, y * 2.17 + 7.3);
  }
}

/** Cheap integer hash to 0..1. */
export function h01(a: number, b = 0): number {
  let x = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Write one cell, overwriting what is there. */
export function setCell(g: { cols: number; rows: number; glyph: Uint8Array; ink: Float32Array }, c: number, r: number, gl: number, cr: number, cg: number, cb: number) {
  if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return;
  const i = r * g.cols + c;
  g.glyph[i] = gl;
  g.ink[i * 3] = cr < 0 ? 0 : cr > 1 ? 1 : cr;
  g.ink[i * 3 + 1] = cg < 0 ? 0 : cg > 1 ? 1 : cg;
  g.ink[i * 3 + 2] = cb < 0 ? 0 : cb > 1 ? 1 : cb;
}
