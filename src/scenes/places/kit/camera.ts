// Original scene for this project (not derived from any other work).
// Places kit: perspective camera in metres (x right/east, y up, z forward/north at yaw 0), with one wide-screen
// policy built in (scenes never branch on the grid shape), per-cell rays that agree with project(), and closed
// camera tracks that are periodic functions of loop time.
import { CW, CH } from './canvas.js';
import { TAU, clamp, smooth } from './core.js';

const DEG = Math.PI / 180;

export interface Framing {
  /** Vertical field of view in degrees on an ordinary 16:9 screen. */
  vfov: number;
  /** The horizontal field of view never drops below this (degrees): keeps the subject whole on portrait screens. */
  minHFov?: number;
  /** Wide screens show at most this much (degrees); beyond it the vertical view narrows instead. Default 150. */
  maxHFov?: number;
  /**
   * The vertical view never drops below this (degrees) on wide screens, even if the horizontal view must then
   * pass maxHFov (up to 175): keeps tall subjects (towers, cliffs) whole on three monitors. Default 0.
   */
  minVFov?: number;
}

/**
 * A pinhole camera. On ordinary screens it is rectilinear (straight lines stay straight). When the grid is
 * wider than 2.2:1 (three monitors) it switches to a cylindrical projection: columns are angles, so a
 * panorama continues around the viewer without the smear of a very wide rectilinear lens, and the
 * horizontal view is capped at maxHFov by narrowing the vertical one.
 *
 * Depth convention (used by the canvas z-buffer, by rays and by fog): `sd` is the distance along the view axis
 * (rectilinear) or the horizontal distance from the eye in camera space (cylindrical). ray(c, r) returns a
 * direction scaled so that eye + s * dir has depth exactly s, and project() of that point lands in cell (c, r).
 */
export class Camera {
  readonly cols: number; readonly rows: number;
  readonly aspect: number;
  cyl = false;
  /** Focal length in virtual pixels (vertical); hf = horizontal pixels per radian in cylindrical mode. */
  f = 1;
  midX = 0; midY = 0;
  vfov = 0.7; hfov = 1;
  // pose
  ex = 0; ey = 0; ez = 0; yaw = 0; pitch = 0; roll = 0;
  // basis: right (r*), up (u*), forward (f*)
  rx = 1; ry = 0; rz = 0; ux = 0; uy = 1; uz = 0; fx = 0; fy = 0; fz = 1;
  // project() results: cell coordinates (fractional), depth, and metres-to-rows scale at that depth
  sx = 0; sy = 0; sd = 0; ppm = 0;
  // ray() results
  dx = 0; dy = 0; dz = 1;
  /** Ray tables (camera space): column c -> (colA, colB) right/forward parts, row r -> rowY up part. */
  colA: Float32Array; colB: Float32Array; rowY: Float32Array;

  constructor(cols: number, rows: number, fr: Framing) {
    this.cols = cols; this.rows = rows;
    this.aspect = (cols * CW) / (rows * CH);
    this.midX = (cols * CW) / 2; this.midY = (rows * CH) / 2;
    this.colA = new Float32Array(cols); this.colB = new Float32Array(cols); this.rowY = new Float32Array(rows);
    this.setFraming(fr);
  }

  setFraming(fr: Framing) {
    const a = this.aspect;
    let v = fr.vfov * DEG;
    const minH = (fr.minHFov ?? 0) * DEG, maxH = (fr.maxHFov ?? 150) * DEG;
    this.cyl = a > 2.2;
    if (!this.cyl) {
      let h = 2 * Math.atan(Math.tan(v / 2) * a);
      if (h < minH) { h = minH; v = 2 * Math.atan(Math.tan(h / 2) / a); }
      this.f = (this.rows * CH) / 2 / Math.tan(v / 2);
      this.hfov = h;
    } else {
      this.f = (this.rows * CH) / 2 / Math.tan(v / 2);
      let h = (this.cols * CW) / this.f;
      if (h > maxH) { h = maxH; this.f = (this.cols * CW) / h; v = 2 * Math.atan((this.rows * CH) / 2 / this.f); }
      const minV = (fr.minVFov ?? 0) * DEG;
      if (v < minV) {
        const f2 = (this.rows * CH) / 2 / Math.tan(minV / 2);
        this.f = Math.max(f2, (this.cols * CW) / (175 * DEG));
        h = (this.cols * CW) / this.f; v = 2 * Math.atan((this.rows * CH) / 2 / this.f);
      }
      this.hfov = h;
    }
    this.vfov = v;
    for (let c = 0; c < this.cols; c++) {
      const X = ((c + 0.5) * CW - this.midX) / this.f;
      this.colA[c] = this.cyl ? Math.sin(X) : X; this.colB[c] = this.cyl ? Math.cos(X) : 1;
    }
    for (let r = 0; r < this.rows; r++) this.rowY[r] = (this.midY - (r + 0.5) * CH) / this.f;
  }

