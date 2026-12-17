// Render the animal and its environment at a shared point on the original articulated
// timeline. Then light the visible surfaces and draw the element behind the animal.
import { type Element, type ZodiacEntry } from '../../shared/zodiac.js';
import { type Grid, type SceneOptions } from '../scene.js';
import { TAU, clamp, glyphId, mulberry32 } from '../kit/math.js';
import { blend } from '../dragon/common.js';
import { TagRaster } from '../dragon/tagraster.js';
import { accompany } from './companions.js';
import type { Performance } from './catalogue.js';

interface Material {
  night: number; middle: number; bright: number; rim: number;
  pace: number; cadence: number; phase: number; gravity: number;
}
const MATERIALS: Record<Element, Material> = {
  Wood:  { night: 0x03211c, middle: 0x079857, bright: 0x82ec69, rim: 0xfff4ae, pace: 0.19, cadence: 4, phase: 0.3, gravity: 34 },
  Fire:  { night: 0x38041c, middle: 0xe8200b, bright: 0xff7812, rim: 0xffed86, pace: 0.32, cadence: 5, phase: 2.8, gravity: -18 },
  Earth: { night: 0x241933, middle: 0x985938, bright: 0xe7bd7a, rim: 0xfff0ce, pace: 0.16, cadence: 2, phase: 4.7, gravity: 94 },
  Metal: { night: 0x1e1e34, middle: 0x858597, bright: 0xeceefa, rim: 0xffd784, pace: 0.12, cadence: 7, phase: 1.7, gravity: 61 },
  Water: { night: 0x040f38, middle: 0x0b59b9, bright: 0x16c7fa, rim: 0xacffff, pace: 0.24, cadence: 3, phase: 5.2, gravity: 78 },
};
const STAR = glyphId('*'), DROP = glyphId('o'), DUST = glyphId('.'), ROCK = glyphId('%');
type Event = readonly [number | null, number, number];

// A smooth change of pace preserves foot contact, cast shadows and reflections.
// The rate is 1 + pace * cos(phase), so it is positive even at the slowest point.
export function actionTime(t: number, loop: number, element: Element) {
  const { pace, cadence, phase } = MATERIALS[element];
  const rate = TAU * cadence / loop;
  const u = ((t % loop) + loop) % loop;
  return Math.round((u + pace * (Math.sin(rate * u + phase) - Math.sin(phase)) / rate) * 1e6) / 1e6 % loop;
}

export class ElementScene {
  readonly loopSeconds: number;
  readonly paint;
  readonly maxFps;
  readonly impactTime: number;
  private readonly brush: TagRaster;
  private readonly particles: Float32Array;
  private readonly material: Material;
  private readonly coat = new Float32Array(256 * 3);
  private readonly landscape = new Float32Array(256 * 3);
  private readonly glints: Float32Array;
  private readonly eventX: number;
  private readonly eventY: number;
  private readonly seedAngle: number;
  private left = 0; private right = 0; private top = 0; private bottom = 0;

  get cv() { return this.actor.cv; }

  constructor(o: SceneOptions, readonly entry: ZodiacEntry, private readonly actor: Performance, event: Event) {
    this.loopSeconds = actor.loopSeconds;
    this.paint = actor.paint;
    this.maxFps = actor.maxFps;
    const at = event[0] ?? actor.impactTime;
    if (at === undefined) throw new Error(`Missing action time for ${entry.id}`);
    this.impactTime = at;
    this.eventX = event[1]; this.eventY = event[2];
    const m = this.material = MATERIALS[entry.element];
    this.brush = new TagRaster(o.cols, o.rows, 100 * o.cols * 2 / (3 * o.rows), 100);
    const rand = mulberry32((o.seed ^ 0x4639) + Math.round(1000 * m.phase));
    this.seedAngle = rand() * TAU;
    this.particles = Float32Array.from({ length: 4 * Math.max(50, Math.round(o.cols * o.rows / 145)) }, rand);
    this.glints = new Float32Array(o.cols + o.rows);
    for (let i = 0; i < 256; i++) {
      const v = i / 255;
      const color = v < 0.45 ? blend(m.night, m.middle, v / 0.45)
        : v < 0.82 ? blend(m.middle, m.bright, (v - 0.45) / 0.37) : blend(m.bright, m.rim, (v - 0.82) / 0.18);
      const land = blend(m.night, m.middle, v);
      for (let j = 0; j < 3; j++) {
        const shift = (2 - j) * 8;
        this.coat[i * 3 + j] = ((color >> shift) & 255) / 255;
        this.landscape[i * 3 + j] = ((land >> shift) & 255) / 255;
      }
    }
  }

