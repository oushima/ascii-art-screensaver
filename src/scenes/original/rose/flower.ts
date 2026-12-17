// Original scene for this project (not derived from any other work).
// One rose: a bloom of cupped petals laid out on a golden-angle spiral, sepals, a curved stem with
// thorns and leaves. Everything is splatted as lit points into the shared camera's depth buffer.
import { CW, CH } from '../../dragon/raster.js';
import { TAU, clamp, glyphId } from '../../kit/math.js';
import { Cam, GL, lineGlyph, rampGlyph, h2 } from './cam.js';

const GOLDEN = TAU * (1 - 1 / 1.6180339887);

/** Key light (towards the light), rim light from behind, set per frame. */
export const RL = { x: -0.5, y: 0.7, z: -0.5, bx: 0.6, by: 0.45, bz: 0.66 };
export function setRoseLight(x: number, y: number, z: number) {
  const l = Math.hypot(x, y, z);
  RL.x = x / l; RL.y = y / l; RL.z = z / l;
}

export const RC = { r: 0, g: 0, b: 0, lum: 0 };

/** Crimson: near-black wine -> crimson -> warm rose -> pale gold highlight. */
function crimson(l: number) {
  if (l < 0.35) { const k = l / 0.35; RC.r = 0.16 + 0.62 * k; RC.g = 0.0 + 0.02 * k; RC.b = 0.03 + 0.07 * k; }
  else if (l < 0.75) { const k = (l - 0.35) / 0.4; RC.r = 0.78 + 0.22 * k; RC.g = 0.02 + 0.16 * k; RC.b = 0.1 + 0.08 * k; }
  else { const k = clamp((l - 0.75) / 0.45, 0, 1); RC.r = 1; RC.g = 0.16 + 0.26 * k * k; RC.b = 0.16 + 0.14 * k * k; }
}
function leafGreen(l: number) {
  if (l < 0.45) { const k = l / 0.45; RC.r = 0.02 + 0.08 * k; RC.g = 0.1 + 0.33 * k; RC.b = 0.04 + 0.1 * k; }
  else { const k = clamp((l - 0.45) / 0.6, 0, 1); RC.r = 0.1 + 0.45 * k; RC.g = 0.43 + 0.45 * k; RC.b = 0.14 + 0.12 * k; }
}

export interface RoseOpts {
  x: number; z: number; // where the bloom stands
  headY: number; // height of the bloom's base
  scale: number;
  rootY: number; // the stem goes down to here (off screen)
  phase: number; // bloom and sway phase (radians)
  seed: number;
  petals: number;
  hero: boolean;
  swayK?: number; // breeze strength (narrow canvases sway less)
}

const MAXP = 40;
/** Which petal covers each cell (0: none). The scene owns and clears it; outlines are drawn from it. */
export const PID: { buf: Uint8Array } = { buf: new Uint8Array(0) };

export class Rose {
  readonly o: RoseOpts;
  // per petal constants
  private phi = new Float64Array(MAXP);
  private len = new Float64Array(MAXP);
  private wid = new Float64Array(MAXP);
  private a0 = new Float64Array(MAXP); private a1 = new Float64Array(MAXP);
  private c0 = new Float64Array(MAXP); private c1 = new Float64Array(MAXP);
  private base = new Float64Array(MAXP); private drop = new Float64Array(MAXP);
  private lag = new Float64Array(MAXP);
  private spiral = new Float64Array(MAXP);
  private tone = new Float64Array(MAXP);
  /** Petal ids written into PID start here (one block of MAXP per rose). */
  idBase = 0;
  // per frame: head frame and the bloom's state
  hx = 0; hy = 0; hz = 0; // head centre (base of the petals)
  private ux = 0; private uy = 1; private uz = 0; // head up
  private xx = 1; private xy = 0; private xz = 0; // head right
  private zx = 0; private zy = 0; private zz = 1; // head forward
  bloom = 0.5;
  private sway = 0; private swayZ = 0;
  // stem curve control points (quadratic)
  private p0 = new Float64Array(3); private p1 = new Float64Array(3); private p2 = new Float64Array(3);
  private leafU: number[] = [];
  private thornU: number[] = [];
  /** Dew drops: petal index, s, w. */
  private dew: number[] = [];
  private t = 0; private W = 0;

