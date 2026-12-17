// Original scene for this project (not derived from any other work).
// Camera, depth-tested letter canvas and the shared lighting for the earth scenes (ox and goat).
import type { Grid } from '../../scene.js';
import { glyphId, clamp } from '../../kit/math.js';

/** Virtual pixel size of a cell; only the 2:3 proportion matters. */
export const CW = 12;
export const CH = 18;

/** Letters from heaviest (brightest) to lightest. */
export const RAMP = '$QB%8&0#@oauenjzt[]{}<>rcvx+=1il!;:,';
export const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
export const GL = {
  pipe: glyphId('|'), dash: glyphId('-'), slash: glyphId('/'), back: glyphId('\\'), dot: glyphId('.'), comma: glyphId(','),
  colon: glyphId(':'), semi: glyphId(';'), quote: glyphId("'"), tick: glyphId('`'), plus: glyphId('+'), star: glyphId('*'),
  o: glyphId('o'), O: glyphId('O'), zero: glyphId('0'), at: glyphId('@'), under: glyphId('_'), eq: glyphId('='), tilde: glyphId('~'),
  caret: glyphId('^'), bang: glyphId('!'), x: glyphId('x'), hash: glyphId('#'), lt: glyphId('<'), gt: glyphId('>'), v: glyphId('v'),
};

/** Glyph for a brightness 0..1 from the ramp. */
export function rampGlyph(l: number): number {
  const v = l < 0 ? 0 : l > 1 ? 1 : l;
  return RAMP_G[Math.min(RAMP_G.length - 1, Math.floor((1 - v) * (RAMP_G.length - 1) * 0.95))];
}

/** Which of | - / \ follows a direction on screen given in cells (x right, y down). */
export function lineGlyphCells(dx: number, dy: number): number {
  const ax = Math.abs(dx), ay = Math.abs(dy) * 1.5; // a cell is 1.5 times taller than wide
  if (ay > 2.1 * ax) return GL.pipe;
  if (ax > 2.1 * ay) return GL.dash;
  return dx * dy < 0 ? GL.slash : GL.back;
}

/** Perspective camera with the same conventions as the dragon's rasteriser (yaw about y, then pitch about x). */
export class Cam {
  cx = 0; cy = 0; cz = 0;
  scale = 1; camD = 7; midX = 0; midY = 0;
  m00 = 1; m02 = 0; m10 = 0; m11 = 1; m12 = 0; m20 = 0; m21 = 0; m22 = 1;
  ex = 0; ey = 0; ez = -7;
  cp = 1; sp = 0; cyw = 1; syw = 0;
  // projection result
  sx = 0; sy = 0; sd = 0; sh = 0;

  set(cols: number, rows: number, scale: number, yaw: number, pitch: number, cx: number, cy: number, cz: number, camD: number) {
    this.scale = scale; this.camD = camD;
    this.midX = (cols * CW) / 2; this.midY = (rows * CH) / 2;
    this.cx = cx; this.cy = cy; this.cz = cz;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    this.cyw = cyw; this.syw = syw; this.cp = cp; this.sp = sp;
    this.m00 = cyw; this.m02 = syw;
    this.m10 = sp * syw; this.m11 = cp; this.m12 = -sp * cyw;
    this.m20 = -cp * syw; this.m21 = sp; this.m22 = cp * cyw;
    this.ex = cx - camD * this.m20; this.ey = cy - camD * this.m21; this.ez = cz - camD * this.m22;
  }

  /** World point to cell coordinates (sx, sy as fractional columns/rows) and depth sd. Returns false behind the eye. */
  project(x: number, y: number, z: number): boolean {
    x -= this.cx; y -= this.cy; z -= this.cz;
    const x1 = this.m00 * x + this.m02 * z;
    const y1 = this.m10 * x + this.m11 * y + this.m12 * z;
    const z2 = this.m20 * x + this.m21 * y + this.m22 * z;
    const d = this.camD + z2;
    if (d < 0.25) return false;
    const sh = (this.scale * this.camD) / d;
    this.sh = sh;
    this.sx = (this.midX + sh * x1) / CW;
    this.sy = (this.midY - sh * y1) / CH;
    this.sd = z2;
    return true;
  }

