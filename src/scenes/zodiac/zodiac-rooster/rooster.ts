// Original scene for this project (not derived from any other work).
// The metal rooster: an egg-shaped body with a puffed breast, a Bezier neck under a cape of hackle
// feathers, a head with a serrated comb, wattles and a beak that opens to crow, folded wings that
// beat, two scaled legs with spurs walking a strut (with the head bob), and a fountain of sickle tail
// feathers like sharpened blades. Every surface reflects the dawn sky: polished metal with glints.
import { Raster, RAMP, lineGlyph } from '../../dragon/raster.js';
import { glyphId, TAU, clamp } from '../../kit/math.js';
import { env, ENV, GL, hz, smooth, W, wrapT, SUN } from './common.js';
import { Timeline, DUTY, crowW, wingOpen } from './timeline.js';
import type { Cam } from './cam.js';

const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const NR = RAMP_G.length;

// body profile (pitched body frame: x forward, y up; origin at the body centre)
const BX = [-0.35, -0.3, -0.18, -0.02, 0.12, 0.22, 0.29, 0.33];
const BY = [0.07, 0.06, 0.03, 0.0, -0.01, 0.01, 0.05, 0.09];
const BH = [0.04, 0.12, 0.18, 0.2, 0.2, 0.18, 0.13, 0.05];
const BWD = [0.04, 0.11, 0.155, 0.17, 0.165, 0.15, 0.11, 0.04];

// material tints: silver, white gold, steel blue, rose gold, pale gold, dark
const TINT = [
  [0.9, 0.94, 1.0], [1.0, 0.9, 0.66], [0.52, 0.7, 1.0], [1.0, 0.56, 0.44], [1.0, 0.84, 0.5], [0.25, 0.27, 0.32],
];

export interface RoosterOpts { cellWorld: number; size: number; dim: number; dt: number; events: boolean; z0: number; xOff: number; tl: Timeline }

function prof(x: number, out: Float64Array) {
  let i = 1;
  while (i < BX.length - 1 && x > BX[i]) i++;
  const u = clamp((x - BX[i - 1]) / (BX[i] - BX[i - 1]), 0, 1);
  const e = u * u * (3 - 2 * u);
  out[0] = BY[i - 1] + (BY[i] - BY[i - 1]) * e;
  out[1] = BH[i - 1] + (BH[i] - BH[i - 1]) * e;
  out[2] = BWD[i - 1] + (BWD[i] - BWD[i - 1]) * e;
}

export class Rooster {
  private o: RoosterOpts;
  private r!: Raster;
  private cam!: Cam;
  private cw: number;
  // frame of the bird: position on the ground and heading
  private X = 0; private Z = 0; private ch = 1; private sh = 0;
  // body pose
  private bodyY = 0.5; private pc = 1; private ps = 0; private pitch = 0;
  private vx = 0; private vy = 0; private vz = -1;
  private t = 0;
  private tmp = new Float64Array(8);
  private col = new Float64Array(3);
  /** Screen position (cells) of the head, for the crow's shock ring. */
  readonly head = new Float64Array(3);
  /** World position of the body (for the feather burst). */
  readonly bodyW = new Float64Array(3);

  constructor(o: RoosterOpts) { this.o = o; this.cw = o.cellWorld / o.size; }

  // ---------------------------------------------------------------- transforms
  /** Rooster frame (heading aligned, ground at y = 0, before scaling) to world. */
  private w(x: number, y: number, z: number, out: Float64Array, o = 0) {
    const s = this.o.size;
    out[o] = this.X + (x * this.ch - z * this.sh) * s;
    out[o + 1] = y * s;
    out[o + 2] = this.Z + (x * this.sh + z * this.ch) * s;
  }
  /** Pitched body frame to rooster frame (x, y only). */
  private bx(x: number, y: number) { return this.pc * x - this.ps * y; }
  private by(x: number, y: number) { return this.ps * x + this.pc * y + this.bodyY; }

