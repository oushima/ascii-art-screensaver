import { clamp, glyphId, lerp, TAU } from '../kit/math.js';
import { blend, W } from './common.js';
import { Flight } from './flight.js';
import { drawHead } from './head.js';
import { TagRaster, TAG_BODY, TAG_PEARL } from './tagraster.js';

const plate = glyphId('='), glint = glyphId('*'), tip = glyphId('@');
const TEETH = 0xfff5d6;

export class Dragon {
  private readonly across: Float32Array;
  private readonly along: Float32Array;
  constructor(readonly flight: Flight, cells: number) {
    this.across = new Float32Array(cells);
    this.along = new Float32Array(cells);
  }

  draw(r: TagRaster, t: number) {
    const f = this.flight;
    r.curTag = TAG_BODY;
    this.plumes(r, t);
    this.legs(r, false);
    this.body(r, t);
    this.legs(r, true);
    drawHead(r, f, t);
    this.pearl(r, t);
  }

  // Intersect view rays with each segment of the swept spine. Record the closest
  // surface first, so scales and reflections are shaded just once per visible cell.
  private body(r: TagRaster, t: number) {
    const { x, y, z, radius, links, style, beat } = this.flight;
    const { dx, dy, cols, rows } = r;
    const { along, across } = this;
    along.fill(-1);
    for (let k = 0; k < links; k++) {
      const ax = x[k], ay = y[k], vx = x[k + 1] - ax, vy = y[k + 1] - ay, vz = z[k + 1] - z[k];
      const len2 = vx * vx + vy * vy || 1e-8, len = Math.sqrt(len2);
      const tilt = vz / Math.sqrt(len2 + vz * vz);
      const rr = Math.max(radius[k], radius[k + 1]);
      const c0 = Math.max(0, Math.floor((ax + Math.min(vx, 0) - rr) / dx));
      const c1 = Math.min(cols - 1, Math.floor((ax + Math.max(vx, 0) + rr) / dx));
      const r0 = Math.max(0, Math.floor((ay + Math.min(vy, 0) - rr) / dy));
      const r1 = Math.min(rows - 1, Math.floor((ay + Math.max(vy, 0) + rr) / dy));
      for (let j = r0; j <= r1; j++) {
        const py = (j + 0.5) * dy - ay;
        for (let c = c0; c <= c1; c++) {
          const px = (c + 0.5) * dx - ax;
          const lateral = (py * vx - px * vy) / len;
          const h2 = rr * rr - lateral * lateral;
          if (h2 < 0) continue;
          const u = clamp(((px * vx + py * vy) / len + tilt * Math.sqrt(h2)) / len, 0, 1);
          const a = px - u * vx, b = py - u * vy;
          const rad = lerp(radius[k], radius[k + 1], u);
          const d2 = rad * rad - a * a - b * b;
          if (d2 < 0) continue;
          const depth = z[k] + u * vz + Math.sqrt(d2);
          const i = j * cols + c;
          if (depth <= r.z[i]) continue;
          r.z[i] = depth;
          along[i] = k + u;
          across[i] = lateral / rad;
        }
      }
    }
    const metal = style.element === 'metal';
    for (let i = 0; i < along.length; i++) {
      const u = along[i] / links;
      if (u < 0) continue;
      const v = across[i], edge = Math.abs(v);
      const near = clamp(0.84 + r.z[i] * 0.012, 0.52, 1.15);
      const roll = 0.19 * Math.cos(beat - 7 * u);
      const q = v + roll;
      const band = u * (metal ? 34 : 40);
      const spec = Math.max(0, Math.cos(17 * u + 6 * W * t - v * 1.2)) ** 8;
      if (edge > 0.943) {
        r.ink(i, v > 0 ? style.rim : style.belly, near * 0.97);
      } else if (q < -0.5) {
        const ridge = (band + 0.64 * Math.cos(q * 3)) % 1;
        r.ink(i, style.belly, (ridge < 0.2 ? 0.45 : 0.83 + 0.22 * ridge) * near, ridge < 0.2 ? plate : 0);
      } else {
        // Stagger the scallops and foreshorten their rows towards the dorsal edge.
        const row = (q + 0.5) * (2.6 + v * v * 0.7);
        const j = Math.floor(row), cell = row - j;
        const arc = metal ? 1 - Math.abs(2 * cell - 1) : 4 * cell * (1 - cell);
        const scale = (band + 0.5 * (j & 1) + 1 - 0.43 * arc) % 1;
        const facet = (0.52 + 0.53 * (1 - scale)) * (0.64 + 0.36 * arc);
        const lit = 0.75 + 0.32 * v + 0.12 * Math.cos(22 * u - beat);
        const pigment = blend(style.shade, style.skin, lit);
        const glisten = spec * (metal ? 0.83 : 0.45);
        const seam = scale > 0.79;
        const color = blend(pigment, style.rim, seam ? 0.4 + glisten : glisten * 0.72);
        r.ink(i, color, near * (seam ? 1.14 : facet * 1.21), seam && spec > 0.85 ? glint : 0);
      }
    }
  }

