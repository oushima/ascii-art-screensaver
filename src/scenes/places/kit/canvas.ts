// Original scene for this project (not derived from any other work).
// Places kit: the letter canvas. A grid writer with a depth buffer and an object tag per cell, glyph families
// by material, tone mapping that rolls highlights off instead of saturating on one heavy letter, object-anchored
// dither, a wash writer that applies washScale once, and two post passes (silhouette outline, glyph thinning).
import type { Grid, PaintStyle } from '../../scene.js';
import { washScale } from '../../scene.js';
import { glyphOf, ihash } from './core.js';
import type { Camera } from './camera.js';

/** Virtual pixel size of a cell. Only the 2:3 proportion matters (the real cell is 2 wide by 3 tall). */
export const CW = 12;
export const CH = 18;
export const FAR = 1e9;

const ids = (s: string) => Uint8Array.from([...s].map(glyphOf));
/**
 * Glyph families, each ordered from lightest to heaviest ink. Pick the family by material so a surface reads
 * as its material: stone is blocky, plaster is soft and even, tile and timber are linear, water is wavy,
 * foliage is clumpy, metal is sharp, glass is gridded, mist and cloud are sparse.
 */
export const RAMP = {
  generic: ids(".,:;!il1=+xcrv<>{}[]tzjneuao@#0&8%BQ$"),
  stone: ids(".,:;=+xX#%&8B@"),
  marble: ids(".,:;-=+*#"),
  plaster: ids(".,:;-=+*o%#"),
  brick: ids(".,:=+#%8B"),
  tile: ids(".,:;=+*#%"), // no line glyphs: the channels draw their own along the slope
  timber: ids(".:;!|lI1]#"),
  water: ids(".,-~:=~*"),
  foliage: ids(".,:;\"*%&@#"),
  grass: ids(".,'\";:v*w"),
  metal: ids(".,:+x*#$"),
  glass: ids(".:;=+x#%"),
  mist: ids(".,:-~"),
  cloud: ids(".,:;~-=o"),
  rock: ids(".,:;!/\\|%#&@"),
};
export type Ramp = Uint8Array;

export const GL = {
  blank: 0, pipe: glyphOf('|'), dash: glyphOf('-'), slash: glyphOf('/'), back: glyphOf('\\'), under: glyphOf('_'), dot: glyphOf('.'),
  comma: glyphOf(','), colon: glyphOf(':'), semi: glyphOf(';'), quote: glyphOf("'"), dquote: glyphOf('"'), tick: glyphOf('`'), plus: glyphOf('+'),
  star: glyphOf('*'), o: glyphOf('o'), O: glyphOf('O'), zero: glyphOf('0'), at: glyphOf('@'), eq: glyphOf('='), tilde: glyphOf('~'),
  caret: glyphOf('^'), bang: glyphOf('!'), x: glyphOf('x'), hash: glyphOf('#'), lt: glyphOf('<'), gt: glyphOf('>'), v: glyphOf('v'),
  l: glyphOf('l'), i: glyphOf('i'), lbr: glyphOf('['), rbr: glyphOf(']'), lpar: glyphOf('('), rpar: glyphOf(')'), H: glyphOf('H'), A: glyphOf('A'),
  w: glyphOf('w'), m: glyphOf('m'), amp: glyphOf('&'), pct: glyphOf('%'), dollar: glyphOf('$'), Y: glyphOf('Y'), T: glyphOf('T'),
};

// Matched glyph weights and directions keep the material's texture as the grain shifts.
const GRAIN_VARIANT = new Uint8Array(95);
for (const [a, b] of [".'", ",`", ":;", "|!", "_-", "/<", "\\>", "=~", "%#", "&@", "0O", "o*", "x+", "[]", "8B", '"^']) {
  GRAIN_VARIANT[glyphOf(a)] = glyphOf(b);
  GRAIN_VARIANT[glyphOf(b)] = glyphOf(a);
}

/** Which of | - / \ follows a direction on screen given in cells (x right, y down). */
export function lineGlyph(dx: number, dy: number): number {
  const ax = Math.abs(dx), ay = Math.abs(dy) * 1.5; // a cell is 1.5 times taller than wide
  if (ay > 2.1 * ax) return GL.pipe;
  if (ax > 2.1 * ay) return GL.dash;
  return dx * dy < 0 ? GL.slash : GL.back;
}

