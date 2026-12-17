// Original scene for this project (not derived from any other work).
// The fire horse: a side-plane skeleton (barrel, neck chain, head, four two-bone legs with pasterns)
// posed from the gallop phase, the rear and the leap; lofted into lit elliptic sections and drawn
// as letters, with a mane and tail of living flame that trail through the air the horse runs through.
import { Raster, RAMP, lineGlyph } from '../../dragon/raster.js';
import { glyphId, TAU, clamp } from '../../kit/math.js';
import { Cam, fire, FIRE, flameGlyph, GL, h01, hz, smooth, LOOP, W, wrapT } from './common.js';
import { Timeline, DUTY, LEG_OFF, rearW, leapW, leapU } from './timeline.js';

const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const NR = RAMP_G.length;

// ---- skeleton (body-local: x forward, y up, origin in the barrel)
const BX = [-0.93, -0.86, -0.72, -0.52, -0.25, 0.05, 0.3, 0.5, 0.68, 0.8, 0.88];
const BY = [0.15, 0.14, 0.11, 0.07, 0.02, 0.0, 0.02, 0.05, 0.0, -0.04, -0.06];
const BH = [0.05, 0.23, 0.33, 0.37, 0.355, 0.355, 0.37, 0.385, 0.33, 0.24, 0.07];
const BWD = [0.05, 0.19, 0.26, 0.29, 0.31, 0.31, 0.3, 0.27, 0.24, 0.18, 0.06];
const HIP_X = -0.53, HIP_Y = -0.03, ELB_X = 0.5, ELB_Y = -0.2, LEG_Z = 0.17;
const HL1 = 0.6, HL2 = 0.52, FL1 = 0.46, FL2 = 0.42;
const NECK_X = 0.42, NECK_Y = 0.1, NECK_SEG = 0.355, HEAD_L = 0.68;
const TAIL_X = -0.86, TAIL_Y = 0.27;

// light (world): key from the front, high, towards the viewer; half vector computed per frame
const KX = 0.5, KY = 0.62, KZ = -0.6;
const KN = Math.hypot(KX, KY, KZ);
const kx = KX / KN, ky = KY / KN, kz = KZ / KN;

const COAT_SH = [0.2, 0.035, 0.03], COAT_MID = [0.78, 0.2, 0.07], COAT_LIT = [1.0, 0.64, 0.28];

function prof(x: number, out: Float64Array) {
  let i = 1;
  while (i < BX.length - 1 && x > BX[i]) i++;
  const u = clamp((x - BX[i - 1]) / (BX[i] - BX[i - 1]), 0, 1);
  const e = u * u * (3 - 2 * u);
  out[0] = BY[i - 1] + (BY[i] - BY[i - 1]) * e;
  out[1] = BH[i - 1] + (BH[i] - BH[i - 1]) * e;
  out[2] = BWD[i - 1] + (BWD[i] - BWD[i - 1]) * e;
}

export interface HorseOpts {
  xc: number; amp: number; ph: number; z0: number; events: boolean; dt: number; dim: number; cellWorld: number;
}

/** The pose of one instant. */
class Pose {
  rootX = 0; rootY = 0; pitch = 0; cp = 1; sp = 0; hx = 0; v = 0; p = 0; wg = 1;
  neck = new Float64Array(3); headRel = 0; ear = 0; flare = 0;
  hoof = new Float64Array(12); fold = new Float64Array(4); heat = new Float64Array(4);
  // world joints of the neck chain (4 points) and segment angles (3), head angle
  nj = new Float64Array(8); na = new Float64Array(3); ha = 0;
}

export class Horse {
  private tl: Timeline;
  private o: HorseOpts;
  private P = new Pose();
  private lag: Pose[] = [];
  private readonly LAGS = 8;
  private readonly LAG_DT = 0.032;
  private cw: number; // sample spacing (world)
  // per-frame camera data
  private r!: Raster;
  private cam!: Cam;
  private vx = 0; private vy = 0; private vz = -1; private hx_ = 0; private hy_ = 0; private hz_ = 0;
  private fireX = 0; private fireY = 0; private fireZ = 0; private fireI = 0;
  private tmp = new Float64Array(4);
  private kn = new Float64Array(16); // IK results
  private t = 0;
  /** Light the horse casts on the ground (world x, z, intensity) for the background. */
  readonly glow = new Float64Array(3);

  constructor(tl: Timeline, o: HorseOpts) {
    this.tl = tl; this.o = o;
    this.cw = o.cellWorld;
    for (let i = 0; i <= this.LAGS; i++) this.lag.push(new Pose());
  }

  hx(t: number) { const o = this.o; return o.xc + o.amp * Math.sin(W * (t + o.dt) + o.ph); }
  private hxv(t: number) { const o = this.o; return o.amp * W * Math.cos(W * (t + o.dt) + o.ph); }

