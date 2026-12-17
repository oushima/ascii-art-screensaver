// The same full-height plane is seen by every display. Draw positions are in world
// units, with the origin at top left. One unit spans 1% of a landscape's height.
import { type Grid, type SceneOptions } from '../scene.js';
import { TAU, clamp, glyphId, mulberry32 } from '../kit/math.js';
import { TagRaster } from '../dragon/tagraster.js';
import { blend } from '../dragon/common.js';

export const SUBJECT = 7;
export const OTHER = 8;
export const sparkle = glyphId('*'), grain = glyphId('.'), ring = glyphId('o');
const skyInk = [grain, glyphId(':'), glyphId('~')];
export const frac = (v: number) => v - Math.floor(v);
export const { sin, cos } = Math;

export class Stage extends TagRaster {
  readonly random: Float32Array;
  private readonly field: Float32Array;
  private readonly highlights: Float32Array;
  readonly settings: SceneOptions['settings'];
  readonly wide: number;
  readonly h: number;
  readonly w: number;
  private emission = false;
  phase = 0;
  cx = 0;
  cy = 0;
  constructor(o: SceneOptions) {
    const aspect = (2 * o.cols) / (3 * o.rows);
    const height = Math.max(100, 94 / aspect);
    super(o.cols, o.rows, height * aspect, height);
    this.settings = o.settings;
    this.w = this.width; this.h = height;
    this.wide = Math.max(0, this.w - 142);
    const random = mulberry32(o.seed ^ 0x87964e3);
    this.random = Float32Array.from({ length: 4096 }, random);
    this.field = Float32Array.from({ length: o.cols * o.rows }, random);
    this.highlights = new Float32Array(o.cols + o.rows);
  }

  start(g: Grid, phase: number) {
    this.begin(g);
    this.phase = phase;
    this.cx = this.w * 0.5 + (3 + this.wide * 0.36) * sin(phase * 2 + 0.8);
    this.cy = this.h * 0.5 + 2.4 * sin(phase * 3);
    this.depth = 0;
  }

  layer(depth: number, tag = SUBJECT, emission = false) {
    this.frame();
    this.emission = emission;
    this.curTag = tag;
    this.depth = depth;
  }

  // Light from a dying spark must fade to the background instead of
  // replacing it with a black streak. The nearest solid layer keeps its depth.
  override ink(i: number, color: number, gain: number, glyph = 0, wash = 0.108) {
    if (!this.emission) {
      super.ink(i, color, gain, glyph, wash);
      return;
    }
    const g = this.g, j = 3 * i;
    if (gain < 0.04 || gain < Math.max(g.ink[j], g.ink[j + 1], g.ink[j + 2])) return;
    const bg = g.wash!, a = bg[j], b = bg[j + 1], c = bg[j + 2];
    super.ink(i, color, gain, glyph, wash);
    bg[j] = Math.max(a, bg[j]); bg[j + 1] = Math.max(b, bg[j + 1]); bg[j + 2] = Math.max(c, bg[j + 2]);
  }

  sky(top: number, bottom: number, stars = true) {
    const { phase, g, cols, rows, field } = this;
    const wash = g.wash!;
    this.layer(-90, 0);
    for (let y = 0, i = 0; y < rows; y++) {
      const t = y / rows, n = blend(top, bottom, t * t);
      const red = (n >> 16) / 255, green = ((n >> 8) & 255) / 255, blue = (n & 255) / 255;
      // KEEP: interpolate the drifting grain. Moving a whole row at once changed
      // 57 cells in 0.0001 s in the clownfish seam guard.
      const offset = cols * frac(phase / TAU + 0.012 * sin(6 * phase + t * 9));
      const shift = Math.floor(offset), weight = offset - shift;
      const glow = 0.76 + 0.18 * cos(7 * phase - 13 * t);
      for (let x = 0; x < cols; x++, i++) {
        const a = field[y * cols + (x + shift) % cols];
        const b = field[y * cols + (x + shift + 1) % cols];
        const r = a + weight * (b - a);
        const k = glow * (0.85 + 0.15 * r);
        wash[3 * i] = k * red; wash[3 * i + 1] = k * green; wash[3 * i + 2] = k * blue;
        if (r > 0.843) {
          const s = r > 0.99 && stars;
          const v = (s ? 0.4 : 0.1) * (0.7 + 0.3 * cos(phase * 23 + r * 800));
          g.glyph[i] = s ? sparkle : skyInk[r > 0.96 ? 2 : r > 0.89 ? 1 : 0];
          g.ink[i * 3] = v * 0.65; g.ink[i * 3 + 1] = v * 0.8; g.ink[i * 3 + 2] = v;
        }
      }
    }
  }

