// Original scene for this project (not derived from any other work).
// The world of the earth dragon: dry cracked ground in plates, boulders and crystal clusters,
// layered mountains under an amber haze, slanting shafts of light with dust in them, and the
// slam: a ring of earth that heaves up and runs outwards, rock shards thrown up that fall back,
// and a cloud of dust. Cloud shadows drift over everything so nothing lit stays still.
import { Raster, CW as CW_, CH as CH_, lineGlyph as lineGlyph_ } from '../../dragon/raster.js';
import { clamp as clamp_, TAU as TAU_ } from '../../kit/math.js';
import { LOOP as LOOP_, W as W_, GL as GL_, PAL as PAL_, KEY as KEY_, VIEW as VIEW_, rampGlyph as rampGlyph_, noise as noise_, fbm as fbm_, h01 as h01_, sstep as sstep_, frac as frac_ } from './common.js';

const CW = CW_, CH = CH_, lineGlyph = lineGlyph_, clamp = clamp_, TAU = TAU_;
const LOOP = LOOP_, W = W_, GL = GL_, PAL = PAL_;
const rampGlyph = rampGlyph_, noise = noise_, fbm = fbm_, h01 = h01_, sstep = sstep_, frac = frac_;
const [KX, KY, KZ] = KEY_;
const [VX, VY, VZ] = VIEW_;

export interface CamState { yaw: number; pitch: number; scale: number; camD: number; x: number; y: number; z: number }

/** Drifting cloud shadow over the land: 0.55 (shade) .. 1.15 (sun), whole harmonics of the loop. */
export function sunAt(x: number, z: number, tt: number): number {
  const a = W * tt;
  const n = noise(x * 0.35 + 3.2 * Math.cos(a) + 40, z * 0.35 + 3.2 * Math.sin(a) + 9);
  return 0.55 + 0.6 * sstep(0.3, 0.7, n);
}

interface Boulder { x: number; z: number; R: number; seed: number; crystal: boolean }

export class World {
  private boulders: Boulder[] = [];
  private clusters: Float32Array; // x, z, size, seed
  private nCl: number;
  private motes: Float32Array;
  private nMotes: number;
  private shards: Float32Array; // angle, r0, vOut, vUp, t0, size
  private nSh = 0;
  slamX = 0; slamZ = 0; tSlam = -1; S = 1;
  private sh0 = 0; private sh1 = 0; private sh2 = 0; private shW = 6;
  /** Place the light shafts for this frame (diagonal bands drifting across the screen). */
  shafts(tt: number) {
    const a = W * tt, cols = this.cols;
    this.sh0 = 0.3 * cols + 0.18 * cols * Math.sin(a + 0.4); this.sh1 = 0.62 * cols + 0.15 * cols * Math.sin(2 * a + 2.1); this.sh2 = 0.92 * cols + 0.2 * cols * Math.sin(3 * a + 4.0);
    this.shW = Math.max(6, cols * 0.05);
  }
  /** Shaft intensity at a screen cell. */
  shaftAt(c: number, row: number): number {
    const q = c - row * 0.9, w = this.shW;
    const d0 = (q - this.sh0) / w, d1 = (q - this.sh1) / (w * 0.7), d2 = (q - this.sh2) / (w * 1.2);
    return (Math.exp(-d0 * d0) + 0.8 * Math.exp(-d1 * d1) + 0.9 * Math.exp(-d2 * d2)) * (1 - 0.6 * (row / this.rows));
  }
  constructor(private cols: number, private rows: number, private viewW: number, private gy: number, seed: number, avoid: (x: number, z: number) => number, private cellWorld: number) {
    let s = (seed | 0) * 7919 + 101;
    const rnd = () => { s = (s + 0x6d2b79f5) | 0; return h01(s, 41); };
    // boulders: placed off the path, more on wide canvases
    const nB = Math.max(4, Math.round(viewW * 1.1));
    for (let tries = 0; tries < 400 && this.boulders.length < nB; tries++) {
      const x = (rnd() - 0.5) * (viewW * 1.15 + 1);
      const z = -1.9 + rnd() * 6.5;
      const R = (0.22 + 0.4 * rnd() * rnd()) * (z > 3 ? 1.5 : 1);
      if (avoid(x, z) < R + 0.75) continue;
      let ok = true;
      for (const b of this.boulders) if (Math.hypot(b.x - x, b.z - z) < b.R + R + 0.3) { ok = false; break; }
      if (!ok) continue;
      this.boulders.push({ x, z, R, seed: Math.floor(rnd() * 1e6), crystal: rnd() < 0.45 });
    }
    // crystal clusters on the ground
    this.nCl = Math.max(3, Math.round(viewW * 0.8));
    this.clusters = new Float32Array(this.nCl * 4);
    for (let i = 0, tries = 0; i < this.nCl && tries < 400; tries++) {
      const x = (rnd() - 0.5) * (viewW * 1.1 + 1), z = -1.7 + rnd() * 5.5;
      if (avoid(x, z) < 0.6) continue;
      this.clusters[i * 4] = x; this.clusters[i * 4 + 1] = z; this.clusters[i * 4 + 2] = 0.12 + 0.16 * rnd(); this.clusters[i * 4 + 3] = Math.floor(rnd() * 1e5);
      i++;
    }
    // dust motes floating in the light
    this.nMotes = Math.round((cols * rows) / 70);
    this.motes = new Float32Array(this.nMotes * 4);
    for (let i = 0; i < this.nMotes * 4; i++) this.motes[i] = rnd();
    this.shards = new Float32Array(64 * 6);
  }

