import { clamp, TAU, glyphId } from '../kit/math.js';
import { blend } from '../dragon/common.js';
import { Stage, SUBJECT, OTHER, cos, sin, frac, sparkle, grain } from './stage.js';

export function hills(r: Stage, line: number, height: number, hue: number) {
  r.layer(-6, OTHER);
  for (let i = 0; i < r.cols; i++) {
    const x = i * r.dx + 5 * sin(r.phase * 2);
    const mass = 0.5 + 0.19 * cos(x * 0.14) + 0.23 * cos(x * 0.066) + 0.087 * sin(0.52 * x);
    const top = line - height * mass;
    r.stroke((i + 0.5) * r.dx, line, (i + 0.5) * r.dx, top, r.dx * 0.52, r.dx * 0.51, 0x081326, 0.8);
    r.dot((i + 0.5) * r.dx, top, 0.4, hue, 0.42);
  }
}

export function aurora(r: Stage) {
  const { phase: p, h, w, cy } = r, shore = h * 0.76;
  r.sky(0x081026, 0x19205b);
  r.halo(r.cx, shore, w * 0.74, h * 0.64, 0x0ccdaa, 0.11);
  for (let layer = 0; layer < 3; layer++) {
    const base = layer === 0 ? 0x9940e8 : layer === 1 ? 0x15affe : 0x29f8a5;
    const end = layer === 2 ? 0xc14ef4 : 0x4941bd;
    r.layer(-15 + layer, SUBJECT, true);
    for (let c = 0; c < r.cols; c++) {
      const x = (c + 0.5) * r.dx;
      const t = x * 0.047 + 3 * p + layer * 1.37;
      const curl = t + 1.2 * sin(t + 2 * p) + 0.55 * sin(3 * t - 3 * p);
      const lower = h * (0.32 + layer * 0.09) + 11 * sin(curl) + 3.6 * cos(3 * curl + p);
      const len = 0.37 * h + 6 * sin(t * 3 - 10 * p);
      const light = 0.58 + 0.22 * cos(curl * 2 - p) + 0.13 * sin(1.33 * x + 17 * p) + 0.11 * cos(0.3 * x + 7 * p);
      for (let j = Math.max(0, Math.floor((lower - len) / r.dy)); j < lower / r.dy; j++) {
        const v = clamp((lower - j * r.dy) / len, 0, 1);
        const b = light * (1 - v) ** 1.5 * (layer === 2 ? 1.21 : 0.86);
        if (b < 0.05) continue;
        const i = j * r.cols + c;
        const v0 = Math.max(r.g.ink[i * 3], r.g.ink[i * 3 + 1], r.g.ink[i * 3 + 2]);
        if (v0 < b) {
          const color = blend(base, end, v * 1.57);
          r.ink(i, color, b, b > 0.72 ? glyphId('#') : b > 0.41 ? glyphId('|') : b > 0.2 ? glyphId(':') : grain, 0.23);
        }
      }
      r.stroke(x, lower, x + 0.4, lower - 1, 0.59, 0.42, base, light * 1.12);
    }
  }
  hills(r, shore, Math.min(20, cy * 0.4), 0x86b9ea);
  r.reflection(shore);
}

