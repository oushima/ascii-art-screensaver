// Original scene for this project (not derived from any other work).
// The fire snake: a closed slither path with S-curves laid on the ground, a body that follows the
// path exactly (each body point slides through the same curve), a raised neck drawn as a Bezier from
// the point where the body leaves the ground, a hooded head with a flicking forked tongue, flames
// licking along the spine, and once per loop a rear-up, hood flare and strike with a flame trail.
import { Raster, CW as CW_, CH as CH_, lineGlyph as lineGlyph_ } from '../../dragon/raster.js';
import { TAU as TAU_, clamp as clamp_ } from '../../kit/math.js';
import type { CamState } from './world.js';

const CW = CW_, CH = CH_, lineGlyph = lineGlyph_, TAU = TAU_, clamp = clamp_;
import { W as W_, PAL as PAL_, KEY as KEY_, BACK as BACK_, VIEW as VIEW_, HALF as HALF_, GL as GL_, rampGlyph as rampGlyph_, noise as noise_, h01 as h01_, sstep as sstep_, frac as frac_ } from './common.js';

// local copies: module exports are getters under some loaders, too slow for the inner loops
const W = W_;
const rampGlyph = rampGlyph_, noise = noise_, h01 = h01_, sstep = sstep_, frac = frac_;
const PAL = PAL_;
const GL = GL_;
const [KX, KY, KZ] = KEY_;
const [BX, BY, BZ] = BACK_;
const [VX, VY, VZ] = VIEW_;
const [HX, HY, HZ] = HALF_;
const VIEW = [VX, VY, VZ];

export interface SnakeOptions {
  hero: boolean;
  cold?: boolean;
  scale: number; // 1 for the hero
  cx: number; cz: number; // route centre
  hw: number; dz: number; // route half width (x) and half depth (z)
  gy: number; // ground height
  len: number; // body length in world units
  laps: number; // laps of the route per loop (sign gives direction)
  tStrike: number; // loop time of the strike (hero only)
  phase: number; // where on the route the snake is at t = 0 (0..1), non-hero only
  cellWorld: number;
  seed: number;
}

const NS = 4096; // samples of the slither path (uniform arc length)
const TRAIL_N = 44; // flame trail samples
const TRAIL_DT = 0.034;

export class Snake {
  private px = new Float64Array(NS);
  private pz = new Float64Array(NS);
  P = 0; // path perimeter
  private lam = 1; // S-curve wavelength
  private K: number;
  private ds: number;
  private pos: Float64Array; private T: Float64Array; private N: Float64Array; private B: Float64Array; private rad: Float64Array;
  private o: SnakeOptions;
  private s0 = 0;
  private tmp = new Float64Array(8);
  private bz = new Float64Array(17 * 4); // neck Bezier: x,y,z,cumulative length
  // neck state for the current time (filled by neckAt)
  private nk = { bx: 0, by: 0, bz: 0, tbx: 1, tbz: 0, fx: 1, fz: 0, sx: 0, sz: 1, H: 1, c: 0.4, cB: 0.1, sw1: 0, sw2: 0, hood: 0.3, mouth: 0, strike: 0, rear: 0, pitch: 0 };
  /** Screen position of the head and of the flame trail centre, for the world to light around them. */
  info = { hx: 0, hy: 0, fire: 0, fx: 0, fy: 0, rear: 0 };
  camX = 0; camY = 0; camZ = 0;
  private lava = 1; // flicker of the uplight

  constructor(o: SnakeOptions) {
    this.o = o;
    this.buildPath();
    this.ds = Math.max(0.012, o.cellWorld * 0.42);
    this.K = Math.ceil(o.len / this.ds) + 1;
    const K = this.K;
    this.pos = new Float64Array(K * 3); this.T = new Float64Array(K * 3); this.N = new Float64Array(K * 3); this.B = new Float64Array(K * 3);
    this.rad = new Float64Array(K);
    for (let k = 0; k < K; k++) this.rad[k] = this.radius((k * this.ds) / o.len) * o.scale;
    // the hero's neck base sits at the front of the route (x = 0, nearest the camera) at strike time
    if (o.hero) this.s0 = -Math.min(0.95, 0.5 * o.hw) - o.laps * this.P * (o.tStrike / (TAU / W));
    else this.s0 = o.phase * this.P;
  }

  /** Body radius along the body, u = 0 at the head. */
  private radius(u: number): number {
    const neck = 0.058 + 0.016 * sstep(0.0, 0.04, u);
    const body = 0.115 * Math.exp(-Math.pow((u - 0.5) / 0.3, 2));
    const r = Math.max(neck * (1 + 0.6 * sstep(0.1, 0.3, u)), body) * (1 - sstep(0.72, 1.0, u) * 0.92);
    return Math.max(0.008, r);
  }

