// Original scene for this project (not derived from any other work).
// Places kit addition (by the water-town scenes Wuzhen, Fenghuang, Lijiang): light builders for old-town houses
// and the cast of water towns, on top of Mesh.
//  - `lightRoof`: a curved two-slope roof in few faces (3 strips a slope, texture continued with uv), optional
//    upturned ridge ends: the kit's gableRoof costs 48 faces a roof, too many for a street of 200 houses.
//  - `horseHeadWall`: the stepped white fire gable (matouqiang) with black tile coping, Jiangnan style.
//  - `ChunkedMesh`: a town built once over one period D along z and drawn as copies k*D around the eye,
//    chunk by chunk, skipping chunks behind the eye or beyond the fog: a one-way glide that closes the loop.
//  - `cloth`: a hanging strip of cloth (blue-print fabric, banners) that flutters, drawn point by point.
// Units are metres; local frame of a building: x along its front, z its depth (front faces -z before yaw).
import { Canvas, GL, RAMP, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { Lights, Material, Mesh } from './mesh.js';
import { TAU, ihash } from './core.js';

const AS1 = [0, 1], AS3 = [0, 0.14, 0.86, 1];
const rot = (cx: number, cz: number, yaw: number) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (x: number, y: number, z: number) => [cx + x * c + z * s, y, cz - x * s + z * c];
};

/**
 * A two-slope roof with the ridge along local x: eaves w x d (w includes the overhang past the gables) at eaveY,
 * ridge at ridgeY, `sweep` concavity (1 straight, 1.3-1.6 Chinese), `upturn` m lift of the ridge ends and eave
 * corners (southern and Naxi roofs), `ridgeMat` a raised ridge band (null: none). 6 faces + ridge.
 */
export function lightRoof(m: Mesh, cx: number, cz: number, yaw: number, w: number, d: number, eaveY: number, ridgeY: number, tile: Material, ridgeMat: Material | null, sweep = 1.4, upturn = 0, rows = 3) {
  const P = rot(cx, cz, yaw);
  const W = w / 2, D = d / 2, H = ridgeY - eaveY;
  const len = Math.hypot(D, H);
  for (const side of [-1, 1]) {
    // walk the eave left to right as seen from outside
    const pt = (a: number, q: number) => {
      const x = (-W + 2 * W * a) * -side;
      return P(x, eaveY + H * Math.pow(q, sweep) + upturn * (a === 0 || a === 1 ? 1 : 0) * (0.4 + 0.6 * q), side * D * (1 - q));
    };
    const as = upturn > 0 ? AS3 : AS1;
    for (let j = 0; j < rows; j++) {
      const q0 = j / rows, q1 = (j + 1) / rows;
      for (let i = 0; i + 1 < as.length; i++) {
        const a0 = as[i], a1 = as[i + 1], u0 = 2 * W * a0, u1 = 2 * W * a1;
        const A = pt(a0, q0), B = pt(a1, q0), C = pt(a1, q1), Dd = pt(a0, q1);
        // end strips lift with the upturn: two triangles (not planar)
        if (upturn > 0 && i !== 1) {
          m.quad(A, B, C, null, tile, 0, [u0, q0 * len, u1, q0 * len, u1, q1 * len]);
          m.quad(A, C, Dd, null, tile, 0, [u0, q0 * len, u1, q1 * len, u0, q1 * len]);
        } else m.quad(A, B, C, Dd, tile, 0, [u0, q0 * len, u1, q0 * len, u1, q1 * len]);
      }
    }
  }
  if (ridgeMat) {
    const rh = Math.max(0.3, d * 0.03);
    const a = P(-W, ridgeY - rh * 0.2 + upturn, 0), b = P(W, ridgeY - rh * 0.2 + upturn, 0);
    const a0 = P(-W * 0.8, ridgeY - rh * 0.2, 0), b0 = P(W * 0.8, ridgeY - rh * 0.2, 0);
    const up = (p: number[], k: number) => [p[0], p[1] + rh * k, p[2]];
    // middle band and the two rising ends (upturned ridge tips)
    m.quad(a0, b0, up(b0, 1), up(a0, 1), ridgeMat); m.quad(b0, a0, up(a0, 1), up(b0, 1), ridgeMat);
    if (upturn > 0) {
      m.quad(a, a0, up(a0, 1), up(a, 1.6), ridgeMat); m.quad(a0, a, up(a, 1.6), up(a0, 1), ridgeMat);
      m.quad(b0, b, up(b, 1.6), up(b0, 1), ridgeMat); m.quad(b, b0, up(b0, 1), up(b, 1.6), ridgeMat);
    }
  }
}

