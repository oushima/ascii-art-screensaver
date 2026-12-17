// Original scene for this project (not derived from any other work).
// Shared pieces of the Rooster of Metal: loop length, periodic frequencies, noise, and the polished
// metal shading (a reflection of the cold dawn sky with sharp glints of the low sun).
import { TAU, mulberry32, glyphId } from '../../kit/math.js';

export const LOOP = 60; // seconds; every motion closes after one loop
export const W = TAU / LOOP;
/** Angular frequency closest to f Hz that closes the loop. */
export const hz = (f: number) => (TAU * Math.max(1, Math.round(f * LOOP))) / LOOP;
export const smooth = (a: number, b: number, x: number) => {
  let u = (x - a) / (b - a);
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  return u * u * (3 - 2 * u);
};
export const wrapT = (t: number) => ((t % LOOP) + LOOP) % LOOP;

const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0x7005e7);
  for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
}
/** Value noise whose x lattice wraps every P cells. */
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
export function h01(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x85ebca6b);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export const GL = {
  dot: glyphId('.'), comma: glyphId(','), tick: glyphId('\''), colon: glyphId(':'), tilde: glyphId('~'), dash: glyphId('-'),
  eq: glyphId('='), star: glyphId('*'), plus: glyphId('+'), caret: glyphId('^'), o: glyphId('o'), back: glyphId('`'),
  under: glyphId('_'), pipe: glyphId('|'), slash: glyphId('/'), bslash: glyphId('\\'), at: glyphId('@'), v: glyphId('v'),
  lt: glyphId('<'), gt: glyphId('>'), x: glyphId('x'), O: glyphId('O'),
};

// ---- the dawn: the sun sits low, far behind the scene, a little to the right
const SX = 0.06, SY = 0.08, SZ = 1;
const SN = Math.hypot(SX, SY, SZ);
export const SUN = [SX / SN, SY / SN, SZ / SN];

/** Colour of the environment seen along direction (x, y, z), written to ENV; returns its brightness. */
export const ENV = new Float64Array(3);
export function env(x: number, y: number, z: number): number {
  // sky: steel blue overhead, pale gold band at the horizon, dark slate ground
  let r: number, g: number, b: number;
  if (y > 0.04) {
    const u = Math.min(1, (y - 0.04) / 0.5);
    r = 0.95 - 0.6 * u; g = 0.86 - 0.36 * u; b = 0.7 + 0.12 * u;
  } else if (y > -0.06) {
    const u = (y + 0.06) / 0.1;
    r = 0.42 + 0.53 * u; g = 0.48 + 0.38 * u; b = 0.62 + 0.08 * u;
  } else {
    // the polished plates below mirror the sky: steel blue, darker straight down
    const u = Math.min(1, (-y - 0.06) / 0.6);
    r = 0.42 - 0.2 * u; g = 0.48 - 0.2 * u; b = 0.62 - 0.2 * u;
  }
  // the sun's own reflection: a hard glint
  const d = x * SUN[0] + y * SUN[1] + z * SUN[2];
  let gl = 0;
  if (d > 0.9) { gl = Math.pow((d - 0.9) / 0.1, 6) * 1.6; }
  // seen from the front, part of the sky behind the viewer is darker
  const front = z < 0 ? 0.85 + 0.15 * (1 + z) : 1;
  ENV[0] = r * front + gl; ENV[1] = g * front + gl * 0.95; ENV[2] = b * front + gl * 0.8;
  return 0.3 * ENV[0] + 0.5 * ENV[1] + 0.2 * ENV[2];
}