  // ---------------------------------------------------------------- shading
  /** Shade a point with rooster-frame normal (nx, ny, nz); writes colour to col, returns brightness. */
  private shade(nx: number, ny: number, nz: number, mat: number, glint: number): number {
    // normal to world
    const wx = nx * this.ch - nz * this.sh, wy = ny, wz = nx * this.sh + nz * this.ch;
    const vx = this.vx, vy = this.vy, vz = this.vz;
    const nv = wx * vx + wy * vy + wz * vz;
    // reflection of the view ray
    const rx = 2 * nv * wx - vx, ry = 2 * nv * wy - vy, rz = 2 * nv * wz - vz;
    env(rx, ry, rz);
    const tint = TINT[mat];
    const key = Math.max(0, -0.35 * wx + 0.6 * wy - 0.7 * wz) * 1.6; // soft sky fill from the front
    const back = Math.max(0, wx * SUN[0] + wy * SUN[1] + wz * SUN[2]);
    const rimB = 1 - Math.abs(nv);
    const rim = rimB * rimB * rimB * (0.35 + 0.9 * back);
    const metal = mat === 5 ? 0.25 : 0.95;
    const dim = this.o.dim;
    const c = this.col;
    c[0] = (ENV[0] * metal + key * 0.22 + rim * 1.0) * tint[0] + glint;
    c[1] = (ENV[1] * metal + key * 0.24 + rim * 0.9) * tint[1] + glint;
    c[2] = (ENV[2] * metal + key * 0.28 + rim * 0.7) * tint[2] + glint * 0.9;
    c[0] *= dim; c[1] *= dim; c[2] *= dim;
    return clamp((0.3 * c[0] + 0.5 * c[1] + 0.2 * c[2]) / Math.max(0.35, dim) * 1.05, 0, 1);
  }

  private putW(x: number, y: number, z: number, gl: number, cr: number, cg: number, cb: number, bias = 0) {
    const t = this.tmp, r = this.r, c = this.cam;
    this.w(x, y, z, t);
    if (!r.project(t[0], t[1], t[2], c.cx, c.cy, c.cz)) return false;
    return r.put(r.out[0], r.out[1], r.out[2] + bias, gl, cr, cg, cb);
  }

  /**
   * An elliptic section in the rooster frame: centre, unit direction (dx, dy) in the side plane, half height h
   * along the in-plane normal, half width w across. pat chooses the surface pattern (0 plain, 1 feather scales,
   * 2 streaks along the direction).
   */
  private section(cx: number, cy: number, cz: number, dx: number, dy: number, h: number, w: number, taper: number, mat: number, ring: number, pat: number) {
    const r = this.r, cam = this.cam, t3 = this.tmp;
    const nxp = -dy, nyp = dx;
    const sp = this.cw * 0.6;
    const M = clamp(Math.ceil((TAU * Math.max(h, w)) / sp), 6, 100);
    const off = ring & 1 ? Math.PI / M : 0;
    const c = this.col;
    // view vector in the rooster frame for a quick back-face test
    const lvx = this.vx * this.ch + this.vz * this.sh, lvz = -this.vx * this.sh + this.vz * this.ch, lvy = this.vy;
    const lineG = lineGlyph(dx * this.ch, -dy); // rough screen direction of the streaks
    for (let m = 0; m < M; m++) {
      const th = (m / M) * TAU + off;
      const s = Math.sin(th), co = Math.cos(th);
      let nx = nxp * (s / h) - dx * taper, ny = nyp * (s / h) - dy * taper, nz = co / w;
      const nl = Math.hypot(nx, ny, nz);
      nx /= nl; ny /= nl; nz /= nl;
      if (nx * lvx + ny * lvy + nz * lvz < -0.3) continue;
      const x = cx + nxp * h * s, y = cy + nyp * h * s, z = cz + w * co;
      this.w(x, y, z, t3);
      if (!r.project(t3[0], t3[1], t3[2], cam.cx, cam.cy, cam.cz)) continue;
      let glint = 0;
      if (pat === 2) {
        // a glint that runs along the streaks
        const ph = wrapT(this.t) * 0.25 + ring * 0.031 + m * 0.013;
        const f = ph - Math.floor(ph);
        glint = f < 0.06 ? (1 - f / 0.06) * 0.5 : 0;
      }
      const lum = this.shade(nx, ny, nz, mat, glint);
      let gl: number;
      if (pat === 1) {
        // overlapping feather scales: a darker edge where rows of feathers meet
        const fy = (th / TAU) * Math.max(6, Math.round((TAU * Math.max(h, w)) / 0.05));
        const fr = fy - Math.floor(fy);
        if ((ring % 6 === 0 || fr < 0.1) && lum > 0.25 && lum < 0.8) {
          gl = ring % 6 === 0 ? GL.v : (ring >> 2) & 1 ? GL.slash : GL.bslash;
          r.put(r.out[0], r.out[1], r.out[2], gl, c[0] * 0.7, c[1] * 0.7, c[2] * 0.75);
          continue;
        }
      } else if (pat === 2 && (m & 1) && lum > 0.2 && lum < 0.8) {
        r.put(r.out[0], r.out[1], r.out[2], lineG, c[0] * 0.85, c[1] * 0.85, c[2] * 0.85);
        continue;
      }
      gl = RAMP_G[Math.min(NR - 1, Math.floor((1 - lum) * (NR - 1) * 0.94))];
      r.put(r.out[0], r.out[1], r.out[2], gl, c[0], c[1], c[2]);
    }
  }