  /** Configure the slam: where, when and how big. Shard launches are fixed at create time. */
  setSlam(x: number, z: number, t: number, S: number, seed: number) {
    this.slamX = x; this.slamZ = z; this.tSlam = t; this.S = S;
    this.nSh = 56;
    for (let i = 0; i < this.nSh; i++) {
      const o = i * 6;
      this.shards[o] = (i / this.nSh) * TAU + 0.3 * (h01(i, seed) - 0.5);
      this.shards[o + 1] = (0.25 + 1.0 * h01(i, seed + 1)) * S; // launched where the ring passes
      this.shards[o + 2] = (0.5 + 1.1 * h01(i, seed + 2)) * S;
      this.shards[o + 3] = (2.2 + 2.4 * h01(i, seed + 3)) * Math.sqrt(S);
      this.shards[o + 4] = 0;
      this.shards[o + 5] = 0.4 + 0.6 * h01(i, seed + 4);
    }
  }

  /** Ring radius at time tau after the slam. */
  private ringR(tau: number) { return 0.3 * this.S + 2.1 * this.S * (1 - Math.exp(-1.25 * tau)); }

  /** 3D things: boulders, crystal clusters, the slam ring, shards and dust. */
  objects(r: Raster, tt: number, cam: CamState) {
    const out = r.out;
    const cw = this.cellWorld * (CW / CH);
    for (const b of this.boulders) {
      const R = b.R, cy = this.gy + R * 0.5;
      const sun = sunAt(b.x, b.z, tt);
      const nLat = clamp(Math.ceil((Math.PI * R) / (this.cellWorld * 0.45)), 5, 40);
      for (let i = 0; i <= nLat; i++) {
        const ph = -0.35 + (i / nLat) * (Math.PI / 2 + 0.35); // from a little below the equator to the top
        const cp = Math.cos(ph), sp = Math.sin(ph);
        const M = clamp(Math.ceil((TAU * R * cp) / (cw * 0.62)), 4, 96);
        for (let j = 0; j < M; j++) {
          const th = (j / M) * TAU;
          let nx = cp * Math.cos(th), ny = sp, nz = cp * Math.sin(th);
          // lumpy, faceted stone
          const lump = noise(th * 1.6 + b.seed % 97, ph * 2.2 + 3) - 0.5;
          const fac = noise(th * 3.3 + 7 + b.seed % 31, ph * 3.3);
          const rr = R * (1 + 0.28 * lump);
          if (nx * VX + ny * VY + nz * VZ < -0.25) continue;
          const x = b.x + nx * rr, y = cy + ny * rr * 0.85, z = b.z + nz * rr;
          if (y < this.gy) continue;
          if (!r.project(x, y, z, cam.x, cam.y, cam.z)) continue;
          // facet normals: tilt by the facet noise
          nx += (fac - 0.5) * 0.6; ny += (noise(ph * 4 + 1, th * 2 + b.seed % 13) - 0.5) * 0.6;
          const nl = Math.hypot(nx, ny, nz) || 1;
          const d = Math.max(0, (nx * KX + ny * KY + nz * KZ) / nl);
          const rim = 1 - Math.abs((nx * VX + ny * VY + nz * VZ) / nl);
          const shf = this.shaftAt(out[0] / CW, out[1] / CH);
          let lum = (0.06 + 0.62 * d * sun * (0.7 + 0.5 * shf) + 0.18 * rim * rim) * (0.85 + 0.3 * fac);
          // dim shaded stone shimmers with drifting dust so it never holds a glyph for long
          if (lum < 0.26 && frac((5 * tt) / LOOP + h01(Math.floor(out[0] / CW), Math.floor(out[1] / CH))) > 0.8) continue;
          const crackL = Math.abs(noise(th * 2.6 + b.seed % 53, ph * 3 + 11) - 0.5) < 0.035;
          let gl = rampGlyph(clamp(lum, 0, 1));
          if (crackL && lum > 0.12) { gl = lineGlyph(Math.cos(th * 3), Math.sin(ph * 4)); lum *= 0.5; }
          const k = 0.25 + 0.8 * clamp(lum, 0, 1);
          // stone: grey-brown with ochre where the sun hits
          const warm = d * sun;
          r.put(out[0], out[1], out[2], gl, k * (0.5 + 0.35 * warm), k * (0.38 + 0.2 * warm), k * (0.3 + 0.05 * warm));
        }
      }
      // crystals growing from the top of some boulders
      if (b.crystal) this.cluster(r, tt, cam, b.x + R * 0.1, cy + R * 0.75, b.z - R * 0.15, R * 0.55, b.seed);
    }
    for (let i = 0; i < this.nCl; i++) this.cluster(r, tt, cam, this.clusters[i * 4], this.gy, this.clusters[i * 4 + 1], this.clusters[i * 4 + 2], this.clusters[i * 4 + 3]);
    if (this.tSlam >= 0) this.slam(r, tt, cam);
  }