  /**
   * The point on the horizontal plane y = yg seen through the centre of cell (col, row). Writes world x, z
   * into gx, gz and depth into sd. Returns false if the ray does not reach the plane in front of the eye.
   */
  gx = 0; gz = 0;
  ground(col: number, row: number, yg: number): boolean {
    const k = this.scale * this.camD;
    const X = ((col + 0.5) * CW - this.midX) / k, Y = (this.midY - (row + 0.5) * CH) / k;
    const den = this.cp * Y + this.sp;
    if (Math.abs(den) < 1e-6) return false;
    const d = (yg - this.cy + this.sp * this.camD) / den;
    if (!(d > 0.3)) return false;
    const x1 = X * d, y1 = Y * d, z2 = d - this.camD;
    this.gx = this.cx + this.m00 * x1 + this.m10 * y1 + this.m20 * z2;
    this.gz = this.cz + this.m02 * x1 + this.m12 * y1 + this.m22 * z2;
    this.sd = z2;
    return true;
  }

  /** World direction (unnormalised) of the ray through the centre of cell (col, row), into rdx rdy rdz. */
  rdx = 0; rdy = 0; rdz = 0;
  ray(col: number, row: number) {
    const k = this.scale * this.camD;
    const X = ((col + 0.5) * CW - this.midX) / k, Y = (this.midY - (row + 0.5) * CH) / k;
    // camera-space (X, Y, 1) -> world with the transpose of the rotation
    this.rdx = this.m00 * X + this.m10 * Y + this.m20;
    this.rdy = this.m11 * Y + this.m21;
    this.rdz = this.m02 * X + this.m12 * Y + this.m22;
  }

  /** Screen row of the horizon (fractional). */
  horizonRow(): number {
    // direction straight ahead on the ground plane: far point has y1/d -> -sp/cp ... solve den = 0
    const Y = -this.sp / this.cp;
    return (this.midY - Y * this.scale * this.camD) / CH;
  }
}

/** A grid with a depth buffer. Everything is drawn through put(). */
export class Canvas {
  g!: Grid;
  z = new Float32Array(0);
  tag = new Uint8Array(0);
  curTag = 0;
  cols = 0; rows = 0;
  begin(g: Grid) {
    this.g = g; this.cols = g.cols; this.rows = g.rows;
    if (this.z.length !== g.cols * g.rows) {
      this.z = new Float32Array(g.cols * g.rows);
      this.tag = new Uint8Array(this.z.length);
    }
    this.z.fill(1e9);
    this.tag.fill(0);
    this.curTag = 0;
    g.glyph.fill(0);
    g.ink.fill(0);
    g.wash?.fill(0);
  }
  /** Put a glyph at fractional cell coordinates if it is nearer than what is there. */
  put(sx: number, sy: number, depth: number, glyph: number, r: number, gr: number, b: number): boolean {
    const c = Math.floor(sx), rr = Math.floor(sy);
    if (c < 0 || rr < 0 || c >= this.cols || rr >= this.rows) return false;
    const i = rr * this.cols + c;
    if (depth >= this.z[i]) return false;
    this.z[i] = depth;
    this.tag[i] = this.curTag;
    this.g.glyph[i] = glyph;
    const ink = this.g.ink, j = i * 3;
    ink[j] = r < 0 ? 0 : r > 1 ? 1 : r; ink[j + 1] = gr < 0 ? 0 : gr > 1 ? 1 : gr; ink[j + 2] = b < 0 ? 0 : b > 1 ? 1 : b;
    return true;
  }
  /** Put into an empty cell only (background layers). */
  fill(c: number, rr: number, glyph: number, r: number, gr: number, b: number, depth = 1e8) {
    const i = rr * this.cols + c;
    if (this.z[i] <= depth) return;
    this.z[i] = depth;
    this.tag[i] = this.curTag;
    this.g.glyph[i] = glyph;
    const ink = this.g.ink, j = i * 3;
    ink[j] = clamp(r, 0, 1); ink[j + 1] = clamp(gr, 0, 1); ink[j + 2] = clamp(b, 0, 1);
  }
  empty(c: number, rr: number): boolean { return this.z[rr * this.cols + c] >= 1e8; }
}

/** Light rig: a key light, a low back sun for the rim, ambient, and a screen-space shaft function. */
export class Light {
  // directions point towards the light
  kx = 0.5; ky = 0.62; kz = -0.6;
  bx = -0.62; by = 0.42; bz = 0.66;
  key: [number, number, number] = [1.0, 0.84, 0.58];
  rim: [number, number, number] = [1.0, 0.56, 0.16];
  amb: [number, number, number] = [0.16, 0.09, 0.05];
  /** Shaft gain per beam coordinate (col + row * slope), rebuilt each frame by the scene. */
  shaftTab = new Float32Array(1);
  shaftSlope = 0.9;
  shaftBase = 0;
  exposure = 1;
  // results
  r = 0; g = 0; b = 0; lum = 0;

