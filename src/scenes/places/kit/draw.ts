// Original scene for this project (not derived from any other work).
// Places kit: world-space drawing primitives shared by flora and cast: strokes with the slash that follows them,
// glowing points, lit sphere impostors (foliage blobs, lantern bodies, round tops), and a few small helpers.
import { Canvas, GL, Ramp, lineGlyph, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { ihash } from './core.js';

/** A screen-space line between fractional cell positions, depth interpolated, glyph by direction (or fixed). */
export function line(cv: Canvas, x0: number, y0: number, d0: number, x1: number, y1: number, d1: number, R: number, G: number, B: number, glyph = -1) {
  const dx = x1 - x0, dy = y1 - y0;
  const n = Math.min(400, Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 1.3)));
  const gl = glyph >= 0 ? glyph : lineGlyph(dx, dy);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    cv.putF(x0 + dx * t, y0 + dy * t, d0 + (d1 - d0) * t - 0.01, gl, R, G, B);
  }
}

/** A world-space stroke. Returns false if either end is behind the eye. */
export function stroke(cv: Canvas, cam: Camera, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, R: number, G: number, B: number, glyph = -1): boolean {
  if (!cam.project(x0, y0, z0)) return false;
  const ax = cam.sx, ay = cam.sy, ad = cam.sd;
  if (!cam.project(x1, y1, z1)) return false;
  if (Math.abs(cam.sx - ax) > cv.cols) return false; // wrapped around a cylindrical seam
  line(cv, ax, ay, ad, cam.sx, cam.sy, cam.sd, R, G, B, glyph);
  return true;
}

/** A point of light: one glyph plus a wash glow (radius in metres, at least a cell). */
export function glowPoint(cv: Canvas, cam: Camera, x: number, y: number, z: number, glyph: number, R: number, G: number, B: number, glowR = 0, glowK = 0.5): boolean {
  if (!cam.project(x, y, z)) return false;
  const sx = cam.sx, sy = cam.sy;
  if (sx < -20 || sy < -20 || sx > cv.cols + 20 || sy > cv.rows + 20) return false;
  const d = cam.sd;
  const ok = cv.putF(sx, sy, d - 0.05, glyph, R, G, B);
  if (glowR > 0) {
    const rc = Math.max(1.2, glowR * cam.ppm * 1.5);
    cv.washGlow(sx, sy, rc, R * glowK, G * glowK, B * glowK);
  }
  return ok;
}

/**
 * A lit sphere impostor at a world point (radius r metres): every cell of its disc is shaded with the sphere
 * normal there (key, sky ambient, rim) and given a glyph from `ramp`, keyed by `id` and the cell's place on
 * the disc so the texture sticks to the blob. `squash` flattens it vertically (pine pads), `rough` breaks the
 * outline. Returns the number of cells drawn.
 */
export function blob(cv: Canvas, cam: Camera, s: Tod, x: number, y: number, z: number, r: number, al: number[], ramp: Ramp, id: number, squash = 1, rough = 0.35, gain = 1, wash = 0.12): number {
  if (!cam.project(x, y, z)) return 0;
  const cx = cam.sx, cy = cam.sy, d = cam.sd;
  const rc = r * cam.ppm * 1.5, rr = r * cam.ppm * squash; // radius in columns, rows
  if (rc < 0.35) {
    // sub-cell: a single dim dot
    cv.tone(al[0] * (s.key[0] * 0.6 + s.amb[0]) * gain, al[1] * (s.key[1] * 0.6 + s.amb[1]) * gain, al[2] * (s.key[2] * 0.6 + s.amb[2]) * gain, s.exposure);
    cv.putF(cx, cy, d, GL.dot, cv.tr, cv.tg, cv.tb);
    return 1;
  }
  const c0 = Math.floor(cx - rc - 1), c1 = Math.ceil(cx + rc + 1), r0 = Math.floor(cy - rr - 1), r1 = Math.ceil(cy + rr + 1);
  if (c1 < 0 || r1 < 0 || c0 >= cv.cols || r0 >= cv.rows) return 0;
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  // camera basis to turn the screen-space normal into world space
  const Rx = cam.rx, Ry = cam.ry, Rz = cam.rz, Ux = cam.ux, Uy = cam.uy, Uz = cam.uz, Fx = cam.fx, Fy = cam.fy, Fz = cam.fz;
  let n = 0;
  for (let row = Math.max(0, r0); row <= Math.min(cv.rows - 1, r1); row++) {
    const v = (row + 0.5 - cy) / rr;
    for (let col = Math.max(0, c0); col <= Math.min(cv.cols - 1, c1); col++) {
      const u = (col + 0.5 - cx) / rc;
      const q = u * u + v * v;
      const edge = 1 - rough * (ihash(col - Math.round(cx), row - Math.round(cy), id) - 0.3);
      if (q > edge) continue;
      const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, q)));
      // normal in camera space (x right, y up, z towards the eye is -forward)
      const wx = Rx * u - Ux * v - Fx * nz, wy = Ry * u - Uy * v - Fy * nz, wz = Rz * u - Uz * v - Fz * nz;
      const nl = wx * kx + wy * ky + wz * kz;
      const dif = nl > 0 ? nl : 0;
      const rim = Math.pow(1 - nz, 3) * Math.max(0, -(wx * kx + wz * kz)) * 0.9;
      const amb = 0.55 + 0.45 * wy;
      const R = (al[0] * (s.key[0] * dif + s.amb[0] * amb) + s.rim[0] * rim * 0.6) * gain;
      const G = (al[1] * (s.key[1] * dif + s.amb[1] * amb) + s.rim[1] * rim * 0.6) * gain;
      const B = (al[2] * (s.key[2] * dif + s.amb[2] * amb) + s.rim[2] * rim * 0.6) * gain;
      cv.tone(R, G, B, s.exposure);
      const g = rampGlyph(ramp, cv.tl, ihash(Math.round(u * 4), Math.round(v * 4), id) - 0.5);
      const dep = d - r * nz;
      if (cv.put(col, row, dep, g, cv.tr, cv.tg, cv.tb)) {
        n++;
        if (wash > 0) cv.washSet(row * cv.cols + col, cv.tr * wash, cv.tg * wash, cv.tb * wash);
      }
    }
  }
  return n;
}

/** A small ASCII sprite at a world point: rows of text, anchored at its bottom centre, one colour. ' ' is skipped. */
export function sprite(cv: Canvas, cam: Camera, x: number, y: number, z: number, rows: string[], R: number, G: number, B: number): boolean {
  if (!cam.project(x, y, z)) return false;
  const h = rows.length;
  const sx = Math.round(cam.sx), sy = Math.round(cam.sy), d = cam.sd;
  for (let i = 0; i < h; i++) {
    const row = rows[i], w = row.length, x0 = sx - (w >> 1);
    for (let j = 0; j < w; j++) {
      const ch = row.charCodeAt(j);
      if (ch === 32) continue;
      cv.put(x0 + j, sy - (h - 1 - i), d - 0.02, ch - 32, R, G, B);
    }
  }
  return true;
}