  private buildPath() {
    const o = this.o;
    // 1. the route: an ellipse, sampled densely, then by uniform arc length
    const N0 = 8192;
    const ex = new Float64Array(N0 + 1), ez = new Float64Array(N0 + 1), cum = new Float64Array(N0 + 1);
    for (let i = 0; i <= N0; i++) {
      const th = (i / N0) * TAU;
      ex[i] = o.cx + o.hw * Math.sin(th);
      ez[i] = o.cz - o.dz * Math.cos(th);
      if (i) cum[i] = cum[i - 1] + Math.hypot(ex[i] - ex[i - 1], ez[i] - ez[i - 1]);
    }
    const Pe = cum[N0];
    // 2. S-curves across the route, a whole number per lap
    const lam0 = 1.5 * o.scale;
    const nW = Math.max(3, Math.round(Pe / lam0));
    const lam = Pe / nW;
    const A = 0.31 * o.scale;
    const M = 8192;
    const wx = new Float64Array(M + 1), wz = new Float64Array(M + 1), wc = new Float64Array(M + 1);
    let j = 0;
    for (let i = 0; i <= M; i++) {
      const s = (i / M) * Pe;
      while (j < N0 - 1 && cum[j + 1] < s) j++;
      const f = (s - cum[j]) / Math.max(1e-12, cum[j + 1] - cum[j]);
      const x = ex[j] + (ex[j + 1] - ex[j]) * f, z = ez[j] + (ez[j + 1] - ez[j]) * f;
      let tx = ex[j + 1] - ex[j], tz = ez[j + 1] - ez[j];
      const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const a = A * Math.sin((TAU * s) / lam);
      wx[i] = x - tz * a; wz[i] = z + tx * a;
      if (i) wc[i] = wc[i - 1] + Math.hypot(wx[i] - wx[i - 1], wz[i] - wz[i - 1]);
    }
    const P = wc[M];
    j = 0;
    for (let i = 0; i < NS; i++) {
      const s = (i / NS) * P;
      while (j < M - 1 && wc[j + 1] < s) j++;
      const f = (s - wc[j]) / Math.max(1e-12, wc[j + 1] - wc[j]);
      this.px[i] = wx[j] + (wx[j + 1] - wx[j]) * f;
      this.pz[i] = wz[j] + (wz[j + 1] - wz[j]) * f;
    }
    this.P = P;
    this.lam = (lam * P) / Pe;
  }

  /** Point of the slither path at arc length s (any real), into out[0], out[1] (x, z). */
  private pathAt(s: number, out: Float64Array, o = 0) {
    const P = this.P;
    let u = (s / P) % 1; if (u < 0) u += 1;
    const fi = u * NS;
    const i = Math.floor(fi) % NS, f = fi - Math.floor(fi), i1 = (i + 1) % NS;
    out[o] = this.px[i] + (this.px[i1] - this.px[i]) * f;
    out[o + 1] = this.pz[i] + (this.pz[i1] - this.pz[i]) * f;
  }

  /** Arc length of the neck base along the path at loop time tt. The snake slows down for the strike. */
  private sBase(tt: number): number {
    const o = this.o;
    const L = TAU / W;
    if (!o.hero) return this.s0 + o.laps * this.P * (tt / L);
    const a = 0.62;
    const ph = tt / L + (a / TAU) * Math.sin(W * tt - (W * o.tStrike - Math.PI));
    return this.s0 + o.laps * this.P * ph;
  }

  /** Neck pose at loop time tt: base point, forward, side, heights and envelopes of the memorable moment. */
  private neckAt(tt: number) {
    const o = this.o, nk = this.nk, Hs = o.scale, tmp = this.tmp;
    const sb = this.sBase(tt);
    this.pathAt(sb, tmp, 0);
    this.pathAt(sb - 0.08 * Hs, tmp, 2);
    this.pathAt(sb - this.lam, tmp, 4);
    nk.bx = tmp[0]; nk.bz = tmp[1]; nk.by = o.gy;
    let tbx = tmp[0] - tmp[2], tbz = tmp[1] - tmp[3];
    let l = Math.hypot(tbx, tbz) || 1; tbx /= l; tbz /= l;
    nk.tbx = tbx; nk.tbz = tbz;
    let fx = tmp[0] - tmp[4], fz = tmp[1] - tmp[5];
    l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    let rear = 0, strike = 0, windup = 0, mouth = 0;
    if (o.hero) {
      const tS = o.tStrike;
      rear = sstep(tS - 8, tS - 1.6, tt) * (1 - sstep(tS + 2.2, tS + 7.5, tt));
      const x = clamp((tt - tS) / 0.3, 0, 1);
      const lunge = 1 - (1 - x) * (1 - x) * (1 - x);
      strike = lunge * (1 - sstep(tS + 1.1, tS + 3.4, tt));
      windup = sstep(tS - 1.1, tS - 0.15, tt) * (1 - lunge);
      mouth = sstep(tS - 0.25, tS + 0.12, tt) * (1 - sstep(tS + 0.7, tS + 1.6, tt)) + 0.35 * rear * (0.5 + 0.5 * Math.sin(11 * W * tt));
    }
    // the raised head turns towards the viewer (three-quarter view) when it rears and strikes
    const toCam = o.hero ? 0.45 + 0.6 * rear * (1 - 0.85 * strike) - 0.25 * strike : 0.2;
    // keep the head mostly in side view: lean the forward vector towards the screen plane
    fx = fx * 1.0; fz = fz * 0.55 - toCam;
    l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    nk.fx = fx; nk.fz = fz;
    nk.sx = -fz; nk.sz = fx;
    nk.rear = rear; nk.strike = strike;
    const hero = o.hero ? 1 : 0.42;
    nk.H = Hs * hero * (1.02 + 0.07 * Math.sin(3 * W * tt + 0.4) + 0.05 * Math.sin(8 * W * tt) + 0.36 * rear + 0.12 * windup - 0.4 * strike);
    nk.c = Hs * (0.42 * hero - 0.3 * rear - 0.2 * windup + 0.8 * strike);
    nk.cB = Hs * (-0.14 - 0.08 * rear - 0.1 * windup + 0.45 * strike);
    const calm = (1 - strike) * (1 - 0.5 * windup);
    // side sway: the upper neck lags the lower one like a spring
    nk.sw1 = Hs * calm * (0.1 * Math.sin(5 * W * tt + 0.3) + 0.04 * Math.sin(12 * W * tt + 1.1));
    nk.sw2 = Hs * calm * (0.16 * Math.sin(5 * W * tt - 0.6) + 0.06 * Math.sin(12 * W * tt + 0.2) + 0.03 * Math.sin(23 * W * tt));
    nk.hood = o.hero ? 0.78 + 0.22 * Math.max(rear, 0.85 * strike) : 0.3;
    nk.mouth = mouth;
    nk.pitch = -0.3 * (1 - strike) * (1 - 0.6 * rear) + 0.12 * strike + 0.06 * Math.sin(7 * W * tt);
  }

