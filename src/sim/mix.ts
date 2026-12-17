// Dissolve between two frames of the same scene: used to hide the jump where a loop restarts.
import type { Grid } from '../scenes/scene.js';

/** Stable per-cell threshold in 0..1 (integer hash). */
function cellHash(i: number): number {
  let x = (i * 2654435761) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

/** dst = dissolve(a, b, w): w = 0 gives a, w = 1 gives b. Letters switch per cell; wash blends linearly. */
export function mixInto(dst: Grid, a: Grid, b: Grid, w: number) {
  const s = w * w * (3 - 2 * w);
  const n = a.glyph.length;
  for (let i = 0; i < n; i++) {
    if (cellHash(i) < s) {
      dst.glyph[i] = b.glyph[i];
      dst.ink[i * 3] = b.ink[i * 3]; dst.ink[i * 3 + 1] = b.ink[i * 3 + 1]; dst.ink[i * 3 + 2] = b.ink[i * 3 + 2];
    } else {
      dst.glyph[i] = a.glyph[i];
      dst.ink[i * 3] = a.ink[i * 3]; dst.ink[i * 3 + 1] = a.ink[i * 3 + 1]; dst.ink[i * 3 + 2] = a.ink[i * 3 + 2];
    }
  }
  if (a.wash || b.wash) {
    dst.wash ??= new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) dst.wash[i] = (a.wash ? a.wash[i] : 0) * (1 - s) + (b.wash ? b.wash[i] : 0) * s;
  }
}

/** Times to render for a looping scene whose restart is not seamless. */
export function loopPlan(c: number, L: number, overlap: number): { t: number; t2: number; w: number } {
  const ov = Math.min(overlap, L / 3);
  if (ov <= 0) return { t: c, t2: 0, w: 0 };
  const P = L - ov;
  const n = Math.floor(c / P);
  const u = c - n * P;
  const t = u + (n > 0 ? ov : 0);
  const w = u > P - ov ? (u - (P - ov)) / ov : 0;
  return { t, t2: u + ov - P, w };
}
