// Original scene for this project (not derived from any other work).
// The rabbit: a swept spine (rump, haunch, waist, chest, neck), two-bone legs solved towards feet
// planted by the script, a head on a spring-lagged look, long ears driven by damped springs that
// answer the body's vertical acceleration, a puff tail and a wiggling nose.
import { Sculpt, bodyMat, mul3, type Mat } from './sculpt.js';
import { Script, LOOP, Kind, newPose, type Pose, T_STRETCH, T_BUMP, T_DROP, T_SIT, T_UP, T_JUMP, T_LAND, T_COIL } from './script.js';
import { clamp, ease, TAU, mulberry32 } from '../../kit/math.js';

const FUR: Mat = { lit: [0.88, 0.97, 0.86], dark: [0.03, 0.15, 0.13], rim: [0.6, 1.0, 0.82], hatch: 0.3, spec: 0.08, alt: [1.0, 0.97, 0.93] };
const FUR_LEG: Mat = { lit: [0.8, 0.93, 0.8], dark: [0.02, 0.12, 0.1], rim: [0.55, 0.95, 0.78], hatch: 0.3, spec: 0.0 };
const EAR: Mat = { lit: [0.86, 0.96, 0.85], dark: [0.04, 0.14, 0.12], rim: [0.7, 1.0, 0.85], hatch: 0.2, spec: 0.0, alt: [0.98, 0.7, 0.78] };
const PINK: Mat = { lit: [1.0, 0.56, 0.7], dark: [0.35, 0.06, 0.14], rim: [1.0, 0.7, 0.8], hatch: 0, spec: 0.6 };
const EYE: Mat = { lit: [0.1, 0.32, 0.22], dark: [0.0, 0.02, 0.02], rim: [0.2, 0.5, 0.4], hatch: 0, spec: 2.2 };
const TAIL: Mat = { lit: [1.0, 1.0, 0.96], dark: [0.2, 0.3, 0.28], rim: [0.8, 1, 0.9], hatch: 0.0, spec: 0.0, glow: 0.12 };

const SPR_HZ = 60;
const W = TAU / LOOP;
const NT = LOOP * SPR_HZ;
// spring channels
const C_YAW = 0, C_PITCH = 1, C_EAR = 2, C_EARV = 3, C_TWL = 4, C_TWR = 5, C_FLOP = 6, NCH = 7;

const smooth = (a: number, b: number, x: number) => ease((x - a) / (b - a));

export class Rabbit {
  private tab = new Float32Array(NT * NCH);
  readonly pose: Pose = newPose();
  private sp = newPose();
  private B = new Float64Array(9);
  private Hm = new Float64Array(9);
  private HB = new Float64Array(9);
  private nodes = new Float64Array(8 * 3);
  private ry = new Float64Array(8);
  private rz = new Float64Array(8);
  private o3 = new Float64Array(3);
  private c3 = new Float64Array(3);
  private ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  private ax = new Float64Array(9);
  /** world position of the ear tips (for the branch bump) */
  readonly earTip = new Float64Array(3);
  /** world position of the head (for petals and fireflies) */
  readonly headW = new Float64Array(3);
  private twitchT: Float64Array;