/** Glyph of a ramp for brightness l (0..1) with a dither offset d in ramp steps (-0.5..0.5). */
export function rampGlyph(ramp: Ramp, l: number, d = 0): number {
  const n = ramp.length;
  let k = Math.floor(l * (n - 0.01) + d);
  k = k < 0 ? 0 : k >= n ? n - 1 : k;
  return ramp[k];
}

// Lighter-glyph map for thinning (aerial perspective, mist): a glyph's position in the generic weight order.
// symbols only: thinning a letter into another letter can spell something; brief rule: no readable text
const WEIGHT = ".,'`:;-~_^\"!|/\\=+<>*xo{}[]()%&8#@$";
const LIGHTER = new Uint8Array(96 * 11);
{
  const pos = new Float32Array(96).fill(-1);
  for (let i = 0; i < WEIGHT.length; i++) pos[glyphOf(WEIGHT[i])] = i / (WEIGHT.length - 1);
  const lines = '|/\\-_=~';
  for (let g = 0; g < 96; g++) for (let s = 0; s <= 10; s++) {
    const a = s / 10;
    let out = g;
    if (g > 0 && pos[g] >= 0) {
      const ch = String.fromCharCode(g + 32);
      if (lines.includes(ch)) out = a > 0.75 ? glyphOf(a > 0.9 ? '.' : ch === '|' ? ':' : '-') : g;
      else {
        const target = pos[g] * (1 - a);
        out = glyphOf(WEIGHT[Math.max(0, Math.round(target * (WEIGHT.length - 1)))]);
      }
    }
    LIGHTER[g * 11 + s] = out;
  }
}
/** The same glyph drawn lighter by amount a (0 = unchanged, 1 = a dot): mist, distance, fading. */
export const thinGlyph = (g: number, a: number) => LIGHTER[g * 11 + (a <= 0 ? 0 : a >= 1 ? 10 : Math.round(a * 10))];

/** A grid with a depth buffer, object tags and a wash writer. Draw everything through it. */
export class Canvas {
  g!: Grid;
  cols = 0; rows = 0; n = 0;
  z = new Float32Array(0);
  tag = new Uint16Array(0);
  /** Set by atmosphere() for cells it has already fogged, so it can run before water and again after the sky. */
  fogged = new Uint8Array(0);
  wash: Float32Array<ArrayBufferLike> = new Float32Array(0);
  /** Tag written by put() (set it before drawing an object so outlines and effects can tell objects apart). */
  curTag = 1;
  /** washScale(paint): wash values are multiplied by this once, inside the wash writers. */
  readonly washK: number;
  private skipBits = new Uint8Array(32);
  // tone() results
  tr = 0; tg = 0; tb = 0; tl = 0;
  constructor(paint: PaintStyle) { this.washK = washScale(paint); }

  /** Bind a grid and clear everything (glyphs, ink, wash, depth). Call first in render(). */
  begin(g: Grid) {
    this.g = g; this.cols = g.cols; this.rows = g.rows; this.n = g.cols * g.rows;
    if (this.z.length !== this.n) { this.z = new Float32Array(this.n); this.tag = new Uint16Array(this.n); this.fogged = new Uint8Array(this.n); }
    g.wash ??= new Float32Array(this.n * 3);
    this.wash = g.wash;
    this.z.fill(FAR); this.tag.fill(0); this.fogged.fill(0);
    g.glyph.fill(0); g.ink.fill(0); this.wash.fill(0);
    this.curTag = 1;
  }

  /** Put a glyph in cell (c, r) if depth is nearer than what is there. Ink is clamped to 0..1. */
  put(c: number, r: number, depth: number, glyph: number, R: number, G: number, B: number): boolean {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return false;
    const i = r * this.cols + c;
    if (depth >= this.z[i]) return false;
    this.z[i] = depth; this.tag[i] = this.curTag;
    this.g.glyph[i] = glyph;
    const ink = this.g.ink, j = i * 3;
    ink[j] = R < 0 ? 0 : R > 1 ? 1 : R; ink[j + 1] = G < 0 ? 0 : G > 1 ? 1 : G; ink[j + 2] = B < 0 ? 0 : B > 1 ? 1 : B;
    return true;
  }
  /** put() at fractional cell coordinates (as returned by Camera.project). */
  putF(sx: number, sy: number, depth: number, glyph: number, R: number, G: number, B: number): boolean {
    return this.put(Math.floor(sx), Math.floor(sy), depth, glyph, R, G, B);
  }
  /** Overwrite ink and glyph of a cell regardless of depth (post effects). */
  set(i: number, glyph: number, R: number, G: number, B: number) {
    this.g.glyph[i] = glyph;
    const ink = this.g.ink, j = i * 3;
    ink[j] = R < 0 ? 0 : R > 1 ? 1 : R; ink[j + 1] = G < 0 ? 0 : G > 1 ? 1 : G; ink[j + 2] = B < 0 ? 0 : B > 1 ? 1 : B;
  }

