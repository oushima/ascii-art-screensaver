// Original scene for this project (not derived from any other work).
// Places kit: static meshes of flat faces with materials. Geometry is built once at create(); each frame every
// face is culled, bounded on screen, and filled cell by cell by casting the cell's ray onto the face plane (exact
// depth and world position in both the rectilinear and the cylindrical projection). The material turns the lit
// colour and the face coordinates (u, v in metres) into a letter: texture that sticks to the object, hatching
// along the face's own axes, emissive windows and lights.
import { Canvas, GL, RAMP, Ramp, lineGlyph, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { ihash } from './core.js';

/** Per-cell shading context handed to Material.shade. Reused; read inputs, write the out fields. */
export class Frag {
  // inputs
  u = 0; v = 0; // face coordinates in metres (u along the first edge, v up the face)
  x = 0; y = 0; z = 0; // world position
  depth = 0;
  /** Columns per metre at this depth: a pattern with period p metres resolves only if p * cpm >= ~2. */
  cpm = 0;
  c = 0; r = 0; // cell
  face = 0; // face index (stable): use it to key hashes
  R = 0; G = 0; B = 0; // lit colour (albedo x light), before tone mapping
  lum = 0; // tone-mapped brightness 0..1 (tone already applied into oR oG oB)
  uGlyph = 0; vGlyph = 0; // line glyph that follows the face's u and v axes on screen
  ny = 0; // world normal y (1 = faces up)
  tt = 0; L = 90; lights = 0; night = 0; // loop time and length (mesh.loop), window/lantern visibility, night share
  seed = 0; // per-mesh-instance seed (moving copies)
  // outputs (pre-filled with the default shading; change what you need)
  glyph = 0; oR = 0; oG = 0; oB = 0; wash = 0; // wash: share of the ink colour put into the background light
  discard = false;
}

export interface Material {
  albedo: number[];
  ramp: Ramp;
  /** Specular glint strength (glazed tile, glass, metal), 0..1. */
  gloss?: number;
  /** Share of the lit colour written into the wash under the letter (solid look), default 0.12. */
  wash?: number;
  /** Self light added before tone mapping (always on), rgb. */
  emit?: number[];
  /** Optional per-cell pattern. Called after the default shading filled f.glyph / oR oG oB. */
  shade?: (f: Frag, cv: Canvas) => void;
  /** Draw both sides (thin things: banners, sails, glass fins). */
  twoSided?: boolean;
  /** Dither of the ramp choice (0..1, default 0.7). */
  dither?: number;
}

/** Point lights (lanterns, floodlights, street lamps). Positions in world metres, colour can exceed 1. */
export class Lights {
  n = 0;
  readonly d: Float32Array;
  constructor(readonly max = 64) { this.d = new Float32Array(max * 7); }
  clear() { this.n = 0; }
  /** Add a light: position, colour (times intensity), range in metres (falls to zero at the range). */
  add(x: number, y: number, z: number, r: number, g: number, b: number, range: number) {
    if (this.n >= this.max) return;
    const k = this.n++ * 7, d = this.d;
    d[k] = x; d[k + 1] = y; d[k + 2] = z; d[k + 3] = r; d[k + 4] = g; d[k + 5] = b; d[k + 6] = range;
  }
}

const STRIDE = 30; // O(3) U(3) V(3) N(3) corners st(8) mat tag flags tex(6) pad
const SEL = new Int32Array(64);

export class Mesh {
  private f: Float32Array = new Float32Array(256 * STRIDE);
  nFaces = 0;
  readonly mats: Material[] = [];
  /** Tag written to the canvas for this mesh (outline and effects tell objects apart by it). */
  tag = 4;
  /**
   * A slow travelling light wave over the mesh: [amplitude 0..0.4, cycles per loop (integer), wavelength m, loop s].
   * Reads as cloud shadows by day and as lamplight breathing by night, and keeps bright static surfaces from
   * holding one letter for long (burn-in). Default off.
   */
  wave: number[] | null = null;
  /** The scene's loop length: set it (mesh.loop = L) so materials that animate (lattice glow) close the loop. */
  loop = 90;
  /**
   * Grain shimmer: each texel re-picks its dithered letter this many times per loop (whole number), staggered
   * per texel. Breaks the burn-in rule's "same letter for 15 s" on big plain faces near the look-at point.
   * About loop / 8 is invisible as motion but enough. Default 0 (off).
   */
  shimmer = 0;
  private frag = new Frag();
  private matIndex = new Map<Material, number>();

  /** Give one object built in this mesh its own tag, preserving explicit face tags. */
  tagFacesFrom(firstFace: number, tag: number) {
    for (let i = firstFace; i < this.nFaces; i++) {
      const k = i * STRIDE + 21;
      if (!this.f[k]) this.f[k] = tag;
    }
  }

  private mid(m: Material) {
    let k = this.matIndex.get(m);
    if (k === undefined) { k = this.mats.length; this.mats.push(m); this.matIndex.set(m, k); }
    return k;
  }

  /**
   * A flat face from 3 or 4 corners, counter-clockwise as seen from the outside (bottom-left, bottom-right,
   * top-right, top-left). Corner 0 is the texture origin, u runs along 0->1, v is perpendicular in the face.
   * `tag` overrides the mesh tag for this face (0 = use the mesh tag). `uv` (u0 v0 u1 v1 u2 v2: texture
   * coordinates in metres of corners 0..2) makes the texture continue across many small faces (roof strips).
   */
  quad(p0: number[], p1: number[], p2: number[], p3: number[] | null, m: Material, tag = 0, uv?: number[]) {
    if ((this.nFaces + 1) * STRIDE > this.f.length) { const g = new Float32Array(this.f.length * 2); g.set(this.f); this.f = g; }
    const q = p3 ?? p2;
    let ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    const ax = q[0] - p0[0], ay = q[1] - p0[1], az = q[2] - p0[2];
    // N = (p3 - p0) x (p1 - p0): outward for counter-clockwise corners seen from outside
    let nx = ay * uz - az * uy, ny = az * ux - ax * uz, nz = ax * uy - ay * ux;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-9) return;
    nx /= nl; ny /= nl; nz /= nl;
    // V = U x N (points from p0 towards p3 side)
    const vx = uy * nz - uz * ny, vy = uz * nx - ux * nz, vz = ux * ny - uy * nx;
    const k = this.nFaces++ * STRIDE, F = this.f;
    F[k] = p0[0]; F[k + 1] = p0[1]; F[k + 2] = p0[2];
    F[k + 3] = ux; F[k + 4] = uy; F[k + 5] = uz;
    F[k + 6] = vx; F[k + 7] = vy; F[k + 8] = vz;
    F[k + 9] = nx; F[k + 10] = ny; F[k + 11] = nz;
    const pts = [p0, p1, p2, q];
    for (let i = 0; i < 4; i++) {
      const dx = pts[i][0] - p0[0], dy = pts[i][1] - p0[1], dz = pts[i][2] - p0[2];
      F[k + 12 + i * 2] = dx * ux + dy * uy + dz * uz;
      F[k + 13 + i * 2] = dx * vx + dy * vy + dz * vz;
    }
    F[k + 20] = this.mid(m); F[k + 21] = tag;
    // affine texture map (s, t) -> (u, v); identity unless corner uvs are given
    let a0 = 0, a1 = 1, a2 = 0, b0 = 0, b1 = 0, b2 = 1;
    if (uv) {
      const s1 = F[k + 14], t1 = F[k + 15], s2 = F[k + 16], t2 = F[k + 17];
      const det = s1 * t2 - t1 * s2;
      if (Math.abs(det) > 1e-9) {
        a0 = uv[0]; b0 = uv[1];
        const du1 = uv[2] - uv[0], du2 = uv[4] - uv[0], dv1 = uv[3] - uv[1], dv2 = uv[5] - uv[1];
        a1 = (du1 * t2 - t1 * du2) / det; a2 = (s1 * du2 - du1 * s2) / det;
        b1 = (dv1 * t2 - t1 * dv2) / det; b2 = (s1 * dv2 - dv1 * s2) / det;
      }
    }
    F[k + 22] = a0; F[k + 23] = a1; F[k + 24] = a2; F[k + 25] = b0; F[k + 26] = b1; F[k + 27] = b2;
  }

  /** Axis-aligned box (rotated by yaw about its centre-bottom); `top` false leaves the lid off. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, m: Material, yaw = 0, mTop: Material | null = m, mBottom: Material | null = null) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (x: number, y: number, z: number) => [cx + x * c + z * s, y0 + y, cz - x * s + z * c];
    const hw = w / 2, hd = d / 2;
    const a = P(-hw, 0, -hd), b = P(hw, 0, -hd), cc = P(hw, 0, hd), dd = P(-hw, 0, hd);
    const A = P(-hw, h, -hd), B = P(hw, h, -hd), C = P(hw, h, hd), D = P(-hw, h, hd);
    this.quad(a, b, B, A, m); // front (-z)
    this.quad(b, cc, C, B, m); // right (+x)
    this.quad(cc, dd, D, C, m); // back
    this.quad(dd, a, A, D, m); // left
    if (mTop) this.quad(A, B, C, D, mTop);
    if (mBottom) this.quad(dd, cc, b, a, mBottom);
  }

  /**
   * Draw all faces. `ox, oy, oz, yaw` place the whole mesh (moving copies: boats, cars); `seed` reaches the
   * material as f.seed. Lit by the time of day and the point lights.
   */
  draw(cv: Canvas, cam: Camera, s: Tod, tt: number, lights?: Lights, ox = 0, oy = 0, oz = 0, yaw = 0, seed = 0, gain = 1) {
    const F = this.f, fr = this.frag;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
    const K = s.key, A = s.amb, Rm = s.rim;
    const ink = cv.g.ink, gl = cv.g.glyph, Z = cv.z, TG = cv.tag;
    const { cols, rows } = cv;
    const colA = cam.colA, colB = cam.colB, rowY = cam.rowY;
    const rx = cam.rx, ry = cam.ry, rz = cam.rz;
    const ux = cam.ux, uy = cam.uy, uz = cam.uz;
    const fx = cam.fx, fy = cam.fy, fz = cam.fz;
    fr.tt = tt; fr.L = this.loop; fr.lights = s.lights; fr.night = s.night; fr.seed = seed;
    const exp = s.exposure;
    // columns per metre at depth d is cpmK / d (same scale both ways: a cell is 2:3, 12x18 virtual px)
    const cpmK = cam.f / 12;
    const shim = this.shimmer;
    const wv = this.wave, wph = wv ? (2 * Math.PI * wv[1] * tt) / wv[3] : 0, wk2 = wv ? (2 * Math.PI) / wv[2] : 0;
    for (let fi = 0; fi < this.nFaces; fi++) {
      const k = fi * STRIDE;
      // transform the face frame
      const lx = F[k], lz = F[k + 2];
      const Ox = ox + lx * cy + lz * sy, Oy = oy + F[k + 1], Oz = oz - lx * sy + lz * cy;
      const Ux = F[k + 3] * cy + F[k + 5] * sy, Uy = F[k + 4], Uz = -F[k + 3] * sy + F[k + 5] * cy;
      const Vx = F[k + 6] * cy + F[k + 8] * sy, Vy = F[k + 7], Vz = -F[k + 6] * sy + F[k + 8] * cy;
      const Nx = F[k + 9] * cy + F[k + 11] * sy, Ny = F[k + 10], Nz = -F[k + 9] * sy + F[k + 11] * cy;
      const m = this.mats[F[k + 20]];
      // back-face cull
      const ex = cam.ex - Ox, ey = cam.ey - Oy, ez = cam.ez - Oz;
      let facing = ex * Nx + ey * Ny + ez * Nz;
      let flip = 1;
      if (facing <= 0) { if (!m.twoSided) continue; flip = -1; facing = -facing; }
      // screen bounds of the corners
      let c0 = 1e9, c1 = -1e9, r0 = 1e9, r1 = -1e9, behind = 0;
      let uMin = 1e9, uMax = -1e9, vMin = 1e9, vMax = -1e9;
      for (let i = 0; i < 4; i++) {
        const u = F[k + 12 + i * 2], v = F[k + 13 + i * 2];
        if (u < uMin) uMin = u; if (u > uMax) uMax = u; if (v < vMin) vMin = v; if (v > vMax) vMax = v;
        if (!cam.project(Ox + Ux * u + Vx * v, Oy + Uy * u + Vy * v, Oz + Uz * u + Vz * v)) { behind++; continue; }
        if (cam.sx < c0) c0 = cam.sx; if (cam.sx > c1) c1 = cam.sx; if (cam.sy < r0) r0 = cam.sy; if (cam.sy > r1) r1 = cam.sy;
      }
      if (behind === 4) continue;
      if (behind > 0) {
        // partly behind the eye: bound the visible part by sampling the edges densely (points near the eye
        // project far out and widen the box as they should)
        for (let e = 0; e < 4; e++) {
          const e1 = (e + 1) & 3;
          const au = F[k + 12 + e * 2], av = F[k + 13 + e * 2], bu = F[k + 12 + e1 * 2], bv = F[k + 13 + e1 * 2];
          for (let q = 1; q < 32; q++) {
            const w = q / 32, u = au + (bu - au) * w, v = av + (bv - av) * w;
            if (!cam.project(Ox + Ux * u + Vx * v, Oy + Uy * u + Vy * v, Oz + Uz * u + Vz * v)) continue;
            if (cam.sx < c0) c0 = cam.sx; if (cam.sx > c1) c1 = cam.sx; if (cam.sy < r0) r0 = cam.sy; if (cam.sy > r1) r1 = cam.sy;
          }
        }
        c0 -= 2; c1 += 2; r0 -= 2; r1 += 2;
      }
      const ca = Math.max(0, Math.floor(c0)), cb = Math.min(cols - 1, Math.ceil(c1));
      const ra = Math.max(0, Math.floor(r0)), rb = Math.min(rows - 1, Math.ceil(r1));
      if (ca > cb || ra > rb) continue;
      // face lighting (flat): key diffuse, sky ambient by how much it faces up, rim towards the back light
      const nx = Nx * flip, ny = Ny * flip, nz = Nz * flip;
      const nl = nx * kx + ny * ky + nz * kz;
      const dif = nl > 0 ? nl : 0;
      const el = Math.sqrt(ex * ex + ey * ey + ez * ez);
      const nv = facing / el;
      const rim = Math.pow(1 - nv, 3) * Math.max(0, -(nx * kx + nz * kz)) * 0.7;
      const amb = 0.6 + 0.4 * ny;
      const al = m.albedo, em = m.emit;
      let baseR = al[0] * (K[0] * dif + A[0] * amb) + Rm[0] * rim * al[0];
      let baseG = al[1] * (K[1] * dif + A[1] * amb) + Rm[1] * rim * al[1];
      let baseB = al[2] * (K[2] * dif + A[2] * amb) + Rm[2] * rim * al[2];
      if (em) { baseR += em[0]; baseG += em[1]; baseB += em[2]; }
      // glint: half vector between key and eye
      let spec = 0;
      if (m.gloss) {
        const hx = kx + ex / el, hy = ky + ey / el, hz = kz + ez / el, hl = Math.hypot(hx, hy, hz) || 1;
        const nh = (nx * hx + ny * hy + nz * hz) / hl;
        if (nh > 0.9) spec = m.gloss * Math.pow(nh, 40) * (K[0] + K[1] + K[2]) / 3;
      }
      // lights that can reach this face
      let ns = 0;
      if (lights && lights.n) {
        const cxw = Ox + Ux * (uMin + uMax) * 0.5 + Vx * (vMin + vMax) * 0.5, cyw = Oy + Uy * (uMin + uMax) * 0.5 + Vy * (vMin + vMax) * 0.5, czw = Oz + Uz * (uMin + uMax) * 0.5 + Vz * (vMin + vMax) * 0.5;
        const rad = Math.hypot(uMax - uMin, vMax - vMin) * 0.5;
        for (let li = 0; li < lights.n && ns < 64; li++) {
          const d = lights.d, q = li * 7;
          const ddx = d[q] - cxw, ddy = d[q + 1] - cyw, ddz = d[q + 2] - czw;
          const rr = d[q + 6] + rad;
          if (ddx * ddx + ddy * ddy + ddz * ddz < rr * rr && ddx * nx + ddy * ny + ddz * nz > -rad) SEL[ns++] = li;
        }
      }
      // screen direction of the texture axes (for line glyphs): directions in (s, t) where only u or only v grows
      const ta0 = F[k + 22], ta1 = F[k + 23], ta2 = F[k + 24], tb0 = F[k + 25], tb1 = F[k + 26], tb2 = F[k + 27];
      const det = ta1 * tb2 - ta2 * tb1 || 1;
      const suS = tb2 / det, suT = -tb1 / det, svS = -ta2 / det, svT = ta1 / det;
      const s0 = (uMin + uMax) * 0.5, t0 = (vMin + vMax) * 0.5;
      cam.project(Ox + Ux * s0 + Vx * t0, Oy + Uy * s0 + Vy * t0, Oz + Uz * s0 + Vz * t0);
      const ax0 = cam.sx, ay0 = cam.sy;
      cam.project(Ox + Ux * (s0 + suS) + Vx * (t0 + suT), Oy + Uy * (s0 + suS) + Vy * (t0 + suT), Oz + Uz * (s0 + suS) + Vz * (t0 + suT));
      fr.uGlyph = lineGlyph(cam.sx - ax0, cam.sy - ay0);
      cam.project(Ox + Ux * (s0 + svS) + Vx * (t0 + svT), Oy + Uy * (s0 + svS) + Vy * (t0 + svT), Oz + Uz * (s0 + svS) + Vz * (t0 + svT));
      fr.vGlyph = lineGlyph(cam.sx - ax0, cam.sy - ay0);
      fr.face = fi; fr.ny = ny;
      const tag = F[k + 21] || this.tag;
      cv.curTag = tag;
      const wk = m.wash ?? 0.12, dith = m.dither ?? 0.7, ramp = m.ramp;
      const pn = Nx * Ox + Ny * Oy + Nz * Oz;
      const planeDistance = pn - (Nx * cam.ex + Ny * cam.ey + Nz * cam.ez);
      // Convex edges in face coordinates. The repeated third corner of a triangle has a zero edge.
      const u0 = F[k + 12], v0 = F[k + 13], u1 = F[k + 14], v1 = F[k + 15];
      const u2 = F[k + 16], v2 = F[k + 17], u3 = F[k + 18], v3 = F[k + 19];
      const du01 = u1 - u0, dv01 = v1 - v0, du12 = u2 - u1, dv12 = v2 - v1;
      const du23 = u3 - u2, dv23 = v3 - v2, du30 = u0 - u3, dv30 = v0 - v3;
      for (let r = ra; r <= rb; r++) {
        const y = rowY[r], rowX = ux * y, rowZ = uz * y, rowUp = uy * y;
        for (let c = ca; c <= cb; c++) {
          const a = colA[c], b = colB[c];
          // Pixel centres are already in bounds; keep Camera.ray's operation order.
          const dx = cam.dx = rx * a + rowX + fx * b;
          const dy = cam.dy = ry * a + rowUp + fy * b;
          const dz = cam.dz = rz * a + rowZ + fz * b;
          const den = Nx * dx + Ny * dy + Nz * dz;
          if (den > -1e-9 && den < 1e-9) continue;
          const tq = planeDistance / den;
          if (tq <= 0.05) continue;
          const i = r * cols + c;
          if (tq >= Z[i]) continue;
          const px = cam.ex + dx * tq, py = cam.ey + dy * tq, pz = cam.ez + dz * tq;
          const wx = px - Ox, wy = py - Oy, wz = pz - Oz;
          const u = wx * Ux + wy * Uy + wz * Uz, v = wx * Vx + wy * Vy + wz * Vz;
          if (du01 * (v - v0) - dv01 * (u - u0) < -1e-6
            || du12 * (v - v1) - dv12 * (u - u1) < -1e-6
            || du23 * (v - v2) - dv23 * (u - u2) < -1e-6
            || du30 * (v - v3) - dv30 * (u - u3) < -1e-6) continue;
          let R = baseR, G = baseG, B = baseB;
          for (let q = 0; q < ns; q++) {
            const d = lights!.d, b = SEL[q] * 7;
            const ldx = d[b] - px, ldy = d[b + 1] - py, ldz = d[b + 2] - pz;
            const dd = Math.sqrt(ldx * ldx + ldy * ldy + ldz * ldz) + 1e-3;
            const fall = 1 - dd / d[b + 6];
            if (fall <= 0) continue;
            const lam = Math.max(0.15, (ldx * nx + ldy * ny + ldz * nz) / dd);
            const w = fall * fall * lam;
            R += al[0] * d[b + 3] * w; G += al[1] * d[b + 4] * w; B += al[2] * d[b + 5] * w;
          }
          let gk = gain;
          if (wv) gk *= 1 + wv[0] * Math.sin(wph + (px * 0.8 + pz * 0.6) * wk2);
          R = (R + spec) * gk; G = (G + spec) * gk; B = (B + spec * 0.9) * gk;
          cv.tone(R, G, B, exp);
          const tu = ta0 + ta1 * u + ta2 * v, tv = tb0 + tb1 * u + tb2 * v;
          fr.u = tu; fr.v = tv; fr.x = px; fr.y = py; fr.z = pz; fr.depth = tq; fr.cpm = cpmK / tq; fr.c = c; fr.r = r;
          fr.R = R; fr.G = G; fr.B = B; fr.lum = cv.tl;
          fr.oR = cv.tr; fr.oG = cv.tg; fr.oB = cv.tb; fr.wash = wk; fr.discard = false;
          const iu = Math.floor(tu * 1.7), iv = Math.floor(tv * 1.3);
          const sh = shim ? Math.floor((tt * shim) / this.loop + ihash(iu, iv, 13)) % shim : 0;
          fr.glyph = rampGlyph(ramp, cv.tl, (ihash(iu, iv, seed * 977 + sh * 7919) - 0.5) * dith);
          if (m.shade) { m.shade(fr, cv); if (fr.discard) continue; }
          Z[i] = tq; TG[i] = tag;
          gl[i] = fr.glyph;
          const j = i * 3;
          ink[j] = fr.oR > 1 ? 1 : fr.oR < 0 ? 0 : fr.oR; ink[j + 1] = fr.oG > 1 ? 1 : fr.oG < 0 ? 0 : fr.oG; ink[j + 2] = fr.oB > 1 ? 1 : fr.oB < 0 ? 0 : fr.oB;
          if (fr.wash > 0) cv.washSet(i, fr.oR * fr.wash, fr.oG * fr.wash, fr.oB * fr.wash);
        }
      }
    }
  }
}