  constructor() { this.norm(); }
  norm() {
    let l = Math.sqrt(this.kx * this.kx + this.ky * this.ky + this.kz * this.kz); this.kx /= l; this.ky /= l; this.kz /= l;
    l = Math.sqrt(this.bx * this.bx + this.by * this.by + this.bz * this.bz); this.bx /= l; this.by /= l; this.bz /= l;
  }
  shaft(sx: number, sy: number): number {
    const i = Math.floor(sx + sy * this.shaftSlope) + this.shaftBase;
    const t = this.shaftTab;
    return i < 0 || i >= t.length ? 0 : t[i];
  }

  /**
   * Shade a surface point. n: unit normal, v: unit vector to the eye, albedo colour, shaft gain, gloss.
   * Writes r g b and lum (perceived brightness that picks the letter).
   */
  shade(nx: number, ny: number, nz: number, vx: number, vy: number, vz: number, ar: number, ag: number, ab: number, shaft: number, gloss: number) {
    const nk = nx * this.kx + ny * this.ky + nz * this.kz;
    const diff = nk > 0 ? nk : 0;
    const wrap = (nk + 0.35) / 1.35;
    const kd = 0.78 * diff + 0.1 * (wrap > 0 ? wrap : 0);
    const nv = nx * vx + ny * vy + nz * vz;
    const f = 1 - (nv > 0 ? nv : 0);
    const nb = nx * this.bx + ny * this.by + nz * this.bz + 0.3;
    const rim = f * f * f * (nb > 0 ? nb : 0) * 1.25 * this.exposure;
    // specular from the key
    let spec = 0;
    if (gloss > 0 && diff > 0) {
      const hx = this.kx + vx, hy = this.ky + vy, hz = this.kz + vz;
      const hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
      const nh = (nx * hx + ny * hy + nz * hz) / hl;
      if (nh > 0) { const n2 = nh * nh, n4 = n2 * n2, n8 = n4 * n4; spec = gloss * n8 * n8 * n8; }
    }
    // a dark contour where the surface turns away: separates overlapping parts (head against chest)
    const ec = nv < 0.32 ? (nv < 0 ? 0 : nv / 0.32) : 1;
    const edge = 0.3 + 0.7 * ec * ec * (3 - 2 * ec);
    const sh = (1 + 0.75 * shaft) * this.exposure * edge;
    const up = (ny > 0 ? ny : 0) * this.exposure;
    const k = kd * sh;
    this.r = ar * (this.key[0] * k + this.amb[0] * (1 + up)) + this.rim[0] * rim * (0.6 + 0.4 * ar) * sh + spec;
    this.g = ag * (this.key[1] * k + this.amb[1] * (1 + up)) + this.rim[1] * rim * (0.6 + 0.4 * ar) * sh + spec * 0.92;
    this.b = ab * (this.key[2] * k + this.amb[2] * (1 + up)) + this.rim[2] * rim * (0.6 + 0.4 * ar) * sh + spec * 0.75;
    // soft shoulder: highlights roll off instead of clipping, so bright areas keep varied letters
    const l0 = 0.3 * this.r + 0.55 * this.g + 0.15 * this.b;
    const l1 = 1 - Math.exp(-1.5 * l0);
    const k2 = l0 > 1e-4 ? l1 / l0 : 1;
    this.r *= k2; this.g *= k2; this.b *= k2;
    // whatever still exceeds 1 bleeds towards white
    const m = this.r > this.g ? (this.r > this.b ? this.r : this.b) : (this.g > this.b ? this.g : this.b);
    if (m > 1) { const e = (m - 1) * 0.5; this.r = Math.min(1, this.r + e); this.g = Math.min(1, this.g + e); this.b = Math.min(1, this.b + e); }
    this.lum = l1;
  }
}

/** Value noise on a seeded lattice (table lookup). */
const LAT = new Float32Array(256 * 256);
{
  let a = 0x51ed27 >>> 0;
  for (let i = 0; i < LAT.length; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    LAT[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
export function noise2(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | x0], b = LAT[y0 | x1], c = LAT[y1 | x0], d = LAT[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Value noise periodic in x with integer period px (lattice units). */
export function noise2p(x: number, y: number, px: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const xa = ((xi % px) + px) % px, xb = (xa + 1) % px;
  const x0 = xa & 255, x1 = xb & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | x0], b = LAT[y0 | x1], c = LAT[y1 | x0], d = LAT[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Integer hash to 0..1. */
export function ihash(a: number, b: number, c = 0): number {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