  /** Pose at time t (scene time; the instance's own time offset is applied here). */
  pose(t: number, P: Pose, hoofs = true) {
    const o = this.o, tl = this.tl;
    const te = t + o.dt;
    const hx = this.hx(t), hxv = this.hxv(t);
    const p = tl.phase(te), v = tl.speed(te), f = tl.freq(te);
    const wr = o.events ? rearW(te) : 0, wl = o.events ? leapW(te) : 0, wg = 1 - wr - wl;
    P.hx = hx; P.v = v + hxv; P.p = p; P.wg = wg;
    const ph = TAU * p;
    // gallop: the body rocks, front up after the hind push, high in the suspension
    const yG = 1.2 + 0.05 * Math.cos(ph - TAU * 0.93) + 0.015 * Math.cos(2 * ph);
    const pG = 0.055 * Math.sin(ph - TAU * 0.1) - 0.015;
    // rear: pivot on the hips, forehooves paw
    const pR = 0.9 + 0.05 * Math.sin(hz(1.5) * te);
    const cR = Math.cos(pR), sR = Math.sin(pR);
    const hipWx = hx + HIP_X + 0.14, hipWy = 1.0;
    const rRx = hipWx - (cR * HIP_X - sR * HIP_Y), rRy = hipWy - (sR * HIP_X + cR * HIP_Y);
    // leap
    const u = o.events ? leapU(te) : 0;
    const yL = 1.16 + 0.8 * 4 * u * (1 - u);
    const pL = 0.3 * Math.cos(Math.PI * u);
    P.rootX = hx * (wg + wl) + rRx * wr;
    P.rootY = yG * wg + rRy * wr + yL * wl;
    P.pitch = pG * wg + pR * wr + pL * wl;
    P.cp = Math.cos(P.pitch); P.sp = Math.sin(P.pitch);
    // neck chain (body-local angles), follow-the-leader lag on the bob
    for (let k = 0; k < 3; k++) {
      const pk = k === 0 ? p : tl.phase(te - 0.06 * k);
      const aG = 0.78 + 0.1 * Math.sin(TAU * pk - TAU * 0.42) - 0.03 * k;
      const aR = 0.36 + 0.07 * Math.sin(hz(1.5) * te + 1 + 0.5 * k) - 0.05 * k;
      const aL = 0.6 + 0.18 * (u - 0.5) * (k + 1) * 0.5;
      P.neck[k] = aG * wg + aR * wr + aL * wl;
    }
    P.headRel = (-1.42 - 0.08 * Math.sin(ph - TAU * 0.5)) * wg + (-1.2 + 0.14 * Math.sin(hz(0.8) * te)) * wr + (-1.35 + 0.15 * u) * wl;
    P.ear = 0.15 * Math.sin(hz(0.37) * te) + 0.1 * Math.sin(hz(1.3) * te + 1);
    P.flare = wg * Math.pow(0.5 + 0.5 * Math.cos(ph - TAU * 0.55), 3) + wr * (0.5 + 0.5 * Math.sin(hz(2.0) * te));
    // neck joints in world
    const cp = P.cp, sp = P.sp;
    let jx = P.rootX + cp * NECK_X - sp * NECK_Y, jy = P.rootY + sp * NECK_X + cp * NECK_Y;
    P.nj[0] = jx; P.nj[1] = jy;
    for (let k = 0; k < 3; k++) {
      const a = P.neck[k] + P.pitch;
      P.na[k] = a;
      jx += Math.cos(a) * NECK_SEG; jy += Math.sin(a) * NECK_SEG;
      P.nj[2 + k * 2] = jx; P.nj[3 + k * 2] = jy;
    }
    P.ha = P.na[2] + P.headRel;
    if (!hoofs) return;
    // hooves
    const Ls = Math.max(0, P.v) * DUTY / f;
    for (let i = 0; i < 4; i++) {
      const fore = i >= 2;
      const zz = (i & 1 ? LEG_Z + 0.03 : -LEG_Z - 0.03) + o.z0;
      // gallop target
      const rest = fore ? 0.6 : -0.46;
      let q = p - LEG_OFF[i]; q -= Math.floor(q);
      let gx: number, gy: number, gf: number;
      if (q < DUTY) {
        gx = hx + rest + Ls * (0.5 - q / DUTY); gy = 0; gf = 0;
        P.heat[i] = Math.exp(-(q / f) * 3.2) * wg;
      } else {
        const s = (q - DUTY) / (1 - DUTY);
        const e = s * s * (3 - 2 * s);
        gx = hx + rest + Ls * (e - 0.5) + (fore ? 0.16 * Math.sin(Math.PI * s * s) : -0.12 * Math.sin(Math.PI * s));
        gy = fore ? 0.46 * Math.pow(Math.sin(Math.PI * s), 0.7) : 0.3 * Math.sin(Math.PI * s);
        gf = Math.pow(Math.sin(Math.PI * s), 0.6) * (fore ? 1 : 0.7);
        P.heat[i] = Math.exp(-((q / f) * 3.2)) * wg;
      }
      let tx = gx * wg, ty = gy * wg, tf = gf * wg;
      if (wr > 0) {
        let lx: number, ly: number, ff: number;
        if (fore) {
          const pa = hz(1.6) * te + (i & 1 ? 2.4 : 0);
          lx = ELB_X + 0.28 + 0.17 * Math.sin(pa); ly = ELB_Y - 0.4 + 0.14 * Math.cos(pa); ff = 0.75 + 0.25 * Math.sin(pa);
          tx += (P.rootX + cR * lx - sR * ly) * wr - (P.rootX) * 0; ty += (P.rootY + sR * lx + cR * ly) * wr; tf += ff * wr;
        } else {
          tx += (hipWx + 0.2 + (i & 1 ? 0.12 : -0.04)) * wr; ty += 0; tf += 0;
        }
      }
      if (wl > 0) {
        let lx: number, ly: number, ff: number;
        if (fore) {
          const e = smooth(0.62, 0.95, u);
          lx = ELB_X + 0.02 + 0.38 * e; ly = ELB_Y - 0.5 - 0.3 * e; ff = 1 - e;
        } else {
          const a = smooth(0.0, 0.4, u), b = smooth(0.7, 1.0, u);
          lx = HIP_X - 0.62 * (1 - a) + 0.12 * a - 0.08 * b; ly = HIP_Y - 0.88 * (1 - a) - 0.68 * a - 0.18 * b; ff = 0.2 + 0.6 * a - 0.4 * b;
        }
        const c = Math.cos(P.pitch), s = Math.sin(P.pitch);
        tx += (P.rootX + c * lx - s * ly) * wl; ty += (P.rootY + s * lx + c * ly) * wl; tf += ff * wl;
      }
      P.hoof[i * 3] = tx; P.hoof[i * 3 + 1] = ty; P.hoof[i * 3 + 2] = zz; P.fold[i] = tf;
    }
  }