/**
 * A stepped fire gable (horse-head wall) standing at local x = gx of a house: a white wall `th` thick across the
 * depth d, stepping up in `steps` tiers (per side) from eaveY to above the ridge, each tier capped with a black
 * tile coping that sticks out a little and ends in a raised tip (the "horse head").
 */
export function horseHeadWall(m: Mesh, cx: number, cz: number, yaw: number, gx: number, d: number, y0: number, eaveY: number, ridgeY: number, wallM: Material, capM: Material, steps = 2, th = 0.36) {
  const P = rot(cx, cz, yaw);
  const n = steps * 2 + 1, seg = d / n;
  for (let k = 0; k < n; k++) {
    const level = steps - Math.abs(k - steps); // 0 at the eaves, `steps` in the middle
    const top = eaveY + 0.9 + (ridgeY + 1.1 - eaveY - 0.9) * (level / steps);
    const zc = -d / 2 + seg * (k + 0.5);
    const c = P(gx, 0, zc);
    m.box(c[0], y0, c[2], th, top - y0, seg + 0.02, wallM, yaw, null);
    // coping: a thin tile cap a little wider than the wall
    m.box(c[0], top, c[2], th + 0.5, 0.32, seg + 0.3, capM, yaw, capM);
    if (k === 0 || k === n - 1 || level !== steps - Math.abs(k + 1 - steps)) {
      // the raised horse-head tip at the outer end of each tier
      const tip = P(gx, 0, zc + (k < steps ? -1 : 1) * seg * 0.45);
      m.box(tip[0], top + 0.3, tip[2], th + 0.4, 0.35, 0.5, capM, yaw, capM);
    }
  }
}

/**
 * A town built over one period `D` along z and split into chunks; draw() renders the copies k*D that can be seen
 * (from `back` metres behind the eye to `far` ahead along z).
 */
export class ChunkedMesh {
  readonly chunks: Mesh[] = [];
  constructor(readonly D: number, readonly n: number, setup: (m: Mesh) => void) {
    for (let k = 0; k < n; k++) { const m = new Mesh(); setup(m); this.chunks.push(m); }
  }
  /** The chunk for a site at z (0..D). */
  at(z: number) { const k = Math.floor(((z % this.D) + this.D) % this.D / (this.D / this.n)); return this.chunks[Math.min(this.n - 1, k)]; }
  /**
   * `shift`: the town is drawn moved back by this many metres along z (the eye stays near z = 0 and the town
   * glides past: world-anchored noise in the kit (water ripples, mist, light waves) then stays continuous when
   * the glide wraps from D to 0 at the loop seam).
   */
  draw(cv: Canvas, cam: Camera, s: Tod, tt: number, lights: Lights, back: number, far: number, margin = 30, shift = 0) {
    const D = this.D, cl = D / this.n, ez = cam.ez + shift;
    const k0 = Math.floor((ez - back - margin) / D), k1 = Math.floor((ez + far + margin) / D);
    for (let k = k0; k <= k1; k++) for (let j = 0; j < this.n; j++) {
      const z0 = k * D + j * cl - margin, z1 = k * D + (j + 1) * cl + margin;
      if (z1 < ez - back || z0 > ez + far) continue;
      this.chunks[j].draw(cv, cam, s, tt, lights, 0, 0, k * D - shift);
    }
  }
}