// ---- generic solids (towers, spheres, twisted extrusions) ------------------------------------------------

/**
 * Extrude a horizontal profile along y with per-level scale and twist: `plan(k)` gives the k-th of `n` plan
 * points (x, z around 0, turning from +z towards +x like (sin a, cos a)), `levels` heights with `scale(y)` and `twist(y)` (radians). Builds side faces only
 * (add caps yourself). Good for twisted and tapering towers (Shanghai Tower, Canton Tower).
 */
export function extrude(mesh: Mesh, cx: number, cz: number, n: number, plan: (k: number, out: number[]) => void, ys: number[], scale: (y: number) => number, twist: (y: number) => number, mat: Material | ((y: number, k: number) => Material)) {
  const p = [0, 0];
  const ring = (y: number, k: number) => {
    plan(k % n, p);
    const s = scale(y), a = twist(y), c = Math.cos(a), sn = Math.sin(a);
    return [cx + (p[0] * c + p[1] * sn) * s, y, cz + (-p[0] * sn + p[1] * c) * s];
  };
  for (let l = 0; l + 1 < ys.length; l++) {
    for (let k = 0; k < n; k++) {
      const a = ring(ys[l], k), b = ring(ys[l], k + 1), C = ring(ys[l + 1], k + 1), D = ring(ys[l + 1], k);
      const m = typeof mat === 'function' ? mat((ys[l] + ys[l + 1]) / 2, k) : mat;
      // plan points turn like angle a -> (x, z) = (sin a, cos a) (from +z towards +x): outward faces need b before a
      mesh.quad(b, a, D, C, m);
    }
  }
}

