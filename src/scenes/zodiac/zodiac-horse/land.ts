// Original scene for this project (not derived from any other work).
// The world around the horse: a dark plain of cracked earth with glowing lava veins scrolling past at
// the speed of the run, far mountains silhouetted against a burning horizon that shimmers with heat,
// smoke banks lit from below, and ash and embers drifting through the air.
import { Raster, CW, CH } from '../../dragon/raster.js';
import { clamp, mulberry32 } from '../../kit/math.js';
import { Cam, fire, FIRE, GL, LOOP, hz, noiseP } from './common.js';

export class Land {
  private ash: Float32Array; // x0, y0, laps x, laps y, kind, phase
  private nAsh: number;
  private gp = new Float64Array(2);
  private Ng: number; // ground lattice periods per loop
  private mh: Float32Array;
  private gk: number; // a warp frequency that repeats with the ground lattice // mountain height per column (rows), per frame

  constructor(private cols: number, private rows: number, seed: number, private D: number) {
    const rnd = mulberry32((seed | 0) ^ 0x5a5e1);
    this.nAsh = Math.round((cols * rows) / 48);
    this.ash = new Float32Array(this.nAsh * 6);
    for (let i = 0; i < this.nAsh; i++) {
      const k = i * 6;
      const ember = rnd() < 0.3;
      this.ash[k] = rnd(); this.ash[k + 1] = rnd();
      this.ash[k + 2] = -(2 + Math.floor(rnd() * 6)) * (cols / 190 > 1.5 ? 2 : 1);
      this.ash[k + 3] = ember ? -(1 + Math.floor(rnd() * 3)) : 1 + Math.floor(rnd() * 2);
      this.ash[k + 4] = ember ? 1 : 0;
      this.ash[k + 5] = rnd() * 6.283;
    }
    this.Ng = Math.max(4, Math.round(D / 0.85));
    this.mh = new Float32Array(cols + 2);
    this.gk = (2 * Math.PI * Math.max(1, Math.round((this.Ng * 0.9) / (2 * Math.PI)))) / this.Ng;
  }

  /** Ash and embers in the air, drawn through the z-buffer (some in front of the horse). */
  particles(r: Raster, t: number) {
    const cols = this.cols, rows = this.rows, a = this.ash;
    for (let i = 0; i < this.nAsh; i++) {
      const k = i * 6;
      const ember = a[k + 4] > 0;
      let x = a[k] + (a[k + 2] * t) / LOOP + 0.006 * Math.sin(hz(0.2) * t + a[k + 5]);
      let y = a[k + 1] + (a[k + 3] * t) / LOOP + 0.01 * Math.sin(hz(0.13) * t + a[k + 5] * 2);
      x -= Math.floor(x); y -= Math.floor(y);
      const px = x * cols * CW, py = y * rows * CH;
      const front = (i % 9) === 0;
      if (ember) {
        const fl = 0.5 + 0.5 * Math.sin(hz(1.7) * t + a[k + 5] * 5);
        fire(0.35 + 0.6 * fl * (1 - y * 0.6));
        const kk = 0.45 + 0.55 * fl;
        r.put(px, py, front ? -3 : 40, fl > 0.8 ? GL.star : fl > 0.4 ? GL.tick : GL.dot, FIRE[0] * kk, FIRE[1] * kk, FIRE[2] * kk);
      } else {
        const b = 0.16 + 0.16 * (0.5 + 0.5 * Math.sin(hz(0.4) * t + a[k + 5]));
        const gl = (i & 3) === 0 ? GL.comma : (i & 3) === 1 ? GL.back : GL.dot;
        r.put(px, py, front ? -3 : 40, gl, b * 1.05, b * 0.92, b * 0.86);
      }
    }
  }