  /** Neck Bezier control points from the current neck state into bz (4 points at 0, 4, 8, 12). */
  private neckCtrl(out: Float64Array) {
    const nk = this.nk, Hs = this.o.scale;
    const r0 = this.rad[Math.min(this.K - 1, Math.round((0.3 * Hs) / this.ds))] * 0.9;
    out[0] = nk.bx; out[1] = nk.by + r0; out[2] = nk.bz;
    out[3] = nk.bx + nk.tbx * 0.3 * Hs; out[4] = nk.by + r0 + 0.04 * Hs; out[5] = nk.bz + nk.tbz * 0.3 * Hs;
    out[6] = nk.bx + nk.fx * nk.cB + nk.sx * nk.sw1; out[7] = nk.by + r0 + nk.H * 0.85; out[8] = nk.bz + nk.fz * nk.cB + nk.sz * nk.sw1;
    out[9] = nk.bx + nk.fx * nk.c + nk.sx * nk.sw2; out[10] = nk.by + r0 + nk.H; out[11] = nk.bz + nk.fz * nk.c + nk.sz * nk.sw2;
  }

  private ctrl = new Float64Array(12);
  /** Head position at loop time tt (used for the flame trail). Restores nothing: call neckAt(t) afterwards. */
  private headAt(tt: number, out: Float64Array, o: number) {
    this.neckAt(tt);
    this.neckCtrl(this.ctrl);
    out[o] = this.ctrl[9]; out[o + 1] = this.ctrl[10]; out[o + 2] = this.ctrl[11];
  }

  /** Lay out the spine at loop time tt. */
  pose(tt: number) {
    const o = this.o, K = this.K, ds = this.ds;
    const { pos, T, N, B } = this;
    this.neckAt(tt);
    const c = this.ctrl;
    this.neckCtrl(c);
    // arc length table of the neck curve (16 pieces)
    const bz = this.bz;
    let px = c[0], py = c[1], pz = c[2], acc = 0;
    for (let i = 0; i <= 16; i++) {
      const q = i / 16, a = 1 - q;
      const w0 = a * a * a, w1 = 3 * a * a * q, w2 = 3 * a * q * q, w3 = q * q * q;
      const x = w0 * c[0] + w1 * c[3] + w2 * c[6] + w3 * c[9];
      const y = w0 * c[1] + w1 * c[4] + w2 * c[7] + w3 * c[10];
      const z = w0 * c[2] + w1 * c[5] + w2 * c[8] + w3 * c[11];
      acc += Math.hypot(x - px, y - py, z - pz);
      bz[i * 4] = x; bz[i * 4 + 1] = y; bz[i * 4 + 2] = z; bz[i * 4 + 3] = acc;
      px = x; py = y; pz = z;
    }
    const Lr = acc; // the neck takes as much body as its curve is long; the rest lies on the ground
    const sb = this.sBase(tt);
    const tmp = this.tmp;
    for (let k = 0; k < K; k++) {
      const m = k * ds;
      if (m < Lr) {
        // along the neck from the head (q = 1) down to the base (q = 0)
        const target = Lr - m;
        let i = 0;
        while (i < 15 && bz[(i + 1) * 4 + 3] < target) i++;
        const a0 = bz[i * 4 + 3], a1 = bz[(i + 1) * 4 + 3];
        const f = (target - a0) / Math.max(1e-9, a1 - a0);
        for (let d = 0; d < 3; d++) pos[k * 3 + d] = bz[i * 4 + d] + (bz[(i + 1) * 4 + d] - bz[i * 4 + d]) * f;
      } else {
        this.pathAt(sb - (m - Lr), tmp, 0);
        pos[k * 3] = tmp[0]; pos[k * 3 + 1] = o.gy + this.rad[k] * 0.86; pos[k * 3 + 2] = tmp[1];
      }
    }
    // forward tangents (towards the head)
    for (let k = 0; k < K; k++) {
      const a = Math.max(0, k - 1) * 3, b = Math.min(K - 1, k + 1) * 3;
      let tx = pos[a] - pos[b], ty = pos[a + 1] - pos[b + 1], tz = pos[a + 2] - pos[b + 2];
      const l = Math.hypot(tx, ty, tz) || 1;
      T[k * 3] = tx / l; T[k * 3 + 1] = ty / l; T[k * 3 + 2] = tz / l;
    }
    // frames by parallel transport from the tail, which lies flat with its back up
    let bx = 0, by = 1, bzz = 0;
    for (let k = K - 1; k >= 0; k--) {
      const fx = T[k * 3], fy = T[k * 3 + 1], fz = T[k * 3 + 2];
      let d = bx * fx + by * fy + bzz * fz;
      bx -= fx * d; by -= fy * d; bzz -= fz * d;
      let l = Math.hypot(bx, by, bzz);
      if (l < 1e-6) { bx = 0; by = 1; bzz = 0; d = fy; bx -= fx * d; by -= fy * d; bzz -= fz * d; l = Math.hypot(bx, by, bzz) || 1; }
      bx /= l; by /= l; bzz /= l;
      B[k * 3] = bx; B[k * 3 + 1] = by; B[k * 3 + 2] = bzz;
      // side = F x B
      N[k * 3] = fy * bzz - fz * by; N[k * 3 + 1] = fz * bx - fx * bzz; N[k * 3 + 2] = fx * by - fy * bx;
    }
  }

