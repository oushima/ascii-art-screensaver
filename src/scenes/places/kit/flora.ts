// Original scene for this project (not derived from any other work).
// Places kit: plants. A Flora holds many plant instances placed at create(); draw() renders each with blobs and
// strokes at a level of detail that follows its size on screen, swayed by one shared wind field (periodic in
// the loop). Kinds: pine (flat tiered pads), broadleaf, willow (hanging strands), bamboo (clumps of culms with
// feathery tops that arch, e.g. over the Li River), cypress, palm, reeds, grass tufts, lotus (pads and flowers
// on water), rice (a field of green or water-mirror strips is terrain; this draws seedlings).
import { Canvas, GL, RAMP } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { blob, stroke } from './draw.js';
import { TAU, ihash, noiseP } from './core.js';

export type PlantKind = 'pine' | 'broadleaf' | 'willow' | 'bamboo' | 'cypress' | 'palm' | 'reed' | 'grass' | 'lotus';
const KINDS: PlantKind[] = ['pine', 'broadleaf', 'willow', 'bamboo', 'cypress', 'palm', 'reed', 'grass', 'lotus'];

export interface FloraColors { leaf: number[]; leaf2: number[]; trunk: number[]; flower: number[] }
export const FLORA_COLORS: FloraColors = { leaf: [0.16, 0.42, 0.2], leaf2: [0.36, 0.55, 0.22], trunk: [0.3, 0.2, 0.13], flower: [0.95, 0.45, 0.6] };

/**
 * The shared wind: horizontal sway (m per m of height) at a place and time. Gusts travel across the world;
 * every term closes over the loop.
 */
export function wind(x: number, z: number, tt: number, L: number, strength = 1): number {
  const P = 32;
  const g = noiseP(x / 40 + (P * 2 * tt) / L, z / 40, P) - 0.5;
  return strength * (0.03 * Math.sin((TAU * 9 * tt) / L + x * 0.05 + z * 0.03) + 0.08 * g);
}

export class Flora {
  private d: number[] = []; // kind, x, y, z, height, lean, seed, yaw
  private n = 0;
  colors: FloraColors = FLORA_COLORS;
  /** Wind strength multiplier. */
  windK = 1;
  tag = 6;
  private tc = [0, 0, 0]; private cc = [0, 0, 0];

  /** Add a plant: kind, base position, height (m), lean (m of top offset towards +x, e.g. bamboo over water). */
  add(kind: PlantKind, x: number, y: number, z: number, height: number, lean = 0, seed = this.n, yaw = 0) {
    this.d.push(KINDS.indexOf(kind), x, y, z, height, lean, seed, yaw);
    this.n++;
  }
  get count() { return this.n; }
  private arr: Float64Array | null = null;

