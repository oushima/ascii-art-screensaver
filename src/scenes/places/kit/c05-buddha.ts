// Original scene for this project (not derived from any other work).
//
// Places kit addition (c05): carved figures for cave temples and cliff niches.
//
// - `Carving`: a small solid made of analytic primitives (ellipsoids, boxes and flat plates with an outline) in
//   a local frame standing against a rock face: x along the face (the viewer's right when facing it), y up, z out
//   of the face towards the viewer. Every cell in its screen bounds casts the camera ray (cam.ray, so depth is the
//   ray parameter in both projections) against every primitive whose screen box covers the cell and keeps the
//   nearest exact hit: no stepping, smooth normals, exact z for the shared depth buffer. Lit like Mesh faces
//   (key, sky ambient, rim, the scene's point Lights, so lamp-lit figures read at night), toned through the
//   canvas, a stone ramp with dither keyed to figure-local coordinates at the cell scale (never the screen cell),
//   a staggered shimmer against burn-in, contour line glyphs where the surface turns away (carved crispness),
//   and per-part carved detail (face, snail-shell curls, robe folds, halo rings, flame mandorla with small
//   seated figures, lotus petals) that falls back to plain shading when it cannot resolve.
// - Builders: `seatedBuddha` (cross-legged figure on a lotus throne; shoulder width, head, ears, robe, hands,
//   halo and mandorla are parameters so three sites stay distinct), `standingFigure` (disciple, bodhisattva,
//   heavenly king or guardian), `smallSeated` (a tiny niche figure).
// - `apsara`: a flying celestial with long trailing ribbons drawn as world-space strokes (pure function of time).
// - `birds`: a flock like cast.ts `flock` whose every motion closes the loop (the kit's bobs with a non-integer
//   harmonic and jumps at the seam).
// - `CARVE_RAMP` (symbols only) and `Carving.pores` (share of grain cells left empty, moving with the shimmer).
// - `nicheTex`: an object-anchored texture of rows of tiny arched niches with seated figures (thousand-Buddha
//   walls), for use inside a Material.shade.
// Usage: const fig = new Carving(); seatedBuddha(fig, {...}); fig.place(x, y, z, yaw); fig.draw(cv, cam, s, tt, L, lights)
import { Canvas, GL, RAMP, Ramp, lineGlyph, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { Frag, Lights } from './mesh.js';
import { TAU, clamp01, fract, ihash } from './core.js';
import { line } from './draw.js';

/** Primitive kinds. */
const ELL = 0, BOX = 1, PLATE = 2;
/** Carved detail parts. */
export const PART = { plain: 0, face: 1, curls: 2, robe: 3, halo: 4, mandorla: 5, lotus: 6, lap: 7, crown: 8, armour: 9, skin: 10 } as const;
/** Plate outlines. */
export const SHAPE = { ellipse: 0, flame: 1 } as const;

/** Carved stone, lightest to heaviest: symbols only (letters in a big plain figure spell things). */
export const CARVE_RAMP = Uint8Array.from([...".,:;-=+*%#@"].map((ch) => ch.charCodeAt(0) - 32));

export interface StoneMat { albedo: number[]; ramp: Ramp; wash?: number; emit?: number[] }
const NP = 16; // floats per primitive

export class Carving {
  private p: Float32Array = new Float32Array(NP * 64);
  n = 0;
  mats: StoneMat[] = [];
  tag = 7;
  /** Burn-in shimmer: re-picks per loop (whole number). */
  shimmer = 24;
  /** Share of grain cells left empty (pitted stone; they move with the shimmer), 0..0.3. */
  pores = 0;
  /** Light gain. */
  gain = 1;
  // placement
  ox = 0; oy = 0; oz = 0; yaw = 0;
  Rx = 1; Rz = 0; Nx = 0; Nz = 1;
  private sb = new Float32Array(64 * 4);
  private sel = new Int32Array(64);
  private lsel = new Int32Array(64);

  constructor() { this.mats.push({ albedo: [0.6, 0.55, 0.48], ramp: CARVE_RAMP }); }
  addMat(m: StoneMat) { this.mats.push(m); return this.mats.length - 1; }

  private push(kind: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, mat: number, part: number, a = 0, b = 0) {
    if ((this.n + 1) * NP > this.p.length) { const g = new Float32Array(this.p.length * 2); g.set(this.p); this.p = g; this.sb = new Float32Array(this.p.length / NP * 4); this.sel = new Int32Array(this.p.length / NP); }
    const k = this.n++ * NP, P = this.p;
    P[k] = kind; P[k + 1] = cx; P[k + 2] = cy; P[k + 3] = cz; P[k + 4] = rx; P[k + 5] = ry; P[k + 6] = rz; P[k + 7] = mat; P[k + 8] = part; P[k + 9] = a; P[k + 10] = b;
  }
  /** Ellipsoid centred at (cx, cy, cz) with radii. `a` = clip: drop the part below y < cy + a * ry (0 = none, use -1..1). */
  ell(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, mat = 0, part: number = PART.plain, clipLow = -2) { this.push(ELL, cx, cy, cz, rx, ry, rz, mat, part, clipLow); }
  /** Axis-aligned box from its centre and half sizes. */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, mat = 0, part: number = PART.plain) { this.push(BOX, cx, cy, cz, hx, hy, hz, mat, part); }
  /** A flat plate facing +z at depth cz with an outline (ellipse or pointed flame) of half sizes rx, ry. */
  plate(cx: number, cy: number, cz: number, rx: number, ry: number, mat = 0, part: number = PART.plain, shape: number = SHAPE.ellipse) { this.push(PLATE, cx, cy, cz, rx, ry, 0, mat, part, shape); }

  /** Stand the carving at a world point, facing compass yaw (radians; 0 faces +z). */
  place(x: number, y: number, z: number, yaw: number) {
    this.ox = x; this.oy = y; this.oz = z; this.yaw = yaw;
    this.Nx = Math.sin(yaw); this.Nz = Math.cos(yaw); this.Rx = -Math.cos(yaw); this.Rz = Math.sin(yaw);
  }
  /** World point of a local point (for lamps and incense placed relative to the figure). */
  world(x: number, y: number, z: number, out: number[]) { out[0] = this.ox + this.Rx * x + this.Nx * z; out[1] = this.oy + y; out[2] = this.oz + this.Rz * x + this.Nz * z; return out; }

  draw(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, lights?: Lights | null) {
    const P = this.p, n = this.n, SB = this.sb;
    const { cols, rows } = cv;
    const Rx = this.Rx, Rz = this.Rz, Nx = this.Nx, Nz = this.Nz, ox = this.ox, oy = this.oy, oz = this.oz;
    // screen box of every primitive (its 8 bounding corners), and of the whole carving
    let C0 = 1e9, C1 = -1e9, R0 = 1e9, R1 = -1e9;
    for (let i = 0; i < n; i++) {
      const k = i * NP, kind = P[k];
      const cx = P[k + 1], cy = P[k + 2], cz = P[k + 3], rx = P[k + 4], ry = P[k + 5], rz = kind === PLATE ? 0.01 : P[k + 6];
      let c0 = 1e9, c1 = -1e9, r0 = 1e9, r1 = -1e9, ok = 0;
      for (let q = 0; q < 8; q++) {
        const x = cx + (q & 1 ? rx : -rx), y = cy + (q & 2 ? ry : -ry), z = cz + (q & 4 ? rz : -rz);
        if (!cam.project(ox + Rx * x + Nx * z, oy + y, oz + Rz * x + Nz * z)) continue;
        ok++;
        if (cam.sx < c0) c0 = cam.sx; if (cam.sx > c1) c1 = cam.sx; if (cam.sy < r0) r0 = cam.sy; if (cam.sy > r1) r1 = cam.sy;
      }
      if (ok < 8) { if (ok === 0) { SB[i * 4] = 1; SB[i * 4 + 1] = 0; continue; } c0 = -2; c1 = cols + 2; r0 = -2; r1 = rows + 2; }
      SB[i * 4] = c0 - 1; SB[i * 4 + 1] = c1 + 1; SB[i * 4 + 2] = r0 - 1; SB[i * 4 + 3] = r1 + 1;
      if (c0 < C0) C0 = c0; if (c1 > C1) C1 = c1; if (r0 < R0) R0 = r0; if (r1 > R1) R1 = r1;
    }
    const ca = Math.max(0, Math.floor(C0 - 1)), cb = Math.min(cols - 1, Math.ceil(C1 + 1));
    const ra = Math.max(0, Math.floor(R0 - 1)), rb = Math.min(rows - 1, Math.ceil(R1 + 1));
    if (ca > cb || ra > rb) return;
    // eye in local coordinates
    const ex = cam.ex - ox, ey = cam.ey - oy, ez = cam.ez - oz;
    const elx = ex * Rx + ez * Rz, ely = ey, elz = ex * Nx + ez * Nz;
    const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
    const K = s.key, A = s.amb, Rm = s.rim, exp = s.exposure;
    // camera basis in local coordinates for contour glyph directions
    const crx = cam.rx * Rx + cam.rz * Rz, cry = cam.ry, crz = cam.rx * Nx + cam.rz * Nz;
    const cux = cam.ux * Rx + cam.uz * Rz, cuy = cam.uy, cuz = cam.ux * Nx + cam.uz * Nz;
    const cpmK = cam.f / 12;
    // lights near the carving
    let nl = 0;
    if (lights) for (let li = 0; li < lights.n && nl < 64; li++) this.lsel[nl++] = li;
    const Z = cv.z, TG = cv.tag, gl = cv.g.glyph, ink = cv.g.ink;
    const tag = this.tag, shim = this.shimmer, gain = this.gain;
    const sel = this.sel;
    for (let r = ra; r <= rb; r++) {
      // primitives touching this row
      let ns = 0;
      for (let i = 0; i < n; i++) if (SB[i * 4] <= SB[i * 4 + 1] && r >= SB[i * 4 + 2] && r <= SB[i * 4 + 3]) sel[ns++] = i;
      if (!ns) continue;
      for (let c = ca; c <= cb; c++) {
        const ci = r * cols + c;
        cam.ray(c, r);
        const dlx = cam.dx * Rx + cam.dz * Rz, dly = cam.dy, dlz = cam.dx * Nx + cam.dz * Nz;
        let best = Z[ci], bi = -1, hx = 0, hy = 0, hz = 0, nx = 0, ny = 0, nz = 0;
        for (let q = 0; q < ns; q++) {
          const i = sel[q], k = i * NP;
          if (c < SB[i * 4] || c > SB[i * 4 + 1]) continue;
          const kind = P[k], cx = P[k + 1], cy = P[k + 2], cz = P[k + 3], rx = P[k + 4], ry = P[k + 5], rz = P[k + 6];
          if (kind === ELL) {
            const oxp = (elx - cx) / rx, oyp = (ely - cy) / ry, ozp = (elz - cz) / rz;
            const dx = dlx / rx, dy = dly / ry, dz = dlz / rz;
            const a = dx * dx + dy * dy + dz * dz, b = oxp * dx + oyp * dy + ozp * dz, cc = oxp * oxp + oyp * oyp + ozp * ozp - 1;
            const disc = b * b - a * cc;
            if (disc <= 0) continue;
            const sq = Math.sqrt(disc);
            let t = (-b - sq) / a;
            const clip = P[k + 9];
            if (clip > -1.5 && oyp + dy * t < clip) continue; // cut away below the clip plane
            if (t <= 0.05 || t >= best) continue;
            best = t; bi = i;
            const px = oxp + dx * t, py = oyp + dy * t, pz = ozp + dz * t;
            nx = px / rx; ny = py / ry; nz = pz / rz;
            hx = elx + dlx * t; hy = ely + dly * t; hz = elz + dlz * t;
          } else if (kind === BOX) {
            let t0 = -1e9, t1 = 1e9, ax = 0, sgn = 0;
            // slabs
            for (let a = 0; a < 3; a++) {
              const o = a === 0 ? elx - cx : a === 1 ? ely - cy : elz - cz, d = a === 0 ? dlx : a === 1 ? dly : dlz, h = a === 0 ? rx : a === 1 ? ry : rz;
              if (Math.abs(d) < 1e-9) { if (o < -h || o > h) { t0 = 1e9; break; } continue; }
              let ta = (-h - o) / d, tb = (h - o) / d, sg = -1;
              if (ta > tb) { const w = ta; ta = tb; tb = w; sg = 1; }
              if (ta > t0) { t0 = ta; ax = a; sgn = sg; }
              if (tb < t1) t1 = tb;
            }
            if (t0 > t1 || t0 <= 0.05 || t0 >= best) continue;
            best = t0; bi = i;
            nx = ax === 0 ? sgn : 0; ny = ax === 1 ? sgn : 0; nz = ax === 2 ? sgn : 0;
            hx = elx + dlx * t0; hy = ely + dly * t0; hz = elz + dlz * t0;
          } else {
            if (Math.abs(dlz) < 1e-9) continue;
            const t = (cz - elz) / dlz;
            if (t <= 0.05 || t >= best) continue;
            const x = elx + dlx * t - cx, y = ely + dly * t - cy;
            const u = x / rx, v = y / ry;
            if (P[k + 9] === SHAPE.flame) {
              if (v < -1 || v > 1) continue;
              const w = v <= 0 ? Math.sqrt(1 - v * v) : Math.pow(1 - v, 0.75) * (1 + 0.35 * v * (1 - v) * 2);
              if (Math.abs(u) > w) continue;
            } else if (u * u + v * v > 1) continue;
            best = t; bi = i;
            nx = 0; ny = 0; nz = elz > cz ? 1 : -1;
            hx = x + cx; hy = y + cy; hz = cz;
          }
        }
        if (bi < 0) continue;
        const k = bi * NP;
        const m = this.mats[P[k + 7]];
        const part = P[k + 8];
        // normal to world
        let wx = nx * Rx + nz * Nx, wy = ny, wz = nx * Rz + nz * Nz;
        const wl = Math.hypot(wx, wy, wz) || 1; wx /= wl; wy /= wl; wz /= wl;
        const lnx = nx / wl, lny = ny / wl, lnz = nz / wl; // local unit normal
        // view facing
        const vx = elx - hx, vy = ely - hy, vz = elz - hz, vl = Math.hypot(vx, vy, vz) || 1;
        const facing = (lnx * vx + lny * vy + lnz * vz) / vl;
        // A raking fill preserves carved relief when the ambient light is flat or the sun is behind the cliff.
        const dif = Math.max(0, wx * kx + wy * ky + wz * kz);
        const relief = Math.max(0, -0.52 * lnx + 0.45 * lny + 0.72 * lnz) * (0.32 - 0.17 * Math.min(1, dif));
        const rim = Math.pow(1 - Math.max(0, facing), 3) * Math.max(0, -(wx * kx + wz * kz)) * 0.8;
        const amb = 0.55 + 0.45 * wy;
        // cavity: darker towards the rock face behind (z near 0) and in the folds below the chin
        const occ = 0.55 + 0.45 * clamp01(hz / 3.5);
        const al = m.albedo;
        let R = al[0] * (K[0] * dif + A[0] * amb * occ + relief) + Rm[0] * rim * al[0];
        let G = al[1] * (K[1] * dif + A[1] * amb * occ + relief) + Rm[1] * rim * al[1];
        let B = al[2] * (K[2] * dif + A[2] * amb * occ + relief) + Rm[2] * rim * al[2];
        if (m.emit) { R += m.emit[0]; G += m.emit[1]; B += m.emit[2]; }
        if (nl) {
          const wpx = ox + Rx * hx + Nx * hz, wpy = oy + hy, wpz = oz + Rz * hx + Nz * hz;
          const d = lights!.d;
          for (let q = 0; q < nl; q++) {
            const b = this.lsel[q] * 7;
            const ldx = d[b] - wpx, ldy = d[b + 1] - wpy, ldz = d[b + 2] - wpz;
            const dd = Math.sqrt(ldx * ldx + ldy * ldy + ldz * ldz) + 1e-3;
            const fall = 1 - dd / d[b + 6];
            if (fall <= 0) continue;
            const lam = Math.max(0.12, (ldx * wx + ldy * wy + ldz * wz) / dd);
            const w = fall * fall * lam;
            R += al[0] * d[b + 3] * w; G += al[1] * d[b + 4] * w; B += al[2] * d[b + 5] * w;
          }
        }
        // carved detail darkens grooves (computed below), so start from the full value
        const cpm = cpmK / best;
        const cx = P[k + 1], cy = P[k + 2], rx = P[k + 4], ry = P[k + 5];
        const u = (hx - cx) / rx, v = (hy - cy) / ry;
        let groove = 0, glyph = -1;
        const resX = rx * cpm; // half width in columns
        switch (part) {
          case PART.face: {
            if (resX >= 2.2 && lnz > 0.15) {
              const au = Math.abs(u);
              if (resX >= 3.5 && v > 0.2 && v < 0.34 && au > 0.1 && au < 0.62 && Math.abs(v - 0.3 + 0.25 * (au - 0.36) * (au - 0.36)) < 0.07) { groove = 0.45; glyph = GL.tilde; } // brows
              else if (v > 0.03 && v < 0.16 && au > 0.12 && au < 0.5) { groove = 0.6; glyph = au < 0.3 ? GL.dash : u < 0 ? GL.back : GL.slash; } // lowered eyelids
              else if (au < 0.07 && v < 0.0 && v > -0.34 && resX >= 3) { groove = 0.15; glyph = GL.pipe; } // nose ridge
              else if (au < 0.2 && v <= -0.34 && v > -0.44) { groove = 0.35; glyph = au < 0.08 ? GL.caret : GL.under; } // nostrils
              else if (au < 0.24 && v < -0.52 && v > -0.62) { groove = 0.5; glyph = au < 0.1 ? GL.dash : GL.tilde; } // closed lips
              else if (resX >= 4 && au < 0.06 && v > 0.36 && v < 0.46) { groove = -0.3; glyph = GL.o; } // urna
            }
            break;
          }
          case PART.curls: {
            if (resX >= 1.2) {
              const a = Math.floor((u + 1) * rx / 0.45), b = Math.floor((v + 1) * ry / 0.45);
              const fu = fract((u + 1) * rx / 0.45), fv = fract((v + 1) * ry / 0.45);
              const dd = (fu - 0.5) * (fu - 0.5) + (fv - 0.5) * (fv - 0.5);
              if (0.45 * cpm >= 1.4) { if (dd > 0.16) { groove = 0.4; } glyph = dd < 0.06 ? GL.at : dd < 0.16 ? GL.o : -1; }
              else { glyph = ihash(a, b, 3) < 0.5 ? GL.o : GL.at; }
            }
            break;
          }
          case PART.robe: {
            // fold lines: drapes that hang in U curves across the chest and arcs over the lap
            const fu = (v + 0.7 * u * u) * ry / 1.1;
            if (1.1 * cpm >= 2.5 && fract(fu) < 0.12) { groove = 0.25; glyph = Math.abs(u) < 0.3 ? GL.under : u < 0 ? GL.back : GL.slash; }
            break;
          }
          case PART.lap: {
            const rr = Math.hypot(u, (v + 1) * 0.7) * rx / 0.5;
            if (0.5 * cpm >= 1.6 && fract(rr) < 0.2) { groove = 0.35; glyph = Math.abs(u) < 0.35 ? GL.dash : u < 0 ? GL.slash : GL.back; }
            break;
          }
          case PART.halo: {
            const rr = Math.hypot(u, v);
            const ring = rr * Math.max(rx, ry);
            if (0.6 * cpm >= 1.5) {
              const fr = fract(ring / 0.6);
              if (fr < 0.2) { groove = 0.3; glyph = GL.o; }
              else if (rr > 0.55 && rr < 0.85) { // a band of petals or flames
                const ang = Math.atan2(v, u) / TAU * Math.round(Math.max(rx, ry) * 5);
                if (fract(ang) < 0.3) { groove = 0.25; glyph = lineGlyph(-v, -u); }
              }
            }
            break;
          }
          case PART.mandorla: {
            // the outer band: flames licking upward; inside: rows of tiny seated figures in arched niches
            const X = (hx - cx), Y = (hy - cy);
            if (0.9 * cpm >= 1.5) {
              const edge = Math.abs(u) > 0.78 || v > 0.72;
              if (edge) {
                const fl = fract(Y / 0.9 + 0.5 * Math.sin(X * 2.2));
                if (fl < 0.35) { groove = 0.3; glyph = X < 0 ? GL.slash : GL.back; } else if (fl > 0.8) glyph = GL.caret;
              } else {
                // rows of small seated figures in shallow niches (no grid lines: a grid reads as windows)
                const row = Math.floor(Y / 1.9), gu = fract(X / 1.6 + (row & 1) * 0.5), gv = fract(Y / 1.9);
                const bu = (gu - 0.5) / 0.26, bv = (gv - 0.36) / 0.24, hu = (gu - 0.5) / 0.12, hv = (gv - 0.72) / 0.12;
                if (bu * bu + bv * bv < 1) groove = -0.05;
                else if (hu * hu + hv * hv < 1) groove = -0.15;
                else groove = 0.2;
              }
            } else if (ihash(Math.floor(X * cpm), Math.floor(Y * cpm * 1.5), 21) < 0.3) groove = 0.25;
            break;
          }
          case PART.lotus: {
            const pu = (u + 1) * rx / 1.2;
            if (1.2 * cpm >= 1.6) {
              const fu = fract(pu + (v > 0 ? 0.5 : 0));
              const arc = Math.abs(fu - 0.5) * 2;
              if (arc > 0.75) { groove = 0.4; glyph = fu < 0.5 ? GL.lpar : GL.rpar; }
              else if (Math.abs(v) < 0.08) { groove = 0.3; glyph = GL.under; }
            }
            break;
          }
          case PART.crown: {
            if (resX >= 1.5) { const a = fract((u + 1) * 3); if (a < 0.3) { glyph = GL.caret; groove = -0.15; } }
            break;
          }
          case PART.armour: {
            if (0.5 * cpm >= 1.5) { const a = fract(v * ry / 0.5); const b = fract(u * rx / 0.5 + (Math.floor(v * ry / 0.5) & 1) * 0.5); if (a < 0.2) { groove = 0.35; glyph = GL.under; } else if (b < 0.15) glyph = GL.pipe; }
            break;
          }
        }
        if (groove) { const g2 = 1 - groove; R *= g2; G *= g2; B *= g2; }
        R *= gain; G *= gain; B *= gain;
        cv.tone(R, G, B, exp);
        // stone grain keyed to figure-local coordinates at the cell scale, with a staggered shimmer
        const iu = Math.floor(hx * cpm), iv = Math.floor(hy * cpm * 1.5);
        const sh = shim ? Math.floor((tt * shim) / L + ihash(iu, iv, 13)) % shim : 0;
        if (glyph >= 0 && ((sh + iu + iv) & 1)) {
          // carved line details trade places with a lighter twin as the grain shimmers (no frozen edge)
          glyph = glyph === GL.pipe ? GL.bang : glyph === GL.dash || glyph === GL.under ? GL.tilde : glyph === GL.slash || glyph === GL.back ? GL.colon : glyph === GL.caret ? GL.quote : glyph;
        }
        if (glyph < 0) {
          glyph = rampGlyph(m.ramp, cv.tl, (ihash(iu, iv, bi * 31 + sh * 7919) - 0.5) * 1.4);
          // shadowed stone keeps only part of its grain (dark reads as dark, not as a field of dots)
          if (ihash(iu, iv, 500 + sh) < this.pores + Math.max(0, 0.28 - cv.tl) * 2.2) glyph = 0;
          // the faintest grain swaps between its two lightest letters with the shimmer (dim stone never freezes)
          else if (glyph === m.ramp[0] || glyph === m.ramp[1]) glyph = m.ramp[(sh + iu + iv) & 1];
          // Bright stone still has grain when its ramp reaches the last glyph.
          else if (glyph === m.ramp[m.ramp.length - 1] && (sh + iu + iv) & 1) glyph = m.ramp[m.ramp.length - 2];
          if (facing < 0.32) {
            // the surface turns away: a contour line along the edge (perpendicular to the normal on screen)
            const sx = lnx * crx + lny * cry + lnz * crz, sy = -(lnx * cux + lny * cuy + lnz * cuz);
            glyph = lineGlyph(-sy, sx);
            // vertical and level contours alternate with a lighter twin as the grain shimmers (no frozen edge)
            if ((sh + iu + iv) & 1) glyph = glyph === GL.pipe ? GL.bang : glyph === GL.dash ? GL.tilde : glyph;
          }
        }
        Z[ci] = best; TG[ci] = tag;
        gl[ci] = glyph;
        const j = ci * 3;
        ink[j] = cv.tr; ink[j + 1] = cv.tg; ink[j + 2] = cv.tb;
        const wk = m.wash ?? 0.14;
        cv.washSet(ci, cv.tr * wk, cv.tg * wk, cv.tb * wk);
      }
    }
  }
}