  /** Project with the camera offset. */
  private proj(r: Raster, x: number, y: number, z: number): number {
    return r.project(x, y, z, this.camX, this.camY, this.camZ);
  }

  /** How directly the hood faces the lens. */
  frontView() {
    return sstep(-0.60, -0.96, this.nk.fz);
  }

  /** Keep the projected head and both turns clear of the viewport edges. */
  frame(r: Raster, cam: CamState, front: number) {
    const { pos, rad, K } = this;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    let spineTop = Infinity, spineBottom = -Infinity;
    const step = Math.max(1, Math.floor(K / 24));
    const hood = 0.55 * this.o.scale;
    for (let k = 0; ; k = Math.min(k + step, K - 1)) {
      const p = k * 3;
      const scale = r.project(pos[p], pos[p + 1], pos[p + 2], cam.x, cam.y, cam.z);
      const radius = Math.max(rad[k] * 1.3, k * this.ds < 0.65 * this.o.scale ? hood : 0) * scale;
      const x = r.out[0], y = r.out[1];
      left = Math.min(left, x - radius); right = Math.max(right, x + radius);
      top = Math.min(top, y - radius); bottom = Math.max(bottom, y + radius);
      spineTop = Math.min(spineTop, y); spineBottom = Math.max(spineBottom, y);
      if (k === K - 1) break;
    }
    const w = r.g.cols * CW, h = r.g.rows * CH;
    const close = clamp((h * (0.40 + 0.14 * front)) / Math.max(1, spineBottom - spineTop), 1, 1.24 + 0.16 * front);
    const zoom = Math.min(close, (w - 2 * CW) / (right - left), (h - 2 * CH) / (bottom - top));
    // Leave room for the open basket on the left when the canvas is wide enough.
    const inset = this.o.cold ? Math.min(0.21 * w, Math.max(0, w - (right - left) * zoom - 2 * CW)) : 0;
    const center = 0.58 * front * ((left + right) * 0.5 - r.midX) * zoom;
    const x = center + Math.min(0, r.midX + (left - r.midX) * zoom - center - CW - inset)
      + Math.max(0, r.midX + (right - r.midX) * zoom - center - w + CW);
    const y = Math.min(0, r.midY + (top - r.midY) * zoom - CH)
      + Math.max(0, r.midY + (bottom - r.midY) * zoom - h + CH);
    r.scale *= zoom;
    cam.scale = r.scale;
    // Shift the lens center rather than translating the camera at an approximate depth.
    // This keeps the exact projected bounds in frame, even on the steep overhead view.
    r.midX -= x;
    r.midY -= y;
  }

  draw(r: Raster, tt: number, lava: number) {
    this.lava = lava;
    this.drawBody(r, tt);
    this.drawHead(r, tt);
    if (this.o.hero && !this.o.cold) {
      const tag = r.curTag;
      r.curTag = 0;
      this.drawTrail(r, tt);
      r.curTag = tag;
    }
    // restore the neck state of tt (the trail evaluated other times)
    this.neckAt(tt);
    this.info.rear = this.nk.rear;
  }

  /** Lit colour of a surface point: returns lum; colour in this.cr/cg/cb before the base colour is applied. */
  private sh = { lum: 0, spec: 0, rim: 0, up: 0 };
  private shade(nx: number, ny: number, nz: number, gloss: number) {
    const sh = this.sh;
    const d = nx * KX + ny * KY + nz * KZ;
    const v = nx * VX + ny * VY + nz * VZ;
    const bk = nx * BX + ny * BY + nz * BZ;
    const rimv = 1 - Math.abs(v);
    sh.rim = rimv * rimv * (0.45 + 0.55 * Math.max(0, bk));
    sh.up = Math.max(0, -ny) * this.lava;
    const hd = Math.max(0, nx * HX + ny * HY + nz * HZ);
    let s = hd * hd; s *= s; s *= s; s *= s; // ^16
    sh.spec = s * s * gloss; // ^32 tight glint
    sh.lum = 0.12 + 0.72 * Math.max(0, d) + 0.42 * sh.rim + 0.3 * sh.up + 0.9 * sh.spec;
  }

