// Original scene for this project (not derived from any other work).
// Places kit addition (from the china-great-wall scene, shared by china-xian-city-wall and china-pingyao):
// - grain(): a burn-in guard for big lit faces that barely move on screen. Mesh.shimmer re-picks the dithered
//   letter, but a face whose light sits at the top of its ramp (sunlit brick) has nothing to dither between, and
//   a mid-tone re-pick often lands on the same letter. grain() re-picks among heavy letters when bright and steps
//   one letter either side of the ramp otherwise, a few times per loop, staggered and keyed to object cells.
// - clampWash(): stacked glows (lanterns, drones, lamps) can add past the wash range; keep it within 0..1.2.
import type { Grid } from '../../scene.js';
import { GL, Ramp, rampGlyph } from './canvas.js';
import type { Frag } from './mesh.js';
import { ihash } from './core.js';

const HEAVY = [GL.pct, GL.hash, GL.amp, GL.hash, GL.pct, GL.eq];

/** Re-pick the letter of a lit face 16 times per loop (staggered per object cell); call first in a shade(). */
export function grain(f: Frag, ramp: Ramp) {
  const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5);
  const k = Math.floor((f.tt * 16) / f.L + ihash(uc, vc, 9) * 16) % 16;
  if (f.lum >= 0.62) { f.glyph = HEAVY[(k + Math.floor(ihash(uc, vc, 31) * 6)) % HEAVY.length]; return; }
  f.glyph = rampGlyph(ramp, f.lum, (k & 1 ? 0.5 : -0.5) + (ihash(uc, vc, 5) - 0.5) * 0.3);
}

/** Clamp the wash to 1.2 after a frame (the contract allows 0..1.5). */
export function clampWash(g: Grid) { const w = g.wash; if (w) for (let i = 0; i < w.length; i++) if (w[i] > 1.2) w[i] = 1.2; }