export function comet(r: Stage) {
  const { phase: p, w, h, random: rd } = r;
  r.sky(0x05061d, 0x150828);
  const x = w * 0.29 + (w - 95) * 0.12 * sin(2 * p) + 3 * cos(7 * p);
  const y = h * 0.69 + 5 * cos(4 * p);
  r.layer(-3, OTHER);
  r.oval(w * 0.83, h * 0.7, 9.5, 9.5, 0x874438, 0.55);
  r.arc(w * 0.83, h * 0.7, 9.5, 9.5, Math.PI * 0.86, Math.PI * 1.78, 0.72, 0xffad74);
  r.layer(4, SUBJECT, true);
  // Dust is left along the orbit, ionised gas is pushed straight out by the wind.
  for (let i = 0; i < 134; i++) {
    const dust = i < 60;
    const angle = rd[i] * TAU, k = 2 * rd[i + 660] - 1;
    const end = 0.39 + 0.61 * rd[i + 174];
    let ax = x + 3 * cos(angle), ay = y + 3 * sin(angle);
    const color = dust ? 0xffba57 : blend(0x198bfb, 0x87ffef, rd[i + 385]);
    for (let j = 1; j <= 20; j++) {
      const u = j / 20, v = u * end;
      const bx = x + v * (w * 0.84 + 12 * k);
      const by = y - h * v * (dust ? 0.19 + 0.4 * v : 0.86) + k * (v * 14 + 2.5) + 2 * sin(13 * v - 13 * p + angle);
      r.stroke(ax, ay, bx, by, 0.7 - 0.53 * u, 0.64 - 0.54 * u, color, (1.2 - u) * (0.81 + 0.17 * cos(13 * v - 9 * p + i)));
      ax = bx; ay = by;
    }
  }
  for (let i = 0; i < 144; i++) {
    const u = frac(rd[i + 365] + p * (6 + i % 6) / TAU);
    r.dot(x + u * w * 0.7, y - u * h * (0.53 + 0.22 * cos(i)) + 11 * sin(i * 16),
      0.71, 0xffd893, 1 - u, sparkle);
  }
  r.depth++;
  r.oval(x, y, 8.6, 8.6, 0x60deff);
  r.oval(x - 1.6, y + 1, 5.2, 5.2, 0xfffdec, 1.38);
  r.halo(x, y, 34, 34, 0x3cbeff, 0.33);
  r.halo(x, y, 16, 16, 0xc5fcff, 0.44);
}

export function plasma(r: Stage) {
  const p = r.phase, x = r.cx, y = r.cy - 6, radius = 36;
  r.sky(0x08051a, 0x0e0828);
  r.layer(-2, OTHER);
  r.stroke(x, y + 29, x, y + 43, 13, 19, 0x2d224d, 0.76);
  r.oval(x, y + 45, 28, 4, 0x7351b8, 0.87);
  r.arc(x, y + 44, 27, 2.5, 0, Math.PI, 0.8, 0x47caff);
  r.layer(1);
  r.oval(x, y, radius, radius, 0x271444, 0.72);
  for (let branch = 0; branch < 26; branch++) {
    const angle = branch * TAU / 26 + p + 0.15 * sin(p * 7 + branch);
    const depth = 0.73 + 0.27 * cos(5 * p + branch);
    const glow = 0.33 + 0.67 * (0.5 + 0.5 * cos(p * 29 + branch * 1.8)) ** 2;
    let ax = x, ay = y;
    for (let k = 1; k <= 23; k++) {
      const u = k / 23;
      const bend = sin(u * Math.PI) * (0.28 * sin(9 * u - 16 * p + branch) + 0.13 * cos(42 * u + p * 52 + branch * 9));
      const bx = x + radius * u * depth * cos(angle + bend), by = y + radius * u * depth * sin(angle + bend);
      const color = blend(0xff3dcd, 0x397dff, Math.sin(Math.PI * u) ** 2);
      r.stroke(ax, ay, bx, by, 0.47 + glow * 0.53, 0.47 + glow * 0.48, color, glow * 1.28);
      if (k === 23) {
        r.dot(bx, by, 1.7 * glow, 0xff82dd, glow * 1.24);
        r.halo(bx, by, 7, 7, 0xf62edb, glow * 0.25);
      }
      ax = bx; ay = by;
    }
  }
  r.depth++;
  r.arc(x, y, radius, radius, 0, TAU, 0.85, 0x9775f1);
  r.arc(x, y, 34, 34, 3.66, 4.62, 1.12, 0xacebff);
  r.arc(x, y, 32, 32, 3.89, 4.23, 0.45, 0xaffdff);
  r.dot(x, y, 7.3, 0xdc258e);
  r.dot(x - 0.9, y - 1.4, 4.6, 0xffb6ff);
  r.halo(x, y, 23, 23, 0xe5139e, 0.25);
  r.halo(x, y, 8, 8, 0xff97ab, 0.46);
}