/** A sphere of quads (lat-long), centre and radius, `seg` around and `seg/2` from pole to pole. */
export function sphere(mesh: Mesh, cx: number, cy: number, cz: number, R: number, seg: number, mat: Material) {
  const rows = Math.max(3, seg >> 1);
  const P = (i: number, j: number) => {
    const th = (Math.PI * j) / rows - Math.PI / 2, ph = (2 * Math.PI * i) / seg;
    return [cx + R * Math.cos(th) * Math.sin(ph), cy + R * Math.sin(th), cz + R * Math.cos(th) * Math.cos(ph)];
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
    if (j === 0) mesh.quad(a, d, c, null, mat);
    else if (j === rows - 1) mesh.quad(b, a, c, null, mat);
    else mesh.quad(b, a, d, c, mat);
  }
}

/** A cylinder or cone frustum along y: radii r0 at y0 and r1 at y1, `seg` sides, optional top cap. */
export function cylinder(mesh: Mesh, cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, seg: number, mat: Material, cap: Material | null = null) {
  for (let i = 0; i < seg; i++) {
    const a0 = (2 * Math.PI * i) / seg, a1 = (2 * Math.PI * (i + 1)) / seg;
    const p0 = [cx + Math.sin(a0) * r0, y0, cz + Math.cos(a0) * r0], p1 = [cx + Math.sin(a1) * r0, y0, cz + Math.cos(a1) * r0];
    const p2 = [cx + Math.sin(a1) * r1, y1, cz + Math.cos(a1) * r1], p3 = [cx + Math.sin(a0) * r1, y1, cz + Math.cos(a0) * r1];
    mesh.quad(p1, p0, p3, p2, mat);
    if (cap && r1 > 0) mesh.quad([cx, y1, cz], p2, p3, null, cap);
  }
}

