// Original scene for this project (not derived from any other work).
//
// The night meadow around the lucky clover: grass blades bending in travelling wind waves, three-leaf
// clovers at every depth (a rare four-leaf one among them), drifting seeds and pollen, fireflies that
// wander and blink, and a few faint stars that drift above the grass.
import { Raster, G, CW, CH, lineGlyph } from '../../dragon/raster.js';
import { mulberry32, clamp, glyphId, TAU } from '../../kit/math.js';
import { Clover } from './hero.js';
import { MEADOW_PAL, type LeafPalette } from './plant.js';
import { LOOP, W, wind, gust, since } from './wind.js';

const CAM_D = 7;
const MOTE_TILE = 4; // world units
const VERT_G = Uint8Array.from([..."|!:;"].map(glyphId));
const G_DOT = glyphId('.'), G_APOS = glyphId("'"), G_COLON = glyphId(':'), G_COMMA = glyphId(','), G_O = glyphId('o'), G_BACKTICK = glyphId('`');

export interface MeadowOpts { viewW: number; viewH: number; ground: number; seed: number; heroX: number; luckyXs: number[] }

const LUCKY_PAL: LeafPalette = {
  deep: [0.02, 0.17, 0.09], mid: [0.08, 0.5, 0.22], high: [0.42, 0.85, 0.32],
  vein: [0.35, 0.78, 0.38], chev: [0.6, 0.9, 0.6], rim: [0.52, 0.92, 0.45], glow: [0.16, 0.26, 0.0],
};

export class Meadow {
  // grass: x, z, height, lean, flex, shade
  private grass: Float32Array; private nGrass: number;
  private clovers: Clover[] = [];
  private cloverZ: Float32Array;
  // motes: x0 (0..1 of the span), y, z, speed factor (integer laps), phase, size
  private motes: Float32Array; private nMotes: number;
  // fireflies: home x, y, z, phases..., blink times
  private flies: Float32Array; private nFlies: number;
  private stars: Float32Array; private nStars: number;
  private moteTiles: number;
  /** Brightest firefly near the hero this frame (screen pixels, strength). */
  glowX = 0; glowY = 0; glowK = 0;