// ---- builders --------------------------------------------------------------------------------------------------

export interface SeatedSpec {
  /** Seated height from the seat to the top of the ushnisha (m). */
  h: number;
  /** Centre along the face, seat height, distance of the back from the rock face (local z of the back). */
  x?: number; y?: number; z?: number;
  /** Shoulder half width as a share of h (Yungang broad 0.3, Longmen 0.25). */
  shoulders?: number;
  /** Head radius share of h (Longmen 0.13: 4 m head on 17 m), ear length share of head. */
  head?: number; ears?: number;
  /** Mudra: 'dhyana' (hands in the lap), 'abhaya' (right hand raised). */
  hands?: 'dhyana' | 'abhaya';
  /** Lotus throne height (m, 0 none), halo radius share of h (0 none), mandorla (pointed flame plate) share of h. */
  throne?: number; halo?: number; mandorla?: number;
  /** Materials (indices into the carving's mats): stone body, robe, halo, throne. */
  body?: number; robe?: number; haloMat?: number; throneMat?: number;
}

/** A seated Buddha in meditation, cross-legged on an optional lotus throne, with halo and flame mandorla. */
export function seatedBuddha(c: Carving, o: SeatedSpec) {
  const h = o.h, X = o.x ?? 0, Y0 = (o.y ?? 0) + (o.throne ?? 0), Zb = o.z ?? 0.6;
  const sw = (o.shoulders ?? 0.27) * h, hr = (o.head ?? 0.12) * h;
  const body = o.body ?? 0, robe = o.robe ?? body, haloM = o.haloMat ?? body, thr = o.throneMat ?? body;
  const depth = h * 0.42; // front of the knees
  // throne: a lotus drum with a wider base
  if ((o.throne ?? 0) > 0) {
    const th = o.throne!;
    c.box(X, (o.y ?? 0) + th * 0.18, Zb + depth * 0.45, sw * 1.65, th * 0.18, depth * 0.62, thr, PART.plain);
    c.ell(X, (o.y ?? 0) + th * 0.62, Zb + depth * 0.42, sw * 1.5, th * 0.45, depth * 0.6, thr, PART.lotus);
  }
  // mandorla and halo on the rock behind
  if ((o.mandorla ?? 0) > 0) c.plate(X, Y0 + h * 0.55, Zb - 0.35, sw * 2.1, h * (o.mandorla ?? 0.7), haloM, PART.mandorla, SHAPE.flame);
  const headY = Y0 + h - hr * 1.45;
  if ((o.halo ?? 0) > 0) c.plate(X, headY + hr * 0.1, Zb - 0.15, h * o.halo!, h * o.halo!, haloM, PART.halo);
  // crossed legs: a wide flat ellipsoid with the knees, the soles and the robe over the lap
  const legY = Y0 + h * 0.1;
  c.ell(X, legY, Zb + depth * 0.5, sw * 1.55, h * 0.13, depth * 0.5, robe, PART.lap);
  c.ell(X - sw * 1.05, legY + h * 0.02, Zb + depth * 0.7, sw * 0.5, h * 0.1, depth * 0.3, robe, PART.lap);
  c.ell(X + sw * 1.05, legY + h * 0.02, Zb + depth * 0.7, sw * 0.5, h * 0.1, depth * 0.3, robe, PART.lap);
  // torso, sloped shoulders and upper arms
  const torsoY = Y0 + h * 0.43;
  c.ell(X, torsoY, Zb + depth * 0.22, sw * 0.86, h * 0.27, depth * 0.27, robe, PART.robe);
  c.ell(X, Y0 + h * 0.57, Zb + depth * 0.2, sw * 0.84, h * 0.09, depth * 0.24, robe, PART.robe);
  for (const sx of [-1, 1]) {
    c.ell(X + sx * sw * 0.86, Y0 + h * 0.45, Zb + depth * 0.2, sw * 0.27, h * 0.17, depth * 0.24, robe, PART.robe);
    c.ell(X + sx * sw * 0.72, Y0 + h * 0.27, Zb + depth * 0.36, sw * 0.24, h * 0.1, depth * 0.26, robe, PART.robe);
  }
  // hands
  if ((o.hands ?? 'dhyana') === 'dhyana') c.ell(X, Y0 + h * 0.21, Zb + depth * 0.62, sw * 0.42, h * 0.05, depth * 0.14, body, PART.skin);
  else {
    c.ell(X - sw * 0.35, Y0 + h * 0.2, Zb + depth * 0.62, sw * 0.24, h * 0.05, depth * 0.13, body, PART.skin);
    c.ell(X + sw * 0.62, Y0 + h * 0.44, Zb + depth * 0.5, sw * 0.13, h * 0.08, depth * 0.08, body, PART.skin);
  }
  // neck, head, ushnisha, ears
  c.ell(X, Y0 + h * 0.7, Zb + depth * 0.17, hr * 0.52, hr * 0.55, hr * 0.55, body, PART.skin);
  c.ell(X, headY, Zb + depth * 0.18, hr * 0.86, hr * 1.12, hr * 0.92, body, PART.face);
  c.ell(X, headY + hr * 0.58, Zb + depth * 0.15, hr * 0.9, hr * 0.62, hr * 0.85, body, PART.curls, -0.15);
  c.ell(X, headY + hr * 1.12, Zb + depth * 0.13, hr * 0.5, hr * 0.42, hr * 0.5, body, PART.curls);
  const el = (o.ears ?? 1.05) * hr;
  for (const sx of [-1, 1]) c.ell(X + sx * hr * 0.88, headY - el * 0.22, Zb + depth * 0.14, hr * 0.17, el * 0.62, hr * 0.28, body, PART.skin);
}