/** A tube between two points (legs, masts, columns at any angle), `seg` sides. */
export function tube(mesh: Mesh, a: number[], b: number[], ra: number, rb: number, seg: number, mat: Material) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  const ax = dx / l, ay = dy / l, az = dz / l;
  // a perpendicular: p = normalize(h x a) with h the axis least aligned with a
  const hx = Math.abs(ay) < 0.9 ? 0 : 1, hy = Math.abs(ay) < 0.9 ? 1 : 0;
  let px = hy * az, py = -hx * az, pz = hx * ay - hy * ax;
  const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
  const qx = ay * pz - az * py, qy = az * px - ax * pz, qz = ax * py - ay * px;
  for (let i = 0; i < seg; i++) {
    const t0 = (2 * Math.PI * i) / seg, t1 = (2 * Math.PI * (i + 1)) / seg;
    const o = (r: number, t: number, p: number[]) => [p[0] + (px * Math.cos(t) + qx * Math.sin(t)) * r, p[1] + (py * Math.cos(t) + qy * Math.sin(t)) * r, p[2] + (pz * Math.cos(t) + qz * Math.sin(t)) * r];
    mesh.quad(o(ra, t0, a), o(ra, t1, a), o(rb, t1, b), o(rb, t0, b), mat, 0);
  }
}

