// Original scene for this project (not derived from any other work).
// A four-legged creature built from a skeleton: a spine of six control points swept into a soft body
// (elliptic rings along a Catmull-Rom curve), two-bone legs placed by inverse kinematics on a gait
// that is driven by the distance travelled (so feet never slide), ears, eyes, whiskers or snout,
// and a tail chain. The Rat of Water and the Pig of Water are two specs of this one model.
import { clamp } from '../../kit/math.js';
import type { Rgb } from './common.js';
import { Painter, GL, type Mat } from './paint.js';
export type { Mat } from './paint.js';

const TAU = Math.PI * 2;

// Body and limb rings alternate by half a sample. Share both phases across
// animals and mirror passes. The largest ring has 160 samples.
const rings: Float64Array[] = [];
function unitRing(count: number, odd: number) {
  const index = count * 2 + odd;
  let points = rings[index];
  if (!points) {
    points = rings[index] = new Float64Array(count * 2);
    for (let j = 0; j < count; j++) {
      const a = (TAU * (j + odd * 0.5)) / count;
      points[j * 2] = Math.cos(a);
      points[j * 2 + 1] = Math.sin(a);
    }
  }
  return points;
}

export interface LegSpec {
  u: number; down: number; side: number; // attach point on the body (u along spine, below centre, out to the side)
  up: number; low: number; // bone lengths
  foot: number; footH: number; // foot length along the ground, ankle height
  r0: number; r1: number; r2: number; // radius at hip, knee, ankle
  bend: number; // +1 knee forward, -1 elbow back
  fwd: number; // neutral foot position ahead of the attach point
  footSide: number; // lateral foot distance from the mid line
}

export interface BeastSpec {
  rump: number; len: number; neck: number; head: number; // spine segment rest lengths
  arch: number;
  rumpDrop: number;
  // body profile along u (0 rump end .. 1 nose): half width, half height, centre drop
  pu: number[]; pw: number[]; ph: number[]; pdy: number[];
  front: LegSpec; hind: LegSpec;
  ear: { u: number; side: number; up: number; len: number; wid: number; floppy: boolean };
  eye: { u: number; side: number; up: number; r: number };
  tail: { len: number; r0: number; r1: number; n: number; curl: boolean };
  snoutDisc: boolean;
  whiskers: number; whiskerLen: number;
  tusks: boolean;
  fur: Mat; belly: Mat; face: Mat; skin: Mat; inner: Mat; hoof: Mat;
  eyeCol: Rgb; whiskerCol: Rgb; noseCol: Mat;
}

/** Everything that moves. Choreography writes it, layout() turns it into geometry. */
export class Pose {
  x = 0; y = 0; z = 0; // the hip, world
  heading = 0; // forward = (cos h, 0, -sin h)
  pitch = 0; // spine incline hip -> shoulder
  arch = 0; // extra back arch
  neckPitch = 0; headPitch = 0; headYaw = 0; headRoll = 0;
  roll = 0; // whole-body lean about the spine
  twist = 0; twistPhase = 0; // skin twist of a shake (radians, travelling along the body)
  earL = 0; earR = 0; earFlap = 0; // ear turn (rat) or flap (pig)
  tailLift = 0; tailWag = 0; tailPhase = 0; tailSide = 0;
  whisker = 0;
  gait = 0; // gait cycles travelled
  bound = 0; // 0 walk .. 1 bound
  stride = 0.7; lift = 0.12;
  tuck = 0; // front paws lifted to the chest
  air = 0; // leap stretch
  sit = 0; // hind legs folded
  ground = 0; // world y of the ground under the feet
  blink = 0;
}

const EYE: Mat = { dark: [0, 0, 0.01], mid: [0.03, 0.04, 0.1], light: [0.25, 0.35, 0.55], rim: [0.3, 0.4, 0.6], hatch: 0, gain: 0.8 };
const WALK = [0.25, 0.75, 0, 0.5]; // FL FR HL HR
const BOUND = [0.5, 0.58, 0, 0.08];

export class Beast {
  readonly s: BeastSpec;
  readonly K: number;
  cw: number;
  // spine samples
  px: Float64Array; py: Float64Array; pz: Float64Array;
  tx: Float64Array; ty: Float64Array; tz: Float64Array;
  nx: Float64Array; ny: Float64Array; nz: Float64Array;
  bx: Float64Array; by: Float64Array; bz: Float64Array;
  w: Float64Array; h: Float64Array; dy: Float64Array;
  private ctl = new Float64Array(18); // 6 control points (world)
  private knot = new Float64Array(6);
  // legs: hip, knee, ankle, toe (world) x 4
  legs = new Float64Array(4 * 12);
  feet = new Float64Array(4 * 4); // contact x, y, z, height above ground
  tail: Float64Array;
  fx = 1; fz = 0; sx = 0; sz = 1; // forward and side of the heading
  total: number;