  constructor(private o: MeadowOpts) {
    const rnd = mulberry32(o.seed ^ 0x51c0de);
    const halfAt = (z: number) => (o.viewW / 2 + 0.6) * ((CAM_D + z) / CAM_D);
    // grass in depth layers: dense in front and in the far field
    this.nGrass = Math.round(o.viewW * 36);
    this.grass = new Float32Array(this.nGrass * 6);
    for (let i = 0; i < this.nGrass; i++) {
      const u = rnd();
      const z = u < 0.12 ? -1.7 + rnd() * 1.3 : -0.3 + Math.pow(rnd(), 0.8) * 8.5;
      const hw = halfAt(z);
      this.grass[i * 6] = (rnd() * 2 - 1) * hw;
      this.grass[i * 6 + 1] = z;
      const near = z < -0.3;
      this.grass[i * 6 + 2] = near ? 0.45 + rnd() * 0.75 : 0.22 + rnd() * 0.5 + (z > 5 ? rnd() * 0.35 : 0);
      this.grass[i * 6 + 3] = (rnd() - 0.5) * 0.6;
      this.grass[i * 6 + 4] = 0.35 + rnd() * 0.45;
      this.grass[i * 6 + 5] = rnd();
    }
    // three-leaf clovers scattered over the field; every so often a four-leaf one
    const nC = Math.round(o.viewW * 2.2);
    this.cloverZ = new Float32Array(nC);
    for (let i = 0; i < nC; i++) {
      const z = -0.5 + Math.pow(rnd(), 1.3) * 5;
      let x = (rnd() * 2 - 1) * halfAt(z);
      // keep the hero's crown clear
      if (Math.abs(x - o.heroX) < 0.7 && z < 2) x += x < o.heroX ? -0.8 : 0.8;
      const far = clamp((z + 0.6) / 7, 0, 1);
      const four = rnd() < 0.06;
      this.clovers.push(new Clover({
        x, z, ground: o.ground, height: 0.25 + rnd() * 0.5, leaf: 0.26 + rnd() * 0.14, leaves: four ? 4 : 3,
        seed: Math.floor(rnd() * 1e9), pal: MEADOW_PAL, bright: 0.75 - 0.45 * far, detail: z < 2.5 ? 1 : 0, nod: 0.55 + rnd() * 0.35,
      }));
      this.cloverZ[i] = z;
    }
    // rare lucky clovers across a wide canvas: smaller cousins of the hero
    for (const x of o.luckyXs) {
      this.clovers.push(new Clover({
        x, z: 1.2 + rnd() * 1.2, ground: o.ground, height: 1.2 + rnd() * 0.5, leaf: 0.42 + rnd() * 0.1, leaves: 4,
        seed: Math.floor(rnd() * 1e9), pal: LUCKY_PAL, bright: 0.85, detail: 2,
      }));
    }
    // seeds and pollen
    this.moteTiles = Math.max(1, Math.ceil((o.viewW + 1.6) / MOTE_TILE));
    this.nMotes = Math.round(o.viewW * 9);
    this.motes = new Float32Array(this.nMotes * 6);
    for (let i = 0; i < this.nMotes; i++) {
      this.motes[i * 6] = rnd();
      this.motes[i * 6 + 1] = o.ground + 0.2 + rnd() * (o.viewH * 0.85);
      this.motes[i * 6 + 2] = -1 + rnd() * 6;
      this.motes[i * 6 + 3] = 1 + Math.floor(rnd() * 2.5);
      this.motes[i * 6 + 4] = rnd() * TAU;
      this.motes[i * 6 + 5] = rnd();
    }
    // fireflies
    this.nFlies = Math.round(4 + o.viewW * 1.2);
    this.flies = new Float32Array(this.nFlies * 12);
    for (let i = 0; i < this.nFlies; i++) {
      const z = -0.8 + rnd() * 5;
      const f = i * 12;
      this.flies[f] = (rnd() * 2 - 1) * halfAt(z) * 0.95;
      this.flies[f + 1] = o.ground + 0.5 + rnd() * 2.2;
      this.flies[f + 2] = z;
      for (let k = 3; k < 8; k++) this.flies[f + k] = rnd() * TAU;
      this.flies[f + 8] = 0.5 + rnd() * 0.6; // wander radius
      // three blinks a loop at hashed times
      this.flies[f + 9] = rnd() * LOOP; this.flies[f + 10] = rnd() * LOOP; this.flies[f + 11] = rnd() * LOOP;
    }
    this.nStars = Math.round(o.viewW * 7);
    this.stars = new Float32Array(this.nStars * 4);
    for (let i = 0; i < this.nStars * 4; i++) this.stars[i] = rnd();
  }

  draw(r: Raster, t: number, camX: number, camY: number, cellWorld: number) {
    this.drawGrass(r, t, camX, camY);
    for (let i = 0; i < this.clovers.length; i++) this.clovers[i].draw(r, t, camX, camY, cellWorld);
    this.drawMotes(r, t, camX, camY);
    this.drawStars(r, t);
  }