  // Localised light through mist, water or glass. Light alone never owns a glyph.
  halo(x: number, y: number, rx: number, ry: number, color: number, gain: number) {
    if (gain <= 0 || rx <= 0 || ry <= 0) return;
    const { cols, rows, dx, dy } = this;
    const wash = this.g.wash!;
    const c0 = Math.max(0, Math.floor((x - rx) / dx)), c1 = Math.min(cols, Math.ceil((x + rx) / dx));
    const r0 = Math.max(0, Math.floor((y - ry) / dy)), r1 = Math.min(rows, Math.ceil((y + ry) / dy));
    const red = gain * (color >> 16) / 255, green = gain * ((color >> 8) & 255) / 255, blue = gain * (color & 255) / 255;
    for (let row = r0; row < r1; row++) {
      const v = ((row + 0.5) * dy - y) / ry, lim = 1 - v * v;
      for (let c = c0; c < c1; c++) {
        const u = ((c + 0.5) * dx - x) / rx, a = lim - u * u;
        if (a <= 0) continue;
        const k = a * a * a, j = (row * cols + c) * 3;
        wash[j] += k * red; wash[j + 1] += k * green; wash[j + 2] += k * blue;
      }
    }
  }

  oval(x: number, y: number, rx: number, ry: number, color: number, gain = 1, angle = 0) {
    const c = cos(angle), s = sin(angle);
    const boundX = Math.abs(rx * c) + Math.abs(ry * s), boundY = Math.abs(rx * s) + Math.abs(ry * c);
    const c0 = Math.max(0, Math.floor((x - boundX) / this.dx)), c1 = Math.min(this.cols, Math.ceil((x + boundX) / this.dx));
    const r0 = Math.max(0, Math.floor((y - boundY) / this.dy)), r1 = Math.min(this.rows, Math.ceil((y + boundY) / this.dy));
    for (let row = r0; row < r1; row++) for (let col = c0; col < c1; col++) {
      const i = row * this.cols + col;
      if (this.z[i] > this.depth) continue;
      const a = (col + 0.5) * this.dx - x, b = (row + 0.5) * this.dy - y;
      const u = (a * c + b * s) / rx, v = (b * c - a * s) / ry;
      const l = 1 - u * u - v * v;
      if (l <= 0) continue;
      this.z[i] = this.depth;
      this.ink(i, color, gain * (0.55 + 0.47 * Math.sqrt(l) - 0.15 * v - 0.09 * u));
    }
  }

  arc(x: number, y: number, rx: number, ry: number, start: number, end: number, thick: number, color: number, gain = 1) {
    const n = Math.min(132, Math.ceil(Math.abs(end - start) * Math.max(rx, ry) * 0.58) + 4);
    let ax = x + rx * cos(start), ay = y + ry * sin(start);
    for (let j = 1; j <= n; j++) {
      const a = start + (end - start) * j / n;
      const bx = x + rx * cos(a), by = y + ry * sin(a);
      this.stroke(ax, ay, bx, by, thick, thick, color, gain);
      ax = bx; ay = by;
    }
  }

  // Reflect the already-composited shore through travelling ripples.
  reflection(line: number, strength = 0.56) {
    const { rows, cols, dy, phase, g } = this;
    const edge = Math.floor(line / dy);
    for (let y = edge; y < rows; y++) {
      const f = (y - edge) / (rows - edge), sy = edge - 1 - Math.floor(2.85 * (y - edge));
      if (sy < 0) break;
      const drift = Math.round((1 + 4.5 * f) * sin(24 * phase - 52 * f + 2 * cos(17 * phase - 24 * f)));
      const k = strength * (1 - 0.44 * f) * (0.71 + 0.28 * sin(phase * 31 + 73 * f));
      for (let x = Math.max(0, -drift); x < Math.min(cols, cols - drift); x++) {
        const a = y * cols + x, b = sy * cols + x + drift;
        if (g.glyph[b]) {
          g.glyph[a] = ((x + 2 * y) % 3 ? glyphId('-') : glyphId('~'));
          for (let j = 0; j < 3; j++) g.ink[a * 3 + j] = g.ink[b * 3 + j] * k;
        }
        for (let j = 0; j < 3; j++) g.wash![a * 3 + j] += g.wash![b * 3 + j] * k;
        this.tag[a] = 0;
      }
    }
  }

  finish() {
    const { highlights, g, cols, rows, phase } = this;
    const wash = g.wash!;
    for (let j = 0; j < highlights.length; j++) {
      const a = sin(j * 13 / rows - phase * 25);
      highlights[j] = 0.9 + 0.22 * a;
    }
    for (let row = 0, i = 0; row < rows; row++) for (let x = 0; x < cols; x++, i++) {
      const v = highlights[row + x], j = i * 3;
      for (let c = j; c < j + 3; c++) {
        g.ink[c] = clamp(g.ink[c] * v, 0, 1);
        wash[c] = clamp(wash[c], 0, 0.65);
      }
    }
  }
}
