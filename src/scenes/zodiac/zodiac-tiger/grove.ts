// Original scene for this project (not derived from any other work).
// The bamboo grove around the tiger: stalks in parallax layers that sway in the wind and shudder at the
// roar, leaf sprays that rustle, green moonlight shafts with drifting motes, mist between the stalks,
// a leaf-litter floor, grass tufts, fireflies, rising spores and falling leaves (plus the burst of
// leaves the roar shakes loose). Every layer repeats over exactly the distance it scrolls in one loop.
import type { Grid } from '../../scene.js';
import { CH, CW, lineGlyph } from '../../dragon/raster.js';
import { clamp, glyphId, mulberry32, TAU } from '../../kit/math.js';
import { Noise, h01 } from './noise.js';

const G = {
  pipe: glyphId('|'), bang: glyphId('!'), colon: glyphId(':'), dot: glyphId('.'), comma: glyphId(','), tick: glyphId("'"),
  eq: glyphId('='), lb: glyphId('['), rb: glyphId(']'), lp: glyphId('('), rp: glyphId(')'), star: glyphId('*'), plus: glyphId('+'),
  tilde: glyphId('~'), dash: glyphId('-'), slash: glyphId('/'), back: glyphId('\\'), back2: glyphId('`'), l: glyphId('l'),
};
const LEAF_G = [G.dash, G.slash, G.pipe, G.back];

interface Layer {
  p: number; // parallax (1 = moves with the tiger)
  period: number; // pixels after which the layer repeats
  n: number; // stalks
  stalk: Float32Array; // per stalk: u, width, lean, phase, bright, nodeSp, nodeOff, hue
  spray: Float32Array; // per stalk 4 sprays: height, side, leaves, len
  baseRow: number; // stalk foot (screen row)
  bright: number;
  sway: number; // pixels at the top
  fore: boolean;
}
const SF = 8, SPF = 4;

export interface GroveState {
  camX: number; // world units the camera has travelled
  shockX: number; shockY: number; // screen pixels of the roaring head
  shockT: number; // seconds since the roar (negative before)
}

export class Grove {
  private layers: Layer[] = [];
  private noise: Noise;
  private W: number; private H: number;
  private groundRow: number;
  private fire: Float32Array; private nFire: number;
  private spore: Float32Array; private nSpore: number;
  private fall: Float32Array; private nFall: number;
  private burst: Float32Array; private nBurst: number;
  private tuft: Float32Array; private nTuft: number; private tuftPeriod: number;
  private floorK: number;
  private wt: Float32Array; // per row: shaft strength cache

