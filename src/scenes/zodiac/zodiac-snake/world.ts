// Original scene for this project (not derived from any other work).
// The volcanic world of the fire snake: black basalt ground split by glowing lava cracks, a smoking
// volcano ridge on the horizon, rising embers, falling ash and heat shimmer. Everything that glows
// drifts, flows or flickers, so no lit cell stays the same for long.
import { Raster, CW as CW_, CH as CH_, lineGlyph as lineGlyph_ } from '../../dragon/raster.js';
import { clamp as clamp_ } from '../../kit/math.js';

const CW = CW_, CH = CH_, lineGlyph = lineGlyph_, clamp = clamp_;
import { LOOP as LOOP_, W as W_, GL as GL_, rampGlyph as rampGlyph_, noise as noise_, fbm as fbm_, h01 as h01_, sstep as sstep_, frac as frac_ } from './common.js';

const LOOP = LOOP_, W = W_, GL = GL_;
const rampGlyph = rampGlyph_, noise = noise_, fbm = fbm_, h01 = h01_, sstep = sstep_, frac = frac_;

export interface CamState { yaw: number; pitch: number; scale: number; camD: number; x: number; y: number; z: number }
export interface Lights { hx: number; hy: number; rear: number; fire: number; fx: number; fy: number }

const ASH_G = [GL.dot, GL.comma, GL.tick, GL.dot];

export class World {
  private nEmb: number;
  private emb: Float32Array; // per ember: x, z, cycles, offset, speed, size
  private nAsh: number;
  private ash: Float32Array;
  private volc: number; // panorama angle of the volcano
  constructor(private cols: number, private rows: number, private viewW: number, private gy: number, seed: number) {
    let s = (seed | 0) * 7919 + 13;
    const rnd = () => { s = (s + 0x6d2b79f5) | 0; return h01(s, 77); };
    this.nEmb = Math.round((cols * rows) / 78);
    this.emb = new Float32Array(this.nEmb * 6);
    for (let i = 0; i < this.nEmb; i++) {
      this.emb[i * 6] = (rnd() - 0.5) * (viewW * 1.3 + 2);
      this.emb[i * 6 + 1] = -1.6 + Math.pow(rnd(), 1.4) * 9;
      this.emb[i * 6 + 2] = 3 + Math.floor(rnd() * 7); // whole cycles per loop
      this.emb[i * 6 + 3] = rnd();
      this.emb[i * 6 + 4] = 0.25 + 0.4 * rnd();
      this.emb[i * 6 + 5] = rnd();
    }
    this.nAsh = Math.round((cols * rows) / 160);
    this.ash = new Float32Array(this.nAsh * 4);
    for (let i = 0; i < this.nAsh; i++) { this.ash[i * 4] = rnd(); this.ash[i * 4 + 1] = rnd(); this.ash[i * 4 + 2] = 2 + Math.floor(rnd() * 3); this.ash[i * 4 + 3] = rnd(); }
    this.volc = (rnd() - 0.5) * 0.3 + 0.12;
  }

