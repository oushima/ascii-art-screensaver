// Original scene for this project (not derived from any other work).
// Drawing one glossy heart: rotate the surface table, swell it with the beat (a ripple runs from the
// top down to the apex), z-test per cell, then light it: key light, two speculars, violet rim from
// behind, engraved contour hatching in the shadow and coronary vessels that flash with each beat.
import { RAMP, CW, CH, lineGlyph, type Raster } from '../../dragon/raster.js';
import { glyphId } from '../../kit/math.js';
import { Y_MIN, Y_MAX, Y_MID, type HeartSurface, type Vessels } from './surface.js';

const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const NR = RAMP_G.length;
const G_HASH = glyphId('#');
/** Far hearts' facet letters, darkest step first; two per step, alternating in tiles on the surface. */
const FACET_G = Uint8Array.from([...':.=-oc&8@B'].map(glyphId));
/** Far heart tints: body r, g, b then outline r, g, b. */
const TINTS = Float32Array.from([
  1.0, 0.3, 0.48, 1.0, 0.78, 0.86, // rose
  0.9, 0.22, 0.85, 1.0, 0.72, 1.0, // magenta
  1.0, 0.46, 0.2, 1.0, 0.86, 0.62, // coral
  0.6, 0.38, 1.0, 0.84, 0.78, 1.0, // violet
]);

// lights in view space (x right, y up, z away from the viewer)
const norm = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const [FX, FY, FZ] = norm(0.45, -0.55, -0.7); // warm fill from below right
const [L2X, L2Y, L2Z] = norm(0.75, 0.35, -0.5); // small second light, right
const [H2X, H2Y, H2Z] = norm(L2X, L2Y, L2Z - 1);
const [BX, BY, BZ] = norm(0.55, 0.35, 0.75); // back light for the rim

export interface HeartParams {
  x: number; y: number; z: number; // centre in world units
  size: number; // world units per local unit
  yaw: number; pitch: number; roll: number;
  swell: number; // 0..1.3 from Rhythm.swell
  lubAge: number; // seconds since the last lub (drives the ripple and the vessel flash)
  dubDelay: number;
  dim: number; // 1 for the hero, less for far hearts
  fog: number; // 0..1 shift towards violet haze for far hearts
  stride: number; // use every stride-th surface point
  vessels: boolean;
  /** Key light drift (radians): the light pooling on the heart wanders over the loop. */
  lightA: number; lightB: number;
  /** -1 for the hero's own colours; 0..3 picks a far heart's tint (rose, magenta, coral, violet). */
  tint: number;
  /** Width factor of the shape (1 = as modelled). */
  slim: number;
}

/** Brightness to letter: linear in the body, a soft shoulder above 0.6 so only true glints reach the heaviest letters. */
function tone(l: number): number {
  return l < 0.6 ? l : 0.6 + 0.4 * (1 - Math.exp(-(l - 0.6) * 2.2));
}

const kick = (x: number, tau: number) => (x <= 0 ? 0 : (x / tau) * Math.exp(1 - x / tau));

export class HeartPainter {
  private ripple = new Float32Array(65);
  private m = new Float64Array(9);
  private L = new Float64Array(3);
  private G_PIPE = glyphId('|');

