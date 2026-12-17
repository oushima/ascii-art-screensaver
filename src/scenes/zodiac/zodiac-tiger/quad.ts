// Original scene for this project (not derived from any other work).
// A four-legged animal built as a skeleton (spine, scapulae and haunches, neck, head, three-segment
// legs solved with two-bone IK, tail chain) and skinned with spheres. It is drawn by a small deferred
// impostor rasteriser: each sphere writes depth and normal into the cells it covers, then one pass
// lights every cell, asks the coat for its colour and pattern, and picks the letter (brightness ramp
// for fur, line glyphs along stripes, fur flow and silhouettes).
import type { Grid } from '../../scene.js';
import { glyphId, clamp, ease, TAU } from '../../kit/math.js';
import { RAMP, lineGlyph, CW, CH } from '../../dragon/raster.js';
import { legOffset } from './paws.js';

export const M = {
  BODY: 0, LEG: 1, NECK: 2, HEAD: 3, CHEEK: 4, MUZZLE: 5, NOSE: 6, JAW: 7, MOUTH: 8, EAR: 9,
  TAIL: 10, PAW: 11, TONGUE: 12, SCAP: 13, HAUNCH: 14, BELLY: 15,
} as const;

const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
export function rampGlyph(l: number): number {
  const x = l < 0 ? 0 : l > 1 ? 1 : l;
  return RAMP_G[Math.min(RAMP_G.length - 1, Math.floor((1 - x) * (RAMP_G.length - 1) * 0.92))];
}

export interface QuadShape {
  len: number; // shoulder joint to hip joint
  shoulderH: number; hipH: number; halfW: number;
  /** Back line [u, radius, dy]: u = 0 at the hips, 1 at the shoulders; dy above the hip-shoulder line. */
  core: number[][];
  /** Under line [u, radius, drop below the back line]. */
  belly: number[][];
  scapR: number; haunchR: number;
  /** Segment lengths: upper, lower, foot. */
  front: number[]; hind: number[];
  /** Radii at joint, knee, ankle, paw. */
  legR: number[]; hindK: number; pawR: number;
  neckBase: number[]; neckLen: number; neckPitch: number; neckR: number[];
  head: 'cat' | 'dog';
  headR: number; headPitch: number;
  earLen: number; earR: number; earSpread: number; earOut: number;
  tailN: number; tailSeg: number; tailR: number[]; tailA0: number; tailCurl: number; tailWave: number;
  /** 0: the curl gathers at the tip; 1: the tail bends evenly (a ring curled over the back). */
  tailEven?: number;
  lift: number; bobWalk: number; bobTrot: number;
}

export interface QuadPose {
  phase: number; gait: number; speedK: number; stride: number;
  headYaw: number; headPitch: number; neckShare: number;
  jaw: number; crouch: number; breath: number;
  tailT: number; tailWag: number; tailWagPhase: number; tailLift: number;
  earBack: number; digL: number; digPhase: number; bounce: number; tongue: number;
  /** Seconds, for small secondary motions (ear twitches, tail waves). Integer harmonics of the loop. */
  t: number; W: number;
}

export function restPose(): QuadPose {
  return { phase: 0, gait: 0, speedK: 1, stride: 1, headYaw: 0, headPitch: 0, neckShare: 0.4, jaw: 0, crouch: 0, breath: 0, tailT: 0, tailWag: 0, tailWagPhase: 0, tailLift: 0, earBack: 0, digL: 0, digPhase: 0, bounce: 0, tongue: 0, t: 0, W: TAU / 60 };
}

export interface QuadView {
  ax: number; ay: number; // screen pixel of the pivot
  ppu: number; // pixels per world unit at the pivot
  yaw: number; pitch: number; camD: number;
  pivotY: number;
}

export interface CoatOut { r: number; g: number; b: number; kind: number; glyph: number; lum: number }
/** Kinds of letter a coat can ask for. */
export const K = { RAMP: 0, RING: 1, FLOW: 2, GLYPH: 3 } as const;

export interface Coat {
  shade(q: Quad, si: number, mat: number, s: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number, lum: number, out: CoatOut): void;
}

export interface LightRig {
  key: number[]; keyCol: number[]; amb: number[]; rimCol: number[]; rimDir: number[];
  edgeCol: number[];
  /** Light from the camera direction (0..0.4). */
  fill: number;
  /** Multiplies the brightness that picks the letter (default 1). */
  lumGain?: number;
}

const ST = 12; // floats per sphere
const MAXS = 520;
const G_EYE = glyphId('@'), G_O = glyphId('o'), G_V = glyphId('V'), G_UP = glyphId('^');

export class Quad {
  readonly sph = new Float32Array(MAXS * ST);
  n = 0;
  // pose results (local space)
  readonly head = new Float64Array(12); // centre, f, u, s
  readonly feet = new Float64Array(4 * 3);
  readonly legP = new Float64Array(4 * 5 * 3); // joint, knee, ankle, paw, (unused) per leg
  readonly eyes = new Float64Array(6);
  readonly fangs = new Float64Array(12);
  readonly whisk = new Float64Array(2 * 3);
  readonly mouthPt = new Float64Array(3);
  /** Where the head and the feet landed on the screen in the last render (pixels). */
  readonly headScreen = new Float64Array(3);
  readonly footScreen = new Float64Array(8);
  readonly tag: Uint8Array;
  pose: QuadPose = restPose();
  // deferred buffers
  private zb: Float32Array; private sid: Int16Array; private nxb: Float32Array; private nyb: Float32Array; private nzb: Float32Array;
  private bb = [0, 0, 0, 0];
  // view
  private cY = 1; private sY = 0; private cP = 1; private sP = 0; private v!: QuadView;
  private tmp = new Float64Array(3);
  private nl = new Float64Array(3);
  readonly cellWorld: number;
  private co: CoatOut = { r: 0, g: 0, b: 0, kind: 0, glyph: 0, lum: 0 };