  /** A flat blade (feather) along points pts (rooster frame triples), width wid(s), normal from (side). */
  private blade(pts: Float64Array, n: number, w0: number, w1: number, wx: number, wy: number, wz: number, mat: number, glintPh: number) {
    const r = this.r, cam = this.cam, t3 = this.tmp, c = this.col;
    for (let j = 0; j + 1 < n; j++) {
      const ax = pts[j * 3], ay = pts[j * 3 + 1], az = pts[j * 3 + 2];
      const bx = pts[j * 3 + 3], by = pts[j * 3 + 4], bz = pts[j * 3 + 5];
      let tx = bx - ax, ty = by - ay, tz = bz - az;
      const tl = Math.hypot(tx, ty, tz) || 1e-6;
      tx /= tl; ty /= tl; tz /= tl;
      // ribbon normal = tangent x width direction
      let nx = ty * wz - tz * wy, ny = tz * wx - tx * wz, nz = tx * wy - ty * wx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      // face the viewer
      const lvx = this.vx * this.ch + this.vz * this.sh, lvz = -this.vx * this.sh + this.vz * this.ch;
      if (nx * lvx + ny * this.vy + nz * lvz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const q = j / (n - 1);
      let gph = glintPh - q;
      gph -= Math.floor(gph);
      const glint = gph < 0.07 ? (1 - gph / 0.07) * 0.9 : 0;
      const lum = this.shade(nx, ny, nz, mat, glint);
      const wid = w0 + (w1 - w0) * q;
      const steps = Math.max(1, Math.ceil(tl / (this.cw * 0.7)));
      const across = Math.max(1, Math.ceil((2 * wid) / (this.cw * 0.8)));
      // screen direction of the shaft for the edge strokes
      this.w(ax, ay, az, t3, 0); this.w(bx, by, bz, t3, 3);
      if (!r.project(t3[0], t3[1], t3[2], cam.cx, cam.cy, cam.cz)) continue;
      const sx0 = r.out[0], sy0 = r.out[1];
      if (!r.project(t3[3], t3[4], t3[5], cam.cx, cam.cy, cam.cz)) continue;
      const lg = lineGlyph(r.out[0] - sx0, r.out[1] - sy0);
      for (let i = 0; i < steps; i++) {
        const u = i / steps;
        const px = ax + (bx - ax) * u, py = ay + (by - ay) * u, pz = az + (bz - az) * u;
        for (let k = 0; k <= across; k++) {
          const v = (k / across) * 2 - 1;
          const x = px + wx * wid * v, y = py + wy * wid * v, z = pz + wz * wid * v;
          this.w(x, y, z, t3);
          if (!r.project(t3[0], t3[1], t3[2], cam.cx, cam.cy, cam.cz)) continue;
          const edge = Math.abs(v) > 0.7;
          const l = lum * (edge ? 0.8 : 1);
          const gl = edge || (l < 0.55 && glint < 0.2) ? lg : RAMP_G[Math.min(NR - 1, Math.floor((1 - l) * (NR - 1) * 0.94))];
          const k2 = edge ? 0.8 : 1;
          r.put(r.out[0], r.out[1], r.out[2], gl, c[0] * k2, c[1] * k2, c[2] * k2);
        }
      }
    }
  }

  private pts = new Float64Array(3 * 24);
  private ik = new Float64Array(4);

  // ---------------------------------------------------------------- draw
  draw(r: Raster, cam: Cam, t: number) {
    this.r = r; this.cam = cam; this.t = t;
    const o = this.o, tl = o.tl;
    const te = t + o.dt;
    this.X = tl.posX(te) * o.size + o.xOff; this.Z = o.z0;
    const hd = tl.heading(te);
    this.ch = Math.cos(hd); this.sh = Math.sin(hd);
    const cyw = Math.cos(cam.yaw), syw = Math.sin(cam.yaw), cpt = Math.cos(cam.pitch), spt = Math.sin(cam.pitch);
    this.vx = syw * cpt; this.vy = -spt; this.vz = -cyw * cpt;
    const cw = o.events ? crowW(te) : 0;
    const wo = o.events ? wingOpen(te) : 0;
    const p = tl.phase(te), f = tl.freq(te), v = tl.speed(te), act = tl.activity(te);
    const ph = TAU * p;
    // body: bobs twice a stride, rocks side to side; puffs up and rears back to crow
    this.bodyY = 0.44 + 0.012 * Math.cos(2 * ph) * act + 0.03 * cw - 0.02 * wo;
    this.pitch = 0.32 + 0.03 * Math.sin(2 * ph + 1) * act + 0.42 * cw + 0.15 * wo;
    this.pc = Math.cos(this.pitch); this.ps = Math.sin(this.pitch);
    const roll = 0.03 * Math.sin(ph) * act;
    this.bodyW[0] = this.X; this.bodyW[1] = this.bodyY * o.size; this.bodyW[2] = this.Z;
    this.drawLegs(p, f, v, act);
    this.drawBody(roll);
    this.drawTail(te, p, act, cw);
    this.drawWings(wo, cw, roll);
    this.drawNeckHead(te, p, f, v, act, cw);
  }

  private drawBody(roll: number) {
    const t3 = this.tmp;
    const step = this.cw * 0.6;
    const x0 = BX[0], x1 = BX[BX.length - 1];
    const n = Math.ceil((x1 - x0) / step);
    for (let i = 0; i <= n; i++) {
      const lx = x0 + ((x1 - x0) * i) / n;
      prof(lx, t3);
      const cy = t3[0], h = t3[1], w = t3[2];
      prof(lx + 0.01, t3);
      const dh = (t3[1] - h) / 0.01;
      this.section(this.bx(lx, cy), this.by(lx, cy), roll * (cy + 0.1), this.pc, this.ps, h, w, dh * 0.7, 0, i, 1);
    }
  }

  private drawLegs(p: number, f: number, v: number, act: number) {
    const ik = this.ik;
    const Ls = f > 0.05 ? (v / this.o.size) * DUTY / f : 0;
    for (let leg = 0; leg < 2; leg++) {
      const side = leg ? 1 : -1;
      const hz0 = side * 0.075;
      // hip in the rooster frame (from the pitched body)
      const hx = this.bx(-0.02, -0.12), hy = this.by(-0.02, -0.12);
      let q = p - leg * 0.5; q -= Math.floor(q);
      let fx: number, fy: number, curl: number;
      const rest = 0.02;
      if (q < DUTY || act < 0.02) {
        fx = rest + Ls * (0.5 - q / DUTY) * (act > 0.02 ? 1 : 0); fy = 0; curl = 0;
      } else {
        const s = (q - DUTY) / (1 - DUTY);
        const e = s * s * (3 - 2 * s);
        fx = rest + Ls * (e - 0.5); fy = 0.09 * Math.sin(Math.PI * s) * Math.min(1, act * 1.6); curl = Math.sin(Math.PI * s);
      }
      // two-bone leg: drumstick then shank, the joint (hock) bends backwards
      const L1 = 0.17, L2 = 0.16;
      const ax = hx, ay = hy, tx = fx, ty = fy + 0.025;
      let dx = tx - ax, dy = ty - ay;
      let d = Math.hypot(dx, dy) || 1e-6;
      dx /= d; dy /= d;
      d = Math.min(d, L1 + L2 - 1e-3);
      const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
      const hh = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      const jx = ax + dx * a + dy * hh, jy = ay + dy * a - dx * hh; // perpendicular (dy, -dx) points backwards for a downward leg
      const kx = ax + dx * d, ky = ay + dy * d;
      ik[0] = jx; ik[1] = jy;
      // feathered drumstick
      const n1 = Math.max(3, Math.ceil(L1 / (this.cw * 0.6)));
      for (let i = 0; i <= n1; i++) {
        const u = i / n1;
        const rr = 0.065 * (1 - u) + 0.028 * u;
        const ddx = (jx - ax) / L1, ddy = (jy - ay) / L1;
        this.section(ax + (jx - ax) * u, ay + (jy - ay) * u, hz0, ddx, ddy, rr, rr * 0.9, 0.18, 0, i, 1);
      }
      // scaled shank, pale gold, with a spur
      const n2 = Math.max(3, Math.ceil(L2 / (this.cw * 0.6)));
      const sdx = (kx - jx) / L2, sdy = (ky - jy) / L2;
      for (let i = 0; i <= n2; i++) {
        const u = i / n2;
        const rr = 0.02 - 0.004 * u;
        this.section(jx + (kx - jx) * u, jy + (ky - jy) * u, hz0, sdx, sdy, rr, rr, 0, 4, i, i % 2 ? 0 : 2);
      }
      const c = this.col;
      {
        const sx = jx + (kx - jx) * 0.7, sy = jy + (ky - jy) * 0.7;
        this.shade(-0.5, 0.2, side * 0.8, 4, 0.3);
        this.strokeR(sx, sy, hz0, sx - 0.045, sy + 0.01, hz0 + side * 0.01, c[0], c[1], c[2]);
      }
      // toes: three forward, one back; they curl in the swing
      this.shade(0, 1, 0, 4, 0.1);
      for (let k = -1; k <= 2; k++) {
        const back = k === 2;
        const ang = back ? Math.PI : k * 0.42;
        const len = back ? 0.045 : 0.08 - 0.012 * Math.abs(k);
        const ex = kx + Math.cos(ang) * len * (1 - 0.5 * curl), ez = hz0 + Math.sin(ang) * len * 0.8 * (1 - 0.5 * curl);
        const ey = ky - 0.02 + (curl * 0.04);
        this.strokeR(kx, ky - 0.015, hz0, ex, ey, ez, c[0] * 0.9, c[1] * 0.9, c[2] * 0.9);
      }
    }
  }

  /** Stroke between two rooster-frame points. */
  private strokeR(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cr: number, cg: number, cb: number) {
    const t3 = this.tmp, r = this.r, cam = this.cam;
    this.w(x0, y0, z0, t3, 0); this.w(x1, y1, z1, t3, 3);
    r.stroke(t3[0], t3[1], t3[2], t3[3], t3[4], t3[5], cr, cg, cb, cam.cx, cam.cy, cam.cz);
  }

  private drawTail(te: number, p: number, act: number, cw: number) {
    // sickle feathers spring out of the rump and arch up, back and down; they sway with the walk
    const bx = this.bx(-0.3, 0.07), by = this.by(-0.3, 0.07);
    const NF = 9;
    const pts = this.pts;
    for (let i = 0; i < NF; i++) {
      const u = i / (NF - 1);
      const side = (i & 1 ? 1 : -1) * (0.012 + 0.035 * Math.abs(u - 0.5) * 2);
      const len = 0.34 + 0.22 * Math.sin(Math.PI * (0.25 + 0.6 * u)) + (i === 3 || i === 5 ? 0.07 : 0);
      const a0 = 1.35 + 0.75 * u - 0.1 * cw;
      const bend = 2.1 + 0.5 * u;
      const n = 14;
      let x = bx, y = by, z = side;
      pts[0] = x; pts[1] = y; pts[2] = z;
      for (let j = 1; j < n; j++) {
        const s = j / (n - 1);
        // the sway travels out along the feather (follow-the-leader lag)
        const sw = (0.07 * Math.sin(TAU * p * 2 - s * 2.2 + i * 0.4) * act + 0.04 * Math.sin(hz(0.6) * te - s * 1.6 + i)) * s;
        const ang = a0 + bend * s * s + sw;
        const segL = len / (n - 1);
        x += Math.cos(ang) * segL; y += Math.sin(ang) * segL; z += side * 0.5 * segL + 0.03 * Math.sin(hz(0.45) * te + i * 1.7) * segL;
        pts[j * 3] = x; pts[j * 3 + 1] = y; pts[j * 3 + 2] = z;
      }
      const gph = wrapT(te) * (15 / 48) + i * 0.137;
      this.blade(pts, n, 0.026, 0.006, 0, 0, 1, i % 3 === 1 ? 0 : 2, gph);
    }
    // shorter saddle feathers covering the root of the tail
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      const side = (u - 0.5) * 0.18;
      const sx = this.bx(-0.2 + 0.05 * u, 0.12), sy = this.by(-0.2 + 0.05 * u, 0.12);
      const n = 6;
      let x = sx, y = sy;
      pts[0] = x; pts[1] = y; pts[2] = side;
      for (let j = 1; j < n; j++) {
        const s = j / (n - 1);
        const ang = this.pitch + 2.5 + 0.9 * s + 0.05 * Math.sin(hz(0.8) * te + i);
        x += Math.cos(ang) * 0.04; y += Math.sin(ang) * 0.04;
        pts[j * 3] = x; pts[j * 3 + 1] = y; pts[j * 3 + 2] = side * (1 + s * 0.4);
      }
      this.blade(pts, n, 0.03, 0.008, 0, 0, 1, 1, wrapT(te) * (18 / 48) + i * 0.2);
    }
  }

