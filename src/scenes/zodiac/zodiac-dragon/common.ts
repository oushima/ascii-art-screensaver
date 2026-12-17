// Original scene for this project (not derived from any other work).
// Shared pieces of the Dragon of Earth scene: loop length, lights, palette, noise and small helpers.
import { TAU, mulberry32, glyphId } from '../../kit/math.js';
import { RAMP } from '../../dragon/raster.js';

export const LOOP = 72; // seconds; every motion closes after one loop
export const W = TAU / LOOP;
export type Rgb = [number, number, number];

/** Fold any t into [0, LOOP) on a fixed grid so t and t + LOOP give bit-identical frames. */
export function fold(t: number): number {
  let tt = t % LOOP;
  if (tt < 0) tt += LOOP;
  tt = Math.round(tt * 1e6) / 1e6;
  return tt >= LOOP ? tt - LOOP : tt;
}

const nrm = (x: number, y: number, z: number): Rgb => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
/** Key light: low amber sun from the upper left, a little towards the viewer. */
export const KEY = nrm(-0.55, 0.7, -0.45);
/** Warm bounce from the dusty ground. */
export const BOUNCE = nrm(0.2, -1, -0.2);
/** Towards the camera (the camera looks along +z, slightly down). */
export const VIEW = nrm(0, 0.2, -1);
export const HALF = nrm(KEY[0] + VIEW[0], KEY[1] + VIEW[1], KEY[2] + VIEW[2]);

/** Earth palette. */
export const PAL = {
  plate: [0.81, 0.73, 0.60] as Rgb, // limestone in grazing light
  plate2: [0.58, 0.49, 0.43] as Rgb, // weathered brown faces
  deep: [0.24, 0.22, 0.17] as Rgb, // deep stone shadow
  seam: [0.14, 0.15, 0.12] as Rgb, // seams between plates
  belly: [0.97, 0.87, 0.68] as Rgb, // warm limestone underside
  crystal: [0.76, 0.85, 0.98] as Rgb, // quartz catching the sky
  ice: [0.86, 0.94, 1.0] as Rgb, // crystal glint
  grass: [0.63, 0.45, 0.21] as Rgb, // dry grass of the mane
  root: [0.5, 0.32, 0.16] as Rgb, // roots
  horn: [0.91, 0.84, 0.67] as Rgb, // ivory antlers
  eye: [1.0, 0.7, 0.15] as Rgb,
  clay: [0.62, 0.36, 0.2] as Rgb,
  sand: [0.86, 0.66, 0.36] as Rgb,
};

/** Ramp glyphs, heaviest (brightest) first. */
export const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
export function rampGlyph(l: number): number {
  const v = l < 0 ? 0 : l > 1 ? 1 : l;
  return RAMP_G[Math.min(RAMP_G.length - 1, Math.floor((1 - v) * (RAMP_G.length - 1) * 0.92))];
}
export const GL = {
  dot: glyphId('.'), comma: glyphId(','), colon: glyphId(':'), semi: glyphId(';'), quote: glyphId("'"), tick: glyphId('`'),
  plus: glyphId('+'), star: glyphId('*'), tilde: glyphId('~'), eq: glyphId('='), dash: glyphId('-'), caret: glyphId('^'),
  o: glyphId('o'), at: glyphId('@'), lpar: glyphId('('), rpar: glyphId(')'), pipe: glyphId('|'), slash: glyphId('/'), back: glyphId('\\'),
  underscore: glyphId('_'), hash: glyphId('#'), pct: glyphId('%'), dollar: glyphId('$'), v: glyphId('v'), x: glyphId('x'),
};

// value noise from a seeded lattice (period 256 in both directions)
const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0xea57d06);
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
export function fbm(x: number, y: number): number {
  return 0.6 * noise(x, y) + 0.4 * noise(x * 2.17 + 5.3, y * 2.17 + 1.7);
}
/** Integer hash to 0..1. */
export function h01(a: number, b = 0): number {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
export const sstep = (a: number, b: number, x: number) => {
  let v = (x - a) / (b - a);
  v = v < 0 ? 0 : v > 1 ? 1 : v;
  return v * v * (3 - 2 * v);
};
export const frac = (x: number) => x - Math.floor(x);
