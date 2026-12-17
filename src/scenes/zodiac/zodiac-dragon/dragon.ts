// Original scene for this project (not derived from any other work).
// The earth dragon: a stocky, four-legged dragon that walks a winding path between boulders. Its
// spine follows the path (each body point passes through the same curve), the legs plant their
// feet on the ground with a walking gait tied to the distance travelled, the back carries stone
// plates and a ridge of crystal spines, the neck a mane of grass with roots hanging from the jaw,
// and the broad head wears branching antlers. Once per loop it rears up and slams the ground.
import { Raster, CW as CW_, CH as CH_, lineGlyph as lineGlyph_ } from '../../dragon/raster.js';
import { TAU as TAU_, clamp as clamp_ } from '../../kit/math.js';
import { W as W_, LOOP as LOOP_, PAL as PAL_, KEY as KEY_, BOUNCE as BOUNCE_, VIEW as VIEW_, HALF as HALF_, GL as GL_, rampGlyph as rampGlyph_, noise as noise_, h01 as h01_, sstep as sstep_, frac as frac_ } from './common.js';

// local copies: module exports are getters under some loaders, too slow for the inner loops
const CW = CW_, CH = CH_, lineGlyph = lineGlyph_, TAU = TAU_, clamp = clamp_;
const W = W_, LOOP = LOOP_, PAL = PAL_, GL = GL_;
const rampGlyph = rampGlyph_, noise = noise_, h01 = h01_, sstep = sstep_, frac = frac_;
const [KX, KY, KZ] = KEY_;
const [BX, BY, BZ] = BOUNCE_;
const [VX, VY, VZ] = VIEW_;
const [HX, HY, HZ] = HALF_;

export interface DragonOptions {
  hero: boolean;
  scale: number;
  cx: number; cz: number; hw: number; dz: number;
  gy: number;
  len: number;
  laps: number;
  tSlam: number; // loop time of the slam (hero only)
  phase: number;
  cellWorld: number;
  seed: number;
}

const NS = 4096;
const TINES = [[-0.12, 0.26, 0.13, -0.02, 0.4, 0.18], [-0.24, 0.38, 0.19, -0.18, 0.55, 0.25], [-0.36, 0.44, 0.22, -0.4, 0.6, 0.29]];

export class EarthDragon {
  private px = new Float64Array(NS);
  private pz = new Float64Array(NS);
  P = 0;
  private stride = 1;
  private K: number;
  private ds: number;
  private pos: Float64Array; private T: Float64Array; private N: Float64Array; private B: Float64Array; private rad: Float64Array;
  private o: DragonOptions;
  private s0 = 0;
  private tmp = new Float64Array(12);
  private leg = new Float64Array(12);
  camX = 0; camY = 0; camZ = 0;
  /** state of the memorable moment for the world */
  env = { rear: 0, crouch: 0, hx: 0, hy: 0 };
  /** where the slam lands (world x, z) */
  slamX = 0; slamZ = 0;
  private rear = 0; private crouch = 0;

  constructor(o: DragonOptions) {
    this.o = o;
    this.buildPath();
    this.ds = Math.max(0.012, o.cellWorld * 0.42);
    this.K = Math.ceil(o.len / this.ds) + 1;
    const K = this.K;
    this.pos = new Float64Array(K * 3); this.T = new Float64Array(K * 3); this.N = new Float64Array(K * 3); this.B = new Float64Array(K * 3);
    this.rad = new Float64Array(K);
    for (let k = 0; k < K; k++) this.rad[k] = this.radius((k * this.ds) / o.len) * o.scale;
    // a whole number of strides per lap keeps the footprints periodic
    const st0 = 0.95 * o.scale;
    this.stride = this.P / Math.max(4, Math.round(this.P / st0));
    if (o.hero) {
      // the slam happens at the front of the route (nearest the camera), a little left of centre
      this.s0 = -0.4 * o.scale + 0.2 * o.len - o.laps * this.P * (o.tSlam / LOOP);
      const sh = this.sHead(o.tSlam);
      this.pathAt(sh - 0.05 * o.len, this.tmp, 0);
      this.pathAt(sh - 0.05 * o.len - 0.2, this.tmp, 2);
      const fx = this.tmp[0] - this.tmp[2], fz = this.tmp[1] - this.tmp[3], fl = Math.hypot(fx, fz) || 1;
      this.slamX = this.tmp[0] + (fx / fl) * 0.15 * o.scale; this.slamZ = this.tmp[1] + (fz / fl) * 0.15 * o.scale;
    } else this.s0 = o.phase * this.P;
  }

  /** Body radius along the body, u = 0 at the head: a thick neck, deep chest, heavy hips, long tail. */
  private radius(u: number): number {
    const neck = 0.12 + 0.08 * sstep(0.0, 0.18, u);
    const trunk = 0.215 * Math.exp(-Math.pow((u - 0.32) / 0.24, 2));
    const r = Math.max(u < 0.3 ? neck : 0, trunk, 0.2 * (1 - sstep(0.4, 1.0, u)) + 0.018);
    return r;
  }

  private buildPath() {
    const o = this.o;
    const N0 = 8192;
    const ex = new Float64Array(N0 + 1), ez = new Float64Array(N0 + 1), cum = new Float64Array(N0 + 1);
    for (let i = 0; i <= N0; i++) {
      const th = (i / N0) * TAU;
      ex[i] = o.cx + o.hw * Math.sin(th);
      ez[i] = o.cz - o.dz * Math.cos(th);
      if (i) cum[i] = cum[i - 1] + Math.hypot(ex[i] - ex[i - 1], ez[i] - ez[i - 1]);
    }
    const Pe = cum[N0];
    const nW = Math.max(2, Math.round(Pe / (2.6 * o.scale)));
    const lam = Pe / nW;
    const A = 0.28 * o.scale;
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
  }

