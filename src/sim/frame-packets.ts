import type { Slice } from '../main/layout.js';

export function packRGB(source: Float32Array, target: Uint8Array) {
  for (let i = 0; i < source.length; i++) {
    const value = source[i] * 255 + 0.5;
    target[i] = value < 0 ? 0 : value > 255 ? 255 : value;
  }
}

type Planes = { glyph: Uint8Array; ink: Uint8Array; wash?: Uint8Array };

/** Writable packet storage owned by one display. The port clones it before the next frame. */
export class FrameSlice {
  readonly cols: number;
  readonly rows: number;
  private scratch?: Planes;

  constructor(private fullCols: number, private fullRows: number, private slice: Slice) {
    this.cols = slice.c1 - slice.c0;
    this.rows = slice.r1 - slice.r0;
  }

  read(glyph: Uint8Array, ink: Uint8Array, wash: Uint8Array | undefined, x: number, y: number): Planes {
    const { fullCols, fullRows, cols, rows } = this;
    if (x === 0 && y === 0 && cols === fullCols && rows === fullRows) return { glyph, ink, wash };

    const cells = cols * rows;
    const out = this.scratch ??= { glyph: new Uint8Array(cells), ink: new Uint8Array(cells * 3) };
    if (wash) out.wash ??= new Uint8Array(cells * 3);
    const sourceX = this.slice.c0 - x, sourceY = this.slice.r0 - y;
    const left = Math.min(cols, Math.max(0, -sourceX)), right = Math.max(left, Math.min(cols, fullCols - sourceX));
    const top = Math.min(rows, Math.max(0, -sourceY)), bottom = Math.max(top, Math.min(rows, fullRows - sourceY));
    this.copy(glyph, out.glyph, sourceX, sourceY, left, right, top, bottom, 1);
    this.copy(ink, out.ink, sourceX, sourceY, left, right, top, bottom, 3);
    if (wash && out.wash) this.copy(wash, out.wash, sourceX, sourceY, left, right, top, bottom, 3);
    return { glyph: out.glyph, ink: out.ink, wash: wash ? out.wash : undefined };
  }

  private copy(source: Uint8Array, target: Uint8Array, x: number, y: number, left: number, right: number, top: number, bottom: number, channels: number) {
    const stride = this.cols * channels;
    if (left === right || top === bottom) {
      target.fill(0);
      return;
    }
    target.fill(0, 0, top * stride);
    target.fill(0, bottom * stride);
    const start = left * channels, end = right * channels;
    const len = end - start, fullStride = this.fullCols * channels;
    let src = (y + top) * fullStride + x * channels + start;
    for (let dst = top * stride; dst < bottom * stride; dst += stride, src += fullStride) {
      if (start > 0) target.fill(0, dst, dst + start);
      target.set(source.subarray(src, src + len), dst + start);
      if (end < stride) target.fill(0, dst + end, dst + stride);
    }
  }
}