export interface StandingSpec {
  h: number; x: number; y?: number; z?: number;
  kind: 'disciple' | 'bodhisattva' | 'king' | 'guardian';
  body?: number; robe?: number; haloMat?: number;
  /** Lean of the upper body towards +x (m), for figures turned to the centre. */
  lean?: number;
}

/** A standing attendant: disciple (shaven head, plain robe), bodhisattva (crown, scarves), king (armour), guardian (bare torso, raised fist). */
export function standingFigure(c: Carving, o: StandingSpec) {
  const h = o.h, X = o.x, Y = o.y ?? 0, Z = o.z ?? 0.8;
  const body = o.body ?? 0, robe = o.robe ?? body, lean = o.lean ?? 0;
  const wide = o.kind === 'guardian' || o.kind === 'king' ? 1.25 : 1;
  const hr = h * (o.kind === 'guardian' ? 0.075 : 0.085);
  const d = h * 0.14;
  // pedestal and feet
  c.box(X, Y + h * 0.03, Z + d * 0.8, h * 0.13 * wide, h * 0.03, d * 0.9, body, PART.plain);
  // legs / lower robe, torso, shoulders
  c.ell(X, Y + h * 0.3, Z + d * 0.6, h * 0.1 * wide, h * 0.28, d * 0.75, o.kind === 'king' ? robe : robe, o.kind === 'king' ? PART.armour : PART.robe);
  c.ell(X + lean * 0.5, Y + h * 0.62, Z + d * 0.62, h * 0.11 * wide, h * 0.17, d * 0.7, robe, o.kind === 'king' ? PART.armour : o.kind === 'guardian' ? PART.skin : PART.robe);
  for (const sx of [-1, 1]) c.ell(X + lean * 0.7 + sx * h * 0.12 * wide, Y + h * 0.66, Z + d * 0.6, h * 0.045 * wide, h * 0.15, d * 0.4, o.kind === 'guardian' ? body : robe, PART.robe);
  if (o.kind === 'guardian') c.ell(X + lean + h * 0.2, Y + h * 0.86, Z + d * 0.7, h * 0.05, h * 0.09, d * 0.35, body, PART.skin); // raised fist
  if (o.kind === 'bodhisattva') { // scarves hanging in loops at the knees and a jewelled necklace
    c.ell(X, Y + h * 0.42, Z + d * 1.15, h * 0.09, h * 0.03, d * 0.25, robe, PART.crown);
  }
  // head
  const hy = Y + h - hr * (o.kind === 'bodhisattva' ? 1.9 : 1.15);
  c.ell(X + lean, hy, Z + d * 0.62, hr * 0.85, hr * 1.1, hr * 0.9, body, PART.face);
  if (o.kind === 'bodhisattva') c.ell(X + lean, hy + hr * 1.25, Z + d * 0.55, hr * 0.75, hr * 0.6, hr * 0.6, body, PART.crown);
  if (o.kind === 'king') c.ell(X + lean, hy + hr * 0.75, Z + d * 0.55, hr * 0.95, hr * 0.55, hr * 0.8, robe, PART.armour, -0.1);
  if (o.haloMat !== undefined && o.kind !== 'guardian') c.plate(X + lean, hy, Z - 0.1, hr * 2.2, hr * 2.2, o.haloMat, PART.halo);
}

