// Original scene for this project (not derived from any other work).
// Places kit addition (from the Tiger Leaping Gorge scene): terrain shadows. drawTerrain lights every face by its
// normal only, so a deep gorge is as bright at the bottom as on the peaks. A HorizonMap is baked once at create()
// for a fixed light azimuth (the sun's or the moon's): for each coarse texel, the steepest angle at which the
// terrain rises towards that azimuth. A texel is in shadow while the light is lower than that angle, so as the
// sun sinks the shadow line climbs the walls and only the high snow keeps the light (alpenglow).
import { Canvas, FAR } from './canvas.js';
import { Camera } from './camera.js';
import { Heightfield } from './terrain.js';

export class HorizonMap {
  readonly M: number; readonly step: number;
  /** tan of the horizon elevation towards the light azimuth, per coarse texel. */
  readonly tanH: Float32Array;
  constructor(readonly hf: Heightfield, azDeg: number, stride = 4, maxDist = 7000) {
    const M = Math.max(8, Math.floor(hf.N / stride));
    this.M = M; this.step = hf.size / M;
    this.tanH = new Float32Array(M * M);
    const az = (azDeg * Math.PI) / 180, dx = Math.sin(az), dz = Math.cos(az);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = hf.x0 + (i + 0.5) * this.step, z = hf.z0 + (j + 0.5) * this.step;
      const h0 = hf.height(x, z) + 2;
      let best = -1, d = this.step * 0.7;
      while (d < maxDist) {
        const t = (hf.height(x + dx * d, z + dz * d) - h0) / d;
        if (t > best) best = t;
        d *= 1.09;
      }
      this.tanH[j * M + i] = best;
    }
  }
  /** Horizon tan at world x, z (bilinear, wraps like the heightfield). */
  at(x: number, z: number): number {
    const M = this.M;
    const fx = (x - this.hf.x0) / this.step - 0.5, fz = (z - this.hf.z0) / this.step - 0.5;
    const xi = Math.floor(fx), zi = Math.floor(fz), u = fx - xi, v = fz - zi;
    const x0 = ((xi % M) + M) % M, x1 = (x0 + 1) % M, z0 = ((zi % M) + M) % M, z1 = (z0 + 1) % M;
    const T = this.tanH;
    const a = T[z0 * M + x0], b = T[z0 * M + x1], c = T[z1 * M + x0], d = T[z1 * M + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
}

/**
 * Darken terrain cells (canvas tag) that lie in the shadow of the terrain. Two maps (sun and moon azimuth) are
 * blended by `night` (0 sun, 1 moon); `sunTan` / `moonTan` are the tangents of the lights' elevations. Shadowed
 * cells keep `amb` of their light (sky light). Run it right after drawTerrain, before the atmosphere.
 */
export function terrainShadow(cv: Canvas, cam: Camera, sun: HorizonMap, moon: HorizonMap, sunTan: number, moonTan: number, night: number, amb: number, tag = 2, soft = 0.06) {
  const { cols, rows } = cv;
  const Z = cv.z, TG = cv.tag, ink = cv.g.ink, wash = cv.wash;
  const CA = cam.colA, CB = cam.colB, RY = cam.rowY;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  const useS = night < 0.98, useM = night > 0.02;
  for (let r = 0; r < rows; r++) {
    const Y = RY[r];
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (TG[i] !== tag) continue;
      const d = Z[i];
      if (d >= FAR) continue;
      const a = CA[c], b = CB[c];
      const x = ex + (rx * a + ux * Y + fx * b) * d, z = ez + (rz * a + uz * Y + fz * b) * d;
      let lit = 0;
      if (useS) { const q = (sunTan - sun.at(x, z)) / soft + 0.5; lit += (1 - night) * (q < 0 ? 0 : q > 1 ? 1 : q); }
      if (useM) { const q = (moonTan - moon.at(x, z)) / soft + 0.5; lit += night * (q < 0 ? 0 : q > 1 ? 1 : q); }
      if (lit > 0.995) continue;
      const k = amb + (1 - amb) * lit;
      const j = i * 3;
      ink[j] *= k; ink[j + 1] *= k; ink[j + 2] *= k;
      wash[j] *= k; wash[j + 1] *= k; wash[j + 2] *= k;
    }
  }
}