  pathAt(s: number, out: Float64Array, o = 0) {
    const P = this.P;
    let u = (s / P) % 1; if (u < 0) u += 1;
    const fi = u * NS;
    const i = Math.floor(fi) % NS, f = fi - Math.floor(fi), i1 = (i + 1) % NS;
    out[o] = this.px[i] + (this.px[i1] - this.px[i]) * f;
    out[o + 1] = this.pz[i] + (this.pz[i1] - this.pz[i]) * f;
  }

  /** Distance the head has walked at loop time tt. The dragon slows to a halt for the slam. */
  sHead(tt: number): number {
    const o = this.o;
    if (!o.hero) return this.s0 + o.laps * this.P * (tt / LOOP);
    const a = 0.75;
    return this.s0 + o.laps * this.P * (tt / LOOP + (a / TAU) * Math.sin(W * tt - (W * o.tSlam - Math.PI)));
  }

  /** Envelopes of the slam at loop time tt: rear (front lifted) and crouch (just after impact). */
  private envAt(tt: number) {
    const o = this.o;
    if (!o.hero) { this.rear = 0; this.crouch = 0; return; }
    const tS = o.tSlam;
    const up = sstep(tS - 4.5, tS - 0.5, tt);
    const x = clamp((tt - tS + 0.25) / 0.25, 0, 1); // the drop: fast, accelerating
    const drop = x * x;
    this.rear = up * (1 - drop);
    this.crouch = drop * (1 - sstep(tS + 0.3, tS + 2.6, tt));
  }

  /** Height of the spine above the ground at body position m (front lifts for the rear). */
  private bodyY(m: number, tt: number): number {
    const o = this.o, S = o.scale, u = m / o.len;
    const H0 = 0.64 * S;
    let y = o.gy + H0 * (1 - 0.7 * sstep(0.5, 1.0, u)) + 0.05 * S;
    // a slow wave runs down the back: the body coils up and down as it walks
    y += 0.07 * S * Math.sin(TAU * (m / (1.9 * S)) - 6 * W * tt) * sstep(0.1, 0.4, u);
    // The lifted tail tip stays visible past the rear legs when the body turns away.
    const tail = sstep(0.57, 1, u);
    y += S * tail * (0.43 + 0.13 * Math.sin(3 * W * tt - 4 * u));
    // the neck rises to carry the head high
    const nk = 1 - u / 0.16;
    if (nk > 0) y += (0.28 + 0.10 * this.rear) * S * nk * nk;
    // rearing lifts the chest, the crouch presses it down
    const ch = 1 - u / 0.42;
    if (ch > 0) y += (0.7 * this.rear - 0.2 * this.crouch) * S * ch * ch;
    return y;
  }

  private spine(tt: number) {
    const o = this.o, K = this.K, ds = this.ds;
    const { pos, T, N, B } = this;
    this.envAt(tt);
    const sh = this.sHead(tt);
    const tmp = this.tmp;
    const tailRoot = 0.55 * o.len;
    this.pathAt(sh - tailRoot, tmp, 2);
    this.pathAt(sh - tailRoot - 0.15 * o.scale, tmp, 4);
    const tx = (tmp[4] - tmp[2]) / (0.15 * o.scale);
    const tailBound = Math.abs(o.hw) + 0.54 * o.scale;
    const tailRoom = Math.max(0.1, tailBound - Math.abs(tmp[2] - o.cx));
    for (let k = 0; k < K; k++) {
      const m = k * ds;
      // the rearing front leans back over the hips
      const lean = this.rear * 0.45 * o.scale * Math.max(0, 1 - m / (0.4 * o.len));
      this.pathAt(sh - m - lean, tmp, 0);
      const tail = sstep(tailRoot, o.len, m);
      const follow = tail > 0 ? tmp[2] + tailRoom * Math.tanh(tx * (m - tailRoot) / tailRoom) : tmp[0];
      pos[k * 3] = tmp[0] + 0.92 * tail * (follow - tmp[0]); pos[k * 3 + 1] = this.bodyY(m, tt); pos[k * 3 + 2] = tmp[1];
    }
    for (let k = 0; k < K; k++) {
      const a = Math.max(0, k - 1) * 3, b = Math.min(K - 1, k + 1) * 3;
      const tx = pos[a] - pos[b], ty = pos[a + 1] - pos[b + 1], tz = pos[a + 2] - pos[b + 2];
      const l = Math.hypot(tx, ty, tz) || 1;
      T[k * 3] = tx / l; T[k * 3 + 1] = ty / l; T[k * 3 + 2] = tz / l;
    }
    // frames: back towards world up
    for (let k = 0; k < K; k++) {
      const fx = T[k * 3], fy = T[k * 3 + 1], fz = T[k * 3 + 2];
      let bx = -fx * fy, by = 1 - fy * fy, bz = -fz * fy;
      const l = Math.hypot(bx, by, bz) || 1; bx /= l; by /= l; bz /= l;
      B[k * 3] = bx; B[k * 3 + 1] = by; B[k * 3 + 2] = bz;
      N[k * 3] = fy * bz - fz * by; N[k * 3 + 1] = fz * bx - fx * bz; N[k * 3 + 2] = fx * by - fy * bx;
    }
  }

  private proj(r: Raster, x: number, y: number, z: number): number {
    return r.project(x, y, z, this.camX, this.camY, this.camZ);
  }

