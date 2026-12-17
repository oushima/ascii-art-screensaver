// Original scene for this project (not derived from any other work).
// Painter: lights surface points of the creatures and turns them into letters. The same calls draw
// a creature normally, or mirrored in the water surface (dim, teal, rippled, only where water is).
import { Raster, RAMP, CW, CH, lineGlyph } from '../../dragon/raster.js';
import { glyphId } from '../../kit/math.js';
import type { Cam, Rgb } from './common.js';
import { noiseP } from './common.js';

const TAU = Math.PI * 2;
const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const NR = RAMP_G.length;
export const GL = {
  dot: glyphId('.'), comma: glyphId(','), colon: glyphId(':'), tick: glyphId("'"), tilde: glyphId('~'),
  star: glyphId('*'), plus: glyphId('+'), o: glyphId('o'), O: glyphId('O'), at: glyphId('@'), eq: glyphId('='),
  dash: glyphId('-'), pipe: glyphId('|'), slash: glyphId('/'), back: glyphId('\\'), us: glyphId('_'), caret: glyphId('^'),
  lp: glyphId('('), rp: glyphId(')'), quote: glyphId('"'), bang: glyphId('!'), v: glyphId('v'), zero: glyphId('0'),
};

/** A surface material: shadow, middle and lit colours, the rim colour, and how much is hatched. */
export interface Mat { dark: Rgb; mid: Rgb; light: Rgb; rim: Rgb; hatch: number; gain: number }

export class Painter {
  r: Raster;
  cam!: Cam;
  // key light (towards the light), rim light (towards the back light), both world space
  kx = -0.45; ky = 0.75; kz = -0.5;
  bkx = 0.2; bky = 0.35; bkz = 0.9;
  /** key light and back light in camera space (x right, y up, z into the screen) */
  keyCam: [number, number, number] = [-0.55, 0.7, -0.55];
  backCam: [number, number, number] = [0.35, 0.45, 1.0];
  bounce: Rgb = [0.05, 0.3, 0.34];
  t = 0;
  /** loop length and world period, so every ripple of the mirror image repeats exactly */
  L = 48; P = 48;
  private kx13 = 1; private kt31 = 1; private kt13 = 1;
  setPeriods(L: number, P: number) { this.L = L; this.P = P; this.kx13 = Math.max(1, Math.round(P * 1.3 / TAU)); this.kt31 = Math.round(3.1 * L / TAU); this.kt13 = 4 * Math.round((1.3 * L) / 4); this.shN = Math.max(2, Math.round(P / 1.4)); }
  /** moonlight broken by drifting cloud shadows: a slow, world-anchored brightness field */
  private shN = 0;
  shade(x: number, z: number): number {
    if (this.shN === 0) return 1;
    const n = this.shN;
    return 0.72 + 0.4 * noiseP((x * n) / this.P - (3 * n * this.t) / this.L, z * 0.7 + 3.1, n);
  }
  /** mirrored pass: reflect about y = waterY, only where mask(x, z) > 0 */
  mirror = false;
  waterY = 0;
  mask: (x: number, z: number) => number = () => 1;
  /** body below this height is under water (wading): dimmed and tinted; a foam line at the surface */
  wade = -1e9;
  wadeFn: ((x: number, z: number) => number) | null = null;
  /** depth bias added to every put (cast far away, reflections behind everything) */
  bias = 0;
  /** brightness gain (distance haze for cast animals) */
  gain = 1;
  private W = 0; private H = 0;

  constructor(r: Raster) { this.r = r; }

  setup(cam: Cam, cols: number, rows: number, t: number) {
    this.cam = cam; this.t = t;
    this.W = cols * CW; this.H = rows * CH;
    cam.toWorld(this.keyCam[0], this.keyCam[1], this.keyCam[2]); this.kx = cam.o0; this.ky = cam.o1; this.kz = cam.o2;
    cam.toWorld(this.backCam[0], this.backCam[1], this.backCam[2]); this.bkx = cam.o0; this.bky = cam.o1; this.bkz = cam.o2;
    const kl = Math.hypot(this.kx, this.ky, this.kz); this.kx /= kl; this.ky /= kl; this.kz /= kl;
    const bl = Math.hypot(this.bkx, this.bky, this.bkz); this.bkx /= bl; this.bky /= bl; this.bkz /= bl;
  }