  constructor(private cols: number, private rows: number, seed: number, private D: number, private ppu: number, groundY: number, private L: number) {
    this.noise = new Noise(seed ^ 0x77ab);
    const W = (this.W = cols * CW), H = (this.H = rows * CH);
    this.groundRow = groundY / CH;
    const rnd = mulberry32(seed ^ 0x5151);
    const specs = [
      { p: 0.2, w: 0.07, sp: 0.55, base: 0.8, bright: 0.26, sway: 0.05, fore: false },
      { p: 0.38, w: 0.07, sp: 0.75, base: 0.83, bright: 0.42, sway: 0.06, fore: false },
      { p: 0.62, w: 0.07, sp: 1.05, base: 0.87, bright: 0.62, sway: 0.07, fore: false },
      { p: 1.55, w: 0.035, sp: 3.4, base: 1.08, bright: 0.5, sway: 0.05, fore: true },
    ];
    for (const s of specs) {
      const travel = s.p * D * ppu;
      const m = Math.max(1, Math.floor(travel / (W * 1.25)));
      const period = travel / m;
      const n = Math.max(s.fore ? 1 : 2, Math.round(period / (s.sp * ppu * s.p)));
      const stalk = new Float32Array(n * SF), spray = new Float32Array(n * SPF * 4);
      for (let i = 0; i < n; i++) {
        const o = i * SF;
        // clumps: stalks pair up now and then
        const clump = rnd() < 0.35 && i > 0 ? stalk[o - SF] / period * n + 0.25 + 0.2 * rnd() : i + 0.8 * (rnd() - 0.5);
        stalk[o] = (clump / n) * period;
        stalk[o + 1] = Math.max(CW * 0.6, s.w * ppu * s.p * (0.75 + 0.5 * rnd()));
        stalk[o + 2] = (rnd() - 0.5) * 0.12;
        stalk[o + 3] = rnd() * TAU;
        stalk[o + 4] = s.bright * (0.75 + 0.45 * rnd());
        stalk[o + 5] = (0.33 + 0.2 * rnd()) * ppu * s.p;
        stalk[o + 6] = rnd() * 1000;
        stalk[o + 7] = rnd();
        for (let j = 0; j < SPF; j++) {
          const q = (i * SPF + j) * 4;
          spray[q] = 0.32 + 0.6 * rnd();
          spray[q + 1] = rnd() < 0.5 ? -1 : 1;
          spray[q + 2] = 3 + Math.floor(rnd() * 4);
          spray[q + 3] = (0.13 + 0.12 * rnd()) * ppu * s.p;
        }
      }
      this.layers.push({ p: s.p, period, n, stalk, spray, baseRow: this.groundRow * s.base / 0.9 * 0.9 + (s.fore ? rows * 0.2 : 0), bright: s.bright, sway: s.sway * ppu * s.p, fore: s.fore });
    }
    // fireflies: each on its own parallax ring
    this.nFire = Math.max(6, Math.round((cols * rows) / 650));
    this.fire = new Float32Array(this.nFire * 8);
    for (let i = 0; i < this.nFire; i++) {
      const o = i * 8, p = 0.45 + 0.7 * rnd();
      const travel = p * D * ppu, m = Math.max(1, Math.floor(travel / (W * 1.15)));
      this.fire[o] = p; this.fire[o + 1] = travel / m; this.fire[o + 2] = rnd() * (travel / m);
      this.fire[o + 3] = H * (0.25 + 0.6 * rnd()); this.fire[o + 4] = rnd() * TAU;
      this.fire[o + 5] = 1 + Math.floor(rnd() * 4); this.fire[o + 6] = 5 + Math.floor(rnd() * 9); this.fire[o + 7] = rnd() * TAU;
    }
    this.nSpore = Math.round((cols * rows) / 160);
    this.spore = new Float32Array(this.nSpore * 4);
    for (let i = 0; i < this.nSpore; i++) { const o = i * 4; this.spore[o] = rnd(); this.spore[o + 1] = rnd(); this.spore[o + 2] = rnd() * TAU; this.spore[o + 3] = 1 + Math.floor(rnd() * 2); }
    this.nFall = Math.max(4, Math.round(cols / 9));
    this.fall = new Float32Array(this.nFall * 5);
    for (let i = 0; i < this.nFall; i++) { const o = i * 5; this.fall[o] = rnd(); this.fall[o + 1] = rnd(); this.fall[o + 2] = rnd() * TAU; this.fall[o + 3] = 1 + Math.floor(rnd() * 2); this.fall[o + 4] = rnd(); }
    this.nBurst = Math.round(60 + cols * 0.35);
    this.burst = new Float32Array(this.nBurst * 6);
    for (let i = 0; i < this.nBurst; i++) {
      const o = i * 6;
      this.burst[o] = (rnd() - 0.5) * 2; // spread across the canopy (fraction of the half width)
      this.burst[o + 1] = 0.04 + 0.5 * rnd() ** 1.3; // start height (fraction of H)
      this.burst[o + 2] = 0.5 + rnd(); // kick
      this.burst[o + 3] = rnd() * TAU; this.burst[o + 4] = 0.5 + rnd(); this.burst[o + 5] = rnd() * 0.25;
    }
    // grass tufts along the floor, on a ring the width of the floor's travel
    const travel = D * ppu, m = Math.max(1, Math.floor(travel / (W * 1.2)));
    this.tuftPeriod = travel / m;
    this.nTuft = Math.round(this.tuftPeriod / (CW * 7));
    this.tuft = new Float32Array(this.nTuft * 4);
    for (let i = 0; i < this.nTuft; i++) { const o = i * 4; this.tuft[o] = rnd() * this.tuftPeriod; this.tuft[o + 1] = rnd(); this.tuft[o + 2] = 3 + Math.floor(rnd() * 4); this.tuft[o + 3] = rnd() * TAU; }
    // floor texture repeats over D: lattice units per world unit
    this.floorK = (256 * 4 * Math.max(1, Math.round((7 * D) / 1024))) / D;
    this.wt = new Float32Array(rows);
  }

