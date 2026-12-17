// Original scene for this project (not derived from any other work).
// The bamboo grove of the panda base: tall straight culms in clumps, drawn as shaded cylinders with node rings
// (the pale waxy band under each node) and sprays of narrow drooping leaves on side twigs from the upper half,
// all swayed by the kit's shared wind; plus a broadleaf climbing tree with a fork. Glyphs and dither are keyed
// to the culm and its height in metres, never to the screen cell.
import { Canvas, GL, lineGlyph, rampGlyph, RAMP } from '../kit/canvas.js';
import { Camera } from '../kit/camera.js';
import { Tod } from '../kit/tod.js';
import { wind } from '../kit/flora.js';
import { blob, line } from '../kit/draw.js';
import { ihash, noiseP, TAU } from '../kit/core.js';

const CULM = Uint8Array.from([...":;!|[]#"].map((c) => c.charCodeAt(0) - 32));

export interface CulmSet { n: number; d: Float64Array } // x z h r hue seed

/** Dappled light under the canopy at a world point: 0.45..1.25, drifting with the wind (closes the loop). */
export function dapple(x: number, z: number, tt: number, L: number): number {
  const P = 16;
  const v = noiseP(x / 1.6 + (P * tt) / L, z / 1.6 + 0.3 * Math.sin((TAU * 2 * tt) / L), P);
  const w = noiseP(x / 0.7 - (2 * P * tt) / L + 5, z / 0.7, 2 * P);
  const s = v * 0.7 + w * 0.3;
  return 0.45 + 0.8 * (s < 0.35 ? 0 : s > 0.65 ? 1 : (s - 0.35) / 0.3);
}

export class Grove {
  culms: CulmSet;
  tag = 7;
  private c3 = [0, 0, 0];
  constructor(pts: number[][]) {
    const d = new Float64Array(pts.length * 6);
    pts.forEach((p, i) => d.set(p, i * 6));
    this.culms = { n: pts.length, d };
  }

  /** Bend of a culm at height fraction f: top displacement (dx, dz) times f^2. */
  draw(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, far: number, light: number) {
    const D = this.culms.d;
    cv.curTag = this.tag;
    const kd = s.keyDir;
    const sideL = kd[0] * cam.rx + kd[2] * cam.rz; // key light from the right (+) or left (-) on screen
    const frontL = -(kd[0] * cam.fx + kd[2] * cam.fz);
    for (let i = 0; i < this.culms.n; i++) {
      const k = i * 6;
      const x = D[k], z = D[k + 1], h = D[k + 2], r = D[k + 3], hue = D[k + 4], seed = D[k + 5];
      const ddx = x - cam.ex, ddz = z - cam.ez;
      const dist = Math.hypot(ddx, ddz);
      if (dist > far) continue;
      if (!cam.cyl && ddx * cam.fx + ddz * cam.fz < -2) continue;
      // sway: the wind field bends the top; each culm adds its own slow nod
      const sw = wind(x, z, tt, L) * h * 0.5 + 0.06 * h * Math.sin((TAU * 3 * tt) / L + seed);
      const lx = sw * 0.8 + (ihash(seed, 3) - 0.5) * h * 0.08, lz = (ihash(seed, 4) - 0.5) * h * 0.08 + sw * 0.3;
      // level of detail from the size on screen: far culms are a few one-cell segments with leaf specks
      const ppm = cam.scaleAt(Math.max(0.5, dist));
      this.culm(cv, cam, s, x, z, h, r, hue, seed, lx, lz, sideL, frontL, light, tt, L, ppm > 12 ? 10 : ppm > 6 ? 6 : 3, ppm);
    }
  }