  constructor(spec: BeastSpec, size: number, cellWorld: number) {
    this.s = scaleSpec(spec, size);
    const s = this.s;
    this.cw = cellWorld;
    this.total = s.rump + s.len + s.neck + s.head;
    const K = (this.K = Math.max(24, Math.ceil(this.total / (cellWorld * 0.55))));
    const mk = () => new Float64Array(K);
    this.px = mk(); this.py = mk(); this.pz = mk(); this.tx = mk(); this.ty = mk(); this.tz = mk();
    this.nx = mk(); this.ny = mk(); this.nz = mk(); this.bx = mk(); this.by = mk(); this.bz = mk();
    this.w = mk(); this.h = mk(); this.dy = mk();
    const L = [s.rump, s.len / 2, s.len / 2, s.neck, s.head];
    let acc = 0;
    this.knot[0] = 0;
    for (let i = 0; i < 5; i++) { acc += L[i]; this.knot[i + 1] = acc / this.total; }
    for (let k = 0; k < K; k++) {
      const u = k / (K - 1);
      this.w[k] = prof(s.pu, s.pw, u); this.h[k] = prof(s.pu, s.ph, u); this.dy[k] = prof(s.pu, s.pdy, u);
    }
    this.tail = new Float64Array((s.tail.n + 1) * 3);
  }

  /** index of the spine sample nearest u */
  ki(u: number) { return Math.round(clamp(u, 0, 1) * (this.K - 1)); }

  private local(a: number, b: number, c: number, o: Float64Array, i: number, P: Pose) {
    o[i] = P.x + a * this.fx + c * this.sx;
    o[i + 1] = P.y + b;
    o[i + 2] = P.z + a * this.fz + c * this.sz;
  }

  layout(P: Pose) {
    const s = this.s;
    this.fx = Math.cos(P.heading); this.fz = -Math.sin(P.heading);
    this.sx = Math.sin(P.heading); this.sz = Math.cos(P.heading);
    const th = P.pitch;
    const cT = Math.cos(th), sT = Math.sin(th);
    const C = this.ctl;
    // rump end, hip, mid back, shoulder in the sagittal plane
    const ra = th + s.rumpDrop;
    this.local(-s.rump * Math.cos(ra), -s.rump * Math.sin(ra), 0, C, 0, P);
    this.local(0, 0, 0, C, 3, P);
    const arch = s.arch + P.arch;
    this.local(s.len * 0.5 * cT - arch * sT, s.len * 0.5 * sT + arch * cT, 0, C, 6, P);
    const shA = s.len * cT, shB = s.len * sT;
    this.local(shA, shB, 0, C, 9, P);
    // neck and head turn with yaw
    const ph = th + P.neckPitch, ps = ph + P.headPitch;
    const y1 = P.headYaw * 0.45, y2 = P.headYaw;
    const na = shA + s.neck * Math.cos(ph) * Math.cos(y1), nb = shB + s.neck * Math.sin(ph), nc = -s.neck * Math.cos(ph) * Math.sin(y1);
    this.local(na, nb, nc, C, 12, P);
    this.local(na + s.head * Math.cos(ps) * Math.cos(y2), nb + s.head * Math.sin(ps), nc - s.head * Math.cos(ps) * Math.sin(y2), C, 15, P);

    // sample the spine
    const K = this.K;
    let ux = this.sx, uz = this.sz; // body side axis
    for (let k = 0; k < K; k++) {
      const u = k / (K - 1);
      let seg = 0;
      while (seg < 4 && u > this.knot[seg + 1]) seg++;
      const t = (u - this.knot[seg]) / (this.knot[seg + 1] - this.knot[seg]);
      crom(C, seg, t, this.tmp);
      this.px[k] = this.tmp[0]; this.py[k] = this.tmp[1]; this.pz[k] = this.tmp[2];
      let tx = this.tmp[3], ty = this.tmp[4], tz = this.tmp[5];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // side axis: heading side, orthogonal to the tangent
      let d = ux * tx + uz * tz;
      let nx = ux - tx * d, ny = -ty * d, nz = uz - tz * d;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      // up = side x tangent
      let bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
      // skin twist of a shake (and head roll near the head)
      const roll = P.roll + P.twist * Math.sin(P.twistPhase - u * 2.4) + (u > 0.7 ? P.headRoll * (u - 0.7) / 0.3 : 0);
      if (roll !== 0) {
        const c = Math.cos(roll), sn = Math.sin(roll);
        const qx = nx * c + bx * sn, qy = ny * c + by * sn, qz = nz * c + bz * sn;
        bx = bx * c - nx * sn; by = by * c - ny * sn; bz = bz * c - nz * sn;
        nx = qx; ny = qy; nz = qz;
      }
      this.tx[k] = tx; this.ty[k] = ty; this.tz[k] = tz;
      this.nx[k] = nx; this.ny[k] = ny; this.nz[k] = nz;
      this.bx[k] = bx; this.by[k] = by; this.bz[k] = bz;
      d = 0;
    }
    void ux; void uz;
    this.layoutLegs(P);
    this.layoutTail(P);
  }
  private tmp = new Float64Array(6);

  /** attach point of leg i (0 FL, 1 FR, 2 HL, 3 HR) into o[0..2] */
  private attach(i: number, o: Float64Array, oi: number) {
    const L = i < 2 ? this.s.front : this.s.hind;
    const k = this.ki(L.u);
    const side = i % 2 === 0 ? -1 : 1;
    const w = this.w[k], h = this.h[k];
    o[oi] = this.px[k] + this.bx[k] * (this.dy[k] - h * L.down) + this.nx[k] * side * w * L.side;
    o[oi + 1] = this.py[k] + this.by[k] * (this.dy[k] - h * L.down) + this.ny[k] * side * w * L.side;
    o[oi + 2] = this.pz[k] + this.bz[k] * (this.dy[k] - h * L.down) + this.nz[k] * side * w * L.side;
  }