  /** Place the eye and turn it: yaw about +y (0 looks along +z, positive turns towards +x), pitch up, roll. */
  set(ex: number, ey: number, ez: number, yaw: number, pitch: number, roll = 0) {
    this.ex = ex; this.ey = ey; this.ez = ez; this.yaw = yaw; this.pitch = pitch; this.roll = roll;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    this.fx = sy * cp; this.fy = sp; this.fz = cy * cp;
    let rx = cy, ry = 0, rz = -sy;
    let ux = -sy * sp, uy = cp, uz = -cy * sp;
    if (roll !== 0) {
      const cr = Math.cos(roll), sr = Math.sin(roll);
      const nrx = rx * cr + ux * sr, nry = ry * cr + uy * sr, nrz = rz * cr + uz * sr;
      ux = ux * cr - rx * sr; uy = uy * cr - ry * sr; uz = uz * cr - rz * sr;
      rx = nrx; ry = nry; rz = nrz;
    }
    this.rx = rx; this.ry = ry; this.rz = rz; this.ux = ux; this.uy = uy; this.uz = uz;
  }
  /** Place the eye and aim at a target point. */
  lookAt(ex: number, ey: number, ez: number, tx: number, ty: number, tz: number, roll = 0) {
    const dx = tx - ex, dy = ty - ey, dz = tz - ez;
    this.set(ex, ey, ez, Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz)), roll);
  }

  /** World point to cell coordinates sx, sy (fractional columns/rows), depth sd and ppm (rows per metre there). */
  project(x: number, y: number, z: number): boolean {
    x -= this.ex; y -= this.ey; z -= this.ez;
    const xc = this.rx * x + this.ry * y + this.rz * z;
    const yc = this.ux * x + this.uy * y + this.uz * z;
    const zc = this.fx * x + this.fy * y + this.fz * z;
    if (!this.cyl) {
      if (zc < 0.05) return false;
      const k = this.f / zc;
      this.sx = (this.midX + xc * k) / CW;
      this.sy = (this.midY - yc * k) / CH;
      this.sd = zc; this.ppm = k / CH;
    } else {
      const h = Math.sqrt(xc * xc + zc * zc);
      if (h < 0.05) return false;
      const a = Math.atan2(xc, zc);
      if (a > 1.7 || a < -1.7) return false;
      const k = this.f / h;
      this.sx = (this.midX + a * this.f) / CW;
      this.sy = (this.midY - yc * k) / CH;
      this.sd = h; this.ppm = k / CH;
    }
    return true;
  }

  /** Direction of the ray through the centre of cell (c, r) into dx dy dz, scaled so that depth == parameter. */
  ray(c: number, r: number) {
    let a: number, b: number, Y: number;
    if (c >= 0 && c < this.cols && r >= 0 && r < this.rows && c === (c | 0) && r === (r | 0)) { a = this.colA[c]; b = this.colB[c]; Y = this.rowY[r]; }
    else {
      const X = ((c + 0.5) * CW - this.midX) / this.f;
      Y = (this.midY - (r + 0.5) * CH) / this.f;
      a = X; b = 1;
      if (this.cyl) { a = Math.sin(X); b = Math.cos(X); }
    }
    this.dx = this.rx * a + this.ux * Y + this.fx * b;
    this.dy = this.ry * a + this.uy * Y + this.fy * b;
    this.dz = this.rz * a + this.uz * Y + this.fz * b;
  }
  /** Same ray at a fractional cell position (cell centres are at c + 0.5). */
  rayAt(sx: number, sy: number) { this.ray(sx - 0.5, sy - 0.5); }

  /** Horizontal world direction (unit) of screen column c at the horizon, into dx, dz (dy = 0). */
  columnDir(c: number) {
    const X = ((c + 0.5) * CW - this.midX) / this.f;
    const a = this.cyl ? X : Math.atan(X);
    const yaw = this.yaw + a;
    this.dx = Math.sin(yaw); this.dy = 0; this.dz = Math.cos(yaw);
    return a;
  }

  /** Rows per metre for something at depth d. */
  scaleAt(d: number) { return this.f / d / CH; }
  /** Screen row (fractional) of the horizon. */
  horizonRow() {
    const sx = this.sx, sy = this.sy, sd = this.sd, ppm = this.ppm;
    this.project(this.ex + Math.sin(this.yaw) * 1e6, this.ey, this.ez + Math.cos(this.yaw) * 1e6);
    const h = this.sy;
    this.sx = sx; this.sy = sy; this.sd = sd; this.ppm = ppm;
    return h;
  }
  /** Vertical field of view (radians) needed so that `width` metres at distance d fill `share` of the screen width. */
  static fitWidth(cols: number, rows: number, width: number, d: number, share = 0.9) {
    const a = (cols * CW) / (rows * CH);
    const h = 2 * Math.atan(width / share / 2 / d);
    return (2 * Math.atan(Math.tan(h / 2) / a)) / DEG;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Camera tracks. Two kinds only (an out-and-back move rests at the turn, which leaves bright cells static):
//  - a closed circuit (LoopPath, orbit) that never stops;
//  - forward travel (travel) through a world that repeats every `distance` metres.
// All take loop time tt (from loopTime) and the loop length L.

/** A closed Catmull-Rom path through control points, walked at constant speed once per loop. */
export class LoopPath {
  private n: number;
  private tab: Float64Array; // arc-length table: x y z per sample
  private len = 0;
  constructor(pts: number[][], samples = 2048) {
    const m = pts.length;
    const raw = new Float64Array((samples + 1) * 3);
    const cr = (a: number, b: number, c: number, d: number, u: number) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
    for (let i = 0; i <= samples; i++) {
      const s = (i / samples) * m, k = Math.floor(s) % m, u = s - Math.floor(s);
      const p0 = pts[(k - 1 + m) % m], p1 = pts[k], p2 = pts[(k + 1) % m], p3 = pts[(k + 2) % m];
      for (let a = 0; a < 3; a++) raw[i * 3 + a] = cr(p0[a], p1[a], p2[a], p3[a], u);
    }
    // resample by arc length
    const acc = new Float64Array(samples + 1);
    for (let i = 1; i <= samples; i++) acc[i] = acc[i - 1] + Math.hypot(raw[i * 3] - raw[i * 3 - 3], raw[i * 3 + 1] - raw[i * 3 - 2], raw[i * 3 + 2] - raw[i * 3 - 1]);
    this.len = acc[samples];
    this.n = samples;
    this.tab = new Float64Array((samples + 1) * 3);
    let j = 0;
    for (let i = 0; i <= samples; i++) {
      const target = (i / samples) * this.len;
      while (j < samples - 1 && acc[j + 1] < target) j++;
      const f = acc[j + 1] > acc[j] ? (target - acc[j]) / (acc[j + 1] - acc[j]) : 0;
      for (let a = 0; a < 3; a++) this.tab[i * 3 + a] = raw[j * 3 + a] + (raw[j * 3 + 3 + a] - raw[j * 3 + a]) * f;
    }
  }
  get length() { return this.len; }
  /** Point at phase p (0..1, wraps) into out[0..2], tangent (unit) into out[3..5]. */
  at(p: number, out: Float64Array | number[]) {
    p = p - Math.floor(p);
    const x = p * this.n, i = Math.min(this.n - 1, Math.floor(x)), f = x - i;
    const T = this.tab;
    for (let a = 0; a < 3; a++) out[a] = T[i * 3 + a] + (T[i * 3 + 3 + a] - T[i * 3 + a]) * f;
    const i0 = (i - 2 + this.n) % this.n, i1 = (i + 3) % this.n;
    let tx = T[i1 * 3] - T[i0 * 3], ty = T[i1 * 3 + 1] - T[i0 * 3 + 1], tz = T[i1 * 3 + 2] - T[i0 * 3 + 2];
    const l = Math.hypot(tx, ty, tz) || 1;
    out[3] = tx / l; out[4] = ty / l; out[5] = tz / l;
  }
}

/** Point on a circle (orbit) at phase p: out x, z and the yaw that looks at the centre. */
export function orbit(p: number, cx: number, cz: number, radius: number, out: Float64Array | number[]) {
  const a = TAU * p;
  out[0] = cx + Math.sin(a) * radius; out[1] = cz - Math.cos(a) * radius; out[2] = Math.atan2(cx - out[0], cz - out[1]);
}

/** Forward travel: metres covered at loop time tt when the world repeats every `distance` metres per loop. */
export const travel = (tt: number, L: number, distance: number) => (tt / L) * distance;

/**
 * A smooth sway that never rests: sum of two sines with integer cycles per loop (k1, k2). Returns -1..1 roughly.
 * Good for yaw wander, crane bob, roll.
 */
export const sway = (tt: number, L: number, k1 = 1, k2 = 2, ph = 0) => 0.7 * Math.sin((TAU * k1 * tt) / L + ph) + 0.3 * Math.sin((TAU * k2 * tt) / L + ph * 1.7 + 1.1);

/** Ease between two framings over a share of the screen aspect (portrait -> landscape). */
export const byAspect = (aspect: number, portrait: number, landscape: number) => portrait + (landscape - portrait) * smooth(0.6, 1.6, aspect);
export { clamp };
