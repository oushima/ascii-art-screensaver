// Original scene for this project (not derived from any other work).
// The supporting cast: shock rings, little hearts and sparks shed at each beat, hearts floating up
// across the width and fine drifting motes that light up as a shock ring passes them.
import { CW, CH, lineGlyph, type Raster } from '../../dragon/raster.js';
import { glyphId, mulberry32, TAU } from '../../kit/math.js';
import { mod } from './rhythm.js';

// little hearts drawn from letters, smallest to largest
const TEMPLATES: string[][] = [
  ['v'],
  ['(\\/)', ' \\/ '],
  [' _  _ ', '( \\/ )', ' \\  / ', '  \\/  '],
  [',d8b.d8b,', '888888888', '`Y88888P\'', '  `Y8P\'  ', '    V    '],
];
interface Tpl { w: number; h: number; g: Uint8Array; k: Float32Array }
const TPL: Tpl[] = TEMPLATES.map((rows) => {
  const w = Math.max(...rows.map((s) => s.length)), h = rows.length;
  const g = new Uint8Array(w * h), k = new Float32Array(w * h);
  rows.forEach((s, r) => [...s].forEach((ch, c) => {
    g[r * w + c] = ch === ' ' ? 0 : glyphId(ch);
    k[r * w + c] = ch === '8' ? 1 : ch === 'd' || ch === 'b' || ch === 'Y' || ch === 'P' ? 0.85 : 0.75;
  }));
  return { w, h, g, k };
});

const G_STAR = glyphId('*'), G_PLUS = glyphId('+'), G_DOT = glyphId('.'), G_O = glyphId('o'), G_COLON = glyphId(':'), G_TICK = glyphId('\''), G_COMMA = glyphId(',');

/** Stamp a template centred on a screen pixel, z-tested. */
export function stamp(r: Raster, tpl: number, px: number, py: number, depth: number, cr: number, cg: number, cb: number) {
  if (cr < 0.06 && cg < 0.06 && cb < 0.06) return;
  const T = TPL[tpl];
  const c0 = Math.floor(px / CW - T.w / 2 + 0.5), r0 = Math.floor(py / CH - T.h / 2 + 0.5);
  const g = r.g, cols = g.cols, rows = g.rows, zb = r.z;
  for (let y = 0; y < T.h; y++) {
    const rr = r0 + y;
    if (rr < 0 || rr >= rows) continue;
    for (let x = 0; x < T.w; x++) {
      const gl = T.g[y * T.w + x];
      if (!gl) continue;
      const c = c0 + x;
      if (c < 0 || c >= cols) continue;
      const i = rr * cols + c;
      if (depth >= zb[i]) continue;
      const k = T.k[y * T.w + x];
      // a particle in front of something brighter is lost in its glare instead of darkening it
      if (g.glyph[i] && g.ink[i * 3] + g.ink[i * 3 + 1] + g.ink[i * 3 + 2] > (cr + cg + cb) * k) continue;
      zb[i] = depth;
      g.glyph[i] = gl;
      g.ink[i * 3] = Math.min(1, cr * k); g.ink[i * 3 + 1] = Math.min(1, cg * k); g.ink[i * 3 + 2] = Math.min(1, cb * k);
    }
  }
}

/** A tilted ring of light around a heart: x = R cos, y = 0.42 R sin, z = 0.9 R sin (front half lower and nearer). */
export function ring(r: Raster, cx: number, cy: number, cz: number, R: number, I: number, dotted: boolean, spin: number) {
  if (I < 0.03 || R <= 0) return;
  const sh0 = (r.scale * r.camD) / (r.camD + cz);
  const circ = TAU * R * sh0 / CW;
  const n = Math.min(1400, Math.max(24, Math.ceil(circ * 1.6)));
  const g = r.g, cols = g.cols, rows = g.rows, zb = r.z;
  for (let k = 0; k < n; k++) {
    const th = (k / n) * TAU + spin;
    const c = Math.cos(th), s = Math.sin(th);
    // a ring of light breaks up: brighter knots travel round it
    const knot = 0.55 + 0.45 * Math.sin(th * 7 + spin * 3) * Math.sin(th * 3 - spin * 2);
    if (dotted && (k & 1)) continue;
    const x = cx + R * c, y = cy + 0.42 * R * s, z = cz + 0.9 * R * s;
    const depth = r.camD + z;
    if (depth < 0.2) continue;
    const sh = (r.scale * r.camD) / depth;
    const col = Math.floor((r.midX + sh * x) / CW), rr = Math.floor((r.midY - sh * y) / CH);
    if (col < 0 || rr < 0 || col >= cols || rr >= rows) continue;
    const i = rr * cols + col;
    if (z >= zb[i]) continue;
    const b = I * knot * (s < 0 ? 1 : 0.6);
    if (b < 0.05) continue;
    zb[i] = z;
    g.glyph[i] = dotted ? (b > 0.35 ? G_PLUS : G_DOT) : b > 0.55 ? lineGlyph(-s, -0.42 * c) : b > 0.25 ? G_COLON : G_DOT;
    g.ink[i * 3] = Math.min(1, 0.35 + 0.75 * b); g.ink[i * 3 + 1] = Math.min(1, 0.12 + 0.62 * b * b); g.ink[i * 3 + 2] = Math.min(1, 0.3 + 0.7 * b);
  }
}

