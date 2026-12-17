// Original scene for this project (not derived from any other work).
//
// Clover leaflets: a heart-shaped blade (point at the stalk, notch at the rim), folded along its
// midrib, lit by a key light, a back light shining through it and a rim. Veins and the pale chevron
// are drawn with line glyphs that follow their direction on the screen; the rim with the glyph of
// the edge's tangent, so the silhouette reads cleanly.
import { Raster, G, RAMP, lineGlyph } from '../../dragon/raster.js';
import { glyphId, clamp, TAU } from '../../kit/math.js';

const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const NR = RAMP_G.length;
/** Brightness 0..1 to a letter of the ramp (heaviest = brightest). */
export function rampGlyph(l: number): number {
  const v = l < 0 ? 0 : l > 1 ? 1 : l;
  return RAMP_G[Math.floor((1 - v) * (NR - 1) * 0.92)];
}

const n3 = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
/** Key light: upper left, in front. */
export const KEY = n3(-0.4, 0.62, -0.75);
/** Back light: upper right, behind the plants (moonlight through the leaves). */
export const BACK = n3(0.45, 0.5, 0.78);
const HK = n3(KEY[0], KEY[1], KEY[2] - 1);

export type Rgb = [number, number, number];
export interface LeafPalette { deep: Rgb; mid: Rgb; high: Rgb; vein: Rgb; chev: Rgb; rim: Rgb; glow: Rgb }

export const HERO_PAL: LeafPalette = {
  deep: [0.01, 0.13, 0.17], mid: [0.08, 0.56, 0.3], high: [0.55, 0.96, 0.38],
  vein: [0.42, 0.9, 0.42], chev: [0.72, 0.98, 0.7], rim: [0.62, 1.0, 0.5], glow: [0.2, 0.32, 0.0],
};
export const MEADOW_PAL: LeafPalette = {
  deep: [0.01, 0.08, 0.14], mid: [0.04, 0.32, 0.3], high: [0.28, 0.66, 0.48],
  vein: [0.2, 0.6, 0.4], chev: [0.4, 0.72, 0.56], rim: [0.3, 0.8, 0.55], glow: [0.1, 0.18, 0.04],
};
export const GOLD: Rgb = [1.0, 0.8, 0.3];
/** Cool moonlight on the rims. */
export const MOON: Rgb = [0.55, 0.85, 1.0];

const G_STAR = G.star, G_PLUS = G.plus;
const SOFT_G = Uint8Array.from([...".,:;=+ox"].map(glyphId));
const NOTCH = 0.2, NOTCH_W = 0.035;

/** One leaflet in the world. Set the frame fields, then call draw(). */
export class LeafPainter {
  // base point (where the leaflet meets its stalk)
  cx = 0; cy = 0; cz = 0;
  // unit vectors: out along the midrib, side across, up out of the blade (towards the viewer)
  ox = 0; oy = 1; oz = 0;
  sx = 1; sy = 0; sz = 0;
  ux = 0; uy = 0; uz = -1;
  L = 0.7; // length from stalk to notch
  Wd = 0.26; // half width scale
  fold = 0.25; // edges lift towards `up` (fraction of the half width)
  droop = -0.1; // the tip bends away (fraction of the length)
  bright = 1;
  detail = 2; // 0 far: body and rim, 1: + midrib and chevron, 2: + side veins and sparkle
  pal: LeafPalette = HERO_PAL;
  camX = 0; camY = 0;
  // the golden run along the rims: head position on the perimeter of all leaflets, 0..nLeaves
  leafIndex = 0; nLeaves = 4; sparkHead = -1; sparkAmp = 0; sparkSeed = 0;
  /** Extra warm light (a firefly near the leaf): screen position in pixels and strength. */
  warmX = 0; warmY = 0; warmK = 0;
  /** Phase of the travelling cloud light (set per frame). */
  cloudPh = 0;
  readonly p = new Float64Array(3);

  /** World point of leaf coordinates (a across -1.15..1.15, b along -1..1.25) into this.p. */
  point(a: number, b: number) {
    const along = ((b + 1) * this.L) / 2.25, across = a * this.Wd;
    const lift = (this.fold * across * across) / this.Wd + (this.droop * along * along) / this.L;
    this.p[0] = this.cx + this.ox * along + this.sx * across + this.ux * lift;
    this.p[1] = this.cy + this.oy * along + this.sy * across + this.uy * lift;
    this.p[2] = this.cz + this.oz * along + this.sz * across + this.uz * lift;
  }