// ---- material helpers -------------------------------------------------------------------------------------

/** A plain material. */
export const mat = (albedo: number[], ramp: Ramp = RAMP.generic, o: Partial<Material> = {}): Material => ({ albedo, ramp, ...o });

/**
 * Lit windows in a grid on a face (night facades, towers): cells of `w` x `h` metres; a hashed share `on` of
 * them glow with `col` when it is dark (f.lights). Returns true when this cell is a lit window (glyph set).
 */
export function windowGrid(f: Frag, w: number, h: number, on: number, col: number[], sill = 0.35, k = 1): boolean {
  if (f.lights < 0.05) return false;
  // too small to resolve windows: an even glow of the share that is lit, flickering slowly cell by cell
  if (w * f.cpm < 1.6 || h * f.cpm * 1.5 < 1.6) {
    // read as floors: every other row, in lit runs a few cells long, keyed to the floor (stable as it moves)
    const fl = Math.floor(f.v / h);
    if ((fl & 1) === 1 && h * f.cpm * 1.5 > 0.7) return false;
    const hs = ihash(Math.floor(f.u / (w * 4)), fl, f.face * 7 + f.seed);
    if (hs > on * Math.min(1, f.lights * 1.4)) return false;
    const b = k * (0.45 + 0.35 * ihash(Math.floor(f.u * f.cpm), fl, 3));
    f.oR = Math.min(1, col[0] * b); f.oG = Math.min(1, col[1] * b); f.oB = Math.min(1, col[2] * b);
    f.glyph = b > 0.6 ? GL.eq : GL.dash; f.wash = 0.5;
    return true;
  }
  const iu = Math.floor(f.u / w), iv = Math.floor(f.v / h);
  const fu = f.u / w - iu, fv = f.v / h - iv;
  if (fv < sill || fu < 0.15 || fu > 0.85) return false;
  const hs = ihash(iu, iv, f.face * 7 + f.seed);
  if (hs > on) return false;
  // windows switch on one by one as it gets dark and some go off again: slow, hashed, periodic
  const thr = 0.15 + 0.7 * ihash(iu, iv, 99 + f.face);
  if (f.lights < thr) return false;
  const warm = 0.7 + 0.3 * ihash(iv, iu, 3);
  const b = k * (0.55 + 0.45 * ihash(iu * 3, iv, 5));
  f.oR = Math.min(1, col[0] * b * warm); f.oG = Math.min(1, col[1] * b * warm); f.oB = Math.min(1, col[2] * b);
  f.glyph = b > 0.75 ? GL.hash : b > 0.6 ? GL.eq : GL.colon;
  f.wash = 0.5;
  return true;
}