  // Shaft strength along the slant, tabulated once per frame.
  private shTab = new Float32Array(1024);
  private shT = NaN; private uMax = 1;
  private shaftTable(t: number) {
    if (t === this.shT) return;
    this.shT = t;
    const w = TAU / this.L;
    this.uMax = 1 + (this.H * 0.42) / this.W;
    const cs = [0, 0, 0, 0], gs = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) { cs[k] = 0.12 + 0.27 * k + 0.025 * Math.sin(w * (k + 1) * t + k * 1.7); gs[k] = 0.55 + 0.45 * Math.sin(w * (2 + k) * t + k); }
    for (let b = 0; b < 1024; b++) {
      const u = ((b + 0.5) / 1024) * this.uMax;
      let s = 0;
      for (let k = 0; k < 4; k++) { const d = (u - cs[k]) * (6 + k * 1.5); s += Math.exp(-d * d) * gs[k]; }
      this.shTab[b] = s;
    }
  }

  /** Light shafts from the upper left: 0..1 at a screen pixel. */
  shaft(x: number, y: number, t: number): number {
    this.shaftTable(t);
    const u = (x + (this.H - y) * 0.42) / this.W;
    let b = Math.floor((u / this.uMax) * 1024);
    if (b < 0) b = 0; else if (b > 1023) b = 1023;
    const v = this.shTab[b] * (0.35 + 0.65 * (1 - y / this.H));
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  private put(g: Grid, c: number, r: number, gl: number, cr: number, cg: number, cb: number) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return;
    const i = r * this.cols + c;
    g.glyph[i] = gl;
    g.ink[i * 3] = cr > 1 ? 1 : cr < 0 ? 0 : cr; g.ink[i * 3 + 1] = cg > 1 ? 1 : cg < 0 ? 0 : cg; g.ink[i * 3 + 2] = cb > 1 ? 1 : cb < 0 ? 0 : cb;
  }

  /** Everything behind the tiger. */
  backFar(g: Grid, t: number, st: GroveState) {
    this.drawShafts(g, t);
    this.drawLayer(g, t, st, 0);
    this.drawLayer(g, t, st, 1);
    this.drawMist(g, t);
  }

  /** The nearer half of what is behind the tiger. */
  back(g: Grid, t: number, st: GroveState) {
    this.drawLayer(g, t, st, 2);
    this.drawFloor(g, t, st);
    this.drawTufts(g, t, st, false);
  }

  /** Everything in front of the tiger. */
  front(g: Grid, t: number, st: GroveState) {
    this.drawTufts(g, t, st, true);
    if (this.cols >= 150) this.drawLayer(g, t, st, 3);
    this.drawSpores(g, t);
    this.drawFall(g, t, st);
    this.drawBurst(g, t, st);
    this.drawFire(g, t, st);
  }

  private drawShafts(g: Grid, t: number) {
    const cols = this.cols, rows = this.rows, nz = this.noise;
    const w = TAU / this.L;
    // motes in the shafts drift down and along the beam: noise sampled on a circle in time closes the loop
    const ox = 9 * Math.cos(w * t), oy = 9 * Math.sin(w * t);
    const gl = lineGlyph(0.42 * CH, CH);
    for (let r = 0; r < rows; r++) {
      const y = (r + 0.5) * CH;
      for (let c = 0; c < cols; c++) {
        const x = (c + 0.5) * CW;
        const s = this.shaft(x, y, t);
        if (s < 0.1) continue;
        // streaks along the beam (thin lines across it, broken by gaps that travel down the beam)
        const across = (x + (this.H - y) * 0.42) / CW, along = y / CH;
        const streak = nz.at(across * 0.85, along * 0.07 - oy * 0.5 + ox * 0.2);
        const mote = nz.at(c * 0.33 + ox + r * 0.14, r * 0.5 - oy * 1.6);
        if (streak * s > 0.3) {
          const k = 0.06 + 0.42 * streak * s;
          this.put(g, c, r, gl, 0.3 * k, 0.95 * k, 0.6 * k);
        } else if (mote * s > 0.3) {
          const k = 0.1 + 0.45 * mote * s;
          this.put(g, c, r, mote * s > 0.42 ? G.tick : G.dot, 0.45 * k, 1.0 * k, 0.65 * k);
        }
      }
    }
  }

  /** Move foreground stalks away from a screen range at one moment (so none stands over the roar). */
  clearFore(camX: number, x0: number, x1: number) {
    const Ly = this.layers[3];
    const scroll = camX * this.ppu * Ly.p, P = Ly.period;
    for (let i = 0; i < Ly.n; i++) {
      const o = i * SF, wpx = Ly.stalk[o + 1];
      const xs = ((Ly.stalk[o] - scroll) % P + P) % P;
      for (let k = -1; k <= 1; k++) {
        const x = xs + k * P;
        if (x > x0 - wpx * 2 && x < x1 + wpx * 2) { Ly.stalk[o] += x1 + wpx * 3 - x; break; }
      }
    }
  }

  private drawMist(g: Grid, t: number) {
    const cols = this.cols, rows = this.rows, nz = this.noise;
    const w = TAU / this.L;
    const ox = 14 * Math.cos(w * t), oy = 6 * Math.sin(w * t);
    const r0 = Math.floor(this.groundRow - rows * 0.2), r1 = Math.min(rows - 1, Math.floor(this.groundRow + rows * 0.02));
    for (let r = Math.max(0, r0); r <= r1; r++) {
      const band = Math.sin(Math.PI * (r - r0) / (r1 - r0 + 1));
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const n = nz.fbm(c * 0.05 + ox, r * 0.16 + oy);
        const v = (n - 0.45) * 2.4 * band;
        if (v < 0.15) continue;
        if (g.glyph[i] !== 0 && v < 0.5) continue;
        const k = 0.07 + 0.16 * clamp(v, 0, 1);
        this.put(g, c, r, v > 0.55 ? G.tilde : v > 0.32 ? G.colon : G.dot, 0.3 * k, 0.75 * k, 0.68 * k);
      }
    }
  }

  private drawFloor(g: Grid, t: number, st: GroveState) {
    const cols = this.cols, rows = this.rows, nz = this.noise;
    const top = Math.floor(this.groundRow - rows * 0.06);
    const kx = this.floorK;
    for (let r = Math.max(0, top); r < rows; r++) {
      // perspective: rows nearer the bottom are nearer the camera; the tiger's feet row has scale 1
      const sF = 0.45 + 0.55 * (r - top) / (this.groundRow - top);
      const near = clamp((r - top) / (rows - top), 0, 1);
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (g.glyph[i] !== 0 && r < this.groundRow) continue;
        const xw = st.camX + ((c + 0.5) * CW - this.W / 2) / (this.ppu * sF);
        const n = nz.at(xw * kx * 0.5, r * 1.1 + 40) * 0.6 + nz.at(xw * kx, r * 2.3 + 90) * 0.4;
        if (n < 0.47) continue;
        const lit = this.shaft((c + 0.5) * CW, (r + 0.5) * CH, t);
        const k = (0.07 + 0.2 * (n - 0.47) + 0.08 * near) * (1 + 1.4 * lit);
        const gl = n > 0.66 ? G.tilde : n > 0.58 ? G.comma : n > 0.52 ? G.back2 : G.dot;
        const hue = nz.at(xw * kx * 0.25 + 7, 3);
        this.put(g, c, r, gl, (0.35 + 0.35 * hue) * k, (0.75 - 0.15 * hue) * k, 0.32 * k);
      }
    }
  }

  private drawTufts(g: Grid, t: number, st: GroveState, front: boolean) {
    const w = TAU / this.L;
    const p = front ? 1.25 : 0.85;
    const per = this.tuftPeriod;
    const scroll = st.camX * this.ppu * p;
    const baseR = front ? this.rows - 1 - this.rows * 0.02 : this.groundRow - this.rows * 0.035;
    const scale = this.ppu * p / 830;
    for (let i = 0; i < this.nTuft; i++) {
      const o = i * 4;
      if ((this.tuft[o + 1] < 0.5) !== front) continue;
      let x = this.tuft[o] * p - scroll; // ring of length per*p
      const P = per * p;
      x = ((x % P) + P) % P - CW * 6;
      for (; x < this.W + CW * 6; x += P) {
        const blades = this.tuft[o + 2];
        for (let b = 0; b < blades; b++) {
          const a = -Math.PI / 2 + (b - (blades - 1) / 2) * 0.32 + 0.12 * Math.sin(w * 6 * t + this.tuft[o + 3] + b) + this.shockLean(st, x) * 0.6;
          const len = (front ? 5 : 3) * (0.7 + 0.5 * h01(i, b)) * scale * CH * 2.2;
          const dx = Math.cos(a), dy = Math.sin(a);
          const n = Math.max(2, Math.round(len / CH));
          const gl = lineGlyph(dx * CW, dy * CH);
          for (let s = 0; s < n; s++) {
            const u = (s + 0.5) / n;
            const px = x + dx * len * u * 0.6 + (dx * u * u) * len * 0.4, py = baseR * CH + dy * len * u;
            const k = (front ? 0.22 : 0.2) + 0.35 * u;
            this.put(g, Math.floor(px / CW), Math.floor(py / CH), s === n - 1 ? G.tick : gl, 0.3 * k, 0.85 * k, 0.35 * k);
          }
        }
      }
    }
  }

  /** Sideways push of the roar's shock wave at a screen x (pixels at the top of a stalk). */
  private shockLean(st: GroveState, x: number): number {
    const tau = st.shockT;
    if (tau < 0 || tau > 14) return 0;
    const dx = x - st.shockX;
    const delay = Math.abs(dx) / (this.W * 1.6 + 1);
    const tt = tau - delay;
    if (tt < 0) return 0;
    const env = Math.exp(-tt / 2.0) * (1 - Math.exp(-tt * 9));
    return Math.sign(dx) * env * Math.cos(tt * TAU * 0.9) * Math.exp(-Math.abs(dx) / (this.W * 0.9 + 400));
  }

  private drawLayer(g: Grid, t: number, st: GroveState, li: number) {
    const Ly = this.layers[li];
    const w = TAU / this.L;
    const cols = this.cols, rows = this.rows;
    const scroll = st.camX * this.ppu * Ly.p;
    const P = Ly.period;
    const baseRow = Math.min(rows + 2, Ly.baseRow);
    const S = Ly.stalk;
    const nz = this.noise;
    const dox = 6 * Math.cos(w * t), doy = 6 * Math.sin(w * t);
    for (let i = 0; i < Ly.n; i++) {
      const o = i * SF;
      const wpx = S[o + 1];
      let x0 = ((S[o] - scroll) % P + P) % P - wpx * 4 - Ly.sway * 2;
      for (; x0 < this.W + wpx * 4 + Ly.sway * 2; x0 += P) {
        const ph = S[o + 3];
        const gust = Math.sin(w * 3 * t - TAU * 2 * (S[o] / P) + ph * 0.2);
        const swayTop = Ly.sway * (0.55 * Math.sin(w * 7 * t + ph) + 0.3 * Math.sin(w * 11 * t + 2.1 * ph) + 0.45 * gust) + Ly.sway * 3 * this.shockLean(st, x0);
        const bright = S[o + 4];
        const hw = wpx / 2;
        let prevX = x0;
        for (let r = 0; r < Math.min(rows, Math.ceil(baseRow)); r++) {
          const hgt = (baseRow - r) / rows; // height fraction above the stalk foot
          const bend = Math.pow(Math.min(1.2, hgt), 1.6);
          const xc = x0 + S[o + 2] * (baseRow - r) * CH * 0.5 + swayTop * bend;
          const slope = xc - prevX;
          prevX = xc;
          const yc = (r + 0.5) * CH;
          const nodeY = ((baseRow - r) * CH + S[o + 6]) % S[o + 5];
          const node = nodeY < CH;
          const lit = this.shaft(xc, yc, t);
          const fog = Ly.fore ? 1 : 0.6 + 0.4 * (1 - hgt * 0.5);
          if (hw < CW * 0.75) {
            const c = Math.floor(xc / CW);
            if (c < 0 || c >= cols) continue;
            const k = bright * fog * (0.6 + 0.6 * lit) * (node ? 1.35 : 1);
            const dap = nz.at(c * 0.4 + dox, r * 0.25 + doy);
            const gl = node ? G.eq : dap > 0.62 ? G.bang : lineGlyph(slope === 0 ? 0 : slope, CH);
            this.put(g, c, r, gl, 0.14 * k, 0.62 * k, 0.42 * k);
            continue;
          }
          const c0 = Math.floor((xc - hw) / CW), c1 = Math.floor((xc + hw) / CW);
          for (let c = c0; c <= c1; c++) {
            if (c < 0 || c >= cols) continue;
            const u = ((c + 0.5) * CW - xc) / hw;
            // a cylinder lit from the upper left, with moving dapples of leaf shadow
            const dap = nz.at(c * 0.35 + dox + i * 7.1, r * 0.22 + doy);
            let lum = clamp(1 - (u + 0.35) * (u + 0.35) * 0.9, 0.08, 1) * (0.55 + 0.55 * lit) * (0.55 + 0.8 * dap);
            if (Ly.fore) lum = u < -0.55 ? 0.9 : 0.12 + 0.12 * dap;
            const k = bright * fog * lum * (node ? 1.3 : 1);
            let gl: number;
            if (c === c0) gl = node ? G.lb : Ly.fore ? lineGlyph(slope, CH) : G.lp;
            else if (c === c1) gl = node ? G.rb : Ly.fore ? lineGlyph(slope, CH) : G.rp;
            else if (node) gl = G.eq;
            else if (Ly.fore) gl = lum > 0.2 ? G.colon : G.dot;
            else gl = lum > 0.62 ? lineGlyph(slope, CH) : lum > 0.36 ? G.bang : lum > 0.18 ? G.colon : G.dot;
            const hue = S[o + 7];
            this.put(g, c, r, gl, (0.1 + 0.12 * hue) * k, (0.6 + 0.2 * hue) * k, (0.42 - 0.12 * hue) * k);
          }
        }
        this.drawSprays(g, t, st, Ly, i, x0, swayTop, baseRow);
      }
    }
  }

  private drawSprays(g: Grid, t: number, st: GroveState, Ly: Layer, i: number, x0: number, swayTop: number, baseRow: number) {
    const w = TAU / this.L, S = Ly.stalk, Sp = Ly.spray;
    for (let j = 0; j < SPF; j++) {
      const q = (i * SPF + j) * 4;
      const hf = Sp[q];
      const r = baseRow - hf * this.rows * 1.05;
      if (r < -4) continue;
      const hgt = (baseRow - r) / this.rows;
      const xc = x0 + S[i * SF + 2] * (baseRow - r) * CH * 0.5 + swayTop * Math.pow(Math.min(1.2, hgt), 1.6);
      const side = Sp[q + 1], nLeaf = Sp[q + 2], len = Sp[q + 3];
      // a short twig, then leaves fanning down from its end
      const tx = xc + side * len * 0.7, ty = r * CH - len * 0.25;
      const shock = this.shockLean(st, x0);
      for (let k = 0; k < nLeaf; k++) {
        const rust = 0.18 * Math.sin(w * (5 + k) * t + S[i * SF + 3] * 3 + k * 1.3) + 0.9 * shock * side;
        const a = -0.15 - 0.22 * k + rust; // angle below the horizontal
        const dx = side * Math.cos(a), dy = -Math.sin(a);
        const ll = len * (0.7 + 0.12 * k);
        const n = Math.max(2, Math.round(ll / CW * 0.8));
        const gl = lineGlyph(dx * CW * 1.5, dy * CH);
        const lit = this.shaft(tx, ty, t);
        for (let s = 0; s < n; s++) {
          const u = (s + 1) / n;
          const px = tx + dx * ll * u, py = ty + dy * ll * u + u * u * ll * 0.18;
          const kk = Ly.bright * (0.55 + 0.5 * lit) * (0.7 + 0.5 * u) * (Ly.fore ? 0.5 : 1);
          this.put(g, Math.floor(px / CW), Math.floor(py / CH), s === n - 1 && Ly.p > 0.5 ? G.tick : gl, (0.2 + 0.25 * u) * kk, 0.95 * kk, 0.35 * kk);
        }
      }
      // the twig itself
      const n = Math.max(1, Math.round(len * 0.7 / CW));
      for (let s = 0; s <= n; s++) {
        const u = s / n;
        const kk = Ly.bright * 0.6;
        this.put(g, Math.floor((xc + side * len * 0.7 * u) / CW), Math.floor((r * CH - len * 0.25 * u) / CH), side > 0 ? G.slash : G.back, 0.2 * kk, 0.6 * kk, 0.4 * kk);
      }
    }
  }

  private drawSpores(g: Grid, t: number) {
    const w = TAU / this.L;
    for (let i = 0; i < this.nSpore; i++) {
      const o = i * 4, sp = this.spore;
      const y = (((sp[o + 1] - (t / this.L) * sp[o + 3]) % 1) + 1) % 1;
      const x = sp[o] + 0.01 * Math.sin(w * 4 * t + sp[o + 2]) + 0.004 * Math.sin(w * 13 * t + sp[o + 2] * 2);
      const c = Math.floor(x * this.cols), r = Math.floor(y * this.rows);
      if (c < 0 || c >= this.cols) continue;
      const tw = 0.5 + 0.5 * Math.sin(w * 9 * t + sp[o + 2] * 5);
      const lit = this.shaft((c + 0.5) * CW, (r + 0.5) * CH, t);
      const k = (0.1 + 0.18 * tw) * (1 + 2.2 * lit);
      const i2 = r * this.cols + c;
      if (g.glyph[i2] !== 0 && lit < 0.3) continue;
      this.put(g, c, r, tw > 0.8 ? G.tick : G.dot, 0.55 * k, 0.95 * k, 0.7 * k);
    }
  }

  private drawFall(g: Grid, t: number, st: GroveState) {
    const w = TAU / this.L;
    const scroll = st.camX * this.ppu * 0.8;
    const span = this.W * 1.3;
    for (let i = 0; i < this.nFall; i++) {
      const o = i * 5, f = this.fall;
      const y = (((f[o + 1] + (t / this.L) * f[o + 3]) % 1) + 1) % 1 * 1.15 - 0.08;
      // the horizontal ring is the leaf's own: the scroll it sees closes over the loop
      const per = (this.D * this.ppu * 0.8) / Math.max(1, Math.round((this.D * this.ppu * 0.8) / span));
      let x = ((f[o] * per - scroll + 0.05 * this.W * Math.sin(w * 5 * t + f[o + 2])) % per + per) % per - (per - this.W) / 2;
      if (x < 0 || x >= this.W) continue;
      const flip = Math.sin(w * (17 + 4 * (i % 3)) * t + f[o + 2]);
      x += flip * CW * 1.5;
      const gl = LEAF_G[Math.floor((flip * 0.5 + 0.5) * 3.99)];
      const k = 0.35 + 0.35 * f[o + 4];
      this.put(g, Math.floor(x / CW), Math.floor(y * this.rows), gl, 0.45 * k, 0.9 * k, 0.3 * k);
    }
  }

  private drawBurst(g: Grid, t: number, st: GroveState) {
    const tau = st.shockT;
    if (tau < 0 || tau > 16) return;
    const W = this.W, H = this.H;
    for (let i = 0; i < this.nBurst; i++) {
      const o = i * 6, b = this.burst;
      const t2 = tau - b[o + 5];
      if (t2 < 0) continue;
      const x0 = st.shockX + b[o] * W * 0.45, y0 = b[o + 1] * H;
      const dx = x0 - st.shockX, dy = y0 - st.shockY;
      const dl = Math.hypot(dx, dy * 1.5) + 1;
      const kick = b[o + 2] * 0.55 * this.ppu;
      const vx = (dx / dl) * kick, vy = (dy / dl) * kick * 0.6 - kick * 0.4;
      const kd = 1.6, vt = (0.11 + 0.06 * b[o + 4]) * this.ppu;
      const e = (1 - Math.exp(-kd * t2)) / kd;
      const x = x0 + vx * e + CW * 2.5 * Math.sin(b[o + 4] * 3 * t2 + b[o + 3]) * (1 - Math.exp(-t2));
      const y = y0 + (vy - vt) * e + vt * t2;
      if (y > H) continue;
      const flip = Math.sin((6 + 3 * b[o + 4]) * t2 + b[o + 3]);
      const gl = LEAF_G[Math.floor((flip * 0.5 + 0.5) * 3.99)];
      const fade = clamp(1.4 - t2 / 12, 0, 1);
      const k = (0.5 + 0.4 * b[o + 4]) * fade;
      this.put(g, Math.floor(x / CW), Math.floor(y / CH), gl, (0.35 + 0.3 * b[o + 4]) * k, 0.95 * k, 0.3 * k);
    }
  }

  private drawFire(g: Grid, t: number, st: GroveState) {
    const w = TAU / this.L;
    for (let i = 0; i < this.nFire; i++) {
      const o = i * 8, f = this.fire;
      const p = f[o], per = f[o + 1];
      let x = ((f[o + 2] - st.camX * this.ppu * p + 0.06 * this.W * Math.sin(w * f[o + 5] * t + f[o + 4])) % per + per) % per - (per - this.W) / 2;
      const y = f[o + 3] + 0.06 * this.H * Math.sin(w * (f[o + 5] + 1) * t + f[o + 7]) + 0.02 * this.H * Math.sin(w * 13 * t + f[o + 4]);
      x += 0.02 * this.W * Math.sin(w * 11 * t + f[o + 7]);
      const blink = Math.max(0, Math.sin(w * f[o + 6] * t + f[o + 4]));
      const gl = Math.pow(blink, 4);
      if (gl < 0.06) continue;
      const c = Math.floor(x / CW), r = Math.floor(y / CH);
      const k = 0.3 + 0.75 * gl;
      this.put(g, c, r, gl > 0.6 ? G.star : gl > 0.25 ? G.plus : G.dot, 0.8 * k, 1.0 * k, 0.35 * k);
      if (gl > 0.55) {
        const k2 = 0.25 * gl;
        this.put(g, c - 1, r, G.dash, 0.6 * k2, 0.9 * k2, 0.3 * k2);
        this.put(g, c + 1, r, G.dash, 0.6 * k2, 0.9 * k2, 0.3 * k2);
      }
    }
  }
}