/**
 * A hanging strip of cloth from (x, yTop, z): `len` m long, `width` m wide, its face across direction (ax, az)
 * (unit, horizontal), fluttering `amp` m with `k` waves per loop. `motif` 0 plain, 1 blue-print (white flowers
 * and dots on indigo), 2 a border stripe. Lit by the key and ambient light; ink only, no wash.
 */
export function cloth(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, x: number, yTop: number, z: number, len: number, width: number, ax: number, az: number, col: number[], motif: number, amp: number, k: number, seed: number, light = 0) {
  if (!cam.project(x, yTop - len / 2, z)) return;
  const ppm = cam.ppm;
  // a strip narrower than about three columns would merge with its neighbours into a block: fade it out, and
  // draw the white motif only when it can be told apart from windows
  const wc = width * ppm * 1.5;
  const vis = Math.min(1, Math.max(0, (wc - 1.2) / 2));
  if (vis <= 0) return;
  if (wc < 3) motif = 0;
  col = [col[0] * vis, col[1] * vis, col[2] * vis];
  const nv = Math.min(80, Math.ceil(len * ppm * 1.3) + 1), nu = Math.min(24, Math.ceil(width * ppm * 1.5 * 1.3) + 1);
  const nx = -az, nz = ax;
  const ph = (TAU * k * tt) / L + seed * 1.7;
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  for (let i = 0; i <= nv; i++) {
    const v = (i / nv) * len;
    const sw = Math.sin(ph - v * 0.9) * amp * (v / len);
    const tilt = Math.cos(ph - v * 0.9) * 0.6 * (v / len);
    // facing: the cloth normal swings with the flutter (lights it differently as it waves)
    const fnx = nx + ax * tilt, fnz = nz + az * tilt;
    const fl = Math.hypot(fnx, fnz) || 1;
    const dif = Math.abs((fnx * kx + fnz * kz) / fl) * 0.8 + Math.max(0, ky) * 0.2;
    const lk = dif;
    for (let j = 0; j <= nu; j++) {
      const u = (j / nu - 0.5) * width;
      const px = x + ax * u + nx * sw, py = yTop - v + Math.sin(ph + u) * 0.05, pz = z + az * u + nz * sw;
      if (!cam.project(px, py, pz)) continue;
      let R = col[0], G = col[1], B = col[2];
      let pat = 0;
      if (motif === 1) {
        // blue-print: a pale border line down each edge and a column of white rosettes down the middle
        const e = Math.abs(u) / (width / 2);
        if (e > 0.72 && e < 0.92) pat = 1;
        else if (e < 0.25 && v > 0.3 && v % 0.7 < 0.22) pat = 2;
      } else if (motif === 2) pat = Math.abs(u) > width * 0.35 ? 1 : 0;
      if (pat) { R = 0.62; G = 0.66; B = 0.76; }
      const lr = R * (s.key[0] * lk + s.amb[0] * 1.6 + light), lg = G * (s.key[1] * lk + s.amb[1] * 1.6 + light * 0.7), lb = B * (s.key[2] * lk + s.amb[2] * 1.6 + light * 0.45);
      cv.tone(lr, lg, lb, s.exposure);
      // the body: folds run down the cloth (vertical strokes), lighter where it catches the light
      const g = pat === 2 ? GL.star : pat === 1 ? GL.pipe : (j + (seed & 1)) % 2 === 0 ? GL.pipe : (Math.sin(ph - v * 0.9) > 0 ? GL.rpar : GL.lpar);
      cv.putF(cam.sx, cam.sy, cam.sd, g === 0 ? GL.dot : g, cv.tr, cv.tg, cv.tb);
    }
  }
}

