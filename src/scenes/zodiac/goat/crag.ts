// Original scene for this project (not derived from any other work).
// The crag: rock pillars whose flat tops are the goat's ledges (ray cast per cell), the low sun behind the
// peaks with slowly turning rays, and the haze in the gap below.
import { Cam, Canvas, Light, GL, CW, CH, ihash, noise2 } from '../ox/canvas.js';
import { TAU, glyphId } from '../../kit/math.js';

export interface Ledge { x: number; len: number; y: number; z0: number; z1: number }

const smooth = (a: number, b: number, x: number) => { let v = (x - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };
const FACE = [glyphId(':'), glyphId('-'), glyphId('='), glyphId('+'), glyphId('x'), glyphId('#'), glyphId('%'), glyphId('&'), glyphId('8'), glyphId('B')];
const TOP = [glyphId('.'), glyphId('_'), glyphId('o'), glyphId('a'), glyphId('0'), glyphId('Q'), glyphId('$')];

export class Crag {
  private vis = new Int32Array(64); // indices (ledge + lap * n) of pillars near the camera
  private visX = new Float64Array(64);
  private nVis = 0;
  sunX = 0; sunY = 0; sunR = 6;

  constructor(readonly ledges: Ledge[], readonly D: number, readonly cols: number, readonly rows: number) {}

  // per-frame scratch for the ray cast
  private rays = new Float32Array(0);
  private hitT = new Float32Array(0);
  private hitF = new Int8Array(0);
  private hitV = new Int16Array(0);

  /**
   * Pillars: every visible pillar box is projected to a screen rectangle; only the cells inside it are ray tested.
   * The nearest hit per cell is then shaded once.
   */
  drawPillars(cv: Canvas, cam: Cam, L: Light, camX: number, t: number, loop: number) {
    const cols = this.cols, rows = this.rows, D = this.D, n = this.ledges.length, N = cols * rows;
    if (this.rays.length !== N * 3) { this.rays = new Float32Array(N * 3); this.hitT = new Float32Array(N); this.hitF = new Int8Array(N); this.hitV = new Int16Array(N); }
    const rays = this.rays, hitT = this.hitT, hitF = this.hitF, hitV = this.hitV;
    for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
      cam.ray(c, r);
      rays[i * 3] = cam.rdx; rays[i * 3 + 1] = cam.rdy; rays[i * 3 + 2] = cam.rdz;
    }
    hitT.fill(1e9);
    // which pillar copies are near the view
    this.nVis = 0;
    const span = (cols * CW) / cam.scale * 2.2 + 6;
    for (let lap = -2; lap <= 2; lap++) for (let k = 0; k < n; k++) {
      const lg = this.ledges[k];
      const x0 = lg.x + lap * D;
      if (x0 + lg.len < camX - span || x0 > camX + span) continue;
      if (this.nVis < 64) { this.vis[this.nVis] = k; this.visX[this.nVis] = x0; this.nVis++; }
    }
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    for (let v = 0; v < this.nVis; v++) {
      const lg = this.ledges[this.vis[v]];
      const x0 = this.visX[v], x1 = x0 + lg.len;
      // screen rectangle of the box (the part that can be on screen: top down to 12 units below)
      let c0 = 1e9, c1 = -1e9, r0 = 1e9, r1 = -1e9, ok = true;
      for (let q = 0; q < 8; q++) {
        const px = q & 1 ? x1 : x0, py = q & 2 ? lg.y : lg.y - 12, pz = q & 4 ? lg.z1 : lg.z0;
        if (!cam.project(px, py, pz)) { ok = false; break; }
        if (cam.sx < c0) c0 = cam.sx; if (cam.sx > c1) c1 = cam.sx; if (cam.sy < r0) r0 = cam.sy; if (cam.sy > r1) r1 = cam.sy;
      }
      if (!ok) { c0 = 0; c1 = cols; r0 = 0; r1 = rows; }
      const ca = Math.max(0, Math.floor(c0) - 1), cb = Math.min(cols - 1, Math.ceil(c1) + 1);
      const ra = Math.max(0, Math.floor(r0) - 1), rb = Math.min(rows - 1, Math.ceil(r1) + 1);
      if (ca > cb || ra > rb) continue;
      for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) {
        const idx = r * cols + c;
        const dx = rays[idx * 3], dy = rays[idx * 3 + 1], dz = rays[idx * 3 + 2];
        // slab test against the box [x0,x1] x [-30, y] x [z0, z1]
        let tmin = 0.3, tmax = 1e9, f = -1;
        if (Math.abs(dx) < 1e-9) { if (ex < x0 || ex > x1) continue; }
        else {
          let ta = (x0 - ex) / dx, tb = (x1 - ex) / dx, fa = 0;
          if (ta > tb) { const q = ta; ta = tb; tb = q; fa = 1; }
          if (ta > tmin) { tmin = ta; f = fa; } // 0: left face (x0), 1: right face (x1)
          if (tb < tmax) tmax = tb;
        }
        if (Math.abs(dy) < 1e-9) { if (ey < -30 || ey > lg.y) continue; }
        else {
          let ta = (-30 - ey) / dy, tb = (lg.y - ey) / dy, fa = 3;
          if (ta > tb) { const q = ta; ta = tb; tb = q; fa = 2; }
          if (ta > tmin) { tmin = ta; f = fa; } // 2: top
          if (tb < tmax) tmax = tb;
        }
        if (Math.abs(dz) < 1e-9) { if (ez < lg.z0 || ez > lg.z1) continue; }
        else {
          let ta = (lg.z0 - ez) / dz, tb = (lg.z1 - ez) / dz, fa = 4;
          if (ta > tb) { const q = ta; ta = tb; tb = q; fa = 5; }
          if (ta > tmin) { tmin = ta; f = fa; } // 4: front (z0), 5: back
          if (tb < tmax) tmax = tb;
        }
        if (tmin > tmax || f < 0 || tmin >= hitT[idx]) continue;
        if (tmin - cam.camD >= cv.z[idx]) continue;
        // ragged edges: the top lip of the side faces crumbles a little
        if (f !== 2) {
          const hx = ex + dx * tmin, hy = ey + dy * tmin;
          const lip = 0.06 + 0.08 * noise2((hx - x0) * 9 + this.vis[v] * 13, 3.3);
          if (hy > lg.y - lip * (0.5 + 0.5 * noise2(hx * 23, hy * 7))) continue;
        }
        hitT[idx] = tmin; hitF[idx] = f; hitV[idx] = v;
      }
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const best = hitT[idx];
      if (best >= 1e9) continue;
      const face = hitF[idx], v = hitV[idx], bk = this.vis[v], bx0 = this.visX[v];
      const dx = rays[idx * 3], dy = rays[idx * 3 + 1], dz = rays[idx * 3 + 2];
      const depth = best - cam.camD;
      const lg = this.ledges[bk];
      const px = ex + dx * best, py = ey + dy * best, pz = ez + dz * best;
      let nx = 0, ny = 0, nz = 0;
      if (face === 0) nx = -1; else if (face === 1) nx = 1; else if (face === 2) ny = 1; else if (face === 4) nz = -1; else nz = 1;
      // rocky bump: tilt the normal with noise in the face plane
      const u = face === 2 ? px * 3 : (face < 2 ? pz * 3 : (px - bx0) * 3), w = face === 2 ? pz * 3 : py * 2.2;
      const b1 = noise2(u + bk * 7.1, w) - 0.5, b2 = noise2(u * 2.1 + 40, w * 2.3 + bk) - 0.5;
      if (face === 2) { nx += b1 * 0.5; nz += b2 * 0.5; }
      else if (face === 4 || face === 5) { nx += b1 * 0.9; ny += b2 * 0.7; }
      else { nz += b1 * 0.9; ny += b2 * 0.7; }
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
      let vx = ex - px, vy = ey - py, vz = ez - pz;
      const vl = Math.sqrt(vx * vx + vy * vy + vz * vz); vx /= vl; vy /= vl; vz /= vl;
      // deeper rock is darker (the gap swallows the light), the top glows in the low sun
      const down = smooth(0.0, 3.2, lg.y - py);
      const ar = 0.72 - 0.25 * down, ag = 0.42 - 0.16 * down, ab = 0.24 - 0.08 * down;
      const sh = L.shaft(c, r);
      L.shade(nx, ny, nz, vx, vy, vz, ar, ag, ab, sh, 0);
      const haze = smooth(16, 7, best);
      let lum = L.lum * (1 - 0.6 * down) * (face === 2 ? 1 : 0.62) * (0.35 + 0.65 * haze);
      let gl: number;
      if (face === 2) {
        // the ledge top: grit and the warm edge
        const edge = Math.min(px - bx0, bx0 + lg.len - px, pz - lg.z0) < 0.06 ? 1 : 0;
        const grit = ihash(Math.floor(px * 40) & 4095, Math.floor(pz * 40) & 4095, bk);
        lum = lum * (0.36 + 0.2 * grit) + 0.12 * edge;
        gl = edge ? GL.under : grit < 0.55 ? 0 : TOP[Math.min(TOP.length - 1, Math.max(0, Math.floor(lum * 7 + grit - 0.9)))];
      } else {
        // faces: strata bands, vertical cracks, crumbly dots in shadow
        const strata = py * 3.2 + 0.4 * noise2((px + pz) * 1.7 + bk * 3, py * 0.7);
        const sb = strata - Math.floor(strata);
        const crack = noise2((face < 2 ? pz : px) * 5.5 + bk * 11, py * 0.9);
        // speckle anchored to the rock (not to the screen), so it travels with the camera
        const gi = Math.floor((face < 2 ? pz : px - bx0) * 34) & 4095, gj = Math.floor(py * 22) & 4095;
        const grain = ihash(gi, gj, 5 + bk), grain2 = ihash(gi, gj, 9 + bk);
        if (lum < 0.05) gl = 0;
        else if (crack > 0.72 && lum < 0.5) gl = GL.pipe;
        else if (sb < 0.07) gl = lum < 0.3 ? GL.dash : GL.eq;
        else if (lum < 0.16) gl = grain < 0.3 ? GL.dot : 0;
        else if (grain2 < 0.5) gl = grain < 0.3 ? GL.dot : 0;
        else gl = FACE[Math.min(FACE.length - 1, Math.floor(lum * 11 + sb * 1.4 - 0.5))];
        if (lum < 0.13 && sb >= 0.14) lum *= 1.2;
      }
      const k = lum / Math.max(L.lum, 1e-3);
      cv.put(c, r, depth, gl, L.r * k, L.g * k, L.b * k);
    }
    void t; void loop; void CH;
  }

  /** The low sun: a disk of rings that drift outwards, with rays turning slowly. Drawn only into empty cells. */
  drawSun(cv: Canvas, t: number, loop: number, sx: number, sy: number, R: number) {
    const cols = this.cols, rows = this.rows, W = TAU / loop;
    this.sunX = sx; this.sunY = sy; this.sunR = R;
    const r0 = Math.max(0, Math.floor(sy - R * 3.2)), r1 = Math.min(rows - 1, Math.ceil(sy + R * 3.2));
    const c0 = Math.max(0, Math.floor(sx - R * 4.8)), c1 = Math.min(cols - 1, Math.ceil(sx + R * 4.8));
    const ring = (t / loop) * 18; // rings drift outwards, a whole number per loop
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const idx = r * cols + c;
      if (cv.z[idx] < 1e8) continue;
      const dx = (c - sx) * (CW / CH), dy = r - sy;
      const d = Math.sqrt(dx * dx + dy * dy) / R;
      let v = 0, gl = 0;
      if (d < 1) {
        const q = d * 4 - ring;
        const band = q - Math.floor(q);
        v = 0.55 + 0.45 * (1 - d * d);
        gl = band < 0.3 ? GL.at : band < 0.6 ? GL.O : band < 0.85 ? GL.o : GL.zero;
      } else if (d < 3.2) {
        const ang = Math.atan2(dy, dx);
        const rays = 0.5 + 0.5 * Math.cos(ang * 9 + W * t * 2) * Math.cos(ang * 5 - W * t * 3 + 1);
        const fall = Math.exp(-(d - 1) * 1.4);
        const p = ihash(c, r, 61 + (Math.floor((t / loop) * 240) % 240));
        v = fall * (0.12 + 0.5 * rays * rays);
        if (p > v * 1.6) continue;
        gl = rays > 0.75 ? (Math.abs(dx) > Math.abs(dy) * 2 ? GL.dash : Math.abs(dy) > Math.abs(dx) * 2 ? GL.pipe : dx * dy > 0 ? GL.back : GL.slash) : p < v * 0.5 ? GL.plus : GL.dot;
      } else continue;
      cv.z[idx] = 50;
      cv.g.glyph[idx] = gl;
      cv.g.ink[idx * 3] = Math.min(1, v * 1.1); cv.g.ink[idx * 3 + 1] = Math.min(1, v * 0.8); cv.g.ink[idx * 3 + 2] = Math.min(1, v * 0.38);
    }
  }

  /** Haze in the gaps: faint drifting dust low in the frame where nothing else is. */
  drawHaze(cv: Canvas, t: number, loop: number, L: Light) {
    const cols = this.cols, rows = this.rows;
    const drift = Math.floor((t / loop) * 160);
    for (let r = Math.floor(rows * 0.45); r < rows; r++) for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (cv.z[idx] < 1e8) continue;
      const lowness = (r - rows * 0.45) / (rows * 0.55);
      const p = ihash((c + drift) % 160, r, 17);
      const sh = L.shaft(c, r);
      const dens = 0.05 + 0.1 * lowness + 0.2 * sh;
      if (p > dens) continue;
      const v = 0.05 + 0.08 * lowness + 0.22 * sh;
      cv.g.glyph[idx] = p < dens * 0.3 ? GL.tilde : p < dens * 0.7 ? GL.dot : GL.tick;
      cv.g.ink[idx * 3] = v; cv.g.ink[idx * 3 + 1] = v * 0.6; cv.g.ink[idx * 3 + 2] = v * 0.3;
    }
  }
}
