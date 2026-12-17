// Original scene for this project (not derived from any other work).
// Places kit: small math, loop time, integer hashes and periodic value noise. Everything is a pure function;
// the noise lattice is built lazily on first use (no work at import time, 50 scenes share one bundle).
export const TAU = Math.PI * 2;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Smoothstep of x between edges a and b. */
export const smooth = (a: number, b: number, x: number) => {
  let v = (x - a) / (b - a);
  v = v < 0 ? 0 : v > 1 ? 1 : v;
  return v * v * (3 - 2 * v);
};
export const fract = (x: number) => x - Math.floor(x);
export type Rgb = [number, number, number];
/** '#rrggbb' or 0..255 triple to a 0..1 triple. */
export const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
export const glyphOf = (ch: string) => ch.charCodeAt(0) - 32;

/**
 * Time inside the loop, snapped to a microsecond grid. Use THIS everywhere instead of t:
 * (t + L) % L is not bit-identical to t in floating point and flips floor() thresholds, which breaks
 * render(t) == render(t + L). Everything downstream must be a function of the returned value only.
 */
export function loopTime(t: number, L: number): number {
  const tt = t - L * Math.floor(t / L);
  const s = Math.round(tt * 1e6) / 1e6;
  return s >= L ? 0 : s;
}
/** Angular speed (rad/s) nearest to `hz` cycles per second that closes a loop of L seconds (at least one cycle). */
export const cyc = (hz: number, L: number) => (TAU * Math.max(1, Math.round(hz * L))) / L;
/** Phase 0..1 of something that repeats k times per loop (k integer), offset by `ph` (0..1). */
export const phase = (tt: number, L: number, k: number, ph = 0) => fract((tt * k) / L + ph);

/** Integer hash of up to three ints to 0..1. Stable, fast, no allocation. */
export function ihash(a: number, b = 0, c = 0): number {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Seeded PRNG (mulberry32) for create()-time placement. Never use Math.random in a scene. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let LAT: Float32Array | null = null;
function lat(): Float32Array {
  if (LAT) return LAT;
  const r = rng(0x51ed27);
  LAT = new Float32Array(256 * 256);
  for (let i = 0; i < LAT.length; i++) LAT[i] = r();
  return LAT;
}
/** Value noise 0..1, smooth, lattice period 256 in both axes. */
export function noise(x: number, y: number): number {
  const L = LAT ?? lat();
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = L[y0 | x0], b = L[y0 | x1], c = L[y1 | x0], d = L[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Value noise periodic in x with integer period px (lattice units): drift it by px per loop and it closes. */
export function noiseP(x: number, y: number, px: number): number {
  const L = LAT ?? lat();
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const xa = ((xi % px) + px) % px, xb = xa + 1 === px ? 0 : xa + 1;
  const x0 = xa & 255, x1 = xb & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = L[y0 | x0], b = L[y0 | x1], c = L[y1 | x0], d = L[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Two-octave fbm 0..1. */
export const fbm = (x: number, y: number) => 0.64 * noise(x, y) + 0.36 * noise(x * 2.07 + 17.3, y * 2.07 + 5.1);
/** Two-octave fbm periodic in x (period px of the first octave; px must be even so the second closes too). */
export const fbmP = (x: number, y: number, px: number) => 0.64 * noiseP(x, y, px) + 0.36 * noiseP(x * 2 + 18, y * 2.07 + 5.1, px * 2);

/** Luminance of a linear-ish rgb. */
export const luma = (r: number, g: number, b: number) => 0.3 * r + 0.55 * g + 0.15 * b;

/** Restrained palettes by mood (3-4 hues each, 0..1): pick one and stick to it. */
export const PALETTES = {
  imperial: { accent: hex('#e8a83a'), main: hex('#a8281c'), stone: hex('#d8d4c8'), shadow: hex('#1c2a3a') },
  ink: { accent: hex('#c8d0c0'), main: hex('#4a5a4c'), stone: hex('#8a908a'), shadow: hex('#101814') },
  jade: { accent: hex('#e0c068'), main: hex('#1f6a50'), stone: hex('#88a898'), shadow: hex('#0a1a18') },
  neon: { accent: hex('#ff3aa8'), main: hex('#5ab0ff'), stone: hex('#ffd890'), shadow: hex('#0a0818') },
  desert: { accent: hex('#ffc070'), main: hex('#c87a3a'), stone: hex('#e8c898'), shadow: hex('#241410') },
  snow: { accent: hex('#ffe0a8'), main: hex('#cfd8e8'), stone: hex('#8090a8'), shadow: hex('#0c1020') },
};
/** a + (b - a) * t per channel into out (allocation-free). */
export function mixRgb(a: number[], b: number[], t: number, out: number[]) { out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t; return out; }