  render(t: number, g: Grid) {
    const clock = actionTime(t, this.loopSeconds, this.entry.element);
    this.actor.render(clock, g);
    const r = this.brush;
    r.begin(g);
    const phase = clock / this.loopSeconds * TAU;
    this.light(g, phase);
    const age = clock - this.impactTime;
    const pulse = age >= 0 && age < 3 ? Math.sin(Math.PI * Math.sqrt(age / 3)) : 0;
    r.depth = 1;
    switch (this.entry.element) {
      case 'Wood': this.bamboo(phase, pulse); break;
      case 'Fire': this.fire(phase, pulse); break;
      case 'Earth': this.earth(phase, pulse); break;
      case 'Water': this.water(phase, pulse); break;
      case 'Metal': this.metal(phase, pulse); break;
    }
    r.frame();
    this.weather(phase);
    accompany(r, this.entry.animal, phase);
    if (age >= 0 && age < 1.85) this.burst(age);
  }

  // The creature's final depth-tested tags separate the coat from the world.
  // Leave them intact, even where an airborne particle passes behind a whisker.
  private light(g: Grid, phase: number) {
    const { ink, glyph, cols, rows } = g, wash = g.wash!;
    const { coat, landscape, glints, brush } = this, tags = this.cv.tag;
    const metal = this.entry.element === 'Metal';
    const wood = this.entry.element === 'Wood';
    const earth = this.entry.element === 'Earth';
    const contrast = wood ? 0.79 : earth ? 0.48 : 1;
    const animal = this.entry.animal;
    const mix = animal === 'Pig' ? 0.46 : wood ? 0.7 : 0.82;
    const rate = this.material.cadence;
    for (let j = 0; j < glints.length; j++) {
      const wave = 0.5 + 0.5 * Math.sin(j * 14 / rows - (12 + rate) * phase + this.seedAngle);
      glints[j] = metal ? 0.26 * wave ** 16 : 0.32 * wave;
    }
    let top = rows, bottom = 0, left = cols, right = 0;
    for (let y = 0, i = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++, i++) {
        const j = 3 * i;
        const a = ink[j], b = ink[j + 1], c = ink[j + 2];
        const high = Math.max(a, b, c);
        if (tags[i] === 1 && glyph[i] && high > 0) {
          left = Math.min(left, x); right = Math.max(right, x);
          top = Math.min(top, y); bottom = y;
          brush.z[i] = Infinity;
          const edge = (y && tags[i - cols] !== 1) || (x && tags[i - 1] !== 1);
          const light = 0.71 * high + 0.14 * b + 0.07 * (a + c);
          const sheen = glints[x + y];
          const value = Math.min(1, (light * 1.08 + (edge ? 0.14 : 0)) * (0.84 + sheen) + sheen * sheen * 1.35);
          const base = Math.round(255 * value) * 3;
          const glow = (wood ? 0.098 : 0.075) + (edge ? 0.056 : 0);
          // Retain the red comb or the pink skin of the ears and snout.
          const keepRed = (animal === 'Rooster' && a > 0.34 && a > b * 1.8 && a > c * 1.7)
            || (animal === 'Pig' && a > 0.65 && a > b * 1.72 && a > c * 1.32);
          for (let channel = 0; channel < 3; channel++) {
            const n = j + channel;
            if (!keepRed) ink[n] = mix * coat[base + channel] + (1 - mix) * ink[n];
            wash[n] = 0.26 * wash[n] + glow * ink[n];
          }
        } else {
          const base = Math.round(255 * Math.min(1, high * (0.86 + glints[x + y]))) * 3;
          const light = Math.max(wash[j], wash[j + 1], wash[j + 2]);
          const under = Math.round(255 * Math.min(1, light * 3)) * 3;
          for (let channel = 0; channel < 3; channel++) {
            const n = j + channel;
            ink[n] = contrast * (0.09 * ink[n] + 0.8 * landscape[base + channel]);
            wash[n] = 0.075 * wash[n] + (0.24 * light + 0.032) * landscape[under + channel];
          }
        }
      }
    }
    this.left = left * brush.dx; this.right = right * brush.dx;
    this.top = top * brush.dy; this.bottom = bottom * brush.dy;
  }

  private bamboo(phase: number, pulse: number) {
    const r = this.brush, m = this.material;
    const count = Math.ceil(r.width / 32);
    for (let i = 0; i < count; i++) {
      const seed = i * 7.3 + this.seedAngle;
      let x = r.width * (i + 0.45) / count + 5.2 * Math.sin(phase * 5 + this.seedAngle), y = 102;
      const wind = 0.29 * Math.sin(phase * 5 + seed) + pulse * Math.sin(phase * 47);
      for (let j = 0; j < 7; j++) {
        const bx = x + 1.9 * Math.sin(seed) + j * 0.44 * wind, by = y - 16;
        r.stroke(x, y, bx, by + 0.8, 1.08, 0.88, m.middle, 0.44);
        r.stroke(bx - 1.4, by, bx + 1.4, by, 0.48, 0.54, m.bright, 0.61);
        if ((i + j) % 2 && (j >= 4 || i === 0 || i === count - 1)) {
          const sign = j % 3 ? 1 : -1;
          const tip = bx + sign * (9 + 1.3 * wind);
          r.curve(bx, by, bx + sign * 2, by - 3, tip, by - 7, tip + sign * 5, by - 8 + wind, 0.58, 0.17, m.middle, 0.74, 5);
          for (let leaf = 0; leaf < 5; leaf++) {
            const a = 1.2 * leaf - 2.4 + wind * 0.4;
            r.curve(tip - sign * 2, by - 5, tip, by - 7, tip + 4 * Math.cos(a), by - 7 + 4 * Math.sin(a),
              tip + sign * 8 * Math.cos(a), by - 6 + 8 * Math.sin(a), 1.06, 0.12, m.bright, 0.52, 4);
          }
        }
        x = bx; y = by;
      }
    }
  }

  private fire(phase: number, pulse: number) {
    const r = this.brush, m = this.material;
    const count = Math.ceil(r.width / 4);
    for (let i = 0; i < count; i++) {
      const u = phase * 13 + 3.75 * i;
      const x = r.width * i / count + Math.sin(u) * 2.4;
      const local = x >= this.left && x <= this.right;
      const h = 6 + (local ? 9 * pulse : 0) + 3 * Math.sin(u) + 2.2 * Math.cos(phase * 27 + i);
      const dx = 4 * Math.sin(u + 1.4) - 2;
      const flame = 0.8 + 0.2 * Math.cos(phase * 23 + i);
      r.curve(x, 101, x - 5, 96, x + 4, 97 - h, x + dx, 96 - h, 3.8, 0.15, m.middle, 0.73 * flame, 6);
      r.curve(x, 101, x - 4, 98, x + 2, 98 - h * 0.5, x + dx, 97 - h * 0.67, 1.96, 0.15, m.bright, flame, 5);
    }
  }

  private earth(phase: number, pulse: number) {
    const r = this.brush, m = this.material;
    const count = Math.ceil(r.width / 31);
    // KEEP: carry both strata and foreground stones with the camera. Fixed rock
    // bases stayed bright for 60 s in the wrapped staticRun check at 190x106.
    const pan = Math.sin(5 * phase + this.seedAngle);
    // KEEP: angular gold points read as flame tips in 16 of 18 Earth Horse
    // reads. Use broad horizontal layers and rounded, balanced stones.
    for (let i = -1; i <= count; i++) {
      const x = r.width * i / count + 5 * pan, slope = Math.cos(5.5 * i);
      const top = 41 + 14 * slope + 1.8 * Math.sin(6 * phase + i);
      const rise = pulse * Math.sin(phase * 26 + i);
      for (let k = 0; k < 13; k++) {
        const y = top + k * 4.1 + rise;
        const w = 7 + 0.65 * k + 1.6 * Math.cos(0.7 * k + i);
        const sun = 0.48 + 0.17 * Math.cos(7 * phase - 0.3 * k + i);
        r.stroke(x - w, y, x + w, y, 2.4, 2.5, k % 4 === 0 ? 0xb48e6d : 0x775651, sun);
        r.stroke(x - w, y - 1, x + w * 0.36, y - 1, 0.49, 0.34, 0xe9c9a1, sun);
      }
    }
    const scale = clamp(r.width / 173, 0.57, 1.14);
    for (const sign of [-1, 1]) {
      const x = (sign < 0 ? 0 : r.width) - sign * (15 + 3 * pan) * scale;
      const base = 95 - 4 * (1 + sign) - 3.2 * Math.sin(phase * 4);
      for (let j = 0; j < 5; j++) {
        const size = (5.8 - j * 0.57) * scale;
        const offset = (j % 2 - 0.5) * 2.9;
        const y = base - scale * j * (11.8 - 0.62 * j) - pulse * j * Math.cos(22 * phase + j);
        const k = 0.81 + 0.15 * Math.cos(10 * phase + j);
        r.stroke(x - 1.3 * size + offset, y, x + size + offset, y, size, size * 0.94,
          j % 2 ? 0xaf9072 : 0xb5a798, k);
        r.stroke(x + offset - size, y - size * 0.6, x + offset + size, y - size * 0.55,
          size * 0.27, size * 0.14, 0xffefcb, k);
      }
    }
  }

  private water(phase: number, pulse: number) {
    const r = this.brush, m = this.material;
    for (let layer = 0; layer < 3; layer++) {
      const count = Math.ceil(r.width / 20) + 2;
      for (let i = 0; i < count; i++) {
        const x = ((i / count + phase * (layer + 1) / TAU) % 1) * (r.width + 54) - 27;
        const y = 86 + layer * 6 + Math.sin(phase * 12 + i * 5.3) * 2.3 - pulse * 4;
        const h = 9 + 1.8 * Math.sin(phase * 16 + 4 * i);
        const gain = 0.55 + layer * 0.12;
        r.curve(x - 19, y + 1, x - 5, y, x - 6, y - h - 4, x + 6, y - h, 1.4, 1.2, m.bright, gain);
        r.curve(x + 6, y - h, x, y - h, x + 2, y + 1, x + 12, y, 0.74, 0.22, m.rim, gain);
        r.curve(x - 18, y + 3, x - 6, y + 3, x - 1, y - 5, x + 2, y - 7, 0.8, 0.29, m.middle, gain);
      }
    }
  }

  private metal(phase: number, pulse: number) {
    const r = this.brush;
    const x = (this.left + this.right) * 0.5, y = (this.top + this.bottom) * 0.5;
    for (let j = 0; j < 3; j++) {
      const radius = 30 + 4 * j + pulse * (5 + 3 * j);
      const spin = (j === 1 ? -1 : 1) * 2 * phase;
      const n = 72;
      let px = x + radius * Math.cos(spin), py = y + radius * Math.sin(spin);
      for (let i = 1; i <= n; i++) {
        const angle = spin + TAU * i / n;
        const bx = x + Math.cos(angle) * radius, by = y + Math.sin(angle) * radius;
        const k = Math.max(0, Math.cos(3 * angle - phase * 11)) ** 6;
        if (j === 1 || i % 9 < 6) r.stroke(px, py, bx, by, 0.38, 0.38, j === 1 ? 0xf9b446 : 0xffdb94, 0.54 + k * 0.46);
        px = bx; py = by;
      }
    }
  }

  private weather(phase: number) {
    const r = this.brush, p = this.particles, m = this.material, element = this.entry.element;
    r.depth = 2;
    if (element === 'Earth') return;
    const water = element === 'Water', fire = element === 'Fire';
    for (let i = 0; i < p.length; i += 4) {
      const a = p[i], b = p[i + 1], q = p[i + 2], seed = p[i + 3];
      const life = (a + phase / TAU * (water ? 21 : fire ? 10 : 4)) % 1;
      const twist = TAU * seed + phase * (7 + Math.floor(12 * q));
      const x = ((b + phase / TAU * (1 + Math.floor(seed * 2))) % 1) * (r.width + 18) - 9;
      const y = 100 * (fire ? 1 - life : life);
      const gain = (0.33 + 0.55 * q) * Math.sin(Math.PI * life);
      if (water) r.stroke(x, y, x - 0.95, y - 3.4, 0.29, 0.08, m.bright, gain);
      else if (element === 'Wood' && q > 0.52) {
        const u = Math.cos(twist), v = Math.sin(twist);
        r.stroke(x + u * 3, y, x + u * 6, y + v * 3, 1.02, 0.11, q > 0.85 ? m.rim : m.bright, gain);
      } else if (element === 'Metal' && seed > 0.83) {
        const u = 2 * Math.cos(twist);
        r.stroke(x - u, y, x + u, y, 0.42, 0.42, m.rim, gain);
        r.stroke(x, y - 2, x, y + 2, 0.32, 0.32, m.bright, gain);
      } else r.dot(x, y, seed * 0.48 + 0.24, m.bright, gain, q > 0.83 ? STAR : DUST);
    }
  }

  // A contact releases an expanding wave and a fan of debris. The horizontal
  // component decays under drag, the vertical component follows a ballistic arc.
  private burst(age: number) {
    const r = this.brush, m = this.material, p = this.particles;
    const x = this.left + (this.right - this.left) * this.eventX;
    const y = this.top + (this.bottom - this.top) * this.eventY;
    const fade = Math.sin(Math.PI * age / 1.85);
    const radius = 42 * (1 - Math.exp(-1.9 * age));
    const spread = this.eventY > 0.8 ? 0.18 : 0.75;
    r.depth = 3;
    r.frame(x, y);
    const h = spread * radius * 1.34;
    r.curve(-radius, 0, -radius, -h, radius, -h, radius, 0, 0.94, 0.52, m.rim, fade, 22);
    r.curve(-radius, 0, -radius, h, radius, h, radius, 0, 0.76, 0.56, m.bright, fade, 22);
    const symbol = this.entry.element === 'Water' ? DROP : this.entry.element === 'Earth' ? ROCK : STAR;
    const drift = (1 - Math.exp(-1.35 * age)) / 1.35;
    for (let j = 0; j < 48; j++) {
      const i = j * 4, vx = (p[i] - 0.5) * 138;
      const vy = -6 - 46 * p[i + 1];
      const px = drift * vx, py = age * (vy + 0.5 * m.gravity * age);
      r.dot(px, py, 0.45 + p[i + 2] * 0.77, j % 2 ? m.rim : m.bright, fade, symbol);
    }
    r.frame();
  }
}