const DYE_RAMP = [GL.dot, GL.colon, GL.semi, GL.bang, GL.pipe];
/**
 * A long strip of blue-print (indigo resist-dyed) cloth hung to dry: hangs from (x, yTop, z), `len` m long and
 * `width` m wide, its face across the horizontal direction (ax, az). It sways as a whole and ripples down its
 * length; two soft folds shade it across; white flower rosettes sit on a staggered grid (only where they
 * resolve into more than two columns, so a far strip stays a plain indigo band, never a dotted "window" grid);
 * a frayed hem at the foot. `light` adds warm lamplight (0..1). Ink plus a little indigo wash behind it.
 */
export function dyeCloth(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, x: number, yTop: number, z: number, len: number, width: number, ax: number, az: number, seed: number, light = 0, k = 5) {
  if (!cam.project(x, yTop - len / 2, z)) return;
  const rpm = cam.ppm, cpm = rpm * 1.5; // rows and columns per metre here
  if (width * cpm < 0.6) return;
  // far strips (under about five columns wide) fade back: a far rack must not read as a lit blue tower
  const vis = Math.min(1, Math.max(0, (width * cpm - 2) / 3));
  if (vis <= 0.03) return;
  const nv = Math.min(120, Math.ceil(len * rpm * 1.25) + 1), nu = Math.min(40, Math.ceil(width * cpm * 1.25) + 1);
  const nx = -az, nz = ax;
  const ph = (TAU * k * tt) / L + seed * 1.7;
  const swing = Math.sin((TAU * 3 * tt) / L + seed) * 0.45; // the whole strip swings a little on its bar
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  const gu = 0.3, gv = 0.4, motif = gu * cpm >= 2.2;
  const wk = cv.washK;
  for (let i = 0; i <= nv; i++) {
    const v = (i / nv) * len, q = v / len;
    const sw = (Math.sin(ph - v * 0.8) * 0.35 + swing) * q;
    const tilt = Math.cos(ph - v * 0.8) * 0.5 * q;
    const fnx = nx + ax * tilt, fnz = nz + az * tilt, fl = Math.hypot(fnx, fnz) || 1;
    const dif = Math.abs((fnx * kx + fnz * kz) / fl) * 0.75 + Math.max(0, ky) * 0.25;
    const row = Math.floor(v / gv), off = (row & 1) * gu * 0.5;
    for (let j = 0; j <= nu; j++) {
      const u = (j / nu - 0.5) * width;
      const px = x + ax * u + nx * sw, py = yTop - v, pz = z + az * u + nz * sw;
      if (!cam.project(px, py, pz)) continue;
      const fold = 0.62 + 0.38 * Math.cos(((u / width) * 2 + seed * 0.13) * TAU);
      // two kinds of strip: indigo with white flowers, or white with indigo flowers (the reverse print)
      const inv = (seed % 3) === 1;
      let R = inv ? 0.8 : 0.13, G = inv ? 0.82 : 0.24, B = inv ? 0.88 : 0.5, glyph = 0;
      const lk = (dif * 1.1 + 0.15) * fold;
      if (motif) {
        // flowers scattered (hashed) on a staggered grid, not in rows: a print, not a window grid
        const iu = Math.floor((u + width + off) / gu), iv = row;
        const h = ihash(iu, iv, seed * 31 + 7);
        const du = ((u + width + off) % gu) / gu - 0.5 + (h - 0.5) * 0.3, dv = (v % gv) / gv - 0.5 + (ihash(iv, iu, 5) - 0.5) * 0.3;
        const rr = du * du + dv * dv * 1.4;
        if (h < 0.6 && v > 0.25 && Math.abs(u) < width * 0.42 && rr < 0.06) {
          if (inv) { R = 0.15; G = 0.24; B = 0.6; } else { R = 0.86; G = 0.88; B = 0.92; }
          glyph = rr < 0.015 ? GL.o : GL.star;
        }
      }
      if (Math.abs(u) > width * 0.44) { if (inv) { R = 0.2; G = 0.3; B = 0.62; } else { R = 0.7; G = 0.75; B = 0.86; } glyph = GL.pipe; } // the selvedge
      if (v > len - 0.18) glyph = GL.tilde; // frayed hem
      const lr = R * (s.key[0] * lk + s.amb[0] * 2.2 + light * 1.0), lg = G * (s.key[1] * lk + s.amb[1] * 2.2 + light * 0.75), lb = B * (s.key[2] * lk + s.amb[2] * 2.2 + light * 0.5);
      cv.tone(lr * 1.15 * vis, lg * 1.15 * vis, lb * 1.15 * vis, s.exposure);
      if (!glyph) glyph = DYE_RAMP[Math.min(4, Math.max(0, Math.floor(cv.tl * 6 + ihash(j, i, seed) * 0.8)))];
      if (cv.putF(cam.sx, cam.sy, cam.sd, glyph, cv.tr, cv.tg, cv.tb)) {
        const ci = Math.floor(cam.sy) * cv.cols + Math.floor(cam.sx);
        const w = cv.wash, jj = ci * 3;
        w[jj] = cv.tr * 0.22 * wk; w[jj + 1] = cv.tg * 0.22 * wk; w[jj + 2] = cv.tb * 0.3 * wk;
      }
    }
  }
}

