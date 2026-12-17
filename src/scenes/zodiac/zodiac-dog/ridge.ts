// Original scene for this project (not derived from any other work).
// The world of the dog: a ridge of clay and sandstone at sunset. A banded setting sun with slow rays,
// a far mountain range with gilded slopes, sandstone mesas with strata, drifting dust and heavy light
// shafts, the ridge the dog trots on (strata, cracks, roots, dry grass tufts), boulders behind and in
// front, and a few early stars. Each parallax layer repeats over exactly the distance it scrolls per loop.
import type { Grid } from '../../scene.js';
import { CH, CW, lineGlyph } from '../../dragon/raster.js';
import { clamp, glyphId, mulberry32, TAU } from '../../kit/math.js';
import { Noise, h01 } from '../zodiac-tiger/noise.js';
import { rampGlyph } from '../zodiac-tiger/quad.js';

const G = {
  dot: glyphId('.'), colon: glyphId(':'), comma: glyphId(','), tick: glyphId("'"), back2: glyphId('`'),
  eq: glyphId('='), dash: glyphId('-'), under: glyphId('_'), tilde: glyphId('~'), slash: glyphId('/'), back: glyphId('\\'),
  pipe: glyphId('|'), hash: glyphId('#'), at: glyphId('@'), plus: glyphId('+'), star: glyphId('*'), semi: glyphId(';'), o: glyphId('o'),
};
const ABINS = 720;
const SUN_G = [glyphId('@'), glyphId('#'), glyphId('%'), glyphId('&'), glyphId('8'), glyphId('0')];

export interface RidgeState { camX: number }

interface Ring { p: number; period: number }

export class Ridge {
  private noise: Noise;
  private W: number; private H: number; private groundY: number;
  private rings: Ring[] = [];
  private mtn: Float64Array; // harmonics: n, amp, phase
  private mesa: Float32Array; private nMesa: number;
  private rock: Float32Array; private nRock: number;
  private grass: Float32Array; private nGrass: number;
  private dust: Float32Array; private nDust: number;
  private stars: Float32Array; private nStar: number;
  private colTop: Float32Array; // per column: top row of terrain drawn so far (for the sky)
  readonly sunX: number; readonly sunY: number; readonly sunR: number;
  private rockK: number;