  private drawBody(r: Raster, tt: number) {
    const o = this.o, K = this.K, ds = this.ds, Hs = o.scale;
    const { pos, T, N, B, rad } = this;
    const nk = this.nk;
    const cw = o.cellWorld * (CW / CH); // world width of a cell column
    const sl = Math.max(0.062 * Hs, 1.7 * o.cellWorld); // scale size
    const blotch = 0.36 * Hs; // gold diamond spacing along the back
    const flameStep = Math.max(1, Math.round(Math.max(0.13 * Hs, 3 * o.cellWorld) / ds));
    const out = r.out;
    for (let k = 0; k < K; k++) {
      const m = k * ds;
      const u = m / o.len;
      const rr = rad[k];
      // hood: wide sideways, thin front to back, just behind the head
      const hz = sstep(0.04 * Hs, 0.2 * Hs, m) * (1 - sstep(0.45 * Hs, 1.0 * Hs, m)) * nk.hood * (1 - 0.25 * sstep(0.3 * Hs, 0.05 * Hs, m));
      const rs = rr * (1 + 2.7 * hz), rb = rr * (1 - 0.55 * hz);
      const M = clamp(Math.ceil((TAU * Math.max(rs, rb)) / (cw * 0.62)), 8, 96);
      const ppx = pos[k * 3], ppy = pos[k * 3 + 1], ppz = pos[k * 3 + 2];
      const nxv = N[k * 3], nyv = N[k * 3 + 1], nzv = N[k * 3 + 2];
      const bxv = B[k * 3], byv = B[k * 3 + 1], bzv = B[k * 3 + 2];
      const txv = T[k * 3], tyv = T[k * 3 + 1], tzv = T[k * 3 + 2];
      const a = m / sl;
      const nAround = Math.max(6, Math.round((TAU * rr) / sl));
      const bandA = m / blotch;
      const bandF = frac(bandA) - 0.5;
      for (let j = 0; j < M; j++) {
        const th = (j / M) * TAU;
        const c = Math.cos(th), s = Math.sin(th); // s = 1 on the back, -1 on the belly
        const nx0 = c / rs, ns0 = s / rb;
        let nx = nxv * nx0 * rs + bxv * ns0 * rb, ny = nyv * nx0 * rs + byv * ns0 * rb, nz = nzv * nx0 * rs + bzv * ns0 * rb;
        // normal of the ellipse: weighted by the other radius
        nx = nxv * c * rb + bxv * s * rs; ny = nyv * c * rb + byv * s * rs; nz = nzv * c * rb + bzv * s * rs;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        // cull the far side
        if (nx * VX + ny * VY + nz * VZ < -0.3) continue;
        const flat = s < 0 && m > 0.9 * Hs ? 0.72 : 1; // the resting belly is flat
        const x = ppx + nxv * c * rs + bxv * s * rb * flat;
        const y = ppy + nyv * c * rs + byv * s * rb * flat;
        const z = ppz + nzv * c * rs + bzv * s * rb * flat;
        const sp = this.proj(r, x, y, z);
        if (sp === 0) continue;
        const sx = out[0], sy = out[1], sd = out[2];
        if (sx < -CW || sy < -CH || sx > r.g.cols * CW + CW || sy > r.g.rows * CH + CH) continue;
        const belly = sstep(-0.25, -0.62, s);
        this.shade(nx, ny, nz, 0.55 + 0.6 * belly);
        const sh = this.sh;
        let lum = sh.lum;
        let cr: number, cg: number, cb: number;
        let glyph = -1;
        if (belly > 0.5) {
          // glossy belly plates: wide bands across the body with a dark seam between them
          const pa = m / (sl * 1.15);
          const pf = frac(pa);
          const plate = hz > 0.2 ? 0.85 : 1;
          cr = PAL.belly[0] * plate; cg = PAL.belly[1] * plate; cb = PAL.belly[2] * plate;
          // the hood's front carries two dark eye spots and a crimson band
          if (hz > 0.25) {
            const band = Math.abs(m - 0.25 * Hs) < 0.05 * Hs ? 1 : 0;
            const spot = Math.abs(Math.abs(c) - 0.55) < 0.22 && Math.abs(m - 0.38 * Hs) < 0.06 * Hs ? 1 : 0;
            if (band) { cr = PAL.back[0]; cg = PAL.back[1]; cb = PAL.back[2]; }
            lum = Math.max(lum, 0.55);
            if (spot) { cr = PAL.soot[0] * 1.5; cg = PAL.soot[1]; cb = PAL.soot[2]; lum *= 0.45; }
          }
          if (hz > 0.3 && Math.abs(c) > 0.9) {
            // the hood's rim: a crimson edge drawn as a curved stroke
            glyph = c * (nxv * VIEW[2] - nzv * VIEW[0]) > 0 ? GL.rpar : GL.lpar;
            cr = 1; cg = 0.65; cb = 0.31;
          } else if (pf < 0.2 && lum > 0.15) {
            glyph = GL.eq;
            cr *= 0.5; cg *= 0.35; cb *= 0.2;
          }
        } else {
          // dorsal scales: a diamond lattice; seams become hatch strokes along their direction
          const b = (th / TAU) * nAround;
          const uu = a + b, vv = a - b;
          const fu = frac(uu), fv = frac(vv);
          const eu = Math.min(fu, 1 - fu), ev = Math.min(fv, 1 - fv);
          const e = Math.min(eu, ev);
          cr = PAL.back[0]; cg = PAL.back[1]; cb = PAL.back[2];
          if (hz > 0.3) {
            // the spectacle mark on the back of the hood: two gold rings with dark centres
            const spd = Math.hypot((Math.abs(c) - 0.5) / 0.26, (m - 0.36 * Hs) / (0.13 * Hs));
            if (spd < 1) {
              if (spd > 0.55) { cr = PAL.gold[0]; cg = PAL.gold[1]; cb = PAL.gold[2]; } else { cr = PAL.soot[0]; cg = PAL.soot[1]; cb = PAL.soot[2]; lum *= 0.5; }
              const k2 = 0.34 + 0.9 * clamp(lum, 0, 1);
              r.put(sx, sy, sd, rampGlyph(clamp(lum, 0, 1)), cr * k2 + sh.spec, cg * k2 + sh.spec * 0.8, cb * k2 + sh.spec * 0.5);
              continue;
            }
          }
          // gold diamonds rimmed in soot along the back, crimson flanks
          const across = Math.abs(Math.atan2(c, s)) / Math.PI; // 0 on the spine, 1 on the belly
          const dia = Math.abs(bandF) * 2 + across * 1.25;
          if (dia < 0.62) { cr = PAL.gold[0]; cg = PAL.gold[1]; cb = PAL.gold[2]; }
          else if (dia < 0.86) { cr = PAL.soot[0]; cg = PAL.soot[1]; cb = PAL.soot[2]; lum *= 0.82; }
          else if (across > 0.55) { const d = (across - 0.55) * 2; cr = cr * (1 - d) + PAL.deep[0] * d; cg = cg * (1 - d) + PAL.deep[1] * d; cb = cb * (1 - d) + PAL.deep[2] * d; }
          lum *= 0.72 + 0.62 * e;
          if (e < 0.075 && lum > 0.12 && lum < 0.85) {
            // seam direction on the surface: along the lattice line that is closest
            const ringx = -s * nxv + c * bxv, ringy = -s * nyv + c * byv, ringz = -s * nzv + c * bzv;
            const sgn = eu < ev ? -1 : 1;
            const dx = -txv + sgn * ringx, dy = -tyv + sgn * ringy, dz = -tzv + sgn * ringz;
            this.proj(r, x + dx * 0.03, y + dy * 0.03, z + dz * 0.03);
            glyph = lineGlyph(out[0] - sx, out[1] - sy);
            cr *= 0.55; cg *= 0.5; cb *= 0.5;
          }
        }
        const k2 = 0.34 + 0.9 * clamp(lum, 0, 1);
        // warm rim and lava uplight, white-hot glints
        const rimC = sh.rim * 0.55 + sh.up * 0.35;
        const sp2 = sh.spec;
        cr = cr * k2 + rimC * 1.0 + sp2 * 0.9;
        cg = cg * k2 + rimC * 0.45 + sp2 * 0.85;
        cb = cb * k2 + rimC * 0.12 + sp2 * 0.6;
        if (glyph < 0) glyph = rampGlyph(clamp(lum, 0, 1));
        r.put(sx, sy, sd, glyph, cr, cg, cb);
      }
      // flames along the spine
      if (!this.o.cold && k % flameStep === 0 && m > 0.55 * Hs && u < 0.9) this.flame(r, tt, k, m, u, rr * (1 - 0.5 * hz));
    }
  }