/**
 * A wide band of blue-print cloth hung over a line between two poles (A and B, at height yTop): it drops `drop`
 * metres, its free edge sagging lower in the middle, and flaps in the wind (waves run along it and grow towards
 * the free edge). Lighter indigo with white flowers, or the reverse print (`inv`). Seen from the side it reads as
 * a long horizontal band of fabric, never as a tall block.
 */
export function drapeBand(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, ax: number, az: number, bx: number, bz: number, yTop: number, drop: number, seed: number, inv: boolean, light = 0) {
  const mx = (ax + bx) / 2, mz = (az + bz) / 2;
  if (!cam.project(mx, yTop - drop / 2, mz)) return;
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len, nz = dx / len; // the cloth's normal (horizontal)
  const rpm = cam.ppm, cpm = rpm * 1.5;
  const nu = Math.min(160, Math.ceil(len * cpm * 1.3) + 2), nv = Math.min(60, Math.ceil((drop + 0.6) * rpm * 1.3) + 2);
  const ph = (TAU * 6 * tt) / L + seed * 2.3;
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  const motif = 0.3 * cpm >= 2;
  const wk = cv.washK;
  for (let j = 0; j <= nu; j++) {
    const u = j / nu;
    const dropU = drop + 0.6 * Math.sin(Math.PI * u) + 0.15 * Math.sin(ph * 0.5 + u * 9);
    const px0 = ax + dx * u, pz0 = az + dz * u;
    for (let i = 0; i <= nv; i++) {
      const q = i / nv, v = q * dropU;
      const flap = Math.sin(ph + u * len * 0.9 - v * 1.1) * (0.03 + 0.32 * q * q);
      const tilt = Math.cos(ph + u * len * 0.9 - v * 1.1) * 0.6 * q;
      const px = px0 + nx * flap, py = yTop - v - Math.abs(flap) * 0.2, pz = pz0 + nz * flap;
      if (!cam.project(px, py, pz)) continue;
      // lit like a waving sheet: its normal tips with the flap
      const fnx = nx + (dx / len) * tilt, fnz = nz + (dz / len) * tilt, fl = Math.hypot(fnx, fnz) || 1;
      const dif = Math.abs((fnx * kx + fnz * kz) / fl) * 0.8 + Math.max(0, ky) * 0.2;
      let R = inv ? 0.82 : 0.24, G = inv ? 0.84 : 0.4, B = inv ? 0.9 : 0.78, glyph = 0;
      if (motif) {
        const uu = u * len, row = Math.floor(v / 0.38), off = (row & 1) * 0.15;
        const iu = Math.floor((uu + off) / 0.3), h = ihash(iu, row, seed * 13 + 5);
        const du = ((uu + off) % 0.3) / 0.3 - 0.5, dv = (v % 0.38) / 0.38 - 0.5;
        if (h < 0.55 && du * du + dv * dv * 1.3 < 0.06 && v > 0.2) { if (inv) { R = 0.24; G = 0.4; B = 0.78; } else { R = 0.9; G = 0.92; B = 0.95; } glyph = du * du + dv * dv < 0.015 ? GL.o : GL.star; }
      }
      if (q > 0.94) glyph = GL.tilde; // the hem
      else if (v < 0.12) glyph = GL.dash; // folded over the line
      const lk = dif * 1.1 + 0.2;
      cv.tone(R * (s.key[0] * lk + s.amb[0] * 2.4 + light), G * (s.key[1] * lk + s.amb[1] * 2.4 + light * 0.75), B * (s.key[2] * lk + s.amb[2] * 2.4 + light * 0.5), s.exposure);
      if (!glyph) glyph = DYE_RAMP[Math.min(4, Math.max(0, Math.floor(cv.tl * 5.5 + ihash(j, i, seed) * 0.8)))];
      if (cv.putF(cam.sx, cam.sy, cam.sd, glyph, cv.tr, cv.tg, cv.tb)) {
        const ci = Math.floor(cam.sy) * cv.cols + Math.floor(cam.sx), w = cv.wash, jj = ci * 3;
        w[jj] = cv.tr * 0.25 * wk; w[jj + 1] = cv.tg * 0.25 * wk; w[jj + 2] = cv.tb * 0.3 * wk;
      }
    }
  }
}