/** A tiny seated figure in a niche (a metre or two high): head, body, crossed legs. */
export function smallSeated(c: Carving, x: number, y: number, z: number, h: number, mat = 0) {
  c.ell(x, y + h * 0.15, z + h * 0.2, h * 0.38, h * 0.15, h * 0.2, mat, PART.plain);
  c.ell(x, y + h * 0.45, z + h * 0.15, h * 0.22, h * 0.25, h * 0.15, mat, PART.plain);
  c.ell(x, y + h * 0.85, z + h * 0.15, h * 0.12, h * 0.15, h * 0.12, mat, PART.plain);
}

// ---- flying apsaras -------------------------------------------------------------------------------------------

/**
 * A flying celestial (apsara): a slim body gliding along `dir` (unit x, z) through world point (x, y, z), size
 * `size` m (body length), with two long ribbons trailing in travelling waves. Colours: body, ribbon A, ribbon B;
 * `glow` 0..1 adds a soft wash along the ribbons (dusk and night). `ph` is a per-figure phase. Pure of time.
 */
export function apsara(cv: Canvas, cam: Camera, tt: number, L: number, x: number, y: number, z: number, dx: number, dz: number, size: number, body: number[], ribA: number[], ribB: number[], glow = 0, ph = 0) {
  if (!cam.project(x, y, z)) return;
  const ppm = cam.ppm;
  if (ppm * size < 0.8) { cv.putF(cam.sx, cam.sy, cam.sd - 0.1, GL.tilde, ribA[0], ribA[1], ribA[2]); return; }
  // body: horizontal, head forward and a little up, legs trailing up and back (the classic swimming pose)
  const hx = x + dx * size * 0.5, hz = z + dz * size * 0.5, hyy = y + size * 0.12;
  const tx = x - dx * size * 0.45, tz = z - dz * size * 0.45, ty = y + size * 0.25;
  const bob = Math.sin(TAU * 3 * tt / L + ph * 5) * size * 0.05;
  strokeW(cv, cam, hx, hyy + bob, hz, x, y + bob, z, body);
  strokeW(cv, cam, x, y + bob, z, tx, ty + bob, tz, body);
  strokeW(cv, cam, tx, ty + bob, tz, tx - dx * size * 0.25, ty + size * 0.18 + bob, tz - dz * size * 0.25, body);
  // arms: one reaching forward, one holding a flower up
  strokeW(cv, cam, x + dx * size * 0.3, y + bob, z + dz * size * 0.3, x + dx * size * 0.75, y + size * 0.2 + bob, z + dz * size * 0.75, body);
  if (cam.project(hx, hyy + bob + size * 0.04, hz)) {
    cv.putF(cam.sx, cam.sy, cam.sd - 0.2, ppm * size > 3 ? GL.O : GL.o, body[0], body[1], body[2]);
  }
  // ribbons: two sinuous trails from the shoulders back along the path, waves travelling backwards
  const n = 14, len = size * 3.2;
  for (let rb = 0; rb < 2; rb++) {
    const col = rb ? ribB : ribA;
    let px = x, py = y + bob + size * 0.05, pz = z;
    for (let k = 1; k <= n; k++) {
      const q = k / n;
      const w = Math.sin(TAU * (6 * tt / L) - q * 7 + ph * 3 + rb * 1.7) * size * 0.35 * q;
      const sx = x - dx * len * q + dz * w * (rb ? 0.5 : -0.5), sz = z - dz * len * q - dx * w * (rb ? 0.5 : -0.5);
      const sy = y + bob + size * 0.05 + w * (rb ? -1 : 1) + q * size * (rb ? 0.15 : 0.4);
      const fade = 1 - q * 0.6;
      strokeW(cv, cam, px, py, pz, sx, sy, sz, [col[0] * fade, col[1] * fade, col[2] * fade]);
      if (glow > 0 && cam.project(sx, sy, sz)) cv.washGlow(cam.sx, cam.sy, Math.min(3, Math.max(1.2, size * ppm * 0.4)), col[0] * glow * 0.22 * fade, col[1] * glow * 0.22 * fade, col[2] * glow * 0.22 * fade);
      px = sx; py = sy; pz = sz;
    }
  }
}
function strokeW(cv: Canvas, cam: Camera, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number[]) {
  if (!cam.project(x0, y0, z0)) return;
  const ax = cam.sx, ay = cam.sy, ad = cam.sd;
  if (!cam.project(x1, y1, z1)) return;
  if (Math.abs(cam.sx - ax) > cv.cols) return;
  line(cv, ax, ay, ad - 0.1, cam.sx, cam.sy, cam.sd - 0.1, c[0], c[1], c[2]);
}

