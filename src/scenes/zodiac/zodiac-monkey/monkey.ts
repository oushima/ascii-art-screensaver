// Original scene for this project (not derived from any other work).
// The monkey: a swept torso hanging from one hand, long two-bone arms solved in 3D towards the chain
// or the next hold, legs that dangle with lag, tuck in flight and crouch on the gong rim, a long tail
// that streams against the motion and curls into a spiral, and a face with a pale mask, eyes and brows.
import { Sculpt, bodyMat, mul3, type Mat } from '../zodiac-rabbit/sculpt.js';
import { Route, Seg, newMPose, type MPose, LOOP } from './route.js';
import { clamp, TAU, ease } from '../../kit/math.js';

const W = TAU / LOOP;
const FUR: Mat = { lit: [0.74, 0.82, 0.96], dark: [0.03, 0.05, 0.11], rim: [0.75, 0.92, 1.0], hatch: 0.3, spec: 0.35, alt: [1.0, 0.9, 0.72] };
const FACE: Mat = { lit: [1.0, 0.9, 0.74], dark: [0.2, 0.14, 0.12], rim: [1.0, 0.95, 0.85], hatch: 0.0, spec: 0.25, alt: [0.95, 0.8, 0.7] };
const SKIN: Mat = { lit: [0.62, 0.6, 0.72], dark: [0.06, 0.05, 0.09], rim: [0.7, 0.85, 1.0], hatch: 0.0, spec: 0.3 };
const EYE: Mat = { lit: [0.55, 0.38, 0.12], dark: [0.02, 0.01, 0.0], rim: [0.4, 0.3, 0.1], hatch: 0, spec: 2.2 };
const EAR: Mat = { lit: [0.85, 0.78, 0.75], dark: [0.08, 0.06, 0.08], rim: [0.9, 0.95, 1.0], hatch: 0, spec: 0.1, alt: [1.0, 0.75, 0.7] };

const smooth = (a: number, b: number, x: number) => ease((x - a) / (b - a));

export class Monkey {
  readonly p: MPose = newMPose();
  private lag: MPose = newMPose();
  private B = new Float64Array(9);
  private Hm = new Float64Array(9);
  private Rz = new Float64Array(9);
  private HB = new Float64Array(9);
  private v3 = new Float64Array(3);
  private c3 = new Float64Array(3);
  private o3 = new Float64Array(3);
  private nodes = new Float64Array(16 * 3);
  private ry = new Float64Array(16);
  private rz = new Float64Array(16);
  private ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  private ox = 0; private oy = 0; private oz = 0;
  /** world positions of the feet (for sparks) */
  readonly feet = new Float64Array(6);

  constructor(readonly route: Route, readonly heading: number) {}

  /** world -> local (body frame) */
  private toLocal(x: number, y: number, z: number, out: Float64Array) {
    const B = this.B;
    const dx = x - this.ox, dy = y - this.oy, dz = z - this.oz;
    out[0] = B[0] * dx + B[3] * dy + B[6] * dz; out[1] = B[1] * dx + B[4] * dy + B[7] * dz; out[2] = B[2] * dx + B[5] * dy + B[8] * dz;
  }
  private toWorld(x: number, y: number, z: number, out: Float64Array) {
    const B = this.B;
    out[0] = this.ox + B[0] * x + B[1] * y + B[2] * z; out[1] = this.oy + B[3] * x + B[4] * y + B[5] * z; out[2] = this.oz + B[6] * x + B[7] * y + B[8] * z;
  }

