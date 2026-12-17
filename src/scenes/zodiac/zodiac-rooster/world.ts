// Original scene for this project (not derived from any other work).
// The cold dawn around the rooster: a polished disc of a sun on the horizon with turning blades of
// light, a steel sky going pale gold at the horizon, a plain of polished plates that mirrors the sun,
// drifting silver feathers and glints; and the crow: a shock ring of light and a burst of metal feathers.
import { Raster, CW, CH, lineGlyph, RAMP } from '../../dragon/raster.js';
import { clamp, mulberry32, TAU } from '../../kit/math.js';
import { GL, LOOP, hz, h01, wrapT, SUN, smooth } from './common.js';
import { CROW_T, crowW } from './timeline.js';
import type { Cam } from './cam.js';

const RAMPG = Uint8Array.from([...RAMP].map((ch) => ch.charCodeAt(0) - 32));

export class World {
  private fl: Float32Array; // drifting feathers: x0, y0, laps x, laps y, spin rate (int), phase, front
  private nF: number;
  private sp: Float32Array; // sparkles
  private nS: number;
  private sunX = 0; private sunY = 0; private sunR = 1;

  constructor(private cols: number, private rows: number, seed: number) {
    const rnd = mulberry32((seed | 0) ^ 0x7c0c);
    this.nF = Math.round(5 + cols / 30);
    this.fl = new Float32Array(this.nF * 7);
    for (let i = 0; i < this.nF; i++) {
      const k = i * 7;
      this.fl[k] = rnd(); this.fl[k + 1] = rnd();
      this.fl[k + 2] = (rnd() < 0.5 ? -1 : 1) * (1 + Math.floor(rnd() * 2));
      this.fl[k + 3] = 1 + Math.floor(rnd() * 2);
      this.fl[k + 4] = (rnd() < 0.5 ? -1 : 1) * (3 + Math.floor(rnd() * 6));
      this.fl[k + 5] = rnd() * TAU;
      this.fl[k + 6] = rnd() < 0.3 ? 1 : 0;
    }
    this.nS = Math.round((cols * rows) / 110);
    this.sp = new Float32Array(this.nS * 5);
    for (let i = 0; i < this.nS; i++) {
      const k = i * 5;
      this.sp[k] = rnd(); this.sp[k + 1] = rnd();
      this.sp[k + 2] = (rnd() < 0.5 ? -1 : 1) * (1 + Math.floor(rnd() * 3));
      this.sp[k + 3] = rnd() * TAU; this.sp[k + 4] = 0.5 + rnd();
    }
  }

  /** Drifting feathers and twinkling glints in the air (through the z-buffer). */
  particles(r: Raster, t: number) {
    const cols = this.cols, rows = this.rows;
    for (let i = 0; i < this.nF; i++) {
      const k = i * 7, f = this.fl;
      let x = f[k] + (f[k + 2] * t) / LOOP + 0.02 * Math.sin(hz(0.15) * t + f[k + 5]);
      let y = f[k + 1] + (f[k + 3] * t) / LOOP;
      x -= Math.floor(x); y -= Math.floor(y);
      const ang = f[k + 5] + (f[k + 4] * TAU * t) / LOOP * 0.25 * 4;
      const dx = Math.cos(ang), dy = Math.sin(ang) * 0.6;
      const glint = Math.pow(Math.max(0, Math.cos(ang * 2 + 0.5)), 12);
      const b = 0.35 + 0.65 * glint;
      const px = x * cols * CW, py = y * rows * CH;
      const depth = f[k + 6] ? -3 : 30;
      const lg = lineGlyph(dx * CW, dy * CH);
      for (let s = -2; s <= 2; s++) {
        const q = 1 - Math.abs(s) / 3;
        r.put(px + dx * s * CW * 0.9, py + dy * s * CH * 0.6, depth, s === 0 && glint > 0.5 ? GL.star : lg, 0.75 * b * q + 0.05, 0.82 * b * q + 0.05, 0.95 * b * q + 0.08);
      }
    }
    for (let i = 0; i < this.nS; i++) {
      const k = i * 5, s = this.sp;
      let x = s[k] + (s[k + 2] * t) / LOOP;
      let y = s[k + 1] + 0.01 * Math.sin(hz(0.1) * t + s[k + 3]);
      x -= Math.floor(x); y -= Math.floor(y);
      const tw = Math.max(0, Math.sin(hz(0.35 * s[k + 4]) * t + s[k + 3]));
      if (tw < 0.2) continue;
      const b = tw * tw;
      r.put(x * cols * CW, y * rows * CH * 0.7, 35, tw > 0.85 ? GL.star : tw > 0.55 ? GL.plus : GL.dot, 0.7 * b, 0.8 * b, 0.95 * b);
    }
  }