  private plumes(r: TagRaster, t: number) {
    const { x, y, z, radius, nx, ny, links, size, style: s, beat } = this.flight;
    const water = s.element === 'water', fire = s.element === 'fire', metal = s.element === 'metal';
    for (let i = 5; i < links - 6; i += metal ? 4 : 3) {
      const rad = radius[i], a = nx[i], b = ny[i], px = x[i] + a * rad * 0.85, py = y[i] + b * rad * 0.85;
      const pulse = Math.sin(W * 26 * t - 0.21 * i);
      const reach = 1.2 + rad * (fire ? 1.05 : water ? 0.82 : 0.67) * (0.85 + 0.26 * pulse);
      const swept = (water ? 1.8 : metal ? 0.42 : 1.1) * reach;
      r.depth = z[i] - 3;
      r.frame(px, py, Math.atan2(a, -b));
      r.curve(0, 0, -0.2, -reach, -swept, -reach * 0.42, -swept, -reach, rad * 0.38, 0.12, s.locks, 0.92, 5);
      r.curve(1, -0.3, 0, -reach, -swept, -reach * 0.5, -swept, -reach, rad * 0.13, 0.15, s.tips, 0.9, 5);
    }
    // A fan of streamers trails the last joint. The tips lag farther behind than the roots.
    r.depth = z[links] - 1;
    r.frame(x[links], y[links], Math.atan2(nx[links], -ny[links]), size);
    for (let j = -3; j <= 3; j++) {
      const len = 17 - Math.abs(j) * 1.8;
      const flick = 4 * Math.sin(2 * beat - 0.5 * j);
      r.curve(1, 0, -7, j * 0.25, -8, j * 3.9 + flick, -len, j * 2 + flick,
        1.69, 0.22, j % 2 ? s.tips : s.locks);
      if (j % 2 === 0) r.curve(-1, 0, -7, j * 0.5, -8, j * 3.4 + flick, -len, j * 2 + flick,
        0.7, 0.19, s.tips);
    }
    r.frame();
  }