  /** A cluster of crystal shards, glinting in turn. */
  private cluster(r: Raster, tt: number, cam: CamState, x: number, y: number, z: number, size: number, seed: number) {
    const out = r.out;
    const n = 3 + (seed % 3);
    for (let i = 0; i < n; i++) {
      const a = h01(seed, i) * TAU, lean = 0.15 + 0.45 * h01(seed + 1, i);
      const len = size * (0.6 + 0.7 * h01(seed + 2, i));
      const dx = Math.cos(a) * lean, dz = Math.sin(a) * lean;
      const tx = x + dx * len, ty = y + len, tz = z + dz * len;
      // glints come round in turn, a few times per loop
      const g = frac((3 * tt) / LOOP + h01(seed + 3, i));
      const glint = g < 0.06 ? 1 - g / 0.06 : 0;
      // a shard goes dark for a moment four times per loop, as the light leaves it
      const dk = frac((4 * tt) / LOOP + h01(seed + 5, i));
      if (dk > 0.5 && dk < 0.6) continue;
      const k = 0.55 + 0.25 * Math.sin(W * 2 * tt + i) + 0.5 * glint;
      r.stroke(x, y, z, tx, ty, tz, PAL.crystal[0] * k, PAL.crystal[1] * k * 0.85, PAL.crystal[2] * k * 0.55, cam.x, cam.y, cam.z);
      if (r.project(tx, ty, tz, cam.x, cam.y, cam.z) && (glint > 0 || k > 0.7)) r.put(out[0], out[1], out[2] - 0.02, glint > 0.4 ? GL.star : GL.plus, 1, 0.96, 0.8 * k);
    }
  }

