// Original scene for this project (not derived from any other work).
// Places kit addition (from the Three Gorges scene, used by the other mountain scenes too): a texture pass for
// terrain drawn by drawTerrain. The column marcher gives every cell a sample covers the same letter, so a tall
// cliff becomes vertical runs of one glyph (curtain stripes). This pass rebuilds each terrain cell's letter from
// its own world position (eye + ray x depth): rock gets horizontal bedding lines and vertical joints, foliage gets
// clumps, snow a soft grain, all keyed to world coordinates at a level of detail that follows the cell size (so the
// texture sticks to the mountain while the camera moves and does not sparkle far away).
import { Canvas, FAR, GL, RAMP, Ramp, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Heightfield } from './terrain.js';
import { fract as frac, ihash, noise } from './core.js';

export interface TextureOptions {
  /** Canvas tag of the terrain (drawTerrain's tag, default 2). */
  tag?: number;
  /** Per terrain material index: 'rock' (bedding + joints), 'foliage', 'snow', 'grass' or 'keep'. */
  kinds: ('rock' | 'foliage' | 'snow' | 'grass' | 'keep')[];
  /** Bedding spacing (m), or false for unbanded rock; warp is the rise over the warp wavelength. */
  bed?: number | false; bedWarp?: number;
  /** Joint spacing (m) along the horizontal coordinate (x + z). */
  joint?: number;
  /** Brightness gain applied to the tone-mapped ink before picking the letter (default 1.35). */
  gain?: number;
  /** Grain shimmer: each world texel re-picks its dither this many times per loop (whole number), staggered;
   *  needs tt and L. Invisible as motion, but breaks long static runs where the camera barely moves. */
  shimmer?: number; tt?: number; L?: number;
  /** 0..1: blend each cell's light with its left and right neighbours on the same surface (softens the column
   *  stripes of steep walls). Default 0. */
  smooth?: number;
  /** Half-width of that blend in cells (default 1). */
  smoothR?: number;
  /** Horizontal rock bands through foliage (limestone outcrops): every `period` m of height (warped by `warp` m
   *  along the slope) a band `width` (share of the period) is drawn as rock in colour `color`. */
  bands?: { period: number; width: number; warp: number; color: number[] };
  /** Letters for rock, light to heavy (default ".,:;=+*x%#&@"). */
  rockRamp?: string;
  /** Brightness below which a cell is left blank (default 0.07). */
  cut?: number;
}

let LB = new Float32Array(0);
const ROCK_RAMP = Uint8Array.from([...".,:;=+*x%#&@"].map((ch) => ch.charCodeAt(0) - 32));
const FOL = RAMP.foliage, ROCK = ROCK_RAMP, SNOW = RAMP.marble, GRASS = RAMP.grass;

