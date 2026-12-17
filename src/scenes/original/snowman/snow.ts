// Original scene for this project (not derived from any other work).
// Falling snow in depth layers. Each layer is a tile of flakes that falls a whole number of tiles and
// drifts a whole number of tiles downwind per loop, plus the gusts (an integral of the wind that is zero
// over the loop), a per-flake flutter on integer harmonics and the camera's parallax for its depth.
import { mulberry32 } from '../../kit/math.ts';
import { Canvas, lineGlyph, C } from './canvas.ts';
import { LOOP, W, OSC, WIND, WMEAN, tab } from './tables.ts';
import type { View } from './view.ts';

export interface LayerSpec { density: number; tileW: number; kx: number; ny: number; gain: number; depth: number; glyphs: number[]; col: [number, number, number]; flutter: number; trail: boolean }

export class SnowLayer {
  private n: number;
  private x0: Float32Array; private y0: Float32Array; private ph: Float32Array; private kf: Uint8Array; private gi: Uint8Array; private br: Float32Array;
  private tileW: number; private tileH: number;

  constructor(private spec: LayerSpec, private rows: number, seed: number) {
    this.tileW = Math.max(24, Math.round(spec.tileW));
    this.tileH = rows + 4;
    this.n = Math.max(4, Math.round(spec.density * this.tileW * this.tileH));
    const rnd = mulberry32(seed);
    const n = this.n;
    this.x0 = new Float32Array(n); this.y0 = new Float32Array(n); this.ph = new Float32Array(n);
    this.kf = new Uint8Array(n); this.gi = new Uint8Array(n); this.br = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.x0[i] = rnd() * this.tileW; this.y0[i] = rnd() * this.tileH; this.ph[i] = rnd() * 6.283;
      this.kf[i] = 5 + Math.floor(rnd() * 9); this.gi[i] = Math.floor(rnd() * 256); this.br[i] = 0.6 + 0.4 * rnd();
    }
  }

  draw(cv: Canvas, v: View, tt: number, lc: number, lr: number, lrad: number) {
    const s = this.spec, tw = this.tileW, th = this.tileH;
    const D = s.depth;
    const shiftX = v.hx + v.a * (1 - 1 / D) * v.pc;
    const shiftY = v.hy - v.b * v.pr * (1 - 1 / D);
    const baseX = (s.kx * tw * tt) / LOOP + s.gain * tab(OSC, tt) + shiftX;
    const baseY = (s.ny * th * tt) / LOOP + shiftY;
    const wind = tab(WIND, tt);
    const vx = (s.kx * tw) / LOOP + s.gain * (wind - WMEAN), vy = (s.ny * th) / LOOP;
    const trail = s.trail && wind > 0.85;
    const tg = lineGlyph(vx, vy);
    const ng = s.glyphs.length;
    const cols = cv.cols;
    const inv = 1 / (lrad * lrad);
    for (let i = 0; i < this.n; i++) {
      const ph = this.ph[i], k = this.kf[i];
      const fx = Math.sin(k * W * tt + ph);
      let x = this.x0[i] + baseX + s.flutter * fx;
      let y = this.y0[i] + baseY + s.flutter * 0.25 * Math.cos(k * W * tt + ph);
      x -= tw * Math.floor(x / tw);
      y -= th * Math.floor(y / th);
      y -= 2;
      if (y < 0 || y >= cv.rows) continue;
      // tumbling: the letter changes as the flake turns
      const gsel = (this.gi[i] + Math.floor(((k * tt) / LOOP) * 30 + ph)) % ng;
      const gl = s.glyphs[gsel];
      const b = this.br[i];
      for (let xx = x; xx < cols; xx += tw) {
        const dx = (xx - lc) / 1.5, dy = y - lr;
        const warm = Math.exp(-(dx * dx + dy * dy) * inv);
        const R = s.col[0] * b + warm * 0.55, G = s.col[1] * b + warm * 0.38, B = s.col[2] * b + warm * 0.12;
        cv.put(xx, y, gl, R, G, B);
        if (trail) cv.put(xx - vx * 0.12, y - vy * 0.12, tg, R * 0.5, G * 0.5, B * 0.55);
      }
      void C;
    }
  }
}