  draw(sc: Sculpt, t: number, z0: number) {
    const p = this.p;
    this.route.pose(t, p);
    const B = this.B;
    // turn the body three-quarters to us first, then swing it in the plane of the chains
    bodyMat(this.heading, 0, 0, this.Hm);
    const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
    this.Rz[0] = ca; this.Rz[1] = -sa; this.Rz[3] = sa; this.Rz[4] = ca; this.Rz[8] = 1;
    mul3(this.Rz, this.Hm, B);
    this.ox = p.cx; this.oy = p.cy; this.oz = z0;
    sc.frame(p.cx, p.cy, z0, B);
    const tk = p.tuck, cr = p.crouch;

    // ---- torso (bottom to top), curling forward when tucked
    const N = this.nodes, RY = this.ry, RZ = this.rz;
    const setN = (i: number, x: number, y: number, r: number, wz: number) => { N[i * 3] = x; N[i * 3 + 1] = y; N[i * 3 + 2] = 0; RY[i] = r; RZ[i] = r * wz; };
    const curl = Math.max(tk, cr * 0.7);
    setN(0, -0.04 + 0.1 * curl, -0.31 + 0.06 * curl, 0.06, 0.9);
    setN(1, 0.0 + 0.09 * curl, -0.21 + 0.03 * curl, 0.14, 0.85);
    setN(2, 0.03 + 0.03 * curl, -0.04, 0.145, 0.8);
    setN(3, 0.03, 0.13, 0.16, 0.84);
    setN(4, 0.02 + 0.03 * curl, 0.27 - 0.02 * curl, 0.13, 0.9);
    setN(5, 0.05 + 0.05 * curl, 0.37 - 0.03 * curl, 0.075, 1);
    sc.sweep(N, 6, RY, RZ, 0, 0, 1, FUR, -1, (_q, an) => { const ca = Math.cos(an); return ca > 0.55 ? 0.45 * (ca - 0.55) / 0.45 : 0; });

    // ---- head with a lagging look at the next hold
    this.route.pose(t - 0.22, this.lag);
    const lx = this.lag.nx - this.lag.cx, ly = this.lag.ny - this.lag.cy;
    const lv = this.v3;
    // direction into the body frame
    const ll = Math.hypot(lx, ly) || 1;
    lv[0] = (B[0] * lx + B[3] * ly) / ll; lv[1] = (B[1] * lx + B[4] * ly) / ll; lv[2] = (B[2] * lx + B[5] * ly) / ll;
    let pitchH = clamp(Math.atan2(lv[1], Math.max(0.2, lv[0])) * 0.6, -0.5, 0.7);
    let yawH = 0.25 + 0.2 * Math.sin(W * 3 * t);
    if (p.seg === Seg.VAULT) { pitchH = 0.1; yawH = 0.5; }
    if (p.seg === Seg.ON_GONG) { pitchH = 0.35; yawH = 0.55; }
    const hx0 = 0.12 + 0.07 * curl, hy0 = 0.55 - 0.06 * curl;
    bodyMat(yawH, pitchH, 0, this.Hm);
    mul3(B, this.Hm, this.HB);
    const o = this.o3;
    this.toWorld(hx0, hy0, 0, o);
    sc.frame(o[0], o[1], o[2], this.HB);
    const I = this.ID;
    sc.ellipsoid(-0.01, 0, 0, I, 0.195, 0.185, 0.18, FUR, -1);
    // pale heart-shaped face and muzzle
    sc.ellipsoid(0.085, -0.01, 0, I, 0.13, 0.14, 0.145, FACE, -1);
    sc.ellipsoid(0.15, -0.075, 0, I, 0.1, 0.08, 0.11, FACE, -1);
    // ears
    for (const sd of [-1, 1]) {
      const ax = [0, 0, 1, 0, 1, 0, 1, 0, 0];
      sc.ellipsoid(-0.02, 0.03, sd * 0.19, ax, 0.03, 0.085, 0.075, EAR, -1, (ct) => (ct * sd < -0.2 ? 0 : 0.8));
    }
    // eyes, glints, brows
    let brow = 0;
    if (p.seg === Seg.TO_GONG) brow = smooth(0.3, 0.8, p.q);
    else if (p.seg === Seg.ON_GONG) brow = 1;
    else if (p.seg === Seg.VAULT) brow = 1 - smooth(0.5, 1, p.q);
    else if (p.seg === Seg.SWING) brow = -0.6 * (1 - smooth(0, 0.18, p.q)) + 0.3 * Math.max(0, Math.sin(W * 7 * t));
    else if (p.seg === Seg.FLY) brow = -0.6 * p.grip;
    const c3 = this.c3;
    for (const sd of [-1, 1]) {
      sc.ellipsoid(0.185, 0.035, sd * 0.06, I, 0.032, 0.036, 0.03, EYE, -1);
      sc.lp(0.21, 0.048, sd * 0.068, c3);
      if (sc.scr(c3[0], c3[1], c3[2], o)) sc.r.put(o[0], o[1], c3[2] - 0.05, 10 /* '*' */, 1, 0.92, 0.6);
      // brow: a pale ridge over each eye; it lifts and arches in surprise, the inner ends drop when it knits
      const by = 0.085 + 0.025 * Math.max(0, brow);
      sc.lp(0.19, by + 0.02 * brow, sd * 0.03, c3);
      const ax = c3[0], ay = c3[1], az = c3[2];
      sc.lp(0.16, by - 0.006 * brow, sd * 0.1, c3);
      sc.line(ax, ay, az - 0.012, c3[0], c3[1], c3[2] - 0.012, 0.9, 0.93, 1.0);
    }
    // nostrils and mouth
    sc.lp(0.25, -0.06, 0, c3);
    if (sc.scr(c3[0], c3[1], c3[2], o)) sc.r.put(o[0], o[1], c3[2] - 0.04, 14 /* '.' */, 0.15, 0.1, 0.1);
    {
      const open = p.seg === Seg.ON_GONG ? 0.02 : 0;
      sc.lp(0.22, -0.12 - open, -0.05, c3); const ax = c3[0], ay = c3[1], az = c3[2];
      sc.lp(0.22, -0.12 - open, 0.05, c3);
      sc.line(ax, ay, az - 0.03, c3[0], c3[1], c3[2] - 0.03, 0.25, 0.15, 0.12, open ? 47 /* 'O' */ : 63 /* '_' */);
    }
    sc.frame(p.cx, p.cy, z0, B);

    // ---- arms
    const L = this.v3;
    for (const sd of [-1, 1]) {
      const side = sd < 0 ? 0 : 1;
      const sx = 0.02, sy = 0.27 - 0.02 * curl, sz = 0.15 * sd;
      let tx: number, ty: number, tz: number;
      {
        const swing = 0.15 * Math.sin(W * 11 * t + sd);
        tx = 0.1 + swing; ty = -0.2; tz = sd * 0.4;
      }
      if (p.hand === side) {
        this.toLocal(p.hx, p.hy, z0, L);
        tx += (L[0] - tx) * p.grip; ty += (L[1] - ty) * p.grip; tz += (L[2] - tz) * p.grip;
      } else {
        // free arm: hangs out for balance, reaches for the next hold, hugs the shins when tucked
        let rx = tx, ry = ty, rz = tz;
        this.toLocal(p.nx, p.ny, z0, L);
        const dx = L[0] - sx, dy = L[1] - sy;
        const dl = Math.hypot(dx, dy) || 1;
        const reachX = sx + (dx / dl) * 0.66, reachY = sy + (dy / dl) * 0.66;
        const rch = p.reach * (p.hand < 0 ? 1 : 0.85);
        rx += (reachX - rx) * rch; ry += (reachY - ry) * rch; rz += (sd * 0.22 - rz) * rch;
        const tkk = p.tuck * (1 - p.reach);
        rx += (0.24 - rx) * tkk; ry += (-0.2 - ry) * tkk; rz += (sd * 0.16 - rz) * tkk;
        if (p.seg === Seg.ON_GONG) { rx = -0.25 + 0.5 * p.q; ry = -0.1 + 0.6 * smooth(0.6, 1, p.q); rz = sd * 0.35; }
        tx = rx; ty = ry; tz = rz;
      }
      const el = this.ik3(sx, sy, sz, tx, ty, tz, 0.36, 0.36, -1, -0.4, sd * 0.7);
      const ex = el[0], ey = el[1], ez = el[2], hx = el[3], hy = el[4], hz = el[5];
      this.limb(sc, sx, sy, sz, ex, ey, ez, hx, hy, hz, 0.058, 0.044, 0.034, FUR);
      sc.ellipsoid(hx, hy + 0.02, hz, this.ID, 0.055, 0.06, 0.05, SKIN, -1);
      // fingers: curled over the ring while gripping, spread towards the next hold while reaching
      const grip = p.hand === side ? p.grip : 0;
      const rdx = tx - sx, rdy = ty - sy, rl = Math.hypot(rdx, rdy) || 1;
      for (let k = -1; k <= 1; k++) {
        const spread = 0.35 * k * (0.4 + 0.6 * p.reach);
        const ca = Math.cos(spread), sa = Math.sin(spread), ux = rdx / rl, uy = rdy / rl;
        const ex2 = hx + (0.06 + 0.012 * k) * grip + 0.1 * (ux * ca - uy * sa) * (1 - grip);
        const ey2 = hy + (0.075 - 0.01 * Math.abs(k)) * grip + 0.1 * (ux * sa + uy * ca) * (1 - grip);
        sc.lp(hx, hy + 0.02, hz + k * 0.025, c3); const fx0 = c3[0], fy0 = c3[1], fz0 = c3[2];
        sc.lp(ex2, ey2, hz + k * 0.03, c3);
        sc.line(fx0, fy0, fz0 - 0.03, c3[0], c3[1], c3[2] - 0.03, 0.55, 0.52, 0.62);
      }
    }

    // ---- legs
    const vxL = B[0] * p.vx + B[3] * p.vy; // velocity along the local x
    for (const sd of [-1, 1]) {
      const hx = 0.01 + 0.08 * curl, hy = -0.22 + 0.03 * curl, hz = 0.1 * sd;
      let fx = 0.1 - clamp(vxL * 0.1, -0.3, 0.3) + 0.06 * Math.sin(W * 13 * t + sd * 1.3) + sd * 0.06, fy = -0.6, fz = sd * 0.2;
      // knees up when tucked
      fx += (0.26 - fx) * p.tuck; fy += (-0.42 - fy) * p.tuck; fz += (sd * 0.12 - fz) * p.tuck;
      if (p.seg === Seg.ON_GONG || (p.seg === Seg.TO_GONG && p.q > 0.75)) {
        const g = this.route.gong;
        this.toLocal(g.x + 0.04 * sd, g.y + g.r - 0.01, g.z - 0.02, L);
        const k = p.seg === Seg.ON_GONG ? 1 : smooth(0.75, 1, p.q);
        fx += (L[0] - fx) * k; fy += (L[1] - fy) * k; fz += (sd * 0.13 - fz) * k;
      }
      const kn = this.ik3(hx, hy, hz, fx, fy, fz, 0.29, 0.29, 1, -0.2, sd * 0.4);
      this.limb(sc, hx, hy, hz, kn[0], kn[1], kn[2], kn[3], kn[4], kn[5], 0.075, 0.05, 0.038, FUR);
      sc.ellipsoid(kn[3] + 0.05, kn[4] - 0.015, kn[5], this.ID, 0.085, 0.035, 0.045, SKIN, -1);
      this.toWorld(kn[3], kn[4], kn[5], this.c3);
      const fi = sd < 0 ? 0 : 3;
      this.feet[fi] = this.c3[0]; this.feet[fi + 1] = this.c3[1]; this.feet[fi + 2] = this.c3[2];
    }

    // ---- tail: streams against the motion and curls at the tip
    this.tail(sc, t, vxL, B[1] * p.vx + B[4] * p.vy, curl);
  }