  private setRot(yaw: number, pitch: number, roll: number) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const m = this.m;
    // columns = images of the local axes under yaw (Y), then pitch (X), then roll (Z)
    // local X: (cy, 0, -sy) after yaw
    m[0] = cr * cy - sr * (sp * sy); m[3] = sr * cy + cr * (sp * sy); m[6] = -cp * sy;
    // local Y: (0, 1, 0) after yaw
    m[1] = -sr * cp; m[4] = cr * cp; m[7] = sp;
    // local Z: (sy, 0, cy) after yaw
    m[2] = cr * sy - sr * (-sp * cy); m[5] = sr * sy + cr * (-sp * cy); m[8] = cp * cy;
  }

  draw(r: Raster, surf: HeartSurface, ves: Vessels | null, P: HeartParams) {
    this.setRot(P.yaw, P.pitch, P.roll);
    const m = this.m;
    const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7], m8 = m[8];
    // swell per height: the whole heart swells, and a ripple runs from the top to the apex
    const rip = this.ripple;
    for (let k = 0; k <= 64; k++) {
      const h = k / 64; // 0 apex .. 1 top
      const lag = (1 - h) * 0.15;
      const rp = 0.045 * kick(P.lubAge - lag, 0.05) + 0.03 * kick(P.lubAge - P.dubDelay - lag * 0.8, 0.05);
      // the apex squeezes a little while the top swells: the heart wrings
      rip[k] = P.size * (1 + 0.055 * P.swell + rp * (0.4 + h) - 0.02 * P.swell * (1 - h));
    }
    const g = r.g, zb = r.z, cols = g.cols, rows = g.rows;
    const scale = r.scale, camD = r.camD, midX = r.midX, midY = r.midY;
    // key light: upper left, in front, wandering a little; its half vector with the view direction (0,0,-1)
    let LX = -0.45 + P.lightA, LY = 0.62 + P.lightB, LZ = -0.8;
    let ln = Math.hypot(LX, LY, LZ); LX /= ln; LY /= ln; LZ /= ln;
    let HX = LX, HY = LY, HZ = LZ - 1;
    ln = Math.hypot(HX, HY, HZ); HX /= ln; HY /= ln; HZ /= ln;
    this.L[0] = LX; this.L[1] = LY; this.L[2] = LZ;
    const pts = surf.pts, n = surf.n, st = P.stride;
    const dim = P.dim, fog = P.fog, tint = P.tint, slim = P.slim;
    const flush = 0.07 * Math.min(1.2, P.swell);
    const invH = 64 / (Y_MAX - Y_MIN);
    const glyph = g.glyph, ink = g.ink;
    const hatchOn = P.size * scale > 60; // only where the hatching can be read
    for (let i = 0; i < n; i += st) {
      const o = i * 6;
      const nx = pts[o + 3], ny = pts[o + 4], nz = pts[o + 5];
      const vz = m6 * nx + m7 * ny + m8 * nz;
      if (vz > 0.22) continue; // faces away
      const ly = pts[o + 1];
      let hk = (ly - Y_MIN) * invH;
      hk = hk < 0 ? 0 : hk > 64 ? 64 : hk;
      const s = rip[hk | 0];
      const lx = pts[o] * s * slim, lyy = (ly - Y_MID) * s, lz = pts[o + 2] * s;
      const wx = P.x + m0 * lx + m1 * lyy + m2 * lz;
      const wy = P.y + m3 * lx + m4 * lyy + m5 * lz;
      const wz = P.z + m6 * lx + m7 * lyy + m8 * lz;
      const depth = camD + wz;
      if (depth < 0.2) continue;
      const sh = (scale * camD) / depth;
      const c = Math.floor((midX + sh * wx) / CW), rr = Math.floor((midY - sh * wy) / CH);
      if (c < 0 || rr < 0 || c >= cols || rr >= rows) continue;
      const ci = rr * cols + c;
      if (wz >= zb[ci]) continue;
      zb[ci] = wz;
      const vx = m0 * nx + m1 * ny + m2 * nz, vy = m3 * nx + m4 * ny + m5 * nz;
      // lighting
      const nd = vx * LX + vy * LY + vz * LZ;
      const diff = nd > 0 ? nd : 0;
      const wrap = 0.5 + 0.5 * nd;
      const h = hk / 64;
      const fd = vx * FX + vy * FY + vz * FZ;
      let lum = 0.03 + 0.5 * diff * Math.sqrt(diff) + 0.1 * wrap * wrap + (fd > 0 ? 0.2 * fd : 0) + flush;
      const nh = vx * HX + vy * HY + vz * HZ;
      const nh2 = vx * H2X + vy * H2Y + vz * H2Z;
      let spec = 0;
      // tight glints: exponent 128 for the key, 64 for the second light; a soft sheen around them
      let q = nh * nh; q *= q; q *= q; q *= q; q *= q; // nh^32
      const n32 = nh > 0 ? q : 0;
      if (nh > 0.95) { q *= q; q *= q; spec = q * 1.15; }
      let spec2 = 0;
      if (nh2 > 0.93) { let p = nh2 * nh2; p *= p; p *= p; p *= p; p *= p; p *= p; spec2 = p * 0.6; }
      const sheen = 0.2 * n32;
      const az = vz < 0 ? -vz : vz;
      const edge = 1 - az;
      const back = vx * BX + vy * BY + vz * BZ + 0.35;
      const rim = back > 0 ? edge * edge * edge * back * 0.9 : 0;
      // base colour: deep red at the apex to pink at the lobes, darker and more saturated in shadow
      const top = h * h;
      let br = 0.86 + 0.14 * top, bg = 0.04 + 0.3 * top, bb = 0.13 + 0.34 * top;
      const sh2 = lum > 1 ? 1 : lum;
      const dk = 1 - sh2;
      br = br * (1 - dk * 0.5); bg = bg * (1 - dk * 0.85); bb = bb * (1 - dk * 0.55);
      const kk = 0.36 + 0.95 * sh2;
      const sp = spec + spec2;
      let cr = br * kk + sp + 0.62 * rim + sheen * 0.9;
      let cg = bg * kk + sp * 0.9 + 0.26 * rim + sheen * 0.35;
      let cb = bb * kk + sp * 0.94 + 0.95 * rim + sheen * 0.5;
      lum = lum + sp + 0.55 * rim + sheen;
      let gl: number;
      if (az < 0.17) {
        // silhouette: a line along the outline, lit by the rim
        gl = lineGlyph(vy, vx);
        cr = 0.5 * cr + 0.4 * (0.55 + rim); cg = 0.5 * cg + 0.15 * (0.4 + rim); cb = 0.5 * cb + 0.5 * (0.5 + rim);
      } else if (hatchOn && lum < 0.3 && lum > 0.05) {
        // engraved hatching along height contours in the shadow, thinning out towards the light
        const band = ly * 6.5 - Math.floor(ly * 6.5);
        if (band < 0.2 * (1.3 - lum * 2.5)) {
          // contour tangent = normal x up (in view space)
          const tx = vy * m7 - vz * m4, ty = vz * m1 - vx * m7;
          gl = lineGlyph(tx, -ty);
          cr *= 0.85; cg *= 0.6; cb *= 0.8;
        } else {
          gl = RAMP_G[Math.min(NR - 1, ((1 - tone(lum)) * (NR - 1) * 0.94) | 0)];
        }
      } else {
        gl = RAMP_G[Math.min(NR - 1, ((1 - tone(lum)) * (NR - 1) * 0.94) | 0)];
      }
      if (tint >= 0) {
        // far hearts: a crisp bright outline and faceted shading (five flat steps, a letter each)
        const T = tint * 6;
        if (az < 0.26) {
          gl = lineGlyph(vy, vx);
          const k = 0.85 + 0.35 * rim + 0.6 * flush;
          cr = TINTS[T + 3] * k; cg = TINTS[T + 4] * k; cb = TINTS[T + 5] * k;
        } else {
          const li = tone(lum);
          const step = li < 0.2 ? 0 : li < 0.34 ? 1 : li < 0.5 ? 2 : li < 0.7 ? 3 : 4;
          const tile = pts[o] * 4.1 + ly * 3.3 + pts[o + 2] * 2.7;
          gl = FACET_G[step * 2 + ((tile - Math.floor(tile)) < 0.5 ? 0 : 1)];
          const k = 0.26 + 0.19 * step + 0.4 * flush;
          cr = TINTS[T] * k + sp * 0.9; cg = TINTS[T + 1] * k + sp * 0.85; cb = TINTS[T + 2] * k + sp * 0.9;
        }
        if (fog > 0) { const f = fog * 0.35; cr = cr * (1 - f) + 0.2 * f; cg = cg * (1 - f) + 0.06 * f; cb = cb * (1 - f) + 0.3 * f; }
      }
      cr *= dim; cg *= dim; cb *= dim;
      glyph[ci] = gl;
      const ii = ci * 3;
      ink[ii] = cr > 1 ? 1 : cr; ink[ii + 1] = cg > 1 ? 1 : cg; ink[ii + 2] = cb > 1 ? 1 : cb;
    }
    if (ves && P.vessels) this.drawVessels(r, ves, P);
    void this.G_PIPE;
  }

  private drawVessels(r: Raster, ves: Vessels, P: HeartParams) {
    const m = this.m;
    const g = r.g, zb = r.z, cols = g.cols, rows = g.rows;
    const scale = r.scale, camD = r.camD, midX = r.midX, midY = r.midY;
    const pts = ves.pts;
    const rip = this.ripple;
    const invH = 64 / (Y_MAX - Y_MIN);
    // a pulse of light runs down the tree after each lub, a softer one after the dub
    const front1 = P.lubAge * 2.6, front2 = (P.lubAge - P.dubDelay) * 2.6;
    let pc = 0, pr = 0, pz = 0, pv = false;
    for (let v = 0; v < ves.starts.length - 1; v++) {
      pv = false;
      for (let i = ves.starts[v]; i < ves.starts[v + 1]; i++) {
        const o = i * 8;
        const nx = pts[o + 3], ny = pts[o + 4], nz = pts[o + 5];
        const vz = m[6] * nx + m[7] * ny + m[8] * nz;
        const ly = pts[o + 1];
        let hk = (ly - Y_MIN) * invH;
        hk = hk < 0 ? 0 : hk > 64 ? 64 : hk;
        const s = rip[hk | 0];
        const lx = pts[o] * s * P.slim, lyy = (ly - Y_MID) * s, lz = pts[o + 2] * s;
        const wx = P.x + m[0] * lx + m[1] * lyy + m[2] * lz;
        const wy = P.y + m[3] * lx + m[4] * lyy + m[5] * lz;
        const wz = P.z + m[6] * lx + m[7] * lyy + m[8] * lz;
        const sh = (scale * camD) / (camD + wz);
        const px = midX + sh * wx, py = midY - sh * wy;
        if (vz > -0.12) { pv = false; continue; }
        if (pv) {
          const dx = px - pc, dy = py - pr;
          const gl = lineGlyph(dx, dy);
          const sAlong = pts[o + 6], w = pts[o + 7];
          const d1 = (sAlong - front1) / 0.16, d2 = (sAlong - front2) / 0.14;
          const flash = (front1 > -0.1 && front1 < 4 ? Math.exp(-d1 * d1) : 0) + (front2 > -0.1 && front2 < 4 ? 0.6 * Math.exp(-d2 * d2) : 0);
          const vx = m[0] * nx + m[1] * ny + m[2] * nz, vy = m[3] * nx + m[4] * ny + m[5] * nz;
          const nd = vx * this.L[0] + vy * this.L[1] + vz * this.L[2];
          const lit = 0.25 + 0.5 * (nd > 0 ? nd : 0);
          const k = P.dim * (0.55 + 0.45 * w);
          const cr = (0.5 * lit + 1.0 * flash) * k, cg = (0.04 * lit + 0.75 * flash) * k, cb = (0.22 * lit + 0.85 * flash) * k;
          const nstep = Math.max(1, Math.ceil(Math.max(Math.abs(dx) / CW, Math.abs(dy) / CH) * 1.5));
          for (let j = 1; j <= nstep; j++) {
            const q = j / nstep;
            const c = Math.floor((pc + dx * q) / CW), rr = Math.floor((pr + dy * q) / CH);
            if (c < 0 || rr < 0 || c >= cols || rr >= rows) continue;
            const ci = rr * cols + c;
            const zz = pz + (wz - pz) * q - 0.004;
            if (zz >= zb[ci] + 0.02) continue; // hidden behind another part
            zb[ci] = Math.min(zb[ci], zz);
            if (flash < 0.12) {
              // at rest a vessel is a darker vein in the surface, letters unchanged
              if (g.glyph[ci]) { const d = 0.84 - 0.08 * w; g.ink[ci * 3] *= d; g.ink[ci * 3 + 1] *= d * 0.8; g.ink[ci * 3 + 2] *= d * 1.05; }
              continue;
            }
            g.glyph[ci] = flash > 0.5 && w > 0.7 ? G_HASH : gl;
            g.ink[ci * 3] = cr > 1 ? 1 : cr; g.ink[ci * 3 + 1] = cg > 1 ? 1 : cg; g.ink[ci * 3 + 2] = cb > 1 ? 1 : cb;
          }
        }
        pc = px; pr = py; pz = wz; pv = true;
      }
    }
  }
}
