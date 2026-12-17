// Tapered strokes for the embroidered edges, hair and anatomy. Each cell has one owner after occlusion.
import type { Grid } from '../scene.js';
import { clamp, glyphId } from '../kit/math.js';
import { lineGlyph } from './raster.js';

export const TAG_NONE = 0, TAG_HEAD = 1, TAG_MOUTH = 2, TAG_EYE = 3, TAG_HORN = 4, TAG_BODY = 5, TAG_PEARL = 6;
const RAMP = Uint8Array.from([...'.:;,=+*ox%#&@'], glyphId);

export class TagRaster {
  readonly z: Float64Array;
  readonly tag: Uint8Array;
  readonly dx: number;
  readonly dy: number;
  readonly box = { c0: 0, c1: 0, r0: 0, r1: 0, on: 0, off: 0 };
  g!: Grid;
  curTag = TAG_NONE;
  depth = 0;
  private ox = 0; private oy = 0;
  private xx = 1; private xy = 0; private yx = 0; private yy = 1;
  private size = 1;

  constructor(readonly cols: number, readonly rows: number, readonly width: number, readonly height: number) {
    this.dx = width / cols;
    this.dy = height / rows;
    this.tag = new Uint8Array(cols * rows);
    // KEEP: rounding 0.1 to Float32 can reject the next stroke at the same depth.
    // This made hundreds of cells flicker. Guarded by the non-integer depth test.
    this.z = new Float64Array(cols * rows);
  }

  begin(g: Grid) {
    this.g = g;
    g.wash ??= new Float32Array(g.ink.length);
    this.z.fill(-1000);
    this.tag.fill(TAG_NONE);
    this.frame();
    this.curTag = TAG_NONE;
    const b = this.box;
    b.c0 = this.cols; b.r0 = this.rows; b.c1 = b.r1 = -1; b.on = b.off = 0;
  }

  frame(x = 0, y = 0, angle = 0, size = 1, foreshorten = 1) {
    this.ox = x; this.oy = y; this.size = size;
    this.yy = Math.cos(angle) * size; this.yx = -Math.sin(angle) * size;
    this.xx = this.yy * foreshorten; this.xy = -this.yx * foreshorten;
  }

  // The wash supplies reflected colour in the space between the strokes of a glyph.
  ink(i: number, color: number, gain: number, glyph = 0, wash = 0.108) {
    const g = this.g, j = i * 3, k = gain / 255;
    const r = Math.min(1, (color >> 16) * k);
    const green = Math.min(1, ((color >> 8) & 255) * k);
    const b = Math.min(1, (color & 255) * k);
    g.glyph[i] = glyph || RAMP[Math.min(12, Math.floor(gain * 11.6))];
    g.ink[j] = r; g.ink[j + 1] = green; g.ink[j + 2] = b;
    const w = g.wash!;
    if (this.curTag === TAG_NONE || this.curTag === TAG_PEARL) {
      w[j] = Math.max(w[j], wash * r);
      w[j + 1] = Math.max(w[j + 1], wash * green);
      w[j + 2] = Math.max(w[j + 2], wash * b);
    } else {
      w[j] = wash * r; w[j + 1] = wash * green; w[j + 2] = wash * b;
    }
    this.tag[i] = this.curTag;
  }

  stroke(x: number, y: number, x1: number, y1: number, a: number, b: number,
         color: number, gain = 1, glyph = 0) {
    const ax = this.ox + this.xx * x + this.yx * y, ay = this.oy + this.xy * x + this.yy * y;
    const vx = this.xx * (x1 - x) + this.yx * (y1 - y), vy = this.xy * (x1 - x) + this.yy * (y1 - y);
    const { dx, dy, cols, rows, depth, z } = this;
    const inv = 1 / (vx * vx + vy * vy || 1);
    a *= this.size; b *= this.size;
    const feather = 0.59 * dy, rad = Math.max(a, b) + feather;
    const c0 = Math.floor((ax + Math.min(vx, 0) - rad) / dx), c1 = Math.floor((ax + Math.max(vx, 0) + rad) / dx);
    const r0 = Math.floor((ay + Math.min(vy, 0) - rad) / dy), r1 = Math.floor((ay + Math.max(vy, 0) + rad) / dy);
    if (this.curTag > TAG_NONE && this.curTag <= TAG_HORN) {
      const box = this.box;
      box.c0 = Math.min(box.c0, c0); box.c1 = Math.max(box.c1, c1);
      box.r0 = Math.min(box.r0, r0); box.r1 = Math.max(box.r1, r1);
      if (c0 < 0 || r0 < 0 || c1 >= cols || r1 >= rows) box.off++;
      else box.on++;
    }
    const fine = Math.max(a, b) < 0.45 * dy && !glyph ? lineGlyph(vx, vy) : glyph;
    const end = Math.min(c1, cols - 1), bottom = Math.min(r1, rows - 1);
    for (let row = Math.max(0, r0); row <= bottom; row++) {
      const py = (row + 0.5) * dy - ay;
      for (let c = Math.max(0, c0); c <= end; c++) {
        const i = row * cols + c;
        if (depth < z[i]) continue;
        const px = (c + 0.5) * dx - ax;
        const t = clamp((px * vx + py * vy) * inv, 0, 1);
        const rx = px - vx * t, ry = py - vy * t;
        const r = a + (b - a) * t;
        const d2 = rx * rx + ry * ry;
        if (d2 >= (r + feather) * (r + feather)) continue;
        const cover = Math.min(1, (r + feather - Math.sqrt(d2)) / feather);
        if (cover < 0.17) continue;
        const shade = 1.03 - 0.39 * d2 / ((r + feather) * (r + feather)) - (ry * 0.13 + rx * 0.06) / (r + feather);
        const k = gain * shade * cover;
        // Hold the brighter join of two brush segments on a single layer.
        if (depth === z[i] && cover < 1 && this.tag[i] === this.curTag) {
          const g = this.g.ink, j = i * 3;
          if (Math.max(g[j], g[j + 1], g[j + 2]) > k) continue;
        }
        z[i] = depth;
        this.ink(i, color, k, fine);
      }
    }
  }

  dot(x: number, y: number, radius: number, color: number, gain = 1, glyph = 0) {
    this.stroke(x, y, x, y, radius, radius, color, gain, glyph);
  }

  curve(x: number, y: number, bx: number, by: number, cx: number, cy: number,
        ex: number, ey: number, a: number, b: number, color: number, gain = 1, steps = 9) {
    let px = x, py = y, r = a;
    for (let j = 1; j <= steps; j++) {
      const q = j / steps, f = 1 - q;
      const nx = f * f * (f * x + 3 * q * bx) + q * q * (3 * f * cx + q * ex);
      const ny = f * f * (f * y + 3 * q * by) + q * q * (3 * f * cy + q * ey);
      const nr = a * f + b * q;
      this.stroke(px, py, nx, ny, r, nr, color, gain);
      px = nx; py = ny; r = nr;
    }
  }
}
