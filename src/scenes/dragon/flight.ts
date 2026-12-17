import { clamp, ease, lerp, TAU } from '../kit/math.js';
import { type DragonStyle, W } from './common.js';

// A mass on a damped spring, driven by a sinusoidal target. Use its steady-state solution
// so seeking to any point, including backwards through the loop, gives the same lag and overshoot.
export function response(phase: number, omega: number, natural: number, damping: number) {
  const ratio = omega / natural, a = 1 - ratio * ratio, b = 2 * damping * ratio;
  return (a * Math.sin(phase) - b * Math.cos(phase)) / (a * a + b * b);
}

const LINKS = 144;
export class Flight {
  readonly x = new Float64Array(LINKS + 1);
  readonly y = new Float64Array(LINKS + 1);
  readonly z = new Float64Array(LINKS + 1);
  readonly radius = new Float64Array(LINKS + 1);
  readonly nx = new Float64Array(LINKS + 1);
  readonly ny = new Float64Array(LINKS + 1);
  private readonly length = new Float64Array(LINKS + 1);
  private readonly guide = new Float64Array(3 * (LINKS + 1));
  readonly links = LINKS;
  readonly portrait: number;
  readonly size: number;
  readonly travel: number;
  readonly span: number;
  readonly angle: number;
  readonly wave: number;
  readonly speed: number;
  private readonly profile = new Float64Array(LINKS + 1);
  private readonly bends = new Float64Array(LINKS + 1);
  private readonly sway = new Float64Array(LINKS + 1);
  headSize = 1; pitch = 0; yaw = 0; reach = 0; beat = 0; phase = 0;
  pearlX = 0; pearlY = 0; lift = 0;

  constructor(readonly width: number, readonly height: number, readonly style: DragonStyle) {
    const p = this.portrait = ease((1.62 - width / height) / 1.02);
    this.size = clamp(width / 162, 0.73, 1) + 0.1 * p;
    this.travel = Math.max(0, width - 224);
    const horizontal = lerp(width - this.travel - 83 * this.size, -1, p);
    const vertical = p * (height - 75 * this.size);
    this.span = Math.hypot(horizontal, vertical);
    this.angle = Math.atan2(vertical, horizontal);
    this.wave = TAU * style.waves;
    this.speed = W * style.beats;
    for (let i = 0; i <= LINKS; i++) {
      const u = i / LINKS, neck = ease(u / 0.19);
      this.profile[i] = (5.3 + neck * 2.45) * (1 - 0.9 * u ** 2.4) * style.mass * this.size;
      this.bends[i] = (13 + 9 * neck + 2.5 * Math.sin(u * 5.8)) * (1 - 0.14 * p);
      this.sway[i] = Math.sin(Math.PI * u);
    }
  }

  at(t: number) {
    const { x, y, z, nx, ny, length, radius, style, span, angle, speed, size, portrait: p } = this;
    const time = W * t, base = time * style.beats + style.offset;
    const drive = style.drive * Math.sin(base - 0.6) + 0.38 * Math.sin(3 * time);
    const beat = this.beat = base + drive;
    const phase = this.phase = time * (style.beats + 3) + style.offset;
    const lunge = this.reach = (0.5 + 0.5 * response(phase, W * (style.beats + 3), 2.8, 0.64)) ** 3;
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const anchor = this.travel * (0.5 + 0.46 * Math.sin(time + 0.8));
    const coil = 0.5 + 0.5 * Math.cos(3 * time + style.offset + Math.sin(2 * time));
    const dx = size * (15 * lunge - 16 * coil + 4.5 * Math.sin(beat)) * (1 - p);
    const x0 = this.width - this.travel + anchor - (60 - 10 * p) * size + dx;
    // KEEP: Fire's antlers crossed the portrait edge in 11 of 180 poses at 37.
    // Preserve this clearance for the visible eye, pearl and antlers test.
    const y0 = lerp(this.height * 0.5, 45 * size, p) + 3.4 * Math.sin(time * 4 + 0.7);
    const waveOffset = response(base, speed, 2.1 / style.mass, 0.8) - Math.sin(base);
    this.lift = response(base, speed, 1.52, 0.48) - response(base, speed, 3.25, 0.7);
    // A travelling flexion wave rolls in depth as well as vertically. The trailing crest is
    // delayed by distance down the spine. The ellipse tips upright on a narrow canvas.
    const { guide } = this;
    for (let i = 0; i <= LINKS; i++) {
      const u = i / LINKS, sway = this.sway[i];
      const ph = beat - (this.wave + 1.75 * (coil - 0.5)) * u + 0.48 * sway * Math.sin(time * 5 - 4 * u);
      const curl = Math.cos(ph), v = Math.sin(ph);
      const bend = this.bends[i] * v + 5.3 * sway * Math.sin(2 * time + 5 * u)
        + 7 * waveOffset * (1 - u) ** 4;
      const along = span * u + sway * ((5 + 10 * coil) * curl + 4 * Math.sin(2 * ph) + 6 * Math.sin(time * 3 - 6 * u));
      const depth = (15 + 5 * coil) * curl + 4 * Math.cos(2 * time - u * 7) - 9 * u;
      // Weak perspective keeps the eye and the long muzzle inside the drift margin.
      const scale = 1 + depth * 0.0065;
      const j = i * 3;
      guide[j] = x0 - ca * along + sa * bend * (0.32 + 0.68 * ease(u * 5)) - dx * u;
      guide[j + 1] = y0 + sa * along + ca * bend * scale;
      guide[j + 2] = depth;
      if (i) {
        const a = guide[j] - guide[j - 3], b = guide[j + 1] - guide[j - 2], c = depth - guide[j - 1];
        length[i] = length[i - 1] + Math.sqrt(a * a + b * b + c * c);
      }
    }
    // Distribute vertebrae by 3D arc length so scales and feet travel with the flesh
    // through a compressed bend. One forward walk, with no search per joint.
    let k = 1;
    for (let i = 0; i <= LINKS; i++) {
      const distance = i / LINKS * length[LINKS];
      while (k < LINKS && length[k] < distance) k++;
      const u = (distance - length[k - 1]) / (length[k] - length[k - 1] || 1);
      const j = k * 3;
      x[i] = lerp(guide[j - 3], guide[j], u);
      y[i] = lerp(guide[j - 2], guide[j + 1], u);
      z[i] = lerp(guide[j - 1], guide[j + 2], u);
      radius[i] = this.profile[i] * (1 + z[i] * 0.007);
    }
    for (let i = 0; i <= LINKS; i++) {
      const a = Math.max(0, i - 1), b = Math.min(LINKS, i + 1);
      const vx = x[a] - x[b], vy = y[a] - y[b], inv = 1 / Math.sqrt(vx * vx + vy * vy || 1);
      nx[i] = vy * inv; ny[i] = -vx * inv;
    }
    this.headSize = size * (1 + z[0] * 0.0058 + 0.035 * lunge);
    this.yaw = 0.34 + 0.23 * Math.sin(5 * time + style.offset);
    this.pitch = 0.23 * Math.cos(beat) + 0.13 * response(phase, W * (style.beats + 3), 2.25, 0.62)
      - 0.055 - 0.07 * Math.sin(3 * time);
    const lead = (37 - lunge * 4 + 2.2 * Math.cos(phase) - 3 * p) * size;
    this.pearlX = x[0] + lead * Math.cos(this.pitch);
    this.pearlY = y[0] + lead * Math.sin(this.pitch) + size * (6.6 * Math.sin(phase + 0.42) + 2.2 * Math.sin(17 * time));
  }
}
