// Original scene for this project (not derived from any other work).
// Sculpt: draws lit, fur-hatched creature parts (ellipsoids and swept tubes) straight into the
// dragon's Raster z-buffer. Everything is done in camera space: a body frame (local -> world) is
// folded into the camera rotation once per part, so each surface sample costs a few multiplies.
import { Raster, CW, CH, G, RAMP, lineGlyph } from '../../dragon/raster.js';
import { glyphId, TAU } from '../../kit/math.js';

export type Rgb = [number, number, number];
const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const RN = RAMP_G.length;
/** Ramp letter for a brightness 0..1 (heaviest letter = brightest). */
export function rampGlyph(l: number): number {
  const v = l < 0 ? 0 : l > 1 ? 1 : l;
  return RAMP_G[Math.min(RN - 1, Math.floor((1 - v) * (RN - 1) * 0.97))];
}

export interface Mat {
  lit: Rgb; // colour in full key light
  dark: Rgb; // colour in shadow
  rim: Rgb; // back/rim light colour
  hatch: number; // 0..1 share of mid-tone samples drawn as fur strokes
  spec: number; // specular strength
  glow?: number; // emissive add to brightness
  /** optional second colour used where `alt` returns > 0 (ear inside, belly, cheek) */
  alt?: Rgb;
}

export const hashi = (a: number, b: number) => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) % 10007) / 10007;
};

/** 3x3 rotation from yaw (about y), pitch (about x), roll (about z) in the dragon raster's convention. */
export function rotMat(yaw: number, pitch: number, roll: number, out: Float64Array, o = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch), cz = Math.cos(roll), sz = Math.sin(roll);
  // apply to basis vectors
  for (let j = 0; j < 3; j++) {
    const x = j === 0 ? 1 : 0, y = j === 1 ? 1 : 0, z = j === 2 ? 1 : 0;
    const x1 = cy * x + sy * z, z1 = -sy * x + cy * z;
    const y1 = cx * y - sx * z1, z2 = sx * y + cx * z1;
    const x2 = cz * x1 - sz * y1, y2 = sz * x1 + cz * y1;
    out[o + j] = x2; out[o + 3 + j] = y2; out[o + 6 + j] = z2; // column j
  }
}
/** out = a * b (3x3, row major) */
export function mul3(a: Float64Array, b: Float64Array, out: Float64Array) {
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
}
/** Body frame from yaw (about world y), then pitch (about local z: nose up), then roll (about local x). */
export function bodyMat(yaw: number, pitchUp: number, roll: number, out: Float64Array) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitchUp), sp = Math.sin(pitchUp), cr = Math.cos(roll), sr = Math.sin(roll);
  // Rz(pitch) * Rx(roll), then Ry(yaw). Columns are the local axes in world.
  // Rx(roll): x->x, y->(0,cr,sr), z->(0,-sr,cr)
  // Rz(pitch): x->(cp,sp,0), y->(-sp,cp,0), z->z
  const m = [cp, -sp * cr, sp * sr, sp, cp * cr, -cp * sr, 0, sr, cr];
  // Ry(yaw): x' = cy x + sy z, z' = -sy x + cy z (head turns towards the viewer for yaw > 0 with camera at -z)
  for (let j = 0; j < 3; j++) {
    const x = m[j], y = m[3 + j], z = m[6 + j];
    out[j] = cy * x + sy * z; out[3 + j] = y; out[6 + j] = -sy * x + cy * z;
  }
}

export class Sculpt {
  r!: Raster;
  /** world size of one character row at the subject's depth */
  cell = 0.03;
  scale = 600;
  camD = 7;
  midX = 0; midY = 0;
  readonly R = new Float64Array(9); // camera rotation
  cx = 0; cy = 0; cz = 0; // camera centre (world)
  // current part frame folded into camera space
  private M = new Float64Array(9);
  private ox = 0; private oy = 0; private oz = 0;
  private F = new Float64Array(9);
  private tmp = new Float64Array(9);
  // lights in camera space
  key = new Float64Array(3);
  back = new Float64Array(3);
  fill = new Float64Array(3);
  keyWorld: Rgb = [0.35, 0.62, -0.75];
  backWorld: Rgb = [-0.6, 0.45, 0.7];
  fillWorld: Rgb = [0.0, -1, -0.2];
  ambient = 0.15;
  density = 0.6;
  keyGain = 0.95;
  fillGain = 0.22;
  fillCol: Rgb = [0.3, 1, 0.75];
  /** optional per-point extra light (point light), position in camera space */
  plx = 0; ply = 0; plz = 0; plGain = 0; plCol: Rgb = [1, 1, 1];