  private layoutLegs(P: Pose) {
    const s = this.s;
    const duty = 0.62 + (0.42 - 0.62) * P.bound;
    const lg = this.legs;
    for (let i = 0; i < 4; i++) {
      const L = i < 2 ? s.front : s.hind;
      const side = i % 2 === 0 ? -1 : 1;
      this.attach(i, lg, i * 12);
      const hx = lg[i * 12], hy = lg[i * 12 + 1], hz = lg[i * 12 + 2];
      // gait foot on the ground
      const off = WALK[i] + (BOUND[i] - WALK[i]) * P.bound;
      let p = P.gait + off; p -= Math.floor(p);
      let rel: number, lift: number;
      if (p < duty) { rel = P.stride * (duty / 2 - p); lift = 0; }
      else {
        const q = (p - duty) / (1 - duty);
        rel = P.stride * (-duty / 2 + duty * q * q * (3 - 2 * q));
        lift = P.lift * Math.sin(Math.PI * q);
      }
      const anchor = (i < 2 ? s.len : 0) + L.fwd + rel;
      let cx = P.x + this.fx * anchor + this.sx * side * L.footSide;
      let cy = P.ground + lift;
      let cz = P.z + this.fz * anchor + this.sz * side * L.footSide;
      // front paws tucked to the chest (standing up)
      if (i < 2 && P.tuck > 0) {
        const k = this.ki(s.front.u + 0.05);
        const bd = -this.h[k] * 1.25, fw = 0.10 * this.total;
        const tx2 = this.px[k] + this.bx[k] * bd + this.tx[k] * fw + this.nx[k] * side * this.w[k] * 0.35;
        const ty2 = this.py[k] + this.by[k] * bd + this.ty[k] * fw + this.ny[k] * side * this.w[k] * 0.35;
        const tz2 = this.pz[k] + this.bz[k] * bd + this.tz[k] * fw + this.nz[k] * side * this.w[k] * 0.35;
        const a = P.tuck;
        cx += (tx2 - cx) * a; cy += (ty2 - cy) * a; cz += (tz2 - cz) * a;
      }
      // leap: front legs reach forward, hind legs push back
      if (P.air > 0) {
        const ll = L.up + L.low;
        const ax2 = hx + this.fx * (i < 2 ? 0.75 : -0.85) * ll, ay2 = hy - (i < 2 ? 0.55 : 0.35) * ll, az2 = hz + this.fz * (i < 2 ? 0.75 : -0.85) * ll;
        const a = P.air;
        cx += (ax2 - cx) * a; cy += (ay2 - cy) * a; cz += (az2 - cz) * a;
      }
      // hind legs folded when sitting: feet come forward under the hip
      if (i >= 2 && P.sit > 0) {
        const a = P.sit * 0.6;
        cx += this.fx * L.foot * 0.4 * a; cz += this.fz * L.foot * 0.4 * a;
      }
      this.feet[i * 4] = cx; this.feet[i * 4 + 1] = cy; this.feet[i * 4 + 2] = cz; this.feet[i * 4 + 3] = cy - P.ground;
      // ankle and toe
      const fb = i < 2 ? 0.25 : 0.45;
      const ankx = cx - this.fx * L.foot * fb, anky = cy + L.footH, ankz = cz - this.fz * L.foot * fb;
      lg[i * 12 + 9] = cx + this.fx * L.foot * (1 - fb); lg[i * 12 + 10] = cy + L.footH * 0.3; lg[i * 12 + 11] = cz + this.fz * L.foot * (1 - fb);
      // two-bone IK hip -> knee -> ankle
      let dx = ankx - hx, dy = anky - hy, dz = ankz - hz;
      let d = Math.hypot(dx, dy, dz) || 1e-6;
      const a = L.up, b = L.low;
      const dm = Math.min(d, (a + b) * 0.995);
      dx /= d; dy /= d; dz /= d; d = Math.max(dm, Math.abs(a - b) + 1e-3);
      const along = (a * a - b * b + d * d) / (2 * d);
      const hh = Math.sqrt(Math.max(0, a * a - along * along));
      // bend direction: forward of the body, orthogonal to the leg
      let px = this.fx, py = 0, pz = this.fz;
      const pd = px * dx + py * dy + pz * dz;
      px -= dx * pd; py -= dy * pd; pz -= dz * pd;
      const pl = Math.hypot(px, py, pz);
      if (pl < 1e-4) { px = 0; py = 1; pz = 0; } else { px /= pl; py /= pl; pz /= pl; }
      lg[i * 12 + 3] = hx + dx * along + px * hh * L.bend;
      lg[i * 12 + 4] = hy + dy * along + py * hh * L.bend;
      lg[i * 12 + 5] = hz + dz * along + pz * hh * L.bend;
      lg[i * 12 + 6] = hx + dx * d; lg[i * 12 + 7] = hy + dy * d; lg[i * 12 + 8] = hz + dz * d;
    }
  }

