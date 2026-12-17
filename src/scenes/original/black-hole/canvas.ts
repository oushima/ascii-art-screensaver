// Original scene for this project (not derived from any other work).
// A thin writer over the grid: bounded puts, a brightness ramp and direction glyphs judged in cells.
import type { Grid } from '../../scene.ts';
import { glyphId } from '../../kit/math.ts';
import { RAMP } from '../../dragon/raster.ts';

const RG = Uint8Array.from([...RAMP].map(glyphId));
const RN = RG.length;

/** Heaviest letter for 1, lightest for 0. */
export function rampGlyph(l: number): number {
  if (l <= 0) return RG[RN - 1];
  if (l >= 1) return RG[0];
  return RG[Math.floor((1 - l) * (RN - 1) + 0.5)];
}

export const C = {
  pipe: glyphId('|'), dash: glyphId('-'), slash: glyphId('/'), back: glyphId('\\'), dot: glyphId('.'), colon: glyphId(':'),
  comma: glyphId(','), quote: glyphId("'"), star: glyphId('*'), plus: glyphId('+'), tilde: glyphId('~'), under: glyphId('_'),
  caret: glyphId('^'), eq: glyphId('='), hash: glyphId('#'), at: glyphId('@'), o: glyphId('o'), O: glyphId('O'), lt: glyphId('<'),
  gt: glyphId('>'), v: glyphId('v'), lb: glyphId('['), rb: glyphId(']'), x: glyphId('x'), semi: glyphId(';'), dollar: glyphId('$'),
  pct: glyphId('%'), amp: glyphId('&'), eight: glyphId('8'), lp: glyphId('('), rp: glyphId(')'), A: glyphId('A'), bq: glyphId('`'),
  lc: glyphId('{'), rc: glyphId('}'), i: glyphId('i'), l: glyphId('l'), Y: glyphId('Y'),
};

/** Which of | - / \ follows a direction given in cells (tc columns right, tr rows down). Cells are 2:3. */
export function lineGlyph(tc: number, tr: number): number {
  const vx = tc * 2, vy = tr * 3;
  const ax = Math.abs(vx), ay = Math.abs(vy);
  if (ay > 2.2 * ax) return C.pipe;
  if (ax > 2.2 * ay) return C.dash;
  return vx * vy < 0 ? C.slash : C.back;
}

export class Canvas {
  glyph: Uint8Array = new Uint8Array(0);
  ink: Float32Array = new Float32Array(0);
  cols = 0;
  rows = 0;

  bind(g: Grid) {
    this.glyph = g.glyph; this.ink = g.ink; this.cols = g.cols; this.rows = g.rows;
    g.glyph.fill(0); g.ink.fill(0);
  }

  set(i: number, gl: number, r: number, g: number, b: number) {
    this.glyph[i] = gl;
    const k = i * 3, ink = this.ink;
    ink[k] = r < 0 ? 0 : r > 1 ? 1 : r;
    ink[k + 1] = g < 0 ? 0 : g > 1 ? 1 : g;
    ink[k + 2] = b < 0 ? 0 : b > 1 ? 1 : b;
  }

  clearCell(i: number) {
    this.glyph[i] = 0; const k = i * 3; this.ink[k] = 0; this.ink[k + 1] = 0; this.ink[k + 2] = 0;
  }

  /** Put at a fractional cell position (floor). */
  put(c: number, r: number, gl: number, R: number, G: number, B: number) {
    const ci = Math.floor(c), ri = Math.floor(r);
    if (ci < 0 || ri < 0 || ci >= this.cols || ri >= this.rows) return;
    this.set(ri * this.cols + ci, gl, R, G, B);
  }

  /** A line between two cell positions; glyph < 0 picks the slash that follows it. */
  line(c0: number, r0: number, c1: number, r1: number, gl: number, R: number, G: number, B: number) {
    const dc = c1 - c0, dr = r1 - r0;
    if (Math.abs(dc) > 4000 || Math.abs(dr) > 4000) return;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dc), Math.abs(dr)) * 1.5));
    const g = gl >= 0 ? gl : lineGlyph(dc, dr);
    for (let i = 0; i <= n; i++) this.put(c0 + (dc * i) / n, r0 + (dr * i) / n, g, R, G, B);
  }
}