/** A wupeng boat: a narrow wooden hull with raised ends and three arched black mat canopies (warm light inside at night). */
export function wupengMesh(l = 9, w = 1.7, mats: { wood: Material; mat: Material; glow: Material }): Mesh {
  const m = new Mesh();
  const hw = w / 2;
  // hull: sides and a raised bow and stern
  m.box(0, 0, 0, w, 0.65, l * 0.8, mats.wood);
  for (const sz of [-1, 1]) {
    const z0 = sz * l * 0.4, z1 = sz * l * 0.5;
    const a = [-hw * 0.9, 0, z0], b = [hw * 0.9, 0, z0], c = [hw * 0.5, 0.95, z1], d = [-hw * 0.5, 0.95, z1];
    if (sz > 0) { m.quad(a, b, c, d, mats.wood); m.quad(b, a, d, c, mats.wood); } else { m.quad(b, a, d, c, mats.wood); m.quad(a, b, c, d, mats.wood); }
  }
  // canopies: half-cylinders of black matting, the middle one tallest; a lit opening at each end at night
  const segs = [[-l * 0.22, -l * 0.04, 1.0], [-l * 0.03, l * 0.17, 1.15], [l * 0.18, l * 0.3, 0.9]];
  for (const [z0, z1, hgt] of segs) {
    for (let k = 0; k < 6; k++) {
      const a0 = (Math.PI * k) / 6, a1 = (Math.PI * (k + 1)) / 6;
      const P = (a: number, z: number) => [Math.cos(a) * hw * 1.02, 0.65 + Math.sin(a) * hgt, z];
      m.quad(P(a1, z0), P(a0, z0), P(a0, z1), P(a1, z1), mats.mat);
    }
    // the end openings: a dark half-disc that glows warm at night
    for (const z of [z0, z1]) for (let k = 0; k < 6; k++) {
      const a0 = (Math.PI * k) / 6, a1 = (Math.PI * (k + 1)) / 6;
      const c = [0, 0.65, z], p0 = [Math.cos(a0) * hw * 0.5, 0.65 + Math.sin(a0) * hgt * 0.55, z], p1 = [Math.cos(a1) * hw * 0.5, 0.65 + Math.sin(a1) * hgt * 0.55, z];
      m.quad(c, p0, p1, null, mats.glow);
    }
  }
  return m;
}