  draw(r: Raster, stepWorld: number) {
    const L = this.L, Wd = this.Wd, pal = this.pal, bright = this.bright;
    const bs = (2.25 / L) * stepWorld;
    const as = stepWorld / Wd;
    const camX = this.camX, camY = this.camY;
    // screen basis of the blade (pixels per world unit), for the direction of line glyphs
    r.project(this.cx, this.cy, this.cz, camX, camY, 0);
    const x0 = r.out[0], y0 = r.out[1];
    r.project(this.cx + this.ox, this.cy + this.oy, this.cz + this.oz, camX, camY, 0);
    const osx = r.out[0] - x0, osy = r.out[1] - y0;
    r.project(this.cx + this.sx, this.cy + this.sy, this.cz + this.sz, camX, camY, 0);
    const ssx = r.out[0] - x0, ssy = r.out[1] - y0;
    const midGlyph = lineGlyph(osx, osy);
    const edgeW = 1.15 * Math.max(as, bs);
    const VF = 1.7; // side veins per unit of b
    const veinW = bs * VF * 0.7;
    const fold = this.fold, droop = this.droop;
    const g = r.g, W = g.cols * 12, H = g.rows * 18;
    const kx = KEY[0], ky = KEY[1], kz = KEY[2];
    const bx = BACK[0], by = BACK[1], bz = BACK[2];
    const detail = this.detail;
    const spark = this.sparkAmp > 0.01 && this.sparkHead >= 0;
    for (let b = -1 + bs * 0.5; b < 1.27; b += bs) {
      const along = ((b + 1) * L) / 2.25;
      for (let a = -1.16 + as * 0.5; a < 1.16; a += as) {
        const a2 = a * a;
        // deepen the notch at the rim: shift b near the midline
        const nE = NOTCH * Math.exp(-a2 / NOTCH_W);
        const be = b + nE, be2 = be * be, be3 = be2 * be;
        const q = a2 + be2 - 1;
        const h = q * q * q - a2 * be3;
        if (h > 0) continue;
        const gbe = 6 * be * q * q - 3 * a2 * be2;
        const ga = 6 * a * q * q - 2 * a * be3 + gbe * (-2 * a / NOTCH_W) * nE, gb = gbe;
        const gl = Math.sqrt(ga * ga + gb * gb) + 1e-6;
        const dist = -h / gl;
        const across = a * Wd;
        const lift = (fold * across * across) / Wd + (droop * along * along) / L;
        const px = this.cx + this.ox * along + this.sx * across + this.ux * lift;
        const py = this.cy + this.oy * along + this.sy * across + this.uy * lift;
        const pz = this.cz + this.oz * along + this.sz * across + this.uz * lift;
        if (r.project(px, py, pz, camX, camY, 0) === 0) continue;
        const sxp = r.out[0], syp = r.out[1], dep = r.out[2];
        if (sxp < 0 || syp < 0 || sxp >= W || syp >= H) continue;
        // normal
        const dA = (2 * fold * across) / Wd, dL = (2 * droop * along) / L;
        let nx = this.ux - this.sx * dA - this.ox * dL;
        let ny = this.uy - this.sy * dA - this.oy * dL;
        let nz = this.uz - this.sz * dA - this.oz * dL;
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx /= nl; ny /= nl; nz /= nl;
        if (nz > 0) { nx = -nx; ny = -ny; nz = -nz; }
        const dif = nx * kx + ny * ky + nz * kz;
        const d = dif > 0 ? dif : 0;
        const tr0 = -(nx * bx + ny * by + nz * bz);
        const trans = tr0 > 0 ? tr0 : 0;
        const sp0 = nx * HK[0] + ny * HK[1] + nz * HK[2];
        const spec = sp0 > 0 ? Math.pow(sp0, 40) * 0.6 : 0;
        const rim = 1 - Math.abs(nz);
        // the blade is darker towards its stalk and brighter towards the rim
        const radial = 0.6 + 0.4 * clamp((b + 1) / 1.5, 0, 1);
        // thin clouds drifting past the moon: a slow travelling ripple of light over the leaves
        const cloud = 0.86 + 0.14 * Math.sin(1.7 * px - 0.8 * py + this.cloudPh);
        let lum = (0.16 + 0.6 * d + 0.2 * trans + 0.2 * rim * rim) * radial * cloud;
        let warm = 0;
        if (this.warmK > 0) {
          const ddx = (sxp - this.warmX) / 12, ddy = (syp - this.warmY) / 18;
          warm = this.warmK * Math.exp(-(ddx * ddx * 0.36 + ddy * ddy) / 40);
          lum += warm * 0.5;
        }
        if (dist < edgeW) {
          // rim: the glyph follows the edge
          const tdx = -gb * Wd, tdb = ga * (L / 2.25);
          let gl2 = lineGlyph(ssx * tdx + osx * tdb, ssy * tdx + osy * tdb);
          // moonlight from behind, upper right, catches the rims that face it: a cool accent
          const nsx = ssx * (ga / Wd) + osx * (gb * 2.25 / L), nsy = ssy * (ga / Wd) + osy * (gb * 2.25 / L);
          const nsl = Math.sqrt(nsx * nsx + nsy * nsy) + 1e-6;
          const mo0 = (nsx * 0.75 - nsy * 0.66) / nsl;
          const moon = mo0 > 0 ? mo0 * mo0 : 0;
          const e = (0.36 + 0.4 * trans + 0.3 * d + 0.3 * rim + 0.3 * spec + 0.45 * moon) * bright;
          let cr = (pal.rim[0] + (MOON[0] - pal.rim[0]) * moon * 0.85) * e;
          let cg = (pal.rim[1] + (MOON[1] - pal.rim[1]) * moon * 0.85) * e;
          let cb = (pal.rim[2] + (MOON[2] - pal.rim[2]) * moon * 0.85) * e;
          if (spark) {
            const per = Math.atan2(a, b - 0.15) / TAU + 0.5; // 0..1 around the rim
            let dd = this.leafIndex + per - this.sparkHead;
            const n = this.nLeaves;
            dd -= Math.round(dd / n) * n;
            let s = Math.exp(-(dd * dd) / 0.012);
            // glitter left behind the head
            if (dd < 0 && dd > -1.2) {
              const hsh = Math.sin(a * 912.7 + b * 381.3 + this.sparkSeed * 17.1 + Math.floor((this.sparkHead + dd) * 9) * 3.7) * 43758.5;
              if (hsh - Math.floor(hsh) > 0.82) s = Math.max(s, 0.6 * Math.exp(dd * 2.2));
            }
            s *= this.sparkAmp;
            if (s > 0.08) {
              cr += (GOLD[0] - cr) * Math.min(1, s * 1.4); cg += (GOLD[1] - cg) * Math.min(1, s * 1.4); cb += (GOLD[2] - cb) * Math.min(1, s * 1.4);
              if (s > 0.6) { gl2 = G_STAR; cr = 1; cg = 0.95; cb = 0.7; } else if (s > 0.36) gl2 = G_PLUS;
            }
          }
          if (warm > 0.05) { cr += warm * 0.5; cg += warm * 0.45; cb += warm * 0.1; }
          r.put(sxp, syp, dep - 0.006, gl2, cr, cg, cb);
          continue;
        }
        const aa = a < 0 ? -a : a;
        // midrib
        if (detail >= 1 && aa < as * 0.55 && b < 0.9) {
          const e = (0.35 + 0.5 * lum + 0.25 * trans) * bright;
          r.put(sxp, syp, dep - 0.004, midGlyph, pal.vein[0] * e + warm * 0.4, pal.vein[1] * e + warm * 0.4, pal.vein[2] * e);
          continue;
        }
        // side veins: from the midrib out and forward
        if (detail >= 2 && aa > as * 1.3 && aa < 0.62 && b > -0.75 && dist > edgeW * 1.6) {
          const vf = (b - 0.62 * aa + 0.3) * VF;
          if (vf - Math.floor(vf) < veinW) {
            const sg = a < 0 ? -1 : 1;
            const vdx = sg * Wd, vdb = 0.62 * (L / 2.25);
            const e = (0.18 + 0.4 * lum + 0.12 * trans) * bright;
            r.put(sxp, syp, dep - 0.003, lineGlyph(ssx * vdx + osx * vdb, ssy * vdx + osy * vdb), pal.vein[0] * e, pal.vein[1] * e, pal.vein[2] * e);
            continue;
          }
        }
        // body colour: deep -> mid -> high, a yellow glow where the back light shines through
        const s1 = clamp(lum * 1.5, 0, 1), s2 = clamp((lum - 0.5) * 2.2, 0, 1);
        let cr = pal.deep[0] + (pal.mid[0] - pal.deep[0]) * s1;
        let cg = pal.deep[1] + (pal.mid[1] - pal.deep[1]) * s1;
        let cb = pal.deep[2] + (pal.mid[2] - pal.deep[2]) * s1;
        cr += (pal.high[0] - cr) * s2; cg += (pal.high[1] - cg) * s2; cb += (pal.high[2] - cb) * s2;
        cr += pal.glow[0] * trans; cg += pal.glow[1] * trans; cb += pal.glow[2] * trans;
        // pale chevron across the blade
        if (detail >= 1 && aa < 0.85) {
          const cbd = b - (-0.02 + 0.72 * aa);
          if (cbd > -0.13 && cbd < 0.13) {
            const m = 0.75 * (1 - Math.abs(cbd) / 0.13);
            cr += (pal.chev[0] - cr) * m; cg += (pal.chev[1] - cg) * m; cb += (pal.chev[2] - cb) * m;
            lum += 0.22 * m;
          }
        }
        const k = (0.32 + 0.75 * lum) * bright;
        if (detail === 0) {
          // small clovers of the meadow: a soft stippled fill inside a crisp rim
          r.put(sxp, syp, dep, SOFT_G[Math.max(0, Math.min(SOFT_G.length - 1, Math.floor(lum * SOFT_G.length) - (((Math.floor(a * 5) + Math.floor(b * 4)) & 1))))], cr * k * 0.9, cg * k * 0.9, cb * k * 0.9);
          continue;
        }
        r.put(sxp, syp, dep, rampGlyph((lum + spec * 0.5) * (0.45 + 0.55 * bright)), cr * k + spec * 0.6 * bright + warm * 0.5, cg * k + spec * 0.7 * bright + warm * 0.45, cb * k + spec * 0.5 * bright + warm * 0.1);
      }
    }
  }
}