  /** Fill every empty cell: ground below the horizon, burning sky above. */
  draw(r: Raster, cam: Cam, t: number, S: number, lights: Float64Array, nL: number) {
    const g = r.g, z = r.z, cols = this.cols, rows = this.rows;
    const D = cam.camD, cp = cam.cp, sp = cam.sp;
    const horizonPx = cam.midY + (sp * D * cam.scale) / cp;
    const hRow = horizonPx / CH;
    const Ng = this.Ng, invD = Ng / this.D;
    const pulseW = hz(0.21) * t;
    const flick = 0.85 + 0.1 * Math.sin(hz(1.9) * t) + 0.05 * Math.sin(hz(4.3) * t + 1);
    // mountains: height in rows above the horizon for each column, scrolling slowly (12 lattice cells per loop)
    const Nm = 12, mScroll = (S / this.D) * Nm;
    const kc = 9 / 190;
    for (let c = -1; c <= cols; c++) {
      const u = c * kc + mScroll;
      const n = 0.65 * noiseP(u, 7.3, Nm) + 0.35 * noiseP(u * 2, 3.1, Nm * 2);
      const peak = Math.pow(Math.max(0, n - 0.25) / 0.75, 1.6);
      this.mh[c + 1] = rows * (0.012 + 0.11 * peak);
    }
    for (let rr = 0; rr < rows; rr++) {
      const py = (rr + 0.5) * CH;
      const above = hRow - (rr + 0.5); // rows above the horizon (negative below)
      if (above < 0) {
        // ---------- ground
        const v = -(py - cam.midY) / cam.scale;
        const den = (cp * v) / D + sp;
        if (den >= -1e-6) continue;
        const Zc = (0 - cam.cy - cp * v) / den;
        if (D + Zc < 0.3) continue;
        const k = 1 + Zc / D;
        const Yc = v * k;
        const z1 = -sp * Yc + cp * Zc;
        const depth = D + Zc;
        const fd = Math.exp(-Math.max(0, depth - 6) / 13);
        const near = clamp(1.2 - depth / 22, 0, 1);
        const rowCloseToHorizon = clamp(-above / 3, 0, 1);
        for (let c = 0; c < cols; c++) {
          const i = rr * cols + c;
          if (z[i] < 1e8) continue;
          const u0 = ((c + 0.5) * CW - cam.midX) / cam.scale;
          const Xc = u0 * k;
          const x = cam.cyw * Xc - cam.syw * z1 + cam.cx;
          const zw = cam.syw * Xc + cam.cyw * z1 + cam.cz;
          const gu = (x + S) * invD;
          const gv = zw / 0.85 + 40;
          // light pools from the fire on the ground
          let L = 0;
          for (let l = 0; l < nL; l++) {
            const dx = x - lights[l * 4], dz = zw - lights[l * 4 + 1], R = lights[l * 4 + 3];
            const d2 = (dx * dx + dz * dz) / (R * R);
            if (d2 < 6) L += lights[l * 4 + 2] * Math.exp(-d2);
          }
          // lava veins: thin ridges of a warped noise
          const n2 = 0.5 + 0.5 * Math.sin(gv * 1.7 + 0.8 * Math.sin(gv * 0.6));
          const n1 = noiseP(gu + 0.45 * n2, gv + 0.3 * Math.sin(gu * this.gk), Ng);
          const ridge = 1 - Math.abs(n1 - 0.5) * 2;
          const thin = 0.9 + 0.05 * (1 - near);
          let heat = 0;
          if (ridge > thin) {
            const pulse = 0.55 + 0.45 * Math.sin(pulseW + n2 * 11 + gv * 0.3);
            heat = ((ridge - thin) / (1 - thin)) * (0.35 + 0.45 * pulse) * (0.45 + 0.55 * fd) * rowCloseToHorizon + L * 0.25;
          }
          if (heat > 0.1) {
            fire(clamp(heat, 0, 1) * 0.9);
            const kk = 0.35 + 0.65 * clamp(heat * 1.3, 0, 1);
            g.glyph[i] = heat > 0.55 ? GL.eq : heat > 0.3 ? GL.tilde : GL.dash;
            g.ink[i * 3] = FIRE[0] * kk; g.ink[i * 3 + 1] = FIRE[1] * kk; g.ink[i * 3 + 2] = FIRE[2] * kk;
            continue;
          }
          // grit and pebbles
          const n3 = noiseP(gu * 5, gv * 4.3, Ng * 5);
          const thr = 0.72 - 0.08 * near - 0.12 * Math.min(1, L);
          if (n3 > thr) {
            const lit = (0.07 + 0.2 * near) * fd + L * 0.5;
            const b = clamp(lit * (0.6 + (n3 - thr) * 3), 0, 0.9);
            if (b < 0.035) continue;
            g.glyph[i] = n3 > thr + 0.1 ? GL.comma : (c + rr) & 1 ? GL.dot : GL.back;
            g.ink[i * 3] = b * 1.0; g.ink[i * 3 + 1] = b * 0.42 + L * 0.06; g.ink[i * 3 + 2] = b * 0.22;
          } else if (-above < 2.5) {
            // the far edge of the plain glows with the horizon
            const shim = Math.sin(c * 0.37 + hz(0.9) * t + rr * 2.1);
            if (shim > 0.3) {
              const b = 0.22 * flick * (1 - (-above) / 2.5);
              g.glyph[i] = GL.under;
              g.ink[i * 3] = b * 1.0; g.ink[i * 3 + 1] = b * 0.35; g.ink[i * 3 + 2] = b * 0.1;
            }
          }
        }
      } else {
        // ---------- sky
        const af = above / rows; // fraction of the screen above the horizon
        const glow = Math.exp(-af * 7.5) * flick;
        const shimmer = 1.8 * Math.exp(-af * 12) * Math.sin(rr * 0.83 + hz(0.8) * t) + 0.8 * Math.sin(rr * 1.7 - hz(1.4) * t);
        for (let c = 0; c < cols; c++) {
          const i = rr * cols + c;
          if (z[i] < 1e8) continue;
          const mh = this.mh[c + 1];
          if (above < mh) {
            // mountain: a dark mass with a glowing ridge line and the odd lava seam
            if (mh - above < 1) {
              const sl = this.mh[c + 2] - this.mh[c];
              const gl = sl > 0.7 ? GL.slash : sl < -0.7 ? GL.bslash : GL.under;
              fire(0.55 + 0.25 * Math.sin(c * 0.21 + hz(0.33) * t));
              const kk = 0.55 * flick;
              g.glyph[i] = gl; g.ink[i * 3] = FIRE[0] * kk; g.ink[i * 3 + 1] = FIRE[1] * kk; g.ink[i * 3 + 2] = FIRE[2] * kk;
            } else {
              const sx = c * kc * 6 + mScroll * 6;
              const seam = noiseP(sx, above * 0.35 + 3, Nm * 6);
              if (seam > 0.74) {
                const kk = (seam - 0.74) * 3.5 * (0.6 + 0.4 * Math.sin(hz(0.6) * t + c));
                fire(0.4 + kk * 0.4);
                g.glyph[i] = GL.pipe; g.ink[i * 3] = FIRE[0] * kk * 0.6; g.ink[i * 3 + 1] = FIRE[1] * kk * 0.6; g.ink[i * 3 + 2] = FIRE[2] * kk * 0.6;
              } else if (seam < 0.3) {
                g.glyph[i] = GL.dot; g.ink[i * 3] = 0.09; g.ink[i * 3 + 1] = 0.025; g.ink[i * 3 + 2] = 0.02;
              }
            }
            continue;
          }
          // burning haze over the horizon, wavering with heat
          if (glow > 0.08) {
            const hn = noiseP((c + shimmer) * 0.11 + (t / LOOP) * 30, rr * 0.45, Math.max(8, Math.round(30)));
            const dens = hn * glow;
            if (dens > 0.13) {
              const kk = clamp(dens * 1.4, 0, 0.85);
              fire(0.3 + 0.5 * kk);
              g.glyph[i] = kk > 0.5 ? GL.tilde : kk > 0.3 ? GL.dash : GL.dot;
              g.ink[i * 3] = FIRE[0] * kk; g.ink[i * 3 + 1] = FIRE[1] * kk; g.ink[i * 3 + 2] = FIRE[2] * kk;
              continue;
            }
          }
          // smoke banks, lit from below
          const sn = noiseP(c * 0.04 + (t / LOOP) * 8, rr * 0.1 + 20, 8);
          if (sn > 0.56) {
            const kk = (sn - 0.56) * 2.2 * (0.35 + 0.65 * Math.exp(-af * 2.5));
            if (kk < 0.04) continue;
            // the texture travels with the smoke, so a dense bank never pins a letter in place
            const cc = Math.floor(c + (t / LOOP) * 201 + (c * 0.073 + rr * 0.31) % 1) + rr * 3;
            const pat = cc % 3;
            g.glyph[i] = kk > 0.3 ? (pat === 0 ? GL.semi : pat === 1 ? GL.colon : GL.o) : kk > 0.16 ? (pat === 2 ? GL.dot : GL.colon) : (pat === 0 ? GL.dot : GL.back);
            g.ink[i * 3] = 0.55 * kk + 0.05; g.ink[i * 3 + 1] = 0.16 * kk + 0.01; g.ink[i * 3 + 2] = 0.1 * kk + 0.01;
          }
        }
      }
    }
  }
}
