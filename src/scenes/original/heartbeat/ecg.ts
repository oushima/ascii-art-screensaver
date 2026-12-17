// Original scene for this project (not derived from any other work).
// The monitor trace: a write head sweeps across the whole width and draws the hero's ECG; behind it
// the line fades like phosphor and breaks into dots, ahead of it a gap clears the old sweep.
import { CW, CH, type Raster } from '../../dragon/raster.js';
import { glyphId, TAU } from '../../kit/math.js';
import { mod, type Rhythm } from './rhythm.js';

const G_DASH = glyphId('-'), G_LOW = glyphId('_'), G_PIPE = glyphId('|'), G_SL = glyphId('/'), G_BS = glyphId('\\'), G_DOT = glyphId('.'), G_COLON = glyphId(':'), G_AT = glyphId('@'), G_STAR = glyphId('*'), G_TICK = glyphId('\'');

export class Ecg {
  private y: Float32Array;
  private age: Float32Array;
  readonly speed: number; // columns per second
  readonly sweep: number; // seconds per crossing
  private gap: number; // seconds of cleared trace ahead of the head
  constructor(private cols: number, private rows: number, private L: number) {
    this.y = new Float32Array(cols + 1);
    this.age = new Float32Array(cols + 1);
    const crossings = Math.max(1, Math.round((L * 58) / cols));
    this.speed = (crossings * cols) / L;
    this.sweep = cols / this.speed;
    this.gap = Math.max(0.9, 0.09 * this.sweep);
  }

  /** Head column (float) at time t. */
  head(t: number): number { return mod(t * this.speed, this.cols); }

  draw(r: Raster, t: number, rh: Rhythm, depth: number, baseRow: number, amp: number) {
    const { cols, rows, y, age } = this;
    const w = TAU / this.L;
    const head = this.head(t);
    for (let c = 0; c <= cols; c++) {
      const a = mod(head - c, cols) / this.speed;
      age[c] = a;
      const tt = t - a;
      // breathing makes the baseline wander
      const base = baseRow + rows * (0.012 * Math.sin(w * 13 * tt + 0.4) + 0.006 * Math.sin(w * 29 * tt + 1.9));
      y[c] = base - amp * rh.ecg(tt);
    }
    const g = r.g, zb = r.z;
    const tau = this.sweep * 0.42;
    for (let c = 0; c < cols; c++) {
      const a = age[c];
      if (a > this.sweep - this.gap) continue; // cleared ahead of the head
      const fresh = Math.exp(-a / tau);
      const k = fresh * (a < 0.12 ? 1.35 : 1);
      if (k < 0.04) continue;
      const old = a > this.sweep * 0.55;
      // colour: white-hot at the head, phosphor teal, dark green-blue as it fades
      const cr = 0.06 + 0.9 * k * k * k, cg = 0.22 + 0.85 * k, cb = 0.2 + 0.65 * k;
      const s = k * (old ? 0.8 : 1);
      const y0 = c > 0 && age[c - 1] < age[c] + 1 ? y[c - 1] : y[c];
      const y1 = y[c];
      const dy = y1 - y0;
      if (Math.abs(dy) < 1.1) {
        const row = Math.floor(y1), f = y1 - row;
        let gl = f < 0.3 ? G_LOW : f < 0.72 ? G_DASH : G_LOW;
        const rr = f < 0.3 ? row - 1 : row;
        if (old) gl = (c & 1) ? G_DOT : 0;
        if (gl) this.put(g, zb, c, rr, depth, gl, cr * s, cg * s, cb * s);
      } else {
        // steep: a vertical run with slanted ends
        const up = dy < 0;
        const ra = Math.floor(Math.min(y0, y1) + 0.5), rb = Math.floor(Math.max(y0, y1) - 0.5);
        const slant = rb - ra <= 1 ? (up ? G_SL : G_BS) : G_PIPE;
        for (let rr = ra; rr <= rb; rr++) {
          let gl = slant;
          if (old) gl = (rr & 1) ? G_COLON : G_TICK;
          this.put(g, zb, c, rr, depth, gl, cr * s, cg * s, cb * s);
        }
      }
    }
    // the write head: a bright blip with a small halo
    const hc = Math.floor(head);
    const hy = y[Math.min(cols, Math.max(0, hc))];
    this.put(g, zb, hc, Math.floor(hy), depth - 0.01, G_AT, 1, 1, 1);
    this.put(g, zb, hc + 1, Math.floor(hy), depth - 0.01, G_STAR, 0.5, 0.95, 0.85);
    this.put(g, zb, hc, Math.floor(hy) - 1, depth - 0.01, G_TICK, 0.3, 0.7, 0.6);
    this.put(g, zb, hc, Math.floor(hy) + 1, depth - 0.01, G_TICK, 0.3, 0.7, 0.6);
    void CW; void CH;
  }

  private put(g: Raster['g'], zb: Float32Array, c: number, rr: number, depth: number, gl: number, cr: number, cg: number, cb: number) {
    if (c < 0 || rr < 0 || c >= this.cols || rr >= this.rows) return;
    const i = rr * this.cols + c;
    if (depth >= zb[i]) return;
    // the trace is light: where it is fainter than what lies behind, it does not darken it
    if (g.glyph[i] && g.ink[i * 3] + g.ink[i * 3 + 1] + g.ink[i * 3 + 2] > (cr + cg + cb) * 1.2) return;
    zb[i] = depth;
    g.glyph[i] = gl;
    g.ink[i * 3] = cr > 1 ? 1 : cr; g.ink[i * 3 + 1] = cg > 1 ? 1 : cg; g.ink[i * 3 + 2] = cb > 1 ? 1 : cb;
  }
}
