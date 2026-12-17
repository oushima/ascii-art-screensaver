// Original scene for this project (not derived from any other work).
// The heart surface: the implicit heart (X^2 + C Z^2 + Y^2 - 1)^3 - X^2 Y^3 - (C/20) Z^2 Y^3 = 0
// (Y up, Z towards the back; C = 1.7, a little plumper than the classic 9/4 so that the heart still
// reads as a body when it turns side-on), sampled once into a table of points with normals. Points
// are laid on a Fibonacci sphere of directions and pushed out to the surface; where a ray meets the
// surface at a grazing angle (the tops of the lobes, the cleft) extra jittered rays fill in, so the
// surface is evenly covered. Extras follow their parent, so taking every k-th point is still an even
// sample (used for the smaller hearts). Coronary vessels are polylines on the surface.

/** Height range of the shape (local units) used to normalise the colour gradient and ripple. */
export const Y_MIN = -0.99;
export const Y_MAX = 1.24;
/** Vertical centre so that the heart is centred on its position. */
export const Y_MID = (Y_MIN + Y_MAX) / 2;

const OY = -0.08; // ray origin a little below the dip so the cleft between the lobes is reached

const C = 1.7;
const C20 = C / 20;
function f(x: number, y: number, z: number): number {
  const a = x * x + C * z * z + y * y - 1;
  const y3 = y * y * y;
  return a * a * a - x * x * y3 - C20 * z * z * y3;
}

/** Surface point along direction d from the origin (outermost crossing). Writes p, n into out[0..5]. */
function hit(dx: number, dy: number, dz: number, out: Float64Array, o = 0): boolean {
  // the whole shape lies within 1.5 of the ray origin; march in, then bisect the crossing
  let r = 1.52;
  const step = 0.028;
  while (r > 0.05 && f(dx * r, OY + dy * r, dz * r) > 0) r -= step;
  if (r <= 0.05) return false;
  let lo = r, hi = r + step;
  for (let k = 0; k < 17; k++) { const m = (lo + hi) / 2; if (f(dx * m, OY + dy * m, dz * m) > 0) hi = m; else lo = m; }
  r = (lo + hi) / 2;
  const x = dx * r, y = OY + dy * r, z = dz * r;
  const a = x * x + C * z * z + y * y - 1;
  const a2 = 3 * a * a, y2 = y * y, y3 = y2 * y;
  let gx = a2 * 2 * x - 2 * x * y3;
  let gy = a2 * 2 * y - 3 * x * x * y2 - 3 * C20 * z * z * y2;
  let gz = a2 * 2 * C * z - 2 * C20 * z * y3;
  let gl = Math.hypot(gx, gy, gz);
  if (gl < 1e-9) { gx = dx; gy = dy; gz = dz; gl = 1; }
  out[o] = x; out[o + 1] = y; out[o + 2] = z;
  out[o + 3] = gx / gl; out[o + 4] = gy / gl; out[o + 5] = gz / gl;
  return true;
}

