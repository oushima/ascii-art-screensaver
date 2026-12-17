// Original scene for this project (not derived from any other work).
// The night behind the meadow: a drifting moon with a soft halo, slow stars and low mist over the
// grass. Drawn only into cells that nothing nearer has taken.
import { Raster, G, RAMP } from '../../dragon/raster.js';
import { clamp, glyphId, mulberry32 } from '../../kit/math.js';
import { W, LOOP, noise } from './common.js';

const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const MIST_G = [G.dot, glyphId(','), glyphId(':'), glyphId('~')];
const HALO_G = [G.dot, glyphId("'"), glyphId(':')];

/** Value noise whose x lattice wraps every P cells, so scrolling by P per loop closes the loop. */
function noiseP(x: number, y: number, P: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % P) + P) % P, x1 = (x0 + 1) % P;
  return lerp4(x0, x1, yi, u, v);
}
function lerp4(x0: number, x1: number, yi: number, u: number, v: number): number {
  // sample the shared lattice at integer corners through noise() at exact lattice points
  const a = noise(x0, yi), b = noise(x1, yi), c = noise(x0, yi + 1), d = noise(x1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export class Sky {
  private stars: Float32Array;
  constructor(private cols: number, private rows: number, seed: number) {
    const rnd = mulberry32(seed ^ 0x51a7);
    const n = Math.round((cols * rows) / 70);
    this.stars = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { this.stars[i * 4] = rnd(); this.stars[i * 4 + 1] = rnd() * 0.62; this.stars[i * 4 + 2] = rnd(); this.stars[i * 4 + 3] = rnd(); }
  }

  draw(r: Raster, t: number, horizonRow: number, panCols: number) {
    const { g, z } = r;
    const cols = this.cols, rows = this.rows;
    // ---- moon: high on the right, drifting on a slow ellipse, its face turning a little
    const R = rows * 0.066;
    const mx = cols * 0.76 + 4 * Math.sin(W * t + 0.6) + panCols * 0.15, my = rows * 0.17 + 1.6 * Math.sin(2 * W * t + 1.2);
    const lib = 0.6 * Math.sin(W * t), libY = 0.4 * Math.sin(2 * W * t + 0.5);
    const r0 = Math.max(0, Math.floor(my - R * 2.1)), r1 = Math.min(rows - 1, Math.ceil(my + R * 2.1));
    const c0 = Math.max(0, Math.floor(mx - R * 3.2)), c1 = Math.min(cols - 1, Math.ceil(mx + R * 3.2));
    for (let rr = r0; rr <= r1; rr++) for (let c = c0; c <= c1; c++) {
      const i = rr * cols + c;
      if (z[i] < 1e8) continue;
      const dx = (c + 0.5 - mx) / 1.5, dy = rr + 0.5 - my;
      const d = Math.hypot(dx, dy) / R;
      if (d < 1) {
        const sz = Math.sqrt(1 - d * d);
        const u = dx / R, v = dy / R;
        const maria = noise(u * 2.2 + lib + 20, v * 2.2 + libY + 20) * 0.65 + noise(u * 5 + lib * 2.5 + 40, v * 5 + libY * 2.5 + 7) * 0.35;
        let lum = 0.22 + 0.5 * Math.pow(sz, 0.5) - 0.42 * clamp(maria - 0.35, 0, 1) + 0.12 * (-u * 0.6 - v * 0.4);
        // thin clouds sliding across the face
        const veil = noiseP(c * 0.07 + (t / LOOP) * 6, rr * 0.22 + 3, 6);
        lum -= 0.5 * clamp((veil - 0.45) * 2.2, 0, 1) - 0.22 * (veil - 0.5);
        lum += 0.12 * (noiseP(c * 0.3 + (t / LOOP) * 24, rr * 0.45 + 17, 24) - 0.5); // fine haze grain
        lum = clamp(lum, 0.05, 0.92);
        const gi = RAMP_G[Math.min(RAMP_G.length - 1, Math.floor((1 - lum) * (RAMP_G.length - 1) * 0.9))];
        const k = 0.22 + 0.5 * lum;
        g.glyph[i] = gi;
        g.ink[i * 3] = 0.82 * k; g.ink[i * 3 + 1] = 0.88 * k; g.ink[i * 3 + 2] = 1.0 * k;
      } else if (d < 1.7) {
        // halo: a thin haze that shimmers as it drifts
        // haze sliding past the moon (scrolls a whole lattice period per loop)
        const hz = noiseP(c * 0.35 + (t / LOOP) * 16, rr * 0.5 + 50, 16);
        const a = (1 - (d - 1) / 0.7) * (hz - 0.4) * 1.8;
        if (a > 0.08) {
          g.glyph[i] = HALO_G[Math.min(2, Math.floor(a * 0.8 + (hz * 13 % 1) * 2.6))];
          const k = 0.1 + 0.25 * a;
          g.ink[i * 3] = 0.6 * k; g.ink[i * 3 + 1] = 0.7 * k; g.ink[i * 3 + 2] = k;
        }
      }
    }
    // ---- mist: low bands over the meadow, drifting with the wind
    const P = 10;
    const mist0 = Math.max(0, Math.floor(horizonRow - rows * 0.06)), mist1 = Math.min(rows - 1, Math.ceil(horizonRow + rows * 0.16));
    const scroll = (t / LOOP) * P;
    for (let rr = mist0; rr <= mist1; rr++) {
      const fy = (rr - horizonRow) / (rows * 0.11);
      const prof = Math.exp(-fy * fy * 1.6);
      for (let c = 0; c < cols; c++) {
        const i = rr * cols + c;
        if (z[i] < 1e8) continue;
        const xx = (c + panCols * 0.6) * 0.075;
        const v = noiseP(xx + scroll, rr * 0.33, P) * 0.6 + noiseP(xx * 2.1 + scroll * 2, rr * 0.7 + 9, P * 2) * 0.4;
        const a = (v - 0.5) * 2.6 * prof;
        if (a > 0.06) {
          // fine grain that travels with the mist, so no cell keeps one letter
          const fine = noiseP(xx * 7 + scroll * 7, rr * 1.3 + 31, P * 7);
          if (fine < 0.5) continue;
          g.glyph[i] = MIST_G[Math.min(3, Math.floor(a * 1.2 + (fine - 0.5) * 9))];
          const k = 0.08 + 0.2 * clamp(a, 0, 1);
          g.ink[i * 3] = 0.45 * k; g.ink[i * 3 + 1] = 0.6 * k; g.ink[i * 3 + 2] = 0.85 * k;
        }
      }
    }
    // ---- stars: above the horizon, sliding with the camera and twinkling
    const s = this.stars;
    for (let k = 0; k < s.length; k += 4) {
      const c = Math.floor(((s[k] * cols + panCols * 0.25 + 2.5 * Math.sin(2 * W * t + s[k + 1] * 9)) % cols + cols) % cols);
      const rr = Math.floor(s[k + 1] * horizonRow * 1.5 + 1.2 * Math.sin(2 * W * t + s[k] * 6));
      if (rr < 0 || rr >= horizonRow - 1) continue;
      const i = rr * cols + c;
      if (z[i] < 1e8 || g.glyph[i] !== 0) continue;
      const tw = 0.5 + 0.5 * Math.sin((7 + (k % 5)) * W * t + s[k + 2] * 40);
      if (tw < 0.12) continue; // a twinkle dips to nothing now and then
      g.glyph[i] = tw > 0.9 && s[k + 3] > 0.6 ? G.plus : G.dot;
      const b = (0.12 + 0.35 * tw) * (0.5 + 0.5 * s[k + 3]);
      g.ink[i * 3] = 0.65 * b; g.ink[i * 3 + 1] = 0.75 * b; g.ink[i * 3 + 2] = b;
    }
  }
}