  private drawGrass(r: Raster, t: number, camX: number, camY: number) {
    const gr = this.grass, yG = this.o.ground;
    for (let i = 0; i < this.nGrass; i++) {
      const x = gr[i * 6], z = gr[i * 6 + 1], h = gr[i * 6 + 2], lean = gr[i * 6 + 3], flex = gr[i * 6 + 4], sh = gr[i * 6 + 5];
      const wv = wind(x, t - 0.2 * flex) * flex + lean + 0.06 * Math.sin(23 * W * t + sh * 40) + 0.3 * Math.sin((4 + ((sh * 97) | 0) % 6) * W * t + sh * 61);
      const dx = wv * h * 0.55;
      const far = clamp((z + 1.7) / 10, 0, 1);
      const near = z < -0.3;
      const k = near ? 0.22 + 0.1 * sh : (0.42 - 0.3 * far) * (0.7 + 0.5 * sh);
      const lift = 1 - clamp(dx * dx / (h * h), 0, 0.5) * 0.6;
      let px = x, py = yG, pz = z;
      const segs = near ? 5 : 3;
      for (let s = 1; s <= segs; s++) {
        const q = s / segs;
        const nx = x + dx * Math.pow(q, 1.3), ny = yG + h * q * lift, nz = z;
        const tip = q * q;
        // the gust lights the tips a little as it bends them into the moonlight
        const gl = 1 + 0.6 * gust(x, t) * tip;
        // upright parts of blades use one of a few vertical glyphs, so blades sweeping through a cell change it
        const sx0 = r.project(px, py, pz, camX, camY, 0) ? r.out[0] : 0, sy0 = r.out[1];
        r.project(nx, ny, nz, camX, camY, 0);
        let lg = lineGlyph(r.out[0] - sx0, r.out[1] - sy0);
        if (lg === G.pipe) lg = VERT_G[(i + Math.floor(t / 7.5 + sh * 8)) % VERT_G.length]; // one glyph per blade (no flicker at the joints), changing every 7.5 s (8 steps a loop, a multiple of the 4 glyphs)
        r.stroke(px, py, pz, nx, ny, nz, (0.05 + 0.2 * tip) * k * gl, (0.32 + 0.5 * tip) * k * gl, (0.2 + 0.2 * tip) * k * gl, camX, camY, 0, lg);
        px = nx; py = ny; pz = nz;
      }
    }
  }

  /** Drawn first: it also finds the firefly that lights the hero. */
  drawFlies(r: Raster, t: number, camX: number, camY: number, heroX: number, heroY: number) {
    const fl = this.flies;
    const cols = r.g.cols, rows = r.g.rows;
    let bestK = 0, bx = 0, by = 0;
    for (let i = 0; i < this.nFlies; i++) {
      const f = i * 12;
      const R = fl[f + 8];
      // wandering path: a few integer harmonics, so it closes over the loop
      const x = fl[f] + R * (0.9 * Math.sin(W * t + fl[f + 3]) + 0.45 * Math.sin(3 * W * t + fl[f + 4]) + 0.2 * Math.sin(7 * W * t + fl[f + 5]));
      const y = fl[f + 1] + R * 0.5 * (0.7 * Math.sin(2 * W * t + fl[f + 6]) + 0.3 * Math.sin(5 * W * t + fl[f + 7]) + 0.12 * Math.sin(13 * W * t + fl[f + 3]));
      const z = fl[f + 2] + R * 0.6 * Math.sin(2 * W * t + fl[f + 5]);
      let blink = 0;
      for (let b = 9; b < 12; b++) {
        const d = since(t, fl[f + b]);
        if (d < 0.35) blink = Math.max(blink, d / 0.35);
        else if (d < 2.6) blink = Math.max(blink, Math.exp(-(d - 0.35) * 1.6));
      }
      const glow = 0.24 + 0.76 * blink + 0.06 * Math.sin(9 * W * t + fl[f + 4] * 3);
      if (r.project(x, y, z, camX, camY, 0) === 0) continue;
      const sx = r.out[0], sy = r.out[1], dep = r.out[2];
      const c = Math.floor(sx / CW), rr = Math.floor(sy / CH);
      if (c < 0 || rr < 0 || c >= cols || rr >= rows) continue;
      const gl = glow > 0.75 ? G.at : glow > 0.45 ? G_O : glow > 0.25 ? G_COLON : G_DOT;
      r.put(sx, sy, dep - 0.5, gl, 1.0 * glow + 0.05, 0.86 * glow + 0.05, 0.28 * glow);
      if (glow > 0.55) {
        // a soft halo of specks around a bright blink, only on empty sky
        const hk = (glow - 0.55) * 1.2;
        for (let m = 0; m < 4; m++) {
          const ox = m === 0 ? -CW : m === 1 ? CW : 0, oy = m === 2 ? -CH : m === 3 ? CH : 0;
          const cc = Math.floor((sx + ox) / CW), cr2 = Math.floor((sy + oy) / CH);
          if (cc < 0 || cr2 < 0 || cc >= cols || cr2 >= rows) continue;
          const j = cr2 * cols + cc;
          if (r.g.glyph[j] !== 0) continue; // drawn first: later, nearer letters overwrite the halo
          r.put(sx + ox, sy + oy, dep + 0.5, m < 2 ? G.dash : G_APOS, 0.7 * hk, 0.55 * hk, 0.14 * hk);
        }
      }
      // the brightest one near the hero lights its leaves
      const dxh = (sx - heroX) / CW, dyh = (sy - heroY) / CH;
      const near = Math.exp(-(dxh * dxh * 0.36 + dyh * dyh) / 900);
      if (glow * near > bestK) { bestK = glow * near; bx = sx; by = sy; }
    }
    this.glowX = bx; this.glowY = by; this.glowK = bestK > 0.3 ? bestK : 0;
  }