  setCamera(r: Raster, cx: number, cy: number, cz: number, yaw: number, pitch: number, roll: number, scale: number, camD: number, viewH: number) {
    this.r = r; this.cx = cx; this.cy = cy; this.cz = cz;
    rotMat(yaw, pitch, roll, this.R);
    this.scale = scale; this.camD = camD;
    this.midX = (r.g.cols * CW) / 2; this.midY = (r.g.rows * CH) / 2;
    this.cell = viewH / r.g.rows;
    const lt = (w: Rgb, out: Float64Array) => {
      const l = Math.hypot(w[0], w[1], w[2]);
      this.rot(w[0] / l, w[1] / l, w[2] / l, out);
    };
    lt(this.keyWorld, this.key); lt(this.backWorld, this.back); lt(this.fillWorld, this.fill);
  }
  rot(x: number, y: number, z: number, out: Float64Array) {
    const R = this.R;
    out[0] = R[0] * x + R[1] * y + R[2] * z; out[1] = R[3] * x + R[4] * y + R[5] * z; out[2] = R[6] * x + R[7] * y + R[8] * z;
  }
  /** Camera-space point of a world point into out (x, y, z). */
  toCam(x: number, y: number, z: number, out: Float64Array) { this.rot(x - this.cx, y - this.cy, z - this.cz, out); }
  /** Camera-space point back to world (in place). */
  camToWorld(p: Float64Array) {
    const R = this.R, x = p[0], y = p[1], z = p[2];
    p[0] = R[0] * x + R[3] * y + R[6] * z + this.cx; p[1] = R[1] * x + R[4] * y + R[7] * z + this.cy; p[2] = R[2] * x + R[5] * y + R[8] * z + this.cz;
  }
  /** Screen pixel position of a camera-space point; returns shrink (0 if behind). */
  scr(x: number, y: number, z: number, out: Float64Array): number {
    const depth = this.camD + z;
    if (depth < 0.2) return 0;
    const s = (this.scale * this.camD) / depth;
    out[0] = this.midX + s * x; out[1] = this.midY - s * y; out[2] = z;
    return s;
  }

  /** Set the frame for following parts: world origin + body matrix (columns = local axes). */
  frame(ox: number, oy: number, oz: number, B: Float64Array) {
    this.F.set(B);
    mul3(this.R, B, this.M);
    this.rot(ox - this.cx, oy - this.cy, oz - this.cz, this.tmp);
    this.ox = this.tmp[0]; this.oy = this.tmp[1]; this.oz = this.tmp[2];
  }
  /** local point -> camera space */
  lp(x: number, y: number, z: number, out: Float64Array, o = 0) {
    const M = this.M;
    out[o] = this.ox + M[0] * x + M[1] * y + M[2] * z;
    out[o + 1] = this.oy + M[3] * x + M[4] * y + M[5] * z;
    out[o + 2] = this.oz + M[6] * x + M[7] * y + M[8] * z;
  }
  /** local direction -> camera space */
  ld(x: number, y: number, z: number, out: Float64Array, o = 0) {
    const M = this.M;
    out[o] = M[0] * x + M[1] * y + M[2] * z;
    out[o + 1] = M[3] * x + M[4] * y + M[5] * z;
    out[o + 2] = M[6] * x + M[7] * y + M[8] * z;
  }