  private culm(cv: Canvas, cam: Camera, s: Tod, x: number, z: number, h: number, r: number, hue: number, seed: number, lx: number, lz: number, sideL: number, frontL: number, light: number, tt: number, L: number, segs: number, ppm0: number) {
    const K = s.key, A = s.amb;
    // culm colour: green, older culms yellower; nodes with a pale band
    const cr = 0.3 + 0.18 * hue, cg = 0.48 + 0.06 * hue, cb = 0.14;
    let px = 0, py = 0, pd = 0, pw = 0, ok = false;
    const nodeStep = 0.32 + 0.1 * ihash(seed, 9);
    for (let q = 0; q <= segs; q++) {
      const f = q / segs;
      const wx = x + lx * f * f, wy = h * f, wz = z + lz * f * f;
      if (!cam.project(wx, wy, wz)) { ok = false; continue; }
      const sx = cam.sx, sy = cam.sy, sd = cam.sd, w = r * cam.ppm * 1.5 * (1 - 0.35 * f);
      if (ok) {
        // fill rows between the previous sample and this one
        const ya = Math.min(py, sy), yb = Math.max(py, sy);
        const r0 = Math.max(0, Math.floor(ya)), r1 = Math.min(cv.rows - 1, Math.ceil(yb));
        const dl = light * dapple(x, z + wy * 0.3, tt, L);
        if (Math.abs(sx - px) < cv.cols * 0.5) for (let row = r0; row <= r1; row++) {
          const t = yb - ya > 1e-6 ? (row + 0.5 - py) / (sy - py) : 0;
          const tc = t < 0 ? 0 : t > 1 ? 1 : t;
          const cx = px + (sx - px) * tc, dep = pd + (sd - pd) * tc, ww = pw + (w - pw) * tc;
          const hy = h * ((q - 1 + tc) / segs); // metres up the culm
          const node = (hy / nodeStep) % 1 < 0.08 + 0.05 / Math.max(0.5, ww);
          if (ww < 0.75) {
            const c = Math.floor(cx);
            const lum = A[1] * 1.4 + K[1] * 0.55 * dl;
            cv.tone(cr * (A[0] * 1.4 + K[0] * 0.55 * dl), cg * lum, cb * (A[2] * 1.4 + K[2] * 0.55 * dl), s.exposure);
            const g = node && ww > 0.3 ? GL.eq : ww < 0.35 ? (cv.tl > 0.25 ? GL.pipe : GL.colon) : GL.pipe;
            cv.put(c, row, dep, lineGlyph(sx - px, sy - py) === GL.pipe ? g : lineGlyph(sx - px, sy - py), cv.tr, cv.tg, cv.tb);
          } else {
            const c0 = Math.max(0, Math.floor(cx - ww)), c1 = Math.min(cv.cols - 1, Math.floor(cx + ww));
            for (let c = c0; c <= c1; c++) {
              const nx = (c + 0.5 - cx) / ww;
              if (nx < -1.05 || nx > 1.05) continue;
              const nzz = Math.sqrt(Math.max(0, 1 - nx * nx));
              const dif = Math.max(0, nx * sideL + nzz * frontL);
              const spec = Math.pow(Math.max(0, nx * sideL * 0.5 + nzz * 0.85), 12) * 0.5;
              const ink = 1 + (node ? 0.35 : 0);
              cv.tone((cr * (A[0] * 1.3 + K[0] * dif * dl) + spec * K[0]) * ink, (cg * (A[1] * 1.3 + K[1] * dif * dl) + spec * K[1]) * ink, (cb * (A[2] * 1.3 + K[2] * dif * dl) + spec * K[2]) * ink, s.exposure);
              let g: number;
              if (node) g = Math.abs(nx) > 0.85 ? GL.pipe : GL.eq;
              else if (Math.abs(nx) > 0.8) g = nx < 0 ? CULM[4] : CULM[5];
              else g = rampGlyph(CULM, cv.tl * 1.1, ihash(seed, Math.floor(nx * 3 + 3), Math.floor(hy * 2)) - 0.5);
              cv.put(c, row, dep - nzz * r, g, cv.tr, cv.tg, cv.tb);
            }
          }
        }
        // leaf sprays: twigs at nodes in the upper half, alternating sides, each a fan of drooping blades
        if (f > 0.45 && (ppm0 > 6 || q >= segs - 1)) this.spray(cv, cam, s, seed * 31 + q, wx, wy, wz, h, r, light, tt, L);
      }
      px = sx; py = sy; pd = sd; pw = w; ok = true;
    }
    // the crown: a soft mass of leaves where the culm's sprays gather (what the grove's canopy is made of)
    const tx = x + lx, ty = h * 0.93, tz = z + lz;
    const dl = light * dapple(tx, tz, tt, L);
    const hueL = ihash(seed, 21);
    const leaf = this.c3; leaf[0] = 0.16 + 0.12 * hueL; leaf[1] = 0.36 + 0.1 * hueL; leaf[2] = 0.1;
    blob(cv, cam, s, tx, ty, tz, h * 0.1, leaf, RAMP.foliage, seed * 7 + 1, 0.55, 0.55, dl, 0.06);
    blob(cv, cam, s, x + lx * 0.6 + h * 0.06, h * 0.75, z + lz * 0.6, h * 0.07, leaf, RAMP.foliage, seed * 7 + 2, 0.5, 0.6, dl * 0.85, 0.05);
  }