  constructor(private cols: number, private rows: number, seed: number, private D: number, private ppu: number, groundY: number, private L: number) {
    this.noise = new Noise(seed ^ 0x2e7d);
    const W = (this.W = cols * CW), H = (this.H = rows * CH);
    this.groundY = groundY;
    const rnd = mulberry32(seed ^ 0xd06);
    // rings: 0 mountains, 1 mesas, 2 back rocks, 3 ridge, 4 front rocks, 5 grass
    for (const p of [0.15, 0.36, 0.85, 1.0, 1.35, 1.0]) {
      const travel = p * D * ppu;
      const m = Math.max(1, Math.floor(travel / (W * 1.2)));
      this.rings.push({ p, period: travel / m });
    }
    this.mtn = new Float64Array(6 * 3);
    const harm = [2, 3, 5, 9, 17, 31];
    for (let k = 0; k < 6; k++) { this.mtn[k * 3] = harm[k]; this.mtn[k * 3 + 1] = 0.5 / Math.pow(harm[k], 0.75) * (0.7 + 0.6 * rnd()); this.mtn[k * 3 + 2] = rnd() * TAU; }
    const P1 = this.rings[1].period;
    this.nMesa = Math.max(2, Math.round(P1 / (ppu * 0.36 * 2.6)));
    this.mesa = new Float32Array(this.nMesa * 4);
    for (let i = 0; i < this.nMesa; i++) {
      const o = i * 4;
      this.mesa[o] = (i + 0.6 * (rnd() - 0.5)) / this.nMesa * P1;
      this.mesa[o + 1] = (0.25 + 0.45 * rnd()) * ppu * 0.36 * 1.6; // half width
      this.mesa[o + 2] = (0.1 + 0.09 * rnd()) * H; // height above the base
      this.mesa[o + 3] = rnd();
    }
    // rocks behind (ring 2) and in front (ring 4)
    this.nRock = 0;
    const rocks: number[] = [];
    for (const ri of [2, 4]) {
      const R = this.rings[ri];
      const n = Math.max(1, Math.round(R.period / (ppu * R.p * (ri === 2 ? 1.6 : 4.5))));
      for (let i = 0; i < n; i++) {
        const size = (ri === 2 ? 0.12 + 0.16 * rnd() : 0.16 + 0.22 * rnd()) * ppu * R.p;
        rocks.push(ri, (i + 0.7 * (rnd() - 0.5)) / n * R.period, size, rnd(), rnd());
      }
    }
    this.nRock = rocks.length / 5;
    this.rock = Float32Array.from(rocks);
    this.rockK = ppu;
    const PG = this.rings[5].period;
    this.nGrass = Math.round(PG / (CW * 5));
    this.grass = new Float32Array(this.nGrass * 4);
    for (let i = 0; i < this.nGrass; i++) { const o = i * 4; this.grass[o] = rnd() * PG; this.grass[o + 1] = rnd(); this.grass[o + 2] = 2 + Math.floor(rnd() * 4); this.grass[o + 3] = rnd() * TAU; }
    this.nDust = Math.round((cols * rows) / 170);
    this.dust = new Float32Array(this.nDust * 5);
    for (let i = 0; i < this.nDust; i++) { const o = i * 5; this.dust[o] = rnd(); this.dust[o + 1] = 0.25 + 0.75 * rnd() ** 0.7; this.dust[o + 2] = rnd() * TAU; this.dust[o + 3] = 1 + Math.floor(rnd() * 3); this.dust[o + 4] = rnd(); }
    this.nStar = Math.round((cols * rows) / 700);
    this.stars = new Float32Array(this.nStar * 3);
    for (let i = 0; i < this.nStar; i++) { const o = i * 3; this.stars[o] = rnd(); this.stars[o + 1] = rnd() * 0.3; this.stars[o + 2] = rnd() * TAU; }
    this.colTop = new Float32Array(cols);
    // the sun sits low ahead of the dog (it walks to the right)
    const narrow = W < H;
    this.sunX = W * (W > H * 2 ? 0.72 : narrow ? 0.74 : 0.86);
    this.sunY = H * (narrow ? 0.17 : 0.27);
    this.sunR = Math.min(H * 0.095, W * 0.13);
    this.initCells();
  }

  /** Noise around a ring: f in 0..1 is the place on the ring, n the number of features per lap. */
  private rn(f: number, n: number, y: number): number {
    const R = n / TAU, a = TAU * f;
    return this.noise.at(R * Math.cos(a) + y * 0.73 + 50, R * Math.sin(a) + y * 1.37 + 50);
  }

  /** A slow per-cell flicker (dust in the air between here and the far terrain). */
  private flick(c: number, r: number, t: number): boolean {
    const w = TAU / this.L;
    return this.noise.at(c * 0.7 + 30 * Math.cos(w * t), r * 0.9 + 30 * Math.sin(w * t)) > 0.5;
  }

  /** The sibling letter a cell shows while the flicker is off. */
  private alt(gl: number): number {
    switch (gl) {
      case G.dot: return G.comma; case G.comma: return G.dot; case G.colon: return G.semi; case G.semi: return G.colon;
      case G.eq: return G.dash; case G.dash: return G.eq; case G.under: return G.dash; case G.tilde: return G.dash;
      case G.hash: return G.eq; case G.tick: return G.dot; default: return gl;
    }
  }