// ---- thousand-Buddha walls ------------------------------------------------------------------------------------

/**
 * Rows of tiny arched niches, each with a seated figure, on a face (call from Material.shade): niche pitch `w` by
 * `h` metres in the face's u, v, starting at v0 and stopping at v1. Recess darkened by `dark`, figure lifted by
 * `lift`; `fill` is the recess glyph (0: mostly empty). Keyed to u, v (object-anchored); falls back to a speckle at the cell scale when too small to draw.
 * Returns true when it set the cell.
 */
export function nicheTex(f: Frag, w: number, h: number, v0: number, v1: number, dark = 0.45, lift = 1.25, seed = 0, fill = 0): boolean {
  if (f.v < v0 || f.v > v1) return false;
  // rows of niches of slightly different widths, staggered, some eroded away
  const iv = Math.floor((f.v - v0) / h);
  const ww = w * (0.8 + 0.5 * ihash(iv, seed, 7));
  const uu = f.u / ww + 0.5 * (iv & 1) + ihash(iv, seed, 9);
  const iu = Math.floor(uu);
  if (ihash(iu, iv, seed) < 0.18) return false;
  if (ww * f.cpm < 2.5) {
    // too small: a speckle of shadowed recesses at the cell scale, anchored to the face
    const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5);
    if (ihash(uc, vc, 41 + seed) < 0.3) { f.oR *= dark + 0.2; f.oG *= dark + 0.2; f.oB *= dark + 0.2; f.glyph = ihash(uc, vc, 43 + seed) < 0.5 ? 0 : GL.dot; return true; }
    return false;
  }
  const fu = uu - iu, fv = (f.v - v0) / h - iv;
  // each niche its own size and top (round arch, flat lintel or eroded), so rows never read as letters
  const hs = ihash(iu, iv, seed + 17), m0 = 0.08 + 0.12 * hs, top = 0.7 + 0.2 * ihash(iu, iv, seed + 19);
  const inside = fu > m0 && fu < 1 - m0 && fv > 0.1 && fv < top - (hs < 0.5 ? 0.25 * Math.pow(Math.abs(fu - 0.5) * 2, 3) : 0);
  if (!inside) return false;
  const fig = Math.abs(fu - 0.5) < 0.17 + 0.08 * (fv < 0.35 ? 1 : 0) && fv > 0.14 && fv < 0.7;
  if (fig) { f.oR = Math.min(1, f.oR * lift); f.oG = Math.min(1, f.oG * lift); f.oB = Math.min(1, f.oB * lift); }
  else {
    // the recess: shadow, mostly an empty cell (the honeycomb reads as dark holes, not as letters)
    f.oR *= dark; f.oG *= dark; f.oB *= dark; f.wash *= dark;
    f.glyph = fill ? fill : fv > 0.66 || ihash(Math.floor(f.u * f.cpm), Math.floor(f.v * f.cpm * 1.5), 61) < 0.25 ? GL.dot : 0;
  }
  return true;
}