  private spray(cv: Canvas, cam: Camera, s: Tod, id: number, x: number, y: number, z: number, h: number, r: number, light: number, tt: number, L: number) {
    if (!cam.project(x, y, z)) return;
    const ppm = cam.ppm;
    // off screen by more than a spray's reach: nothing to draw
    const reach = h * 0.2 * ppm * 1.5 + 2;
    if (cam.sx < -reach || cam.sx > cv.cols + reach || cam.sy < -reach || cam.sy > cv.rows + reach) return;
    const K = s.key, A = s.amb;
    const nb = ppm > 18 ? 3 : ppm > 6 ? 2 : 1;
    for (let b = 0; b < nb; b++) {
      const a = ihash(id, b) * TAU;
      const len = h * (0.07 + 0.05 * ihash(id, b, 2));
      const flutter = 0.12 * Math.sin((TAU * (5 + (id % 4)) * tt) / L + id + b);
      const ex = x + Math.cos(a) * len, ey = y - len * 0.15 + flutter * len * 0.3, ez = z + Math.sin(a) * len;
      const dl = light * dapple(ex, ez + ey * 0.3, tt, L);
      const hueL = ihash(id, b, 5);
      const lr = 0.2 + 0.18 * hueL, lg = 0.42 + 0.14 * hueL, lb = 0.12;
      cv.tone(lr * (A[0] * 1.6 + K[0] * 0.7 * dl), lg * (A[1] * 1.6 + K[1] * 0.7 * dl), lb * (A[2] * 1.6 + K[2] * 0.7 * dl), s.exposure);
      const R = cv.tr, G = cv.tg, B = cv.tb, tl = cv.tl;
      if (!cam.project(ex, ey, ez)) continue;
      const tx = cam.sx, ty = cam.sy, td = cam.sd;
      if (ppm < 4) {
        // far: a speck of leaves
        cv.putF(tx, ty, td, tl > 0.3 ? GL.star : GL.colon, R, G, B);
        continue;
      }
      // twig
      if (cam.project(x, y, z)) line(cv, cam.sx, cam.sy, cam.sd, tx, ty, td, R * 0.7, G * 0.7, B * 0.7);
      // blades: narrow leaves hanging from the twig end in a fan
      const nl = ppm > 18 ? 5 : 3;
      for (let j = 0; j < nl; j++) {
        const la = a + (j - (nl - 1) / 2) * 0.55;
        const ll = 0.22 + 0.08 * ihash(id, j, 7);
        const dropY = -ll * (0.55 + 0.3 * ihash(id, j, 8)) + flutter * ll;
        const bx = ex + Math.cos(la) * ll * 0.8, by = ey + dropY, bz = ez + Math.sin(la) * ll * 0.8;
        if (!cam.project(bx, by, bz)) continue;
        const k2 = 0.8 + 0.4 * ihash(id, j, 9);
        line(cv, tx, ty, td, cam.sx, cam.sy, cam.sd, R * k2, G * k2, B * k2);
      }
    }
  }
}