  /** Last frame's pose (read by the effects). */
  get pose0() { return this.P; }

  // ---------------------------------------------------------------- drawing
  draw(r: Raster, cam: Cam, t: number) {
    this.r = r; this.cam = cam; this.t = t;
    const P = this.P;
    this.pose(t, P);
    // view vector (towards the camera) and half vector
    const cyw = Math.cos(cam.yaw), syw = Math.sin(cam.yaw), cpt = Math.cos(cam.pitch), spt = Math.sin(cam.pitch);
    this.vx = syw * cpt; this.vy = -spt; this.vz = -cyw * cpt;
    const hx = kx + this.vx, hy = ky + this.vy, hzv = kz + this.vz, hl = Math.hypot(hx, hy, hzv);
    this.hx_ = hx / hl; this.hy_ = hy / hl; this.hz_ = hzv / hl;
    // the burning mane lights the horse: a flickering point light above the neck
    const nj = P.nj;
    this.fireX = (nj[2] + nj[4]) * 0.5 - 0.15; this.fireY = (nj[3] + nj[5]) * 0.5 + 0.35; this.fireZ = this.o.z0 - 0.1;
    this.fireI = 0.75 + 0.15 * Math.sin(hz(7.3) * t) + 0.1 * Math.sin(hz(11.1) * t + 1);
    this.glow[0] = this.fireX; this.glow[1] = this.o.z0; this.glow[2] = this.fireI;
    // lagged poses for the trailing fire
    for (let j = 0; j <= this.LAGS; j++) this.pose(t - j * this.LAG_DT, this.lag[j], false);
    this.drawLegs(P, true); // far legs first doesn't matter (z-buffer), but near legs get the bright rim
    this.drawBody(P);
    this.drawNeckHead(P);
    this.drawLegs(P, false);
    this.drawMane(t);
    this.drawTail(t);
  }