  private layoutTail(P: Pose) {
    const s = this.s, T = this.tail, n = s.tail.n;
    const k0 = 0;
    // start slightly above the rump end
    T[0] = this.px[k0] + this.bx[k0] * this.h[this.ki(0.06)] * 0.3;
    T[1] = this.py[k0] + this.by[k0] * this.h[this.ki(0.06)] * 0.3;
    T[2] = this.pz[k0] + this.bz[k0] * this.h[this.ki(0.06)] * 0.3;
    const seg = s.tail.len / n;
    // base direction: backwards along the rump tangent
    const bdx = -this.tx[k0], bdy = -this.ty[k0], bdz = -this.tz[k0];
    const basePitch = Math.atan2(bdy, Math.hypot(bdx, bdz));
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      let pa: number, ya: number;
      if (!s.tail.curl) {
        pa = basePitch * (1 - u) + P.tailLift * (0.4 + u) - 0.15 * u + 0.12 * Math.sin(P.tailPhase * 0.5 - u * 3);
        ya = P.tailSide * u + P.tailWag * Math.sin(P.tailPhase - u * 4.2) * (0.2 + u);
      } else {
        pa = 0; ya = 0;
      }
      const cp = Math.cos(pa);
      const dx = -this.fx * cp * Math.cos(ya) + this.sx * cp * Math.sin(ya);
      const dz = -this.fz * cp * Math.cos(ya) + this.sz * cp * Math.sin(ya);
      const dy = Math.sin(pa);
      T[i * 3] = T[i * 3 - 3] + dx * seg;
      T[i * 3 + 1] = Math.max(P.ground + s.tail.r1 + 0.004, T[i * 3 - 2] + dy * seg);
      T[i * 3 + 2] = T[i * 3 - 1] + dz * seg;
    }
  }

  // ---------------------------------------------------------------- drawing
  draw(pt: Painter, P: Pose, coarse = 1) {
    this.drawBody(pt, coarse);
    for (let i = 0; i < 4; i++) this.drawLeg(pt, i, coarse);
    this.drawHead(pt, P, coarse);
    this.drawTail(pt, P, coarse);
  }

  private drawBody(pt: Painter, coarse: number) {
    const s = this.s, K = this.K, cw = this.cw * coarse;
    const vx = pt.cam.vx, vy = pt.mirror ? -pt.cam.vy : pt.cam.vy, vz = pt.cam.vz;
    for (let k = 0; k < K; k += coarse) {
      const w = this.w[k], h = this.h[k];
      const m = clamp(Math.ceil((TAU * Math.max(w, h)) / (cw * 0.6)), 8, 160);
      const cx = this.px[k] + this.bx[k] * this.dy[k], cy = this.py[k] + this.by[k] * this.dy[k], cz = this.pz[k] + this.bz[k] * this.dy[k];
      const tx = this.tx[k], ty = this.ty[k], tz = this.tz[k];
      const nx = this.nx[k], ny = this.ny[k], nz = this.nz[k], bx = this.bx[k], by = this.by[k], bz = this.bz[k];
      const u = k / (K - 1);
      const ring = unitRing(m, k & 1);
      // a ring seen end-on has no meaningful outline direction: shade it with the ramp only
      const endOn = Math.abs(tx * vx + ty * vy + tz * vz) > 0.78;
      for (let j = 0; j < m; j++) {
        const ca = ring[j * 2], sa = ring[j * 2 + 1];
        let qx = nx * h * ca + bx * w * sa, qy = ny * h * ca + by * w * sa, qz = nz * h * ca + bz * w * sa;
        if (qx * vx + qy * vy + qz * vz < -0.12 * h * w) continue; // facing away (cheap early cull)
        const ql = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1; qx /= ql; qy /= ql; qz /= ql;
        const x = cx + nx * w * ca + bx * h * sa, y = cy + ny * w * ca + by * h * sa, z = cz + nz * w * ca + bz * h * sa;
        const mat = sa < -0.45 && u > 0.12 && u < 0.92 ? s.belly : u > 0.74 && u < 0.97 && sa > -0.2 ? s.face : s.fur;
        // fur flows back along the body and slightly down the flanks
        const fdx = -tx - bx * 0.35 * ca * ca, fdy = -ty - by * 0.35 * ca * ca, fdz = -tz - bz * 0.35 * ca * ca;
        const sel = hatchSel(k, j);
        if (endOn) pt.surf(x, y, z, qx, qy, qz, mat, 0, 0, 0, 1);
        else pt.surf(x, y, z, qx, qy, qz, mat, fdx, fdy, fdz, sel);
      }
    }
    // pig snout disc
    if (s.snoutDisc) {
      const k = K - 1;
      const w = this.w[k], h = this.h[k];
      const cx = this.px[k] + this.bx[k] * this.dy[k], cy = this.py[k] + this.by[k] * this.dy[k], cz = this.pz[k] + this.bz[k] * this.dy[k];
      const tx = this.tx[k], ty = this.ty[k], tz = this.tz[k];
      const nr = Math.max(2, Math.ceil(Math.max(w, h) / (cw * 0.5)));
      for (let ri = 1; ri <= nr; ri++) {
        const rr = ri / nr;
        const m = clamp(Math.ceil((TAU * Math.max(w, h) * rr) / (cw * 0.5)), 6, 120);
        for (let j = 0; j < m; j++) {
          const a = (TAU * j) / m, ca = Math.cos(a), sa = Math.sin(a);
          const ox = this.nx[k] * w * rr * ca + this.bx[k] * h * rr * sa;
          const oy = this.ny[k] * w * rr * ca + this.by[k] * h * rr * sa;
          const oz = this.nz[k] * w * rr * ca + this.bz[k] * h * rr * sa;
          // the disc bulges a little
          const bul = (1 - rr * rr) * 0.25 * w;
          const nqx = tx * 0.8 + ox / w * 0.5, nqy = ty * 0.8 + oy / w * 0.5, nqz = tz * 0.8 + oz / w * 0.5;
          const ql = Math.hypot(nqx, nqy, nqz) || 1;
          // nostrils: two dark ovals
          const dxn = Math.abs(rr * ca) - 0.42, dyn = rr * sa + 0.05;
          const nost = dxn * dxn / 0.025 + dyn * dyn / 0.06 < 1;
          if (nost) {
            pt.surf(cx + ox + tx * bul, cy + oy + ty * bul, cz + oz + tz * bul, nqx / ql, nqy / ql, nqz / ql, s.hoof, 0, 0, 0, 1);
          } else {
            pt.surf(cx + ox + tx * bul, cy + oy + ty * bul, cz + oz + tz * bul, nqx / ql, nqy / ql, nqz / ql, s.noseCol, rr > 0.86 ? -ca * ty : 0, rr > 0.86 ? sa : 0, 0, rr > 0.86 ? 0 : 1);
          }
        }
      }
    }
  }

  private tube(pt: Painter, ax: number, ay: number, az: number, ra: number, bx: number, by: number, bz: number, rb: number, m0: Mat, coarse: number, cull = true) {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    dx /= len; dy /= len; dz /= len;
    // orthonormal frame around the axis
    let ex = 0, ey = 1, ez = 0;
    if (Math.abs(dy) > 0.9) { ex = 1; ey = 0; }
    const pd = ex * dx + ey * dy + ez * dz; ex -= dx * pd; ey -= dy * pd; ez -= dz * pd;
    const l = Math.hypot(ex, ey, ez) || 1; ex /= l; ey /= l; ez /= l;
    const fx = dy * ez - dz * ey, fy = dz * ex - dx * ez, fz = dx * ey - dy * ex;
    const cw = this.cw * coarse;
    const vx = pt.cam.vx, vy = pt.mirror ? -pt.cam.vy : pt.cam.vy, vz = pt.cam.vz;
    const n = Math.max(1, Math.ceil(len / (cw * 0.55)));
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      const r = ra + (rb - ra) * s;
      const cx = ax + dx * len * s, cy = ay + dy * len * s, cz = az + dz * len * s;
      const m = clamp(Math.ceil((TAU * r) / (cw * 0.62)), 6, 80);
      const ring = unitRing(m, i & 1);
      for (let j = 0; j < m; j++) {
        const ca = ring[j * 2], sa = ring[j * 2 + 1];
        const qx = ex * ca + fx * sa, qy = ey * ca + fy * sa, qz = ez * ca + fz * sa;
        if (cull && qx * vx + qy * vy + qz * vz < -0.12) continue;
        pt.surf(cx + qx * r, cy + qy * r, cz + qz * r, qx, qy, qz, m0, dx, dy, dz, hatchSel(i, j), cull);
      }
    }
  }

  ball(pt: Painter, cx: number, cy: number, cz: number, r: number, m: Mat, coarse = 1) {
    const cw = this.cw * coarse;
    const nl = Math.max(3, Math.ceil((Math.PI * r) / (cw * 0.5)));
    for (let i = 0; i <= nl; i++) {
      const th = (Math.PI * i) / nl, st = Math.sin(th), ct = Math.cos(th);
      const m2 = Math.max(4, Math.ceil((TAU * r * st) / (cw * 0.55)));
      for (let j = 0; j < m2; j++) {
        const a = (TAU * j) / m2;
        const qx = st * Math.cos(a), qy = ct, qz = st * Math.sin(a);
        pt.surf(cx + qx * r, cy + qy * r, cz + qz * r, qx, qy, qz, m, 0, 0, 0, 1);
      }
    }
  }

  private drawLeg(pt: Painter, i: number, coarse: number) {
    const s = this.s, L = i < 2 ? s.front : s.hind, g = this.legs, o = i * 12;
    this.tube(pt, g[o], g[o + 1], g[o + 2], L.r0, g[o + 3], g[o + 4], g[o + 5], L.r1, s.fur, coarse);
    this.tube(pt, g[o + 3], g[o + 4], g[o + 5], L.r1, g[o + 6], g[o + 7], g[o + 8], L.r2, i < 2 || s.snoutDisc ? s.fur : s.fur, coarse);
    this.tube(pt, g[o + 6], g[o + 7], g[o + 8], L.r2, g[o + 9], g[o + 10], g[o + 11], L.r2 * 0.8, s.hoof, coarse);
  }

  private drawHead(pt: Painter, P: Pose, coarse: number) {
    const s = this.s;
    // ---- ears
    const E = s.ear;
    const k = this.ki(E.u);
    for (let sd = -1; sd <= 1; sd += 2) {
      const turn = sd < 0 ? P.earL : P.earR;
      const w = this.w[k], h = this.h[k];
      const tx = this.tx[k], ty = this.ty[k], tz = this.tz[k];
      const nx = this.nx[k] * sd, ny = this.ny[k] * sd, nz = this.nz[k] * sd;
      const bx = this.bx[k], by = this.by[k], bz = this.bz[k];
      // the ear root sits on the skin, in the direction (side, up) around the head
      const ea = Math.atan2(E.up, E.side), ec = Math.cos(ea) * 0.97, es = Math.sin(ea) * 0.97;
      const ox = this.px[k] + nx * w * ec + bx * (h * es + this.dy[k]);
      const oy = this.py[k] + ny * w * ec + by * (h * es + this.dy[k]);
      const oz = this.pz[k] + nz * w * ec + bz * (h * es + this.dy[k]);
      if (!E.floppy) {
        // round cupped rat ear: e1 points up and out, the face turns forward with `turn`
        const ca = Math.cos(turn), sa = Math.sin(turn);
        let e1x = bx * 0.85 + nx * 0.5 - tx * 0.15, e1y = by * 0.85 + ny * 0.5 - ty * 0.15, e1z = bz * 0.85 + nz * 0.5 - tz * 0.15;
        let l = Math.hypot(e1x, e1y, e1z); e1x /= l; e1y /= l; e1z /= l;
        // face normal: between side and forward
        let fnx = nx * ca + tx * sa, fny = ny * ca + ty * sa, fnz = nz * ca + tz * sa;
        const d = fnx * e1x + fny * e1y + fnz * e1z; fnx -= e1x * d; fny -= e1y * d; fnz -= e1z * d;
        l = Math.hypot(fnx, fny, fnz); fnx /= l; fny /= l; fnz /= l;
        const e2x = e1y * fnz - e1z * fny, e2y = e1z * fnx - e1x * fnz, e2z = e1x * fny - e1y * fnx;
        const R = E.len, cw = this.cw * coarse;
        const cx = ox + e1x * R * 0.8, cy = oy + e1y * R * 0.8, cz = oz + e1z * R * 0.8;
        const nr = Math.max(2, Math.ceil(R / (cw * 0.5)));
        for (let ri = 1; ri <= nr; ri++) {
          const rr = ri / nr;
          const m = clamp(Math.ceil((TAU * R * rr) / (cw * 0.5)), 6, 90);
          for (let j = 0; j < m; j++) {
            const a = (TAU * (j + 0.5 * (ri & 1))) / m, c1 = Math.cos(a), s1 = Math.sin(a);
            const cup = (1 - rr * rr) * R * 0.3;
            const px = cx + (e1x * c1 * 1.0 + e2x * s1 * E.wid) * R * rr - fnx * cup;
            const py = cy + (e1y * c1 * 1.0 + e2y * s1 * E.wid) * R * rr - fny * cup;
            const pz = cz + (e1z * c1 * 1.0 + e2z * s1 * E.wid) * R * rr - fnz * cup;
            // normal tilts outwards towards the rim
            const qx = fnx + (e1x * c1 + e2x * s1) * rr * 0.6, qy = fny + (e1y * c1 + e2y * s1) * rr * 0.6, qz = fnz + (e1z * c1 + e2z * s1) * rr * 0.6;
            const ql = Math.hypot(qx, qy, qz);
            const facing = qx * pt.cam.vx + qy * pt.cam.vy + qz * pt.cam.vz > 0;
            const mat = facing && rr < 0.82 ? s.inner : s.fur;
            const edge = rr > 0.9;
            pt.surf(px, py, pz, qx / ql, qy / ql, qz / ql, mat, edge ? -e1x * s1 + e2x * c1 : 0, edge ? -e1y * s1 + e2y * c1 : 0, edge ? -e1z * s1 + e2z * c1 : 0, edge ? 0 : 1, false);
          }
        }
      } else {
        // floppy pig ear: a soft triangle hinged at the top of the head, hanging forward and out
        const flap = turn + P.earFlap * (sd < 0 ? 1 : 0.8);
        // hanging direction: forward and a little down from the crown; flapping lifts it
        const phi = 0.55 + flap;
        const cf = Math.cos(phi), sf = Math.sin(phi);
        let hx = tx * cf + bx * sf + nx * 0.75, hy = ty * cf + by * sf + ny * 0.75, hz = tz * cf + bz * sf + nz * 0.75;
        let l = Math.hypot(hx, hy, hz); hx /= l; hy /= l; hz /= l;
        // width direction: along the head
        let wx = tx, wy = ty, wz = tz;
        const d = wx * hx + wy * hy + wz * hz; wx -= hx * d; wy -= hy * d; wz -= hz * d;
        l = Math.hypot(wx, wy, wz); wx /= l; wy /= l; wz /= l;
        const fnx = hy * wz - hz * wy, fny = hz * wx - hx * wz, fnz = hx * wy - hy * wx;
        const R = E.len, cw = this.cw * coarse;
        const nu = Math.max(3, Math.ceil(R / (cw * 0.45)));
        for (let i = 0; i <= nu; i++) {
          const v = i / nu;
          const half = E.wid * R * (1 - v) * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, v * 1.4 + 0.2)));
          const nw = Math.max(1, Math.ceil((2 * half) / (cw * 0.5)));
          const droop = v * v * R * 0.25;
          for (let j = 0; j <= nw; j++) {
            const q = -1 + (2 * j) / nw;
            const curl = (1 - q * q) * R * 0.08;
            const px = ox + hx * R * v + wx * half * q + fnx * (curl - droop * 0.3) - by * droop;
            const py = oy + hy * R * v + wy * half * q + fny * (curl - droop * 0.3) - by * droop * 0;
            const pz = oz + hz * R * v + wz * half * q + fnz * (curl - droop * 0.3);
            const facing = fnx * pt.cam.vx + fny * pt.cam.vy + fnz * pt.cam.vz;
            const edge = j === 0 || j === nw || i === nu;
            const inner = facing < 0 && Math.abs(q) < 0.7 && v < 0.85;
            pt.surf(px, py, pz, fnx + wx * q * 0.4, fny + wy * q * 0.4, fnz + wz * q * 0.4, inner ? s.inner : s.fur, edge ? hx : 0, edge ? hy : 0, edge ? hz : 0, edge ? 0 : 1, false);
          }
        }
      }
    }
    // ---- eyes: a dark bead with a moon glint
    const ek = this.ki(s.eye.u);
    for (let sd = -1; sd <= 1; sd += 2) {
      const w = this.w[ek], h = this.h[ek];
      const nx = this.nx[ek] * sd, ny = this.ny[ek] * sd, nz = this.nz[ek] * sd;
      const qa = Math.atan2(s.eye.up, s.eye.side), qc = Math.cos(qa) * 0.93, qs = Math.sin(qa) * 0.93;
      const ex = this.px[ek] + nx * w * qc + this.bx[ek] * (h * qs + this.dy[ek]);
      const ey = this.py[ek] + ny * w * qc + this.by[ek] * (h * qs + this.dy[ek]);
      const ez = this.pz[ek] + nz * w * qc + this.bz[ek] * (h * qs + this.dy[ek]);
      const face = nx * pt.cam.vx + ny * pt.cam.vy + nz * pt.cam.vz;
      if (face < -0.15) continue;
      const blink = P.blink > 0.5;
      const ec = s.eyeCol;
      if (!blink) this.ball(pt, ex, ey, ez, s.eye.r * 1.6, EYE, coarse);
      else pt.dot(ex, ey, ez, GL.dash, ec[0] * 0.35, ec[1] * 0.35, ec[2] * 0.45, -s.eye.r * 2);
      if (!blink && face > 0.05) pt.dot(ex, ey, ez, GL.o, ec[0], ec[1], ec[2], -s.eye.r * 3, 0, -0.15);
      // a tiny sparkle beside the eye that comes and goes with the moonlight
      if (!blink && face > 0.25 && !pt.mirror) pt.dot(ex, ey, ez, GL.star, 0.95, 0.98, 1, -s.eye.r * 4, -0.6, -0.55);
    }
    // ---- nose, whiskers, tusks
    const K = this.K, kn = K - 1;
    const tipx = this.px[kn] + this.tx[kn] * this.s.head * 0.03, tipy = this.py[kn] + this.ty[kn] * this.s.head * 0.03, tipz = this.pz[kn] + this.tz[kn] * this.s.head * 0.03;
    if (!s.snoutDisc) this.ball(pt, tipx, tipy, tipz, Math.max(this.cw * 0.7, this.s.head * 0.07), s.noseCol, coarse);
    if (s.whiskers > 0) {
      const kw = this.ki(0.965);
      const wc = s.whiskerCol;
      for (let sd = -1; sd <= 1; sd += 2) {
        const nx = this.nx[kw] * sd, ny = this.ny[kw] * sd, nz = this.nz[kw] * sd;
        const bx0 = this.px[kw] + nx * this.w[kw] * 0.8, by0 = this.py[kw] + ny * this.w[kw] * 0.8, bz0 = this.pz[kw] + nz * this.w[kw] * 0.8;
        for (let i = 0; i < s.whiskers; i++) {
          const fan = (i - (s.whiskers - 1) / 2) * 0.32;
          const tw = P.whisker * (0.6 + 0.4 * Math.sin(i * 2.1 + sd));
          const dxw = nx * 0.85 + this.tx[kw] * (0.15 + tw) + this.bx[kw] * (fan - 0.05);
          const dyw = ny * 0.85 + this.ty[kw] * (0.15 + tw) + this.by[kw] * (fan - 0.05);
          const dzw = nz * 0.85 + this.tz[kw] * (0.15 + tw) + this.bz[kw] * (fan - 0.05);
          const l = s.whiskerLen * (1 - Math.abs(fan) * 0.4) / Math.hypot(dxw, dyw, dzw);
          pt.line(bx0, by0, bz0, bx0 + dxw * l, by0 + dyw * l, bz0 + dzw * l, wc[0], wc[1], wc[2]);
        }
      }
    }
    if (s.tusks) {
      const kt = this.ki(0.95);
      for (let sd = -1; sd <= 1; sd += 2) {
        const nx = this.nx[kt] * sd, ny = this.ny[kt] * sd, nz = this.nz[kt] * sd;
        const w = this.w[kt], h = this.h[kt];
        const x0 = this.px[kt] + nx * w * 0.85 - this.bx[kt] * h * 0.55, y0 = this.py[kt] + ny * w * 0.85 - this.by[kt] * h * 0.55, z0 = this.pz[kt] + nz * w * 0.85 - this.bz[kt] * h * 0.55;
        const l = h * 0.45;
        const x1 = x0 + (this.bx[kt] * 0.8 + nx * 0.4 + this.tx[kt] * 0.3) * l, y1 = y0 + (this.by[kt] * 0.8 + ny * 0.4 + this.ty[kt] * 0.3) * l, z1 = z0 + (this.bz[kt] * 0.8 + nz * 0.4 + this.tz[kt] * 0.3) * l;
        pt.line(x0, y0, z0, x1, y1, z1, 0.95, 0.93, 0.85);
      }
    }
  }

  private drawTail(pt: Painter, P: Pose, coarse: number) {
    const s = this.s, T = this.tail, n = s.tail.n;
    if (s.tail.curl) {
      // corkscrew: a short helix off the rump, springing with the body
      const k0 = 0;
      const ox = T[0], oy = T[1], oz = T[2];
      const ax = -this.tx[k0] * 0.6, ay = 0.8, az = -this.tz[k0] * 0.6;
      const al = Math.hypot(ax, ay, az);
      const dx = ax / al, dy = ay / al, dz = az / al;
      // perpendicular axes
      let ex = this.sx, ey = 0, ez = this.sz;
      const d = ex * dx + ey * dy + ez * dz; ex -= dx * d; ey -= dy * d; ez -= dz * d;
      const el = Math.hypot(ex, ey, ez); ex /= el; ey /= el; ez /= el;
      const fx = dy * ez - dz * ey, fy = dz * ex - dx * ez, fz = dx * ey - dy * ex;
      const N = 40;
      const L = s.tail.len, R = L * 0.22;
      let qx = ox, qy = oy, qz = oz;
      for (let i = 1; i <= N; i++) {
        const u = i / N;
        const a = u * TAU * 1.6 + P.tailPhase + P.tailWag * Math.sin(P.tailPhase * 1.7) ;
        const rr = R * (0.4 + 0.6 * u);
        const along = L * 0.55 * u + P.tailLift * 0.1 * u;
        const x = ox + dx * along + (ex * Math.cos(a) + fx * Math.sin(a)) * rr - ex * R * 0.4;
        const y = oy + dy * along + (ey * Math.cos(a) + fy * Math.sin(a)) * rr - ey * R * 0.4;
        const z = oz + dz * along + (ez * Math.cos(a) + fz * Math.sin(a)) * rr - ez * R * 0.4;
        const c = s.fur.light;
        const br = 0.55 + 0.35 * Math.sin(a + 1);
        pt.line(qx, qy, qz, x, y, z, c[0] * br, c[1] * br, c[2] * br);
        qx = x; qy = y; qz = z;
      }
      return;
    }
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const r0 = s.tail.r0 + (s.tail.r1 - s.tail.r0) * u, r1 = s.tail.r0 + (s.tail.r1 - s.tail.r0) * ((i + 1) / n);
      if (r0 > this.cw * 0.55 * coarse) {
        this.tube(pt, T[i * 3], T[i * 3 + 1], T[i * 3 + 2], r0, T[i * 3 + 3], T[i * 3 + 4], T[i * 3 + 5], r1, s.skin, coarse);
      } else {
        const c = s.skin.light, br = 0.75 - 0.35 * u;
        pt.line(T[i * 3], T[i * 3 + 1], T[i * 3 + 2], T[i * 3 + 3], T[i * 3 + 4], T[i * 3 + 5], c[0] * br, c[1] * br, c[2] * br);
      }
    }
  }
}