  /**
   * Shade and place one surface sample given in camera space.
   * n: camera-space unit normal; f: camera-space fur direction; hatch: stripe phase 0..1; alt: 0..1 mix to mat.alt
   * Returns false if culled.
   */
  sample(px: number, py: number, pz: number, nx: number, ny: number, nz: number, fx: number, fy: number, hatch: number, mat: Mat, alt: number, bright = 0): boolean {
    const depth = this.camD + pz;
    if (depth < 0.2) return false;
    // view vector from the point towards the camera: -(p)/|p| with camera at (0,0,-camD)
    const vx = -px, vy = -py, vz = -depth;
    const vl = 1 / Math.sqrt(vx * vx + vy * vy + vz * vz);
    const facing = (nx * vx + ny * vy + nz * vz) * vl; // > 0 faces the camera
    if (facing < -0.12) return false;
    const s = (this.scale * this.camD) / depth;
    const sx = this.midX + s * px, sy = this.midY - s * py;
    const col = Math.floor(sx / CW), row = Math.floor(sy / CH);
    const g = this.r.g;
    if (col < 0 || row < 0 || col >= g.cols || row >= g.rows) return false;
    const idx = row * g.cols + col;
    if (pz >= this.r.z[idx]) return false;
    const k = this.key, b = this.back, f = this.fill;
    const dk = nx * k[0] + ny * k[1] + nz * k[2];
    const dkp = dk > -0.25 ? (dk + 0.25) / 1.25 : 0; // wrapped diffuse so the form turns softly
    let lum = this.ambient + this.keyGain * dkp * dkp * (3 - 2 * dkp);
    const fl = nx * f[0] + ny * f[1] + nz * f[2];
    const fillT = (fl > 0 ? fl : 0) * this.fillGain;
    const fe = 1 - (facing > 0 ? facing : 0);
    const db = nx * b[0] + ny * b[1] + nz * b[2] + 0.35;
    const rim = fe * fe * (db > 0 ? db : 0) * 0.95;
    let spec = 0;
    if (mat.spec > 0) {
      // half vector of key and view
      let hx = k[0] + vx * vl, hy = k[1] + vy * vl, hz = k[2] + vz * vl;
      const hl = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz); hx *= hl; hy *= hl; hz *= hl;
      const d = nx * hx + ny * hy + nz * hz;
      if (d > 0) { const d2 = d * d, d4 = d2 * d2, d8 = d4 * d4; spec = d8 * d8 * mat.spec; }
    }
    let pl = 0;
    if (this.plGain > 0) {
      const lx = this.plx - px, ly = this.ply - py, lz = this.plz - pz;
      const l2 = lx * lx + ly * ly + lz * lz + 0.02;
      const nd = (nx * lx + ny * ly + nz * lz) / Math.sqrt(l2);
      pl = (nd > 0 ? nd : 0) * this.plGain / (1 + l2 * 3);
    }
    lum += bright + (mat.glow ?? 0);
    let cr: number, cg: number, cb: number;
    const L = lum > 1 ? 1 : lum;
    const A = mat.alt;
    let lr = mat.lit[0], lg = mat.lit[1], lb = mat.lit[2];
    if (A && alt > 0) { lr += (A[0] - lr) * alt; lg += (A[1] - lg) * alt; lb += (A[2] - lb) * alt; }
    cr = mat.dark[0] + (lr - mat.dark[0]) * L; cg = mat.dark[1] + (lg - mat.dark[1]) * L; cb = mat.dark[2] + (lb - mat.dark[2]) * L;
    cr += mat.rim[0] * rim + this.fillCol[0] * fillT + this.plCol[0] * pl + spec;
    cg += mat.rim[1] * rim + this.fillCol[1] * fillT + this.plCol[1] * pl + spec;
    cb += mat.rim[2] * rim + this.fillCol[2] * fillT + this.plCol[2] * pl + spec;
    const bri = L * 0.85 + rim * 0.6 + spec + fillT * 0.6 + pl * 0.8;
    let gl: number;
    if (fe > 0.8 && rim > 0.18) {
      // silhouette: a line along the outline (perpendicular to the projected normal)
      gl = lineGlyph(ny, nx);
    } else if (mat.hatch > 0 && bri > 0.22 && bri < 0.86 && hatch < mat.hatch) {
      gl = lineGlyph(fx, -fy);
      const dim = 0.78; cr *= dim; cg *= dim; cb *= dim;
    } else gl = rampGlyph(bri);
    this.r.z[idx] = pz;
    if (this.r.tag.length) this.r.tag[idx] = this.r.curTag;
    g.glyph[idx] = gl;
    const kk = 0.32 + 0.75 * (bri > 1 ? 1 : bri);
    cr *= kk; cg *= kk; cb *= kk;
    g.ink[idx * 3] = cr > 1 ? 1 : cr < 0 ? 0 : cr; g.ink[idx * 3 + 1] = cg > 1 ? 1 : cg < 0 ? 0 : cg; g.ink[idx * 3 + 2] = cb > 1 ? 1 : cb < 0 ? 0 : cb;
    return true;
  }

  private v = new Float64Array(12);

  /**
   * Ellipsoid in the current frame: centre c, local axes a1,a2,a3 (unit, given as 9 numbers), radii.
   * Fur runs along -a1 (from the front of the part to its back) unless furSign flips it.
   */
  ellipsoid(cx: number, cy: number, cz: number, ax: ArrayLike<number>, r1: number, r2: number, r3: number, mat: Mat, furSign = -1, altFn?: (u: number, v: number) => number, bright = 0) {
    const v = this.v;
    // axes into camera space
    this.ld(ax[0], ax[1], ax[2], v, 0); this.ld(ax[3], ax[4], ax[5], v, 3); this.ld(ax[6], ax[7], ax[8], v, 6);
    this.lp(cx, cy, cz, v, 9);
    const ex = v[0], ey = v[1], ez = v[2], ux = v[3], uy = v[4], uz = v[5], wx = v[6], wy = v[7], wz = v[8];
    const ccx = v[9], ccy = v[10], ccz = v[11];
    const step = this.cell * this.density;
    const rmax = Math.max(r1, r2, r3);
    const nLat = Math.max(6, Math.ceil((Math.PI * rmax) / step));
    const stripes = Math.max(3, (TAU * Math.max(r2, r3)) / (this.cell * 2.1));
    for (let i = 0; i <= nLat; i++) {
      const th = (i / nLat) * Math.PI; // 0 at +a1 pole, pi at -a1 pole
      const ct = Math.cos(th), st = Math.sin(th);
      const ringR = st * Math.max(r2, r3);
      const nLon = Math.max(1, Math.ceil((TAU * ringR) / step));
      const brk = hashi(i >> 2, 7) * 0.6;
      for (let j = 0; j < nLon; j++) {
        const ph = (j / nLon) * TAU;
        const cp = Math.cos(ph), sp = Math.sin(ph);
        const l1 = ct * r1, l2 = st * cp * r2, l3 = st * sp * r3;
        const px = ccx + ex * l1 + ux * l2 + wx * l3, py = ccy + ey * l1 + uy * l2 + wy * l3, pz = ccz + ez * l1 + uz * l2 + wz * l3;
        const n1 = ct / r1, n2 = st * cp / r2, n3 = st * sp / r3;
        let nx = ex * n1 + ux * n2 + wx * n3, ny = ey * n1 + uy * n2 + wy * n3, nz = ez * n1 + uz * n2 + wz * n3;
        const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= nl; ny *= nl; nz *= nl;
        // fur: tangent towards -a1
        const fx = ex * furSign, fy = ey * furSign;
        const hp = (j / nLon) * stripes + brk;
        const alt = altFn ? altFn(ct, ph) : 0;
        this.sample(px, py, pz, nx, ny, nz, fx, fy, hp - Math.floor(hp), mat, alt, bright);
      }
    }
  }

  // buffers for sweeps
  private sp = new Float64Array(64 * 3);
  private sT = new Float64Array(3);

  /**
   * Swept tube through local nodes (n <= 64) with elliptic sections ry (in the plane given by `upRef` x tangent)
   * and rz (along upRef side). Nodes in local space. Fur runs from node 0 to node n-1 when furSign = 1.
   */
  sweep(nodes: ArrayLike<number>, n: number, ry: ArrayLike<number>, rz: ArrayLike<number>, sideX: number, sideY: number, sideZ: number, mat: Mat, furSign = 1, altFn?: (u: number, a: number) => number, bright = 0) {
    // nodes into camera space
    const P = this.sp;
    for (let i = 0; i < n; i++) this.lp(nodes[i * 3], nodes[i * 3 + 1], nodes[i * 3 + 2], P, i * 3);
    const sv = this.v;
    this.ld(sideX, sideY, sideZ, sv, 0);
    const bx0 = sv[0], by0 = sv[1], bz0 = sv[2];
    // total length
    let Ltot = 0;
    for (let i = 1; i < n; i++) Ltot += Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 1] - P[i * 3 - 2], P[i * 3 + 2] - P[i * 3 - 1]);
    const step = this.cell * this.density;
    const nS = Math.max(2, Math.ceil(Ltot / step));
    let rmax = 0;
    for (let i = 0; i < n; i++) rmax = Math.max(rmax, ry[i], rz[i]);
    const T = this.sT;
    for (let s = 0; s <= nS; s++) {
      const u = (s / nS) * (n - 1);
      let i0 = Math.floor(u); if (i0 >= n - 1) i0 = n - 2;
      const f = u - i0;
      // Catmull-Rom position and tangent
      const im = Math.max(0, i0 - 1), i1 = i0 + 1, i2 = Math.min(n - 1, i0 + 2);
      const f2 = f * f, f3 = f2 * f;
      let cx = 0, cy = 0, cz = 0;
      for (let d = 0; d < 3; d++) {
        const p0 = P[im * 3 + d], p1 = P[i0 * 3 + d], p2 = P[i1 * 3 + d], p3 = P[i2 * 3 + d];
        const val = 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
        const der = 0.5 * ((-p0 + p2) + 2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * f + 3 * (-p0 + 3 * p1 - 3 * p2 + p3) * f2);
        if (d === 0) cx = val; else if (d === 1) cy = val; else cz = val;
        T[d] = der;
      }
      let tl = Math.hypot(T[0], T[1], T[2]) || 1;
      const tx = T[0] / tl, ty = T[1] / tl, tz = T[2] / tl;
      // B = side ref orthogonalised, N = B x T
      let d = bx0 * tx + by0 * ty + bz0 * tz;
      let bx = bx0 - tx * d, by = by0 - ty * d, bz = bz0 - tz * d;
      tl = Math.hypot(bx, by, bz) || 1; bx /= tl; by /= tl; bz /= tl;
      const nx0 = by * tz - bz * ty, ny0 = bz * tx - bx * tz, nz0 = bx * ty - by * tx;
      const fe = f * f * (3 - 2 * f);
      const ay = ry[i0] + (ry[i1] - ry[i0]) * fe, az = rz[i0] + (rz[i1] - rz[i0]) * fe;
      const ringR = Math.max(ay, az);
      const nA = Math.max(4, Math.ceil((TAU * ringR) / step));
      const stripes = Math.max(3, (TAU * ringR) / (this.cell * 2.1));
      const brk = hashi(s >> 2, 3) * 0.6;
      void d;
      for (let j = 0; j < nA; j++) {
        const a = (j / nA) * TAU;
        const ca = Math.cos(a), sa = Math.sin(a);
        const px = cx + nx0 * ca * ay + bx * sa * az, py = cy + ny0 * ca * ay + by * sa * az, pz = cz + nz0 * ca * ay + bz * sa * az;
        const m1 = ca / (ay || 1e-4), m2 = sa / (az || 1e-4);
        let nx = nx0 * m1 + bx * m2, ny = ny0 * m1 + by * m2, nz = nz0 * m1 + bz * m2;
        const nl = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); nx *= nl; ny *= nl; nz *= nl;
        const hp = (j / nA) * stripes + brk;
        const alt = altFn ? altFn(s / nS, a) : 0;
        this.sample(px, py, pz, nx, ny, nz, tx * furSign, ty * furSign, hp - Math.floor(hp), mat, alt, bright);
      }
    }
  }

  /** A thin 3D line (camera space endpoints) drawn with direction glyphs. */
  line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, gr: number, b: number, glyph = -1) {
    const o = this.v;
    if (!this.scr(ax, ay, az, o)) return;
    const x0 = o[0], y0 = o[1];
    if (!this.scr(bx, by, bz, o)) return;
    const x1 = o[0], y1 = o[1];
    const dx = x1 - x0, dy = y1 - y0;
    const n = Math.min(200, Math.max(1, Math.ceil(Math.max(Math.abs(dx) / CW, Math.abs(dy) / CH) * 1.4)));
    const gl = glyph >= 0 ? glyph : lineGlyph(dx, dy);
    for (let i = 0; i <= n; i++) {
      const q = i / n;
      this.r.put(x0 + dx * q, y0 + dy * q, az + (bz - az) * q - 0.01, gl, r, gr, b);
    }
  }
}

export { G, CW, CH, lineGlyph };