  private sh = { lum: 0, spec: 0, rim: 0, warm: 0 };
  private shade(nx: number, ny: number, nz: number, gloss: number) {
    const sh = this.sh;
    const d = nx * KX + ny * KY + nz * KZ;
    const v = nx * VX + ny * VY + nz * VZ;
    const rimv = 1 - Math.abs(v);
    sh.rim = rimv * rimv * rimv;
    sh.warm = Math.max(0, nx * BX + ny * BY + nz * BZ);
    const hd = Math.max(0, nx * HX + ny * HY + nz * HZ);
    let s = hd * hd; s *= s; s *= s; s *= s;
    sh.spec = s * gloss;
    sh.lum = 0.19 + 0.66 * Math.max(0, d) + 0.28 * sh.rim + 0.16 * sh.warm + 0.42 * sh.spec;
  }

  draw(r: Raster, tt: number, shadow: number) {
    this.spine(tt);
    this.drawBody(r, tt, shadow);
    this.drawLegs(r, tt, shadow);
    this.drawHead(r, tt, shadow);
    this.env.rear = this.rear; this.env.crouch = this.crouch;
  }

  /** Put a lit point with a plate colour; seams become hatch strokes. */
  private drawBody(r: Raster, tt: number, shadow: number) {
    const o = this.o, K = this.K, ds = this.ds, S = o.scale;
    const { pos, T, N, B, rad } = this;
    const cw = o.cellWorld * (CW / CH);
    const pl = Math.max(0.15 * S, 3.2 * o.cellWorld); // plate length along the body
    const out = r.out;
    const spineStep = Math.max(1, Math.round(Math.max(0.17 * S, 3.5 * o.cellWorld) / ds));
    const glintPh = (5 * tt) / LOOP; // glints run down the crystal ridge five times per loop
    for (let k = 0; k < K; k++) {
      const m = k * ds, u = m / o.len;
      const rr = rad[k];
      const rimAmount = (0.35 + 0.23 * sstep(0.55, 1, u)) * shadow;
      const M = clamp(Math.ceil((TAU * rr) / (cw * 0.62)), 8, 96);
      const ppx = pos[k * 3], ppy = pos[k * 3 + 1], ppz = pos[k * 3 + 2];
      const nxv = N[k * 3], nyv = N[k * 3 + 1], nzv = N[k * 3 + 2];
      const bxv = B[k * 3], byv = B[k * 3 + 1], bzv = B[k * 3 + 2];
      const txv = T[k * 3], tyv = T[k * 3 + 1], tzv = T[k * 3 + 2];
      const a = m / pl;
      const row = Math.floor(a), fa = a - row;
      const nAround = Math.max(5, Math.round((TAU * rr) / (pl * 1.1)));
      for (let j = 0; j < M; j++) {
        const th = (j / M) * TAU;
        const c = Math.cos(th), s = Math.sin(th);
        const nx = nxv * c + bxv * s, ny = nyv * c + byv * s, nz = nzv * c + bzv * s;
        if (nx * VX + ny * VY + nz * VZ < -0.3) continue;
        const x = ppx + nx * rr, y = ppy + ny * rr * (s < 0 ? 0.85 : 1), z = ppz + nz * rr;
        if (!this.proj(r, x, y, z)) continue;
        const sx = out[0], sy = out[1], sd = out[2];
        const belly = sstep(-0.3, -0.7, s);
        // stone plates: staggered like brickwork, each plate a little faceted
        const b = (th / TAU) * nAround + (row & 1 ? 0.5 : 0);
        const col = Math.floor(b), fb = b - col;
        const plateId = row * 131 + col * 7 + o.seed;
        const hv = h01(plateId, 3);
        const facet = (fa - 0.5) * 0.35 * (hv - 0.5) + (fb - 0.5) * 0.3 * (h01(plateId, 5) - 0.5);
        this.shade(nx + facet * txv, ny + facet * tyv, nz + facet * tzv, 0.4 + 0.5 * belly);
        const sh = this.sh;
        let lum = sh.lum * shadow;
        let cr: number, cg: number, cb: number;
        let glyph = -1;
        if (belly > 0.5) {
          cr = PAL.belly[0]; cg = PAL.belly[1]; cb = PAL.belly[2];
          if (fa < 0.16 && lum > 0.14) { glyph = GL.eq; cr *= 0.55; cg *= 0.45; cb *= 0.3; }
        } else {
          const t2 = hv;
          cr = PAL.plate[0] * (1 - t2) + PAL.plate2[0] * t2; cg = PAL.plate[1] * (1 - t2) + PAL.plate2[1] * t2; cb = PAL.plate[2] * (1 - t2) + PAL.plate2[2] * t2;
          // Follow the pale mineral edges into the taper; its flank stays in umber shadow.
          const dk = 0.25 * sstep(0.0, -0.4, s);
          cr = cr * (1 - dk) + PAL.deep[0] * dk; cg = cg * (1 - dk) + PAL.deep[1] * dk; cb = cb * (1 - dk) + PAL.deep[2] * dk;
          const ea = Math.min(fa, 1 - fa), eb = Math.min(fb, 1 - fb) * 1.1;
          lum *= 0.78 + 0.5 * Math.min(ea, eb);
          if (Math.min(ea, eb) < 0.09 && lum > 0.12) {
            // seam: along the ring (between rows) or along the body (between columns)
            let dx: number, dy: number, dz: number;
            if (ea < eb) { dx = -s * nxv + c * bxv; dy = -s * nyv + c * byv; dz = -s * nzv + c * bzv; }
            else { dx = txv; dy = tyv; dz = tzv; }
            this.proj(r, x + dx * 0.04, y + dy * 0.04, z + dz * 0.04);
            glyph = lineGlyph(out[0] - sx, out[1] - sy);
            cr = PAL.seam[0] * 2.2; cg = PAL.seam[1] * 2.2; cb = PAL.seam[2] * 2.2;
          }
        }
        const k2 = 0.34 + 0.95 * clamp(lum, 0, 1);
        const rim = sh.rim * rimAmount;
        cr = cr * k2 + rim + sh.spec * 0.8; cg = cg * k2 + rim * 0.7 + sh.spec * 0.75; cb = cb * k2 + rim * 0.35 + sh.spec * 0.6;
        r.put(sx, sy, sd, glyph >= 0 ? glyph : rampGlyph(clamp(lum, 0, 1)), cr, cg, cb);
      }
      // crystal spines along the back, from the shoulders to the tail
      if (k % spineStep === 0 && u > 0.12 && u < 0.92) this.crystal(r, k, m, u, rr, glintPh, shadow);
      // grass mane on the neck
      if (u < 0.2 && k % Math.max(1, (spineStep >> 1)) === 0) this.mane(r, tt, k, m, u, rr);
    }
    // the tail ends in a cluster of crystals
    const kT = K - 1;
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * TAU + 0.4;
      const len = (0.12 + 0.08 * h01(i, 9)) * S;
      const dx = -T[kT * 3] * 0.6 + (N[kT * 3] * Math.cos(ang) + B[kT * 3] * Math.sin(ang)) * 0.8;
      const dy = -T[kT * 3 + 1] * 0.6 + (N[kT * 3 + 1] * Math.cos(ang) + B[kT * 3 + 1] * Math.sin(ang)) * 0.8 + 0.3;
      const dz = -T[kT * 3 + 2] * 0.6 + (N[kT * 3 + 2] * Math.cos(ang) + B[kT * 3 + 2] * Math.sin(ang)) * 0.8;
      const bx = pos[kT * 3], by = pos[kT * 3 + 1], bz = pos[kT * 3 + 2];
      r.stroke(bx, by, bz, bx + dx * len, by + dy * len, bz + dz * len, PAL.crystal[0] * shadow, PAL.crystal[1] * shadow, PAL.crystal[2] * shadow, this.camX, this.camY, this.camZ);
      if (this.proj(r, bx + dx * len, by + dy * len, bz + dz * len)) {
        const tw = frac(glintPh * 2 + i * 0.2) < 0.12;
        r.put(out[0], out[1], out[2] - 0.01, tw ? GL.star : GL.plus, PAL.ice[0], PAL.ice[1], PAL.ice[2] * 0.9);
      }
    }
  }

  /** A crystal shard standing on the spine: a faceted prism drawn with strokes, a glint at the tip. */
  private crystal(r: Raster, k: number, m: number, u: number, rr: number, glintPh: number, shadow: number) {
    const o = this.o, S = o.scale;
    const { pos, T, N, B } = this;
    const out = r.out;
    const hv = h01(k * 13 + 7, o.seed);
    const len = S * (0.09 + 0.12 * Math.exp(-Math.pow((u - 0.32) / 0.22, 2)) + 0.04 * hv) * (1 - 0.5 * sstep(0.6, 0.92, u));
    const bx = pos[k * 3] + B[k * 3] * rr * 0.92, by = pos[k * 3 + 1] + B[k * 3 + 1] * rr * 0.92, bz = pos[k * 3 + 2] + B[k * 3 + 2] * rr * 0.92;
    // leaning back, a little to one side
    const side = (hv - 0.5) * 0.5;
    const dx = B[k * 3] - T[k * 3] * 0.35 + N[k * 3] * side, dy = B[k * 3 + 1] - T[k * 3 + 1] * 0.35 + N[k * 3 + 1] * side, dz = B[k * 3 + 2] - T[k * 3 + 2] * 0.35 + N[k * 3 + 2] * side;
    const tx = bx + dx * len, ty = by + dy * len, tz = bz + dz * len;
    const w = len * 0.45;
    const glint = Math.exp(-Math.pow((frac(glintPh - m / (0.8 * o.len)) - 0.5) * 9, 2));
    const k2 = (0.55 + 0.45 * glint) * shadow;
    // two faces: lit and shaded edges, then the core
    r.stroke(bx + N[k * 3] * w, by + N[k * 3 + 1] * w, bz + N[k * 3 + 2] * w, tx, ty, tz, PAL.crystal[0] * k2, PAL.crystal[1] * k2 * 0.85, PAL.crystal[2] * k2 * 0.6, this.camX, this.camY, this.camZ);
    r.stroke(bx - N[k * 3] * w, by - N[k * 3 + 1] * w, bz - N[k * 3 + 2] * w, tx, ty, tz, PAL.crystal[0] * k2 * 0.7, PAL.crystal[1] * k2 * 0.55, PAL.crystal[2] * k2 * 0.35, this.camX, this.camY, this.camZ);
    for (let e = -1; e <= 1; e += 2) {
      const ww = w * 0.5 * e;
      r.stroke(bx + N[k * 3] * ww, by + N[k * 3 + 1] * ww, bz + N[k * 3 + 2] * ww, tx, ty, tz, PAL.crystal[0] * k2 * 0.9, PAL.crystal[1] * k2 * 0.75, PAL.crystal[2] * k2 * 0.5, this.camX, this.camY, this.camZ);
    }
    const kc = clamp(0.75 + 0.5 * glint, 0, 1.2) * shadow;
    r.stroke(bx, by, bz, tx, ty, tz, PAL.ice[0] * kc, PAL.ice[1] * kc * 0.95, PAL.ice[2] * kc * 0.8, this.camX, this.camY, this.camZ);
    if (glint > 0.35 && this.proj(r, tx, ty, tz)) r.put(out[0], out[1], out[2] - 0.02, glint > 0.75 ? GL.star : GL.plus, 1, 0.98, 0.85);
  }

  /** Grass blades on the neck, swaying in the wind, and roots hanging from it. */
  private mane(r: Raster, tt: number, k: number, m: number, u: number, rr: number) {
    const o = this.o, S = o.scale;
    const { pos, T, N, B } = this;
    for (let i = -1; i <= 1; i++) {
      const hv = h01(k * 5 + i + 11, o.seed);
      const sideA = i * 0.75;
      const nxv = N[k * 3] * Math.sin(sideA) + B[k * 3] * Math.cos(sideA);
      const nyv = N[k * 3 + 1] * Math.sin(sideA) + B[k * 3 + 1] * Math.cos(sideA);
      const nzv = N[k * 3 + 2] * Math.sin(sideA) + B[k * 3 + 2] * Math.cos(sideA);
      let x = pos[k * 3] + nxv * rr, y = pos[k * 3 + 1] + nyv * rr, z = pos[k * 3 + 2] + nzv * rr;
      const len = S * (0.14 + 0.12 * hv) * (1 - 0.4 * u / 0.2);
      for (let sIdx = 1; sIdx <= 3; sIdx++) {
        const q = sIdx / 3;
        const sway = Math.sin(TAU * (3 * tt / LOOP * 4) - m * 6 + hv * 6) * 0.35 * q + Math.sin(TAU * 11 * tt / LOOP + hv * 9) * 0.12 * q;
        const nx = x + (nxv * 0.8 - T[k * 3] * (0.5 + 0.4 * q) + N[k * 3] * sway) * len / 3;
        const ny = y + (nyv * 0.8 - T[k * 3 + 1] * 0.5 + 0.25) * len / 3;
        const nz = z + (nzv * 0.8 - T[k * 3 + 2] * (0.5 + 0.4 * q) + N[k * 3 + 2] * sway) * len / 3;
        const g = 0.75 + 0.35 * q;
        r.stroke(x, y, z, nx, ny, nz, PAL.grass[0] * g, PAL.grass[1] * g, PAL.grass[2] * g, this.camX, this.camY, this.camZ);
        x = nx; y = ny; z = nz;
      }
    }
  }

  private drawLegs(r: Raster, tt: number, shadow: number) {
    const o = this.o, S = o.scale, K = this.K, ds = this.ds;
    const sh = this.sHead(tt);
    const st = this.stride;
    const tmp = this.tmp, L = this.leg;
    const { pos, N, rad, B } = this;
    for (let pair = 0; pair < 2; pair++) {
      const mAt = (pair === 0 ? 0.2 : 0.5) * o.len;
      const k = Math.min(K - 1, Math.round(mAt / ds));
      const l1 = (pair === 0 ? 0.4 : 0.44) * S, l2 = (pair === 0 ? 0.38 : 0.4) * S;
      for (let sg = -1; sg <= 1; sg += 2) {
        // walking gait: diagonal pairs move together, a quarter cycle apart
        const ph = pair === 0 ? (sg < 0 ? 0 : 0.5) : (sg < 0 ? 0.25 : 0.75);
        const sAttach = sh - mAt + 0.35 * st;
        const a = sAttach / st + ph;
        const kk = Math.floor(a), f = a - kk;
        const stance = 0.62;
        let sF: number, lift = 0;
        if (f < stance) sF = (kk - ph) * st;
        else { const q = (f - stance) / (1 - stance); const e = q * q * (3 - 2 * q); sF = (kk - ph + e) * st; lift = Math.sin(Math.PI * q) * 0.16 * S; }
        // the foot lies beside the path
        this.pathAt(sF, tmp, 0); this.pathAt(sF - 0.05, tmp, 2);
        let fx = tmp[0] - tmp[2], fz = tmp[1] - tmp[3];
        const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
        // side: same handedness as the body's N
        const nside = N[k * 3] * (-fz) + N[k * 3 + 2] * fx >= 0 ? 1 : -1;
        let footX = tmp[0] - fz * nside * sg * 0.3 * S, footY = o.gy + lift, footZ = tmp[1] + fx * nside * sg * 0.3 * S;
        const rr = rad[k];
        const hipX = pos[k * 3] + N[k * 3] * sg * rr * 0.75 - B[k * 3] * rr * 0.25;
        const hipY = pos[k * 3 + 1] + N[k * 3 + 1] * sg * rr * 0.75 - B[k * 3 + 1] * rr * 0.25;
        const hipZ = pos[k * 3 + 2] + N[k * 3 + 2] * sg * rr * 0.75 - B[k * 3 + 2] * rr * 0.25;
        if (pair === 0 && (this.rear > 0 || this.crouch > 0)) {
          // rearing: the front feet come off the ground and paw forward; the slam plants them hard
          const up = this.rear;
          const fwx = this.T[k * 3], fwz = this.T[k * 3 + 2];
          footX = footX * (1 - up) + (hipX + fwx * 0.35 * S) * up;
          footY = footY * (1 - up) + (hipY - 0.32 * S + 0.08 * S * Math.sin((TAU * 65 * tt) / LOOP)) * up;
          footZ = footZ * (1 - up) + (hipZ + fwz * 0.35 * S) * up;
        }
        // two-bone leg: the knee bends outwards and (front) back or (hind) forward
        let dx = footX - hipX, dy = footY - hipY, dz = footZ - hipZ;
        let d = Math.hypot(dx, dy, dz) || 1e-6;
        const dmax = (l1 + l2) * 0.995;
        if (d > dmax) { const kf = dmax / d; footX = hipX + dx * kf; footY = hipY + dy * kf; footZ = hipZ + dz * kf; dx *= kf; dy *= kf; dz *= kf; d = dmax; }
        const ux = dx / d, uy = dy / d, uz = dz / d;
        const aa = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
        const hh = Math.sqrt(Math.max(0, l1 * l1 - aa * aa));
        const fb = pair === 0 ? -1 : 1;
        let px2 = N[k * 3] * sg * 0.8 + this.T[k * 3] * fb * 0.6, py2 = N[k * 3 + 1] * sg * 0.8 + this.T[k * 3 + 1] * fb * 0.6, pz2 = N[k * 3 + 2] * sg * 0.8 + this.T[k * 3 + 2] * fb * 0.6;
        const pd = px2 * ux + py2 * uy + pz2 * uz;
        px2 -= ux * pd; py2 -= uy * pd; pz2 -= uz * pd;
        const pl = Math.hypot(px2, py2, pz2) || 1;
        const kx = hipX + ux * aa + (px2 / pl) * hh, ky = hipY + uy * aa + (py2 / pl) * hh, kz = hipZ + uz * aa + (pz2 / pl) * hh;
        L[0] = hipX; L[1] = hipY; L[2] = hipZ; L[3] = kx; L[4] = ky; L[5] = kz; L[6] = footX; L[7] = footY; L[8] = footZ;
        this.tube(r, L[0], L[1], L[2], L[3], L[4], L[5], rr * 0.7, 0.1 * S, PAL.plate, PAL.plate, shadow);
        this.tube(r, L[3], L[4], L[5], L[6], L[7] + 0.03 * S, L[8], 0.095 * S, 0.075 * S, PAL.plate, PAL.plate2, shadow);
        // a heavy foot with stone claws
        for (let c = -1; c <= 1; c++) {
          const fwx = this.T[k * 3] + N[k * 3] * c * 0.45, fwz = this.T[k * 3 + 2] + N[k * 3 + 2] * c * 0.45;
          r.stroke(footX, footY + 0.03 * S, footZ, footX + fwx * 0.12 * S, footY - 0.005, footZ + fwz * 0.12 * S, PAL.horn[0] * shadow, PAL.horn[1] * shadow, PAL.horn[2] * shadow, this.camX, this.camY, this.camZ);
        }
        // roots growing down the back of the leg
        r.stroke(kx, ky, kz, kx - this.T[k * 3] * 0.08 * S * fb, ky - 0.12 * S, kz - this.T[k * 3 + 2] * 0.08 * S * fb, PAL.root[0], PAL.root[1], PAL.root[2], this.camX, this.camY, this.camZ);
      }
    }
  }

  /** A lit cylinder between two points with colours from ca to cb. */
  private tube(r: Raster, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number, ca: number[], cb: number[], shadow: number) {
    let dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz) || 1e-6;
    dx /= len; dy /= len; dz /= len;
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(dy) > 0.9) { ux = 1; uy = 0; }
    let sx = dy * uz - dz * uy, sy = dz * ux - dx * uz, sz = dx * uy - dy * ux;
    const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const tx = dy * sz - dz * sy, ty = dz * sx - dx * sz, tz = dx * sy - dy * sx;
    const cw = this.o.cellWorld;
    const steps = Math.max(2, Math.ceil(len / (cw * 0.45)));
    const M = clamp(Math.ceil((TAU * Math.max(r0, r1)) / (cw * (CW / CH) * 0.62)), 6, 48);
    const out = r.out;
    for (let i = 0; i <= steps; i++) {
      const q = i / steps;
      const rr = r0 + (r1 - r0) * q;
      const px = x0 + dx * len * q, py = y0 + dy * len * q, pz = z0 + dz * len * q;
      for (let m = 0; m < M; m++) {
        const th = (m / M) * TAU;
        const c = Math.cos(th), s = Math.sin(th);
        const nx = c * sx + s * tx, ny = c * sy + s * ty, nz = c * sz + s * tz;
        if (nx * VX + ny * VY + nz * VZ < -0.3) continue;
        if (!this.proj(r, px + nx * rr, py + ny * rr, pz + nz * rr)) continue;
        this.shade(nx, ny, nz, 0.3);
        const sh = this.sh;
        const lum = sh.lum * shadow;
        const band = frac((q * len) / (0.07 * this.o.scale)) < 0.2 && lum > 0.15;
        const k2 = (0.3 + 0.85 * clamp(lum, 0, 1)) * (band ? 0.55 : 1);
        r.put(out[0], out[1], out[2], band ? GL.dash : rampGlyph(clamp(lum, 0, 1)), (ca[0] * (1 - q) + cb[0] * q) * k2 + sh.rim * 0.3, (ca[1] * (1 - q) + cb[1] * q) * k2 + sh.rim * 0.2, (ca[2] * (1 - q) + cb[2] * q) * k2 + sh.rim * 0.1);
      }
    }
  }

  private drawHead(r: Raster, tt: number, shadow: number) {
    const o = this.o, S = o.scale;
    const { pos, T } = this;
    const out = r.out, tmp = this.tmp;
    // head frame: forward along the neck, turned a little towards the viewer, pitched by the rear
    let fx = T[0], fz = T[2];
    const hl = Math.hypot(fx, fz) || 1; fx /= hl; fz /= hl;
    // the head looks around: a lagging turn towards the camera and back
    const look = (o.hero ? 0.34 : 0.12) + 0.22 * Math.sin(2 * W * tt + 0.7) + 0.1 * this.rear;
    fz -= look; const l2 = Math.hypot(fx, fz) || 1; fx /= l2; fz /= l2;
    const pitch = -0.12 + 0.28 * this.rear - 0.25 * this.crouch + 0.05 * Math.sin(TAU * this.sHead(tt) / this.stride * 2);
    const pc = Math.cos(pitch), ps = Math.sin(pitch);
    const Fx = fx * pc, Fy = ps, Fz = fz * pc;
    const Ux = -fx * ps, Uy = pc, Uz = -fz * ps;
    const Sx = Uy * Fz - Uz * Fy, Sy = Uz * Fx - Ux * Fz, Sz = Ux * Fy - Uy * Fx;
    const HS = S * 1.12;
    const ox = pos[0], oy = pos[1] + 0.02 * S, oz = pos[2];
    const P = (f: number, u: number, s: number) => {
      tmp[0] = ox + (Fx * f + Ux * u + Sx * s) * HS; tmp[1] = oy + (Fy * f + Uy * u + Sy * s) * HS; tmp[2] = oz + (Fz * f + Uz * u + Sz * s) * HS;
    };
    const cw = o.cellWorld * (CW / CH);
    const jaw = 0.23 + 0.42 * this.rear * (0.6 + 0.4 * Math.sin((TAU * 94 * tt) / LOOP)) + 0.38 * this.crouch;
    // skull and blunt snout: a boxy body of rings, f from -0.12 to 0.42
    const rings = Math.max(6, Math.ceil((0.55 * HS) / (o.cellWorld * 0.4)));
    for (let i = 0; i <= rings; i++) {
      const q = i / rings;
      const f = -0.12 + 0.54 * q;
      const hh = 0.13 * (1 - 0.45 * sstep(0.35, 1, q)) + 0.02 * Math.exp(-Math.pow((q - 0.3) / 0.12, 2));
      const ww = 0.14 * (1 - 0.35 * sstep(0.3, 1, q));
      const M = clamp(Math.ceil((TAU * Math.max(ww, hh) * HS) / (cw * 0.6)), 8, 72);
      for (let j = 0; j < M; j++) {
        const th = (j / M) * TAU;
        const c = Math.cos(th), s = Math.sin(th);
        if (s < -0.35) continue;
        // boxy section: push towards the corners
        const bc = Math.sign(c) * Math.pow(Math.abs(c), 0.6), bs = Math.sign(s) * Math.pow(Math.abs(s), 0.6);
        P(f, hh * bs, ww * bc);
        let nx = Sx * c * hh + Ux * s * ww, ny = Sy * c * hh + Uy * s * ww, nz = Sz * c * hh + Uz * s * ww;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        if (nx * VX + ny * VY + nz * VZ < -0.35) continue;
        if (!this.proj(r, tmp[0], tmp[1], tmp[2])) continue;
        this.shade(nx, ny, nz, 0.6);
        const sh = this.sh;
        let lum = sh.lum * shadow;
        let cr = PAL.plate[0], cg = PAL.plate[1], cb = PAL.plate[2];
        let glyph = -1;
        const pf = frac(q * 5);
        if (s > 0.4 && pf < 0.17 && i > 0) { glyph = GL.dash; cr = PAL.seam[0] * 2.4; cg = PAL.seam[1] * 2.4; cb = PAL.seam[2] * 2.4; }
        else if (s < 0.1) { cr = PAL.belly[0]; cg = PAL.belly[1]; cb = PAL.belly[2]; lum *= 0.9; }
        const k2 = 0.3 + 0.85 * clamp(lum, 0, 1);
        r.put(out[0], out[1], out[2], glyph >= 0 ? glyph : rampGlyph(clamp(lum, 0, 1)), cr * k2 + sh.rim * 0.35 + sh.spec * 0.7, cg * k2 + sh.rim * 0.25 + sh.spec * 0.65, cb * k2 + sh.rim * 0.1 + sh.spec * 0.5);
      }
    }
    // lower jaw
    {
      const steps = Math.max(5, Math.ceil((0.45 * HS) / (o.cellWorld * 0.42)));
      const cj = Math.cos(jaw), sj = Math.sin(jaw);
      for (let i = 0; i <= steps; i++) {
        const q = i / steps;
        const jf = -0.06 + cj * 0.44 * q, ju = -0.05 - sj * 0.44 * q;
        const ww = 0.12 * (1 - 0.35 * q), hh = 0.04;
        const M = clamp(Math.ceil((TAU * ww * HS) / (cw * 0.6)), 6, 48);
        for (let j = 0; j < M; j++) {
          const th = (j / M) * TAU;
          const c = Math.cos(th), s = Math.sin(th);
          P(jf, ju + hh * s, ww * c);
          const nx = Sx * c + Ux * s, ny = Sy * c + Uy * s, nz = Sz * c + Uz * s;
          if (nx * VX + ny * VY + nz * VZ < -0.35) continue;
          if (!this.proj(r, tmp[0], tmp[1], tmp[2])) continue;
          this.shade(nx, ny, nz, 0.3);
          const sh = this.sh;
          const lum = sh.lum * shadow;
          const inside = s > 0.5 && jaw > 0.3;
          const base = inside ? PAL.clay : PAL.belly;
          const k2 = 0.3 + 0.8 * clamp(lum, 0, 1);
          r.put(out[0], out[1], out[2], rampGlyph(clamp(inside ? 0.45 : lum, 0, 1)), base[0] * k2 * (inside ? 0.7 : 1), base[1] * k2 * (inside ? 0.4 : 1), base[2] * k2 * (inside ? 0.3 : 1));
        }
      }
      // stone teeth
      for (let i = 1; i <= 4; i++) {
        for (let sg = -1; sg <= 1; sg += 2) {
          const q = 0.25 + 0.17 * i;
          P(-0.06 + 0.44 * q, -0.03, sg * 0.09 * (1 - 0.3 * q)); const ax = tmp[0], ay = tmp[1], az = tmp[2];
          P(-0.08 + 0.44 * q, i === 4 ? -0.145 : -0.085, sg * 0.085 * (1 - 0.3 * q));
          r.stroke(ax, ay, az, tmp[0], tmp[1], tmp[2], 0.98, 0.92, 0.78, this.camX, this.camY, this.camZ);
        }
      }
    }
    // eyes: glowing amber under heavy brows
    for (let sg = -1; sg <= 1; sg += 2) {
      P(0.08, 0.1, sg * 0.12);
      if (this.proj(r, tmp[0], tmp[1], tmp[2])) {
        const gl = 0.85 + 0.15 * Math.sin(9 * W * tt + sg);
        r.put(out[0], out[1], out[2] - 0.05, GL.at, PAL.eye[0], PAL.eye[1] * gl, PAL.eye[2] * gl);
      }
      P(0.0, 0.15, sg * 0.13); const ax = tmp[0], ay = tmp[1], az = tmp[2];
      P(0.16, 0.13, sg * 0.12);
      r.stroke(ax, ay, az, tmp[0], tmp[1], tmp[2], PAL.deep[0] * 2, PAL.deep[1] * 2, PAL.deep[2] * 2, this.camX, this.camY, this.camZ);
    }
    // antlers: two branching stag-like antlers sweeping up and back
    for (let sg = -1; sg <= 1; sg += 2) {
      const pts = this.leg;
      P(-0.06, 0.13, sg * 0.08); pts[0] = tmp[0]; pts[1] = tmp[1]; pts[2] = tmp[2];
      P(-0.13, 0.28, sg * 0.14); pts[3] = tmp[0]; pts[4] = tmp[1]; pts[5] = tmp[2];
      P(-0.26, 0.4, sg * 0.2); pts[6] = tmp[0]; pts[7] = tmp[1]; pts[8] = tmp[2];
      P(-0.42, 0.46, sg * 0.24); pts[9] = tmp[0]; pts[10] = tmp[1]; pts[11] = tmp[2];
      for (let i = 0; i < 3; i++) this.tube(r, pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], pts[i * 3 + 3], pts[i * 3 + 4], pts[i * 3 + 5], (0.045 - 0.011 * i) * S, (0.045 - 0.011 * (i + 1)) * S, PAL.horn, PAL.horn, shadow);
      // tines
      for (const tn of TINES) {
        P(tn[0], tn[1], sg * tn[2]); const ax = tmp[0], ay = tmp[1], az = tmp[2];
        P(tn[3], tn[4], sg * tn[5]);
        r.stroke(ax, ay, az, tmp[0], tmp[1], tmp[2], PAL.horn[0] * shadow, PAL.horn[1] * shadow, PAL.horn[2] * shadow, this.camX, this.camY, this.camZ);
      }
    }
    // Long roots sweep out from both sides of the muzzle before trailing in the wind.
    const breath = Math.sin(W * 11 * tt);
    for (const side of [-1, 1]) {
      P(0.38, 0.02, side * 0.13);
      let x = tmp[0], y = tmp[1], z = tmp[2];
      for (let i = 1; i <= 8; i++) {
        const q = i / 8;
        P(0.38 + 0.44 * Math.sin(q * Math.PI) - 0.39 * q * q, 0.02 + 0.20 * Math.sin(q * Math.PI) - 0.15 * q + 0.05 * q * breath, side * (0.13 + 0.58 * q));
        const glow = (1 - 0.4 * q) * shadow;
        r.stroke(x, y, z, tmp[0], tmp[1], tmp[2], 0.96 * glow, 0.82 * glow, 0.62 * glow, this.camX, this.camY, this.camZ);
        x = tmp[0]; y = tmp[1]; z = tmp[2];
      }
    }
    // Beard of roots hangs from the jaw and swings with the stride.
    for (let i = 0; i < 5; i++) {
      const s0 = (i - 2) * 0.04;
      P(0.1 + 0.05 * i, -0.08, s0); let lx = tmp[0], ly = tmp[1], lz = tmp[2];
      for (let q = 1; q <= 4; q++) {
        const sw = 0.04 * Math.sin(TAU * (this.sHead(tt) / this.stride) + i + q * 0.6) * q;
        P(0.1 + 0.05 * i - 0.05 * q, -0.08 - 0.07 * q, s0 + sw);
        r.stroke(lx, ly, lz, tmp[0], tmp[1], tmp[2], PAL.root[0] * (1.2 - 0.1 * q), PAL.root[1] * (1.2 - 0.1 * q), PAL.root[2], this.camX, this.camY, this.camZ);
        lx = tmp[0]; ly = tmp[1]; lz = tmp[2];
      }
    }
    // nostrils puffing dust
    for (let sg = -1; sg <= 1; sg += 2) { P(0.42, 0.05, sg * 0.04); if (this.proj(r, tmp[0], tmp[1], tmp[2])) r.put(out[0], out[1], out[2] - 0.03, GL.o, 0.15, 0.08, 0.04); }
    if (this.proj(r, pos[0], pos[1], pos[2])) { this.env.hx = out[0] / CW; this.env.hy = out[1] / CH; }
  }
}