  /** The slam: an upheaved ring of earth running outwards, shards flying, dust rising. */
  private slam(r: Raster, tt: number, cam: CamState) {
    const tau = tt - this.tSlam;
    if (tau < 0 || tau > 7) return;
    const out = r.out, S = this.S;
    const R = this.ringR(tau);
    const H = 0.17 * S * Math.exp(-tau * 0.8) * sstep(0, 0.08, tau);
    const fade = 1 - sstep(4.5, 7, tau);
    // the ring: slabs of earth tilted up, lit on top
    if (H > 0.01) {
      const M = clamp(Math.ceil((TAU * R) / (this.cellWorld * 0.5)), 24, 900);
      for (let j = 0; j < M; j++) {
        const th = (j / M) * TAU;
        const c = Math.cos(th), s = Math.sin(th);
        const jag = noise(th * 9 + 3, 1.5);
        if (jag < 0.35) continue; // gaps between the slabs
        const h = H * (0.4 + jag);
        const steps = Math.max(2, Math.ceil(h / (this.cellWorld * 0.6)));
        for (let q = 0; q <= steps; q++) {
          const f = q / steps;
          const rr = R + (0.5 - f) * 0.12 * S; // slabs lean outwards
          const x = this.slamX + c * rr, y = this.gy + h * f, z = this.slamZ + s * rr * 0.9;
          if (!r.project(x, y, z, cam.x, cam.y, cam.z)) continue;
          const lit = 0.25 + 0.7 * f * Math.max(0, -c * 0.6 + 0.5) + 0.25 * f;
          if (q < steps && ((j + q) & 1)) continue; // a lattice of chunks, not a solid wall
          const gl = q === steps ? (h01(j, 5) < 0.5 ? GL.caret : (j & 1) ? GL.slash : GL.back) : q === 0 ? GL.underscore : rampGlyph(clamp(lit * 0.7, 0, 1));
          const k = (0.35 + 0.8 * lit) * fade;
          r.put(out[0], out[1], out[2], gl, PAL.sand[0] * k, PAL.sand[1] * k, PAL.sand[2] * k * 0.8);
        }
      }
    }
    // radial cracks inside the ring
    if (tau < 6) for (let i = 0; i < 14; i++) {
      const th = (i / 14) * TAU + 0.2 * h01(i, 9);
      const len = Math.min(R, (0.6 + 0.4 * h01(i, 8)) * 2.6 * S);
      const k = 0.5 * fade;
      r.stroke(this.slamX + Math.cos(th) * 0.15 * S, this.gy + 0.005, this.slamZ + Math.sin(th) * 0.15 * S, this.slamX + Math.cos(th) * len, this.gy + 0.005, this.slamZ + Math.sin(th) * len * 0.9, PAL.clay[0] * k, PAL.clay[1] * k, PAL.clay[2] * k, cam.x, cam.y, cam.z);
    }
    // shards: launched when the ring reaches them, ballistic, tumbling, then resting and sinking
    const g = 7.5 * S;
    for (let i = 0; i < this.nSh; i++) {
      const o = i * 6;
      const th = this.shards[o], r0 = this.shards[o + 1], vo = this.shards[o + 2], vu = this.shards[o + 3], sz = this.shards[o + 5];
      // time the ring reaches r0
      const x = 1 - (r0 - 0.3 * S) / (2.1 * S);
      const tl = x > 0.02 ? -Math.log(x) / 1.25 : 9;
      const ta = tau - tl;
      if (ta < 0) continue;
      const tFall = (2 * vu) / g;
      let rr: number, y: number, gl: number;
      if (ta < tFall) {
        rr = r0 + vo * ta; y = this.gy + vu * ta - 0.5 * g * ta * ta;
        const tumble = Math.floor(ta * 10 + i) & 3;
        gl = sz > 0.7 ? GL.hash : tumble === 0 ? GL.slash : tumble === 1 ? GL.dash : tumble === 2 ? GL.back : GL.pipe;
      } else {
        rr = r0 + vo * tFall; y = this.gy + 0.01;
        const rest = ta - tFall;
        if (rest > 3) continue;
        gl = rest < 1.5 ? GL.o : GL.dot;
      }
      const px = this.slamX + Math.cos(th) * rr, pz = this.slamZ + Math.sin(th) * rr * 0.9;
      if (!r.project(px, y, pz, cam.x, cam.y, cam.z)) continue;
      const k = 0.55 + 0.45 * sz;
      r.put(out[0], out[1], out[2], gl, PAL.plate[0] * k + 0.1, PAL.plate[1] * k + 0.05, PAL.plate[2] * k);
      if (sz > 0.75 && ta < tFall) r.put(out[0] + CW, out[1], out[2], GL.hash, PAL.plate2[0] * k, PAL.plate2[1] * k, PAL.plate2[2] * k);
    }
    // the dust cloud: rolling out behind the ring and rising, then settling
    const nd = 160;
    for (let i = 0; i < nd; i++) {
      const th = (i / nd) * TAU + 0.05 * h01(i, 2);
      const rr = this.ringR(Math.max(0, tau - 0.15 - 0.4 * h01(i, 3))) * (0.85 + 0.25 * h01(i, 4));
      const y = this.gy + (0.05 + 0.6 * h01(i, 5)) * S * sstep(0, 2.5, tau) * (0.5 + 0.5 * h01(i, 6)) + 0.05 * Math.sin(tau * 2 + i);
      const k = (0.5 - 0.35 * h01(i, 7)) * (1 - sstep(2.5, 6.5, tau)) * sstep(0, 0.25, tau);
      if (k < 0.04) continue;
      if (!r.project(this.slamX + Math.cos(th) * rr, y, this.slamZ + Math.sin(th) * rr * 0.9, cam.x, cam.y, cam.z)) continue;
      const gl = k > 0.35 ? GL.colon : k > 0.2 ? GL.dot : GL.comma;
      r.put(out[0], out[1], out[2] + 0.05, gl, PAL.sand[0] * k * 1.3, PAL.sand[1] * k * 1.2, PAL.sand[2] * k);
    }
  }