  private drawMotes(r: Raster, t: number, camX: number, camY: number) {
    const m = this.motes;
    for (let i = 0; i < this.nMotes; i++) {
      const z = m[i * 6 + 2];
      // drift right with the wind through its own tile of a fixed width (the speed does not depend
      // on the canvas width), a whole number of crossings per loop; it fades out where it wraps
      const sc = (CAM_D + z) / CAM_D;
      const tiles = this.moteTiles;
      let u = m[i * 6] + (m[i * 6 + 3] * t) / LOOP;
      u -= Math.floor(u);
      if (u < 0.04 || u > 0.96) continue;
      const x = (((i % tiles) + u) / tiles - 0.5) * tiles * MOTE_TILE * sc + camX;
      const ph = m[i * 6 + 4];
      const y = m[i * 6 + 1] + 0.18 * Math.sin(4 * W * t + ph) + 0.07 * Math.sin(11 * W * t + 2 * ph) + 0.25 * gust(x, t) ;
      if (r.project(x, y, z, camX, camY, 0) === 0) continue;
      const sz = m[i * 6 + 5];
      const tw = 0.5 + 0.5 * Math.sin(7 * W * t + ph * 3);
      const near = z < 0.8;
      const gl = sz > 0.93 ? (tw > 0.7 ? G.star : G.plus) : sz > 0.6 ? (tw > 0.5 ? G_APOS : G_BACKTICK) : near ? G_COLON : sz > 0.3 ? G_DOT : G_COMMA;
      const k = (0.2 + 0.3 * tw) * (near ? 1 : 0.7) * (sz > 0.93 ? 1.6 : 1);
      const ri = r.out[1] / CH | 0, ci = r.out[0] / CW | 0;
      if (ci < 0 || ri < 0 || ci >= r.g.cols || ri >= r.g.rows) continue;
      if (r.g.glyph[ri * r.g.cols + ci] !== 0 && !near) continue;
      r.put(r.out[0], r.out[1], r.out[2] - (near ? 0.2 : 0), gl, 0.95 * k, 0.86 * k, 0.55 * k);
    }
  }

  private drawStars(r: Raster, t: number) {
    const s = this.stars, g = r.g, cols = g.cols, rows = g.rows;
    for (let i = 0; i < this.nStars; i++) {
      // slow drift to the left, a whole lap per loop
      // drift left about 3 columns a second whatever the width (a whole number of laps per loop)
      const nT = Math.max(1, Math.round(cols / 190));
      let x = s[i * 4] - t / LOOP; x -= Math.floor(x);
      x = ((i % nT) + x) / nT;
      const y = s[i * 4 + 1] * 0.42;
      const c = Math.floor(x * cols), rr = Math.floor(y * rows);
      const j = rr * cols + c;
      if (g.glyph[j] !== 0 || r.z[j] < 1e8) continue;
      const tw = 0.5 + 0.5 * Math.sin((3 + Math.floor(s[i * 4 + 2] * 5)) * W * t + s[i * 4 + 3] * TAU);
      const k = 0.08 + 0.22 * tw * (0.4 + 0.6 * (1 - y));
      g.glyph[j] = tw > 0.92 && s[i * 4 + 2] > 0.6 ? G.plus : G_DOT;
      g.ink[j * 3] = 0.6 * k; g.ink[j * 3 + 1] = 0.72 * k; g.ink[j * 3 + 2] = 1.0 * k;
    }
  }
}