/** Floating hearts across the whole width, rising at several depths. */
export class Floaters {
  private p: Float32Array; // x screen fraction, z, speed (int), phase, sway phase, kind, hue
  readonly n: number;
  constructor(cols: number, seed: number, thin = 1) {
    const rnd = mulberry32(seed ^ 0x4ea47);
    this.n = Math.max(3, Math.round((cols / 11) * thin));
    this.p = new Float32Array(this.n * 7);
    for (let i = 0; i < this.n; i++) {
      const o = i * 7;
      this.p[o] = (i + 0.2 + 0.6 * rnd()) / this.n;
      this.p[o + 1] = 0.3 + 3.2 * rnd() * rnd();
      this.p[o + 2] = 1 + Math.floor(rnd() * 3);
      this.p[o + 3] = rnd();
      this.p[o + 4] = rnd() * TAU;
      this.p[o + 5] = rnd();
      this.p[o + 6] = rnd();
    }
  }
  draw(r: Raster, t: number, L: number, aspect: number, camX: number, camY: number, glow: number) {
    const w = TAU / L;
    for (let i = 0; i < this.n; i++) {
      const o = i * 7;
      const z = this.p[o + 1];
      const spread = (r.camD + z) / r.camD;
      const hh = 0.5 * spread + 0.08;
      const u = mod(this.p[o + 3] + (this.p[o + 2] * t) / L, 1);
      const y = -hh + u * 2 * hh;
      const sw = this.p[o + 4];
      const x = (this.p[o] - 0.5) * aspect * spread + 0.03 * spread * Math.sin(w * 5 * t + sw) + 0.012 * Math.sin(w * 11 * t + sw * 2);
      const sh = (r.scale * r.camD) / (r.camD + z);
      const px = r.midX + sh * (x - camX), py = r.midY - sh * (y - camY);
      const rel = r.camD / (r.camD + z);
      const kind = this.p[o + 5];
      const tpl = rel > 0.82 && kind > 0.55 ? (kind > 0.85 ? 3 : 2) : rel > 0.55 ? 1 : 0;
      // fade in at the bottom and out at the top; a slow twinkle
      const edge = Math.min(1, u * 6, (1 - u) * 5);
      const tw = 0.75 + 0.25 * Math.sin(w * 23 * t + sw * 3);
      const k = edge * tw * (0.25 + 0.6 * rel * rel) * (1 + 0.35 * glow);
      const hue = this.p[o + 6];
      stamp(r, tpl, px, py, z, k * (0.95 + 0.05 * hue), k * (0.22 + 0.3 * hue), k * (0.42 + 0.35 * hue));
    }
  }
}

/** Sparks and small hearts shed by a heart at each beat. */
export interface Shedder {
  /** Emission point (world) and outward normal of a heart at time te for particle id; written to out[0..5]. */
  emit(te: number, id: number, out: Float64Array): void;
}