export function terrainTexture(cv: Canvas, cam: Camera, hf: Heightfield, o: TextureOptions) {
  const tag = o.tag ?? 2, kinds = o.kinds, bed = o.bed || 14, warp = o.bedWarp ?? 4, joint = o.joint ?? 26, gain = o.gain ?? 1.35;
  const bedLines = o.bed !== false;
  const { cols, rows } = cv;
  const Z = cv.z, TG = cv.tag, gl = cv.g.glyph, ink = cv.g.ink;
  const CA = cam.colA, CB = cam.colB, RY = cam.rowY;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  const mpr = 18 / cam.f; // metres per row per metre of depth
  const shim = o.shimmer ?? 0, ph = shim > 0 ? (o.tt ?? 0) / (o.L ?? 1) : 0;
  const sm = o.smooth ?? 0;
  const smR = o.smoothR ?? 1, bands = o.bands, ROCKR = o.rockRamp ? Uint8Array.from([...o.rockRamp].map((ch) => ch.charCodeAt(0) - 32)) : ROCK;
  if (sm > 0) {
    // light of every terrain cell before this pass changes it (scratch buffer, rewritten each frame)
    if (LB.length < cols * rows) LB = new Float32Array(cols * rows);
    for (let i = 0; i < cols * rows; i++) { const j = i * 3; LB[i] = TG[i] === tag ? 0.3 * ink[j] + 0.55 * ink[j + 1] + 0.15 * ink[j + 2] : -1; }
  }
  for (let r = 0; r < rows; r++) {
    const Y = RY[r];
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (TG[i] !== tag) continue;
      const d = Z[i];
      if (d >= FAR) continue;
      if (gl[i] === 0) continue; // dropped by the fog (or never lettered)
      const a = CA[c], b = CB[c];
      const x = ex + (rx * a + ux * Y + fx * b) * d, y = ey + (ry * a + uy * Y + fy * b) * d, z = ez + (rz * a + uz * Y + fz * b) * d;
      const kind = kinds[hf.mat[hf.texel(x, z)]] ?? 'keep';
      if (kind === 'keep') continue;
      const j = i * 3;
      let l = (0.3 * ink[j] + 0.55 * ink[j + 1] + 0.15 * ink[j + 2]) * gain;
      if (sm > 0) {
        const l0 = LB[i];
        let acc = 0, n = 0;
        for (let o2 = -smR; o2 <= smR; o2++) {
          if (o2 === 0 || c + o2 < 0 || c + o2 >= cols) continue;
          const lv = LB[i + o2];
          if (lv >= 0 && Math.abs(Z[i + o2] - d) < d * 0.15) { acc += lv; n++; }
        }
        if (n > 0 && l0 > 0.004) {
          const ls = l0 + ((acc / n) - l0) * sm;
          const f = Math.max(0.5, Math.min(2, ls / l0));
          ink[j] = Math.min(1, ink[j] * f); ink[j + 1] = Math.min(1, ink[j + 1] * f); ink[j + 2] = Math.min(1, ink[j + 2] * f);
          const wsh = cv.wash; wsh[j] *= f; wsh[j + 1] *= f; wsh[j + 2] *= f;
          l = ls * gain;
        }
      }
      // level of detail: a world quantum about one cell, in powers of two (changes only at thresholds)
      const m = d * mpr;
      let q = 1; while (q < m) q *= 2;
      const qx = Math.floor(x / q), qy = Math.floor(y / q), qz0 = Math.floor(z / q);
      // shimmer: the texel's dither steps along a golden-ratio sequence (whole steps per loop, staggered per
      // texel), so consecutive steps always pick a clearly different letter
      const qz = qz0;
      const gofs = shim > 0 ? 0.6180339887 * (Math.floor(ph * shim + ihash(qx, qy, qz0)) % shim) : 0;
      let g: number, k = 1;
      let kd = kind;
      if (bands && kd === 'foliage') {
        const bp = (y + bands.warp * Math.sin((x + z) / 170) + 0.5 * bands.warp * Math.sin((x - z) / 61)) / bands.period;
        if (bp - Math.floor(bp) < bands.width) {
          kd = 'rock';
          // the outcrop takes the limestone colour, keeping the light the slope received
          const lum = Math.max(0.02, l / gain), bc = bands.color;
          ink[j] = Math.min(1, bc[0] * lum * 2.2); ink[j + 1] = Math.min(1, bc[1] * lum * 2.2); ink[j + 2] = Math.min(1, bc[2] * lum * 2.2);
          l = Math.min(1, lum * 1.6) * gain;
        }
      }
      if (kd === 'rock') {
        const h = frac(ihash(qx + qz * 7, qy, 41) + gofs);
        const by = y / bed + (warp / bed) * Math.sin((x + z) / 140);
        const fb = by - Math.floor(by);
        const lineOk = bedLines && bed / m >= 2.2; // the bedding resolves only if a layer spans a couple of rows
        const s = (x + z) / joint + 0.6 * Math.sin(y / 37);
        const fj = s - Math.floor(s);
        if (lineOk && fb < 0.1) { g = ihash(Math.floor(s * 3), Math.floor(by), 5) < 0.5 ? GL.under : GL.dash; k = 0.78; }
        else if (joint / m >= 1.6 && fj < 0.07 && ihash(Math.floor(s), Math.floor(by), 9) < 0.7) { g = GL.pipe; k = 0.7; }
        else {
          // light varies over the face in lenses along the bedding, so a column the marcher filled with one
          // sample still reads as rock, not a curtain stripe
          const v = noise((x + z) / 31 + 0.3 * y / bed, y / (bed * 0.55));
          k = 0.62 + 0.7 * v;
          g = rampGlyph(ROCKR, l * k, (h - 0.5) * 1.4);
        }
      } else if (kd === 'foliage') {
        const h = frac(ihash(qx, qy, qz) + gofs);
        const v = noise((x - z) / 14 + 50, y / 9);
        k = 0.6 + 0.65 * v + 0.2 * (h - 0.5);
        g = rampGlyph(FOL, l * k, h - 0.5);
      } else if (kind === 'grass') {
        const h = frac(ihash(qx, qy + 3, qz) + gofs);
        g = rampGlyph(GRASS, l, h - 0.5);
      } else {
        const h = frac(ihash(qx, qy + 9, qz) + gofs);
        g = rampGlyph(SNOW, l, (h - 0.5) * 2.2);
        k = 0.94 + 0.12 * h;
      }
      // the darkest cells stay black (OLED, and the lit share): a dithered cut-off keyed to the world
      gl[i] = l < (o.cut ?? 0.07) * (0.6 + 0.8 * ihash(qx, qy, qz + 5)) ? 0 : g === 0 ? GL.dot : g;
      if (k !== 1) { ink[j] = Math.min(1, ink[j] * k); ink[j + 1] = Math.min(1, ink[j + 1] * k); ink[j + 2] = Math.min(1, ink[j + 2] * k); }
    }
  }
}
export type { Ramp };