  private legs(r: TagRaster, near: boolean) {
    const f = this.flight, s = f.style;
    for (let pair = 0; pair < 2; pair++) {
      const i = Math.round(f.links * (pair ? 0.63 : 0.225)) + (near ? -3 : 4);
      const phase = f.beat - pair * 2.4 + (near ? 0 : 1.9);
      const pump = Math.sin(phase), grip = 0.5 + 0.5 * Math.cos(phase + 0.61);
      const reach = pair ? -0.38 : f.reach;
      const k = near ? 1 : 0.57;
      // The wrist follows a two-link arm. Changing the elbow angle preserves bone length.
      const upper = (pair ? 0.46 : -0.38) + 0.43 * pump;
      const lower = (pair ? -0.98 : 1.04) + 0.32 * Math.sin(phase - 1) + 0.32 * reach;
      const ex = 9.7 * Math.sin(upper), ey = 9.7 * Math.cos(upper);
      const px = ex + 8.4 * Math.sin(lower), py = ey + 8.4 * Math.cos(lower);
      r.depth = f.z[i] + (near ? 11 : -14);
      const angle = 0.86 * f.nx[i] + (near ? -0.39 : 0.66);
      const clearance = clamp((f.height - f.y[i] - 4) / 23, 0.66, 1);
      r.frame(f.x[i], f.y[i] + 1.4, angle, f.size * (pair ? 0.89 : 1) * (near ? 1 : 0.83) * clearance);
      for (let j = 0; j < 3; j++) {
        r.curve(ex, ey, ex - 6, ey - 2, ex - 5, ey + 2 + j, ex - 11 + j, ey + j * 2 + pump * 2,
          1.4, 0.17, j === 1 ? s.tips : s.locks, k, 6);
      }
      r.stroke(0, 0, ex, ey, 3.55, 2.4, s.shade, k);
      r.stroke(0, 0, ex, ey, 2.76, 1.9, s.skin, k);
      r.stroke(ex, ey, px, py, 1.95, 1.24, s.skin, k);
      r.stroke(ex + 1, ey, px + 0.8, py, 0.73, 0.41, s.rim, k);
      r.dot(px, py, 2.16, s.belly, k);
      for (let j = 0; j < 4; j++) {
        const theta = lower + (j - 1.5) * (0.94 - 0.29 * grip);
        const tx = px + 4.8 * Math.sin(theta), ty = py + 4.8 * Math.cos(theta);
        r.stroke(px, py, tx, ty, 1.08, 0.69, s.belly, k);
        r.curve(tx, ty, tx + Math.sin(theta) * 2, ty + Math.cos(theta) * 2,
          tx + 2, ty + 2, tx + 1.4 - grip * 1.6, ty + 2.9, 0.73, 0.14, TEETH, k, 4);
      }
    }
    r.frame();
  }

  private pearl(r: TagRaster, t: number) {
    const { pearlX, pearlY, style: s, size, reach, phase } = this.flight;
    r.curTag = TAG_PEARL;
    r.depth = 61;
    r.frame(pearlX, pearlY, 0, size);
    const radius = 3.65 + 0.3 * Math.sin(W * t * 27);
    // Each pearl disturbs its own medium. Ballistic droplets fall and embers
    // rise. Discarding a particle at zero opacity closes its orbit without a pop.
    if (s.element === 'metal') {
      for (let j = 0; j < 2; j++) {
        r.frame(pearlX, pearlY, 0.44 * Math.sin(phase) - 0.55 + j, size);
        const h = 2.4 + 0.9 * Math.sin(phase + j);
        r.curve(-9, 0, -9, -h, 9, -h, 9, 0, 0.45, 0.55, s.pearl);
        r.curve(-9, 0, -9, h, 9, h, 9, 0, 0.55, 0.45, s.horn);
      }
    } else {
      const fire = s.element === 'fire', water = s.element === 'water';
      for (let j = 0; j < 3; j++) {
        const shift = Math.sin(phase * 2 + j);
        if (fire) {
          const h = 13 + 5 * reach + 3.5 * shift;
          r.curve(j * 2 - 2, 0, -8 + j * 4, -10, 4 + j, -9, j * 3 - 4, -h, 2.8, 0.16, j === 1 ? s.tips : s.skin);
        } else {
          r.frame(pearlX, pearlY, j * TAU / 3 + W * t * (water ? 13 : 7), size);
          r.curve(-radius, 0, -7, -7, 4, -4, 6, -8 + 1.6 * shift, 1.15, 0.16, s.pearl);
        }
      }
      r.frame(pearlX, pearlY, 0, size);
      for (let j = 0; j < 20; j++) {
        const age = (t * W * (water ? 64 : 48) / TAU + j * 0.618) % 1;
        const vx = 10 * Math.cos(7.7 * j) - 2;
        const vy = -10 - 7 * Math.sin(4.2 * j);
        const x = vx * age;
        const y = vy * age + (water ? 31 : fire ? -10 : 22) * age * age;
        r.dot(x, y, 0.46 + 0.25 * reach, j % 3 ? s.pearl : s.tips, Math.sin(Math.PI * age), j % 3 ? glint : tip);
      }
    }
    r.frame(pearlX, pearlY, 0, size);
    r.depth++;
    r.dot(0, 0, radius + 1, s.pearl, 1.18, tip);
    r.depth++;
    r.dot(-0.4, -0.5, radius - 0.4, 0xfffbe4, 1.24, tip);
    r.frame();
  }
}