  /** One tongue of flame rising from the spine at body sample k. */
  private flame(r: Raster, tt: number, k: number, m: number, u: number, rr: number) {
    const o = this.o, Hs = o.scale, nk = this.nk;
    const { pos, T, B } = this;
    const bx = pos[k * 3] + B[k * 3] * rr, by = pos[k * 3 + 1] + B[k * 3 + 1] * rr, bz = pos[k * 3 + 2] + B[k * 3 + 2] * rr;
    // flicker: noise moving along the body over time, in whole harmonics of the loop
    const fl = noise(m * 4.1 + 3.0 * Math.cos(9 * W * tt) + o.seed, 2.2 * Math.sin(9 * W * tt) + u * 3);
    const fl2 = noise(m * 7.3 + 2.0 * Math.sin(17 * W * tt), 1.7 * Math.cos(17 * W * tt) + 9);
    const rage = 1 + 0.9 * nk.rear + 0.6 * nk.strike;
    const h = Math.min(0.065 * Hs, Hs * (0.028 + 0.11 * fl * fl) * rage * (1 - 0.5 * u) * (o.hero ? 1 : 0.7));
    if (h < 0.035 * Hs) return;
    const segs = Math.max(3, Math.min(7, Math.round(h / (o.cellWorld * 0.8))));
    const out = r.out;
    for (let i = 0; i <= segs; i++) {
      const q = i / segs;
      const sway = (fl2 - 0.5) * 0.7 * q * q;
      const lean = 0.5 * q;
      const nx = bx + B[k * 3] * 0.3 * h * q - T[k * 3] * h * lean + T[k * 3 + 2] * sway * h;
      const ny = by + (0.55 + 0.45 * B[k * 3 + 1]) * h * q * 1.5;
      const nz = bz + B[k * 3 + 2] * 0.3 * h * q - T[k * 3 + 2] * h * lean - T[k * 3] * sway * h;
      if (!this.proj(r, nx, ny, nz)) continue;
      // white-hot at the root, gold, orange, red at the tip
      const heat = (1 - q) * (0.7 + 0.4 * fl);
      const gl = i === segs ? (fl2 > 0.5 ? GL.quote : GL.tick) : q < 0.3 ? rampGlyph(0.55 + 0.4 * heat) : sway > 0.02 ? GL.rpar : sway < -0.02 ? GL.lpar : GL.pipe;
      const k2 = 0.55 + 0.6 * heat;
      r.put(out[0], out[1], out[2] - 0.01, gl, k2, clamp(0.12 + 0.95 * heat * heat, 0, 1) * k2, clamp(0.6 * heat * heat * heat, 0, 1) * k2);
    }
  }