  /**
   * Draw every plant (culled by distance `far` and the screen). `lightK` scales the light (plants in shade),
   * `wrapX` repeats the plants every wrapX metres along x around the camera (0 = no repeat) for panoramas, same
   * for wrapZ along z (forward travel).
   */
  draw(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, far = 1500, lightK = 1, wrapX = 0, wrapZ = 0) {
    const a = this.arr ?? (this.arr = Float64Array.from(this.d));
    const col = this.colors;
    cv.curTag = this.tag;
    for (let i = 0; i < this.n; i++) {
      const k = i * 8;
      const kind = KINDS[a[k]];
      let x = a[k + 1], z = a[k + 3];
      if (wrapX > 0) x -= wrapX * Math.round((x - cam.ex) / wrapX);
      if (wrapZ > 0) z -= wrapZ * Math.round((z - cam.ez) / wrapZ);
      const y = a[k + 2], h = a[k + 4], lean = a[k + 5], seed = a[k + 6];
      const dx = x - cam.ex, dz = z - cam.ez;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > far * far) continue;
      // in front of the eye at all?
      if (dx * cam.fx + dz * cam.fz < -h * 2 && !cam.cyl) continue;
      if (!cam.project(x, y + h * 0.5, z)) continue;
      const sx = cam.sx, sy = cam.sy;
      const sizeR = h * cam.ppm; // rows tall
      if (sx < -sizeR * 2 - 4 || sx > cv.cols + sizeR * 2 + 4 || sy < -sizeR - 4 || sy > cv.rows + sizeR + 4) continue;
      const sw = wind(x, z, tt, L, this.windK) * h + lean;
      this.plant(cv, cam, s, kind, x, y, z, h, sw, seed, sizeR, col, lightK, tt, L);
    }
  }

  private plant(cv: Canvas, cam: Camera, s: Tod, kind: PlantKind, x: number, y: number, z: number, h: number, sw: number, seed: number, sizeR: number, col: FloraColors, gain: number, tt: number, L: number) {
    const tr = col.trunk, lf = col.leaf, l2 = col.leaf2;
    const kk = (s.amb[0] + s.key[0] * 0.5) * gain;
    const trunkC = this.tc; trunkC[0] = tr[0] * kk * 1.6; trunkC[1] = tr[1] * kk * 1.6; trunkC[2] = tr[2] * kk * 1.6;
    const id = seed * 131 + 7;
    switch (kind) {
      case 'pine': {
        // a leaning trunk with 3-5 flat pads in tiers, the top one widest to the side (welcoming pine)
        const tx = x + sw * 0.6, ty = y + h * 0.95;
        stroke(cv, cam, x, y, z, tx, ty, z, trunkC[0], trunkC[1], trunkC[2]);
        const tiers = 3 + (seed % 3);
        for (let t = 0; t < tiers; t++) {
          const q = 0.45 + (0.55 * t) / tiers;
          const side = ihash(seed, t) < 0.5 ? -1 : 1;
          const px = x + sw * q + side * h * 0.18 * (1 - q * 0.5), py = y + h * q, pz = z + (ihash(seed, t, 3) - 0.5) * h * 0.2;
          const r = h * (0.22 - 0.08 * q) * (0.8 + 0.4 * ihash(seed, t, 5));
          if (sizeR > 3) stroke(cv, cam, x + sw * q, py - r * 0.2, z, px, py, pz, trunkC[0], trunkC[1], trunkC[2]);
          blob(cv, cam, s, px, py, pz, r, ihash(seed, t, 9) < 0.5 ? lf : l2, RAMP.foliage, id + t, 0.42, 0.45, gain);
        }
        break;
      }
      case 'broadleaf': {
        stroke(cv, cam, x, y, z, x + sw * 0.3, y + h * 0.55, z, trunkC[0], trunkC[1], trunkC[2]);
        const nb = sizeR > 6 ? 5 : 2;
        for (let b = 0; b < nb; b++) {
          const a = (TAU * b) / nb + seed;
          const r = h * (nb > 2 ? 0.26 : 0.36);
          blob(cv, cam, s, x + sw * 0.8 + Math.cos(a) * h * 0.18, y + h * (0.66 + 0.12 * Math.sin(a * 1.7)), z + Math.sin(a) * h * 0.18, r, b & 1 ? lf : l2, RAMP.foliage, id + b, 0.9, 0.4, gain);
        }
        break;
      }
      case 'cypress': {
        stroke(cv, cam, x, y, z, x, y + h * 0.3, z, trunkC[0], trunkC[1], trunkC[2]);
        blob(cv, cam, s, x + sw * 0.5, y + h * 0.55, z, h * 0.2, lf, RAMP.foliage, id, 2.2, 0.3, gain);
        break;
      }
      case 'willow': {
        const tx = x + sw * 0.2, ty = y + h * 0.85;
        stroke(cv, cam, x, y, z, tx, ty, z, trunkC[0], trunkC[1], trunkC[2]);
        blob(cv, cam, s, tx, ty, z, h * 0.25, lf, RAMP.foliage, id, 0.6, 0.4, gain);
        // hanging strands swing with the wind, the longer ones later
        const ns = sizeR > 8 ? 14 : sizeR > 3 ? 7 : 3;
        for (let k = 0; k < ns; k++) {
          const a = (TAU * k) / ns + seed;
          const rx = Math.cos(a) * h * 0.32, rz = Math.sin(a) * h * 0.32;
          const len = h * (0.45 + 0.3 * ihash(seed, k));
          const swing = sw * 0.8 + 0.06 * h * Math.sin((TAU * 4 * tt) / L + k);
          const kk2 = (s.amb[1] + s.key[1] * 0.7) * gain * 1.4;
          stroke(cv, cam, tx + rx, ty, z + rz, tx + rx * 1.15 + swing, ty - len, z + rz * 1.15, l2[0] * kk2, l2[1] * kk2, l2[2] * kk2);
        }
        break;
      }
      case 'bamboo': {
        // a clump of culms that arch over (lean), feathery leaves along the upper half
        const nc = sizeR > 10 ? 7 : sizeR > 4 ? 4 : 2;
        for (let c = 0; c < nc; c++) {
          const ox = (ihash(seed, c) - 0.5) * h * 0.08, oz = (ihash(seed, c, 1) - 0.5) * h * 0.08;
          const hc = h * (0.7 + 0.3 * ihash(seed, c, 2));
          const arch = sw * (0.7 + 0.6 * ihash(seed, c, 4)) + (ihash(seed, c, 3) - 0.5) * h * 0.15;
          let px = x + ox, py = y, pz = z + oz;
          const segs = sizeR > 6 ? 6 : 3;
          const culm = this.cc; culm[0] = 0.42 * gain * (s.amb[0] + s.key[0] * 0.6) * 1.3; culm[1] = 0.55 * gain * (s.amb[1] + s.key[1] * 0.6) * 1.3; culm[2] = 0.25 * gain * (s.amb[2] + s.key[2] * 0.6) * 1.3;
          for (let q = 1; q <= segs; q++) {
            const f = q / segs;
            const nx = x + ox + arch * f * f, ny = y + hc * (f - 0.25 * f * f * Math.abs(arch) / (hc + 1)), nz = z + oz;
            stroke(cv, cam, px, py, pz, nx, ny, nz, culm[0], culm[1], culm[2]);
            if (f > 0.45) blob(cv, cam, s, nx, ny, nz, hc * 0.09, f > 0.8 ? l2 : lf, RAMP.foliage, id + c * 10 + q, 0.6, 0.6, gain, 0.08);
            px = nx; py = ny; pz = nz;
          }
        }
        break;
      }
      case 'palm': {
        const tx = x + sw * 0.3 + h * 0.15, ty = y + h;
        stroke(cv, cam, x, y, z, tx, ty, z, trunkC[0], trunkC[1], trunkC[2]);
        for (let f = 0; f < 7; f++) {
          const a = (TAU * f) / 7 + seed, l = h * 0.35;
          const k2 = (s.amb[1] + s.key[1] * 0.7) * gain * 1.3;
          stroke(cv, cam, tx, ty, z, tx + Math.cos(a) * l + sw * 0.4, ty - l * 0.35, z + Math.sin(a) * l, lf[0] * k2, lf[1] * k2, lf[2] * k2);
        }
        break;
      }
      case 'reed': case 'grass': {
        const nb = kind === 'reed' ? 5 : 3;
        const k2 = (s.amb[1] + s.key[1] * 0.7) * gain * 1.5;
        for (let b = 0; b < nb; b++) {
          const ox = (ihash(seed, b) - 0.5) * h * 0.4;
          stroke(cv, cam, x + ox, y, z, x + ox + sw * (0.8 + 0.4 * ihash(seed, b, 1)), y + h * (0.6 + 0.4 * ihash(seed, b, 2)), z, l2[0] * k2, l2[1] * k2, l2[2] * k2);
        }
        if (kind === 'reed' && sizeR > 4) {
          const k3 = k2 * 0.9;
          if (cam.project(x + sw, y + h, z)) cv.putF(cam.sx, cam.sy, cam.sd - 0.01, GL.semi, tr[0] * k3 * 2, tr[1] * k3 * 2, tr[2] * k3 * 2);
        }
        break;
      }
      case 'lotus': {
        // a pad lying on the water and, for some, a flower on a stalk
        blob(cv, cam, s, x, y + 0.05, z, h * 0.5, lf, RAMP.foliage, id, 0.25, 0.25, gain);
        if (seed % 3 === 0) {
          const k2 = gain * (s.amb[0] + s.key[0] * 0.8) * 1.6 + s.lights * 0.2;
          if (cam.project(x + sw * 0.2, y + h * 0.9, z)) cv.putF(cam.sx, cam.sy, cam.sd - 0.05, sizeR > 4 ? GL.at : GL.o, col.flower[0] * k2, col.flower[1] * k2, col.flower[2] * k2);
        }
        break;
      }
    }
  }
}