// ---- birds that close the loop --------------------------------------------------------------------------------

/**
 * A flock like cast.ts `flock`, but every motion uses whole cycles per loop (the kit's flock bobs with
 * sin(1.3 * phase), which jumps at the loop seam). n birds around (cx, cy, cz), spread s metres, flapping.
 */
export function birds(cv: Canvas, cam: Camera, tt: number, L: number, n: number, cx: number, cy: number, cz: number, spread: number, col: number[], seed = 1) {
  for (let i = 0; i < n; i++) {
    const a = ihash(i, seed), b = ihash(i, seed, 2), c = ihash(i, seed, 3);
    const k = 3 + (i % 4);
    const ph = (TAU * k * tt) / L + a * TAU;
    const x = cx + (a - 0.5) * spread * 2 + Math.cos(ph) * spread * 0.15;
    const y = cy + (b - 0.5) * spread * 0.5 + Math.sin(2 * ph + b * 3) * spread * 0.06;
    const z = cz + (c - 0.5) * spread + Math.sin(ph) * spread * 0.15;
    if (!cam.project(x, y, z)) continue;
    const flap = Math.sin((TAU * Math.round(L * (1.6 + a)) * tt) / L + b * 9);
    const size = cam.ppm * 0.8;
    const sx = cam.sx, sy = cam.sy, d = cam.sd;
    if (size > 1.6) {
      const w = size * 1.5;
      line(cv, sx - w, sy - flap * size * 0.6, d, sx, sy, d, col[0], col[1], col[2]);
      line(cv, sx, sy, d, sx + w, sy - flap * size * 0.6, d, col[0], col[1], col[2]);
    } else cv.putF(sx, sy, d, flap > 0.3 ? GL.v : flap < -0.3 ? GL.caret : GL.tilde, col[0], col[1], col[2]);
  }
}