  /** The crow: two rings of light racing out from the head and a burst of metal feathers from the body. */
  crow(r: Raster, cam: Cam, t: number, headPx: Float64Array, body: Float64Array, size: number) {
    const lt = wrapT(t), lap = t - lt;
    for (const L of [0, -LOOP]) {
      const age = t - (lap + CROW_T + L);
      if (age < 0 || age > 4) continue;
      // shock rings (screen space, round on screen)
      for (let ring = 0; ring < 3; ring++) {
        const a = age - ring * 0.22;
        if (a < 0 || a > 1.3) continue;
        const R = (1.5 + a * 70) * CH * (this.rows / 106);
        const k = Math.pow(1 - a / 1.3, 1.5);
        const M = Math.min(400, Math.ceil((TAU * R) / (CW * 0.8)));
        for (let m = 0; m < M; m++) {
          const an = (m / M) * TAU;
          const ca = Math.cos(an), sa = Math.sin(an);
          const px = headPx[0] + ca * R, py = headPx[1] + sa * R * 0.92;
          const shine = 0.65 + 0.35 * Math.cos(an * 3 - a * 6);
          const lg = lineGlyph(-sa * CW, ca * CH);
          const b = Math.min(1, k * shine * (ring === 0 ? 1.3 : 0.8));
          r.put(px, py, -4, b > 0.7 ? GL.star : lg, 1.0 * b, 0.95 * b, 0.78 * b);
        }
      }
      // metal feathers burst out, tumble and drift down
      const NB = 30;
      for (let j = 0; j < NB; j++) {
        const a0 = h01(j, 11) * TAU, el = (h01(j, 12) - 0.3) * 1.4;
        const sp = (0.8 + 1.4 * h01(j, 13)) * size;
        const drag = 1.6;
        const travel = (1 - Math.exp(-drag * age)) / drag;
        const x = body[0] + Math.cos(a0) * Math.cos(el) * sp * travel;
        const z = body[2] + Math.sin(a0) * Math.cos(el) * sp * travel * 0.8;
        const y = body[1] + Math.sin(el) * sp * travel + 0.25 * size * travel - 0.12 * size * age * age;
        if (y < 0) continue;
        const fade = 1 - smooth(2.5, 4, age);
        const spin = h01(j, 14) * TAU + age * (4 + 6 * h01(j, 15));
        if (!r.project(x, y, z, cam.cx, cam.cy, cam.cz)) continue;
        const px = r.out[0], py = r.out[1], pz = r.out[2];
        const dx = Math.cos(spin), dy = Math.sin(spin);
        const glint = Math.pow(Math.max(0, Math.cos(spin * 2)), 10);
        const b = (0.45 + 0.55 * glint) * fade;
        const lg = lineGlyph(dx * CW, dy * CH);
        const tint = j % 3 === 0 ? 0 : 1; // steel blue or silver
        for (let s = -1; s <= 1; s++) {
          r.put(px + dx * s * CW, py + dy * s * CH * 0.7, pz - 0.2, s === 0 && glint > 0.6 ? GL.star : lg, (tint ? 0.85 : 0.5) * b, (tint ? 0.9 : 0.68) * b, 1.0 * b);
        }
      }
    }
  }