  constructor(readonly script: Script, seed: number, readonly heading: number) {
    const rnd = mulberry32((seed | 0) ^ 0x2abb17);
    // ear twitch events: [time, ear (0/1), sign]
    const n = 26;
    this.twitchT = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) { this.twitchT[i * 3] = (i + rnd() * 0.8) * (LOOP / n); this.twitchT[i * 3 + 1] = rnd() < 0.5 ? 0 : 1; this.twitchT[i * 3 + 2] = rnd() < 0.5 ? -1 : 1; }
    this.integrate(rnd);
  }

  /** Targets for the spring channels at time t (loop time). */
  private targets(t: number, p: Pose, out: Float64Array, lookSeed: Float64Array) {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    // head look: rests look around, hops look ahead, sitting looks at us then up at the branch
    let yaw = 0, pitch = 0.0, ear = 0.32;
    if (p.kind === Kind.REST) {
      const slot = Math.floor(tt / 2.3);
      const v = lookSeed[slot % lookSeed.length];
      yaw = v < 0.4 ? 0.55 : v < 0.6 ? -0.25 : 0.1;
      pitch = v > 0.8 ? -0.25 : 0.05;
      ear = v < 0.3 ? 0.15 : 0.38;
    } else if (p.kind === Kind.HOP) {
      yaw = 0.05; pitch = -0.05; ear = 0.55 + 0.25 * Math.sin(Math.PI * p.hopP);
    } else if (p.kind === Kind.SIT) {
      const look = smooth(T_STRETCH - 1.4, T_STRETCH - 0.2, tt) * (1 - smooth(T_DROP, T_DROP + 0.4, tt));
      yaw = 0.5 * (1 - look) * smooth(T_SIT, T_UP, tt) - 0.05 * look;
      pitch = 0.1 + 0.55 * look - 0.2 * smooth(T_DROP, T_COIL, tt);
      ear = 0.08 + 0.12 * look + 0.5 * smooth(T_BUMP, T_BUMP + 0.2, tt) * (1 - smooth(T_DROP, T_COIL + 0.2, tt)) + 0.5 * smooth(T_COIL, T_JUMP, tt);
    } else if (p.kind === Kind.JUMP) {
      yaw = 0; pitch = 0.1; ear = 0.95;
    }
    out[C_YAW] = yaw; out[C_PITCH] = pitch; out[C_EAR] = ear;
    // ear twitch: a quick turn of one ear
    let twl = 0, twr = 0;
    for (let i = 0; i < this.twitchT.length; i += 3) {
      const d = tt - this.twitchT[i];
      if (d > 0 && d < 0.9) { const k = Math.sin(Math.PI * d / 0.9) * this.twitchT[i + 2] * 0.85; if (this.twitchT[i + 1] === 0) twl += k; else twr += k; }
    }
    // ears turn back during the hop flight, forward when sitting
    if (p.kind === Kind.SIT) { twl -= 0.3; twr -= 0.3; }
    out[C_TWL] = twl; out[C_TWR] = twr;
  }

  /** Integrate the springs over three loops and keep the last, so the table is periodic. */
  private integrate(rnd: () => number) {
    const look = new Float64Array(64);
    for (let i = 0; i < look.length; i++) look[i] = rnd();
    const x = new Float64Array(NCH), v = new Float64Array(NCH), tg = new Float64Array(NCH);
    const sub = 4, dt = 1 / (SPR_HZ * sub);
    const p = this.sp;
    let prevLift = 0, prevV = 0;
    // stiffness and damping per channel
    const K = [40, 40, 90, 0, 160, 160, 120];
    const Cd = [11, 11, 9, 0, 14, 14, 7];
    for (let lap = 0; lap < 3; lap++) {
      for (let i = 0; i < NT; i++) {
        for (let s = 0; s < sub; s++) {
          const t = (i * sub + s) * dt;
          this.script.pose(t, p);
          this.targets(t, p, tg, look);
          // vertical acceleration of the body drives the ear flop
          const lv = (p.lift - prevLift) / dt;
          const acc = clamp((lv - prevV) / dt, -60, 60);
          prevLift = p.lift; prevV = lv;
          for (let c = 0; c < NCH; c++) {
            if (c === C_EARV) continue;
            let a = K[c] * (tg[c] - x[c]) - Cd[c] * v[c];
            if (c === C_FLOP) a = K[c] * (0 - x[c]) - Cd[c] * v[c] - acc * 0.9;
            v[c] += a * dt; x[c] += v[c] * dt;
          }
        }
        if (lap === 2) for (let c = 0; c < NCH; c++) this.tab[i * NCH + c] = x[c];
      }
    }
  }

  private ch(t: number, c: number): number {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const f = tt * SPR_HZ;
    const i = Math.floor(f), j = (i + 1) % NT, q = f - i;
    return this.tab[(i % NT) * NCH + c] * (1 - q) + this.tab[j * NCH + c] * q;
  }

  /** world x of the body centre at time t */
  x(t: number): number { this.script.pose(t, this.sp); return this.sp.X; }

  draw(sc: Sculpt, t: number, worldX: number, z0: number) {
    const p = this.pose;
    this.script.pose(t, p);
    const B = this.B;
    bodyMat(this.heading + p.spin, 0, p.roll, B);
    // the twist turns about the body's own axis, not the ground: shift the frame origin to keep that axis fixed
    const yc = 0.36 + p.lift;
    const ox = worldX - B[1] * yc, oy = yc - B[4] * yc, oz = z0 - B[7] * yc;
    sc.frame(ox, oy, oz, B);

    // ---- spine in local coordinates
    const c = p.crouch, u = p.upright, s = p.stretch;
    let Hx = -0.30 + 0.03 * c + 0.03 * u, Hy = 0.37 - 0.1 * c - 0.06 * u;
    const a = -0.11 + u * (1.08 + 0.25 * s) - 0.04 * c;
    const sl = 0.6 * (1 - 0.14 * c) - 0.1 * u + 0.12 * s;
    let Cx = Hx + sl * Math.cos(a), Cy = Hy + sl * Math.sin(a);
    // pitch about a pivot near the middle, then lift (and the stretch onto the toes)
    const P = p.pitch, cp = Math.cos(P), spn = Math.sin(P);
    const pvx = 0, pvy = 0.33;
    const lift = p.lift + 0.1 * s;
    const rx = (x: number, y: number) => pvx + (x - pvx) * cp - (y - pvy) * spn;
    const ry = (x: number, y: number) => pvy + (x - pvx) * spn + (y - pvy) * cp + lift;
    let t0 = rx(Hx, Hy), t1 = ry(Hx, Hy); Hx = t0; Hy = t1;
    t0 = rx(Cx, Cy); t1 = ry(Cx, Cy); Cx = t0; Cy = t1;
    let dx = Cx - Hx, dy = Cy - Hy;
    const dl = Math.hypot(dx, dy); dx /= dl; dy /= dl;
    const px = -dy, py = dx; // perpendicular (up for a level spine)
    const arch = 0.09 + 0.09 * c - 0.05 * u;
    const Mx = (Hx + Cx) / 2 + px * arch, My = (Hy + Cy) / 2 + py * arch;
    // head
    const aRel = a + 0.11 + P;
    const ha = aRel * 0.52;
    const hox = 0.27 - 0.04 * c, hoy = 0.36 - 0.06 * c;
    const Ex = Cx + hox * Math.cos(ha) - hoy * Math.sin(ha), Ey = Cy + hox * Math.sin(ha) + hoy * Math.cos(ha) + 0.04 * s;

    const N = this.nodes, RY = this.ry, RZ = this.rz;
    const setN = (i: number, x: number, y: number, r: number, wz: number) => { N[i * 3] = x; N[i * 3 + 1] = y; N[i * 3 + 2] = 0; RY[i] = r; RZ[i] = r * wz; };
    setN(0, Hx - 0.36 * dx - 0.02 * px, Hy - 0.36 * dy - 0.02 * py, 0.07, 0.85);
    setN(1, Hx - 0.21 * dx + 0.02 * px, Hy - 0.21 * dy + 0.02 * py, 0.29, 0.86);
    setN(2, Hx, Hy, 0.34 * (1 + 0.05 * c + 0.06 * u), 0.9);
    setN(3, Mx, My, 0.26, 0.8);
    setN(4, Cx, Cy, 0.235, 0.85);
    setN(5, Cx + 0.72 * (Ex - Cx), Cy + 0.72 * (Ey - Cy) - 0.02, 0.145, 1.0);
    // belly is the lighter colour
    sc.sweep(N, 6, RY, RZ, 0, 0, 1, FUR, -1, (_q, an) => { const ca = Math.cos(an); return ca < -0.35 ? clamp((-ca - 0.35) * 2.5, 0, 1) : 0; });

    // ---- tail
    const tailX = Hx - 0.36 * dx + 0.06 * px, tailY = Hy - 0.36 * dy + 0.06 * py + 0.02 * Math.sin(t * W * 30);
    sc.ellipsoid(tailX - 0.02 * dx, tailY + 0.02, 0, this.ID, 0.105, 0.1, 0.095, TAIL, -1);

    // ---- legs (near side first is not needed: the z-buffer sorts)
    for (const side of [-1, 1]) {
      const z = 0.17 * side;
      // hind leg
      const hipX = Hx + 0.05 * dx - 0.09 * px, hipY = Hy + 0.05 * dy - 0.09 * py;
      const toeX0 = side < 0 ? p.hx : p.hx2, toeY0 = side < 0 ? p.hy : p.hy2, hAng = side < 0 ? p.hAng : p.hAng2;
      const kick = p.kick;
      const toeX = toeX0 - 0.34 * kick, toeY = toeY0 + 0.1 * kick;
      const fl = 0.31;
      const ang = hAng + kick * 0.5;
      const heelX = toeX - fl * Math.cos(ang), heelY = toeY + fl * Math.sin(ang);
      const knee = this.ik(hipX, hipY, heelX, heelY, 0.3, 0.34, 1);
      this.leg(sc, hipX, hipY, knee[0], knee[1], heelX, heelY, z, 0.14, 0.085, 0.06, 0.045);
      // long hind foot
      this.ax[0] = toeX - heelX; this.ax[1] = toeY - heelY; this.ax[2] = 0;
      const al = Math.hypot(this.ax[0], this.ax[1]) || 1; this.ax[0] /= al; this.ax[1] /= al;
      this.ax[3] = -this.ax[1]; this.ax[4] = this.ax[0]; this.ax[5] = 0; this.ax[6] = 0; this.ax[7] = 0; this.ax[8] = 1;
      sc.ellipsoid((toeX + heelX) / 2, (toeY + heelY) / 2 + 0.035, z * 1.05, this.ax, 0.185, 0.05, 0.06, FUR_LEG, -1);
      // thigh bulge
      this.ax[0] = dx; this.ax[1] = dy; this.ax[2] = 0; this.ax[3] = px; this.ax[4] = py; this.ax[5] = 0; this.ax[6] = 0; this.ax[7] = 0; this.ax[8] = 1;
      sc.ellipsoid(Hx + 0.02 * dx - 0.06 * px, Hy + 0.02 * dy - 0.06 * py, z * 0.98, this.ax, 0.24, 0.22, 0.15, FUR, -1);
      // front leg
      const shX = Cx + 0.05 * dx - 0.15 * px, shY = Cy + 0.05 * dy - 0.15 * py;
      let fx = side < 0 ? p.fxL : p.fxR, fy = side < 0 ? p.fyL : p.fyR;
      // tucked: paws hang in front of the chest
      const tk = p.tuck;
      const tux = Cx + 0.2 * Math.cos(a * 0.4) + 0.06 * side * 0, tuy = Cy - 0.14 + 0.05 * Math.sin(a);
      fx += (tux - fx) * tk; fy += (tuy - fy) * tk;
      const elbow = this.ik(shX, shY, fx, fy + 0.03, 0.21, 0.23, -1);
      this.leg(sc, shX, shY, elbow[0], elbow[1], fx, fy + 0.03, z * 0.62, 0.075, 0.05, 0.045, 0.04);
      this.ax[0] = 1; this.ax[1] = 0; this.ax[2] = 0; this.ax[3] = 0; this.ax[4] = 1; this.ax[5] = 0; this.ax[6] = 0; this.ax[7] = 0; this.ax[8] = 1;
      sc.ellipsoid(fx + 0.03, fy + 0.035, z * 0.62, this.ax, 0.07, 0.038, 0.045, FUR_LEG, -1);
    }

    // ---- head frame: body frame * (yaw, pitch) of the look
    const yawH = this.ch(t, C_YAW) * (1 - 0.6 * ease(p.spin / TAU * 2 > 1 ? 1 : 0));
    const pitchH = this.ch(t, C_PITCH) + 0.35 * P - aRel * 0.25;
    bodyMat(yawH, pitchH, 0, this.Hm);
    mul3(B, this.Hm, this.HB);
    // head origin in world
    const o = this.o3;
    o[0] = ox + B[0] * Ex + B[1] * Ey; o[1] = oy + B[3] * Ex + B[4] * Ey; o[2] = oz + B[6] * Ex + B[7] * Ey;
    this.headW[0] = o[0]; this.headW[1] = o[1]; this.headW[2] = o[2];
    sc.frame(o[0], o[1], o[2], this.HB);
    const I = this.ID;
    sc.ellipsoid(0, 0, 0, I, 0.23, 0.185, 0.17, FUR, -1);
    sc.ellipsoid(0.15, -0.055, 0, I, 0.115, 0.1, 0.115, FUR, -1, (ct) => (ct > 0.2 ? 0.4 : 0));
    sc.ellipsoid(0.03, -0.075, -0.085, I, 0.12, 0.09, 0.08, FUR, -1);
    sc.ellipsoid(0.03, -0.075, 0.085, I, 0.12, 0.09, 0.08, FUR, -1);
    // nose with a sniffing wiggle
    const wig = 0.012 * p.sniff * Math.sin(t * W * 363) * (0.5 + 0.5 * Math.sin(t * W * 26));
    sc.ellipsoid(0.255, -0.03 + wig, 0, I, 0.03, 0.026, 0.035, PINK, -1);
    // eyes
    for (const sd of [-1, 1]) {
      sc.ellipsoid(0.075, 0.04, sd * 0.128, I, 0.05, 0.045, 0.03, EYE, -1);
      // glint
      sc.lp(0.095, 0.06, sd * 0.155, this.c3);
      const sx = this.c3[0], sy = this.c3[1], sz = this.c3[2];
      const oo = this.o3;
      if (sc.scr(sx, sy, sz - 0.02, oo)) sc.r.put(oo[0], oo[1], sz - 0.05, 10 /* '*' */, 0.95, 1, 0.95);
    }
    // whiskers
    for (const sd of [-1, 1]) for (let w = 0; w < 2; w++) {
      sc.lp(0.21, -0.07 + w * 0.025, sd * 0.06, this.c3);
      const ax = this.c3[0], ay = this.c3[1], az = this.c3[2];
      sc.lp(0.34 + 0.02 * w, -0.1 + w * 0.06 + wig, sd * (0.2 + 0.03 * w), this.c3);
      sc.line(ax, ay, az - 0.01, this.c3[0], this.c3[1], this.c3[2] - 0.01, 0.45, 0.6, 0.55);
    }
    // ears
    const earBack = this.ch(t, C_EAR), flop = this.ch(t, C_FLOP);
    for (const sd of [-1, 1]) {
      const tw = this.ch(t, sd < 0 ? C_TWL : C_TWR);
      this.ear(sc, t, sd, earBack, flop, tw, p);
    }
  }

  private kn = new Float64Array(2);
  /** Two-bone IK in the leg plane: returns the middle joint. bend = +1 knee forward, -1 elbow back. */
  private ik(ax: number, ay: number, bx: number, by: number, l1: number, l2: number, bend: number): Float64Array {
    let dx = bx - ax, dy = by - ay;
    let d = Math.hypot(dx, dy) || 1e-6;
    const dmax = l1 + l2 - 1e-3;
    if (d > dmax) { dx *= dmax / d; dy *= dmax / d; d = dmax; }
    const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const al = Math.acos(ca) * bend;
    const base = Math.atan2(dy, dx);
    this.kn[0] = ax + l1 * Math.cos(base + al); this.kn[1] = ay + l1 * Math.sin(base + al);
    return this.kn;
  }

  private ln = new Float64Array(9);
  private lr1 = new Float64Array(3);
  private lr2 = new Float64Array(3);
  private leg(sc: Sculpt, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, z: number, r0: number, r1: number, r2: number, r3: number) {
    const n = this.ln;
    n[0] = ax; n[1] = ay; n[2] = z; n[3] = bx; n[4] = by; n[5] = z; n[6] = cx; n[7] = cy; n[8] = z;
    this.lr1[0] = r0; this.lr1[1] = r1; this.lr1[2] = r3;
    this.lr2[0] = r0 * 0.85; this.lr2[1] = r1 * 0.8; this.lr2[2] = r3 * 0.9;
    void r2;
    sc.sweep(n, 3, this.lr1, this.lr2, 0, 0, 1, FUR_LEG, 1);
  }

  private en = new Float64Array(6 * 3);
  private ery = Float64Array.from([0.04, 0.068, 0.078, 0.066, 0.042, 0.01]);
  private erz = Float64Array.from([0.03, 0.028, 0.026, 0.022, 0.016, 0.008]);
  private ear(sc: Sculpt, t: number, sd: number, back: number, flop: number, twist: number, p: Pose) {
    const n = this.en;
    const bx = -0.07, by = 0.13, bz = sd * 0.065;
    const L = 0.6;
    const splay = (0.14 + 0.18 * clamp(back - 0.3, 0, 1)) * sd;
    // each ear is a chain of 5 segments; bend grows to the tip (flop and a little wind)
    let ang = back, x = bx, y = by, z = bz;
    n[0] = x; n[1] = y; n[2] = z;
    const wind = 0.04 * Math.sin(t * W * 16 + sd) + 0.03 * Math.sin(t * W * 31 + 2 * sd);
    for (let i = 1; i < 6; i++) {
      const q = i / 5;
      ang += (flop * 0.35 + wind) * q + (p.kind === Kind.JUMP ? 0.1 * q : 0);
      const seg = L / 5;
      x += -Math.sin(ang) * seg; y += Math.cos(ang) * seg; z += Math.sin(splay) * seg * (0.7 + 0.3 * q);
      n[i * 3] = x; n[i * 3 + 1] = y; n[i * 3 + 2] = z;
    }
    // face normal: forward and outward, turned by the twitch
    const tw = twist * sd + 0.35;
    const fx = Math.cos(tw), fz = Math.sin(tw) * sd;
    sc.sweep(n, 6, this.ery, this.erz, fx, 0, fz, EAR, 1, (q, an) => {
      const sa = Math.sin(an), ca = Math.cos(an);
      return sa > 0.35 && Math.abs(ca) < 0.5 && q > 0.1 && q < 0.85 ? 0.55 : 0;
    });
    if (sd > 0) { sc.lp(x, y, z, this.c3); sc.camToWorld(this.c3); this.earTip[0] = this.c3[0]; this.earTip[1] = this.c3[1]; this.earTip[2] = this.c3[2]; }
  }
}

export { T_BUMP, T_LAND, T_JUMP };