export class Shed {
  private tmp = new Float64Array(6);
  constructor(private perLub: number, private perDub: number, private seed: number, private maxLife: number) {}
  /** beats: list of [age of lub, dub delay, strength, beat index] for the recent beats. */
  draw(r: Raster, src: Shedder, tm: number, ages: Float64Array, nBeats: number, camX: number, camY: number, bright: number) {
    for (let k = 0; k < nBeats; k++) {
      const a0 = ages[k * 4], dd = ages[k * 4 + 1], str = ages[k * 4 + 2], bi = ages[k * 4 + 3];
      const total = this.perLub + this.perDub;
      for (let j = 0; j < total; j++) {
        const a = j < this.perLub ? a0 : a0 - dd;
        if (a < 0) continue;
        const id = bi * 97 + j * 13 + this.seed;
        const h1 = frac(Math.sin(id * 12.9898) * 43758.5453), h2 = frac(Math.sin(id * 78.233) * 12345.678), h3 = frac(Math.sin(id * 3.17 + 1.3) * 9631.17);
        const life = this.maxLife * (0.54 + 0.46 * h1);
        if (a > life) continue;
        src.emit(tm - a, id, this.tmp);
        const T = this.tmp;
        // burst out along the normal, then buoyancy lifts, drag, a growing sway
        const out = (0.16 + 0.2 * h2) * str * 0.35 * (1 - Math.exp(-a / 0.35));
        const rise = 0.035 * a + 0.011 * a * a;
        const sway = 0.035 * Math.sin(1.6 * a + h3 * TAU) * Math.min(1, a * 0.8);
        const x = T[0] + T[3] * out + sway, y = T[1] + T[4] * out + rise, z = T[2] + T[5] * out * 0.6;
        const depth = r.camD + z;
        if (depth < 0.2) continue;
        const sh = (r.scale * r.camD) / depth;
        const px = r.midX + sh * (x - camX), py = r.midY - sh * (y - camY);
        const q = a / life;
        const fade = Math.min(1, a * 6) * Math.pow(1 - q, 1.3) * bright;
        if (fade < 0.07) continue;
        // young: hot pink-white; old: rose to violet
        const cr = fade * (1.0 - 0.25 * q), cg = fade * (0.55 - 0.45 * q + 0.2 * (1 - Math.min(1, a * 2))), cb = fade * (0.6 + 0.25 * q);
        if (h2 < 0.42) stamp(r, h3 > 0.8 && bright > 0.8 ? 2 : h3 > 0.25 ? 1 : 0, px, py, z, cr * 1.1, cg, cb);
        else {
          const c = Math.floor(px / CW), rr = Math.floor(py / CH);
          const g = r.g;
          if (c < 0 || rr < 0 || c >= g.cols || rr >= g.rows) continue;
          const i = rr * g.cols + c;
          if (z >= r.z[i]) continue;
          if (g.glyph[i] && g.ink[i * 3] + g.ink[i * 3 + 1] + g.ink[i * 3 + 2] > (cr + cg + cb) * 1.1) continue;
          r.z[i] = z;
          const tw = Math.sin(a * (9 + 6 * h1) + h3 * 20);
          g.glyph[i] = h2 > 0.8 ? (tw > 0.3 ? G_STAR : tw > -0.4 ? G_PLUS : G_TICK) : h2 > 0.6 ? G_O : tw > 0 ? G_DOT : G_COMMA;
          g.ink[i * 3] = Math.min(1, cr * 1.1); g.ink[i * 3 + 1] = Math.min(1, cg * 1.1); g.ink[i * 3 + 2] = Math.min(1, cb * 1.1);
        }
      }
    }
  }
}

const frac = (v: number) => v - Math.floor(v);

/** Fine motes drifting in the dark, lit by passing shock rings. */
export class Motes {
  private p: Float32Array; // x fraction, y fraction, z, drift x (int), drift y (int), phase
  readonly n: number;
  constructor(cols: number, rows: number, seed: number, thin = 1) {
    const rnd = mulberry32(seed ^ 0x307e5);
    this.n = Math.round(((cols * rows) / 55) * thin * thin);
    this.p = new Float32Array(this.n * 6);
    for (let i = 0; i < this.n; i++) {
      const o = i * 6;
      this.p[o] = rnd(); this.p[o + 1] = rnd(); this.p[o + 2] = 0.2 + 3.5 * rnd();
      this.p[o + 3] = Math.floor(rnd() * 3) - 1; this.p[o + 4] = 1 + Math.floor(rnd() * 2); this.p[o + 5] = rnd() * TAU;
    }
  }
  /** rings: list of [screen x px, screen y px, radius px, intensity] */
  draw(r: Raster, t: number, L: number, rings: Float64Array, nRings: number) {
    const g = r.g, cols = g.cols, rows = g.rows;
    const w = TAU / L;
    for (let i = 0; i < this.n; i++) {
      const o = i * 6;
      const z = this.p[o + 2];
      const ph = this.p[o + 5];
      const xf = mod(this.p[o] + (this.p[o + 3] * t) / L + 0.01 * Math.sin(w * 7 * t + ph), 1);
      const yf = mod(this.p[o + 1] - (this.p[o + 4] * t) / L + 0.008 * Math.sin(w * 9 * t + ph * 1.7), 1);
      const c = Math.floor(xf * cols), rr = Math.floor(yf * rows);
      const idx = rr * cols + c;
      if (g.glyph[idx] !== 0) continue;
      const near = 1 / (1 + z * 0.6);
      let lit = 0;
      const px = (c + 0.5) * CW, py = (rr + 0.5) * CH;
      for (let k = 0; k < nRings; k++) {
        const dx = px - rings[k * 4], dy = (py - rings[k * 4 + 1]) / 0.42;
        const d = Math.sqrt(dx * dx + dy * dy) - rings[k * 4 + 2];
        const wd = 40;
        if (d > -3 * wd && d < 3 * wd) lit += rings[k * 4 + 3] * Math.exp(-(d * d) / (wd * wd));
      }
      const tw = 0.6 + 0.4 * Math.sin(w * 17 * t + ph * 5);
      const k = (0.07 + 0.2 * near) * tw + 0.5 * lit * near;
      if (k < 0.05) continue;
      g.glyph[idx] = lit > 0.35 ? G_PLUS : near > 0.6 && ph > 5 ? G_COLON : G_DOT;
      g.ink[idx * 3] = Math.min(1, k * 0.85 + lit * 0.3); g.ink[idx * 3 + 1] = Math.min(1, k * 0.35 + lit * 0.2); g.ink[idx * 3 + 2] = Math.min(1, k * 0.75 + lit * 0.3);
    }
  }
}