  // ---- shading
  private shadeCol = new Float64Array(3);
  /** Muscle ripple: a slow wave of light that runs along the coat with the stride. */
  private ripple = 1;
  /** Light a surface point; returns brightness and writes the colour into shadeCol. mat: 0 coat, 1 hoof, 2 muzzle/dark. */
  private shade(x: number, y: number, z: number, nx: number, ny: number, nz: number, mat: number, heat: number): number {
    const ndl = nx * kx + ny * ky + nz * kz;
    const ndv = nx * this.vx + ny * this.vy + nz * this.vz;
    let lum = 0.13 + 0.72 * (ndl > 0 ? ndl : 0);
    const rimB = 1 - (ndv > 0 ? ndv : 0);
    const rim = rimB * rimB * rimB * 0.8;
    // the mane's fire
    const dx = this.fireX - x, dy = this.fireY - y, dz = this.fireZ - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const nd = (nx * dx + ny * dy + nz * dz) / Math.sqrt(d2 + 1e-6);
    const fl = (nd > 0 ? nd : 0) * this.fireI / (1 + 2.2 * d2);
    const sd = nx * this.hx_ + ny * this.hy_ + nz * this.hz_;
    const spec = sd > 0.8 ? Math.pow(sd, 26) * 0.6 : 0;
    const c = this.shadeCol;
    const dim = this.o.dim;
    if (mat === 0 || mat === 2) {
      const k = mat === 2 ? 0.55 : 1;
      const a = clamp(lum * 1.7, 0, 1), b = clamp(lum * 1.7 - 1, 0, 1);
      c[0] = (COAT_SH[0] + (COAT_MID[0] - COAT_SH[0]) * a + (COAT_LIT[0] - COAT_MID[0]) * b) * k;
      c[1] = (COAT_SH[1] + (COAT_MID[1] - COAT_SH[1]) * a + (COAT_LIT[1] - COAT_MID[1]) * b) * k;
      c[2] = (COAT_SH[2] + (COAT_MID[2] - COAT_SH[2]) * a + (COAT_LIT[2] - COAT_MID[2]) * b) * k;
    } else {
      c[0] = 0.14 + 0.25 * lum; c[1] = 0.1 + 0.16 * lum; c[2] = 0.09 + 0.12 * lum;
    }
    c[0] += rim * 1.0 + fl * 0.95 + spec; c[1] += rim * 0.62 + fl * 0.42 + spec * 0.9; c[2] += rim * 0.2 + fl * 0.1 + spec * 0.7;
    if (heat > 0.02) {
      fire(0.45 + 0.55 * heat);
      c[0] += (FIRE[0] - c[0]) * heat; c[1] += (FIRE[1] - c[1]) * heat; c[2] += (FIRE[2] - c[2]) * heat;
    }
    c[0] *= dim; c[1] *= dim; c[2] *= dim;
    return clamp((lum * 1.15 + rim * 0.9 + fl * 0.7) * this.ripple + spec + heat * 0.8, 0, 1);
  }

  /**
   * One elliptic section: centre C (world), unit direction (dx, dy) in the side plane, half height h along the
   * in-plane normal, half width w across. taper tilts the normals along the direction (dr/ds).
   */
  private section(cx: number, cy: number, cz: number, dx: number, dy: number, h: number, w: number, taper: number, mat: number, ring: number, heat: number, hatch: boolean) {
    const r = this.r, cam = this.cam;
    const nxp = -dy, nyp = dx;
    const sp = this.cw * 0.66;
    const M = clamp(Math.ceil((TAU * Math.max(h, w)) / sp), 6, 120);
    const off = ring & 1 ? Math.PI / M : 0;
    let prevX = -1e9, prevY = 0;
    const vx = this.vx, vy = this.vy, vz = this.vz;
    const sh = this.shadeCol;
    for (let m = 0; m < M; m++) {
      const th = (m / M) * TAU + off;
      const s = Math.sin(th), c = Math.cos(th);
      // normal of the ellipse
      let nx = nxp * (s / h) - dx * taper, ny = nyp * (s / h) - dy * taper, nz = c / w;
      const nl = Math.hypot(nx, ny, nz);
      nx /= nl; ny /= nl; nz /= nl;
      if (nx * vx + ny * vy + nz * vz < -0.3) { prevX = -1e9; continue; }
      const x = cx + nxp * h * s, y = cy + nyp * h * s, z = cz + w * c;
      if (!r.project(x, y, z, cam.cx, cam.cy, cam.cz)) continue;
      const px = r.out[0], py = r.out[1], pz = r.out[2];
      const lum = this.shade(x, y, z, nx, ny, nz, mat, heat);
      let gl: number;
      if (hatch && lum > 0.3 && lum < 0.7 && prevX > -1e8) {
        gl = lineGlyph(px - prevX, py - prevY);
        r.put(px, py, pz, gl, sh[0] * 0.72, sh[1] * 0.72, sh[2] * 0.72);
      } else {
        gl = RAMP_G[Math.min(NR - 1, Math.floor((1 - lum) * (NR - 1) * 0.94))];
        r.put(px, py, pz, gl, sh[0], sh[1], sh[2]);
      }
      prevX = px; prevY = py;
    }
  }

