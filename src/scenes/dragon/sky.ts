import { glyphId, mulberry32, TAU } from '../kit/math.js';
import { LOOP, W, blend } from './common.js';
import { type Flight } from './flight.js';
import { TagRaster, TAG_NONE } from './tagraster.js';

const dust = glyphId('.'), spark = glyphId('+'), star = glyphId('*'), mist = glyphId(':'), wave = glyphId('~');

// Long bands of auspicious clouds, backlit haze and wind-borne particles. The atmosphere
// drifts along the same canvas as the pearl, including when a display join cuts through it.
export class Sky {
  private readonly motes: Float32Array;
  private readonly cloud: boolean;
  private readonly stars: boolean;
  private readonly field: Float32Array;

  constructor(cols: number, rows: number, seed: number, settings: Record<string, number | boolean | string>) {
    this.cloud = settings['dragon.clouds'] !== false;
    this.stars = settings['dragon.stars'] !== false;
    const random = mulberry32(seed ^ 0x375d3);
    this.motes = Float32Array.from({ length: Math.ceil(cols * rows / 76) * 4 }, random);
    this.field = new Float32Array(cols * 2);
  }

  draw(r: TagRaster, f: Flight, t: number) {
    const { cols, rows, width, height, dy, dx } = r;
    const { style: s, pearlX, pearlY } = f;
    const phase = W * t;
    r.curTag = TAG_NONE;
    r.depth = -140;
    const water = s.element === 'water', fire = s.element === 'fire', wood = s.element === 'wood';
    const wash = r.g.wash!;
    const sky = s.sky, light = s.pearl;
    if (this.cloud) for (let c = 0; c < cols; c++) {
      const x = c * dx;
      this.field[2 * c] = 4 * Math.sin(x * 0.08 + phase * 3) + 2.4 * Math.sin(x * 0.18 + phase * 5);
      this.field[2 * c + 1] = Math.sin(x * 0.053 + phase * 2.0) + 0.38 * Math.sin(x * 0.37 + 8 * phase);
    }
    for (let row = 0; row < rows; row++) {
      const y = (row + 0.5) * dy;
      const sy = y - pearlY;
      const edge = Math.abs(y / height - 0.5);
      const level = Math.sin(y * 0.45 + phase * 6);
      for (let c = 0; c < cols; c++) {
        const i = row * cols + c, x = (c + 0.5) * dx;
        const sx = x - pearlX;
        const d = 1 + (sx * sx + sy * sy) * 0.0065;
        const glow = 0.34 / (d * d);
        let haze = 0;
        if (this.cloud) {
          const altitude = edge * 100 + this.field[c * 2] + level;
          const thickness = Math.max(0, (altitude - 26) * 0.036 + this.field[c * 2 + 1] * 0.32);
          haze = 0.027 + 0.069 * thickness;
          if (thickness > 0.11) {
            const grain = (c * 17 + row * 7 + Math.floor(phase * 20 / TAU + this.field[2 * c] + row * 0.335)) % 5;
            r.ink(i, s.mist, Math.min(0.35, thickness * 0.22), grain === 0 ? wave : grain < 3 ? mist : dust);
          }
        }
        const j = i * 3;
        wash[j] = ((sky >> 16) * haze + (light >> 16) * glow) / 255;
        wash[j + 1] = (((sky >> 8) & 255) * haze + ((light >> 8) & 255) * glow) / 255;
        wash[j + 2] = ((sky & 255) * haze + (light & 255) * glow) / 255;
      }
    }
    if (this.cloud) {
      // Curls emerge in staggered banks along the upper and lower edges.
      const count = Math.ceil(width / 47);
      for (let i = 0; i < count * 2; i++) {
        const low = i % 2, span = width + 132;
        const x = ((i * 0.5 / count + t / LOOP) % 1) * span - 66;
        const y = (low ? height - 12 : 13) + 6 * Math.sin(i * 5 + 2 * phase);
        const scale = 0.76 + 0.29 * Math.sin(i * 6.7 + phase);
        r.frame(x, y, 0, scale);
        const color = blend(s.mist, sky, 0.34);
        r.curve(-37, 5, -12, 4, -15, -1, -8, 0, 0.18, 0.86, color, 0.46);
        r.curve(-8, 0, -6, -13, 12, -9, 8, 0, 0.86, 0.74, color, 0.48);
        r.curve(8, 0, 6, 6, -3, 0, 3, -2, 0.72, 0.34, s.mist, 0.48);
        r.curve(9, -1, 21, -6, 16, 5, 37, 3, 0.78, 0.18, color, 0.45);
        r.curve(-24, 8, -8, 10, -5, 3, 23, 8, 0.25, 0.43, color, 0.36);
      }
      r.frame();
    }
    if (!this.stars) return;
    r.depth = -90;
    for (let i = 0; i < this.motes.length; i += 4) {
      const a = this.motes[i], b = this.motes[i + 1], q = this.motes[i + 2], seed = this.motes[i + 3];
      const motion = phase * (5 + Math.floor(7 * q)) + seed * TAU;
      const age = (b + t / LOOP * (water ? 21 : fire ? 10 : 4)) % 1;
      const x = ((a + 3 - t / LOOP * (1 + Math.floor(q * 2))) % 1) * width + Math.sin(motion) * 2;
      const y = height * (fire ? 1 - age : age);
      const k = Math.sin(Math.PI * age) * (0.28 + 0.63 * seed);
      if (water) r.stroke(x, y, x + 1, y - 3.8, 0.29, 0.09, s.mist, k * 0.8);
      else if (wood && q > 0.81) {
        const u = 2.5 * Math.cos(motion), v = 1.7 * Math.sin(motion);
        r.curve(x, y, x - 0.4, y - 0.7, x + u, y + v - 1, x + u, y + v, 0.78, 0.08, s.rim, k, 3);
      } else {
        const symbol = q > 0.96 ? star : q > 0.83 ? spark : dust;
        r.dot(x, y, fire ? 0.68 : 0.49, fire || q > 0.9 ? s.pearl : s.mist, k, symbol);
      }
    }
  }
}