  constructor(readonly sh: QuadShape, readonly cols: number, readonly rows: number, cellWorld: number, trackSubject = false) {
    const N = cols * rows;
    this.zb = new Float32Array(N); this.sid = new Int16Array(N);
    this.tag = new Uint8Array(trackSubject ? N : 0);
    this.nxb = new Float32Array(N); this.nyb = new Float32Array(N); this.nzb = new Float32Array(N);
    this.cellWorld = cellWorld;
  }

  private add(x: number, y: number, z: number, R: number, mat: number, s: number, ax: number, ay: number, az: number, aux = 0) {
    if (this.n >= MAXS) return;
    const o = this.n++ * ST, a = this.sph;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = R; a[o + 4] = mat; a[o + 5] = s;
    a[o + 6] = ax; a[o + 7] = ay; a[o + 8] = az; a[o + 9] = aux;
  }

  /** Spheres along a bone from P to Q, radius r0 to r1. */
  private bone(px: number, py: number, pz: number, qx: number, qy: number, qz: number, r0: number, r1: number, mat: number, s0: number, s1: number) {
    const dx = qx - px, dy = qy - py, dz = qz - pz;
    const L = Math.hypot(dx, dy, dz) || 1e-6;
    const step = Math.max(this.cellWorld * 0.8, Math.min(r0, r1) * 0.55);
    const n = Math.max(1, Math.min(14, Math.ceil(L / step)));
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      this.add(px + dx * u, py + dy * u, pz + dz * u, r0 + (r1 - r0) * u, mat, s0 + (s1 - s0) * u, dx / L, dy / L, dz / L);
    }
  }

  private prof(p: number[][], u: number, k: number): number {
    for (let i = 1; i < p.length; i++) if (u <= p[i][0]) {
      const f = ease((u - p[i - 1][0]) / (p[i][0] - p[i - 1][0]));
      return p[i - 1][k] + (p[i][k] - p[i - 1][k]) * f;
    }
    return p[p.length - 1][k];
  }

  /** Two-bone IK in the x-y plane: from (ax,ay) to (tx,ty), bending forward (+1) or back (-1). */
  private ik(ax: number, ay: number, tx: number, ty: number, a: number, b: number, bend: number, out: Float64Array, o: number) {
    let dx = tx - ax, dy = ty - ay;
    let d = Math.hypot(dx, dy);
    const dmax = (a + b) * 0.995, dmin = Math.abs(a - b) + 1e-3;
    if (d > dmax) { dx *= dmax / d; dy *= dmax / d; d = dmax; }
    if (d < dmin) { d = dmin; }
    const ca = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const al = Math.acos(ca) * bend;
    const ux = dx / d, uy = dy / d;
    const c = Math.cos(al), s = Math.sin(al);
    out[o] = ax + a * (ux * c - uy * s);
    out[o + 1] = ay + a * (ux * s + uy * c);
  }

  /** Lay out the skeleton and the spheres for a pose. */
  build(p: QuadPose) {
    this.pose = p;
    this.n = 0;
    const S = this.sh, L = S.len;
    const gait = p.gait, duty = 0.64 + (0.46 - 0.64) * gait;
    const ph = p.phase;
    const sk = clamp(p.speedK, 0, 1);
    // body bob (twice per cycle) and a forward-back rock between shoulders and hips
    const bobA = (S.bobWalk * (1 - gait) + S.bobTrot * gait) * sk;
    const bob = -bobA * Math.cos(TAU * 2 * ph) + p.bounce * Math.abs(Math.sin(TAU * ph)) + p.breath * 0.012;
    const rock = 0.5 * bobA * Math.sin(TAU * 2 * ph + 0.9);
    const shY = S.shoulderH + bob + rock - p.crouch * 0.13;
    const hpY = S.hipH + bob - rock - p.crouch * 0.03;
    const sway = 0.025 * sk * Math.sin(TAU * ph);
    // ---- legs: [near front, far front, near hind, far hind]
    const lp = this.legP;
    for (let leg = 0; leg < 4; leg++) {
      const front = leg < 2;
      const side = leg % 2 === 0 ? -1 : 1; // -1 is the side facing the camera
      const seg = front ? S.front : S.hind;
      const jx = front ? L / 2 : -L / 2;
      const jy = front ? shY : hpY;
      const jz = side * S.halfW + (front ? 0 : 0);
      let lph = ph + legOffset(leg, gait); lph -= Math.floor(lph);
      const xN = front ? L / 2 + 0.05 : -L / 2 - 0.03;
      const Sd = p.stride * duty;
      let fx: number, fy: number, flex: number;
      if (lph < duty) {
        const q = lph / duty;
        fx = xN + Sd * (0.5 - q); fy = 0; flex = 0;
      } else {
        const q = (lph - duty) / (1 - duty);
        fx = xN + Sd * (-0.5 + ease(q));
        const lift = Math.sin(Math.PI * q);
        fy = S.lift * sk * lift; flex = lift * sk;
      }
      if (front && side < 0 && p.digL > 0) {
        const dp = TAU * p.digPhase;
        const dx = xN + 0.26 + 0.15 * Math.cos(dp), dy = 0.03 + 0.12 * Math.max(0, -Math.sin(dp)); // lifted while reaching forward, scraping back on the ground
        fx += (dx - fx) * p.digL; fy += (dy - fy) * p.digL; flex = Math.max(flex, p.digL * 0.6 * Math.max(0, -Math.sin(dp)));
      }
      this.feet[leg * 3] = fx; this.feet[leg * 3 + 1] = fy; this.feet[leg * 3 + 2] = jz;
      // ankle (wrist / hock) target above the paw; the foot flexes back in swing
      let ax: number, ay: number;
      if (front) {
        const a = 0.12 + 1.1 * flex;
        ax = fx - seg[2] * Math.sin(a) * 0.6 - 0.01; ay = fy + seg[2] * Math.cos(a * 0.7) + 0.0;
      } else {
        const a = 0.42 + 0.5 * flex;
        ax = fx - seg[2] * Math.sin(a); ay = fy + seg[2] * Math.cos(a);
      }
      const b = leg * 15;
      lp[b] = jx; lp[b + 1] = jy; lp[b + 2] = jz;
      this.ik(jx, jy, ax, ay, seg[0], seg[1], front ? -1 : 1, this.tmp, 0);
      lp[b + 3] = this.tmp[0]; lp[b + 4] = this.tmp[1]; lp[b + 5] = jz;
      lp[b + 6] = ax; lp[b + 7] = ay; lp[b + 8] = jz;
      lp[b + 9] = fx + (front ? 0.04 : 0.03); lp[b + 10] = fy + S.pawR * 0.75; lp[b + 11] = jz * 0.96;
    }
    // ---- torso
    const hx = -L / 2 - 0.06, sx = L / 2 + 0.04;
    const nCore = Math.max(8, Math.min(40, Math.ceil((sx - hx) / Math.max(0.05, this.cellWorld))));
    for (let i = 0; i <= nCore; i++) {
      const u = i / nCore;
      const x = hx + (sx - hx) * u;
      const y0 = hpY + (shY - hpY) * u;
      const r = this.prof(S.core, u, 1) * (1 + 0.02 * p.breath);
      const cy = y0 + this.prof(S.core, u, 2);
      const z = sway * Math.sin(Math.PI * u);
      this.add(x, cy, z, r, M.BODY, (1 - u) * L, 1, (shY - hpY) / L, 0);
      const rb = this.prof(S.belly, u, 1) * (1 + 0.04 * p.breath);
      const dy = this.prof(S.belly, u, 2);
      this.add(x, cy - dy, z, rb, M.BELLY, (1 - u) * L, 1, 0, 0);
    }
    // scapulae ride up and down with their legs; haunches follow the thighs
    for (let leg = 0; leg < 4; leg++) {
      const front = leg < 2, side = leg % 2 === 0 ? -1 : 1;
      const b = leg * 15;
      const jx = lp[b], jy = lp[b + 1], kx = lp[b + 3], ky = lp[b + 4];
      let lph = ph + legOffset(leg, gait); lph -= Math.floor(lph);
      const roll = Math.cos(TAU * (lph - duty * 0.5)) * sk;
      if (front) {
        const tx = jx - 0.07 - 0.03 * roll, ty = jy + 0.2 + 0.055 * roll;
        for (let j = 0; j <= 3; j++) {
          const u = j / 3;
          this.add(tx + (jx + 0.02 - tx) * u, ty + (jy - 0.02 - ty) * u, side * S.halfW * (0.72 + 0.18 * u), S.scapR * (1 - 0.15 * u), M.SCAP, 0, 1, 0, 0);
        }
      } else {
        const hx2 = jx + 0.28 * (kx - jx), hy2 = jy + 0.28 * (ky - jy) + 0.08;
        this.add(hx2, hy2, side * S.halfW * 0.8, S.haunchR, M.HAUNCH, 0, 1, 0, 0);
        this.add(jx + 0.05, jy + 0.12, side * S.halfW * 0.6, S.haunchR * 0.92, M.HAUNCH, 0, 1, 0, 0);
      }
    }
    // legs (after the torso so their order does not matter for the z-buffer)
    for (let leg = 0; leg < 4; leg++) {
      const front = leg < 2, b = leg * 15;
      const k = front ? 1 : S.hindK, R = S.legR;
      const s0 = leg * 10;
      this.bone(lp[b], lp[b + 1], lp[b + 2], lp[b + 3], lp[b + 4], lp[b + 5], R[0] * k, R[1] * k, M.LEG, s0, s0 + 1);
      this.bone(lp[b + 3], lp[b + 4], lp[b + 5], lp[b + 6], lp[b + 7], lp[b + 8], R[1] * k, R[2] * k, M.LEG, s0 + 1, s0 + 2);
      this.bone(lp[b + 6], lp[b + 7], lp[b + 8], lp[b + 9], lp[b + 10], lp[b + 11], R[2] * k, R[3] * k, M.LEG, s0 + 2, s0 + 3);
      this.add(lp[b + 9] + 0.03, lp[b + 10] - 0.01, lp[b + 11], S.pawR, M.PAW, s0 + 3, 1, 0, 0);
    }
    // ---- neck and head
    const nbx = sx + S.neckBase[0], nby = shY + S.neckBase[1];
    const ny = p.headYaw * p.neckShare;
    const np = S.neckPitch + p.headPitch * 0.55 - p.crouch * 0.35;
    const hcx = nbx + S.neckLen * Math.cos(np) * Math.cos(ny), hcy = nby + S.neckLen * Math.sin(np), hcz = -S.neckLen * Math.cos(np) * Math.sin(ny);
    const ctx = nbx + S.neckLen * 0.55 * Math.cos(S.neckPitch), cty = nby + S.neckLen * 0.55 * Math.sin(S.neckPitch) + 0.04;
    const nN = 7;
    for (let i = 0; i <= nN; i++) {
      const u = i / nN, a = (1 - u) * (1 - u), bq = 2 * u * (1 - u), c = u * u;
      const x = a * nbx + bq * ctx + c * hcx, y = a * nby + bq * cty + c * hcy, z = c * hcz + bq * hcz * 0.3;
      this.add(x, y, z, S.neckR[0] + (S.neckR[1] - S.neckR[0]) * u, M.NECK, u, hcx - nbx, hcy - nby, hcz);
    }
    const hy = p.headYaw, hp = S.headPitch + p.headPitch - p.crouch * 0.2;
    const fx = Math.cos(hp) * Math.cos(hy), fy = Math.sin(hp), fz = -Math.cos(hp) * Math.sin(hy);
    const ux = -Math.sin(hp) * Math.cos(hy), uy = Math.cos(hp), uz = Math.sin(hp) * Math.sin(hy);
    const sxx = fy * uz - fz * uy, syy = fz * ux - fx * uz, szz = fx * uy - fy * ux;
    const H = this.head;
    H[0] = hcx; H[1] = hcy; H[2] = hcz; H[3] = fx; H[4] = fy; H[5] = fz; H[6] = ux; H[7] = uy; H[8] = uz; H[9] = sxx; H[10] = syy; H[11] = szz;
    const P = (a: number, b2: number, c: number, R: number, mat: number) =>
      this.add(hcx + a * fx + b2 * ux + c * sxx, hcy + a * fy + b2 * uy + c * syy, hcz + a * fz + b2 * uz + c * szz, R, mat, 0, fx, fy, fz);
    const hr = S.headR;
    const cat = S.head === 'cat';
    // jaw hinge rotation: point (a, b) in the f-u plane rotated down by ja
    const ja = p.jaw * (cat ? 0.85 : 0.55);
    const cj = Math.cos(ja), sj = Math.sin(ja);
    const J = (a: number, b2: number, c: number, R: number, mat: number) => {
      const ha = -0.02 * hr / 0.2, hb = -0.1 * hr / 0.2;
      const ra = a * cj + b2 * sj, rb = -a * sj + b2 * cj;
      P(ha + ra, hb + rb, c, R, mat);
    };
    const k = hr / 0.2;
    if (cat) {
      P(-0.02 * k, 0.05 * k, 0, hr, M.HEAD);
      P(0.08 * k, 0.06 * k, 0, hr * 0.78, M.HEAD);
      P(0.0, -0.07 * k, -0.11 * k, hr * 0.64, M.CHEEK);
      P(0.0, -0.07 * k, 0.11 * k, hr * 0.64, M.CHEEK);
      P(-0.09 * k, -0.06 * k, -0.15 * k, hr * 0.55, M.CHEEK);
      P(-0.09 * k, -0.06 * k, 0.15 * k, hr * 0.55, M.CHEEK);
      P(0.18 * k, -0.035 * k + ja * 0.02, 0, 0.115 * k, M.MUZZLE);
      P(0.235 * k, -0.07 * k, -0.05 * k, 0.075 * k, M.MUZZLE);
      P(0.235 * k, -0.07 * k, 0.05 * k, 0.075 * k, M.MUZZLE);
      P(0.29 * k, -0.02 * k, 0, 0.045 * k, M.NOSE);
      J(0.13 * k, -0.02 * k, 0, 0.09 * k, M.JAW);
      J(0.22 * k, -0.03 * k, 0, 0.07 * k, M.JAW);
      if (p.jaw > 0.04) {
        const m = Math.min(1, p.jaw * 1.6);
        const ha = -0.02 * k, hb = -0.1 * k;
        const a2 = 0.16 * k, b3 = -0.0 * k;
        const ra = a2 * Math.cos(ja / 2) + b3 * Math.sin(ja / 2), rb = -a2 * Math.sin(ja / 2) + b3 * Math.cos(ja / 2);
        P(ha + ra + 0.02 * k, hb + rb, 0, 0.085 * k * m, M.MOUTH);
        P(ha + ra - 0.04 * k, hb + rb, 0, 0.09 * k * m, M.MOUTH);
      }
      // fangs: upper tips under the muzzle, lower tips on the jaw
      const fa = 0.25 * k, fb = -0.12 * k;
      for (let sd = 0; sd < 2; sd++) {
        const c = (sd ? 1 : -1) * 0.035 * k;
        this.fangs[sd * 3] = hcx + fa * fx + fb * ux + c * sxx; this.fangs[sd * 3 + 1] = hcy + fa * fy + fb * uy + c * syy; this.fangs[sd * 3 + 2] = hcz + fa * fz + fb * uz + c * szz;
        const ha = -0.02 * k, hb = -0.1 * k, a2 = 0.25 * k, b3 = -0.0 * k;
        const ra = a2 * cj + b3 * sj, rb = -a2 * sj + b3 * cj;
        const la = ha + ra, lb = hb + rb;
        this.fangs[6 + sd * 3] = hcx + la * fx + lb * ux + c * sxx; this.fangs[6 + sd * 3 + 1] = hcy + la * fy + lb * uy + c * syy; this.fangs[6 + sd * 3 + 2] = hcz + la * fz + lb * uz + c * szz;
      }
    } else {
      P(-0.02 * k, 0.05 * k, 0, hr, M.HEAD);
      P(0.06 * k, 0.03 * k, 0, hr * 0.85, M.HEAD);
      P(0.0, -0.06 * k, -0.09 * k, hr * 0.7, M.CHEEK);
      P(0.0, -0.06 * k, 0.09 * k, hr * 0.7, M.CHEEK);
      P(0.17 * k, -0.04 * k, 0, 0.11 * k, M.MUZZLE);
      P(0.25 * k, -0.05 * k, 0, 0.085 * k, M.MUZZLE);
      P(0.31 * k, -0.045 * k, 0, 0.065 * k, M.MUZZLE);
      P(0.36 * k, -0.035 * k, 0, 0.045 * k, M.NOSE);
      J(0.14 * k, -0.02 * k, 0, 0.08 * k, M.JAW);
      J(0.25 * k, -0.02 * k, 0, 0.06 * k, M.JAW);
      if (p.jaw > 0.03) {
        const m = Math.min(1, p.jaw * 2);
        P(0.2 * k, -0.11 * k - ja * 0.05, 0, 0.065 * k * m, M.MOUTH);
      }
      if (p.tongue > 0.02) {
        // the tongue hangs from the open mouth and swings a little with the panting
        const ha = -0.02 * k, hb = -0.1 * k;
        let a = 0.22 * k, b3 = -0.02 * k;
        let ra = a * cj + b3 * sj, rb = -a * sj + b3 * cj;
        const tl = p.tongue;
        for (let i = 0; i < 5; i++) {
          const u = i / 4;
          const ta = ha + ra + 0.05 * k * u * tl, tb = hb + rb - 0.13 * k * u * u * tl;
          P(ta, tb, -0.01 * k, (0.05 - 0.012 * u) * k, M.TONGUE);
        }
        a = 0; b3 = 0; ra = a; rb = b3;
      }
    }
    // ears: short rounded cones (cat) or tall pointed ones (dog), laid back by earBack
    for (let sd = 0; sd < 2; sd++) {
      const c = sd ? 1 : -1;
      const twitch = 0.08 * Math.sin(p.W * 7 * p.t + sd * 2.1) * Math.max(0, Math.sin(p.W * 3 * p.t + sd));
      const back = p.earBack;
      const ea = -0.03 * k - 0.04 * back, eb = (cat ? 0.17 : 0.15) * k - 0.04 * back * k, ec = c * S.earSpread * k;
      const bx = hcx + ea * fx + eb * ux + ec * sxx, by = hcy + ea * fy + eb * uy + ec * syy, bz = hcz + ea * fz + eb * uz + ec * szz;
      const up = 1 - 0.6 * back, out = S.earOut + 0.4 * back, bk = -0.15 - 0.9 * back + twitch;
      let dx = up * ux + out * c * sxx + bk * fx, dy = up * uy + out * c * syy + bk * fy, dz = up * uz + out * c * szz + bk * fz;
      const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
      const el = S.earLen * k;
      const nE = cat ? 3 : 5;
      for (let i = 0; i <= nE; i++) {
        const u = i / nE;
        const R = S.earR * k * (cat ? 1 - 0.55 * u : 1 - 0.85 * u);
        this.add(bx + dx * el * u, by + dy * el * u, bz + dz * el * u, R, M.EAR, u, dx, dy, dz, c);
      }
    }
    // eyes and whisker pads, for the features pass
    // eyes sit just proud of the brow (cat) or the head (dog) surface
    const ea = (cat ? 0.165 : 0.13) * k, eb = 0.075 * k, ec = (cat ? 0.085 : 0.075) * k;
    const ba = cat ? 0.08 * k : 0.06 * k, bb2 = cat ? 0.06 * k : 0.03 * k, bR = cat ? hr * 0.78 : hr * 0.85;
    for (let sd = 0; sd < 2; sd++) {
      const c = sd ? ec : -ec;
      let da = 1, db = 0.22, dc = (sd ? 1 : -1) * (cat ? 0.62 : 0.7);
      const dl = Math.hypot(da, db, dc); da /= dl; db /= dl; dc /= dl;
      const ra = ba + da * (bR + 0.012), rb = bb2 + db * (bR + 0.012), rc = dc * (bR + 0.012);
      this.eyes[sd * 3] = hcx + ra * fx + rb * ux + rc * sxx; this.eyes[sd * 3 + 1] = hcy + ra * fy + rb * uy + rc * syy; this.eyes[sd * 3 + 2] = hcz + ra * fz + rb * uz + rc * szz;
      const wa = 0.25 * k, wb = -0.075 * k, wc = (sd ? 1 : -1) * 0.085 * k;
      this.whisk[sd * 3] = hcx + wa * fx + wb * ux + wc * sxx; this.whisk[sd * 3 + 1] = hcy + wa * fy + wb * uy + wc * syy; this.whisk[sd * 3 + 2] = hcz + wa * fz + wb * uz + wc * szz;
    }
    // ---- tail chain
    let x = hx - 0.06, y = hpY + this.prof(S.core, 0, 2) + 0.06, z = 0;
    let a = S.tailA0 + p.tailLift;
    const nT = S.tailN, te = S.tailEven ?? 0;
    for (let i = 0; i < nT; i++) {
      const u = i / (nT - 1);
      const w = p.tailT;
      a += (S.tailCurl / nT) * (te + (1 - te) * (0.15 + 2.4 * u * u * u)) + S.tailWave * u * Math.sin(p.W * 3 * w - 2.2 * u) / nT * 3;
      const lat = p.tailWag * u * Math.sin(p.tailWagPhase - 1.6 * u) + 0.18 * u * Math.sin(p.W * 2 * w + 1 - u * 2);
      const R = S.tailR[0] + (S.tailR[1] - S.tailR[0]) * u;
      const dx = -Math.cos(a) * Math.cos(lat), dy = Math.sin(a), dz = Math.cos(a) * Math.sin(lat) * 1.0;
      this.add(x, y, z, R, M.TAIL, u, dx, dy, dz);
      x += dx * S.tailSeg; y += dy * S.tailSeg; z += dz * S.tailSeg;
    }
  }

  // ---- view
  setView(v: QuadView) {
    this.v = v;
    this.cY = Math.cos(v.yaw); this.sY = Math.sin(v.yaw); this.cP = Math.cos(v.pitch); this.sP = Math.sin(v.pitch);
  }
  /** Local point -> camera space in out (x right, y up, z away). */
  toCam(x: number, y: number, z: number, out: Float64Array) {
    y -= this.v.pivotY;
    const x1 = this.cY * x + this.sY * z, z1 = -this.sY * x + this.cY * z;
    out[0] = x1; out[1] = this.cP * y + this.sP * z1; out[2] = -this.sP * y + this.cP * z1;
  }
  /** Local point -> screen pixel in out[0..1], depth in out[2]; returns pixels per unit there. */
  project(x: number, y: number, z: number, out: Float64Array): number {
    this.toCam(x, y, z, out);
    const sh = (this.v.ppu * this.v.camD) / (this.v.camD + out[2]);
    out[0] = this.v.ax + sh * out[0];
    out[1] = this.v.ay - sh * out[1];
    return sh;
  }
  /** Camera direction -> local direction. */
  private camToLocal(x: number, y: number, z: number, out: Float64Array) {
    const yy = this.cP * y - this.sP * z, z1 = this.sP * y + this.cP * z;
    out[0] = this.cY * x - this.sY * z1; out[1] = yy; out[2] = this.sY * x + this.cY * z1;
  }
  private dirGlyph(lx: number, ly: number, lz: number): number {
    const x1 = this.cY * lx + this.sY * lz, z1 = -this.sY * lx + this.cY * lz;
    const y2 = this.cP * ly + this.sP * z1;
    return lineGlyph(x1, -y2);
  }

  /**
   * Rasterise the spheres and shade them into the grid over whatever is there.
   * dim scales the result (for distant instances); fog mixes in a colour.
   */
  render(g: Grid, v: QuadView, coat: Coat, light: LightRig, dim = 1, fog: number[] | null = null, fogK = 0) {
    this.tag.fill(0);
    this.setView(v);
    const cols = g.cols, rows = g.rows;
    const zb = this.zb, sid = this.sid;
    const bb = this.bb;
    bb[0] = cols; bb[1] = rows; bb[2] = -1; bb[3] = -1;
    const o = this.tmp;
    const minR = 0.45 * CW;
    for (let s = 0; s < this.n; s++) {
      const a = this.sph, b = s * ST;
      const sh = this.project(a[b], a[b + 1], a[b + 2], o);
      if (sh <= 0) continue;
      const sx = o[0], sy = o[1], zc = o[2];
      const R = Math.max(a[b + 3], minR / sh), R2 = R * R;
      const rs = R * sh;
      let c0 = Math.floor((sx - rs) / CW), c1 = Math.floor((sx + rs) / CW);
      let r0 = Math.floor((sy - rs) / CH), r1 = Math.floor((sy + rs) / CH);
      if (c1 < 0 || r1 < 0 || c0 >= cols || r0 >= rows) continue;
      if (c0 < 0) c0 = 0; if (r0 < 0) r0 = 0; if (c1 >= cols) c1 = cols - 1; if (r1 >= rows) r1 = rows - 1;
      // the dirty box grows; cells are reset when they first enter it
      this.grow(c0, r0, c1, r1, cols);
      for (let r = r0; r <= r1; r++) {
        const dy = (sy - (r + 0.5) * CH) / sh;
        const dy2 = dy * dy;
        if (dy2 >= R2) continue;
        const row = r * cols;
        for (let c = c0; c <= c1; c++) {
          const dx = ((c + 0.5) * CW - sx) / sh;
          const d2 = dx * dx + dy2;
          if (d2 >= R2) continue;
          const h = Math.sqrt(R2 - d2);
          const dep = zc - h;
          const i = row + c;
          if (dep < zb[i]) {
            zb[i] = dep; sid[i] = s;
            this.nxb[i] = dx / R; this.nyb[i] = dy / R; this.nzb[i] = -h / R;
          }
        }
      }
    }
    if (bb[2] < 0) return;
    // ---- shading pass
    const L = light.key, kc = light.keyCol, am = light.amb, rc = light.rimCol, rd = light.rimDir;
    const nl = this.nl;
    const co = this.co;
    const edgeDz = 0.1;
    for (let r = bb[1]; r <= bb[3]; r++) {
      for (let c = bb[0]; c <= bb[2]; c++) {
        const i = r * cols + c;
        const s = sid[i];
        if (s < 0) continue;
        const nx = this.nxb[i], ny = this.nyb[i], nz = this.nzb[i];
        const zi = zb[i];
        // silhouette and depth-step edges
        let edge = false;
        // neighbours outside this frame's dirty box hold stale values: they count as empty
        if (c === bb[0] || sid[i - 1] < 0 || zb[i - 1] > zi + edgeDz) edge = true;
        else if (c === bb[2] || sid[i + 1] < 0 || zb[i + 1] > zi + edgeDz) edge = true;
        else if (r === bb[1] || sid[i - cols] < 0 || zb[i - cols] > zi + edgeDz) edge = true;
        else if (r === bb[3] || sid[i + cols] < 0 || zb[i + cols] > zi + edgeDz) edge = true;
        let diff = nx * L[0] + ny * L[1] + nz * L[2];
        diff = diff > 0 ? diff : 0;
        const rim0 = 1 - Math.abs(nz);
        const rimD = nx * rd[0] + ny * rd[1];
        const rim = rim0 * rim0 * rim0 * (rimD > 0 ? 0.3 + 0.7 * rimD : 0.1);
        const mat0 = this.sph[s * ST + 4];
        const fill = nz < 0 && mat0 >= M.HEAD && mat0 <= M.EAR ? -nz * light.fill : 0;
        const lum = clamp(0.03 + 0.72 * diff + 0.5 * rim + fill, 0, 1);
        this.camToLocal(nx, ny, nz, nl);
        const b = s * ST, a = this.sph;
        const R = a[b + 3];
        const px = a[b] + nl[0] * R, py = a[b + 1] + nl[1] * R, pz = a[b + 2] + nl[2] * R;
        co.kind = K.RAMP; co.glyph = 0; co.lum = lum;
        coat.shade(this, s, a[b + 4], a[b + 5], px, py, pz, nl[0], nl[1], nl[2], lum, co);
        const l = co.lum * (light.lumGain ?? 1);
        const kl = 0.08 + 1.0 * diff + fill;
        let cr = co.r * (am[0] + kc[0] * kl) + rc[0] * rim;
        let cg = co.g * (am[1] + kc[1] * kl) + rc[1] * rim;
        let cb = co.b * (am[2] + kc[2] * kl) + rc[2] * rim;
        let gl: number;
        if (co.kind === K.GLYPH) gl = co.glyph;
        else if (edge && co.kind !== K.RING) {
          gl = lineGlyph(-ny, -nx);
          cr += light.edgeCol[0] * 0.5; cg += light.edgeCol[1] * 0.5; cb += light.edgeCol[2] * 0.5;
        } else if (co.kind === K.RING) {
          const ax = a[b + 6], ay = a[b + 7], az = a[b + 8];
          gl = this.dirGlyph(ay * nl[2] - az * nl[1], az * nl[0] - ax * nl[2], ax * nl[1] - ay * nl[0]);
        } else if (co.kind === K.FLOW) {
          gl = this.dirGlyph(a[b + 6], a[b + 7], a[b + 8]);
        } else gl = rampGlyph(l);
        if (fog) { cr += (fog[0] - cr) * fogK; cg += (fog[1] - cg) * fogK; cb += (fog[2] - cb) * fogK; }
        g.glyph[i] = gl;
        if (this.tag.length) this.tag[i] = 1;
        g.ink[i * 3] = clamp(cr * dim, 0, 1); g.ink[i * 3 + 1] = clamp(cg * dim, 0, 1); g.ink[i * 3 + 2] = clamp(cb * dim, 0, 1);
      }
    }
    // head and feet on screen for the scene
    const H = this.head;
    this.project(H[0], H[1], H[2], this.headScreen);
    for (let leg = 0; leg < 4; leg++) {
      this.project(this.feet[leg * 3], 0, this.feet[leg * 3 + 2], o);
      this.footScreen[leg * 2] = o[0]; this.footScreen[leg * 2 + 1] = o[1];
    }
  }

  /** Extend the dirty box, resetting newly covered cells. */
  private grow(c0: number, r0: number, c1: number, r1: number, cols: number) {
    const bb = this.bb;
    if (bb[2] < 0) {
      for (let r = r0; r <= r1; r++) { const o = r * cols; this.zb.fill(1e9, o + c0, o + c1 + 1); this.sid.fill(-1, o + c0, o + c1 + 1); }
      bb[0] = c0; bb[1] = r0; bb[2] = c1; bb[3] = r1;
      return;
    }
    if (c0 >= bb[0] && c1 <= bb[2] && r0 >= bb[1] && r1 <= bb[3]) return;
    const n0 = Math.min(c0, bb[0]), n1 = Math.min(r0, bb[1]), n2 = Math.max(c1, bb[2]), n3 = Math.max(r1, bb[3]);
    for (let r = n1; r <= n3; r++) {
      const o = r * cols;
      if (r < bb[1] || r > bb[3]) { this.zb.fill(1e9, o + n0, o + n2 + 1); this.sid.fill(-1, o + n0, o + n2 + 1); continue; }
      if (n0 < bb[0]) { this.zb.fill(1e9, o + n0, o + bb[0]); this.sid.fill(-1, o + n0, o + bb[0]); }
      if (n2 > bb[2]) { this.zb.fill(1e9, o + bb[2] + 1, o + n2 + 1); this.sid.fill(-1, o + bb[2] + 1, o + n2 + 1); }
    }
    bb[0] = n0; bb[1] = n1; bb[2] = n2; bb[3] = n3;
  }

  /** Is a local point visible (not behind the body) at its cell? Returns the cell index or -1. */
  visibleCell(x: number, y: number, z: number, cols: number, rows: number, slack: number): number {
    const o = this.tmp;
    this.project(x, y, z, o);
    const c = Math.floor(o[0] / CW), r = Math.floor(o[1] / CH);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return -1;
    const i = r * cols + c;
    const bb = this.bb;
    const inBox = bb[2] >= 0 && c >= bb[0] && c <= bb[2] && r >= bb[1] && r <= bb[3];
    if (inBox && this.sid[i] >= 0 && this.zb[i] < o[2] - slack) return -1;
    return i;
  }

  /** Glowing eyes, fangs and whiskers on top of the shaded body. */
  features(g: Grid, eyeCol: number[], eyeK: number, whiskCol: number[] | null, dim = 1) {
    const cols = g.cols, rows = g.rows;
    for (let sd = 0; sd < 2; sd++) {
      const i = this.visibleCell(this.eyes[sd * 3], this.eyes[sd * 3 + 1], this.eyes[sd * 3 + 2], cols, rows, 0.05);
      if (i < 0) continue;
      g.glyph[i] = eyeK > 0.75 ? G_EYE : G_O;
      g.ink[i * 3] = clamp(eyeCol[0] * eyeK * dim, 0, 1); g.ink[i * 3 + 1] = clamp(eyeCol[1] * eyeK * dim, 0, 1); g.ink[i * 3 + 2] = clamp(eyeCol[2] * eyeK * dim, 0, 1);
    }
    {
      // the nose tip: a dark pad letter
      const H = this.head, k = this.sh.headR / 0.2, na = (this.sh.head === 'cat' ? 0.31 : 0.39) * k, nb = -0.025 * k;
      const i = this.visibleCell(H[0] + na * H[3] + nb * H[6], H[1] + na * H[4] + nb * H[7], H[2] + na * H[5] + nb * H[8], cols, rows, 0.06);
      if (i >= 0) { g.glyph[i] = G_V; g.ink[i * 3] = 0.55 * dim; g.ink[i * 3 + 1] = 0.22 * dim; g.ink[i * 3 + 2] = 0.24 * dim; }
    }
    if (this.pose.jaw > 0.3 && this.sh.head === 'cat') {
      for (let f = 0; f < 4; f++) {
        const i = this.visibleCell(this.fangs[f * 3], this.fangs[f * 3 + 1], this.fangs[f * 3 + 2], cols, rows, 0.08);
        if (i < 0) continue;
        g.glyph[i] = f < 2 ? G_V : G_UP;
        g.ink[i * 3] = 0.98 * dim; g.ink[i * 3 + 1] = 0.96 * dim; g.ink[i * 3 + 2] = 0.86 * dim;
      }
    }
    if (whiskCol) {
      const H = this.head;
      const o = this.tmp;
      for (let sd = 0; sd < 2; sd++) {
        const c = sd ? 1 : -1;
        const wx = this.whisk[sd * 3], wy = this.whisk[sd * 3 + 1], wz = this.whisk[sd * 3 + 2];
        for (let k = 0; k < 3; k++) {
          const spread = (k - 1) * 0.47 - 0.1;
          const len = 0.15 * this.sh.headR / 0.2;
          const ex = wx + len * (0.2 * H[3] + c * H[9] + spread * H[6]);
          const ey = wy + len * (0.2 * H[4] + c * H[10] + spread * H[7]);
          const ez = wz + len * (0.2 * H[5] + c * H[11] + spread * H[8]);
          this.project(wx, wy, wz, o);
          const x0 = o[0], y0 = o[1], z0 = o[2];
          this.project(ex, ey, ez, o);
          const x1 = o[0], y1 = o[1], z1 = o[2];
          const dx = x1 - x0, dy = y1 - y0;
          const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx) / CW, Math.abs(dy) / CH) * 1.4));
          const gl = lineGlyph(dx, dy);
          for (let j = 1; j <= n; j++) {
            const u = j / n;
            const cc = Math.floor((x0 + dx * u) / CW), rr = Math.floor((y0 + dy * u) / CH);
            if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
            const i = rr * cols + cc;
            const dep = z0 + (z1 - z0) * u;
            const bb = this.bb;
            const inBox = cc >= bb[0] && cc <= bb[2] && rr >= bb[1] && rr <= bb[3];
            if (inBox && this.sid[i] >= 0 && this.zb[i] < dep - 0.06) continue;
            const k2 = (0.8 - 0.55 * u) * dim;
            g.glyph[i] = gl;
            g.ink[i * 3] = whiskCol[0] * k2; g.ink[i * 3 + 1] = whiskCol[1] * k2; g.ink[i * 3 + 2] = whiskCol[2] * k2;
          }
        }
      }
    }
  }

  /** Head-local coordinates (forward, up, side) of a local point. */
  headLocal(px: number, py: number, pz: number, out: Float64Array) {
    const H = this.head;
    const dx = px - H[0], dy = py - H[1], dz = pz - H[2];
    out[0] = dx * H[3] + dy * H[4] + dz * H[5];
    out[1] = dx * H[6] + dy * H[7] + dz * H[8];
    out[2] = dx * H[9] + dy * H[10] + dz * H[11];
  }
}