/** The climbing tree: a thick leaning trunk that forks into two limbs, a crown of leaf blobs. */
export function climbTree(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, x: number, z: number, r: number, fork: number, light: number) {
  const K = s.key, A = s.amb;
  const bark = [0.3, 0.24, 0.18];
  const kd = s.keyDir;
  const sideL = kd[0] * cam.rx + kd[2] * cam.rz, frontL = Math.max(0.2, -(kd[0] * cam.fx + kd[2] * cam.fz));
  const sw = wind(x, z, tt, L) * 0.4;
  // trunk and the two limbs as tapered vertical cylinders (rows filled with shaded spans)
  const parts = [[x, 0, z, x, fork, z, r, r * 0.8], [x, fork, z, x - 1.1 + sw, fork + 3.2, z + 0.3, r * 0.6, r * 0.35], [x, fork, z, x + 1.0 + sw, fork + 3.6, z - 0.2, r * 0.65, r * 0.38]];
  cv.curTag = 8;
  for (const p of parts) {
    const n = 8;
    let pxx = 0, pyy = 0, pdd = 0, pw = 0, ok = false;
    for (let q = 0; q <= n; q++) {
      const f = q / n;
      const wx = p[0] + (p[3] - p[0]) * f, wy = p[1] + (p[4] - p[1]) * f, wz = p[2] + (p[5] - p[2]) * f, rr = p[6] + (p[7] - p[6]) * f;
      if (!cam.project(wx, wy, wz)) { ok = false; continue; }
      const sx = cam.sx, sy = cam.sy, sd = cam.sd, w = rr * cam.ppm * 1.5;
      if (ok) {
        const ya = Math.min(pyy, sy), yb = Math.max(pyy, sy);
        for (let row = Math.max(0, Math.floor(ya)); row <= Math.min(cv.rows - 1, Math.ceil(yb)); row++) {
          const t = yb - ya > 1e-6 ? (row + 0.5 - pyy) / (sy - pyy) : 0;
          const tc = t < 0 ? 0 : t > 1 ? 1 : t;
          const cx = pxx + (sx - pxx) * tc, dep = pdd + (sd - pdd) * tc, ww = Math.max(0.6, pw + (w - pw) * tc);
          const hy = wy - (1 - tc) * (wy - (p[1] + (p[4] - p[1]) * ((q - 1) / n)));
          const dl = light * dapple(wx, wz + hy * 0.3, tt, L);
          for (let c = Math.max(0, Math.floor(cx - ww)), ce = Math.min(cv.cols - 1, Math.floor(cx + ww)); c <= ce; c++) {
            const nx = (c + 0.5 - cx) / ww;
            if (nx < -1.05 || nx > 1.05) continue;
            const nzz = Math.sqrt(Math.max(0, 1 - nx * nx));
            const dif = Math.max(0, nx * sideL + nzz * frontL);
            cv.tone(bark[0] * (A[0] * 1.4 + K[0] * dif * dl), bark[1] * (A[1] * 1.4 + K[1] * dif * dl), bark[2] * (A[2] * 1.4 + K[2] * dif * dl), s.exposure);
            // bark: vertical furrows keyed to the angle around the trunk and the height
            const fur = ihash(Math.floor(nx * 4 + 4), Math.floor(hy * 3), 77);
            const g = Math.abs(nx) > 0.85 ? GL.pipe : fur < 0.35 ? GL.pipe : rampGlyph(RAMP.rock, cv.tl, fur - 0.5);
            cv.put(c, row, dep - nzz * rr, g, cv.tr, cv.tg, cv.tb);
          }
        }
      }
      pxx = sx; pyy = sy; pdd = sd; pw = w; ok = true;
    }
  }
  // crown
  const leaf = [0.16, 0.36, 0.14], leaf2 = [0.3, 0.46, 0.16];
  for (let b = 0; b < 9; b++) {
    const a = (TAU * b) / 9;
    const bx = x + Math.cos(a) * 1.6 + sw * 1.5, by = fork + 3.6 + Math.sin(a * 2) * 0.6 + (b % 3) * 0.4, bz = z + Math.sin(a) * 1.2;
    blob(cv, cam, s, bx, by, bz, 1.1, b & 1 ? leaf : leaf2, RAMP.foliage, 300 + b, 0.8, 0.45, light * dapple(bx, bz, tt, L), 0.1);
  }
}