/**
 * LED facade show: an emissive band pattern that runs up (or down) a tower and changes colour, on top of a base
 * material look. `cols` are the show colours (cycled), `bands` the number of bands over `height` metres, `speed`
 * whole passes per loop (integer keeps the loop), `L` the loop. Strength follows f.lights (on at night).
 */
export function ledShow(base: Material, cols: number[][], height: number, bands: number, speed: number, L: number, k = 1): Material {
  const sub = base.shade;
  return {
    ...base,
    shade: (f, cv) => {
      if (sub) sub(f, cv);
      const on = f.lights;
      if (on < 0.05) return;
      const ph = f.tt / L * speed;
      const q = f.y / height * bands - ph * bands;
      const band = q - Math.floor(q);
      // the colour index shifts by cols.length * speed per loop: a whole number of colour cycles, so the loop closes
      const ci = Math.floor((f.y / height - ph) * cols.length + 300 * cols.length) % cols.length;
      const c = cols[ci];
      const w = Math.max(0, 1 - Math.abs(band - 0.5) * 3.2);
      const e = on * k * (0.18 + 0.82 * w * w);
      if (e < 0.05) return;
      f.oR = Math.min(1, f.oR * (1 - e * 0.5) + c[0] * e); f.oG = Math.min(1, f.oG * (1 - e * 0.5) + c[1] * e); f.oB = Math.min(1, f.oB * (1 - e * 0.5) + c[2] * e);
      // the band's own letters (not in any ramp), so it reads as light moving over the surface
      if (w > 0.75) f.glyph = GL.hash; else if (w > 0.45) f.glyph = GL.plus;
      f.wash = Math.max(f.wash, 0.35 * e);
    },
  };
}
