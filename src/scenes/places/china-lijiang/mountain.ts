// Original scene for this project (not derived from any other work).
// A distant snow massif drawn as a backdrop by direction (azimuth and elevation seen from the town): it is far
// enough (15-25 km) that walking a few hundred metres moves it by less than a cell, so it has no parallax and a
// gliding camera never makes it jump. Its relief (ridges, spurs, gullies) is a function of the direction, so
// glyphs stay fixed to the mountain when the camera turns; lit by the key light from the side it faces (alpenglow
// at sunset and dawn, moonlit snow at night), with a haze towards the foot and a snow line that breaks in gullies.
import { Canvas, GL, RAMP, rampGlyph } from '../kit/canvas.js';
import { Camera } from '../kit/camera.js';
import { Tod } from '../kit/tod.js';
import { clamp01, ihash, noise } from '../kit/core.js';

const DEG = Math.PI / 180;
const AL_SNOW = [0.92, 0.94, 1.0], AL_ICE = [0.55, 0.56, 0.6], AL_ROCK = [0.26, 0.25, 0.27], AL_FOREST = [0.1, 0.13, 0.11];

export interface Peak { az: number; el: number; w: number; sharp: number }

export class Massif {
  private N = 2048;
  private prof: Float32Array; // elevation (rad) of the skyline per azimuth sample
  private soft: Float32Array; // a smoothed skyline (spurs broaden down the face)
  private a0: number; private a1: number;
  /** Depth written into the canvas (metres) so water mirrors it and nearer things hide it. */
  depth = 18000;
  constructor(az0: number, az1: number, peaks: Peak[], readonly base = 0.6 * DEG, seed = 1) {
    this.a0 = az0 * DEG; this.a1 = az1 * DEG;
    this.prof = new Float32Array(this.N); this.soft = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) {
      const a = az0 + ((az1 - az0) * i) / (this.N - 1);
      let e = 0;
      for (const p of peaks) {
        const q = 1 - Math.abs(a - p.az) / p.w;
        if (q > 0) e = Math.max(e, p.el * Math.pow(q, p.sharp));
      }
      // a serrated but rounded crest: gentle bumps only where it is high
      const j = (noise(a * 0.7 + seed, 3.1) - 0.5) * 0.9 + (noise(a * 2.1 + seed * 2, 7.7) - 0.5) * 0.35;
      e = Math.max(0, e + j * Math.min(1, e / 6));
      this.prof[i] = e * DEG;
    }
    const R = 64;
    for (let i = 0; i < this.N; i++) {
      let s = 0, n = 0;
      for (let k = -R; k <= R; k++) { const j = Math.min(this.N - 1, Math.max(0, i + k)); s += this.prof[j]; n++; }
      this.soft[i] = s / n;
    }
  }

  /** Skyline elevation (rad) at azimuth a (rad), 0 outside. */
  at(a: number, tab = this.prof) {
    const f = ((a - this.a0) / (this.a1 - this.a0)) * (this.N - 1);
    if (f < 0 || f > this.N - 1) return 0;
    const i = Math.floor(f), w = f - i, j = Math.min(this.N - 1, i + 1);
    return tab[i] * (1 - w) + tab[j] * w;
  }

  /** `tt`, `L`: the grain re-picks its letter `shimmer` times a loop, staggered (no snow cell holds one letter long). */
  draw(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, shimmer = 12, gain = 1) {
    const { cols, rows } = cv;
    const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
    const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
    const hz = s.horizon;
    const span = this.a1 - this.a0;
    for (let c = 0; c < cols; c++) {
      const a = CA[c], b = CB[c];
      for (let r = 0; r < rows; r++) {
        const i = r * cols + c;
        if (Z[i] < this.depth) continue;
        const Y = RY[r];
        const dx = cam.rx * a + cam.ux * Y + cam.fx * b, dy = cam.ry * a + cam.uy * Y + cam.fy * b, dz = cam.rz * a + cam.uz * Y + cam.fz * b;
        const hl = Math.sqrt(dx * dx + dz * dz);
        const el = Math.atan2(dy, hl);
        if (el > 0.5 || el < this.base - 0.03) continue;
        const az = Math.atan2(dx, dz);
        if (az < this.a0 || az > this.a1) continue;
        const top = this.at(az) + this.base;
        if (el > top) continue;
        const h = top - this.base;
        if (h <= 0) continue;
        const q = clamp01((top - el) / Math.max(1e-4, h)); // 0 at the crest, 1 at the foot
        // facing: the slope of the skyline, blended into a smoother one lower down (spurs and gullies run down)
        const da = span / (this.N - 1) * 6;
        const g1 = (this.at(az + da) - this.at(az - da)) / (2 * da);
        const g2 = (this.at(az + da, this.soft) - this.at(az - da, this.soft)) / (2 * da);
        const cq = (1 - q) * (1 - q) * (1 - q);
        let g = g1 * cq * 0.6 + g2 * 0.55;
        // gully ribs: vertical-ish stripes keyed to the azimuth, slanting with the slope
        // spurs and gullies run diagonally down and away from the summits (not straight down the screen)
        const sg = g2 >= 0 ? 1 : -1;
        const rib = noise((az + el * 1.3 * sg) * 55 + 3.7, el * 20 + 1.3) - 0.5;
        const rib2 = noise((az + el * 0.9 * sg) * 140 + 9.1, el * 50) - 0.5;
        g += rib * 1.1 + rib2 * 0.45;
        // world-space normal: across the view direction (right vector of this azimuth) and up
        const rxw = Math.cos(az), rzw = -Math.sin(az);
        const fxw = Math.sin(az), fzw = Math.cos(az);
        let nx = -g * rxw - fxw * 0.6, ny = 0.75 - 0.35 * q, nz = -g * rzw - fzw * 0.6;
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
        const dif = Math.max(0, nx * kx + ny * ky + nz * kz) * (1 - 0.3 * q);
        // snow above a line that dips in gullies and climbs on ribs
        const sl = 0.72 + 0.12 * (noise(az * 30 + 9, 2.2) - 0.5) * 2 + rib * 0.2;
        const snow = q < sl;
        const al = snow ? AL_SNOW : q < sl + 0.12 ? AL_ROCK : AL_FOREST;
        // snow: the key light (pink-gold at sunset and dawn, silver under the moon) on the lit faces, a cool blue
        // sky fill in the shadows
        const fillR = s.amb[0] * 1.3 + 0.02, fillG = s.amb[1] * 1.5 + 0.03, fillB = s.amb[2] * 1.9 + 0.045;
        let R = al[0] * (s.key[0] * dif * 1.35 + fillR), G = al[1] * (s.key[1] * dif * 1.3 + fillG), B = al[2] * (s.key[2] * dif * 1.25 + fillB);
        if (snow && s.night < 0.6) { const pk = (1 - s.night) * dif * 0.25; R += pk * 0.9; B += pk * 0.35; } // alpenglow pink
        // haze: the foot fades into the horizon colour
        const fog = clamp01(0.08 + q * q * 0.75);
        R = (R * (1 - fog) + hz[0] * fog * 1.1) * gain; G = (G * (1 - fog) + hz[1] * fog * 1.1) * gain; B = (B * (1 - fog) + hz[2] * fog * 1.1) * gain;
        cv.tone(R, G, B, s.exposure);
        const ia = Math.floor(az / (0.22 * DEG)), ie = Math.floor(el / (0.3 * DEG));
        const sh = Math.floor((tt * shimmer) / L + ihash(ia, ie, 11)) % shimmer;
        let glyph: number;
        if (snow) glyph = rampGlyph(RAMP.marble, Math.min(cv.tl, 0.86), (ihash(ia, ie, 3 + sh * 17) - 0.5) * 1.6);
        else glyph = q > 0.85 && cv.tl < 0.12 ? 0 : rampGlyph(RAMP.rock, cv.tl * 0.9, (ihash(ia, ie, 5 + sh * 17) - 0.5) * 1.8);
        cv.curTag = 9;
        if (cv.put(c, r, this.depth, glyph, cv.tr, cv.tg, cv.tb)) {
          cv.fogged[i] = 1; // its haze is its own (atmosphere would drop it at this distance)
          cv.washSet(i, cv.tr * 0.35, cv.tg * 0.35, cv.tb * 0.35);
        }
      }
    }
  }
}
