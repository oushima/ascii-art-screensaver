// Original scene for this project (not derived from any other work).
// A horned quadruped built from parts: a lofted torso with muscle lobes, two-bone legs solved towards hoof
// targets, a lofted head with horns, ears and eyes, a swinging tail, optional beard and shaggy fur.
// The scene supplies a pose each frame (pure function of time); this file only builds and draws it.
import { Cam, Canvas, Light, GL, rampGlyph, lineGlyphCells } from './canvas.js';

export type Rgb = [number, number, number];
export interface LoftKey { x: number; y: number; hT: number; hB: number; w: number }
export interface HeadKey { a: number; b: number; hT: number; hB: number; w: number }
/** A muscle: a bulge on the torso centred at local x and elevation e (radians, + is up), shifted by a leg swing. */
export interface Lobe { x: number; e: number; sx: number; se: number; amp: number; leg: -1 | 0 | 1 }
export interface LegSpec {
  anchor: [number, number, number]; // shoulder or hip, local
  upper: [number, number]; // elbow / stifle rest offset from the anchor (x, y)
  l1: number; l2: number; pastern: number;
  r: [number, number, number, number, number]; // radii: anchor, elbow, knee, fetlock, hoof
  front: boolean;
}
export interface BeastSpec {
  torso: LoftKey[];
  box: number;
  lobes: Lobe[];
  ribs: number;
  neckFrom: number; neckTo: number;
  headPivot: [number, number];
  headRest: number;
  head: HeadKey[];
  horn: { base0: [number, number, number]; pts: [number, number, number][]; r0: number; r1: number; ridges: number; base: Rgb; mid: Rgb; tip: Rgb } | null;
  ear: { a: number; b: number; c: number; len: number; wid: number; droop: number; lift: number };
  eye: [number, number, number];
  nostril: [number, number, number];
  beard: { a: number; b: number; len: number; strands: number } | null;
  forelock: number;
  legs: { front: LegSpec; hind: LegSpec };
  tail: { root: [number, number]; len: number; r: number; tuft: number; up: number };
  coat: Rgb; coatTop: Rgb; belly: Rgb; sock: Rgb; muzzle: Rgb; hoof: Rgb; face: Rgb;
  shag: number; // long fur strands along the flank and chest (0 = none)
  gloss: number;
}

/** Everything the scene animates. World units; heading 0 faces +x. Legs: 0 FL, 1 FR, 2 HL, 3 HR (L = -z side). */
export class BeastPose {
  x = 0; y = 0; z = 0; heading = 0; pitch = 0; roll = 0; scale = 1;
  feet = new Float64Array(12);
  lift = new Float64Array(4); // 0 planted .. 1 high in swing: folds the pastern
  swing = new Float64Array(4); // upper-bone swing angle (radians, + forward)
  headYaw = 0; headPitch = 0; headRoll = 0;
  tailSwing = 0; tailPhase = 0; tailLift = 0;
  earL = 0; earR = 0;
  breath = 0; blink = 0;
  wind = 0; windPhase = 0;
  t = 0;
}