  private drawHead(r: Raster, tt: number) {
    const o = this.o, nk = this.nk, Hs = o.scale;
    const { pos, T } = this;
    const out = r.out;
    // head frame: forward from the neck tangent, pitched down, up kept near world up
    let fx = T[0], fy = T[1], fz = T[2];
    const hl = Math.hypot(fx, fz) || 1;
    const pc = Math.cos(nk.pitch), ps = Math.sin(nk.pitch);
    fx = (fx / hl) * pc; fz = (fz / hl) * pc; fy = ps + 0.3 * fy;
    let l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
    let ux = 0, uy = 1, uz = 0;
    let d = ux * fx + uy * fy + uz * fz;
    ux -= fx * d; uy -= fy * d; uz -= fz * d;
    l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
    const sx = uy * fz - uz * fy, sy = uz * fx - ux * fz, sz = ux * fy - uy * fx;
    const HS = Hs * 1.0;
    const ox = pos[0] - fx * 0.02 * HS, oy = pos[1], oz = pos[2] - fz * 0.02 * HS;
    const tmp = this.tmp;
    const Pt = (f: number, u: number, s: number) => {
      const forward = 0.84 * f;
      tmp[0] = ox + (fx * forward + ux * u + sx * s) * HS; tmp[1] = oy + (fy * forward + uy * u + sy * s) * HS; tmp[2] = oz + (fz * forward + uz * u + sz * s) * HS;
    };
    const cw = o.cellWorld * (CW / CH);
    const jaw = 0.06 + 0.62 * nk.mouth;
    // upper head: a flattened wedge, wide at the jaw hinge, rounded snout
    const rings = Math.max(6, Math.ceil((0.36 * HS) / (o.cellWorld * 0.38)));
    for (let i = 0; i <= rings; i++) {
      const q = i / rings;
      const f = -0.03 + 0.36 * q;
      const ww = (0.105 * (1 - 0.55 * q * q) + 0.02) * (1 - 0.35 * sstep(0.85, 1, q));
      const hh = 0.047 * (1 - 0.4 * q) + 0.012;
      const M = clamp(Math.ceil((TAU * ww * HS) / (cw * 0.6)), 8, 64);
      for (let j = 0; j < M; j++) {
        const th = (j / M) * TAU;
        const c = Math.cos(th), s = Math.sin(th);
        if (s < -0.25) continue; // the lower jaw closes the underside
        Pt(f, hh * s, ww * c);
        let nx = sx * c * hh + ux * s * ww, ny = sy * c * hh + uy * s * ww, nz = sz * c * hh + uz * s * ww;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        if (nx * VX + ny * VY + nz * VZ < -0.35) continue;
        this.shade(nx, ny, nz, 1.0);
        const sh = this.sh;
        // large head shields: gold plates on top, separated by soot seams
        let cr = PAL.back[0], cg = PAL.back[1], cb = PAL.back[2];
        let lum = sh.lum;
        let glyph = -1;
        if (s > 0.55) {
          const plate = Math.floor(q * 4) + (c > 0 ? 7 : 0);
          const pf = frac(q * 4);
          if (pf < 0.16 && i > 0) { glyph = lineGlyph(0, 1) === GL.pipe ? GL.dash : GL.dash; cr = PAL.soot[0]; cg = PAL.soot[1]; cb = PAL.soot[2]; lum *= 0.6; }
          else if (plate % 2) { cr = PAL.gold[0]; cg = PAL.gold[1]; cb = PAL.gold[2]; }
        } else if (s < 0.05) { cr = PAL.belly[0]; cg = PAL.belly[1]; cb = PAL.belly[2]; }
        if (!this.proj(r, tmp[0], tmp[1], tmp[2])) continue;
        const k2 = 0.28 + 0.8 * clamp(lum, 0, 1);
        const rimC = sh.rim * 0.55 + sh.up * 0.35;
        r.put(out[0], out[1], out[2], glyph >= 0 ? glyph : rampGlyph(clamp(lum, 0, 1)), cr * k2 + rimC + sh.spec * 0.9, cg * k2 + rimC * 0.45 + sh.spec * 0.85, cb * k2 + rimC * 0.12 + sh.spec * 0.6);
      }
    }
    // lower jaw: hinged at the back of the head, opens for the strike
    {
      const steps = Math.max(5, Math.ceil((0.34 * HS) / (o.cellWorld * 0.4)));
      const cj = Math.cos(jaw), sj = Math.sin(jaw);
      for (let i = 0; i <= steps; i++) {
        const q = i / steps;
        const jf = 0.0 + cj * 0.33 * q, ju = -0.012 - sj * 0.33 * q;
        const ww = 0.085 * (1 - 0.5 * q * q) + 0.012, hh = 0.02;
        const M = clamp(Math.ceil((TAU * ww * HS) / (cw * 0.6)), 6, 48);
        for (let j = 0; j < M; j++) {
          const th = (j / M) * TAU;
          const c = Math.cos(th), s = Math.sin(th);
          Pt(jf, ju + hh * s, ww * c);
          const nx = sx * c + ux * s, ny = sy * c + uy * s, nz = sz * c + uz * s;
          this.shade(nx, ny, nz, 0.6);
          const sh = this.sh;
          if (!this.proj(r, tmp[0], tmp[1], tmp[2])) continue;
          // the open mouth shows a hot pink-red inside
          const inside = s > 0.55 && nk.mouth > 0.25;
          const base = inside ? PAL.deep : PAL.belly;
          const k2 = inside ? 1.6 : 0.28 + 0.75 * clamp(sh.lum, 0, 1);
          r.put(out[0], out[1], out[2], rampGlyph(clamp(inside ? 0.5 + 0.3 * s : sh.lum, 0, 1)), base[0] * k2 + sh.rim * 0.4, base[1] * k2 + sh.rim * 0.2, base[2] * k2);
        }
      }
      // fangs when the mouth is open
      if (nk.mouth > 0.3) for (let sg = -1; sg <= 1; sg += 2) {
        Pt(0.28, -0.01, sg * 0.04); const ax = tmp[0], ay = tmp[1], az = tmp[2];
        Pt(0.25, -0.01 - 0.09 * nk.mouth, sg * 0.035);
        r.stroke(ax, ay, az, tmp[0], tmp[1], tmp[2], 1, 0.97, 0.9, this.camX, this.camY, this.camZ);
      }
    }
    // eyes: hot gold beads under a brow shield
    for (let sg = -1; sg <= 1; sg += 2) {
      Pt(0.13, 0.04, sg * 0.092);
      if (this.proj(r, tmp[0], tmp[1], tmp[2])) {
        const blink = 0.8 + 0.2 * Math.sin(13 * W * tt + sg);
        r.put(out[0], out[1], out[2] - 0.05, GL.at, 1, 0.95 * blink, 0.55 * blink);
        r.put(out[0] + sg * CW * 0.9, out[1], out[2] - 0.04, GL.o, 1, 0.55 * blink, 0.1);
      }
      Pt(0.07, 0.07, sg * 0.085); const ax = tmp[0], ay = tmp[1], az = tmp[2];
      Pt(0.19, 0.06, sg * 0.08);
      r.stroke(ax, ay, az, tmp[0], tmp[1], tmp[2], 0.55, 0.12, 0.04, this.camX, this.camY, this.camZ);
    }
    // forked tongue: quick flicks, faster when it rears
    {
      const flicks = this.o.hero ? 26 : 17;
      const ph = (tt * flicks) / (TAU / W);
      const ev = Math.floor(ph), fr = ph - ev;
      const on = o.hero || h01(ev, o.seed) < 0.72;
      const duration = 0.62;
      let ext = 0;
      if (on && fr < duration) ext = Math.sin((Math.PI * fr) / duration);
      ext = (o.cold ? 0.64 + 0.36 * ext : Math.max(ext, 0)) * (1 - nk.strike);
      if (ext > 0.05) {
        const L = 0.43 * ext;
        let x0 = 0, y0 = 0, z0 = 0;
        Pt(0.33, -0.015, 0); x0 = tmp[0]; y0 = tmp[1]; z0 = tmp[2];
        let lx = x0, ly = y0, lz = z0;
        const wig = 400; // whole cycles per loop: about 6.7 per second
        for (let i = 1; i <= 4; i++) {
          const q = i / 4;
          Pt(0.33 + L * 0.7 * q, -0.015 - 0.02 * q + 0.025 * Math.sin(wig * W * tt + q * 3) * q, 0);
          r.stroke(lx, ly, lz, tmp[0], tmp[1], tmp[2], PAL.tongue[0], PAL.tongue[1], PAL.tongue[2], this.camX, this.camY, this.camZ);
          lx = tmp[0]; ly = tmp[1]; lz = tmp[2];
        }
        for (let sg = -1; sg <= 1; sg += 2) {
          Pt(0.33 + L, -0.047 + 0.035 * sg * Math.sin(wig * W * tt + 1), sg * 0.088 * ext);
          r.stroke(lx, ly, lz, tmp[0], tmp[1], tmp[2], 1, 0.54, 0.63, this.camX, this.camY, this.camZ);
        }
      }
    }
    // screen position of the head for the world
    if (this.proj(r, pos[0], pos[1], pos[2])) { this.info.hx = out[0] / CW; this.info.hy = out[1] / CH; }
  }