  /** Project (with mirroring) into r.out; returns false when off screen or not reflected. */
  private mk = 1;
  private place(x: number, y: number, z: number): boolean {
    const r = this.r;
    if (this.mirror) {
      const wy = this.waterY;
      if (y < wy) return false;
      const my = 2 * wy - y;
      const c = this.cam;
      const tt = (c.ey - wy) / (c.ey - my);
      const hx = c.ex + (x - c.ex) * tt, hz = c.ez + (z - c.ez) * tt;
      const m = this.mask(hx, hz);
      if (m < 0.04) return false;
      this.mk = m;
      if (r.project(x, my, z, this.cam.cx, this.cam.cy, this.cam.cz) === 0) return false;
      // ripples shake the mirror image sideways
      r.out[0] += CW * 0.7 * Math.sin(hz * 7.0 + (TAU * this.kx13 * hx) / this.P - (TAU * this.kt31 * this.t) / this.L) * Math.min(1, m * 1.3);
      r.out[2] += 50;
    } else {
      if (r.project(x, y, z, this.cam.cx, this.cam.cy, this.cam.cz) === 0) return false;
    }
    const X = r.out[0], Y = r.out[1];
    return X >= 0 && Y >= 0 && X < this.W && Y < this.H;
  }

  /** A lit surface point. (dx,dy,dz) is a direction along the surface (fur flow) used for hatching
   *  and outlines; sel in 0..1 picks hatched points against mat.hatch. */
  surf(x: number, y: number, z: number, nx: number, ny: number, nz: number, m: Mat, dx: number, dy: number, dz: number, sel: number, cull = true) {
    const c = this.cam;
    let ndv = nx * c.vx + ny * c.vy + nz * c.vz;
    if (this.mirror) ndv = nx * c.vx - ny * c.vy + nz * c.vz;
    if (cull && ndv < -0.12) return;
    if (!cull && ndv < 0) { nx = -nx; ny = -ny; nz = -nz; ndv = -ndv; }
    if (!this.place(x, y, z)) return;
    const r = this.r;
    const X = r.out[0], Y = r.out[1], D = r.out[2] + this.bias;
    // KEEP: match Raster.put before computing lighting. A hidden point cannot change
    // the cell. Pig of Earth exceeded 3× Lujiazui at 190×106 (ASCII quality check).
    if (D >= r.z[Math.floor(Y / CH) * r.g.cols + Math.floor(X / CW)]) return;
    // lighting
    const diff = Math.max(0, nx * this.kx + ny * this.ky + nz * this.kz);
    const back = Math.max(0, nx * this.bkx + ny * this.bky + nz * this.bkz + 0.35);
    const edge = 1 - (ndv < 0 ? 0 : ndv > 1 ? 1 : ndv);
    const rim = edge * edge * edge * back;
    const bnc = ny < 0 ? -ny : 0;
    let lum = 0.1 + 0.85 * diff + 0.75 * rim;
    lum *= m.gain * this.gain * this.shade(x, z);
    let under = 0;
    if (!this.mirror && this.wadeFn) {
      const wl = this.wadeFn(x, z);
      if (y < wl) {
        under = Math.min(1, (wl - y) * 9 + 0.55);
        // seen through the surface: sparse, broken
        if (sel > 0.45 && under > 0.7) return;
      }
      else if (y < wl + 0.035) { // wet band just above the water line
        lum = lum * 0.6 + 0.5;
      }
    }
    if (this.mirror) lum *= 0.42 * this.mk;
    lum = lum < 0 ? 0 : lum > 1 ? 1 : lum;
    // colour: dark -> mid -> light, plus rim and water bounce
    let cr: number, cg: number, cb: number;
    if (lum < 0.5) {
      const a = lum * 2;
      cr = m.dark[0] + (m.mid[0] - m.dark[0]) * a; cg = m.dark[1] + (m.mid[1] - m.dark[1]) * a; cb = m.dark[2] + (m.mid[2] - m.dark[2]) * a;
    } else {
      const a = (lum - 0.5) * 2;
      cr = m.mid[0] + (m.light[0] - m.mid[0]) * a; cg = m.mid[1] + (m.light[1] - m.mid[1]) * a; cb = m.mid[2] + (m.light[2] - m.mid[2]) * a;
    }
    const rk = rim * 0.9 * this.gain;
    cr += m.rim[0] * rk; cg += m.rim[1] * rk; cb += m.rim[2] * rk;
    const bk = bnc * 0.55 * this.gain;
    cr += this.bounce[0] * bk; cg += this.bounce[1] * bk; cb += this.bounce[2] * bk;
    if (under > 0) {
      const u = under;
      cr = cr * (1 - 0.85 * u) + 0.02 * u; cg = cg * (1 - 0.65 * u) + 0.08 * u; cb = cb * (1 - 0.5 * u) + 0.14 * u;
      lum *= 1 - 0.6 * u;
    }
    if (this.mirror) {
      const k = this.mk;
      cr = cr * 0.35 * k + 0.02; cg = cg * 0.5 * k + 0.05 * k; cb = cb * 0.7 * k + 0.1 * k;
    }
    // glyph: outline on the silhouette, hatching along the fur, otherwise the brightness ramp
    let gi: number;
    if ((ndv < 0.26 || sel < m.hatch) && !this.mirror && (dx !== 0 || dy !== 0 || dz !== 0)) {
      const sx = X, sy = Y;
      r.project(x + dx * 0.06, y + dy * 0.06, z + dz * 0.06, this.cam.cx, this.cam.cy, this.cam.cz);
      gi = lineGlyph(r.out[0] - sx, r.out[1] - sy);
      if (ndv < 0.26) { cr += rk * 0.2; cg += rk * 0.2; cb += rk * 0.2; }
    } else if (under > 0.5) {
      gi = lum > 0.3 ? GL.tilde : lum > 0.15 ? GL.dash : GL.dot;
    } else if (this.mirror) {
      // a broken, rippled image: some rows drop out, light glyphs only
      const row = Math.floor(Y / CH);
      if (((row * 7 + Math.floor(X / CW / 9 + (this.kt13 * this.t) / this.L)) % 4) === 0) return;
      gi = lum > 0.32 ? GL.eq : lum > 0.2 ? GL.tilde : lum > 0.1 ? GL.dash : GL.dot;
    } else {
      const l = this.mirror ? lum * 0.8 + 0.05 : lum;
      gi = RAMP_G[Math.min(NR - 1, Math.floor((1 - l) * (NR - 1) * 0.92))];
    }
    r.put(X, Y, D, gi, cr, cg, cb);
  }