function hatchSel(k: number, j: number): number {
  // stripes of fur strokes that follow the body, broken up a little
  const v = (j * 0.6180339 + Math.floor(k / 2) * 0.1372) % 1;
  return v;
}

function prof(us: number[], vs: number[], u: number): number {
  if (u <= us[0]) return vs[0];
  for (let i = 1; i < us.length; i++) if (u <= us[i]) {
    const t = (u - us[i - 1]) / (us[i] - us[i - 1]);
    const e = t * t * (3 - 2 * t);
    return vs[i - 1] + (vs[i] - vs[i - 1]) * e;
  }
  return vs[vs.length - 1];
}

/** Catmull-Rom through control points C (6 points, xyz), segment seg (0..4), local t: position and tangent into o. */
function crom(C: Float64Array, seg: number, t: number, o: Float64Array) {
  for (let m = 0; m < 3; m++) {
    const p1 = C[seg * 3 + m], p2 = C[(seg + 1) * 3 + m];
    const p0 = seg > 0 ? C[(seg - 1) * 3 + m] : 2 * p1 - p2;
    const p3 = seg < 4 ? C[(seg + 2) * 3 + m] : 2 * p2 - p1;
    const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * p0 - 5 * p1 + 4 * p2 - p3, c = -p0 + p2;
    o[m] = 0.5 * (2 * p1 + c * t + b * t * t + a * t * t * t);
    o[3 + m] = 0.5 * (c + 2 * b * t + 3 * a * t * t);
  }
}

function scaleSpec(s: BeastSpec, k: number): BeastSpec {
  const L = (l: LegSpec): LegSpec => ({ ...l, up: l.up * k, low: l.low * k, foot: l.foot * k, footH: l.footH * k, r0: l.r0 * k, r1: l.r1 * k, r2: l.r2 * k, fwd: l.fwd * k, footSide: l.footSide * k });
  return {
    ...s,
    rump: s.rump * k, len: s.len * k, neck: s.neck * k, head: s.head * k, arch: s.arch * k,
    pw: s.pw.map((v) => v * k), ph: s.ph.map((v) => v * k), pdy: s.pdy.map((v) => v * k),
    front: L(s.front), hind: L(s.hind),
    ear: { ...s.ear, len: s.ear.len * k },
    eye: { ...s.eye, r: s.eye.r * k },
    tail: { ...s.tail, len: s.tail.len * k, r0: s.tail.r0 * k, r1: s.tail.r1 * k },
    whiskerLen: s.whiskerLen * k,
  };
}