export class HeartSurface {
  /** Interleaved x, y, z, nx, ny, nz per point. */
  readonly pts: Float32Array;
  readonly n: number;
  constructor(m: number) {
    const tmp = new Float64Array(6);
    const ga = Math.PI * (3 - Math.sqrt(5));
    // pass 1: the base rays and the surface area each one stands for (r^2 / cos of the hit angle)
    const dirs = new Float64Array(m * 3), w = new Float64Array(m);
    let wsum = 0, nh = 0;
    for (let i = 0; i < m; i++) {
      const dy = 1 - (2 * (i + 0.5)) / m;
      const rr = Math.sqrt(1 - dy * dy);
      const ph = i * ga;
      const dx = Math.cos(ph) * rr, dz = Math.sin(ph) * rr;
      dirs[i * 3] = dx; dirs[i * 3 + 1] = dy; dirs[i * 3 + 2] = dz;
      if (!hit(dx, dy, dz, tmp)) { w[i] = -1; continue; }
      const px = tmp[0], py = tmp[1] - OY, pz = tmp[2];
      const r2 = px * px + py * py + pz * pz;
      const c = Math.max(0.06, tmp[3] * dx + tmp[4] * dy + tmp[5] * dz);
      w[i] = r2 / c; wsum += w[i]; nh++;
    }
    const wmean = wsum / Math.max(1, nh);
    // pass 2: emit each hit, then extra jittered rays where one ray covers more area than average
    const out: number[] = [];
    const rnd = (() => { let a = 0x9e3779b9 >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
    const spacing = Math.sqrt((4 * Math.PI) / m);
    for (let i = 0; i < m; i++) {
      if (w[i] < 0) continue;
      const dx = dirs[i * 3], dy = dirs[i * 3 + 1], dz = dirs[i * 3 + 2];
      hit(dx, dy, dz, tmp);
      for (let k = 0; k < 6; k++) out.push(tmp[k]);
      const extra = Math.min(7, Math.round(w[i] / wmean) - 1);
      if (extra <= 0) continue;
      // tangent frame of the ray
      let tx = -dz, tz = dx, ty = 0;
      let tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-6) { tx = 1; ty = 0; tz = 0; tl = 1; }
      tx /= tl; tz /= tl;
      const bx = dy * tz - dz * ty, by = dz * tx - dx * tz, bz = dx * ty - dy * tx;
      for (let e = 0; e < extra; e++) {
        const u = (rnd() - 0.5) * spacing, v = (rnd() - 0.5) * spacing;
        let ex = dx + tx * u + bx * v, ey = dy + ty * u + by * v, ez = dz + tz * u + bz * v;
        const el = Math.hypot(ex, ey, ez);
        ex /= el; ey /= el; ez /= el;
        if (!hit(ex, ey, ez, tmp)) continue;
        for (let k = 0; k < 6; k++) out.push(tmp[k]);
      }
    }
    this.pts = Float32Array.from(out);
    this.n = out.length / 6;
  }
}

const cache = new Map<number, HeartSurface>();
/** Surface tables are shared between instances of the same density. */
export function heartSurface(m: number): HeartSurface {
  const key = Math.max(2000, Math.round(m / 2000) * 2000);
  let s = cache.get(key);
  if (!s) { s = new HeartSurface(key); cache.set(key, s); }
  return s;
}

/**
 * Coronary vessels, given as paths of (azimuth, elevation) seen from the ray origin. Azimuth 0 faces
 * the viewer (-Z), positive turns to the viewer's right. Each vessel branches off a parent at a fraction.
 */
const VESSELS: { path: [number, number][]; parent: number; at: number; w: number }[] = [
  // the front groove from the cleft down to the apex
  { path: [[0.02, 0.74], [0.16, 0.5], [0.3, 0.18], [0.24, -0.12], [0.06, -0.38], [-0.02, -0.62], [0.06, -0.86]], parent: -1, at: 0, w: 1 },
  // branches over the left and right ventricles
  { path: [[0.13, 0.4], [-0.15, 0.3], [-0.45, 0.12], [-0.7, -0.1], [-0.85, -0.3]], parent: 0, at: 0.22, w: 0.75 },
  { path: [[0.28, 0.1], [0.02, -0.04], [-0.3, -0.12], [-0.55, -0.36]], parent: 0, at: 0.42, w: 0.6 },
  { path: [[0.14, -0.25], [0.4, -0.3], [0.6, -0.48]], parent: 0, at: 0.62, w: 0.5 },
  { path: [[0.1, 0.5], [0.4, 0.42], [0.7, 0.3], [0.95, 0.12], [1.15, -0.1]], parent: 0, at: 0.12, w: 0.7 },
  { path: [[0.7, 0.3], [0.75, 0.05], [0.68, -0.25]], parent: 4, at: 0.5, w: 0.5 },
  // across the left lobe
  { path: [[-0.2, 0.7], [-0.5, 0.62], [-0.85, 0.45], [-1.1, 0.2]], parent: -1, at: 0, w: 0.55 },
  // the back
  { path: [[2.9, 0.65], [3.0, 0.3], [3.05, -0.1], [3.0, -0.5]], parent: -1, at: 0, w: 0.8 },
  { path: [[3.0, 0.3], [2.6, 0.1], [2.3, -0.2]], parent: 7, at: 0.3, w: 0.5 },
  { path: [[3.05, -0.1], [3.4, -0.25], [3.7, -0.4]], parent: 7, at: 0.6, w: 0.5 },
];

export class Vessels {
  /** Interleaved x, y, z, nx, ny, nz, s (distance from the root along the tree, local units), w (width). */
  readonly pts: Float32Array;
  /** Index of the first point of each polyline; polylines are drawn point to point. */
  readonly starts: Int32Array;
  readonly n: number;
  constructor() {
    const tmp = new Float64Array(6);
    const out: number[] = [];
    const starts: number[] = [];
    const rootS: number[] = [];
    const sLen: number[] = [];
    for (let v = 0; v < VESSELS.length; v++) {
      const V = VESSELS[v];
      const s0 = V.parent < 0 ? 0 : rootS[V.parent] + V.at * sLen[V.parent];
      rootS.push(s0);
      starts.push(out.length / 8);
      let s = s0, px = 0, py = 0, pz = 0, first = true;
      const P = V.path;
      for (let k = 0; k < P.length - 1; k++) {
        const steps = 14;
        for (let j = 0; j < (k === P.length - 2 ? steps + 1 : steps); j++) {
          const u = j / steps;
          const az = P[k][0] + (P[k + 1][0] - P[k][0]) * u;
          const el = P[k][1] + (P[k + 1][1] - P[k][1]) * u;
          const ce = Math.cos(el);
          if (!hit(Math.sin(az) * ce, Math.sin(el), -Math.cos(az) * ce, tmp)) continue;
          if (!first) s += Math.hypot(tmp[0] - px, tmp[1] - py, tmp[2] - pz);
          first = false;
          px = tmp[0]; py = tmp[1]; pz = tmp[2];
          // lift slightly off the surface so the stroke wins the depth test
          out.push(tmp[0] + tmp[3] * 0.012, tmp[1] + tmp[4] * 0.012, tmp[2] + tmp[5] * 0.012, tmp[3], tmp[4], tmp[5], s, V.w * (1 - 0.35 * (u + k) / (P.length - 1)));
        }
      }
      sLen.push(s - s0);
    }
    starts.push(out.length / 8);
    this.pts = Float32Array.from(out);
    this.starts = Int32Array.from(starts);
    this.n = out.length / 8;
  }
}