  constructor(o: RoseOpts) {
    this.o = o;
    const n = Math.min(MAXP, o.petals);
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1); // 0 the innermost, 1 the outermost
      this.phi[i] = i * GOLDEN + h2(o.seed, i) * 0.2;
      this.len[i] = o.scale * (0.52 + 0.48 * k) * (0.94 + 0.12 * h2(i, o.seed + 3));
      this.wid[i] = 0.42 + 0.2 * k;
      this.a0[i] = 0.04 + 0.36 * Math.pow(k, 1.5); // pitch from the axis when the bloom is closed
      this.a1[i] = 0.1 + 0.55 * Math.pow(k, 1.2); // and when it is open
      this.c0[i] = -0.5 * (1 - k) + 0.8 * Math.pow(k, 2.5); // curl over the length: inner petals fold in, outer tips turn out
      this.c1[i] = -0.3 * (1 - k) + 1.25 * Math.pow(k, 2.5);
      this.base[i] = o.scale * (0.03 + 0.1 * k);
      this.drop[i] = o.scale * 0.32 * k;
      this.lag[i] = (1 - k) * 0.35; // inner petals open later
      this.spiral[i] = 0.3 * (1 - k) + 0.1 * k;
      this.tone[i] = (i & 1 ? 0.88 : 1.1) * (0.92 + 0.16 * h2(i + 3, o.seed + 77)); // neighbours differ in tone
      const jt = h2(i + 17, o.seed + 5) * 2 - 1;
      this.a0[i] += 0.12 * jt; this.a1[i] += 0.12 * jt;
      this.len[i] *= 1 + 0.12 * (h2(i + 29, o.seed + 1) * 2 - 1);
    }
    this.leafU = o.hero ? [0.34, 0.58, 0.8] : [0.45, 0.72];
    this.thornU = [0.2, 0.27, 0.42, 0.5, 0.63, 0.7, 0.86];
    if (o.hero) {
      for (let d = 0; d < 9; d++) {
        const pi = n - 1 - Math.floor(h2(d, o.seed + 41) * Math.min(14, n));
        this.dew.push(pi, 0.45 + 0.45 * h2(d + 7, o.seed), (h2(d, o.seed + 9) * 2 - 1) * 0.6);
      }
    }
  }

  /** Lay out the plant for time t. */
  frame(t: number, W: number) {
    this.t = t; this.W = W;
    const o = this.o, ph = o.phase;
    // breeze: a slow lean plus gusts; the head lags the stem a little (follow-through)
    const lean = 0.16 * Math.sin(W * t + ph) + 0.07 * Math.sin(3 * W * t + 1.3 + ph) + 0.035 * Math.sin(7 * W * t + ph * 2);
    const lag = 0.16 * Math.sin(W * t + ph - 0.5) + 0.07 * Math.sin(3 * W * t + 0.8 + ph) + 0.05 * Math.sin(8 * W * t + 0.3 + ph);
    const sk = o.swayK ?? 1;
    this.sway = lean * sk;
    this.swayZ = 0.08 * Math.sin(2 * W * t + 0.7 + ph);
    const s = o.scale;
    // bloom: opens and closes once a loop, with a held, nearly open phase
    const b = 0.5 - 0.5 * Math.cos(W * t + ph);
    this.bloom = 0.4 + 0.6 * b * b * (3 - 2 * b); // never fully shut, so the centre always shows
    this.p0[0] = o.x + 0.1 * s; this.p0[1] = o.rootY; this.p0[2] = o.z + 0.1;
    this.p2[0] = o.x + lean * sk * s * 1.1; this.p2[1] = o.headY + s * (0.13 * Math.sin(3 * W * t + ph) + 0.05 * Math.sin(7 * W * t + ph * 1.7)); this.p2[2] = o.z + this.swayZ * s;
    this.p1[0] = o.x - 0.12 * s + lean * sk * 0.35 * s; this.p1[1] = (o.rootY + o.headY) * 0.5; this.p1[2] = o.z - 0.05;
    this.hx = this.p2[0]; this.hy = this.p2[1]; this.hz = this.p2[2];
    // head axis: the stem's tangent at the top, tipped further by the lagging gusts
    let ux = this.p2[0] - this.p1[0] + lag * sk * 1.2 * s, uy = (this.p2[1] - this.p1[1]), uz = this.p2[2] - this.p1[2] - 1.75 * s * (1 + 0.16 * Math.sin(2 * W * t + ph + 0.8) + 0.07 * Math.sin(5 * W * t + ph)); // tipped towards the viewer
    let l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
    // turn towards the viewer a little; and a slow twist
    const spin = 0.7 * Math.sin(W * t + ph + 2.0) + 0.25 * Math.sin(3 * W * t + ph) + ph;
    let xx = Math.cos(spin), xy = 0, xz = Math.sin(spin);
    let d = xx * ux + xy * uy + xz * uz;
    xx -= ux * d; xy -= uy * d; xz -= uz * d;
    l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    this.ux = ux; this.uy = uy; this.uz = uz;
    this.xx = xx; this.xy = xy; this.xz = xz;
    this.zx = xy * uz - xz * uy; this.zy = xz * ux - xx * uz; this.zz = xx * uy - xy * ux;
  }

  /** A point of the bloom in head coordinates -> world, into out. */
  private toWorld(lx: number, ly: number, lz: number, out: Float64Array) {
    out[0] = this.hx + this.xx * lx + this.ux * ly + this.zx * lz;
    out[1] = this.hy + this.xy * lx + this.uy * ly + this.zy * lz;
    out[2] = this.hz + this.xz * lx + this.uz * ly + this.zz * lz;
  }
  private w3 = new Float64Array(3);

  draw(cam: Cam, fogK: number) {
    this.drawStem(cam, fogK);
    this.drawPetals(cam, fogK);
    this.drawSepals(cam, fogK);
  }

  // ------------------------------------------------------------------ petals
  private prof = new Float64Array(6 * 128);

  private drawPetals(cam: Cam, fogK: number) {
    const o = this.o, n = Math.min(MAXP, o.petals);
    if (!cam.project(this.hx, this.hy, this.hz)) return;
    const d0 = cam.sd;
    const fog = clamp(1.15 - (d0 - 5) * fogK, 0.25, 1);
    const pxPerUnit = cam.f / d0;
    const W = this.W, t = this.t;
    const P = this.prof, w3 = this.w3;
    const L0 = RL;
    for (let i = n - 1; i >= 0; i--) {
      const k = i / (n - 1);
      const L = this.len[i];
      const bi = clamp((this.bloom - this.lag[i]) / (1 - this.lag[i]), 0, 1);
      // breathing flutter in the outer petals
      const flut = 0.04 * k * Math.sin(W * t * 6 + i * 1.7);
      const a = this.a0[i] + (this.a1[i] - this.a0[i]) * bi + flut;
      const curl = this.c0[i] + (this.c1[i] - this.c0[i]) * bi;
      const lenPx = L * pxPerUnit;
      const ns = clamp(Math.ceil((lenPx / CH) * 2.0) + 2, 4, 120) | 0;
      const qsp = this.spiral[i];
      const tone = this.tone[i];
      // the profile along the petal: radius, height, half angle
      let r = this.base[i], h = -this.drop[i];
      for (let j = 0; j <= ns; j++) {
        const s = j / ns;
        const al = a + curl * s * s;
        const sa = Math.sin(al), ca = Math.cos(al);
        const hw = L * this.wid[i] * Math.sqrt(s + 0.02) * (1.05 - 0.45 * s * s * s);
        const rr = r > 0.05 * o.scale ? r : 0.05 * o.scale;
        let psi = hw / rr;
        if (psi > 1.25) psi = 1.25;
        const q = j * 6;
        P[q] = r; P[q + 1] = h; P[q + 2] = psi; P[q + 3] = sa; P[q + 4] = ca; P[q + 5] = hw;
        r += (L / ns) * sa; h += (L / ns) * ca;
      }
      const phi = this.phi[i];
      const pidv = (this.idBase + i + 1) & 255;
      for (let j = 0; j <= ns; j++) {
        const s = j / ns, q = j * 6;
        const rad = P[q], ht = P[q + 1], psi = P[q + 2], sa = P[q + 3], ca = P[q + 4];
        // light is weaker deep in the cup and on the inner petals
        const ao = (0.35 + 0.65 * Math.min(1, s * 1.6)) * (0.55 + 0.45 * k);
        // samples across this row: the arc is short near the base
        const arcPx = 2 * psi * Math.max(rad, 0.02) * (1 + qsp) * pxPerUnit;
        const nw = clamp(Math.ceil((arcPx / CW) * 1.5) + 2, 3, 200) | 0;
        for (let m = 0; m <= nw; m++) {
          const w = (m / nw) * 2 - 1;
          const aw = Math.abs(w);
          // a rounded, lobed tip
          const top = 1 - 0.38 * Math.pow(aw, 2.2);
          if (s > top) continue;
          const th = phi + w * psi;
          const ct = Math.cos(th), st = Math.sin(th);
          // edges roll outward; one side tucks in further than the other (the spiral)
          const roll = L * 0.14 * (0.4 + curl * 0.4) * aw * aw * aw * s;
          const sp = 1 + qsp * w;
          const R = rad * sp + roll;
          const lx = R * ct, ly = ht - roll * 0.3, lz = R * st;
          this.toWorld(lx, ly, lz, w3);
          if (!cam.project(w3[0], w3[1], w3[2])) continue;
          const c = Math.floor(cam.sx / CW), rr = Math.floor(cam.sy / CH);
          if (c < 0 || rr < 0 || c >= cam.cols || rr >= cam.rows) continue;
          const idx = rr * cam.cols + c;
          const dd = cam.sd;
          if (dd >= cam.z[idx]) continue;
          // normal = d/ds x d/dw (local), with the spiral's radial slope across the petal
          const tsx = sa * ct * sp, tsy = ca, tsz = sa * st * sp;
          const dR = rad * qsp;
          const twx = dR * ct - R * psi * st, twz = dR * st + R * psi * ct;
          let nx0 = tsy * twz, ny0 = tsz * twx - tsx * twz, nz0 = -tsy * twx;
          const nl0 = Math.sqrt(nx0 * nx0 + ny0 * ny0 + nz0 * nz0) || 1;
          nx0 /= nl0; ny0 /= nl0; nz0 /= nl0;
          // to world
          let nx = this.xx * nx0 + this.ux * ny0 + this.zx * nz0;
          let ny = this.xy * nx0 + this.uy * ny0 + this.zy * nz0;
          let nz = this.xz * nx0 + this.uz * ny0 + this.zz * nz0;
          const vx = w3[0] - cam.cx, vy = w3[1] - cam.cy, vz = w3[2] - cam.cz;
          const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
          let inner = false;
          if (nx * vx + ny * vy + nz * vz > 0) { nx = -nx; ny = -ny; nz = -nz; inner = true; }
          const ndl = nx * L0.x + ny * L0.y + nz * L0.z;
          const wrap = (ndl + 0.35) / 1.35;
          // warm light dappled by unseen leaves drifting in the breeze
          const dap = 0.8 + 0.2 * Math.sin(4 * W * t + 2.3 * w3[0] + 1.7 * w3[1] + 0.8 * w3[2]);
          const diff = wrap > 0 ? wrap * dap : 0;
          // a soft fill from the left front keeps the shadow side readable
          const fl = nx * -0.8 + ny * 0.2 + nz * -0.56;
          const fill = fl > 0 ? fl * 0.32 : 0;
          const fres = 1 + (nx * vx + ny * vy + nz * vz) / vl; // 1 - |n.v|
          const sheen = fres * fres * 0.4; // velvet: brighter at grazing angles
          const back = nx * L0.bx + ny * L0.by + nz * L0.bz;
          const edgeDist = top - s; // how close to the petal's edge
          const thin = edgeDist < 0.08 ? 1 - edgeDist / 0.08 : 0;
          const rimL = fres * fres * (back + 0.3 > 0 ? back + 0.3 : 0) * 0.35;
          const glow = (0.1 + 0.6 * thin) * (back < 0 ? 0 : back) + 0.3 * thin * fres + rimL; // light through thin edges, rim
          // the inside of a cup is in its own shadow near the base
          const ao2 = inner ? ao * (0.75 + 0.35 * s) : ao;
          // velvet gradient: deeper at the base and the sides of each petal, brighter towards the tip
          const grad = (0.5 + 0.5 * s) * (1 - 0.18 * aw * aw);
          const centre = k < 0.4 ? 0.22 * (1 - k / 0.4) * (0.4 + 0.6 * s) : 0; // the inner spiral glows warm
          const raw = ((inner ? 0.12 : 0.06) + (0.85 * diff * diff + 0.25 * diff + fill) * ao2 * grad * tone + sheen * ao2 * 0.8 + 0.25 * thin * diff + centre) * fog;
          const lum = 1.04 * (1 - Math.exp(-1.7 * raw)); // soft knee: few cells sit at the top letter
          crimson(lum);
          const gk = glow * fog;
          let R1 = RC.r * fog + gk, G1 = RC.g * fog + gk * 0.6, B1 = RC.b * fog + gk * 0.25;
          if (inner) { B1 += 0.025 * fog; }
          if (centre > 0) { G1 += centre * 0.25 * fog; B1 += centre * 0.08 * fog; }
          const vein = 0.88 + 0.12 * Math.cos(w * (9 + 5 * k) + s * 2.0); // fine veins fanning up the petal
          const lv = Math.floor(clamp((lum + gk * 0.3) * vein, 0, 0.999) * SURF.length);
          const gl = SURF[lv];
          cam.z[idx] = dd;
          PID.buf[idx] = pidv;
          const g = cam.g;
          g.glyph[idx] = gl;
          g.ink[idx * 3] = R1 > 1 ? 1 : R1; g.ink[idx * 3 + 1] = G1 > 1 ? 1 : G1; g.ink[idx * 3 + 2] = B1 > 1 ? 1 : B1;
        }
      }
    }
    // dew drops on the outer petals
    for (let q = 0; q < this.dew.length; q += 3) {
      const i = this.dew[q], s = this.dew[q + 1], w = this.dew[q + 2];
      const pos = this.petalPoint(i, s, w);
      if (!pos) continue;
      if (!cam.project(this.w3[0], this.w3[1], this.w3[2])) continue;
      const c = Math.floor(cam.sx / CW), rr = Math.floor(cam.sy / CH);
      if (c < 0 || rr < 0 || c >= cam.cols || rr >= cam.rows) continue;
      const idx = rr * cam.cols + c;
      if (cam.sd > cam.z[idx] + 0.03) continue; // hidden behind another petal
      const tw = 0.5 + 0.5 * Math.sin(W * t * 5 + q);
      const k2 = 0.75 + 0.25 * tw;
      cam.z[idx] = cam.sd - 0.01;
      cam.g.glyph[idx] = tw > 0.85 ? GL.star : GL.o;
      cam.g.ink[idx * 3] = 0.95 * k2; cam.g.ink[idx * 3 + 1] = 0.9 * k2; cam.g.ink[idx * 3 + 2] = 0.85 * k2;
      // the drop's highlight just above it
      if (rr > 0) {
        const j2 = idx - cam.cols;
        if (cam.z[j2] >= cam.sd - 0.05) {
          cam.g.glyph[j2] = GL.tick;
          cam.g.ink[j2 * 3] = 1; cam.g.ink[j2 * 3 + 1] = 0.95; cam.g.ink[j2 * 3 + 2] = 0.85;
        }
      }
    }
  }

  /** World position of a point on petal i (for dew); result in w3. */
  private petalPoint(i: number, s1: number, w: number): boolean {
    const o = this.o;
    const L = this.len[i];
    const bi = clamp((this.bloom - this.lag[i]) / (1 - this.lag[i]), 0, 1);
    const k = i / (Math.min(MAXP, o.petals) - 1);
    const a = this.a0[i] + (this.a1[i] - this.a0[i]) * bi + 0.04 * k * Math.sin(this.W * this.t * 6 + i * 1.7);
    const curl = this.c0[i] + (this.c1[i] - this.c0[i]) * bi;
    const ns = 24;
    let r = this.base[i], h = -this.drop[i];
    const jEnd = Math.round(s1 * ns);
    for (let j = 0; j < jEnd; j++) {
      const s = j / ns, al = a + curl * s * s;
      r += (L / ns) * Math.sin(al); h += (L / ns) * Math.cos(al);
    }
    const s = jEnd / ns;
    const hw = L * this.wid[i] * Math.sqrt(s + 0.02) * (1.05 - 0.45 * s * s * s);
    const psi = Math.min(1.25, hw / Math.max(r, 0.05 * o.scale));
    const th = this.phi[i] + w * psi;
    const aw = Math.abs(w);
    const roll = L * 0.16 * (0.4 + curl * 0.4) * aw * aw * aw * s;
    // a hair outside the surface so the drop sits on it
    const R = r + roll + 0.012 * o.scale;
    this.toWorld(R * Math.cos(th), h - roll * 0.3 + 0.01, R * Math.sin(th), this.w3);
    return true;
  }

  // ------------------------------------------------------------------ sepals
  private drawSepals(cam: Cam, fogK: number) {
    const o = this.o, s0 = o.scale, w3 = this.w3;
    for (let k = 0; k < 5; k++) {
      const phi = k * (TAU / 5) + 0.4;
      const droop = 1.75 + 0.15 * Math.sin(this.W * this.t * 2 + k);
      const len = 0.42 * s0;
      let px = 0, py = -0.1 * s0, pz = 0;
      let qx = 0, qy = 0, qz = 0;
      const n = Math.max(3, Math.ceil(len * cam.f / 7 / CH * 2.2));
      for (let j = 0; j <= n; j++) {
        const u = j / n;
        const al = 0.9 + (droop - 0.9) * u;
        const r = 0.08 * s0 + len * Math.sin(al) * u * 0.9;
        const hgt = -0.1 * s0 + len * Math.cos(al) * u * 0.7;
        qx = r * Math.cos(phi); qy = hgt; qz = r * Math.sin(phi);
        if (j > 0) {
          this.toWorld(px, py, pz, w3);
          const ax = w3[0], ay = w3[1], az = w3[2];
          this.toWorld(qx, qy, qz, w3);
          this.strokeGreen(cam, ax, ay, az, w3[0], w3[1], w3[2], 0.35 + 0.35 * (1 - u), fogK);
        }
        px = qx; py = qy; pz = qz;
      }
    }
  }

  private strokeGreen(cam: Cam, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, b: number, fogK: number) {
    if (!cam.project(x0, y0, z0)) return;
    const ax = cam.sx, ay = cam.sy, ad = cam.sd;
    if (!cam.project(x1, y1, z1)) return;
    const dx = cam.sx - ax, dy = cam.sy - ay;
    const n = Math.min(80, Math.max(1, Math.ceil(Math.max(Math.abs(dx) / CW, Math.abs(dy) / CH) * 1.5)));
    const gl = lineGlyph(dx, dy);
    const fog = clamp(1.15 - (ad - 5) * fogK, 0.25, 1);
    leafGreen(b);
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      cam.putPx(ax + dx * f, ay + dy * f, ad + (cam.sd - ad) * f - 0.01, gl, RC.r * fog, RC.g * fog, RC.b * fog);
    }
  }

  // ------------------------------------------------------------------ stem, thorns, leaves
  private bez(u: number, out: Float64Array) {
    const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
    out[0] = a * this.p0[0] + b * this.p1[0] + c * this.p2[0];
    out[1] = a * this.p0[1] + b * this.p1[1] + c * this.p2[1];
    out[2] = a * this.p0[2] + b * this.p1[2] + c * this.p2[2];
  }
  private bezT(u: number, out: Float64Array) {
    out[0] = 2 * (1 - u) * (this.p1[0] - this.p0[0]) + 2 * u * (this.p2[0] - this.p1[0]);
    out[1] = 2 * (1 - u) * (this.p1[1] - this.p0[1]) + 2 * u * (this.p2[1] - this.p1[1]);
    out[2] = 2 * (1 - u) * (this.p1[2] - this.p0[2]) + 2 * u * (this.p2[2] - this.p1[2]);
    const l = Math.hypot(out[0], out[1], out[2]) || 1;
    out[0] /= l; out[1] /= l; out[2] /= l;
  }
  private pa = new Float64Array(3); private ta = new Float64Array(3);

  private drawStem(cam: Cam, fogK: number) {
    const o = this.o, sc = o.scale;
    const rs = 0.026 * sc;
    const pa = this.pa, ta = this.ta;
    if (!cam.project(this.hx, this.hy, this.hz)) return;
    const pxU = cam.f / cam.sd;
    const lenW = Math.hypot(this.p2[0] - this.p0[0], this.p2[1] - this.p0[1]);
    const nU = Math.ceil(((lenW * pxU) / CH) * 2.2);
    const nV = Math.max(2, Math.ceil(((rs * 2 * pxU) / CW) * 2.2));
    const L0 = RL;
    for (let j = 0; j <= nU; j++) {
      const u = j / nU;
      this.bez(u, pa); this.bezT(u, ta);
      // side: perpendicular to the stem and the view
      const vx = pa[0] - cam.cx, vy = pa[1] - cam.cy, vz = pa[2] - cam.cz;
      let sx = ta[1] * vz - ta[2] * vy, sy = ta[2] * vx - ta[0] * vz, sz = ta[0] * vy - ta[1] * vx;
      let l = Math.hypot(sx, sy, sz) || 1; sx /= l; sy /= l; sz /= l;
      const vl = Math.hypot(vx, vy, vz);
      // towards the camera
      const tx = -vx / vl, ty = -vy / vl, tz = -vz / vl;
      for (let m = 0; m <= nV; m++) {
        const v = (m / nV) * 2 - 1;
        const cv = Math.sqrt(Math.max(0, 1 - v * v));
        const nx = sx * v + tx * cv, ny = sy * v + ty * cv, nz = sz * v + tz * cv;
        const X = pa[0] + nx * rs, Y = pa[1] + ny * rs, Z = pa[2] + nz * rs;
        if (!cam.project(X, Y, Z)) continue;
        const c = Math.floor(cam.sx / CW), r = Math.floor(cam.sy / CH);
        if (c < 0 || r < 0 || c >= cam.cols || r >= cam.rows) continue;
        const idx = r * cam.cols + c;
        if (cam.sd >= cam.z[idx]) continue;
        const ndl = nx * L0.x + ny * L0.y + nz * L0.z;
        const back = nx * L0.bx + ny * L0.by + nz * L0.bz;
        const fog = clamp(1.15 - (cam.sd - 5) * fogK, 0.25, 1);
        let lum = (0.1 + 0.6 * Math.max(0, ndl) + 0.35 * Math.max(0, back) * (1 - cv)) * fog;
        leafGreen(lum);
        let gl: number;
        if (Math.abs(v) > -1) {
          this.bez(Math.min(1, u + 0.02), pa);
          const sx0 = cam.sx, sy0 = cam.sy;
          cam.project(pa[0] + nx * rs, pa[1] + ny * rs, pa[2] + nz * rs);
          gl = lineGlyph(cam.sx - sx0, cam.sy - sy0);
          cam.project(X, Y, Z);
          this.bez(u, pa);
        } else gl = rampGlyph(lum * 0.9);
        cam.z[idx] = cam.sd;
        cam.g.glyph[idx] = gl;
        const kk = Math.abs(v) > 0.7 ? 1.15 : 1;
        cam.g.ink[idx * 3] = Math.min(1, RC.r * fog * kk + 0.05 * Math.max(0, back)); cam.g.ink[idx * 3 + 1] = Math.min(1, RC.g * fog * kk); cam.g.ink[idx * 3 + 2] = Math.min(1, RC.b * fog * kk);
      }
    }
    // thorns: short hooked spikes pointing down the stem
    for (let q = 0; q < this.thornU.length; q++) {
      const u = this.thornU[q];
      this.bez(u, pa); this.bezT(u, ta);
      const side = q & 1 ? 1 : -1;
      const ang = h2(q, o.seed + 5) * TAU;
      // a direction perpendicular to the stem
      let dx = Math.cos(ang), dy = 0, dz = Math.sin(ang);
      const dd = dx * ta[0] + dy * ta[1] + dz * ta[2];
      dx -= ta[0] * dd; dy -= ta[1] * dd; dz -= ta[2] * dd;
      const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      dx = dx * side;
      const bx = pa[0] + dx * rs, by = pa[1] + dy * rs, bz = pa[2] + dz * rs;
      const tl = 0.07 * sc;
      const ex = bx + dx * tl - ta[0] * tl * 0.6, ey = by + dy * tl - ta[1] * tl * 0.6, ez = bz + dz * tl - ta[2] * tl * 0.6;
      if (!cam.project(bx, by, bz)) continue;
      const ax = cam.sx, ay = cam.sy, ad = cam.sd;
      if (!cam.project(ex, ey, ez)) continue;
      const fog = clamp(1.15 - (ad - 5) * fogK, 0.25, 1);
      const gl = lineGlyph(cam.sx - ax, cam.sy - ay);
      cam.putPx((ax + cam.sx) * 0.5, (ay + cam.sy) * 0.5, ad - 0.01, gl, 0.55 * fog, 0.16 * fog, 0.08 * fog);
      cam.putPx(cam.sx, cam.sy, cam.sd - 0.01, cam.sx < ax ? THORN_L : THORN_R, 0.85 * fog, 0.35 * fog, 0.15 * fog);
    }
    // leaves
    for (let q = 0; q < this.leafU.length; q++) this.drawLeaf(cam, q, fogK);
  }

  private drawLeaf(cam: Cam, q: number, fogK: number) {
    const o = this.o, sc = o.scale, pa = this.pa, ta = this.ta;
    const u = this.leafU[q];
    this.bez(u, pa); this.bezT(u, ta);
    const side = q & 1 ? 1 : -1;
    const W = this.W, t = this.t, ph = o.phase + q * 1.9;
    // flutter: the leaf rocks about its midrib and nods, with its own rhythm
    const nod = 0.35 * Math.sin(3 * W * t + ph) + 0.15 * Math.sin(7 * W * t + ph * 1.3) + 0.4 * this.sway;
    const rock = 0.35 * Math.sin(4 * W * t + ph + 0.6) + 0.15 * Math.sin(9 * W * t + ph);
    const yaw = side * 0.9 + 0.5 * h2(q, o.seed) - 0.25 + 0.32 * Math.sin(2 * W * t + ph) + 0.1 * Math.sin(5 * W * t + ph * 2);
    // midrib direction: out sideways, up a little, then drooping
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const len = (0.6 + 0.15 * h2(q + 3, o.seed)) * sc;
    const wid = len * 0.4;
    const petiole = 0.08 * sc;
    const bxp = pa[0] + side * petiole * 0.8, byp = pa[1] + petiole * 0.4, bzp = pa[2];
    const w3 = this.w3;
    const L0 = RL;
    if (!cam.project(bxp, byp, bzp)) return;
    const pxU = cam.f / cam.sd;
    const fog = clamp(1.15 - (cam.sd - 5) * fogK, 0.25, 1);
    // petiole
    this.strokeGreen(cam, pa[0], pa[1], pa[2], bxp, byp, bzp, 0.45, fogK);
    const ns = clamp(Math.ceil(((len * pxU) / CW) * 1.8), 6, 120) | 0;
    const nw = clamp(Math.ceil(((wid * 2 * pxU) / CH) * 2.6), 4, 80) | 0;
    const cr = Math.cos(rock + side * 0.9), sr = Math.sin(rock + side * 0.9);
    // screen direction of the side veins (out along the leaf and towards each edge)
    let veinR = GL.slash, veinL = GL.back;
    {
      const vx0 = bxp + len * 0.4 * cy, vz0 = bzp + len * 0.4 * sy;
      if (cam.project(vx0, byp, vz0)) {
        const ax = cam.sx, ay = cam.sy;
        for (let sd = -1; sd <= 1; sd += 2) {
          const lz = sd * wid * 0.5 * cr, ly = sd * wid * 0.5 * -sr * 0.3 + wid * 0.2 * Math.abs(sr);
          const lx = len * 0.12;
          if (cam.project(vx0 + lx * cy - lz * sy, byp + ly, vz0 + lx * sy + lz * cy)) {
            const gq = lineGlyph(cam.sx - ax, cam.sy - ay);
            if (sd > 0) veinR = gq; else veinL = gq;
          }
        }
      }
    }
    for (let j = 0; j <= ns; j++) {
      const s = j / ns;
      // midrib in the leaf's own frame: x out, y up
      const lift = 0.35 - (0.9 + nod) * s; // rises then droops
      const mx = s * len, my = len * (0.3 * s * lift);
      const half = wid * Math.pow(Math.sin(Math.PI * Math.min(1, s * 0.92 + 0.04)), 0.85) * (1 - 0.25 * s);
      for (let m = 0; m <= nw; m++) {
        const w = (m / nw) * 2 - 1;
        const aw = Math.abs(w);
        const across = w * half;
        const fold = aw * half * 0.35; // V-fold along the midrib
        // rock about the midrib
        const ly = my + fold * cr - across * sr * 0.3;
        const lz = across * cr + fold * sr;
        const lx = mx;
        // to world: x -> (cy, 0, sy), y -> up, z -> (-sy, 0, cy)
        const X = bxp + lx * cy - lz * sy, Y = byp + ly, Z = bzp + lx * sy + lz * cy;
        if (!cam.project(X, Y, Z)) continue;
        const c = Math.floor(cam.sx / CW), r = Math.floor(cam.sy / CH);
        if (c < 0 || r < 0 || c >= cam.cols || r >= cam.rows) continue;
        const idx = r * cam.cols + c;
        if (cam.sd >= cam.z[idx]) continue;
        // normal: roughly up, tilted by fold and rock
        let nx0 = -0.3 * lift, ny0 = 1, nz0 = -(w > 0 ? 0.35 : -0.35) - sr;
        const nl = Math.hypot(nx0, ny0, nz0);
        nx0 /= nl; ny0 /= nl; nz0 /= nl;
        let nx = nx0 * cy - nz0 * sy, ny = ny0, nz = nx0 * sy + nz0 * cy;
        const vx = X - cam.cx, vy = Y - cam.cy, vz = Z - cam.cz;
        if (nx * vx + ny * vy + nz * vz > 0) { nx = -nx; ny = -ny; nz = -nz; }
        const ndl = nx * L0.x + ny * L0.y + nz * L0.z;
        const back = Math.max(0, -ndl) * 0.3; // light through the leaf
        let lum = (0.1 + 0.6 * Math.max(0, ndl) + back) * fog;
        leafGreen(lum);
        let gl: number;
        let R1 = RC.r * fog, G1 = RC.g * fog, B1 = RC.b * fog;
        if (aw < 1.2 / nw + 0.02 && s < 0.92) {
          // the midrib
          gl = lineGlyph((cy) * 10, -(0.3 * lift) * 10 * 1.5);
          cam.project(X + cy * 0.05, Y + 0.3 * lift * 0.05 * 1.0, Z + sy * 0.05);
          const sx1 = cam.sx, sy1 = cam.sy;
          cam.project(X, Y, Z);
          gl = lineGlyph(sx1 - cam.sx, sy1 - cam.sy);
          R1 = R1 * 1.3 + 0.05; G1 = G1 * 1.3 + 0.08; B1 *= 1.2;
        } else {
          // side veins run out and forward from the midrib
          const vq = s * 6.5 - aw * 1.6;
          if (vq - Math.floor(vq) < 0.16 && aw < 0.8 && s > 0.08 && s < 0.9) {
            gl = w > 0 ? veinR : veinL;
            R1 = R1 * 1.25 + 0.04; G1 = G1 * 1.25 + 0.06;
          } else gl = SURF[Math.floor(clamp(lum, 0, 0.999) * SURF.length)];
        }
        PID.buf[idx] = (this.idBase + 31 + q) & 255;
        cam.z[idx] = cam.sd;
        cam.g.glyph[idx] = gl;
        cam.g.ink[idx * 3] = Math.min(1, R1); cam.g.ink[idx * 3 + 1] = Math.min(1, G1); cam.g.ink[idx * 3 + 2] = Math.min(1, B1);
      }
    }
    void w3;
  }
}

const THORN_L = glyphId('<');
const SURF = Uint8Array.from([...'.:;=+oO8@'].map(glyphId));
const TOP_BRIGHT = glyphId('~');
const THORN_R = glyphId('>');