  /** Embers rising from the cracks and ash falling, as 3D points with depth. */
  particles(r: Raster, tt: number, cam: CamState) {
    const out = r.out;
    const e = this.emb;
    for (let i = 0; i < this.nEmb; i++) {
      const k = e[i * 6 + 2];
      const ph = (k * tt) / LOOP + e[i * 6 + 3];
      const cyc = Math.floor(ph), f = ph - cyc;
      const life = 0.55 + 0.4 * e[i * 6 + 5];
      if (f > life) continue;
      const age = (f / life) * (LOOP / k) * 0.8;
      const cid = ((cyc % k) + k) % k;
      const x0 = e[i * 6] + (h01(i, cid) - 0.5) * 1.5;
      const z0 = e[i * 6 + 1] + (h01(i + 999, cid) - 0.5) * 0.8;
      const sp = e[i * 6 + 4];
      const x = x0 + 0.18 * age + 0.12 * Math.sin(age * 1.7 + i);
      const y = this.gy + 0.03 + sp * age * (1 + 0.15 * Math.sin(age * 3 + i * 0.7));
      const z = z0 + 0.06 * Math.sin(age * 1.3 + i * 2.1);
      if (!r.project(x, y, z, cam.x, cam.y, cam.z)) continue;
      const heat = 1 - f / life;
      const tw = 0.75 + 0.25 * Math.sin(age * 9 + i);
      const gl = heat > 0.75 ? GL.star : heat > 0.45 ? GL.plus : heat > 0.2 ? GL.quote : GL.dot;
      const k2 = (0.45 + 0.6 * heat) * tw * (z0 > 5 ? 0.6 : 1);
      r.put(out[0], out[1], out[2], gl, 1.0 * k2, (0.25 + 0.6 * heat * heat) * k2, 0.1 * heat * k2);
    }
    // ash flakes drifting down, in screen space
    const a = this.ash;
    for (let i = 0; i < this.nAsh; i++) {
      const k = a[i * 4 + 2];
      const y = frac(a[i * 4 + 1] + (k * tt) / LOOP);
      const x = frac(a[i * 4] + 0.012 * Math.sin(W * 3 * tt + i) + (tt / LOOP) * (i % 3 === 0 ? 1 : 0));
      const c = Math.floor(x * this.cols), rr = Math.floor(y * this.rows);
      const idx = rr * this.cols + c;
      if (r.z[idx] < 1e8) continue;
      const g = r.g;
      g.glyph[idx] = ASH_G[(i + Math.floor(y * 40)) & 3];
      const v = 0.16 + 0.12 * a[i * 4 + 3];
      g.ink[idx * 3] = v * 1.05; g.ink[idx * 3 + 1] = v * 0.92; g.ink[idx * 3 + 2] = v * 0.88;
      r.z[idx] = 1e7;
    }
  }