  private tail(sc: Sculpt, t: number, vx: number, vy: number, curl: number) {
    const n = 14;
    const N = this.nodes, RY = this.ry, RZ = this.rz;
    let x = -0.07 + 0.08 * curl, y = -0.28, z = 0;
    // base direction: back and down, swung by the velocity
    let a = Math.atan2(-0.55 - vy * 0.12, -0.65 - vx * 0.18) + 0.25 * Math.sin(W * 5 * t);
    const seg = 1.15 / (n - 1);
    for (let i = 0; i < n; i++) {
      const q = i / (n - 1);
      N[i * 3] = x; N[i * 3 + 1] = y; N[i * 3 + 2] = z;
      RY[i] = 0.048 * (1 - 0.6 * q) + 0.012; RZ[i] = RY[i];
      // curl grows towards the tip into a spiral; a travelling wave keeps it alive
      const k = 0.05 + 1.25 * q * q * q + 0.12 * Math.sin(W * 9 * t - q * 4);
      a += k;
      x += Math.cos(a) * seg; y += Math.sin(a) * seg; z += 0.012 * Math.sin(W * 4 * t + q * 3);
    }
    sc.sweep(N, n, RY, RZ, 0, 0, 1, FUR, -1);
  }

  private kv = new Float64Array(6);
  /** Two-bone IK in 3D: root, target, lengths, pole vector. Returns joint (0..2) and end (3..5). */
  private ik3(ax: number, ay: number, az: number, tx: number, ty: number, tz: number, l1: number, l2: number, px: number, py: number, pz: number): Float64Array {
    let dx = tx - ax, dy = ty - ay, dz = tz - az;
    let d = Math.hypot(dx, dy, dz) || 1e-6;
    const dmax = (l1 + l2) * 0.999;
    if (d > dmax) { tx = ax + (dx * dmax) / d; ty = ay + (dy * dmax) / d; tz = az + (dz * dmax) / d; d = dmax; }
    dx /= d; dy /= d; dz /= d;
    // pole perpendicular to the reach
    const pd = px * dx + py * dy + pz * dz;
    let bx = px - dx * pd, by = py - dy * pd, bz = pz - dz * pd;
    const bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
    const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const sa = Math.sqrt(1 - ca * ca);
    const k = this.kv;
    k[0] = ax + l1 * (ca * dx + sa * bx); k[1] = ay + l1 * (ca * dy + sa * by); k[2] = az + l1 * (ca * dz + sa * bz);
    k[3] = tx; k[4] = ty; k[5] = tz;
    return k;
  }

  private ln = new Float64Array(9);
  private lr = new Float64Array(3);
  private limb(sc: Sculpt, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, r0: number, r1: number, r2: number, m: Mat) {
    const n = this.ln;
    n[0] = ax; n[1] = ay; n[2] = az; n[3] = bx; n[4] = by; n[5] = bz; n[6] = cx; n[7] = cy; n[8] = cz;
    this.lr[0] = r0; this.lr[1] = r1; this.lr[2] = r2;
    // side reference: the bend plane normal keeps the hatch running along the limb
    sc.sweep(n, 3, this.lr, this.lr, 0, 0, 1, m, 1);
  }
}
