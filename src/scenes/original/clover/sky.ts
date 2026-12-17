// Original scene for this project (not derived from any other work).
//
// The night sky above the meadow: a moon low in the upper right (slowly drifting, thin clouds passing
// over its face, a faint halo), dandelion seeds floating on the breeze, and moths that flutter in the
// moonlight. Everything is drawn behind the plants, only into empty cells.
import { Raster, CW, CH, G } from '../../dragon/raster.js';
import { glyphId, mulberry32, TAU, clamp } from '../../kit/math.js';
import { LOOP, W, gust } from './wind.js';

const G_DOT = glyphId('.'), G_APOS = glyphId("'"), G_O = glyphId('o'), G_V = glyphId('v'), G_CARET = glyphId('^');
const SEED_TILE = 5; // world units
// the moon's face: a soft ramp of round, even letters (brightest first)
const MOON_G = Uint8Array.from([...'@0O8o*=+:.'].map(glyphId));
const G_LP = glyphId('('), G_RP = glyphId(')');

// value noise for the moon's face (craters and maria), from a seeded lattice
const LAT = new Float32Array(64 * 64);
{
  const rnd = mulberry32(0x300f);
  for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
}
function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = LAT[((yi & 63) << 6) | (xi & 63)], b = LAT[((yi & 63) << 6) | ((xi + 1) & 63)];
  const c = LAT[(((yi + 1) & 63) << 6) | (xi & 63)], d = LAT[(((yi + 1) & 63) << 6) | ((xi + 1) & 63)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export class Sky {
  private seeds: Float32Array; private nSeeds: number; private seedTiles: number;
  private moths: Float32Array; private nMoths: number;
  constructor(private viewW: number, seed: number) {
    const rnd = mulberry32(seed ^ 0x5c1e5);
    this.seedTiles = Math.max(1, Math.ceil((viewW + 2) / SEED_TILE));
    this.nSeeds = this.seedTiles * 3;
    this.seeds = new Float32Array(this.nSeeds * 5);
    for (let i = 0; i < this.nSeeds; i++) {
      this.seeds[i * 5] = rnd(); this.seeds[i * 5 + 1] = 0.1 + rnd() * 1.7; this.seeds[i * 5 + 2] = 0.5 + rnd() * 4;
      this.seeds[i * 5 + 3] = rnd() * TAU; this.seeds[i * 5 + 4] = 1 + Math.floor(rnd() * 2);
    }
    this.nMoths = Math.max(1, Math.round(viewW / 7));
    this.moths = new Float32Array(this.nMoths * 6);
    for (let i = 0; i < this.nMoths; i++) {
      this.moths[i * 6] = (i + 0.5) / this.nMoths - 0.5 + (rnd() - 0.5) * 0.1; // home x as a fraction of the width
      this.moths[i * 6 + 1] = 0.6 + rnd() * 0.9; // home height
      for (let k = 2; k < 6; k++) this.moths[i * 6 + k] = rnd() * TAU;
    }
  }

  draw(r: Raster, t: number, camX: number, camY: number) {
    this.drawMoon(r, t);
    this.drawSeeds(r, t, camX, camY);
    this.drawMoths(r, t, camX, camY);
  }

  private empty(r: Raster, c: number, rr: number) {
    const g = r.g;
    if (c < 0 || rr < 0 || c >= g.cols || rr >= g.rows) return -1;
    const i = rr * g.cols + c;
    return g.glyph[i] === 0 && r.z[i] > 1e8 ? i : -1;
  }

  private drawMoon(r: Raster, t: number) {
    const g = r.g, cols = g.cols, rows = g.rows;
    const R = Math.max(2.6, rows * 0.085); // radius in rows
    const Rc = R * (CH / CW); // in columns
    const k = Math.max(1, cols / 190);
    // it drifts slowly along a shallow arc, never resting
    const cx = cols * (cols < rows * 1.2 ? 0.74 : 0.87) + Math.max(5, 6 * k) * (Math.sin(W * t + 0.6) + 0.35 * Math.sin(3 * W * t + 1.9));
    const cy = rows * 0.13 + 1.4 * Math.sin(2 * W * t + 0.2) + 0.5 * Math.sin(5 * W * t);
    const c0 = Math.floor(cx - Rc * 1.9), c1 = Math.ceil(cx + Rc * 1.9), r0 = Math.floor(cy - R * 1.9), r1 = Math.ceil(cy + R * 1.9);
    for (let rr = r0; rr <= r1; rr++) for (let c = c0; c <= c1; c++) {
      const i = this.empty(r, c, rr);
      if (i < 0) continue;
      const u = (c + 0.5 - cx) / Rc, v = (rr + 0.5 - cy) / R;
      const d = Math.sqrt(u * u + v * v);
      if (d <= 1) {
        // a gibbous moon: the shadow side to the lower left, maria and craters on the face
        const z = Math.sqrt(1 - d * d);
        const lit = clamp(0.25 + 0.75 * (u * 0.55 - v * 0.35 + z * 0.75), 0, 1);
        const mare = noise(u * 2.2 + 7, v * 2.2 + 3) * 0.5 + noise(u * 6 + 1, v * 6 + 9) * 0.5;
        // thin clouds sliding across the face (in screen space, so they pass even while the moon rests)
        const cloud = 0.72 + 0.28 * Math.sin(0.32 * c - 0.5 * rr - 9 * W * t) * Math.sin(0.17 * c + 0.35 * rr + 4 * W * t + 0.5);
        const l = lit * (0.78 + 0.32 * mare - 0.18 * (mare > 0.62 ? 1 : 0)) * cloud;
        if (l < 0.13) continue; // the unlit side stays dark
        const kk = Math.min(1, 0.3 + 0.8 * l);
        // the limb reads as round brackets only while a cloud is not over it
        const limb = d > 0.88 && u * u > v * v * 0.6 && cloud > 0.82;
        g.glyph[i] = limb ? (u > 0 ? G_RP : G_LP) : MOON_G[Math.min(MOON_G.length - 1, Math.floor((1 - l) * MOON_G.length))];
        g.ink[i * 3] = 0.86 * kk; g.ink[i * 3 + 1] = 0.9 * kk; g.ink[i * 3 + 2] = 1.0 * kk;
      } else if (d < 1.9) {
        // the halo: sparse specks that turn with the clouds
        const a = Math.atan2(v, u);
        const h = Math.sin(a * 9 + d * 7 - 2 * W * t * 3) * Math.sin(a * 5 - d * 4 + W * t * 4);
        if (h < 0.8) continue;
        const kk = 0.14 * (1.9 - d) * (0.6 + 0.4 * h);
        g.glyph[i] = G_DOT;
        g.ink[i * 3] = 0.6 * kk + 0.02; g.ink[i * 3 + 1] = 0.7 * kk + 0.02; g.ink[i * 3 + 2] = kk + 0.04;
      }
    }
  }

  private drawSeeds(r: Raster, t: number, camX: number, camY: number) {
    const s = this.seeds, tiles = this.seedTiles;
    for (let i = 0; i < this.nSeeds; i++) {
      const z = s[i * 5 + 2], sc = (7 + z) / 7;
      let u = s[i * 5] + (s[i * 5 + 4] * t) / LOOP; u -= Math.floor(u);
      if (u < 0.03 || u > 0.97) continue;
      const ph = s[i * 5 + 3];
      const x = (((i % tiles) + u) / tiles - 0.5) * tiles * SEED_TILE * sc + camX;
      const y = s[i * 5 + 1] + 0.22 * Math.sin(3 * W * t + ph) + 0.08 * Math.sin(8 * W * t + 2 * ph) + 0.3 * gust(x, t);
      if (r.project(x, y, z, camX, camY, 0) === 0) continue;
      const c = Math.floor(r.out[0] / CW), rr = Math.floor(r.out[1] / CH);
      const tw = 0.5 + 0.5 * Math.sin(6 * W * t + ph * 5);
      const k = (0.35 + 0.35 * tw) * (z < 2 ? 1 : 0.75);
      const i0 = this.empty(r, c, rr);
      if (i0 >= 0) {
        r.g.glyph[i0] = tw > 0.85 ? G.star : G.plus;
        r.g.ink[i0 * 3] = 0.92 * k; r.g.ink[i0 * 3 + 1] = 0.94 * k; r.g.ink[i0 * 3 + 2] = 0.86 * k;
      }
      // the little stalk hangs below the fluff, swinging with the breeze
      const sw = Math.sin(3 * W * t + ph + 1);
      const i1 = this.empty(r, c + (sw > 0.6 ? 1 : sw < -0.6 ? -1 : 0), rr + 1);
      if (i1 >= 0) {
        r.g.glyph[i1] = sw > 0.6 ? G.slash : sw < -0.6 ? G.back : G_APOS;
        r.g.ink[i1 * 3] = 0.5 * k; r.g.ink[i1 * 3 + 1] = 0.5 * k; r.g.ink[i1 * 3 + 2] = 0.42 * k;
      }
    }
  }

  private drawMoths(r: Raster, t: number, camX: number, camY: number) {
    const m = this.moths;
    for (let i = 0; i < this.nMoths; i++) {
      const f = i * 6;
      // a looping, darting flight in the upper air
      const x = m[f] * this.viewW + 0.9 * Math.sin(2 * W * t + m[f + 2]) + 0.35 * Math.sin(7 * W * t + m[f + 3]) + 0.12 * Math.sin(19 * W * t + m[f + 4]);
      const y = m[f + 1] + 0.35 * Math.sin(3 * W * t + m[f + 5]) + 0.14 * Math.sin(11 * W * t + m[f + 2]) + 0.06 * Math.sin(23 * W * t);
      if (r.project(x, y, 0.8, camX, camY, 0) === 0) continue;
      const c = Math.floor(r.out[0] / CW), rr = Math.floor(r.out[1] / CH);
      // wings beat about five times a second
      const flap = Math.sin(300 * W * t + m[f + 3]);
      const cr = 0.8, cg = 0.72, cb = 0.55;
      const ib = this.empty(r, c, rr);
      if (ib >= 0) { r.g.glyph[ib] = G_O; r.g.ink[ib * 3] = cr * 0.75; r.g.ink[ib * 3 + 1] = cg * 0.75; r.g.ink[ib * 3 + 2] = cb * 0.75; }
      const up = flap > 0.35, down = flap < -0.35;
      const lw = up ? G.back : down ? G.slash : G.dash, rw = up ? G.slash : down ? G.back : G.dash;
      const wr = up ? rr - 1 : rr;
      const il = this.empty(r, c - 1, wr), ir = this.empty(r, c + 1, wr);
      const kw = 0.55;
      if (il >= 0) { r.g.glyph[il] = lw; r.g.ink[il * 3] = cr * kw; r.g.ink[il * 3 + 1] = cg * kw; r.g.ink[il * 3 + 2] = cb * kw; }
      if (ir >= 0) { r.g.glyph[ir] = rw; r.g.ink[ir * 3] = cr * kw; r.g.ink[ir * 3 + 1] = cg * kw; r.g.ink[ir * 3 + 2] = cb * kw; }
      if (down) {
        const i2 = this.empty(r, c, rr + 1);
        if (i2 >= 0) { r.g.glyph[i2] = G_V; r.g.ink[i2 * 3] = cr * 0.3; r.g.ink[i2 * 3 + 1] = cg * 0.3; r.g.ink[i2 * 3 + 2] = cb * 0.3; }
      } else if (up) {
        const i2 = this.empty(r, c, rr - 1);
        if (i2 >= 0) { r.g.glyph[i2] = G_CARET; r.g.ink[i2 * 3] = cr * 0.25; r.g.ink[i2 * 3 + 1] = cg * 0.25; r.g.ink[i2 * 3 + 2] = cb * 0.25; }
      }
    }
  }
}