  /** Ground and sky for every cell nothing nearer has claimed, plus motes in the light. */
  fill(r: Raster, tt: number, cam: CamState, hx: number, hy: number) {
    const g = r.g, zb = r.z;
    const cols = this.cols, rows = this.rows;
    const f = cam.scale * cam.camD;
    const midX = (cols * CW) / 2, midY = (rows * CH) / 2;
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cx = Math.cos(cam.pitch), sx = Math.sin(cam.pitch);
    const vh = -Math.tan(cam.pitch);
    const rowV = CH / f;
    const gyr = this.gy - cam.y;
    const a = W * tt;
    const tau = this.tSlam >= 0 ? tt - this.tSlam : -1;
    const ringR = tau >= 0 && tau < 7 ? this.ringR(tau) : -1;
    // light shafts: diagonal bands drifting across the screen
    const sh0 = this.sh0, sh1 = this.sh1, sh2 = this.sh2, shW = this.shW;
    for (let row = 0; row < rows; row++) {
      const v = (midY - (row + 0.5) * CH) / f;
      const elev = v - vh;
      for (let c = 0; c < cols; c++) {
        const i = row * cols + c;
        if (zb[i] < 1e8) continue;
        const u = ((c + 0.5) * CW - midX) / f;
        // shaft intensity at this cell (diagonal from upper left)
        const q = c - row * 0.9;
        const d0 = (q - sh0) / shW, d1 = (q - sh1) / (shW * 0.7), d2 = (q - sh2) / (shW * 1.2);
        const shaft = (Math.exp(-d0 * d0) + 0.8 * Math.exp(-d1 * d1) + 0.9 * Math.exp(-d2 * d2)) * (1 - 0.6 * (row / rows));
        let gl = 0, cr = 0, cg = 0, cb = 0;
        if (elev < -0.003) {
          const den = cx * v + sx;
          if (den >= -1e-4) continue;
          const d = (gyr + sx * cam.camD) / den;
          if (d <= 0.2) continue;
          const y1 = v * d, z2 = d - cam.camD, x1 = u * d;
          const z1 = -sx * y1 + cx * z2;
          const X = cy * x1 - sy * z1 + cam.x;
          const Z = sy * x1 + cy * z1 + cam.z;
          const fade = 1 - sstep(4, 16, Z);
          const sun = sunAt(X, Z, tt) * (0.85 + 0.35 * shaft);
          // dry earth in plates: cells of a jittered grid, cracks between them
          const gx = X * 1.5, gz = Z * 0.62;
          const ix = Math.floor(gx), iz = Math.floor(gz);
          let d1 = 9, d2 = 9, id = 0;
          for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
            const cxp = ix + ox, czp = iz + oz;
            const jx = cxp + h01(cxp * 73 + 1, czp * 31 + 7), jz = czp + h01(cxp * 19 + 5, czp * 57 + 3);
            const dd = (gx - jx) * (gx - jx) + (gz - jz) * (gz - jz);
            if (dd < d1) { d2 = d1; d1 = dd; id = cxp * 977 + czp; } else if (dd < d2) d2 = dd;
          }
          const edge = Math.sqrt(d2) - Math.sqrt(d1);
          const plateTone = h01(id, 11);
          const grain = noise(X * 6 + 3, Z * 3);
          let lum = (0.05 + 0.1 * plateTone + 0.08 * grain) * sun * (0.35 + 0.65 * fade);
          // near the slam ring the ground is churned and bright with dust
          if (ringR > 0) { const dr = Math.hypot(X - this.slamX, (Z - this.slamZ) / 0.9) - ringR; lum += 0.25 * Math.exp(-dr * dr * 6) * (1 - sstep(3, 7, tau)); }
          // light from the dragon's surroundings: warm bounce under it
          const dxh = (c - hx) * 0.5, dyh = row - hy;
          lum += 0.05 * Math.exp(-(dxh * dxh + dyh * dyh) / 900);
          if (edge < 0.07 + 0.02 * (1 - fade)) continue; // the cracks stay black
          if (edge < 0.14 && lum > 0.06) {
            // the lip of the plate: a lit edge
            lum *= 1.4;
            gl = lum > 0.17 ? GL.underscore : GL.dot;
            if (gl === GL.dot && frac((5 * tt) / LOOP + h01(row, c)) > 0.75) continue; // faint lips flicker like the grit
          } else {
            if (lum < 0.085) continue;
            if (lum < 0.2 && frac((5 * tt) / LOOP + h01(c, row)) > 0.78) continue; // faint grit flickers
            gl = lum > 0.32 ? rampGlyph(lum * 0.7) : lum > 0.2 ? (grain > 0.72 ? GL.o : GL.semi) : lum > 0.14 ? (grain > 0.5 ? GL.colon : GL.comma) : GL.dot;
          }
          const k = clamp(lum * 2.3, 0, 1);
          cr = k * (0.8 + 0.2 * plateTone); cg = k * (0.55 + 0.1 * plateTone); cb = k * 0.3;
        } else {
          // sky: amber haze and three ranges of mountains, nearest lowest and darkest
          const ang = Math.atan(u) + cam.yaw;
          let drawn = false;
          for (let L = 0; L < 3 && !drawn; L++) {
            const par = (2 - L) * 0.015 * cam.x; // farther ranges move less
            const aa = ang + par;
            const hr = (L === 0 ? 0.03 : L === 1 ? 0.06 : 0.1) + (L === 0 ? 0.045 : L === 1 ? 0.06 : 0.07) * fbm(aa * (L === 0 ? 7 : L === 1 ? 4.5 : 3) + L * 17, 2.5 + L) + (L === 2 ? 0.03 * noise(aa * 20, 9) : 0);
            if (elev < hr) {
              drawn = true;
              const top = hr - elev;
              if (top < rowV * 1.05) {
                // the ridge: lit on slopes that face the sun (left)
                const hr2 = fbm((aa + 0.01) * (L === 0 ? 7 : L === 1 ? 4.5 : 3) + L * 17, 2.5 + L) - fbm((aa - 0.01) * (L === 0 ? 7 : L === 1 ? 4.5 : 3) + L * 17, 2.5 + L);
                const slope = hr2 * 3;
                gl = slope > 0.25 ? GL.slash : slope < -0.25 ? GL.back : GL.underscore;
                const k = (0.12 + 0.18 * (L === 0 ? 0.6 : L === 1 ? 0.8 : 1)) * (0.6 + 0.8 * shaft) * (slope > 0 ? 1.2 : 0.7);
                if (k < 0.12 && frac((4 * tt) / LOOP + h01(c, L)) > 0.7) continue;
                cr = k * 1.0; cg = k * 0.66; cb = k * 0.36;
              } else {
                // the body of the range: sparse texture, mist drifting across
                const mist = noise(c * 0.04 + 3 * Math.cos(a) + L * 5, row * 0.12 + 3 * Math.sin(a));
                const tex = noise(aa * 160 + L * 7, elev * 260);
                const val = tex * 0.6 + mist * 0.6 - 0.62 + 0.1 * L;
                if (val <= 0) continue;
                gl = val > 0.3 ? GL.colon : val > 0.15 ? GL.dot : GL.comma;
                const k = (0.07 + 0.12 * val) * (0.7 + 0.6 * shaft) * (1 - 0.25 * L);
                cr = k * 1.0; cg = k * 0.62; cb = k * 0.38;
              }
            }
          }
          if (!drawn) {
            // amber haze: thin near the horizon, specks of dust in the shafts higher up
            const ex = elev;
            const haze = Math.exp(-ex / 0.06);
            const hv = h01(c * 7 + (row << 12), Math.floor((tt * 3) % (LOOP * 3)));
            if (hv > haze * 0.35 + shaft * 0.08) continue;
            gl = hv < shaft * 0.03 ? GL.quote : GL.dot;
            const k = 0.07 + 0.12 * haze + 0.1 * shaft;
            cr = k * 1.1; cg = k * 0.72; cb = k * 0.38;
          }
        }
        g.glyph[i] = gl;
        g.ink[i * 3] = cr < 1 ? cr : 1; g.ink[i * 3 + 1] = cg < 1 ? cg : 1; g.ink[i * 3 + 2] = cb < 1 ? cb : 1;
      }
    }
    // dust motes: float in the air and show where the light shafts catch them
    const m = this.motes;
    for (let i = 0; i < this.nMotes; i++) {
      const k = 1 + (i % 3);
      const y = frac(m[i * 4 + 1] - (k * tt) / LOOP + 0.02 * Math.sin(a * 5 + i));
      const x = frac(m[i * 4] + 0.015 * Math.sin(a * 3 + i * 1.7) + (i & 1 ? tt / LOOP : 0));
      const c = Math.floor(x * cols), row = Math.floor(y * rows);
      const idx = row * cols + c;
      if (zb[idx] < 1e7) continue;
      const q = c - row * 0.9;
      const d0 = (q - sh0) / shW, d1 = (q - sh1) / (shW * 0.7), d2 = (q - sh2) / (shW * 1.2);
      const shaft = Math.exp(-d0 * d0) + 0.8 * Math.exp(-d1 * d1) + 0.9 * Math.exp(-d2 * d2);
      if (shaft < 0.25) continue;
      const tw = 0.6 + 0.4 * Math.sin(a * 17 + i);
      const kk = (0.2 + 0.45 * shaft * m[i * 4 + 2]) * tw;
      g.glyph[idx] = m[i * 4 + 3] > 0.8 ? GL.star : m[i * 4 + 3] > 0.5 ? GL.quote : GL.dot;
      g.ink[idx * 3] = clamp(kk * 1.1, 0, 1); g.ink[idx * 3 + 1] = clamp(kk * 0.8, 0, 1); g.ink[idx * 3 + 2] = clamp(kk * 0.45, 0, 1);
    }
  }
}