  /** The flame trail of the strike: puffs left where the head moved fast, rising and cooling. */
  private trail = new Float64Array(TRAIL_N * 3 + 3);
  private drawTrail(r: Raster, tt: number) {
    const o = this.o;
    this.info.fire = 0;
    const tS = o.tStrike;
    if (tt < tS - 0.2 || tt > tS + TRAIL_N * TRAIL_DT + 0.6) return;
    const tr = this.trail;
    for (let i = 0; i <= TRAIL_N; i++) this.headAt(tt - i * TRAIL_DT, tr, i * 3);
    const out = r.out;
    let wsum = 0, fxs = 0, fys = 0;
    for (let i = 0; i < TRAIL_N; i++) {
      const age = i * TRAIL_DT;
      const dx = tr[i * 3] - tr[i * 3 + 3], dy = tr[i * 3 + 1] - tr[i * 3 + 4], dz = tr[i * 3 + 2] - tr[i * 3 + 5];
      const v = Math.hypot(dx, dy, dz) / TRAIL_DT;
      const emit = clamp((v - 0.6) / 2.5, 0, 1);
      if (emit <= 0.02) continue;
      const life = 1 - age / (TRAIL_N * TRAIL_DT);
      const cx = tr[i * 3] - dx * 0.4, cy = tr[i * 3 + 1] + 0.1 * age * age + 0.12 * age, cz = tr[i * 3 + 2];
      const R = (0.05 + 0.32 * age) * o.scale * (0.6 + 0.4 * emit);
      const n = clamp(Math.ceil((R / o.cellWorld) * (R / o.cellWorld) * 2.4), 4, 500);
      const cyc = Math.floor((tt - age) / TRAIL_DT); // the puff keeps its own scatter as it ages
      for (let p = 0; p < n; p++) {
        const ang = h01(cyc * 131 + p, 3) * TAU, rad = Math.sqrt(h01(cyc * 131 + p, 9));
        const qx = Math.cos(ang) * rad, qy = Math.sin(ang) * rad;
        const turb = noise(qx * 2.2 + cyc * 1.7, qy * 2.2 + age * 3.1);
        const heat = clamp((1 - rad * rad) * life * emit * (0.6 + 0.8 * turb), 0, 1);
        if (heat < 0.1) continue;
        if (!this.proj(r, cx + qx * R * 1.2, cy + qy * R + age * age * 0.4 * qy * qy, cz)) continue;
        const gl = heat > 0.72 ? rampGlyph(0.75 + 0.25 * heat) : heat > 0.5 ? GL.hash : heat > 0.32 ? GL.star : heat > 0.2 ? GL.plus : GL.colon;
        r.put(out[0], out[1], out[2] + 0.05, gl, 1.0, clamp(0.2 + 0.85 * heat, 0, 1), clamp(-0.25 + 1.0 * heat * heat, 0, 1));
      }
      if (this.proj(r, cx, cy, cz)) { const w = emit * life; wsum += w; fxs += (out[0] / CW) * w; fys += (out[1] / CH) * w; }
    }
    if (wsum > 0) { this.info.fire = clamp(wsum / 6, 0, 1); this.info.fx = fxs / wsum; this.info.fy = fys / wsum; }
  }
}