  private drawWings(open: number, cw: number, roll: number) {
    const pts = this.pts;
    for (let side = -1; side <= 1; side += 2) {
      const sx = this.bx(0.12, 0.07), sy = this.by(0.12, 0.07), sz = side * (0.178 + 0.03 * open) + roll * 0.2;
      const NF = 8;
      for (let k = 0; k < NF; k++) {
        const u = k / (NF - 1);
        // folded: along the side, pointing back and a little down; open: fanned up and out
        const fa = this.pitch + Math.PI + 0.12 + 0.28 * u; // folded angle in the side plane
        const oa = Math.PI * 0.5 - 0.1 + 1.3 * u; // open angle: up to back
        const len = 0.24 + 0.06 * Math.sin(Math.PI * u) + 0.14 * open;
        const ox = Math.cos(oa), oy = Math.sin(oa);
        let dx = Math.cos(fa) * (1 - open) + ox * open, dy = Math.sin(fa) * (1 - open) + oy * open;
        let dz = side * (0.03 + 1.3 * open);
        const dl = Math.hypot(dx, dy, dz);
        dx /= dl; dy /= dl; dz /= dl;
        const n = 6;
        const root = 0.02 + 0.06 * u;
        const rx = sx - root * (1 - open), ry = sy - root * 0.4, rz = sz;
        for (let j = 0; j < n; j++) {
          const s = j / (n - 1);
          const curl = 0.03 * s * s * (1 - open);
          pts[j * 3] = rx + dx * len * s; pts[j * 3 + 1] = ry + dy * len * s - curl; pts[j * 3 + 2] = rz + dz * len * s * 0.6 + side * 0.01 * s;
        }
        // width direction: across the fan (roughly perpendicular to the shaft in the wing plane)
        const wxv = -dy * (1 - open) + 0.3 * open, wyv = dx * (1 - open) + 0.3 * open, wzv = 0.0;
        const wl = Math.hypot(wxv, wyv, wzv) || 1;
        this.blade(pts, n, 0.03, 0.012, wxv / wl, wyv / wl, wzv / wl, k < 3 ? 0 : 2, wrapT(this.t) * 0.5 + k * 0.11 + side * 0.3);
      }
      void cw;
    }
  }

