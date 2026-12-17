// Original scene for this project (not derived from any other work).
// The camera: it orbits a little around the snowman, so far things sweep while the snowman stays put,
// and the whole picture drifts on a slow ellipse so no lit cell stays still.
import { W } from './tables.ts';

export class View {
  cols = 0; rows = 0;
  /** rows per world unit at depth 1 (the snowman's depth) and columns per unit */
  pr = 1; pc = 1;
  cx0 = 0; hr0 = 0; camH = 2.5;
  // per frame
  a = 0; b = 0; hx = 0; hy = 0; hr = 0; camHt = 2.5;

  constructor(cols: number, rows: number) {
    this.cols = cols; this.rows = rows;
    // the snowman (with arms and lantern, about 3.9 units wide and 4.3 high) fills ~68% of the height,
    // narrower canvases shrink it so the arms still fit
    let pr = 0.158 * rows;
    const fit = (cols / 2 - 2) / (1.8 * 1.5);
    if (pr > fit) pr = fit;
    this.pr = pr; this.pc = pr * 1.5;
    this.cx0 = cols / 2;
    this.hr0 = rows * 0.5;
    this.camH = (0.4 * rows) / pr;
  }

  frame(tt: number) {
    const pr = this.pr;
    this.a = 0.72 * Math.cos(W * tt) + 0.1 * Math.sin(2 * W * tt + 0.5);
    this.b = 0.1 * Math.sin(W * tt) * (12 / Math.max(6, pr));
    const amp = Math.min(5.5, this.cols * 0.03);
    this.hx = amp * Math.sin(W * tt);
    this.hy = Math.min(2.6, this.rows * 0.025) * Math.cos(W * tt);
    this.hr = this.hr0 + this.hy - this.b * pr;
    this.camHt = this.camH + this.b;
  }

  col(X: number, D: number) { return this.cx0 + this.hx + ((X - this.a) / D + this.a) * this.pc; }
  row(Y: number, D: number) { return this.hr + ((this.camHt - Y) * this.pr) / D; }
  /** Columns shift of a layer at depth D relative to the snowman. */
  shift(D: number) { return this.hx + this.a * (1 - 1 / D) * this.pc; }
}