  /** One glyph at a world point with a depth bias (eyes, glints, droplets). */
  dot(x: number, y: number, z: number, gi: number, cr: number, cg: number, cb: number, dz = 0, ox = 0, oy = 0) {
    if (!this.place(x, y, z)) return;
    const r = this.r;
    let k = this.gain;
    if (this.mirror) { k *= 0.4 * this.mk; cr *= 0.5; cg *= 0.75; }
    r.put(r.out[0] + ox * CW, r.out[1] + oy * CH, r.out[2] + dz + this.bias, gi, cr * k, cg * k, cb * k);
  }

  /** A stroke between two world points (whiskers, thin tail tip, reed blades). */
  line(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cr: number, cg: number, cb: number, glyph = -1) {
    const r = this.r;
    let k = this.gain;
    if (this.mirror) {
      const wy = this.waterY;
      if (y0 < wy && y1 < wy) return;
      // mask at the middle of the stroke
      if (!this.place((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) return;
      k *= 0.4 * this.mk; cr *= 0.5; cg *= 0.75;
      y0 = 2 * wy - y0; y1 = 2 * wy - y1;
    }
    if (r.project(x0, y0, z0, this.cam.cx, this.cam.cy, this.cam.cz) === 0) return;
    const ax = r.out[0], ay = r.out[1], az = r.out[2];
    if (r.project(x1, y1, z1, this.cam.cx, this.cam.cy, this.cam.cz) === 0) return;
    const bx = r.out[0], by = r.out[1], bz = r.out[2];
    const ddx = bx - ax, ddy = by - ay;
    const n = Math.min(200, Math.max(1, Math.ceil(Math.max(Math.abs(ddx) / CW, Math.abs(ddy) / CH) * 1.4)));
    const gl = glyph >= 0 ? glyph : lineGlyph(ddx, ddy);
    const bias = this.bias + (this.mirror ? 50 : 0) - 0.01;
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      r.put(ax + ddx * s, ay + ddy * s, az + (bz - az) * s + bias, gl, cr * k, cg * k, cb * k);
    }
  }
}