  private drawNeckHead(te: number, p: number, f: number, v: number, act: number, cw: number) {
    const o = this.o, r = this.r, cam = this.cam, c = this.col, t3 = this.tmp;
    // head bob: the head holds still over the ground, then thrusts forward, once a step
    let s2 = 2 * p; s2 -= Math.floor(s2);
    const stepLen = f > 0.05 ? (v / o.size) / (2 * f) : 0;
    const bob = act > 0.6 ? stepLen * (s2 < 0.72 ? 0.5 - s2 / 0.72 : -0.5 + smooth(0.72, 1, s2)) : 0;
    // neck base on the body, head position in the rooster frame
    const nbx = this.bx(0.2, 0.1), nby = this.by(0.2, 0.1);
    let hx = 0.3 + bob + 0.02 * Math.sin(hz(0.3) * te), hy = 0.84 + 0.01 * Math.sin(TAU * p * 2);
    // crow: the head goes up and back
    hx += (-0.06 - hx + 0.3) * cw * 0.0 - 0.1 * cw; hy += 0.08 * cw;
    // peck-like glances when standing
    hy -= 0.03 * (1 - act) * Math.max(0, Math.sin(hz(0.21) * te)) * (1 - cw);
    // head direction: level, tipped up to crow
    const ha = -0.15 + 0.05 * Math.sin(hz(0.27) * te) + 1.25 * cw;
    const hdx = Math.cos(ha), hdy = Math.sin(ha);
    // neck: quadratic Bezier, base -> control -> back of the head
    const ex = hx - hdx * 0.05, ey = hy - hdy * 0.05;
    const ctx = nbx + 0.03 - 0.05 * cw, cty = (nby + ey) * 0.5 + 0.02;
    const step = this.cw * 0.6;
    const L = Math.hypot(ex - nbx, ey - nby) * 1.1;
    const n = Math.max(4, Math.ceil(L / step));
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), cc = u * u;
      const x = a * nbx + b * ctx + cc * ex, y = a * nby + b * cty + cc * ey;
      let dx = 2 * (1 - u) * (ctx - nbx) + 2 * u * (ex - ctx), dy = 2 * (1 - u) * (cty - nby) + 2 * u * (ey - cty);
      const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      // the hackle: a cape that flares over the shoulders
      const hr = 0.06 + 0.07 * Math.pow(1 - u, 1.6);
      this.section(x, y, 0, dx, dy, hr, hr * 0.9, -0.08, 1, i, 2);
    }
    // head
    const HL = 0.12;
    const m = Math.max(4, Math.ceil(HL / step));
    const nxh = -hdy, nyh = hdx;
    for (let i = 0; i <= m; i++) {
      const u = i / m;
      const k = Math.sqrt(Math.max(0.02, 1 - Math.pow(2 * u - 1, 2)));
      const hh = 0.052 * k + 0.004, ww = 0.044 * k + 0.004;
      this.section(hx - hdx * 0.06 + hdx * HL * u, hy - hdy * 0.06 + hdy * HL * u, 0, hdx, hdy, hh, ww, (1 - 2 * u) * 0.9, 0, i, 0);
    }
    const fx = hx + hdx * 0.06, fy = hy + hdy * 0.06; // front of the head
    // beak: two mandibles, open to crow
    const gape = 0.06 + 0.55 * cw * (0.7 + 0.3 * Math.sin(hz(9) * te));
    for (let mnd = 0; mnd < 2; mnd++) {
      const aa = ha + (mnd ? -gape * 0.5 - 0.15 : gape * 0.5 - 0.15);
      const bl = mnd ? 0.055 : 0.075;
      for (let i = 0; i < 5; i++) {
        const u = i / 4;
        const rr = 0.016 * (1 - u) + 0.002;
        this.section(fx + Math.cos(aa) * bl * u, fy + Math.sin(aa) * bl * u + (mnd ? -0.008 : 0.006), 0, Math.cos(aa), Math.sin(aa), rr, rr, 0.3, 4, i, 0);
      }
    }
    // eyes: a bright bead with a dark ring
    for (let side = -1; side <= 1; side += 2) {
      const ex2 = hx + hdx * 0.015 + nxh * 0.012, ey2 = hy + hdy * 0.015 + nyh * 0.012, ez = side * 0.042;
      this.w(ex2, ey2, ez, t3);
      if (r.project(t3[0], t3[1], t3[2], cam.cx, cam.cy, cam.cz)) {
        const d = o.dim;
        r.put(r.out[0], r.out[1], r.out[2] - 0.05 * o.size, GL.O, 1 * d, 0.85 * d, 0.45 * d);
      }
    }
    // comb: a serrated blade of rose gold along the crown
    const spikes = 5;
    for (let k = 0; k < spikes; k++) {
      const u = k / (spikes - 1);
      const bxp = hx - hdx * 0.07 + hdx * 0.13 * u + nxh * 0.045, byp = hy - hdy * 0.07 + hdy * 0.13 * u + nyh * 0.045;
      const hgt = 0.065 + 0.035 * Math.sin(Math.PI * (0.2 + 0.7 * u)) + 0.008 * Math.sin(hz(1.1) * te + k);
      const lean = -0.35 + 0.15 * u;
      const tx = bxp + (nxh * Math.cos(lean) - hdx * Math.sin(-lean)) * hgt, ty = byp + (nyh * Math.cos(lean) - hdy * Math.sin(-lean)) * hgt;
      const steps = Math.max(3, Math.ceil(hgt / (this.cw * 0.6)));
      for (let i = 0; i <= steps; i++) {
        const q = i / steps;
        const rr = 0.009 * (1 - q) + 0.002;
        this.section(bxp + (tx - bxp) * q, byp + (ty - byp) * q, 0, (tx - bxp) / hgt, (ty - byp) / hgt, rr, rr * 0.6, 0.2, 3, i, 0);
      }
    }
    // wattles: two lobes under the beak that swing with the head
    const swing = 0.02 * Math.sin(TAU * p * 2 - 1.2) * act + 0.015 * Math.sin(hz(0.9) * te) + 0.03 * cw;
    for (let side = -1; side <= 1; side += 2) {
      const wx0 = fx - hdx * 0.03 - nxh * 0.03, wy0 = fy - hdy * 0.03 - nyh * 0.03;
      for (let i = 0; i <= 5; i++) {
        const q = i / 5;
        const rr = 0.022 * Math.sin(Math.PI * (0.15 + 0.85 * q)) + 0.004;
        this.section(wx0 - swing * q, wy0 - 0.075 * q, side * 0.012, 0, -1, rr, rr * 0.55, 0, 3, i, 0);
      }
    }
    // remember where the head is on screen (for the shock ring)
    this.w(fx, fy, 0, t3);
    r.project(t3[0], t3[1], t3[2], cam.cx, cam.cy, cam.cz);
    this.head[0] = r.out[0]; this.head[1] = r.out[1]; this.head[2] = r.out[2];
    void c; void W;
  }
}