  /** Re-pick bright grain on material surfaces whose authored strokes can outlast a light wave. */
  shiftGrain(cam: Camera, tt: number, loop: number, tagMask: number, grassTag?: number) {
    // KEEP: run after material shading and post effects. The Suzhou gate held a colon for 45 s
    // after material shading. The 190x106 place check catches this even with the mesh light wave.
    const { glyph, ink } = this.g;
    const period = 2 * Math.ceil(loop / 10);
    const phase = (tt * period) / loop;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        const tag = this.tag[i], g = glyph[i], j = i * 3;
        let alt = GRAIN_VARIANT[g];
        if (tag === grassTag) {
          if (g === GL.w) alt = GL.v;
          if (g === GL.v) alt = GL.w;
        }
        if (!alt || !(tagMask & (1 << tag)) || Math.max(ink[j], ink[j + 1], ink[j + 2]) < 0.28) continue;
        const depth = this.z[i];
        cam.ray(c, r);
        const d = Math.max(1, cam.scaleAt(depth)) * 0.5;
        const x = Math.floor((cam.ex + cam.dx * depth) * d);
        const y = Math.floor((cam.ey + cam.dy * depth) * d);
        const z = Math.floor((cam.ez + cam.dz * depth) * d);
        if (Math.floor(phase + ihash(x, y, z) * 0.5) & 1) glyph[i] = alt;
      }
    }
  }
  /** Fill a cell rectangle (inclusive) at a depth with one glyph and colour (screen-space panels, overlays). */
  fillRect(c0: number, r0: number, c1: number, r1: number, depth: number, glyph: number, R: number, G: number, B: number) {
    for (let r = Math.max(0, r0); r <= Math.min(this.rows - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(this.cols - 1, c1); c++) this.put(c, r, depth, glyph, R, G, B);
  }
  /**
   * Hatch a cell rectangle with a line glyph every `every` cells along a direction (dx, dy in cells), offset by
   * `phase` (move it with an object-anchored value, never a fixed screen pattern).
   */
  hatch(c0: number, r0: number, c1: number, r1: number, depth: number, dx: number, dy: number, every: number, phase: number, R: number, G: number, B: number) {
    const g = lineGlyph(dx, dy), nx = -dy * 1.5, ny = dx, nl = Math.hypot(nx, ny) || 1;
    for (let r = Math.max(0, r0); r <= Math.min(this.rows - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(this.cols - 1, c1); c++) {
      const q = (c * nx + r * ny) / nl + phase;
      if (q - Math.floor(q / every) * every < 1) this.put(c, r, depth, g, R, G, B);
    }
  }
  /** True when nothing has been drawn in cell i (sky). */
  empty(i: number) { return this.z[i] >= FAR; }

  /** Wash writers: values are in display units (what you want to see); washScale is applied here once. */
  washSet(i: number, R: number, G: number, B: number) {
    const w = this.wash, j = i * 3, k = this.washK;
    w[j] = R * k; w[j + 1] = G * k; w[j + 2] = B * k;
  }
  washAdd(i: number, R: number, G: number, B: number) {
    const w = this.wash, j = i * 3, k = this.washK;
    w[j] += R * k; w[j + 1] += G * k; w[j + 2] += B * k;
  }
  /** Blend the wash of cell i towards a colour by a (0..1). */
  washMix(i: number, R: number, G: number, B: number, a: number) {
    const w = this.wash, j = i * 3, k = this.washK;
    w[j] += (R * k - w[j]) * a; w[j + 1] += (G * k - w[j + 1]) * a; w[j + 2] += (B * k - w[j + 2]) * a;
  }
  /** Soft round light in the wash (cells; ry in rows). Cheap: only touches the box it covers. */
  washGlow(cx: number, cy: number, rx: number, R: number, G: number, B: number, onlyEmpty = false) {
    const ry = rx / 1.5;
    const c0 = Math.max(0, Math.floor(cx - rx * 2)), c1 = Math.min(this.cols - 1, Math.ceil(cx + rx * 2));
    const r0 = Math.max(0, Math.floor(cy - ry * 2)), r1 = Math.min(this.rows - 1, Math.ceil(cy + ry * 2));
    for (let r = r0; r <= r1; r++) {
      const dy = (r + 0.5 - cy) / ry;
      for (let c = c0; c <= c1; c++) {
        const dx = (c + 0.5 - cx) / rx;
        const e = Math.exp(-(dx * dx + dy * dy) * 1.2);
        if (e < 0.01) continue;
        const i = r * this.cols + c;
        if (onlyEmpty && this.z[i] < FAR) continue;
        this.washAdd(i, R * e, G * e, B * e);
      }
    }
  }

  /**
   * Tone map a light value (may exceed 1) into tr tg tb (ink, 0..1) and tl (0..1 brightness that picks the
   * letter). Highlights roll off and bleed to white instead of every bright cell becoming the heaviest glyph.
   */
  tone(r: number, g: number, b: number, exposure = 1) {
    r *= exposure; g *= exposure; b *= exposure;
    const l0 = 0.3 * r + 0.55 * g + 0.15 * b;
    const l1 = 1 - Math.exp(-1.7 * l0);
    const k = l0 > 1e-5 ? l1 / l0 * 1.08 : 1;
    r *= k; g *= k; b *= k;
    const m = r > g ? (r > b ? r : b) : g > b ? g : b;
    if (m > 1) { const e = (m - 1) * 0.6; r = r / m + e; g = g / m + e; b = b / m + e; }
    this.tr = r > 1 ? 1 : r; this.tg = g > 1 ? 1 : g; this.tb = b > 1 ? 1 : b; this.tl = l1;
  }

  /**
   * Shade-and-put in one call: light value (r,g,b) through tone(), glyph from `ramp` with a dither keyed to an
   * object-anchored id (ax, ay: integer coordinates in the object's own space, so the dither sticks to the
   * object while the camera moves instead of sparkling).
   */
  shadePut(c: number, r: number, depth: number, ramp: Ramp, R: number, G: number, B: number, ax: number, ay: number, dither = 0.7): boolean {
    this.tone(R, G, B);
    const d = (ihash(ax, ay, this.curTag) - 0.5) * dither;
    return this.put(c, r, depth, rampGlyph(ramp, this.tl, d), this.tr, this.tg, this.tb);
  }

  /**
   * Silhouette pass: cells whose upper or side neighbour is much farther (or another object) get a line glyph
   * along the edge, lit by `rim` (added) . Gives every building, ridge and tower a crisp readable outline.
   */
  outline(rim: number[], k = 1, ratio = 1.25, minTag = 1, skipTags: number[] = []) {
    const { cols, rows, z, tag } = this;
    const skip = this.skipBits; skip.fill(0); // tags < 256 only
    for (let k = 0; k < skipTags.length; k++) { const t = skipTags[k]; if (t < 256) skip[t >> 3] |= 1 << (t & 7); }
    const gl = this.g.glyph, ink = this.g.ink;
    for (let r = 1; r < rows; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const i = r * cols + c;
        const d = z[i];
        if (d >= FAR || tag[i] < minTag) continue;
        const tg = tag[i];
        if (tg < 256 && skip[tg >> 3] & (1 << (tg & 7))) continue;
        const up = z[i - cols] > d * ratio, lf = z[i - 1] > d * ratio, rt = z[i + 1] > d * ratio;
        if (!up && !lf && !rt) continue;
        let g: number;
        if (up && lf && !rt) g = GL.slash;
        else if (up && rt && !lf) g = GL.back;
        else if (up) g = (z[i - cols - 1] > d * ratio && z[i - cols + 1] > d * ratio) ? GL.dash : GL.under;
        else g = GL.pipe;
        // a plain top edge keeps the material's own letter (it follows the object as the camera slides along a
        // long horizontal edge; a fixed '-' there would sit in one cell for as long as the move lasts)
        if (!(up && !lf && !rt) || gl[i] === 0) gl[i] = g;
        const j = i * 3;
        ink[j] = Math.min(1, ink[j] * 0.8 + rim[0] * k); ink[j + 1] = Math.min(1, ink[j + 1] * 0.8 + rim[1] * k); ink[j + 2] = Math.min(1, ink[j + 2] * 0.8 + rim[2] * k);
      }
    }
  }
}
