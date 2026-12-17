// Original scene for this project (not derived from any other work).
// Places kit addition (by the Gulangyu scene, used by the China scenes of the same batch): the kit's `flock`
// with every motion term a whole number of cycles per loop. The kit version bobs each bird with
// sin(1.3 * phase), which does not close the loop: a flock near the camera jumped visibly at the seam
// (placeChecks "no jump at the loop seam" failed on Gulangyu). Same arguments and look as `flock`.
import { Canvas, GL } from './canvas.js';
import { Camera } from './camera.js';
import { line } from './draw.js';
import { TAU, ihash } from './core.js';

export function flockLoop(cv: Canvas, cam: Camera, tt: number, L: number, n: number, cx: number, cy: number, cz: number, spread: number, col: number[], seed = 1) {
  for (let i = 0; i < n; i++) {
    const a = ihash(i, seed), b = ihash(i, seed, 2), c = ihash(i, seed, 3);
    const k = 3 + (i % 4);
    const ph = (TAU * k * tt) / L + a * TAU;
    const x = cx + (a - 0.5) * spread * 2 + Math.cos(ph) * spread * 0.15;
    const y = cy + (b - 0.5) * spread * 0.5 + Math.sin(ph * 2 + b * 5) * spread * 0.06;
    const z = cz + (c - 0.5) * spread + Math.sin(ph) * spread * 0.15;
    if (!cam.project(x, y, z)) continue;
    const flap = Math.sin((TAU * Math.round(L * (1.6 + a)) * tt) / L + b * 9);
    const size = cam.ppm * 0.8;
    const sx = cam.sx, sy = cam.sy, d = cam.sd;
    if (size > 1.6) {
      const w = size * 1.5;
      line(cv, sx - w, sy - flap * size * 0.6, d, sx, sy, d, col[0], col[1], col[2]);
      line(cv, sx, sy, d, sx + w, sy - flap * size * 0.6, d, col[0], col[1], col[2]);
    } else cv.putF(sx, sy, d, flap > 0.3 ? GL.v : flap < -0.3 ? GL.caret : GL.tilde, col[0], col[1], col[2]);
  }
}