  /** Ground and sky for every cell nothing nearer has claimed. */
  fill(r: Raster, tt: number, cam: CamState, L: Lights) {
    const g = r.g, z = r.z;
    const cols = this.cols, rows = this.rows;
    const f = cam.scale * cam.camD;
    const midX = r.midX, midY = r.midY;
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cx = Math.cos(cam.pitch), sx = Math.sin(cam.pitch);
    const vh = -Math.tan(cam.pitch); // horizon height in view units
    const rowV = CH / f;
    const gyr = this.gy - cam.y;
    // lava flow and pulse: whole harmonics of the loop
    const fc = 2.6 * Math.cos(W * tt), fs = 2.6 * Math.sin(W * tt);
    const pulse = 0.85 + 0.15 * Math.sin(4 * W * tt);
    const shimT = 23 * W * tt;
    const volc = this.volc;
    const smx = 4.5 * Math.cos(W * tt) + 1.2 * Math.cos(3 * W * tt + 1), smy = 4.5 * Math.sin(W * tt) + 1.2 * Math.sin(3 * W * tt + 1) - 0.0;
    const erupt = 0.6 + 0.4 * Math.sin(2 * W * tt + 0.5) * Math.sin(5 * W * tt);
    for (let row = 0; row < rows; row++) {
      const v = (midY - (row + 0.5) * CH) / f;
      const elev = v - vh;
      const shimRow = Math.sin(row * 0.83 - shimT) * 0.5 + Math.sin(row * 0.31 + 2 * shimT * 0.5 + 1) * 0.3;
      for (let c = 0; c < cols; c++) {
        const i = row * cols + c;
        if (z[i] < 1e8) continue;
        const u = ((c + 0.5) * CW - midX) / f;
        let gl = 0, cr = 0, cg = 0, cb = 0;
        if (elev < -0.004) {
          // ground: intersect the view ray with the ground plane
          const den = cx * v + sx;
          if (den >= -1e-4) continue;
          const d = (gyr + sx * cam.camD) / den;
          if (d <= 0.2) continue;
          const y1 = v * d, z2 = d - cam.camD, x1 = u * d;
          const z1 = -sx * y1 + cx * z2;
          let X = cy * x1 - sy * z1 + cam.x;
          const Z = sy * x1 + cy * z1 + cam.z;
          const dist = z2 + cam.camD;
          // heat shimmer: the far ground wavers sideways
          X += shimRow * 0.012 * Math.min(dist, 14);
          const fade = 1 - sstep(3, 13, Z);
          // two crack networks: the 0.5 isolines of two noises, with an even width from the gradient
          const ax = X * 0.7 + 11.3, az = Z * 0.3 + 3.1;
          const n = noise(ax, az);
          const gx = (noise(ax + 0.03, az) - n) * (0.62 / 0.03), gz = (noise(ax, az + 0.03) - n) * (0.3 / 0.03);
          const d1 = Math.abs(n - 0.5) / (Math.hypot(gx, gz) + 0.05);
          const bx = X * 1.6 + 40.2, bz = Z * 0.6 + 17.7;
          const n2 = noise(bx, bz);
          const hx = (noise(bx + 0.03, bz) - n2) * (1.5 / 0.03), hz = (noise(bx, bz + 0.03) - n2) * (0.6 / 0.03);
          const d2 = Math.abs(n2 - 0.5) / (Math.hypot(hx, hz) + 0.05);
          const wid = 0.028 + 0.005 * dist;
          const c1 = 1 - sstep(wid * 0.35, wid, d1);
          const c2 = (1 - sstep(wid * 0.25, wid * 0.65, d2)) * 0.8 * sstep(0.45, 0.7, noise(X * 0.5 + 3, Z * 0.5)) * fade;
          const crack = Math.max(c1 * (0.35 + 0.65 * fade), c2);
          const flow = (0.45 + 0.55 * noise(X * 1.4 + fc, Z * 1.4 + fs)) * pulse;
          const halo = Math.max(Math.exp(-d1 / 0.16), 0.6 * Math.exp(-d2 / 0.1) * sstep(0.45, 0.7, noise(X * 0.5 + 3, Z * 0.5))) * (0.3 + 0.7 * fade);
          // light of the snake's flames and of the strike on the ground nearby (screen space)
          const dxh = (c - L.hx) * 0.55, dyh = (row - L.hy) * 0.9;
          const headLight = Math.exp(-(dxh * dxh + dyh * dyh) / (350 + 350 * L.rear));
          let warm = headLight * (0.06 + 0.12 * L.rear);
          if (L.fire > 0) { const dx = (c - L.fx) * 0.5, dy = row - L.fy; warm += L.fire * 0.3 * Math.exp(-(dx * dx + dy * dy) / 300); }
          if (crack > 0.3) {
            const heat = clamp(crack * flow * (0.7 + 0.3 * fade), 0, 1);
            // the crack is drawn with the slash that follows it on the screen
            const tx = c1 >= c2 ? -gz : -hz, tz = c1 >= c2 ? gx : hx;
            const tl = Math.hypot(tx, tz) || 1;
            r.project(X + (tx / tl) * 0.08, this.gy, Z + (tz / tl) * 0.08, cam.x, cam.y, cam.z);
            const sx0 = r.out[0], sy0 = r.out[1];
            r.project(X - (tx / tl) * 0.08, this.gy, Z - (tz / tl) * 0.08, cam.x, cam.y, cam.z);
            gl = heat > 0.3 ? lineGlyph(r.out[0] - sx0, r.out[1] - sy0) : GL.tilde;
            if (gl === GL.dash) gl = heat > 0.72 ? GL.eq : heat > 0.48 ? GL.dash : GL.tilde;
            // The rock gives back a dull red glow while exposed scales catch the hot light.
            const k = (0.16 + 0.58 * heat) * (0.4 + 0.6 * fade) * (1 - 0.52 * headLight);
            cr = k; cg = k * (0.16 + 0.7 * heat * heat); cb = k * 0.1 * heat * heat;
          } else {
            const grain = fbm(X * 3.3 + 7, Z * 1.4 + 2);
            const lit = halo * flow * 0.38 + warm;
            const smoke = 0.55 + 0.9 * noise(X * 1.3 + 2.4 * Math.cos(2 * W * tt) + 50, Z * 0.5 + 2.4 * Math.sin(2 * W * tt)); // drifting smoke shadow
            const lum = ((0.02 + 0.13 * grain * grain * grain) * (0.3 + 0.7 * fade) + lit * grain * grain * 1.3) * smoke;
            if (lum < 0.07) continue;
            // the faintest grit flickers in and out like drifting soot, so no dot holds a cell for long
            if (lum < 0.12 && frac((4 * tt) / LOOP + h01(c, row)) > 0.8) continue;
            gl = lum > 0.4 ? rampGlyph(lum * 0.7) : lum > 0.27 ? (grain > 0.7 ? GL.o : GL.semi) : lum > 0.16 ? (grain > 0.5 ? GL.colon : GL.comma) : lum > 0.11 ? GL.comma : GL.dot;
            const wl = clamp(lit * 2.2, 0, 1);
            cr = lum * (0.8 + 0.9 * wl); cg = lum * (0.6 + 0.1 * wl); cb = lum * (0.6 - 0.45 * wl);
          }
        } else {
          // sky: the volcano ridge on the horizon, glowing smoke above
          const ang = Math.atan(u) + cam.yaw;
          const dv = ang - volc;
          const cone = Math.max(0, 0.085 - Math.abs(dv) * 0.5) - 0.012 * sstep(0.025, 0.0, Math.abs(dv));
          const hr = 0.012 + 0.03 * fbm(ang * 9 + 3, 1.5) + 0.02 * noise(ang * 30, 4) + cone;
          if (elev < hr) {
            // mountain body: black, with lava rivers down the volcano and a lit rim
            const top = hr - elev;
            const river = Math.abs(dv) < 0.16 ? 1 - Math.abs(2 * noise(dv * 55 + 3, 7) - 1) : 0;
            const runs = 0 * river;
            if (runs > 0.2) {
              const fl = 0.5 + 0.5 * Math.sin(elev * 260 + 9 * W * tt * 4 + dv * 40);
              const k = (0.35 + 0.45 * fl) * runs;
              gl = fl > 0.55 ? GL.pipe : GL.colon; cr = k; cg = k * 0.35; cb = k * 0.05;
            } else if (top < rowV * 1.05) {
              const slope = (0.03 * (fbm((ang + 0.01) * 9 + 3, 1.5) - fbm((ang - 0.01) * 9 + 3, 1.5)) / 0.02 - Math.sign(dv) * 0.95 * (cone > 0 ? 1 : 0));
              gl = slope > 0.5 ? GL.slash : slope < -0.5 ? GL.back : GL.underscore;
              const k = 0.1 + 0.14 * Math.sin(5 * W * tt + ang * 35) + 0.3 * sstep(0.02, 0.0, Math.abs(dv) - 0.03) * erupt;
              if (k < 0.07) continue;
              cr = k; cg = k * 0.38; cb = k * 0.12;
            } else {
              const tex = noise(ang * 120 + 0.5 * smx, elev * 300 + 0.5 * smy);
              if (tex < 0.72) continue;
              gl = GL.dot; const k = 0.06 + 0.05 * tex; cr = k; cg = k * 0.55; cb = k * 0.5;
            }
          } else {
            // smoke: drifting bands lit from below by the lava glow and the crater
            const ex = elev - hr;
            const sm = fbm(c * 0.045 + smx, row * 0.11 + smy);
            const plumeX = dv * 9 - ex * 4 * Math.sin(2 * W * tt) * 0.3;
            const plume = Math.exp(-plumeX * plumeX) * sstep(0.32, 0.0, ex) * erupt;
            const val = (sm - 0.6) * 2.6 + plume * (0.6 + 0.6 * noise(dv * 40 + fc, ex * 40 + smy * 3));
            const haze = Math.exp(-ex / 0.05);
            if (val <= 0 && haze < 0.35) continue;
            const lv = clamp(val, 0, 1);
            const glow = haze * 0.5 + plume * 0.7;
            if (val <= 0) {
              const cell = c * 7 + (row << 12);
              const tick = Math.floor(tt * 2 + h01(cell, 19)) % (LOOP * 2);
              if (h01(cell, tick) > haze * 0.6) continue;
              gl = GL.dot;
            }
            else gl = lv > 0.6 ? GL.semi : lv > 0.3 ? GL.colon : GL.dot;
            const k = 0.06 + 0.16 * lv + 0.3 * glow * (0.3 + lv);
            cr = k * (0.75 + 0.9 * glow); cg = k * (0.3 + 0.3 * glow); cb = k * 0.22;
          }
        }
        g.glyph[i] = gl;
        g.ink[i * 3] = cr < 1 ? cr : 1; g.ink[i * 3 + 1] = cg < 1 ? cg : 1; g.ink[i * 3 + 2] = cb < 1 ? cb : 1;
      }
    }
  }
}