  private drawBody(P: Pose) {
    const t3 = this.tmp;
    const step = this.cw * 0.62;
    const x0 = BX[0], x1 = BX[BX.length - 1];
    const n = Math.ceil((x1 - x0) / step);
    const cp = P.cp, sp = P.sp, z0 = this.o.z0;
    // breathing: the barrel swells with the stride
    const br = 1 + 0.025 * Math.sin(TAU * P.p - 2.0);
    for (let i = 0; i <= n; i++) {
      const lx = x0 + ((x1 - x0) * i) / n;
      prof(lx, t3);
      const cy = t3[0], h = t3[1] * br, w = t3[2] * br;
      prof(lx + 0.02, this.kn);
      const dh = (this.kn[1] * br - h) / 0.02;
      const wx = P.rootX + cp * lx - sp * cy, wy = P.rootY + sp * lx + cp * cy;
      // muscle relief: a faint ripple along the barrel (ribs, shoulder, hip)
      const hatch = i % 5 === 0;
      this.ripple = 0.9 + 0.1 * Math.sin(i * 0.33 - TAU * P.p);
      this.section(wx, wy, z0, cp, sp, h, w, dh * 0.8, 0, i, 0, hatch);
    }
    this.ripple = 1;
  }

  private drawNeckHead(P: Pose) {
    const nj = P.nj, z0 = this.o.z0;
    const step = this.cw * 0.62;
    const L = 3 * NECK_SEG;
    const n = Math.ceil(L / step);
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      const f = s * 3, k = Math.min(2, Math.floor(f)), q = f - k;
      const ax = nj[k * 2], ay = nj[k * 2 + 1];
      const cx = ax + Math.cos(P.na[k]) * NECK_SEG * q, cy = ay + Math.sin(P.na[k]) * NECK_SEG * q;
      // blend the direction across joints
      let a = P.na[k];
      if (q < 0.5 && k > 0) a = P.na[k - 1] + (P.na[k] - P.na[k - 1]) * (0.5 + q);
      else if (q >= 0.5 && k < 2) a = P.na[k] + (P.na[k + 1] - P.na[k]) * (q - 0.5);
      const h = 0.34 - 0.17 * s, w = 0.2 - 0.09 * s;
      // the crest is thicker on top: shift the centre up a little near the base
      const up = 0.03 * (1 - s);
      this.section(cx - Math.sin(a) * up, cy + Math.cos(a) * up, z0, Math.cos(a), Math.sin(a), h, w, 0.17 * 0.6, 0, i, 0, i % 5 === 0);
    }
    // head
    const px = nj[6], py = nj[7];
    const ha = P.ha, dx = Math.cos(ha), dy = Math.sin(ha);
    const nx = -dy, ny = dx;
    const m = Math.ceil(HEAD_L / step);
    for (let i = 0; i <= m; i++) {
      const s = i / m;
      // profile: broad jaw behind, tapering face, round muzzle
      const h = (0.165 + 0.035 * Math.exp(-Math.pow((s - 0.22) / 0.16, 2))) * (1 - 0.42 * s) * (s > 0.93 ? Math.sqrt(Math.max(0.05, (1 - s) / 0.07)) : 1);
      const w = (0.13 - 0.055 * s) * (s > 0.93 ? Math.sqrt(Math.max(0.05, (1 - s) / 0.07)) : 1);
      const down = -0.04 * Math.exp(-Math.pow((s - 0.25) / 0.18, 2)) + 0.0;
      const cx = px + dx * HEAD_L * s + nx * down, cy = py + dy * HEAD_L * s + ny * down;
      this.section(cx, cy, z0, dx, dy, h, w, s > 0.9 ? -2.5 * (s - 0.9) * 10 : 0.1, s > 0.78 ? 2 : 0, i, 0, i % 3 === 1);
    }
    const r = this.r, cam = this.cam, dim = this.o.dim;
    // ears: two pointed cones on the poll, flicking
    for (const sg of [-1, 1]) {
      const bx = px + dx * 0.06 + nx * 0.1, by = py + dy * 0.06 + ny * 0.1, bz = z0 + sg * 0.07;
      const ea = 0.35 + P.ear * (sg > 0 ? 1 : 0.7);
      const ex = bx + nx * 0.21 * Math.cos(ea) - dx * 0.21 * Math.sin(ea) * 0.5 + dx * 0.05, ey = by + ny * 0.21 * Math.cos(ea) - dy * 0.21 * Math.sin(ea) * 0.5 + dy * 0.05;
      const steps = Math.max(3, Math.ceil(0.22 / (this.cw * 0.5)));
      for (let i = 0; i <= steps; i++) {
        const q = i / steps;
        const cx = bx + (ex - bx) * q, cy = by + (ey - by) * q;
        const rr = 0.05 * (1 - q) + 0.006;
        const el = Math.hypot(ex - bx, ey - by);
        this.section(cx, cy, bz, (ex - bx) / el, (ey - by) / el, rr, rr * 0.7, 0.3, 0, i, 0, false);
      }
      // tip catches the firelight
      if (r.project(ex, ey, bz, cam.cx, cam.cy, cam.cz)) r.put(r.out[0], r.out[1], r.out[2] - 0.05, GL.caret, 1 * dim, 0.7 * dim, 0.3 * dim);
    }
    // eye: a hot gold spark with a dark socket
    {
      const ex = px + dx * 0.2 + nx * 0.06, ey = py + dy * 0.2 + ny * 0.06, ez = z0 - 0.118;
      if (r.project(ex, ey, ez, cam.cx, cam.cy, cam.cz)) {
        const ox = r.out[0], oy = r.out[1], oz = r.out[2];
        r.put(ox - 12, oy, oz - 0.04, GL.dash, 0.08 * dim, 0.02 * dim, 0.02 * dim);
        r.put(ox, oy, oz - 0.06, GL.at, 1 * dim, 0.9 * dim, 0.55 * dim);
        r.put(ox + 12, oy, oz - 0.04, GL.o, 0.9 * dim, 0.4 * dim, 0.08 * dim);
      }
    }
    // nostrils flare and breathe fire on the exhale
    for (const sg of [-1, 1]) {
      const qx = px + dx * HEAD_L * 0.95 + nx * 0.0, qy = py + dy * HEAD_L * 0.95 + ny * 0.0, qz = z0 + sg * 0.065;
      if (!r.project(qx, qy, qz - 0.02, cam.cx, cam.cy, cam.cz)) continue;
      const fl = P.flare;
      fire(0.5 + 0.5 * fl);
      r.put(r.out[0], r.out[1], r.out[2] - 0.05, fl > 0.55 ? GL.o : GL.dot, FIRE[0] * dim, FIRE[1] * dim, FIRE[2] * dim);
      if (sg < 0 && fl > 0.15) {
        // a short jet of flame and smoke from the nostril, blown back by the run
        const t = this.t;
        for (let i = 0; i < 9; i++) {
          const q = (i + 0.5) / 9;
          const tx = qx + dx * 0.15 * q - (0.28 * q * q) * (P.v * 0.35) - 0.05 * q, ty = qy + dy * 0.12 * q + 0.1 * q * q + 0.03 * Math.sin(hz(6) * t + i);
          if (!r.project(tx, ty, qz - 0.02, cam.cx, cam.cy, cam.cz)) continue;
          const heat = fl * (1 - q);
          fire(heat);
          r.put(r.out[0], r.out[1], r.out[2] - 0.05, flameGlyph(heat * 0.85), FIRE[0] * dim, FIRE[1] * dim, FIRE[2] * dim);
        }
      }
    }
  }

  /** Two-bone IK in the side plane; writes the joint into kn[0..1]. sign +1 bends forward. */
  private ik(ax: number, ay: number, tx: number, ty: number, l1: number, l2: number, sign: number, o: Float64Array, oi: number) {
    let dx = tx - ax, dy = ty - ay;
    let d = Math.hypot(dx, dy) || 1e-6;
    dx /= d; dy /= d;
    const dmax = l1 + l2 - 1e-4;
    let reach = 1;
    if (d > dmax) { d = dmax; reach = 0; }
    if (d < Math.abs(l1 - l2) + 1e-3) d = Math.abs(l1 - l2) + 1e-3;
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const px = -dy, py = dx; // perpendicular; for a downward leg this points forward
    o[oi] = ax + dx * a + px * hh * sign; o[oi + 1] = ay + dy * a + py * hh * sign;
    o[oi + 2] = ax + dx * d; o[oi + 3] = ay + dy * d;
    return reach;
  }

  private tube(x0: number, y0: number, x1: number, y1: number, z: number, r0: number, r1: number, mat: number, heat0: number, heat1: number, hatch: boolean, bulge = 0) {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1e-6;
    const ux = dx / len, uy = dy / len;
    const step = this.cw * 0.62;
    const n = Math.max(2, Math.ceil(len / step));
    for (let i = 0; i <= n; i++) {
      const q = i / n;
      const rr = r0 + (r1 - r0) * q + bulge * Math.sin(Math.PI * q);
      this.section(x0 + dx * q, y0 + dy * q, z, ux, uy, rr, rr * 0.92, (r0 - r1) / len, mat, i, heat0 + (heat1 - heat0) * q, hatch && i % 4 === 0);
    }
  }

  private drawLegs(P: Pose, far: boolean) {
    const kn = this.kn, cp = P.cp, sp = P.sp;
    for (let i = 0; i < 4; i++) {
      if (((i & 1) === 1) !== far) continue;
      const fore = i >= 2;
      const lx = fore ? ELB_X : HIP_X, ly = fore ? ELB_Y : HIP_Y;
      const ax = P.rootX + cp * lx - sp * ly, ay = P.rootY + sp * lx + cp * ly;
      const z = P.hoof[i * 3 + 2];
      const hfx = P.hoof[i * 3], hfy = P.hoof[i * 3 + 1];
      const fold = P.fold[i];
      // pastern: from fetlock down and forward to the hoof when standing; curled back when folded
      const pvx = -0.07 * (1 - fold) + 0.13 * fold, pvy = 0.21 * (1 - fold) + 0.1 * fold;
      const reach = this.ik(ax, ay, hfx + pvx, hfy + pvy, fore ? FL1 : HL1, fore ? FL2 : HL2, fore ? 1 : -1, kn, 0);
      const jx = kn[0], jy = kn[1], fx = kn[2], fy = kn[3];
      const hx = reach ? hfx : fx - pvx, hy = reach ? hfy : fy - pvy;
      const heat = P.heat[i];
      if (fore) {
        this.tube(ax, ay + 0.05, jx, jy, z, 0.1, 0.055, 0, 0, 0, true, 0.012);
        this.tube(jx, jy, fx, fy, z, 0.048, 0.038, 0, 0, heat * 0.3, false);
      } else {
        this.tube(ax, ay + 0.04, jx, jy, z, 0.14, 0.055, 0, 0, 0, true, 0.025);
        this.tube(jx, jy, fx, fy, z, 0.045, 0.038, 0, 0, heat * 0.3, false);
      }
      // fetlock, pastern, hoof
      this.tube(fx, fy, hx + (fx - hx) * 0.35, hy + (fy - hy) * 0.35, z, 0.052, 0.04, 0, heat * 0.3, heat * 0.6, false);
      const ddx = hx - fx, ddy = hy - fy, dl = Math.hypot(ddx, ddy) || 1;
      this.tube(hx - (ddx / dl) * 0.07, hy - (ddy / dl) * 0.07, hx, hy, z, 0.05, 0.065, 1, heat, heat, false);
    }
  }

  // ---------------------------------------------------------------- fire
  /** Crest point of the neck at param s (0 base .. 1 poll) for a pose, written to tmp[0..1]. */
  private crest(P: Pose, s: number, out: Float64Array) {
    const f = s * 3, k = Math.min(2, Math.floor(f)), q = f - k;
    const a = P.na[k];
    const h = 0.34 - 0.17 * s + 0.03 * (1 - s);
    out[0] = P.nj[k * 2] + Math.cos(a) * NECK_SEG * q - Math.sin(a) * h * 0.92;
    out[1] = P.nj[k * 2 + 1] + Math.sin(a) * NECK_SEG * q + Math.cos(a) * h * 0.92;
  }

  /** A flame strand along points pts (x,y,z triples, root first); heat falls along it. */
  private strand(pts: Float64Array, n: number, heat0: number, width: number, seed: number, t: number) {
    const r = this.r, cam = this.cam, dim = this.o.dim;
    const time = wrapT(t) * 15;
    for (let j = 0; j < n; j++) {
      const q = j / (n - 1);
      const fr = Math.floor(time + h01(seed, j)) % (LOOP * 15);
      const x = pts[j * 3], y = pts[j * 3 + 1], z = pts[j * 3 + 2];
      const heat = heat0 * (1 - 0.85 * q) * (0.85 + 0.3 * h01(seed * 31 + j, fr));
      fire(heat);
      const cr = FIRE[0] * dim, cg = FIRE[1] * dim, cb = FIRE[2] * dim;
      if (j + 1 < n) {
        const sx = this.r.project(x, y, z, cam.cx, cam.cy, cam.cz);
        if (sx) {
          const ax = r.out[0], ay = r.out[1], az = r.out[2];
          if (r.project(pts[j * 3 + 3], pts[j * 3 + 4], pts[j * 3 + 5], cam.cx, cam.cy, cam.cz)) {
            const bx = r.out[0], by = r.out[1];
            const ddx = bx - ax, ddy = by - ay;
            const steps = Math.min(40, Math.max(1, Math.ceil(Math.max(Math.abs(ddx) / 12, Math.abs(ddy) / 18) * 1.4)));
            const lg = lineGlyph(ddx, ddy);
            for (let k = 0; k < steps; k++) {
              const u = k / steps;
              const hh = heat * (1 - 0.15 * u);
              r.put(ax + ddx * u, ay + ddy * u, az - 0.06, hh > 0.3 ? flameGlyph(hh) : lg, cr, cg, cb);
            }
          }
        }
      }
      // body of the flame: a few licks around the core
      const wq = width * (1 - 0.7 * q) + 0.012;
      const m = 6;
      for (let k = 0; k < m; k++) {
        const a = h01(seed * 7 + k, fr + j * 3) * TAU, rr = wq * (0.4 + 0.6 * h01(seed + k * 13, fr + j));
        const ox = Math.cos(a) * rr, oy = Math.sin(a) * rr * 1.4;
        if (!r.project(x + ox, y + oy, z + ox * 0.5, cam.cx, cam.cy, cam.cz)) continue;
        const hh = heat * (0.6 + 0.4 * (1 - rr / (wq + 1e-6)));
        fire(hh);
        r.put(r.out[0], r.out[1], r.out[2] - 0.04, flameGlyph(hh * 0.95), FIRE[0] * dim, FIRE[1] * dim, FIRE[2] * dim);
      }
    }
  }

  private spts = new Float64Array(3 * 24);
  private drawMane(t: number) {
    const tl = this.tl, o = this.o;
    const NS = 15;
    const cur = this.tmp;
    const S0 = tl.dist(t + o.dt);
    for (let s = 0; s < NS; s++) {
      const u = 0.06 + (0.98 * s) / (NS - 1);
      const seed = s * 17 + 3;
      const len = 1 + 0.35 * Math.sin(s * 2.3);
      const n = this.LAGS + 1;
      for (let j = 0; j < n; j++) {
        const lp = this.lag[j];
        const tau = j * this.LAG_DT * len;
        this.crest(lp, u, cur);
        // lift the flame off the crest along its outward normal so it never hides inside the neck
        const fk = Math.min(2, Math.floor(u * 3)), na = lp.na[fk];
        const lift = 0.032 * j * (1.2 - 0.8 * Math.min(1, lp.v / 2.3));
        cur[0] -= Math.sin(na) * lift; cur[1] += Math.cos(na) * lift;
        // air drift: the run carries the flame back, heat lifts it, turbulence twists it
        const back = (S0 - tl.dist(t + o.dt - tau)) * 0.82;
        const tw = Math.sin(hz(3.1) * t - j * 0.9 + s * 1.7) * 0.05 * j / n + Math.sin(hz(5.7) * t + s * 2.9 - j * 1.3) * 0.03 * j / n;
        this.spts[j * 3] = cur[0] - back * 0.75 - tau * 0.2;
        this.spts[j * 3 + 1] = cur[1] + tau * 0.88 + tau * tau * 1.36 + tw;
        this.spts[j * 3 + 2] = o.z0 + (s & 1 ? 0.06 : -0.06) + tw * 0.8;
      }
      this.strand(this.spts, n, 0.98, 0.1, seed, t);
    }
    // forelock: a short tuft over the forehead
    {
      const P = this.P;
      const px = P.nj[6], py = P.nj[7];
      for (let j = 0; j < 5; j++) {
        const q = j / 4;
        this.spts[j * 3] = px + Math.cos(P.ha) * 0.08 * q - 0.1 * q * q * P.v * 0.3;
        this.spts[j * 3 + 1] = py + 0.12 + 0.18 * q + 0.03 * Math.sin(hz(6.1) * t + j);
        this.spts[j * 3 + 2] = o.z0 - 0.02;
      }
      this.strand(this.spts, 5, 0.95, 0.05, 99, t);
    }
  }

  private drawTail(t: number) {
    const tl = this.tl, o = this.o;
    const S0 = tl.dist(t + o.dt);
    const NS = 6;
    const P = this.P;
    // the dock: a short tapered tube out of the croup
    const rx = P.rootX + P.cp * TAIL_X - P.sp * TAIL_Y, ry = P.rootY + P.sp * TAIL_X + P.cp * TAIL_Y;
    const ta = P.pitch + Math.PI + 0.55 + 0.1 * Math.sin(TAU * P.p);
    const ex = rx + Math.cos(ta) * 0.22, ey = ry + Math.sin(ta) * 0.22;
    this.tube(rx, ry, ex, ey, o.z0, 0.07, 0.045, 0, 0.2, 0.6, false);
    for (let s = 0; s < NS; s++) {
      const n = this.LAGS + 1;
      const spread = (s / (NS - 1) - 0.5);
      for (let j = 0; j < n; j++) {
        const lp = this.lag[j];
        const tau = j * this.LAG_DT * (1.6 + 0.3 * Math.sin(s * 1.9));
        const lx = lp.rootX + lp.cp * TAIL_X - lp.sp * TAIL_Y, ly = lp.rootY + lp.sp * TAIL_X + lp.cp * TAIL_Y;
        const la = lp.pitch + Math.PI + 0.55;
        const back = (S0 - tl.dist(t + o.dt - tau)) * 0.8;
        const tw = Math.sin(hz(2.3) * t - j * 0.7 + s * 2.1) * 0.08 * j / n + Math.sin(hz(4.9) * t + s * 1.3 - j) * 0.04 * j / n;
        this.spts[j * 3] = lx + Math.cos(la) * 0.22 - back - tau * 0.4;
        this.spts[j * 3 + 1] = ly + Math.sin(la) * 0.22 + tau * 0.9 + spread * 0.25 * j / n + tw;
        this.spts[j * 3 + 2] = o.z0 + spread * 0.2 * j / n;
      }
      this.strand(this.spts, n, 0.95, 0.09, 200 + s * 11, t);
    }
  }
}
