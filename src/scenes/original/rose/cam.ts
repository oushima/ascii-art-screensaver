// Original scene for this project (not derived from any other work).
// A pinhole camera over the letter grid with a depth buffer. Objects either project points onto it
// (banknotes, sparks) or cast one ray per cell through it (coins, the coin pile).
import type { Grid } from '../../scene.js';
import { CW, CH } from '../../dragon/raster.js';
import { glyphId } from '../../kit/math.js';

/** Letters from heaviest (brightest) to lightest. */
export const RAMP = '$QB%8&0#@oauenjzt[]{}<>rcvx+=1il!;:,';
const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const RN = RAMP_G.length;
export function rampGlyph(l: number): number {
  const v = l < 0 ? 0 : l > 1 ? 1 : l;
  return RAMP_G[Math.min(RN - 1, Math.floor((1 - v) * (RN - 1) * 0.96))];
}
export const GL = {
  pipe: glyphId('|'), dash: glyphId('-'), slash: glyphId('/'), back: glyphId('\\'), dot: glyphId('.'), comma: glyphId(','),
  quote: glyphId("'"), colon: glyphId(':'), plus: glyphId('+'), star: glyphId('*'), o: glyphId('o'), O: glyphId('O'), zero: glyphId('0'),
  dollar: glyphId('$'), lpar: glyphId('('), rpar: glyphId(')'), under: glyphId('_'), at: glyphId('@'), eq: glyphId('='), tick: glyphId('`'), semi: glyphId(';'),
};
/** Which of | - / \ lies closest to a direction given in virtual pixels. */
export function lineGlyph(dx: number, dy: number): number {
  dx /= CW; dy /= CH;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ay > 2.2 * ax) return GL.pipe;
  if (ax > 2.2 * ay) return GL.dash;
  return dx * dy < 0 ? GL.slash : GL.back;
}

export const DIST = 7; // camera distance from the z = 0 plane
export const VIEW_H = 4; // world units visible at z = 0

export class Cam {
  // position and basis
  cx = 0; cy = 0; cz = -DIST;
  fx = 0; fy = 0; fz = 1;
  rx = 1; ry = 0; rz = 0;
  ux = 0; uy = 1; uz = 0;
  readonly f: number;
  readonly midX: number;
  readonly midY: number;
  // last projection
  sx = 0; sy = 0; sd = 0;
  readonly z: Float32Array;
  g!: Grid;
  constructor(readonly cols: number, readonly rows: number) {
    this.f = (rows * CH * DIST) / VIEW_H;
    this.midX = (cols * CW) / 2;
    this.midY = (rows * CH) / 2;
    this.z = new Float32Array(cols * rows);
  }

  begin(g: Grid, x: number, y: number, z: number, yaw: number, pitch: number, roll: number) {
    this.g = g;
    this.cx = x; this.cy = y; this.cz = z;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cyw = Math.cos(yaw), syw = Math.sin(yaw);
    // forward (pitch > 0 looks down), right, up = forward x right
    const fx = syw * cp, fy = -sp, fz = cyw * cp;
    let rx = cyw, ry = 0, rz = -syw;
    let ux = fy * rz - fz * ry, uy = fz * rx - fx * rz, uz = fx * ry - fy * rx;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const rx2 = rx * cr + ux * sr, ry2 = ry * cr + uy * sr, rz2 = rz * cr + uz * sr;
    ux = ux * cr - rx * sr; uy = uy * cr - ry * sr; uz = uz * cr - rz * sr;
    rx = rx2; ry = ry2; rz = rz2;
    this.fx = fx; this.fy = fy; this.fz = fz;
    this.rx = rx; this.ry = ry; this.rz = rz;
    this.ux = ux; this.uy = uy; this.uz = uz;
    this.z.fill(1e9);
  }

  /** World point -> sx, sy (virtual pixels) and sd (depth along the view axis). False when behind. */
  project(x: number, y: number, z: number): boolean {
    const dx = x - this.cx, dy = y - this.cy, dz = z - this.cz;
    const d = dx * this.fx + dy * this.fy + dz * this.fz;
    if (d < 0.25) return false;
    const k = this.f / d;
    this.sx = this.midX + k * (dx * this.rx + dy * this.ry + dz * this.rz);
    this.sy = this.midY - k * (dx * this.ux + dy * this.uy + dz * this.uz);
    this.sd = d;
    return true;
  }

  /** Write one cell if nearer than what is there. */
  put(c: number, r: number, d: number, glyph: number, R: number, G: number, B: number): boolean {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return false;
    const i = r * this.cols + c;
    if (d >= this.z[i]) return false;
    this.z[i] = d;
    const g = this.g;
    g.glyph[i] = glyph;
    g.ink[i * 3] = R < 0 ? 0 : R > 1 ? 1 : R;
    g.ink[i * 3 + 1] = G < 0 ? 0 : G > 1 ? 1 : G;
    g.ink[i * 3 + 2] = B < 0 ? 0 : B > 1 ? 1 : B;
    return true;
  }

  /** Put at a virtual pixel position. */
  putPx(px: number, py: number, d: number, glyph: number, R: number, G: number, B: number): boolean {
    return this.put(Math.floor(px / CW), Math.floor(py / CH), d, glyph, R, G, B);
  }
}

/** Integer hash -> [0, 1). */
export function h2(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