  /** Fill every empty cell: the dawn sky with its sun, and the polished plain. */
  draw(r: Raster, cam: Cam, t: number) {
    const g = r.g, z = r.z, cols = this.cols, rows = this.rows;
    const D = cam.camD, cp = cam.cp, sp = cam.sp;
    const hRow = (cam.midY + (sp * D * cam.scale) / cp) / CH;
    const cw = crowW(t);
    // the sun: projected from far along SUN, sitting on the horizon and breathing up and down a little
    const far = 80;
    r.project(cam.cx + SUN[0] * far, cam.cy + SUN[1] * far * 0.0 + 0, cam.cz + SUN[2] * far, cam.cx, cam.cy, cam.cz);
    // the sun is at infinity: it does not slide when the camera follows the bird
    this.sunX = cols * 0.5 + rows * 0.55 + 2 * Math.sin(hz(1 / LOOP) * t + 0.3) - (cam.yaw * cam.scale * 1.0) / CW;
    this.sunR = rows * 0.085;
    this.sunY = hRow - this.sunR * (0.75 + 0.2 * Math.sin(hz(1 / LOOP) * t * 2 + 1));
    const sx = this.sunX, sy = this.sunY, sR = this.sunR;
    const rot = hz(1 / LOOP) * t; // one turn of the rays per loop
    const flare = 1 + 0.6 * cw;
    for (let rr = 0; rr < rows; rr++) {
      const above = hRow - (rr + 0.5);
      if (above >= 0) {
        // ---------- sky
        const af = above / rows;
        const glow = Math.exp(-af * 5.5);
        for (let c = 0; c < cols; c++) {
          const i = rr * cols + c;
          if (z[i] < 1e8) continue;
          const dxc = (c + 0.5 - sx) * (CW / CH), dyc = rr + 0.5 - sy;
          const d = Math.hypot(dxc, dyc);
          const ang = Math.atan2(dyc, dxc);
          if (d < sR) {
            // the polished disc: concentric grooves and a sheen that sweeps round
            const q = d / sR;
            const groove = (q * 4 - wrapT(t) * (12 / LOOP)) % 1;
            const gr = groove < 0 ? groove + 1 : groove;
            const sheen = 0.5 + 0.5 * Math.cos(ang * 2 - rot * 3);
            const rimL = q > 0.86;
            const rimGlint = 0.75 + 0.25 * Math.cos(5 * ang - rot * 7);
            const b = clamp(rimL ? rimGlint : (0.45 + 0.4 * (1 - q * q)) * (0.6 + 0.4 * sheen) * (gr < 0.25 ? 1.15 : 0.8), 0, 1);
            g.glyph[i] = rimL ? (rimGlint > 0.66 ? lineGlyph(-Math.sin(ang) * CW, Math.cos(ang) * CH) : GL.dot)
              : gr < 0.22 ? GL.o : RAMPG[Math.min(RAMPG.length - 1, Math.floor((1 - b) * (RAMPG.length - 1)))];
            g.ink[i * 3] = b; g.ink[i * 3 + 1] = 0.92 * b; g.ink[i * 3 + 2] = 0.72 * b;
            continue;
          }
          // blades of light: sharp rays turning slowly, longest near the horizon
          const nr = 14;
          const ra = Math.cos(nr * (ang - rot));
          const rb = Math.cos(9 * ang + 5 * rot + 1.3);
          const ray = Math.max(Math.pow(Math.max(0, ra), 70), 0.6 * Math.pow(Math.max(0, rb), 90));
          const fall = Math.exp(-(d - sR) / (rows * 0.22)) * flare;
          const rv = ray * fall;
          if (rv > 0.09) {
            const b = clamp(rv * 1.1, 0, 1);
            g.glyph[i] = lineGlyph(Math.cos(ang) * CW, Math.sin(ang) * CH);
            g.ink[i * 3] = b; g.ink[i * 3 + 1] = 0.9 * b; g.ink[i * 3 + 2] = 0.7 * b;
            continue;
          }
          // horizon band of pale gold, wavering
          const hb = glow * (0.75 + 0.25 * Math.sin(c * 0.21 + hz(0.4) * t + rr));
          const halo = Math.exp(-(d - sR) / (rows * 0.12)) * 0.5;
          const sky = hb * 0.5 + halo;
          if (sky > 0.13) {
            const textureTime = wrapT(t), offset = h01(c, rr);
            const pat = (c * 7 + rr * 3 + Math.floor(textureTime * 1.5 + offset)) % 5;
            if (pat === 0 && sky < 0.3) continue;
            const b = clamp(sky, 0, 0.8);
            // the band's texture drifts sideways so no letter holds its cell
            const mv = (c + rr * 2 + Math.floor((textureTime / LOOP) * 152 + offset)) & 3;
            g.glyph[i] = b > 0.45 ? (mv === 0 ? GL.tilde : GL.eq) : b > 0.25 ? (mv === 1 ? GL.tilde : mv === 3 ? GL.under : GL.dash) : mv & 1 ? GL.tick : GL.dot;
            g.ink[i * 3] = b * 0.95; g.ink[i * 3 + 1] = b * 0.85; g.ink[i * 3 + 2] = b * 0.7;
            continue;
          }
          // high thin cloud streaks of steel blue
          const sn = Math.sin(rr * 0.9 + 0.3 * Math.sin(c * 0.05)) * 0.5 + 0.5;
          const cn = Math.sin(c * 0.045 - (t / LOOP) * TAU * 3 + rr * 0.4) * Math.sin(c * 0.11 + (t / LOOP) * TAU * 2 + rr);
          if (af > 0.12 && sn > 0.82 && cn > 0.35) {
            const b = (cn - 0.35) * 0.5 * (0.4 + 0.6 * Math.exp(-af * 2));
            g.glyph[i] = GL.dash;
            g.ink[i * 3] = b * 0.55; g.ink[i * 3 + 1] = b * 0.7; g.ink[i * 3 + 2] = b * 1.0;
          }
        }
      } else {
        // ---------- polished plain: plates of steel, the sun mirrored in a long glittering streak
        const py = (rr + 0.5) * CH;
        const v = -(py - cam.midY) / cam.scale;
        const den = (cp * v) / D + sp;
        if (den >= -1e-6) continue;
        const Zc = (0 - cam.cy - cp * v) / den;
        if (D + Zc < 0.3) continue;
        const k = 1 + Zc / D;
        const z1 = -sp * v * k + cp * Zc;
        const depth = D + Zc;
        const fd = Math.exp(-Math.max(0, depth - 4) / 9);
        const below = -above;
        const lineW = 0.007 * depth;
        for (let c = 0; c < cols; c++) {
          const i = rr * cols + c;
          if (z[i] < 1e8) continue;
          const u0 = ((c + 0.5) * CW - cam.midX) / cam.scale;
          const Xc = u0 * k;
          const x = cam.cyw * Xc - cam.syw * z1 + cam.cx;
          const zw = cam.syw * Xc + cam.cyw * z1 + cam.cz;
          // reflection of the sun: a column under it that glitters
          const dxs = (c + 0.5 - sx) * (CW / CH) / (sR * (0.5 + below * 0.05));
          const refl = Math.exp(-dxs * dxs) * Math.exp(-below / (rows * 0.25));
          const glit = 0.5 + 0.5 * Math.sin(rr * 2.3 + hz(1.3) * t + Math.sin(c * 0.7) * 2);
          // plate seams
          const fx = x / 0.42, fz = zw / 0.42;
          const ex = Math.abs(fx - Math.round(fx)) * 0.42, ez = Math.abs(fz - Math.round(fz)) * 0.42;
          const seamX = ex < lineW, seamZ = ez < lineW * 0.6;
          if (refl * glit > 0.12) {
            const b = clamp(refl * glit * 1.1 * flare, 0, 1);
            g.glyph[i] = b > 0.6 ? GL.eq : b > 0.35 ? GL.dash : GL.tick;
            g.ink[i * 3] = b; g.ink[i * 3 + 1] = 0.9 * b; g.ink[i * 3 + 2] = 0.72 * b;
            continue;
          }
          if ((seamX || seamZ) && fd > 0.05) {
            // a glint travels along the seams
            const run = Math.sin((seamX ? zw : x) * 3 - hz(0.25) * t * 1.0 + (seamX ? Math.round(fx) : Math.round(fz)) * 1.7);
            const b = (0.06 + 0.05 * run + 0.25 * Math.max(0, run) ** 8) * fd + refl * 0.2;
            if (b < 0.04) continue;
            g.glyph[i] = seamZ && !seamX ? GL.dash : lineGlyph((x - cam.cx) * 0.2 * CW, -1 * CH);
            g.ink[i * 3] = b * 0.7; g.ink[i * 3 + 1] = b * 0.82; g.ink[i * 3 + 2] = b * 1.05;
            continue;
          }
          // frost glints on the plates
          const hsh = h01(Math.floor(fx * 9) + 1000, Math.floor(fz * 9));
          if (hsh > 0.93) {
            const tw = Math.max(0, Math.sin(hz(0.5 + hsh) * t + hsh * 50));
            const b = (0.08 + 0.5 * tw * tw * tw) * fd;
            if (b < 0.05) continue;
            g.glyph[i] = tw > 0.9 ? GL.star : GL.dot;
            g.ink[i * 3] = b * 0.8; g.ink[i * 3 + 1] = b * 0.88; g.ink[i * 3 + 2] = b;
          }
        }
      }
    }
  }
}
