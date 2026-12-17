// Original scene for this project (not derived from any other work).
// Shared pieces of the Horse of Fire: loop length, periodic frequencies, noise, the fire palette and
// the camera inverse used to texture the ground.
import { TAU, mulberry32, glyphId } from '../../kit/math.js';

export const LOOP = 60; // seconds; every motion closes after one loop
export const W = TAU / LOOP;
/** Angular frequency closest to f Hz that closes the loop (an integer number of cycles per loop). */
export const hz = (f: number) => (TAU * Math.max(1, Math.round(f * LOOP))) / LOOP;
export type Rgb = [number, number, number];

export const smooth = (a: number, b: number, x: number) => {
  let u = (x - a) / (b - a);
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  return u * u * (3 - 2 * u);
};
/** Wrap t into [0, LOOP). */
export const wrapT = (t: number) => ((t % LOOP) + LOOP) % LOOP;

// value noise from a seeded lattice; the x lattice may wrap with period P so scrolling closes the loop
const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0x40be5e);
  for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
}
export function noiseP(x: number, y: number, P: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  let x0 = xi % P; if (x0 < 0) x0 += P;
  const x1 = x0 + 1 === P ? 0 : x0 + 1;
  const y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | (x0 & 255)], b = LAT[y0 | (x1 & 255)], c = LAT[y1 | (x0 & 255)], d = LAT[y1 | (x1 & 255)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Hash of two integers to 0..1. */
export function h01(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x85ebca6b);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// ---- fire
/** Fire colour for heat 0..1 (dark red, red, orange, gold, white-hot), written into out. */
export const FIRE = new Float64Array(3);
export function fire(h: number) {
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  if (h < 0.3) { const u = h / 0.3; FIRE[0] = 0.35 + 0.5 * u; FIRE[1] = 0.03 + 0.1 * u; FIRE[2] = 0.02 + 0.02 * u; }
  else if (h < 0.6) { const u = (h - 0.3) / 0.3; FIRE[0] = 0.85 + 0.15 * u; FIRE[1] = 0.13 + 0.35 * u; FIRE[2] = 0.04 + 0.03 * u; }
  else if (h < 0.85) { const u = (h - 0.6) / 0.25; FIRE[0] = 1; FIRE[1] = 0.48 + 0.34 * u; FIRE[2] = 0.07 + 0.18 * u; }
  else { const u = (h - 0.85) / 0.15; FIRE[0] = 1; FIRE[1] = 0.82 + 0.16 * u; FIRE[2] = 0.25 + 0.6 * u; }
}
/** Flame letters from hottest to coolest. */
const FLAME_S = '@&$8#%0Oo*^+;:\'.';
export const FLAME_G = Uint8Array.from([...FLAME_S].map(glyphId));
export const flameGlyph = (h: number) => FLAME_G[Math.min(FLAME_G.length - 1, Math.max(0, Math.floor((1 - h) * FLAME_G.length)))];

export const GL = {
  dot: glyphId('.'), comma: glyphId(','), tick: glyphId('\''), colon: glyphId(':'), semi: glyphId(';'), tilde: glyphId('~'),
  dash: glyphId('-'), eq: glyphId('='), star: glyphId('*'), plus: glyphId('+'), caret: glyphId('^'), o: glyphId('o'), x: glyphId('x'),
  back: glyphId('`'), under: glyphId('_'), pipe: glyphId('|'), slash: glyphId('/'), bslash: glyphId('\\'), at: glyphId('@'), quote: glyphId('"'), lpar: glyphId('('), rpar: glyphId(')'),
};

/** The camera of a frame, kept so the background can invert it per cell (roll is always 0). */
export class Cam {
  scale = 1; camD = 7; yaw = 0; pitch = 0; cx = 0; cy = 0; cz = 0; midX = 0; midY = 0;
  cyw = 1; syw = 0; cp = 1; sp = 0;
  set(scale: number, camD: number, yaw: number, pitch: number, cx: number, cy: number, cz: number, midX: number, midY: number) {
    this.scale = scale; this.camD = camD; this.yaw = yaw; this.pitch = pitch; this.cx = cx; this.cy = cy; this.cz = cz; this.midX = midX; this.midY = midY;
    this.cyw = Math.cos(yaw); this.syw = Math.sin(yaw); this.cp = Math.cos(pitch); this.sp = Math.sin(pitch);
  }
  /** Intersect the ray through screen pixel (px, py) with the plane y = yg. Writes world x, z into o; returns camera depth or -1. */
  ground(px: number, py: number, yg: number, o: Float64Array): number {
    const u = (px - this.midX) / this.scale, v = -(py - this.midY) / this.scale;
    const D = this.camD, cp = this.cp, sp = this.sp;
    const den = (cp * v) / D + sp;
    if (Math.abs(den) < 1e-6) return -1;
    const Zc = (yg - this.cy - cp * v) / den;
    if (D + Zc < 0.3) return -1;
    const k = 1 + Zc / D;
    const Xc = u * k, Yc = v * k;
    const z1 = -sp * Yc + cp * Zc;
    o[0] = this.cyw * Xc - this.syw * z1 + this.cx;
    o[1] = this.syw * Xc + this.cyw * z1 + this.cz;
    return D + Zc;
  }
}
