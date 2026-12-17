// Original scene for this project (not derived from any other work).
// The dusty ochre valley: cracked ground, boulders, dry grass, sandstone mesas in parallax, amber light
// shafts with dust motes. Everything that scrolls is periodic in the loop's travel distance D.
import { Cam, Canvas, Light, GL, rampGlyph, lineGlyphCells, ihash, noise2p, CW } from './canvas.js';
import { mulberry32, TAU, glyphId } from '../../kit/math.js';

const smooth = (a: number, b: number, x: number) => { let v = (x - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };

interface Boulder { x: number; z: number; R: number; flat: number; r: number; g: number; b: number; tab: Float32Array; lod: Float32Array[]; lodN: number[] }
const LODS: [number, number][] = [[20, 7], [44, 15], [96, 32], [150, 50]];
const BT = 16, BP = 9;
const ROCK = [GL.colon, GL.dash, GL.eq, GL.plus, GL.x, GL.hash, glyphId('%'), glyphId('8')]; // boulder displacement table: around x up

export class Valley {
  readonly D: number;
  private boulders: Boulder[] = [];
  private tufts: Float32Array; // x, z, h, phase
  private motes: Float32Array; // x0, y0, nx, ny, ph, depth, kind
  private plate: number; private nx: number;
  private fz0 = -60; private nzT = 0; private featX!: Float32Array; private featZ!: Float32Array;
  private kFar = 0.2; private kMid = 0.4;
  private farH: Float32Array; private midH: Float32Array; // ridge harmonics: amp, phase pairs
  shadowX = 0; shadowZ = 0; shadowR = 0; // a soft shadow ellipse under the hero (world)
  shadow2X = 1e9; shadow2Z = 0; shadow2R = 0;
  wind = 0;
  /** Jagged peaks instead of flat-topped mesas for the nearer layer (the goat's crags). */
  peaks = false;
  /** Rows to push the far layers up or down (camera height in the goat scene). */
  lift = 0;

  constructor(readonly cols: number, readonly rows: number, D: number, seed: number, viewW: number, cw: number) {
    this.D = D;
    const rnd = mulberry32(seed * 7919 + 17);
    // ground plates: an integer number per loop so the texture closes
    this.nx = Math.round(D / 0.62);
    this.plate = D / this.nx;
    this.nzT = Math.ceil(240 / this.plate);
    this.fz0 = -Math.ceil(60 / this.plate);
    this.featX = new Float32Array(this.nx * this.nzT); this.featZ = new Float32Array(this.nx * this.nzT);
    for (let zi = 0; zi < this.nzT; zi++) for (let xi = 0; xi < this.nx; xi++) {
      this.featX[zi * this.nx + xi] = 0.12 + 0.76 * ihash(xi, zi + this.fz0, 11);
      this.featZ[zi * this.nx + xi] = 0.12 + 0.76 * ihash(xi, zi + this.fz0, 29);
    }
    // boulders: background ones scattered over depth, a few small ones in the foreground
    const nb = Math.round(D * 0.95);
    for (let i = 0; i < nb; i++) {
      const fore = rnd() < 0.18;
      const z = fore ? -1.6 - rnd() * 1.4 : 1.3 + Math.pow(rnd(), 0.8) * 9;
      const R = fore ? 0.12 + rnd() * 0.22 : 0.15 + Math.pow(rnd(), 1.6) * (0.35 + z * 0.06);
      const tab = new Float32Array(BT * BP);
      const f1 = 1 + Math.floor(rnd() * 3), ph = rnd() * 10;
      for (let a = 0; a < BT; a++) for (let p = 0; p < BP; p++) {
        const th = (a / BT) * TAU;
        tab[a * BP + p] = 1 + 0.16 * Math.sin(th * f1 + ph + p * 0.7) + 0.1 * (rnd() - 0.5) + 0.07 * Math.cos(th * 3 + p * 1.3 + ph);
      }
      const warm = rnd();
      const bo: Boulder = { x: rnd() * D, z, R, flat: 0.55 + rnd() * 0.35, r: 0.72 + 0.2 * warm, g: 0.42 + 0.14 * warm, b: 0.22 + 0.06 * rnd(), tab, lod: [], lodN: [] };
      this.buildLods(bo, i);
      this.boulders.push(bo);
    }
    // dry grass tufts
    const nt = Math.round(D * 3.2);
    this.tufts = new Float32Array(nt * 4);
    for (let i = 0; i < nt; i++) {
      this.tufts[i * 4] = rnd() * D;
      this.tufts[i * 4 + 1] = rnd() < 0.3 ? -0.8 - rnd() * 1.8 : 0.6 + rnd() * 7;
      this.tufts[i * 4 + 2] = 0.08 + rnd() * 0.14;
      this.tufts[i * 4 + 3] = rnd() * TAU;
    }
    // dust motes
    const nm = Math.round((cols * rows) / 26);
    this.motes = new Float32Array(nm * 7);
    for (let i = 0; i < nm; i++) {
      const m = i * 7;
      this.motes[m] = rnd(); this.motes[m + 1] = rnd();
      this.motes[m + 2] = 1 + Math.floor(rnd() * 3); this.motes[m + 3] = 1 + Math.floor(rnd() * 2);
      this.motes[m + 4] = rnd() * TAU;
      this.motes[m + 5] = rnd() < 0.14 ? -2.5 : 8 + rnd() * 10;
      this.motes[m + 6] = rnd();
    }
    // parallax factors chosen so a layer's period covers the widest view without repeating
    // a layer's period is k * D: big enough to cover the widest view, but never scrolling faster than the ground
    this.kFar = Math.min(0.6, Math.max(0.16, (1.05 * viewW) / D));
    this.kMid = Math.min(0.95, Math.max(0.3, this.kFar * 1.7));
    void cw;
    this.farH = new Float32Array(16); this.midH = new Float32Array(16);
    for (let i = 0; i < 8; i++) {
      this.farH[i * 2] = (0.6 + rnd()) / (1 + i * 0.7); this.farH[i * 2 + 1] = rnd() * TAU;
      this.midH[i * 2] = (0.6 + rnd()) / (1 + i * 0.6); this.midH[i * 2 + 1] = rnd() * TAU;
    }
  }

  /** Light shafts: rebuild the beam table for this frame (beams fall from the upper left). */
  shafts(L: Light, t: number, camX: number, loop: number) {
    const cols = this.cols, rows = this.rows;
    const slope = 0.75;
    L.shaftSlope = -slope;
    L.shaftBase = Math.ceil(rows * slope) + 2;
    const span = cols + L.shaftBase + 2;
    if (L.shaftTab.length !== span) L.shaftTab = new Float32Array(span);
    const tab = L.shaftTab;
    tab.fill(0);
    const W = TAU / loop;
    const nb = Math.max(4, Math.round(cols / 46));
    const shift = (camX / this.D) * span * 0.999999;
    for (let k = 0; k < nb; k++) {
      const c0 = ((k + 0.37 * Math.sin(k * 2.1)) / nb) * span + 0.05 * span * Math.sin(W * t + k * 1.7) - shift;
      const wdt = 6 + 4 * (1 + Math.sin(2 * W * t + k * 2.3)) + (k % 3) * 3;
      const I = 0.72 + 0.2 * Math.sin(3 * W * t + k * 1.1) + 0.1 * Math.sin(W * t * 5 + k);
      for (let i = 0; i < span; i++) {
        let d = i - c0;
        d -= span * Math.round(d / span);
        const v = Math.exp(-(d * d) / (wdt * wdt));
        if (v > 0.01) tab[i] += v * I;
      }
    }
    for (let i = 0; i < span; i++) tab[i] = tab[i] > 1 ? 1 : tab[i];
  }

  // ---------------- boulders ----------------
  /** Surface samples of a boulder (relative to its centre) at a few levels of detail: x y z, normal, strata phase. */
  private buildLods(b: Boulder, n: number) {
    for (const [na, np] of LODS) {
      const out: number[] = [];
      for (let i = 0; i < na; i++) {
        const u = i / na;
        for (let j = 0; j <= np; j++) {
          const v = -0.25 + (j / np) * (Math.PI / 2 + 0.25);
          this.bp(b, u, v, 0, 0);
          const px = this.ox, py = this.oy, pz = this.oz;
          if (py + b.R * b.flat * 0.6 < -0.01) continue;
          this.bp(b, u + 0.01, v, 0, 0);
          const ax = this.ox - px, ay = this.oy - py, az = this.oz - pz;
          this.bp(b, u, v + 0.02, 0, 0);
          const qx = this.ox - px, qy = this.oy - py, qz = this.oz - pz;
          let nx = ay * qz - az * qy, ny = az * qx - ax * qz, nz = ax * qy - ay * qx;
          if (nx * px + ny * py + nz * pz < 0) { nx = -nx; ny = -ny; nz = -nz; }
          const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          const band = (py + b.R * b.flat * 0.6) / 0.07 + 0.25 * Math.sin(u * TAU * 3 + n);
          out.push(px, py, pz, nx / nl, ny / nl, nz / nl, band - Math.floor(band));
        }
      }
      b.lod.push(Float32Array.from(out)); b.lodN.push(na);
    }
  }

  drawBoulders(cv: Canvas, cam: Cam, L: Light, camX: number) {
    const D = this.D;
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    const zb = cv.z, cols = cv.cols, rows = cv.rows;
    for (let n = 0; n < this.boulders.length; n++) {
      const b = this.boulders[n];
      const bx = b.x + D * Math.round((camX - b.x) / D);
      const cy = b.R * b.flat * 0.6;
      if (!cam.project(bx, cy, b.z)) continue;
      const scr = (b.R * cam.sh) / CW;
      if (cam.sx + scr * 1.6 < -2 || cam.sx - scr * 1.6 > cols + 2 || cam.sy + scr < -2 || cam.sy - scr * 1.6 > rows + 2) continue;
      const fade = smooth(16, 6, cam.sd + cam.camD);
      const k = 0.4 + 0.4 * fade;
      const need = (TAU * b.R * 1.2) / ((12 / cam.sh) * 0.85);
      let lv = 0;
      while (lv < LODS.length - 1 && b.lodN[lv] < need) lv++;
      const m = b.lod[lv];
      for (let o = 0; o < m.length; o += 7) {
        const nx = m[o + 3], ny = m[o + 4], nz = m[o + 5];
        const px = bx + m[o], py = cy + m[o + 1], pz = b.z + m[o + 2];
        let vx = ex - px, vy = ey - py, vz = ez - pz;
        if (nx * vx + ny * vy + nz * vz < 0) continue;
        if (!cam.project(px, py, pz)) continue;
        const sx = cam.sx, sy = cam.sy;
        if (sx < 0 || sy < 0 || sx >= cols || sy >= rows) continue;
        if (zb[Math.floor(sy) * cols + Math.floor(sx)] <= cam.sd) continue;
        const vl = Math.sqrt(vx * vx + vy * vy + vz * vz); vx /= vl; vy /= vl; vz /= vl;
        L.shade(nx, ny, nz, vx, vy, vz, b.r, b.g, b.b, L.shaft(sx, sy), 0);
        const lum = L.lum * (0.4 + 0.4 * fade);
        const bf = m[o + 6];
        let gl: number;
        if (lum < 0.06) gl = 0;
        else if (lum < 0.16) gl = bf < 0.3 ? GL.dot : bf > 0.85 ? GL.comma : 0;
        else if (lum < 0.3) gl = bf < 0.35 ? GL.dash : bf > 0.8 ? GL.under : bf < 0.55 ? GL.colon : 0;
        else gl = rampGlyph(lum * 1.05);
        cv.put(sx, sy, cam.sd, gl, L.r * k, L.g * k, L.b * k);
      }
    }
  }
  private ox = 0; private oy = 0; private oz = 0;
  private bp(b: Boulder, u: number, v: number, bx: number, by: number) {
    const a = (((u % 1) + 1) % 1) * BT;
    const ai = Math.floor(a), af = a - ai;
    const pv = ((v + 0.25) / (Math.PI / 2 + 0.25)) * (BP - 1);
    const pi = Math.max(0, Math.min(BP - 2, Math.floor(pv))), pf = Math.max(0, Math.min(1, pv - pi));
    const t = b.tab;
    const a0 = ai % BT, a1 = (ai + 1) % BT;
    const r0 = t[a0 * BP + pi] + (t[a1 * BP + pi] - t[a0 * BP + pi]) * af;
    const r1 = t[a0 * BP + pi + 1] + (t[a1 * BP + pi + 1] - t[a0 * BP + pi + 1]) * af;
    const r = b.R * (r0 + (r1 - r0) * pf);
    const th = u * TAU;
    const cv = Math.cos(v);
    this.ox = bx + Math.cos(th) * cv * r * 1.15;
    this.oy = by + Math.sin(v) * r * b.flat;
    this.oz = b.z + Math.sin(th) * cv * r;
  }

  // ---------------- grass ----------------
  drawGrass(cv: Canvas, cam: Cam, L: Light, camX: number, t: number, loop: number, beast: { stroke: (cv: Canvas, cam: Cam, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, g: number, b: number, bias?: number, glyph?: number) => void }) {
    const D = this.D, W = TAU / loop;
    for (let i = 0; i < this.tufts.length; i += 4) {
      const x = this.tufts[i] + D * Math.round((camX - this.tufts[i]) / D), z = this.tufts[i + 1], h = this.tufts[i + 2], ph = this.tufts[i + 3];
      if (!cam.project(x, 0, z)) continue;
      if (cam.sx < -4 || cam.sx > cv.cols + 4 || cam.sy < 0 || cam.sy > cv.rows + 2) continue;
      const sh = L.shaft(cam.sx, cam.sy);
      const fade = smooth(18, 7, cam.sd + cam.camD);
      for (let k = 0; k < 5; k++) {
        const a = (k - 2) * 0.32;
        const sway = (0.25 + 0.5 * this.wind) * Math.sin(3 * W * t + ph + this.tufts[i] * 0.7 + k * 0.4) * 0.4 + this.wind * 0.25;
        const hh = h * (0.7 + 0.3 * Math.cos(k * 1.7));
        const tx = x + Math.sin(a) * hh * 0.6 + sway * hh, ty = hh * Math.cos(a * 0.6), tz = z + Math.cos(k * 2.1) * 0.03;
        const lit = (0.35 + 0.55 * sh) * fade;
        beast.stroke(cv, cam, x + (k - 2) * 0.012, 0, z, tx, ty, tz, (0.9 + 0.1 * sh) * lit, 0.66 * lit, 0.25 * lit, 0.0);
      }
    }
  }

  // ---------------- ground ----------------
  drawGround(cv: Canvas, cam: Cam, L: Light, t: number) {
    const cols = this.cols, rows = this.rows;
    const hz = cam.horizonRow();
    const r0 = Math.max(0, Math.floor(hz) + 1);
    const plate = this.plate, nx = this.nx;
    const k = cam.scale * cam.camD;
    const shX = this.shadowX, shZ = this.shadowZ, shR = this.shadowR;
    for (let r = r0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (!cam.ground(c, r, 0)) continue;
        const depth = cam.sd;
        if (depth >= cv.z[idx]) continue;
        const gx = cam.gx, gz = cam.gz;
        const dist = depth + cam.camD;
        const cellWorld = (CW * dist) / k;
        const X = gx / plate, Z = gz / plate;
        const xi = Math.floor(X), zi = Math.floor(Z);
        let d1 = 9, d2 = 9, id1 = 0, ex1 = 0, ez1 = 0, ex2 = 0, ez2 = 0;
        const farQ = smooth(0.22, 0.5, cellWorld / plate);
        if (farQ > 0.88) {
          // far away no crack is drawn: skip the cell search, keep the plate tint from the lattice cell
          const wx = ((xi % nx) + nx) % nx;
          id1 = wx * 7919 + zi; d1 = 0.25; d2 = 9;
        } else {
        // the 2x2 lattice cells nearest the point (features stay inside their cell's middle, so this is close enough)
        const sxn = X - xi < 0.5 ? -1 : 0, szn = Z - zi < 0.5 ? -1 : 0;
        for (let dz = szn; dz <= szn + 1; dz++) for (let dx = sxn; dx <= sxn + 1; dx++) {
          const cxi = xi + dx, czi = zi + dz;
          const wx = ((cxi % nx) + nx) % nx;
          let zt = czi - this.fz0; zt = zt < 0 ? 0 : zt >= this.nzT ? this.nzT - 1 : zt;
          const ti = zt * nx + wx;
          const fx = cxi + this.featX[ti], fz = czi + this.featZ[ti];
          const ddx = fx - X, ddz = fz - Z;
          const d = ddx * ddx + ddz * ddz;
          if (d < d1) { d2 = d1; ex2 = ex1; ez2 = ez1; d1 = d; id1 = wx * 7919 + czi; ex1 = fx; ez1 = fz; }
          else if (d < d2) { d2 = d; ex2 = fx; ez2 = fz; }
        }
        }
        const edge = Math.sqrt(d2) - Math.sqrt(d1);
        const thr = (0.75 * cellWorld) / plate;
        const far = smooth(0.22, 0.5, cellWorld / plate);
        const fadeD = smooth(30, 9, dist);
        const sh = L.shaft(c, r);
        // soft shadow of the hero
        let shadow = 1;
        { const a = (gx - shX) / (shR * 1.25), b = (gz - shZ) / (shR * 0.55); const q = a * a + b * b; if (q < 1) shadow = 0.35 + 0.65 * q * q; }
        if (this.shadow2X < 1e8) { const a = (gx - this.shadow2X) / (this.shadow2R * 1.25), b = (gz - this.shadow2Z) / (this.shadow2R * 0.55); const q = a * a + b * b; if (q < 1) shadow *= 0.45 + 0.55 * q; }
        const plateL = 0.55 + 0.45 * ihash(id1, 3);
        const light = (0.07 + 0.62 * sh) * shadow * (0.35 + 0.65 * fadeD);
        if (edge < thr && far < 0.9 && ihash(id1, Math.floor(edge * 40), 17) < 0.45 + sh) {
          // a crack: dark line along the plate border, the lit lip in amber
          const ddx = ex2 - ex1, ddz = ez2 - ez1;
          const lx = -ddz, lz = ddx; // along the crack
          const sxv = cam.cyw * lx + cam.syw * lz, syv = -(-cam.syw * lx + cam.cyw * lz) * Math.abs(cam.sp) * 1.8;
          const gl = lineGlyphCells(sxv, syv);
          const v = light * (1 - far) * 1.15;
          cv.put(c, r, depth, gl, 0.62 * v + 0.05, 0.34 * v + 0.02, 0.14 * v + 0.01);
          continue;
        }
        // grains on the plate: a sparse world-anchored pattern
        const sub = Math.max(2, Math.min(24, Math.round(plate / (cellWorld * 1.1))));
        const gxi = Math.floor(X * sub), gzi = Math.floor(Z * sub);
        const h = ihash(((gxi % (nx * sub)) + nx * sub) % (nx * sub), gzi, 5);
        const dens = (0.08 + 0.34 * sh) * (1 - far * 0.6) * (0.6 + 0.6 * plateL);
        if (h > dens) { cv.put(c, r, depth, 0, 0, 0, 0); continue; }
        const hv = h / dens;
        const gl = hv < 0.35 ? GL.dot : hv < 0.6 ? GL.comma : hv < 0.78 ? GL.quote : hv < 0.92 ? GL.colon : (far < 0.3 ? GL.o : GL.dot);
        const v = light * plateL * (0.8 + 0.4 * (1 - d1));
        cv.put(c, r, depth, gl, 0.85 * v + 0.03, 0.5 * v + 0.015, 0.22 * v + 0.005);
      }
    }
    void t;
  }

  // ---------------- mesas and far ridges (screen-space layers, depth tested) ----------------
  drawCliffs(cv: Canvas, cam: Cam, L: Light, camX: number, cw: number) {
    const cols = this.cols, rows = this.rows;
    const hz = cam.horizonRow();
    const D = this.D;
    for (let layer = 0; layer < 2; layer++) {
      const kk = layer === 0 ? this.kFar : this.kMid;
      const H = layer === 0 ? this.farH : this.midH;
      const depth = layer === 0 ? 90 : 45;
      const P = kk * D; // world period of this layer
      const hScale = rows * (layer === 0 ? 0.16 : 0.12);
      for (let c = 0; c < cols; c++) {
        const u = (c * cw + kk * camX) / P;
        const hgt = this.ridge(H, u, layer);
        const du = 0.004;
        const slope = this.ridge(H, u + du, layer) - this.ridge(H, u - du, layer);
        const top = hz - hgt * hScale * (this.peaks ? 1.5 : 1) - (layer === 1 ? 0 : rows * 0.02) + this.lift * (layer === 0 ? 0.3 : 0.6);
        const base = hz + (layer === 0 ? 2 : 4);
        const rt = Math.max(0, Math.floor(top));
        const lit = slope > 0 ? Math.min(1, slope * 18) : 0;
        const shadeFace = slope < 0 ? Math.min(1, -slope * 18) : 0;
        for (let r = rt; r <= base && r < rows; r++) {
          const idx = r * cols + c;
          if (cv.z[idx] <= depth) continue;
          const into = r - top;
          const sh = L.shaft(c, r);
          // texture: strata bands that wander, vertical grooves, crumbling dots
          const sv = (r - hz) * 0.5 + 1.3 * Math.sin(u * TAU * 7 + layer) + 0.6 * noise2p(u * 60, r * 0.15, 60);
          const band = sv - Math.floor(sv);
          const groove = noise2p(u * (layer === 0 ? 140 : 90), r * 0.08 + layer * 7, layer === 0 ? 140 : 90);
          let lum = (layer === 0 ? 0.05 : 0.07) + (layer === 0 ? 0.07 : 0.13) * lit - 0.03 * shadeFace + 0.3 * sh;
          lum *= 0.7 + 0.3 * smooth(base, top, r);
          let gl: number;
          const keep = ihash(((Math.floor(u * 4000) % 4000) + 4000) % 4000, r, 13 + layer);
          if (into < 1) { gl = lit > 0.2 ? GL.under : GL.dash; lum = lum * 1.6 + 0.05; }
          else if (keep > (this.peaks ? 0.2 : 0.45) + 0.9 * lit + 1.2 * sh) gl = 0;
          else if (groove > 0.8 && into > 2) gl = GL.pipe;
          else if (band < 0.16) gl = GL.dash;
          else if (layer === 1 && lum > 0.2) gl = ROCK[Math.min(ROCK.length - 1, Math.floor((lum - 0.2) * 14 + band * 1.5))];
          else if (band > 0.7) gl = GL.dot;
          else gl = 0;
          const warm = 0.5 + 0.5 * lit;
          const rr = lum * (layer === 0 ? 0.75 + 0.25 * warm : 0.95), gg = lum * (layer === 0 ? 0.42 + 0.14 * warm : 0.56 + 0.06 * warm), bb = lum * (layer === 0 ? 0.36 - 0.12 * warm : 0.24);
          cv.z[idx] = depth;
          cv.g.glyph[idx] = gl;
          cv.g.ink[idx * 3] = rr > 1 ? 1 : rr; cv.g.ink[idx * 3 + 1] = gg > 1 ? 1 : gg; cv.g.ink[idx * 3 + 2] = bb > 1 ? 1 : bb;
        }
      }
    }
  }
  /** Ridge height 0..1 at layer coordinate u (period 1): far ridges are jagged, near ones flat-topped mesas. */
  private ridge(H: Float32Array, u: number, layer: number): number {
    let v = 0;
    for (let i = 0; i < 8; i++) v += H[i * 2] * Math.sin(TAU * u * (i + 2) + H[i * 2 + 1]);
    v = v * 0.32 + 0.5;
    if (layer === 1 && !this.peaks) {
      // mesas: flatten the tops, steepen the walls
      const m = smooth(0.42, 0.56, v);
      return 0.15 + 0.85 * (0.75 * m + 0.25 * v * m) + 0.05 * Math.sin(TAU * u * 23);
    }
    return 0.35 + 0.65 * v;
  }

  // ---------------- sky: shaft streaks, haze and motes ----------------
  drawSky(cv: Canvas, cam: Cam, L: Light, t: number, loop: number) {
    const cols = this.cols, rows = this.rows;
    const hz = cam.horizonRow();
    // falling streaks inside the beams
    const fallTime = (t / loop) * 360;
    const driftTime = (t / loop) * 120;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const zz = cv.z[idx];
        if (zz < 1e8 && (cv.g.glyph[idx] !== 0 || zz < 6)) continue;
        const sh = L.shaft(c, r);
        // dusty haze above the horizon
        const hzv = smooth(hz - rows * 0.22, hz, r) * (r < hz + 2 ? 1 : 0);
        const stagger = ((c * 0.073 + r * 0.31) % 1) * 0.65 + 0.15;
        const drift = Math.floor(driftTime + stagger);
        if (sh > 0.12) {
          const fall = Math.floor(fallTime + stagger) % 180;
          // the moduli divide the shift per loop, so the pattern closes at the loop seam
          const p = ihash((((c - r + drift * 2) % 240) + 240) % 240, ((r - fall + 360) % 180), 77);
          if (p < 0.34 * sh) {
            const v = 0.07 + 0.3 * sh + 0.1 * hzv;
            cv.g.glyph[idx] = p < 0.05 * sh ? GL.back : GL.tick;
            cv.g.ink[idx * 3] = v; cv.g.ink[idx * 3 + 1] = v * 0.68; cv.g.ink[idx * 3 + 2] = v * 0.3;
            continue;
          }
        }
        if (hzv > 0.05) {
          const p = ihash((c + drift) % 120, r, 91);
          if (p < 0.08 * hzv) {
            const v = 0.05 + 0.1 * hzv + 0.1 * sh;
            cv.g.glyph[idx] = p < 0.03 * hzv ? GL.tilde : GL.dot;
            cv.g.ink[idx * 3] = v; cv.g.ink[idx * 3 + 1] = v * 0.55; cv.g.ink[idx * 3 + 2] = v * 0.25;
          }
        }
      }
    }
  }

  drawMotes(cv: Canvas, L: Light, t: number, loop: number) {
    const cols = this.cols, rows = this.rows, W = TAU / loop;
    const m = this.motes;
    for (let i = 0; i < m.length; i += 7) {
      const ph = m[i + 4];
      let x = m[i] + (m[i + 2] * t) / loop + 0.015 * Math.sin(W * 3 * t + ph) + this.wind * 0.0;
      let y = m[i + 1] + (m[i + 3] * t) / loop + 0.02 * Math.sin(W * 4 * t + ph * 1.3);
      x -= Math.floor(x); y -= Math.floor(y);
      const sx = x * cols, sy = y * rows;
      const sh = L.shaft(sx, sy);
      const tw = 0.5 + 0.5 * Math.sin(W * (5 + (i % 7)) * t + ph * 3);
      const near = m[i + 5] < 0;
      const v = (near ? 0.12 : 0.04) + 0.75 * sh * (0.4 + 0.6 * tw);
      if (v < 0.09) continue;
      const gl = sh > 0.55 && tw > 0.85 ? GL.star : sh > 0.4 && tw > 0.6 ? GL.plus : m[i + 6] < 0.5 ? GL.dot : GL.tick;
      cv.put(sx, sy, m[i + 5], gl, v, v * 0.74, v * 0.36);
    }
  }
}