  private put(g: Grid, c: number, r: number, gl: number, cr: number, cg: number, cb: number) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return;
    const i = r * this.cols + c;
    g.glyph[i] = gl;
    g.ink[i * 3] = cr > 1 ? 1 : cr < 0 ? 0 : cr; g.ink[i * 3 + 1] = cg > 1 ? 1 : cg < 0 ? 0 : cg; g.ink[i * 3 + 2] = cb > 1 ? 1 : cb < 0 ? 0 : cb;
  }

  // Per cell, fixed: angle around the sun and how far away; per frame: the shaft and ray strength by angle.
  private cAng!: Uint16Array; private cFall!: Float32Array; private cShF!: Float32Array;
  private shTab = new Float32Array(ABINS); private rayTab = new Float32Array(ABINS);
  private tabT = NaN;

  private initCells() {
    const n = this.cols * this.rows;
    this.cAng = new Uint16Array(n); this.cFall = new Float32Array(n); this.cShF = new Float32Array(n);
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      const i = r * this.cols + c;
      const dx = (c + 0.5) * CW - this.sunX, dy = (r + 0.5) * CH - this.sunY;
      const a = Math.atan2(dy, dx);
      this.cAng[i] = Math.min(ABINS - 1, Math.floor(((a + Math.PI) / TAU) * ABINS));
      const d = Math.hypot(dx, dy);
      this.cFall[i] = this.sunR / Math.max(1, d);
      const dist = d / this.H;
      this.cShF[i] = dy < -this.sunR * 0.5 ? 0 : clamp(dist * 3, 0, 1) * clamp(1.6 - dist, 0, 1);
    }
  }

  /** Rebuild the by-angle tables for time t (once per frame). */
  private tables(t: number) {
    if (t === this.tabT) return;
    this.tabT = t;
    const w = TAU / this.L;
    const cs: number[] = [], gs: number[] = [];
    for (let k = 0; k < 5; k++) { cs.push(0.12 + 0.17 * k + 0.03 * Math.sin(w * (k + 2) * t + k * 2.3)); gs.push(0.6 + 0.4 * Math.sin(w * (3 + k) * t + k)); }
    for (let b = 0; b < ABINS; b++) {
      const ang = ((b + 0.5) / ABINS) * TAU - Math.PI; // atan2(dy, dx)
      // shafts fan down and to the left: angle measured from straight left, positive downwards
      const a = Math.atan2(Math.sin(ang), -Math.cos(ang));
      let sh = 0;
      for (let k = 0; k < 5; k++) { const d = (a - cs[k]) * (16 + 3 * k); sh += Math.exp(-d * d) * gs[k]; }
      this.shTab[b] = sh;
      this.rayTab[b] = Math.pow(0.5 + 0.5 * Math.sin(ang * 14 + w * 2 * t), 6) * Math.pow(0.5 + 0.5 * Math.sin(ang * 5 - w * 3 * t + 1), 2);
    }
  }

  /** Heavy slow shafts from the sun, fanning down and to the left: 0..1 at a screen pixel. */
  shaft(x: number, y: number, _t: number): number {
    const c = Math.floor(x / CW), r = Math.floor(y / CH);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return 0;
    const i = r * this.cols + c;
    const v = this.shTab[this.cAng[i]] * this.cShF[i];
    return v > 1 ? 1 : v;
  }

  /** Light from the sun on the terrain at a screen pixel: warm grazing light plus the shafts. */
  private sunlight(x: number, y: number, t: number): number {
    return 0.6 + 0.9 * this.shaft(x, y, t);
  }

  /** Everything behind the dog. */
  back(g: Grid, t: number, st: RidgeState) {
    this.tables(t);
    this.colTop.fill(this.rows);
    this.drawRidge(g, t, st);
    this.drawRocks(g, t, st, 2);
    this.drawMesas(g, t, st);
    this.drawMountains(g, t, st);
    this.drawSky(g, t);
    this.drawGrass(g, t, st, false);
  }

  /** Everything in front of the dog. */
  front(g: Grid, t: number, st: RidgeState) {
    this.drawGrass(g, t, st, true);
    this.drawRocks(g, t, st, 4);
    this.drawDust(g, t, st);
  }

  // Terrain is drawn near to far: each layer only fills cells still empty above the previous one.
  private drawRidge(g: Grid, t: number, st: RidgeState) {
    const R = this.rings[3], P = R.period, nz = this.noise, w = TAU / this.L;
    const scroll = st.camX * this.ppu * R.p;
    const top = this.groundY / CH - 0.4;
    const r0 = Math.max(0, Math.floor(top));
    for (let c = 0; c < this.cols; c++) {
      const x = (c + 0.5) * CW;
      const u = (((x + scroll) % P) + P) % P;
      const f = u / P;
      // the ridge edge wavers a little, never under the dog's feet by more than a fraction of a row
      const edge = top - 0.5 * this.rn(f, 128, 3.3) - 0.35;
      this.colTop[c] = Math.min(this.colTop[c], edge);
      for (let r = r0; r < this.rows; r++) {
        if (r + 0.5 < edge) continue;
        const depth = (r + 0.5 - edge); // rows below the rim
        const y = (r + 0.5) * CH;
        // strata: bands that dip and swell along the ridge
        const warp = 2.2 * this.rn(f, 31, 7.1) + 0.8 * this.rn(f, 154, 1.7);
        const band = (depth * 0.55 + warp) % 3;
        const tex = this.rn(f, 512, r * 0.9);
        const crack = this.rn(f, 333, r * 0.18 + 40);
        const lit = this.sunlight(x, y, t) * clamp(1.15 - depth * 0.07, 0.28, 1.15);
        let gl: number, cr: number, cg: number, cb: number;
        if (depth < 0.9) {
          // the sunlit rim of the ridge
          gl = tex > 0.55 ? G.under : tex > 0.35 ? G.dash : G.tilde;
          cr = 1.0; cg = 0.72; cb = 0.36;
          const k = 0.55 * lit;
          cr *= k; cg *= k; cb *= k;
        } else if (Math.abs(crack - 0.5) < 0.028 && depth > 1.5) {
          gl = lineGlyph((crack - 0.5) * 30 + 0.3, 1);
          const k = 0.18 * lit;
          cr = 0.5 * k; cg = 0.28 * k; cb = 0.18 * k;
        } else {
          const clay = band < 1 ? 0 : band < 2 ? 1 : 2;
          const lum = clamp(0.25 + 0.6 * tex, 0, 1);
          if (tex < 0.33) continue; // leave some black for contrast
          gl = clay === 0 ? (lum > 0.62 ? G.eq : G.dash) : clay === 1 ? (lum > 0.6 ? G.hash : lum > 0.45 ? G.colon : G.dot) : (lum > 0.6 ? G.tilde : G.comma);
          const k = (0.16 + 0.45 * lum) * lit;
          if (clay === 0) { cr = 0.95 * k; cg = 0.62 * k; cb = 0.3 * k; }
          else if (clay === 1) { cr = 0.85 * k; cg = 0.38 * k; cb = 0.2 * k; }
          else { cr = 0.62 * k; cg = 0.36 * k; cb = 0.22 * k; }
          // a root here and there, wriggling down from the rim
          const root = this.rn(f + 0.0012 * Math.sin(r * 0.7), 230, 99);
          if (root > 0.78 && depth < 6) { gl = r % 2 ? G.slash : G.back; cr = 0.5 * lit * 0.4; cg = 0.38 * lit * 0.4; cb = 0.2 * lit * 0.4; }
        }
        if (depth > 1.5 && !this.flick(c, r, t)) gl = this.alt(gl);
        const shimmer = 0.92 + 0.08 * Math.sin(w * 9 * t + c * 0.7 + r);
        this.put(g, c, r, gl, cr * shimmer, cg * shimmer, cb * shimmer);
      }
    }
  }

  private drawRocks(g: Grid, t: number, st: RidgeState, ri: number) {
    const R = this.rings[ri], P = R.period;
    const scroll = st.camX * this.ppu * R.p;
    const baseY = ri === 2 ? this.groundY - 0.012 * this.H : this.H * 1.1;
    const nz = this.noise;
    for (let i = 0; i < this.nRock; i++) {
      const o = i * 5;
      if (this.rock[o] !== ri) continue;
      const size = this.rock[o + 2], sh = this.rock[o + 3], sd = this.rock[o + 4];
      const rx = size * (1.1 + 0.6 * sh), ry = size * (0.65 + 0.3 * sd);
      let x0 = ((this.rock[o + 1] - scroll) % P + P) % P;
      for (x0 -= rx * 1.2; x0 < this.W + rx * 1.2; x0 += P) {
        if (x0 + rx < -rx * 0.2) continue;
        const cy = baseY - ry * 0.7;
        const c0 = Math.floor((x0 - rx) / CW), c1 = Math.floor((x0 + rx) / CW);
        const r0 = Math.floor((cy - ry) / CH), r1 = Math.min(this.rows - 1, Math.floor(baseY / CH));
        for (let r = Math.max(0, r0); r <= r1; r++) {
          for (let c = Math.max(0, c0); c <= Math.min(this.cols - 1, c1); c++) {
            const px = (c + 0.5) * CW, py = (r + 0.5) * CH;
            const ux = (px - x0) / rx, uy = (py - cy) / ry;
            const ang = Math.atan2(uy, ux);
            const bump = 1 + 0.12 * Math.sin(ang * 3 + sd * 9) + 0.06 * Math.sin(ang * 7 + sh * 5);
            const d2 = ux * ux + uy * uy;
            if (d2 > bump * bump || py > baseY) continue;
            const nzv = Math.sqrt(Math.max(0, 1 - d2 / (bump * bump)));
            // lit from the sun on the right, a warm rim on that side
            const diff = clamp(0.62 * ux - 0.5 * uy + 0.45 * nzv, 0, 1);
            const rim = d2 > 0.72 * bump * bump && ux > 0.1 ? 0.5 : 0;
            const tex = nz.at(ux * 3 + i * 5.3, uy * 3 + 9);
            const lum = clamp(0.06 + 0.62 * diff + 0.22 * (tex - 0.5) + rim, 0, 1);
            const k = (ri === 4 ? 0.55 : 0.7) * (0.25 + 0.9 * lum);
            const gl = d2 > 0.8 * bump * bump && rim === 0 ? lineGlyph(-uy, ux) : rampGlyph(lum * 0.9);
            this.put(g, c, r, gl, (0.85 + 0.15 * rim) * k, (0.5 + 0.25 * rim) * k, (0.28) * k);
            if (ri === 2 && r < this.colTop[c]) this.colTop[c] = r;
          }
        }
      }
    }
  }

  private drawMesas(g: Grid, t: number, st: RidgeState) {
    const R = this.rings[1], P = R.period;
    const scroll = st.camX * this.ppu * R.p;
    const baseY = this.H * 0.7;
    const nz = this.noise;
    const w = TAU / this.L;
    for (let i = 0; i < this.nMesa; i++) {
      const o = i * 4;
      const hw = this.mesa[o + 1], hgt = this.mesa[o + 2], sd = this.mesa[o + 3];
      let xc = ((this.mesa[o] - scroll) % P + P) % P;
      for (xc -= hw * 1.6; xc < this.W + hw * 1.6; xc += P) {
        const c0 = Math.max(0, Math.floor((xc - hw * 1.5) / CW)), c1 = Math.min(this.cols - 1, Math.floor((xc + hw * 1.5) / CW));
        for (let c = c0; c <= c1; c++) {
          const px = (c + 0.5) * CW;
          const u = (px - xc) / hw; // -1.5..1.5
          const au = Math.abs(u);
          // flat top with steep cliffs, then talus slopes
          const prof = au < 1 ? 1 - 0.04 * (1 - au) * Math.sin(u * 9 + sd * 7) : clamp(1 - (au - 1) * 1.6, 0, 1) * 0.55;
          if (prof <= 0) continue;
          const topY = baseY - hgt * prof;
          const rTop = Math.floor(topY / CH);
          for (let r = Math.max(0, rTop); r < Math.min(this.rows, Math.floor(this.colTop[c])); r++) {
            const i2 = r * this.cols + c;
            if (g.glyph[i2] !== 0) continue;
            const py = (r + 0.5) * CH;
            if (py > baseY + this.H * 0.03) break;
            const depth = (py - topY) / CH;
            const strata = Math.floor((py - topY) / CH * 0.8 + sd * 3) % 3;
            const face = au < 1 ? (u > 0.55 ? 1 : u < -0.55 ? -1 : 0) : u > 0 ? 1 : -1;
            const lit = (face > 0 ? 1.0 : face < 0 ? 0.35 : 0.65) * this.sunlight(px, py, t);
            const haze = clamp((py - this.H * 0.5) / (this.H * 0.25), 0, 1);
            const tex = nz.at(c * 0.4 + i * 9, r * 0.6 + 0.4 * Math.sin(w * 2 * t + c));
            let gl: number;
            if (depth < 0.9) gl = au < 1 ? (this.flick(c, r, t) ? G.under : G.dash) : u > 0 ? G.back : G.slash;
            else if (au >= 1) gl = tex > 0.55 ? (u > 0 ? G.back : G.slash) : G.dot;
            else gl = strata === 0 ? G.eq : strata === 1 ? (tex > 0.5 ? G.dash : G.dot) : (tex > 0.45 ? G.colon : G.comma);
            if (!this.flick(c, r, t)) gl = this.alt(gl);
            const k = (depth < 0.9 ? 0.75 : 0.3 + 0.25 * tex) * lit * (1 - 0.3 * haze);
            this.put(g, c, r, gl, 0.88 * k + 0.12 * haze * k, 0.42 * k + 0.12 * haze * k, 0.24 * k + 0.1 * haze * k);
          }
          if (rTop < this.colTop[c]) this.colTop[c] = Math.max(0, rTop);
        }
      }
    }
  }

  private mountainY(u: number, P: number): number {
    let s = 0;
    for (let k = 0; k < 6; k++) s += this.mtn[k * 3 + 1] * Math.sin(TAU * this.mtn[k * 3] * u / P + this.mtn[k * 3 + 2]);
    return this.H * (0.43 - 0.13 * s);
  }

  private drawMountains(g: Grid, t: number, st: RidgeState) {
    const R = this.rings[0], P = R.period, nz = this.noise;
    const scroll = st.camX * this.ppu * R.p;
    const w = TAU / this.L;
    const ox = 5 * Math.cos(w * t), oy = 5 * Math.sin(w * t);
    for (let c = 0; c < this.cols; c++) {
      const px = (c + 0.5) * CW;
      const u = (((px + scroll) % P) + P) % P;
      const y = this.mountainY(u, P);
      const yl = this.mountainY(u - CW, P), yr = this.mountainY(u + CW, P);
      const slope = (yr - yl) / (2 * CW); // > 0: the ground falls away to the right (faces the sun)
      const rTop = Math.floor(y / CH);
      for (let r = Math.max(0, rTop); r < Math.min(this.rows, this.colTop[c]); r++) {
        const i = r * this.cols + c;
        if (g.glyph[i] !== 0) continue;
        const py = (r + 0.5) * CH;
        const depth = (py - y) / CH;
        const lit = clamp(0.4 + slope * 1.6, 0.15, 1.4) * (0.75 + 0.5 * this.shaft(px, py, t));
        const haze = clamp((py - this.H * 0.4) / (this.H * 0.28), 0, 1);
        let gl: number, k: number;
        if (depth < 1) { gl = lineGlyph(CW, (yr - yl) / 2 * 1.0 + 0.0001); if ((gl === G.dash || gl === G.under) && !this.flick(c, r, t)) gl = G.under; k = 0.75 * (0.45 + lit); }
        else {
          // ridges and gullies run down the slopes; heat haze makes them shimmer
          const tex = this.rn(u / P + depth * 0.0025 * Math.sign(slope), 64, depth * 0.35 + ox * 0.1) * 0.7 + 0.3 * nz.at(c * 0.5 + ox, r * 0.5 + oy);
          if (tex < 0.42) continue;
          gl = tex > 0.66 ? (slope > 0 ? G.back : G.slash) : tex > 0.55 ? G.colon : G.dot;
          if (!this.flick(c, r, t)) gl = this.alt(gl);
          k = (0.16 + 0.5 * (tex - 0.42)) * lit;
        }
        const warm = 0.4 + 0.6 * haze;
        this.put(g, c, r, gl, (0.55 + 0.4 * warm) * k, (0.3 + 0.25 * warm) * k, (0.32 - 0.1 * warm) * k);
      }
      if (rTop < this.colTop[c]) this.colTop[c] = Math.max(0, rTop);
    }
  }

  private drawSky(g: Grid, t: number) {
    const w = TAU / this.L, nz = this.noise;
    const sx = this.sunX, sy = this.sunY, R = this.sunR;
    const ox = 6 * Math.cos(w * t), oy = 6 * Math.sin(w * t);
    const r0 = Math.max(0, Math.floor((sy - R) / CH)), r1 = Math.floor((sy + R) / CH);
    for (let r = 0; r < this.rows; r++) {
      const py = (r + 0.5) * CH;
      const inDisc = r >= r0 && r <= r1;
      for (let c = 0; c < this.cols; c++) {
        if (r >= this.colTop[c]) continue;
        const i = r * this.cols + c;
        if (g.glyph[i] !== 0) continue;
        const fall = this.cFall[i];
        if (inDisc && fall > 1) {
          // the sun: warm bands drifting up through the disc, darker stripes in its lower half
          const px = (c + 0.5) * CW, dx = px - sx, dy = py - sy;
          const v = dy / R;
          const band = Math.sin(v * 7 - w * 6 * t + 0.6 * Math.sin(dx / R * 2 + w * 3 * t));
          const lower = clamp(v + 0.1, 0, 1);
          if (band < -0.55 + 0.9 * (1 - lower) && lower > 0.15) continue; // the stripes
          const lum = clamp(1 - 0.45 * lower + 0.15 * band, 0, 1);
          const gi = SUN_G[Math.floor(clamp(0.5 + 0.45 * band + 0.25 * (nz.at(c * 0.6 + ox, r * 0.6 + oy) - 0.5), 0, 0.999) * SUN_G.length)];
          this.put(g, c, r, gi, 1.0 * lum, (0.82 - 0.4 * lower) * lum, (0.42 - 0.3 * lower) * lum);
          continue;
        }
        // halo with slow rays turning around the sun, a dusty glow along the horizon, the shafts
        const ray = this.rayTab[this.cAng[i]];
        const glow = fall * fall * 0.9 + ray * fall * 0.7;
        const dust = nz.at(c * 0.22 + ox, r * 0.45 + oy);
        const horizon = clamp(1 - Math.abs(py - this.H * 0.36) / (this.H * 0.16), 0, 1);
        const v = glow * (0.5 + dust) + horizon * horizon * 0.75 * (dust - 0.3) * 2;
        if (v > 0.32) {
          const k = clamp(0.06 + 0.35 * v, 0, 0.6);
          const q = Math.floor(dust * 9) % 3;
          const gl = v > 0.7 ? (q === 0 ? G.colon : q === 1 ? G.semi : G.dot) : ray * fall > 0.4 ? G.tick : q === 2 ? G.comma : G.dot;
          this.put(g, c, r, gl, 1.0 * k, 0.6 * k, 0.28 * k);
        } else {
          const shaft = this.shTab[this.cAng[i]] * this.cShF[i];
          if (shaft > 0.25 && dust * shaft > 0.24) {
            const k = 0.05 + 0.3 * Math.min(1, dust * shaft);
            this.put(g, c, r, dust > 0.62 ? G.slash : G.dot, 1.0 * k, 0.7 * k, 0.35 * k);
          }
        }
      }
    }
    // a few early stars high up, away from the sun
    for (let s = 0; s < this.nStar; s++) {
      const o = s * 3;
      const x = ((this.stars[o] + 0.004 * Math.sin(w * t + this.stars[o + 2])) % 1) * this.W;
      const y = (this.stars[o + 1] + 0.006 * Math.sin(w * 2 * t + this.stars[o + 2])) * this.H;
      const c = Math.floor(x / CW), r = Math.floor(y / CH);
      if (c < 0 || c >= this.cols || r < 0 || r >= this.colTop[c]) continue;
      if (Math.hypot(x - this.sunX, y - this.sunY) < R * 3) continue;
      const i = r * this.cols + c;
      if (g.glyph[i] !== 0) continue;
      const tw = 0.5 + 0.5 * Math.sin(w * (5 + (s % 4)) * t + this.stars[o + 2] * 7);
      const k = 0.15 + 0.3 * tw;
      this.put(g, c, r, tw > 0.8 ? G.plus : G.dot, 0.8 * k, 0.75 * k, 0.9 * k);
    }
  }

  private drawGrass(g: Grid, t: number, st: RidgeState, front: boolean) {
    const R = this.rings[5], P = R.period * (front ? 1.15 : 1);
    const pp = front ? 1.15 : 1.0;
    const scroll = st.camX * this.ppu * pp;
    const w = TAU / this.L;
    const baseY = this.groundY + (front ? 0.035 : -0.004) * this.H;
    const sc = this.ppu / 800;
    for (let i = 0; i < this.nGrass; i++) {
      const o = i * 4;
      if ((this.grass[o + 1] < 0.4) !== front) continue;
      let x = ((this.grass[o] * pp - scroll) % P + P) % P;
      for (x -= CW * 4; x < this.W + CW * 4; x += P) {
        const blades = this.grass[o + 2];
        for (let b = 0; b < blades; b++) {
          const wind = 0.22 * Math.sin(w * 5 * t - x / this.W * TAU + this.grass[o + 3]) + 0.08 * Math.sin(w * 13 * t + b);
          const a = -Math.PI / 2 + (b - (blades - 1) / 2) * 0.35 - 0.25 + wind;
          const len = (front ? 4.2 : 2.6) * (0.6 + 0.6 * h01(i, b)) * sc * CH;
          const dx = Math.cos(a), dy = Math.sin(a);
          const n = Math.max(1, Math.round(len / CH * 1.3));
          const gl = lineGlyph(dx * CW, dy * CH);
          for (let s = 0; s < n; s++) {
            const u = (s + 0.7) / n;
            const px = x + dx * len * u + wind * len * u * u * 0.5, py = baseY + dy * len * u;
            const lit = this.sunlight(px, py, t);
            const k = (0.22 + 0.4 * u) * lit * (front ? 0.8 : 0.65);
            this.put(g, Math.floor(px / CW), Math.floor(py / CH), s === n - 1 ? G.tick : gl, 0.95 * k, 0.72 * k, 0.3 * k);
          }
        }
      }
    }
  }

  private drawDust(g: Grid, t: number, st: RidgeState) {
    const w = TAU / this.L;
    for (let i = 0; i < this.nDust; i++) {
      const o = i * 5, d = this.dust;
      // blown from the sun side to the left, laps whole numbers of times per loop; nearer motes also scroll
      const p = 0.3 + 0.9 * d[o + 4];
      const span = this.W * 1.2;
      const perCam = (this.D * this.ppu * p) / Math.max(1, Math.round((this.D * this.ppu * p) / span));
      let x = d[o] * perCam - (t / this.L) * d[o + 3] * perCam - st.camX * this.ppu * p + 0.03 * this.W * Math.sin(w * 7 * t + d[o + 2]);
      x = ((x % perCam) + perCam) % perCam - (perCam - this.W) / 2;
      const y = (d[o + 1] + 0.02 * Math.sin(w * 5 * t + d[o + 2] * 3)) * this.H;
      const c = Math.floor(x / CW), r = Math.floor(y / CH);
      if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) continue;
      const lit = this.shaft(x, y, t);
      const tw = 0.5 + 0.5 * Math.sin(w * 11 * t + d[o + 2] * 4);
      const k = (0.12 + 0.2 * tw) * (0.7 + 1.8 * lit) * (0.6 + 0.6 * d[o + 4]);
      const i2 = r * this.cols + c;
      if (g.glyph[i2] !== 0 && lit < 0.35 && d[o + 4] < 0.7) continue;
      this.put(g, c, r, d[o + 4] > 0.85 ? G.comma : tw > 0.75 ? G.tick : G.dot, 1.0 * k, 0.72 * k, 0.38 * k);
    }
  }
}