const TAU = Math.PI * 2;
const smooth = (a: number, b: number, x: number) => { let v = (x - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };

function cr(a: Float64Array, s: number): number {
  const n = a.length;
  const i = Math.floor(s), f = s - i;
  const p0 = a[Math.max(0, Math.min(n - 1, i - 1))], p1 = a[Math.max(0, Math.min(n - 1, i))], p2 = a[Math.max(0, Math.min(n - 1, i + 1))], p3 = a[Math.max(0, Math.min(n - 1, i + 2))];
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
}

const MAXU = 420, MAXT = 260;

export class Beast {
  // torso keys as columns
  private kx: Float64Array; private ky: Float64Array; private khT: Float64Array; private khB: Float64Array; private kw: Float64Array;
  private hka: Float64Array; private hkb: Float64Array; private hkhT: Float64Array; private hkhB: Float64Array; private hkw: Float64Array;
  private torsoLen: number; private torsoCirc: number; private headLen: number; private headCirc: number;
  // grid scratch
  private P = new Float32Array(MAXU * MAXT * 3);
  private S = new Float32Array(MAXU * MAXT * 3); // screen x, y, depth (depth 1e9 = invalid)
  private E = new Float32Array(MAXU * MAXT); // elevation / aux
  private C = new Float64Array(MAXU * 3); // section centres
  private LX = new Float64Array(MAXU); // local x per section
  private cs = new Float64Array(MAXT); private sn = new Float64Array(MAXT); private su = new Float64Array(MAXT); private cu = new Float64Array(MAXT); private el = new Float64Array(MAXT);
  private LE = new Float64Array(12 * MAXT); private LXv = new Float64Array(24);
  // frames
  Fx = 1; Fy = 0; Fz = 0; Ux = 0; Uy = 1; Uz = 0; Sx = 0; Sy = 0; Sz = 1;
  hFx = 1; hFy = 0; hFz = 0; hUx = 0; hUy = 1; hUz = 0; hSx = 0; hSy = 0; hSz = 1; hOx = 0; hOy = 0; hOz = 0;
  private pose!: BeastPose;
  private cellW = 0.02;
  private tmp = new Float64Array(16);
  /** Outputs for the scene: nostril world positions and the head forward direction. */
  nose = new Float64Array(6);
  hoofWorld = new Float64Array(12);
  bbox = new Float64Array(4); // min col, min row, max col, max row of what was drawn this frame
  private hornPts: Float64Array | null = null;

  constructor(readonly spec: BeastSpec) {
    const T = spec.torso;
    this.kx = Float64Array.from(T.map((k) => k.x)); this.ky = Float64Array.from(T.map((k) => k.y));
    this.khT = Float64Array.from(T.map((k) => k.hT)); this.khB = Float64Array.from(T.map((k) => k.hB)); this.kw = Float64Array.from(T.map((k) => k.w));
    const H = spec.head;
    this.hka = Float64Array.from(H.map((k) => k.a)); this.hkb = Float64Array.from(H.map((k) => k.b));
    this.hkhT = Float64Array.from(H.map((k) => k.hT)); this.hkhB = Float64Array.from(H.map((k) => k.hB)); this.hkw = Float64Array.from(H.map((k) => k.w));
    let len = 0, circ = 0;
    for (let i = 1; i < T.length; i++) len += Math.sqrt((T[i].x - T[i - 1].x) * (T[i].x - T[i - 1].x) + (T[i].y - T[i - 1].y) * (T[i].y - T[i - 1].y));
    for (const k of T) circ = Math.max(circ, Math.PI * (k.hT + k.hB + 2 * k.w) * 0.5 * 1.05);
    this.torsoLen = len * 1.1; this.torsoCirc = circ;
    len = 0; circ = 0;
    for (let i = 1; i < H.length; i++) len += Math.sqrt((H[i].a - H[i - 1].a) * (H[i].a - H[i - 1].a) + (H[i].b - H[i - 1].b) * (H[i].b - H[i - 1].b));
    for (const k of H) circ = Math.max(circ, Math.PI * (k.hT + k.hB + 2 * k.w) * 0.5);
    this.headLen = len * 1.2; this.headCirc = circ * 1.2;
    if (spec.horn) {
      // horn points are given as (out, back, up) from the horn base in the body's frame; store them in head axes
      const n = spec.horn.pts.length;
      this.hornPts = new Float64Array(n * 3);
      const ca = Math.cos(spec.headRest), sa = Math.sin(spec.headRest);
      const hb = spec.horn.base0;
      spec.horn.pts.forEach((p, i) => {
        const wx = -p[1], wy = p[2];
        this.hornPts![i * 3] = hb[0] + wx * ca + wy * sa;
        this.hornPts![i * 3 + 1] = hb[1] - wx * sa + wy * ca;
        this.hornPts![i * 3 + 2] = hb[2] + p[0];
      });
    }
  }

  // ---- frames ----
  private setFrame(p: BeastPose) {
    const ch = Math.cos(p.heading), sh = Math.sin(p.heading), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
    const Fx = ch * cp, Fy = sp, Fz = sh * cp;
    const Ux = -ch * sp, Uy = cp, Uz = -sh * sp;
    const Sx = -sh, Sy = 0, Sz = ch;
    const cr_ = Math.cos(p.roll), sr = Math.sin(p.roll);
    this.Fx = Fx; this.Fy = Fy; this.Fz = Fz;
    this.Ux = Ux * cr_ + Sx * sr; this.Uy = Uy * cr_ + Sy * sr; this.Uz = Uz * cr_ + Sz * sr;
    this.Sx = Sx * cr_ - Ux * sr; this.Sy = Sy * cr_ - Uy * sr; this.Sz = Sz * cr_ - Uz * sr;
  }
  /** local -> world into tmp[o..o+2] */
  private W(lx: number, ly: number, lz: number, o: number) {
    const p = this.pose, s = p.scale, t = this.tmp;
    t[o] = p.x + s * (this.Fx * lx + this.Ux * ly + this.Sx * lz);
    t[o + 1] = p.y + s * (this.Fy * lx + this.Uy * ly + this.Sy * lz);
    t[o + 2] = p.z + s * (this.Fz * lx + this.Uz * ly + this.Sz * lz);
  }
  /** head-local (a along face, b up, c side) -> world into tmp[o..] */
  private H(a: number, b: number, c: number, o: number) {
    const s = this.pose.scale, t = this.tmp;
    t[o] = this.hOx + s * (this.hFx * a + this.hUx * b + this.hSx * c);
    t[o + 1] = this.hOy + s * (this.hFy * a + this.hUy * b + this.hSy * c);
    t[o + 2] = this.hOz + s * (this.hFz * a + this.hUz * b + this.hSz * c);
  }

  /** Neck bend: rotate a local point about the head pivot by a share of the head's yaw and pitch. */
  private bend(lx: number, ly: number, lz: number, o: number) {
    const sp = this.spec, p = this.pose;
    const w = smooth(sp.neckFrom, sp.neckTo, lx);
    if (w <= 0) { this.W(lx, ly, lz, o); return; }
    const px = sp.neckFrom, py = sp.headPivot[1];
    const ap = p.headPitch * 0.45 * w, ay = p.headYaw * 0.55 * w;
    let x = lx - px, y = ly - py, z = lz;
    const ca = Math.cos(ap), sa = Math.sin(ap);
    const x1 = x * ca - y * sa, y1 = x * sa + y * ca;
    const cb = Math.cos(ay), sb = Math.sin(ay);
    x = x1 * cb - z * sb; z = x1 * sb + z * cb; y = y1;
    this.W(px + x, py + y, z, o);
  }

  exposure = 2.1;
  draw(cv: Canvas, cam: Cam, L: Light, pose: BeastPose) {
    this.pose = pose;
    const ex0 = L.exposure; L.exposure = this.exposure;
    this.setFrame(pose);
    // world size of one cell width near the body
    this.W(0, 1, 0, 0);
    if (!cam.project(this.tmp[0], this.tmp[1], this.tmp[2])) return;
    this.cellW = (12 / cam.sh);
    this.bbox[0] = 1e9; this.bbox[1] = 1e9; this.bbox[2] = -1e9; this.bbox[3] = -1e9;
    this.headFrame();
    this.drawTorso(cv, cam, L);
    this.drawLegs(cv, cam, L);
    this.drawHead(cv, cam, L);
    this.drawTail(cv, cam, L);
    L.exposure = ex0;
  }

  /**
   * Screen-horizontal extent (cells) of the pose's outermost points: muzzle, horn tips, rump, tail tip and hooves.
   * Used by the scenes to frame the hero (pure: needs only the pose and the camera).
   */
  extMin = 0; extMax = 0;
  extent(cam: Cam, pose: BeastPose) {
    this.pose = pose;
    this.setFrame(pose);
    this.headFrame();
    const sp = this.spec, t = this.tmp;
    let lo = 1e9, hi = -1e9;
    const take = () => { if (cam.project(t[0], t[1], t[2])) { if (cam.sx < lo) lo = cam.sx; if (cam.sx > hi) hi = cam.sx; } };
    const hk = sp.head[sp.head.length - 1];
    this.H(hk.a, hk.b, 0, 0); take();
    const T = sp.torso;
    this.W(T[0].x, T[0].y, 0, 0); take();
    this.W(sp.tail.root[0] - 0.15, sp.tail.root[1] - sp.tail.len, 0, 0); take();
    this.W(T[4].x, T[4].y, T[4].w * 1.1, 0); take(); this.W(T[4].x, T[4].y, -T[4].w * 1.1, 0); take();
    if (this.hornPts) {
      const hp = this.hornPts, n = sp.horn!.pts.length;
      for (let k = 2; k < n; k++) for (let sg = -1; sg <= 1; sg += 2) { this.H(hp[k * 3], hp[k * 3 + 1], hp[k * 3 + 2] * sg, 0); take(); }
    }
    for (let leg = 0; leg < 4; leg++) { t[0] = pose.feet[leg * 3]; t[1] = pose.feet[leg * 3 + 1]; t[2] = pose.feet[leg * 3 + 2]; take(); }
    this.extMin = lo; this.extMax = hi;
  }

  private mark(sx: number, sy: number) {
    const b = this.bbox;
    if (sx < b[0]) b[0] = sx; if (sy < b[1]) b[1] = sy; if (sx > b[2]) b[2] = sx; if (sy > b[3]) b[3] = sy;
  }

  /** Put one shaded surface sample with fur hatching. dir: fur direction on screen (cells). */
  private surf(cv: Canvas, L: Light, sx: number, sy: number, sd: number, hatch: number, dx: number, dy: number, dark: number) {
    const lum = L.lum;
    let gl: number, k = 1;
    if (lum < 0.05) gl = 0;
    else if (lum < 0.14) { gl = hatch < 0.3 ? lineGlyphCells(dx, dy) : hatch < 0.62 ? (hatch < 0.46 ? GL.dot : GL.comma) : GL.colon; k = 1.2; }
    else if (lum < 0.36 && hatch < 0.3 + dark) { gl = lineGlyphCells(dx, dy); k = 0.95; }
    else gl = rampGlyph(lum * 1.08 + (hatch - 0.5) * 0.12);
    cv.put(sx, sy, sd, gl, L.r * k, L.g * k, L.b * k);
    this.mark(sx, sy);
  }

  // ---- torso ----
  private drawTorso(cv: Canvas, cam: Cam, L: Light) {
    const sp = this.spec, p = this.pose;
    const spacing = this.cellW * 0.88 / p.scale;
    const nu = Math.max(8, Math.min(MAXU, Math.ceil(this.torsoLen / spacing)));
    const nt = Math.max(10, Math.min(MAXT, Math.ceil(this.torsoCirc / spacing)));
    const nk = this.kx.length - 1;
    const { cs, sn, su, cu, el, P, S, C, LX } = this;
    const bx = sp.box;
    for (let j = 0; j < nt; j++) {
      const th = (j / nt) * TAU;
      const c = Math.cos(th), s = Math.sin(th);
      cs[j] = c; sn[j] = s;
      su[j] = Math.sign(s) * Math.pow(Math.abs(s), bx); cu[j] = Math.sign(c) * Math.pow(Math.abs(c), bx);
      el[j] = Math.atan2(s, Math.abs(c));
    }
    const swF = (p.swing[0] + p.swing[1]) * 0.5, swH = (p.swing[2] + p.swing[3]) * 0.5;
    const dF = p.swing[1] - p.swing[0], dH = p.swing[3] - p.swing[2];
    const breath = 1 + 0.018 * p.breath;
    const nl = sp.lobes.length;
    const LE = this.LE, LXv = this.LXv;
    for (let q = 0; q < nl; q++) {
      const lb = sp.lobes[q];
      for (let j = 0; j < nt; j++) { const ae = (el[j] - lb.e) / lb.se; LE[q * MAXT + j] = ae * ae < 6 ? Math.exp(-ae * ae) : 0; }
    }
    const tmp = this.tmp;
    const pv = this.pose, sc = pv.scale;
    const pxp = sp.neckFrom, pyp = sp.headPivot[1];
    for (let i = 0; i < nu; i++) {
      const s = (i / (nu - 1)) * nk;
      const x = cr(this.kx, s), y = cr(this.ky, s), hT = cr(this.khT, s), hB = cr(this.khB, s), w = cr(this.kw, s);
      LX[i] = x;
      this.bend(x, y, 0, 0);
      C[i * 3] = tmp[0]; C[i * 3 + 1] = tmp[1]; C[i * 3 + 2] = tmp[2];
      // this section's neck bend as a matrix on (X - pivot): local rows then the body frame
      const wb = smooth(sp.neckFrom, sp.neckTo, x);
      const ap = pv.headPitch * 0.45 * wb, ay = pv.headYaw * 0.55 * wb;
      const ca = Math.cos(ap), sa = Math.sin(ap), cb = Math.cos(ay), sb = Math.sin(ay);
      // local' = [ca*cb, -sa*cb, -sb; sa, ca, 0; ca*sb, -sa*sb, cb] * (X, Y, Z)
      const l00 = ca * cb, l01 = -sa * cb, l02 = -sb, l10 = sa, l11 = ca, l20 = ca * sb, l21 = -sa * sb, l22 = cb;
      const Fx = this.Fx * sc, Fy = this.Fy * sc, Fz = this.Fz * sc, Ux = this.Ux * sc, Uy = this.Uy * sc, Uz = this.Uz * sc, Sx = this.Sx * sc, Sy = this.Sy * sc, Sz = this.Sz * sc;
      const m00 = Fx * l00 + Ux * l10 + Sx * l20, m01 = Fx * l01 + Ux * l11 + Sx * l21, m02 = Fx * l02 + Sx * l22;
      const m10 = Fy * l00 + Uy * l10 + Sy * l20, m11 = Fy * l01 + Uy * l11 + Sy * l21, m12 = Fy * l02 + Sy * l22;
      const m20 = Fz * l00 + Uz * l10 + Sz * l20, m21 = Fz * l01 + Uz * l11 + Sz * l21, m22 = Fz * l02 + Sz * l22;
      const ox = pv.x + Fx * pxp + Ux * pyp, oy = pv.y + Fy * pxp + Uy * pyp, oz = pv.z + Fz * pxp + Uz * pyp;
      const X = x - pxp;
      const barrel = 1 + (breath - 1) * smooth(-0.6, 0.0, x) * smooth(1.1, 0.6, x);
      for (let q = 0; q < nl; q++) {
        const lb = sp.lobes[q];
        for (let sd = 0; sd < 2; sd++) {
          const side = sd ? 1 : -1;
          const shift = lb.leg === 0 ? (swF + side * dF * 0.5) * 0.12 : lb.leg === 1 ? (swH + side * dH * 0.5) * 0.12 : 0;
          const ax = (x - lb.x - shift) / lb.sx;
          LXv[q * 2 + sd] = ax * ax < 6 ? lb.amp * Math.exp(-ax * ax) : 0;
        }
      }
      const rib = sp.ribs > 0 ? sp.ribs * Math.sin(x * 30) * smooth(-0.3, 0.0, x) * smooth(0.75, 0.45, x) : 0;
      for (let j = 0; j < nt; j++) {
        const e = el[j];
        const sd = cs[j] > 0 ? 1 : 0;
        let rr = barrel;
        for (let q = 0; q < nl; q++) { const a = LXv[q * 2 + sd]; if (a !== 0) rr += a * LE[q * MAXT + j]; }
        if (rib !== 0 && e < 0.35 && e > -1.1) rr += rib;
        const Y = y + (su[j] > 0 ? hT : hB) * su[j] * rr - pyp;
        const Z = w * cu[j] * rr;
        const o = (i * nt + j) * 3;
        const wx = ox + m00 * X + m01 * Y + m02 * Z, wy = oy + m10 * X + m11 * Y + m12 * Z, wz = oz + m20 * X + m21 * Y + m22 * Z;
        P[o] = wx; P[o + 1] = wy; P[o + 2] = wz;
        if (cam.project(wx, wy, wz)) { S[o] = cam.sx; S[o + 1] = cam.sy; S[o + 2] = cam.sd; } else S[o + 2] = 1e9;
      }
    }
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    const hatchK = 1 / (2.4 * this.cellW / p.scale);
    const shag = sp.shag;
    for (let i = 0; i < nu; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(nu - 1, i + 1);
      const x = LX[i];
      for (let j = 0; j < nt; j++) {
        const o = (i * nt + j) * 3;
        if (S[o + 2] > 1e8) continue;
        const sx = S[o], sy = S[o + 1];
        if (sx < -1 || sy < -1 || sx > cv.cols + 1 || sy > cv.rows + 1) continue;
        const ja = (j + nt - 1) % nt, jb = (j + 1) % nt;
        const oa = (i * nt + ja) * 3, ob = (i * nt + jb) * 3, oc = (i0 * nt + j) * 3, od = (i1 * nt + j) * 3;
        const tx = P[ob] - P[oa], ty = P[ob + 1] - P[oa + 1], tz = P[ob + 2] - P[oa + 2];
        const ux = P[od] - P[oc], uy = P[od + 1] - P[oc + 1], uz = P[od + 2] - P[oc + 2];
        let nx = ty * uz - tz * uy, ny = tz * ux - tx * uz, nz = tx * uy - ty * ux;
        const px = P[o], py = P[o + 1], pz = P[o + 2];
        const rx = px - C[i * 3], ry = py - C[i * 3 + 1], rz = pz - C[i * 3 + 2];
        if (nx * rx + ny * ry + nz * rz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        let l = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (l < 1e-9) { nx = rx; ny = ry; nz = rz; l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; }
        nx /= l; ny /= l; nz /= l;
        let vx = ex - px, vy = ey - py, vz = ez - pz;
        const vl = Math.sqrt(vx * vx + vy * vy + vz * vz); vx /= vl; vy /= vl; vz /= vl;
        if (nx * vx + ny * vy + nz * vz < -0.08) continue;
        // albedo by region
        const e = el[j];
        const top = smooth(0.7, 1.35, e), bel = smooth(-0.5, -1.2, e);
        let ar = sp.coat[0] + (sp.coatTop[0] - sp.coat[0]) * top, ag = sp.coat[1] + (sp.coatTop[1] - sp.coat[1]) * top, ab = sp.coat[2] + (sp.coatTop[2] - sp.coat[2]) * top;
        ar += (sp.belly[0] - ar) * bel; ag += (sp.belly[1] - ag) * bel; ab += (sp.belly[2] - ab) * bel;
        L.shade(nx, ny, nz, vx, vy, vz, ar, ag, ab, L.shaft(sx, sy), sp.gloss);
        // fur: hatch stripes run across the hair flow; hair flows back and down
        const down = cs[j] > 0 ? ja : jb;
        const od2 = (i * nt + down) * 3;
        const fdx = (S[oc] - S[od]) + 0.6 * (S[od2] - sx), fdy = (S[oc + 1] - S[od + 1]) + 0.6 * (S[od2 + 1] - sy);
        const along = (i / (nu - 1)) * this.torsoLen;
        const hv = along * hatchK + 0.37 * Math.sin(e * 5 + x * 3) + (shag > 0 ? 0.3 * Math.sin(j * 1.7) : 0);
        const hatch = hv - Math.floor(hv);
        this.surf(cv, L, sx, sy, S[o + 2], hatch, fdx, fdy, 0);
      }
    }
    if (shag > 0) this.drawShag(cv, cam, L, nu, nt);
  }

  /** Long hair strands hanging from the lower flank and chest (goat). */
  private drawShag(cv: Canvas, cam: Cam, L: Light, nu: number, nt: number) {
    const sp = this.spec, p = this.pose, P = this.P, S = this.S, tmp = this.tmp;
    const stepI = Math.max(1, Math.round(nu / 34)), stepJ = Math.max(1, Math.round(nt / 40));
    for (let i = stepI; i < nu - stepI; i += stepI) {
      const x = this.LX[i];
      for (let j = 0; j < nt; j += stepJ) {
        const e = this.el[j];
        if (e > -0.15 || e < -1.25) continue;
        const o = (i * nt + j) * 3;
        if (S[o + 2] > 1e8) continue;
        const len = sp.shag * (0.6 + 0.4 * Math.sin(i * 2.3 + j * 1.1)) * (0.5 + 0.5 * smooth(-0.9, -0.3, e));
        const sw = p.wind * 0.5 * Math.sin(p.windPhase + x * 2.1 + j * 0.4);
        let ax = P[o], ay = P[o + 1], az = P[o + 2];
        const segs = 3;
        for (let k = 1; k <= segs; k++) {
          const q = k / segs;
          tmp[0] = P[o] - this.Fx * len * (0.25 + sw) * q * p.scale; tmp[1] = P[o + 1] - len * q * p.scale; tmp[2] = P[o + 2] - this.Fz * len * (0.25 + sw) * q * p.scale;
          const shade = 0.55 + 0.45 * (1 - q);
          const lit = shade * (0.55 + 0.6 * L.shaft(S[o], S[o + 1]));
          this.stroke(cv, cam, ax, ay, az, tmp[0], tmp[1], tmp[2], sp.coatTop[0] * lit, sp.coatTop[1] * lit * 0.92, sp.coatTop[2] * lit * 0.8, 0.0);
          ax = tmp[0]; ay = tmp[1]; az = tmp[2];
        }
        void x;
      }
    }
  }

  /** A stroke between two world points with the slash that follows it on screen. */
  stroke(cv: Canvas, cam: Cam, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, g: number, b: number, bias = 0.0, glyph = -1) {
    if (!cam.project(x0, y0, z0)) return;
    const ax = cam.sx, ay = cam.sy, az = cam.sd;
    if (!cam.project(x1, y1, z1)) return;
    const dx = cam.sx - ax, dy = cam.sy - ay, dz = cam.sd - az;
    const n = Math.min(120, Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 1.4)));
    const gl = glyph >= 0 ? glyph : lineGlyphCells(dx, dy);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      cv.put(ax + dx * t, ay + dy * t, az + dz * t - bias, gl, r, g, b);
    }
  }

  // ---- tubes (legs, horns, tail) ----
  /**
   * A lit tapered tube from a to b. Radii r0 -> r1 with an optional bulge (amplitude at fraction bpos).
   * Albedo blends ca -> cb along the length. ridge > 0 adds rings (horn).
   */
  tube(cv: Canvas, cam: Cam, L: Light, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1: number,
    bulge: number, bpos: number, ca: Rgb, cb: Rgb, ridge: number, gloss: number, furDark: number) {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-6) return;
    dx /= len; dy /= len; dz /= len;
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(dy) > 0.9) { ux = 1; uy = 0; }
    let sx = dy * uz - dz * uy, sy = dz * ux - dx * uz, sz = dx * uy - dy * ux;
    const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const tx = dy * sz - dz * sy, ty = dz * sx - dx * sz, tz = dx * sy - dy * sx;
    const sp = this.cellW * 0.82;
    const steps = Math.max(2, Math.min(200, Math.ceil(len / sp)));
    const rm = Math.max(r0, r1) * (1 + bulge);
    const M = Math.max(8, Math.min(72, Math.ceil((TAU * rm) / sp)));
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    // screen direction of the tube for the hatch letters
    if (!cam.project(ax, ay, az)) return;
    const s0x = cam.sx, s0y = cam.sy;
    if (!cam.project(bx, by, bz)) return;
    const ldx = cam.sx - s0x, ldy = cam.sy - s0y;
    const hatchK = 1 / (2.2 * this.cellW);
    for (let i = 0; i <= steps; i++) {
      const q = i / steps;
      let rr = r0 + (r1 - r0) * q;
      if (bulge) { const d = (q - bpos) / 0.3; rr *= 1 + bulge * Math.exp(-d * d); }
      if (ridge) rr *= 1 + 0.12 * Math.max(0, Math.sin(q * ridge * Math.PI)) * (1 - q * 0.7);
      const cx = ax + dx * len * q, cy = ay + dy * len * q, cz = az + dz * len * q;
      const ar = ca[0] + (cb[0] - ca[0]) * q, ag = ca[1] + (cb[1] - ca[1]) * q, ab = ca[2] + (cb[2] - ca[2]) * q;
      for (let m = 0; m < M; m++) {
        const th = (m / M) * TAU;
        const c = Math.cos(th), s = Math.sin(th);
        const nx = c * sx + s * tx, ny = c * sy + s * ty, nz = c * sz + s * tz;
        const px = cx + nx * rr, py = cy + ny * rr, pz = cz + nz * rr;
        let vx = ex - px, vy = ey - py, vz = ez - pz;
        const vl = Math.sqrt(vx * vx + vy * vy + vz * vz); vx /= vl; vy /= vl; vz /= vl;
        if (nx * vx + ny * vy + nz * vz < -0.1) continue;
        if (!cam.project(px, py, pz)) continue;
        const ssx = cam.sx, ssy = cam.sy;
        if (ssx < -1 || ssy < -1 || ssx > cv.cols + 1 || ssy > cv.rows + 1) continue;
        L.shade(nx, ny, nz, vx, vy, vz, ar, ag, ab, L.shaft(ssx, ssy), gloss);
        let hv: number;
        if (ridge) { const rv = q * ridge; hv = rv - Math.floor(rv); this.surf(cv, L, ssx, ssy, cam.sd, hv < 0.25 ? 0.1 : 0.9, ldy, -ldx, 0); }
        else { hv = len * q * hatchK + 0.3 * Math.sin(th * 3); hv -= Math.floor(hv); this.surf(cv, L, ssx, ssy, cam.sd, hv, ldx, ldy, furDark); }
      }
    }
  }

  // ---- legs ----
  private drawLegs(cv: Canvas, cam: Cam, L: Light) {
    const sp = this.spec, p = this.pose, t = this.tmp, s = p.scale;
    // far legs first is not needed (depth buffer), but keep the order fixed
    for (let leg = 0; leg < 4; leg++) {
      const front = leg < 2;
      const ls = front ? sp.legs.front : sp.legs.hind;
      const side = leg % 2 === 0 ? -1 : 1;
      const sw = p.swing[leg];
      // anchor
      this.W(ls.anchor[0], ls.anchor[1], ls.anchor[2] * side, 0);
      const Ax = t[0], Ay = t[1], Az = t[2];
      // elbow / stifle: rest offset rotated by the swing in the body's sagittal plane
      const c = Math.cos(sw), sn = Math.sin(sw);
      const ox = ls.upper[0] * c - ls.upper[1] * sn, oy = ls.upper[0] * sn + ls.upper[1] * c;
      this.W(ls.anchor[0] + ox, ls.anchor[1] + oy, ls.anchor[2] * side * 1.08, 0);
      const Ex = t[0], Ey = t[1], Ez = t[2];
      // hoof and fetlock
      const fx = p.feet[leg * 3], fy = p.feet[leg * 3 + 1], fz = p.feet[leg * 3 + 2];
      const lift = p.lift[leg];
      const pst = ls.pastern * s;
      // pastern leans back when planted, folds back (hoof flips up) in the swing
      const back = 0.35 + 1.1 * lift * (front ? 1 : 0.8);
      const Fx_ = fx - this.Fx * pst * Math.sin(back) + this.Ux * pst * Math.cos(back) * 0 , Fy_ = fy + pst * Math.cos(back), Fz_ = fz - this.Fz * pst * Math.sin(back);
      // two-bone IK from the elbow to the fetlock
      let dx = Fx_ - Ex, dy = Fy_ - Ey, dz = Fz_ - Ez;
      let d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      dx /= d; dy /= d; dz /= d;
      const l1 = ls.l1 * s, l2 = ls.l2 * s;
      const dc = Math.min(d, (l1 + l2) * 0.999);
      d = Math.max(dc, Math.abs(l1 - l2) + 1e-3);
      const ca = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
      const sa = Math.sqrt(Math.max(0, 1 - ca * ca));
      const pol = front ? 1 : -1;
      let px = this.Fx * pol, py = this.Fy * pol, pz = this.Fz * pol;
      const pd = px * dx + py * dy + pz * dz;
      px -= dx * pd; py -= dy * pd; pz -= dz * pd;
      const pl = Math.sqrt(px * px + py * py + pz * pz) || 1; px /= pl; py /= pl; pz /= pl;
      const Kx = Ex + l1 * (ca * dx + sa * px), Ky = Ey + l1 * (ca * dy + sa * py), Kz = Ez + l1 * (ca * dz + sa * pz);
      const Fx2 = Ex + dx * d, Fy2 = Ey + dy * d, Fz2 = Ez + dz * d;
      const r = ls.r;
      const coat = sp.coat, dark = sp.belly, sock = sp.sock;
      this.tube(cv, cam, L, Ax, Ay, Az, Ex, Ey, Ez, r[0] * s, r[1] * s, 0.18, 0.4, coat, coat, 0, sp.gloss, 0);
      this.tube(cv, cam, L, Ex, Ey, Ez, Kx, Ky, Kz, r[1] * s, r[2] * s, front ? 0.22 : 0.12, 0.25, dark, dark, 0, sp.gloss, 0.1);
      this.tube(cv, cam, L, Kx, Ky, Kz, Fx2, Fy2, Fz2, r[2] * s, r[3] * s, 0, 0, sock, sock, 0, sp.gloss, 0.1);
      // pastern and hoof
      const hx = Fx2 + (fx - Fx_), hy = Fy2 + (fy - Fy_), hz = Fz2 + (fz - Fz_);
      this.tube(cv, cam, L, Fx2, Fy2, Fz2, hx, hy, hz, r[3] * s, r[4] * s, 0.25, 0.1, sock, sp.hoof, 0, 0.3, 0.2);
      // hoof block: a short wide wedge, toe forward
      this.tube(cv, cam, L, hx - this.Fx * 0.03 * s, hy + 0.02 * s, hz - this.Fz * 0.03 * s, hx + this.Fx * 0.06 * s, hy - 0.035 * s, hz + this.Fz * 0.06 * s, r[4] * s * 1.15, r[4] * s * 0.8, 0, 0, sp.hoof, sp.hoof, 0, 0.5, 0.3);
      this.hoofWorld[leg * 3] = hx; this.hoofWorld[leg * 3 + 1] = hy; this.hoofWorld[leg * 3 + 2] = hz;
    }
  }

  // ---- head ----
  private headFrame() {
    const sp = this.spec, p = this.pose, t = this.tmp;
    const a = sp.headRest + p.headPitch;
    // head axes in body-local coordinates
    let fx = Math.cos(a), fy = Math.sin(a), fz = 0;
    let ux = -Math.sin(a), uy = Math.cos(a), uz = 0;
    // yaw about local up (y)
    const cy = Math.cos(p.headYaw), sy = Math.sin(p.headYaw);
    let x = fx * cy - fz * sy; fz = fx * sy + fz * cy; fx = x;
    x = ux * cy - uz * sy; uz = ux * sy + uz * cy; ux = x;
    let sx = fy * uz - fz * uy, sy2 = fz * ux - fx * uz, sz = fx * uy - fy * ux;
    // roll about the face axis
    const cr_ = Math.cos(p.headRoll), sr = Math.sin(p.headRoll);
    const ux2 = ux * cr_ + sx * sr, uy2 = uy * cr_ + sy2 * sr, uz2 = uz * cr_ + sz * sr;
    sx = sx * cr_ - ux * sr; sy2 = sy2 * cr_ - uy * sr; sz = sz * cr_ - uz * sr;
    ux = ux2; uy = uy2; uz = uz2;
    // to world (directions only)
    this.hFx = this.Fx * fx + this.Ux * fy + this.Sx * fz; this.hFy = this.Fy * fx + this.Uy * fy + this.Sy * fz; this.hFz = this.Fz * fx + this.Uz * fy + this.Sz * fz;
    this.hUx = this.Fx * ux + this.Ux * uy + this.Sx * uz; this.hUy = this.Fy * ux + this.Uy * uy + this.Sy * uz; this.hUz = this.Fz * ux + this.Uz * uy + this.Sz * uz;
    this.hSx = this.Fx * sx + this.Ux * sy2 + this.Sx * sz; this.hSy = this.Fy * sx + this.Uy * sy2 + this.Sy * sz; this.hSz = this.Fz * sx + this.Uz * sy2 + this.Sz * sz;
    this.bend(sp.headPivot[0], sp.headPivot[1], 0, 0);
    this.hOx = t[0]; this.hOy = t[1]; this.hOz = t[2];
  }

  private drawHead(cv: Canvas, cam: Cam, L: Light) {
    const sp = this.spec, p = this.pose, s = p.scale;
    const spacing = this.cellW * 0.76 / s;
    const nu = Math.max(6, Math.min(MAXU, Math.ceil(this.headLen / spacing)));
    const nt = Math.max(10, Math.min(MAXT, Math.ceil(this.headCirc / spacing)));
    const nk = this.hka.length - 1;
    const { cs, sn, P, S, C, LX } = this;
    for (let j = 0; j < nt; j++) { const th = (j / nt) * TAU; cs[j] = Math.cos(th); sn[j] = Math.sin(th); }
    const t = this.tmp;
    for (let i = 0; i < nu; i++) {
      const q = (i / (nu - 1)) * nk;
      const a = cr(this.hka, q), b = cr(this.hkb, q), hT = cr(this.hkhT, q), hB = cr(this.hkhB, q), w = cr(this.hkw, q);
      LX[i] = a;
      this.H(a, b, 0, 0);
      C[i * 3] = t[0]; C[i * 3 + 1] = t[1]; C[i * 3 + 2] = t[2];
      for (let j = 0; j < nt; j++) {
        const sv = sn[j], cv_ = cs[j];
        const bb = b + (sv > 0 ? hT : hB) * sv, cc = w * cv_ * (sv > 0 ? 1 : 1 - 0.18 * -sv);
        this.H(a, bb, cc, 0);
        const o = (i * nt + j) * 3;
        P[o] = t[0]; P[o + 1] = t[1]; P[o + 2] = t[2];
        if (cam.project(t[0], t[1], t[2])) { S[o] = cam.sx; S[o + 1] = cam.sy; S[o + 2] = cam.sd; } else S[o + 2] = 1e9;
      }
    }
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    const aMax = this.hka[nk];
    for (let i = 0; i < nu; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(nu - 1, i + 1);
      const a = LX[i];
      for (let j = 0; j < nt; j++) {
        const o = (i * nt + j) * 3;
        if (S[o + 2] > 1e8) continue;
        const ja = (j + nt - 1) % nt, jb = (j + 1) % nt;
        const oa = (i * nt + ja) * 3, ob = (i * nt + jb) * 3, oc = (i0 * nt + j) * 3, od = (i1 * nt + j) * 3;
        const tx = P[ob] - P[oa], ty = P[ob + 1] - P[oa + 1], tz = P[ob + 2] - P[oa + 2];
        const ux = P[od] - P[oc], uy = P[od + 1] - P[oc + 1], uz = P[od + 2] - P[oc + 2];
        let nx = ty * uz - tz * uy, ny = tz * ux - tx * uz, nz = tx * uy - ty * ux;
        const px = P[o], py = P[o + 1], pz = P[o + 2];
        const rx = px - C[i * 3], ry = py - C[i * 3 + 1], rz = pz - C[i * 3 + 2];
        if (nx * rx + ny * ry + nz * rz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        // the caps at both ends: blend towards the axis direction
        const capF = smooth(0.8, 1, i / (nu - 1)), capB = smooth(0.15, 0, i / (nu - 1));
        let l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx = nx / l + (this.hFx * capF - this.hFx * capB) * 1.5; ny = ny / l + (this.hFy * capF - this.hFy * capB) * 1.5; nz = nz / l + (this.hFz * capF - this.hFz * capB) * 1.5;
        l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
        let vx = ex - px, vy = ey - py, vz = ez - pz;
        const vl = Math.sqrt(vx * vx + vy * vy + vz * vz); vx /= vl; vy /= vl; vz /= vl;
        if (nx * vx + ny * vy + nz * vz < -0.1) continue;
        const mz = smooth(aMax * 0.7, aMax * 0.85, a);
        let ar = sp.face[0] + (sp.muzzle[0] - sp.face[0]) * mz, ag = sp.face[1] + (sp.muzzle[1] - sp.face[1]) * mz, ab = sp.face[2] + (sp.muzzle[2] - sp.face[2]) * mz;
        const nose = smooth(aMax * 0.93, aMax, a);
        ar *= 1 - 0.75 * nose; ag *= 1 - 0.75 * nose; ab *= 1 - 0.7 * nose;
        L.shade(nx, ny, nz, vx, vy, vz, ar, ag, ab, L.shaft(S[o], S[o + 1]), sp.gloss + 0.15 * nose);
        const hv0 = a * 18 / (this.cellW * 40 / s) + 0.4 * Math.sin(j * 0.9);
        const hatch = hv0 - Math.floor(hv0);
        this.surf(cv, L, S[o], S[o + 1], S[o + 2] - 0.002, mz > 0.5 ? 0.9 : hatch, S[oc] - S[od], S[oc + 1] - S[od + 1], 0);
      }
    }
    this.drawFace(cv, cam, L);
  }

  private drawFace(cv: Canvas, cam: Cam, L: Light) {
    const sp = this.spec, p = this.pose, t = this.tmp, s = p.scale;
    // eyes: a dark socket, a warm glint (closed during a blink)
    for (let sg = -1; sg <= 1; sg += 2) {
      this.H(sp.eye[0], sp.eye[1], sp.eye[2] * sg, 0);
      if (cam.project(t[0], t[1], t[2])) {
        const glint = p.blink > 0.5 ? GL.dash : GL.o;
        // only draw the eye that faces the camera
        const vx = cam.ex - t[0], vz = cam.ez - t[2], vy = cam.ey - t[1];
        if (vx * this.hSx * sg + vy * this.hSy * sg + vz * this.hSz * sg > 0) {
          cv.put(cam.sx, cam.sy, cam.sd - 0.06 * s, glint, 1.0, 0.72, 0.28);
          cv.put(cam.sx + 1, cam.sy, cam.sd - 0.05 * s, 0, 0, 0, 0);
          cv.put(cam.sx - 1, cam.sy, cam.sd - 0.05 * s, p.blink > 0.5 ? GL.dash : GL.lt, 0.3, 0.16, 0.08);
        }
      }
      // nostrils
      this.H(sp.nostril[0], sp.nostril[1], sp.nostril[2] * sg, 0);
      this.nose[sg < 0 ? 0 : 3] = t[0]; this.nose[(sg < 0 ? 0 : 3) + 1] = t[1]; this.nose[(sg < 0 ? 0 : 3) + 2] = t[2];
      if (cam.project(t[0], t[1], t[2])) cv.put(cam.sx, cam.sy, cam.sd - 0.04 * s, GL.zero, 0.1, 0.05, 0.03);
    }
    // horns
    const hs = sp.horn;
    if (hs && this.hornPts) {
      const hp = this.hornPts, n = hs.pts.length;
      const segs = 22;
      for (let sg = -1; sg <= 1; sg += 2) {
        let qx = 0, qy = 0, qz = 0;
        for (let k = 0; k <= segs; k++) {
          const u = (k / segs) * (n - 1);
          const i = Math.floor(u), f = u - i;
          const a = this.crPts(hp, n, i, f, 0), b = this.crPts(hp, n, i, f, 1), c = this.crPts(hp, n, i, f, 2) * sg;
          this.H(a, b, c, 0);
          if (k > 0) {
            const q0 = (k - 1) / segs, q1 = k / segs;
            const r0 = hs.r0 + (hs.r1 - hs.r0) * Math.pow(q0, 0.8), r1 = hs.r0 + (hs.r1 - hs.r0) * Math.pow(q1, 0.8);
            const col0 = q0 < 0.5 ? hs.base : hs.mid, col1 = q1 < 0.5 ? hs.mid : hs.tip;
            this.tube(cv, cam, L, qx, qy, qz, t[0], t[1], t[2], r0 * s, r1 * s, 0, 0, col0, col1, q1 < 0.65 ? hs.ridges / segs : 0, 0.7, 0);
          }
          qx = t[0]; qy = t[1]; qz = t[2];
        }
      }
    }
    // ears: flat leaves sticking out sideways, flicking
    const ear = sp.ear;
    for (let sg = -1; sg <= 1; sg += 2) {
      const flick = sg < 0 ? p.earL : p.earR;
      const steps = Math.max(4, Math.ceil(ear.len * s / (this.cellW * 0.5)));
      const across = Math.max(3, Math.ceil(ear.wid * s / (this.cellW * 0.45)));
      for (let i = 0; i <= steps; i++) {
        const q = i / steps;
        const ang = ear.droop + flick * 0.9;
        const da = -Math.sin(ang * 0.4) * q * ear.len * 0.4 + flick * 0.06 * q, db = ear.lift * q * ear.len - Math.sin(ang) * q * ear.len * 0.5, dc = Math.cos(ang) * q * ear.len;
        const wid = ear.wid * Math.sin(Math.PI * Math.min(1, q * 0.95 + 0.05)) * (1 - 0.3 * q);
        for (let k = -across; k <= across; k++) {
          const v = k / across;
          this.H(ear.a + da + v * wid, ear.b + db, (ear.c + dc) * sg, 0);
          if (!cam.project(t[0], t[1], t[2])) continue;
          // two-sided leaf: normal is the head's up tilted by the droop
          const inner = Math.abs(v) < 0.45 && q > 0.2;
          const nx = this.hUx, ny = this.hUy, nz = this.hUz;
          const vx = cam.ex - t[0], vy = cam.ey - t[1], vz = cam.ez - t[2];
          const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
          const fl = nx * vx + ny * vy + nz * vz < 0 ? -1 : 1;
          L.shade(nx * fl, ny * fl, nz * fl, vx / vl, vy / vl, vz / vl, inner ? sp.muzzle[0] * 0.9 : sp.face[0], inner ? sp.muzzle[1] * 0.7 : sp.face[1], inner ? sp.muzzle[2] * 0.6 : sp.face[2], L.shaft(cam.sx, cam.sy), 0);
          const edge = Math.abs(Math.abs(v) - 1) < 1 / across;
          this.surf(cv, L, cam.sx, cam.sy, cam.sd, edge ? 0.0 : 0.9, 1, 0, 0);
        }
      }
    }
    // forelock: a tuft of curls between the horns
    if (sp.forelock > 0) {
      for (let k = 0; k < 7; k++) {
        const c = (k / 6 - 0.5) * 0.2;
        this.H(0.02, 0.15, c, 0);
        const x0 = t[0], y0 = t[1], z0 = t[2];
        const sw = 0.03 * Math.sin(p.windPhase * 1.3 + k);
        this.H(0.12 + 0.03 * (k & 1), 0.19 + sp.forelock * 0.4, c * 1.3 + sw, 3);
        this.stroke(cv, cam, x0, y0, z0, t[3], t[4], t[5], sp.coatTop[0] * 0.75, sp.coatTop[1] * 0.7, sp.coatTop[2] * 0.6, 0.004);
      }
    }
    // beard
    const bd = sp.beard;
    if (bd) {
      for (let k = 0; k < bd.strands; k++) {
        const c = (k / Math.max(1, bd.strands - 1) - 0.5) * 0.09;
        this.H(bd.a, bd.b, c, 0);
        let x0 = t[0], y0 = t[1], z0 = t[2];
        const segs = 5;
        for (let i = 1; i <= segs; i++) {
          const q = i / segs;
          const sw = p.wind * 0.08 * q * Math.sin(p.windPhase - q * 1.6 + k * 0.7) + 0.03 * p.wind * q;
          // hang straight down in the world, blown back by the wind
          const len = bd.len * s * q * (0.8 + 0.2 * Math.sin(k * 2.1));
          const bx = x0 + 0, by = 0, bz = 0; void bx; void by; void bz;
          const hx = t[0] - this.Fx * (sw + 0.03 * q) * s + this.hSx * c * 0.3 * q, hy = t[1] - len, hz = t[2] - this.Fz * (sw + 0.03 * q) * s + this.hSz * c * 0.3 * q;
          const sh = 1 - 0.35 * q;
          this.stroke(cv, cam, x0, y0, z0, hx, hy, hz, sp.coatTop[0] * sh, sp.coatTop[1] * sh, sp.coatTop[2] * sh * 0.95, 0.01);
          x0 = hx; y0 = hy; z0 = hz;
          void i;
        }
      }
    }
  }

  private crPts(a: Float64Array, n: number, i: number, f: number, k: number): number {
    const p0 = a[Math.max(0, Math.min(n - 1, i - 1)) * 3 + k], p1 = a[Math.max(0, Math.min(n - 1, i)) * 3 + k];
    const p2 = a[Math.max(0, Math.min(n - 1, i + 1)) * 3 + k], p3 = a[Math.max(0, Math.min(n - 1, i + 2)) * 3 + k];
    return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  }

  // ---- tail ----
  private drawTail(cv: Canvas, cam: Cam, L: Light) {
    const sp = this.spec, p = this.pose, t = this.tmp, s = p.scale;
    const tl = sp.tail;
    const segs = 9;
    let lx = tl.root[0], ly = tl.root[1], lz = 0;
    this.W(lx, ly, lz, 0);
    let wx = t[0], wy = t[1], wz = t[2];
    let ang = -0.35 + tl.up + p.tailLift; // angle down from horizontal backwards
    const seg = tl.len / segs;
    for (let k = 1; k <= segs; k++) {
      const q = k / segs;
      ang += (Math.PI / 2 - 0.25 - ang) * 0.32 * (1 - p.tailLift * 0.7);
      const swing = p.tailSwing * q * q + 0.06 * Math.sin(p.tailPhase - q * 2.4) * q;
      const nx = lx - Math.cos(ang) * seg, ny = ly - Math.sin(ang) * seg;
      const nz = lz + Math.sin(swing) * seg * 2.2 * q;
      this.W(nx, ny, nz, 3);
      const r0 = tl.r * (1 - 0.5 * (k - 1) / segs), r1 = tl.r * (1 - 0.5 * q);
      this.tube(cv, cam, L, wx, wy, wz, t[3], t[4], t[5], r0 * s, r1 * s, 0, 0, sp.coat, sp.belly, 0, 0, 0.2);
      lx = nx; ly = ny; lz = nz; wx = t[3]; wy = t[4]; wz = t[5];
    }
    // tuft
    if (tl.tuft > 0) {
      for (let k = 0; k < 9; k++) {
        const a = (k / 8 - 0.5) * 0.9;
        const len = tl.tuft * (0.7 + 0.3 * Math.sin(k * 1.9));
        this.W(lx - Math.sin(a) * len * 0.5, ly - Math.cos(a * 0.6) * len, lz + Math.sin(a + p.tailSwing) * len * 0.5 + p.tailSwing * len * 0.6, 3);
        this.stroke(cv, cam, wx, wy, wz, t[3], t[4], t[5], sp.belly[0] * 0.9, sp.belly[1] * 0.8, sp.belly[2] * 0.7, 0.002);
      }
    }
  }
}
