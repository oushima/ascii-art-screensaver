import { blend } from '../dragon/common.js';
import { clamp, TAU, glyphId } from '../kit/math.js';
import { Stage, SUBJECT, OTHER, cos, sin, frac, sparkle, grain } from './stage.js';
import { hills } from './sky.js';

const windows = glyphId('='), light = glyphId('#');

function blocks(r: Stage, base: number, height: number, depth: number) {
  r.layer(depth, OTHER);
  const p = r.phase;
  const count = Math.ceil(r.w / 6.4) + 4;
  for (let k = -2; k < count; k++) {
    const j = (k + count) % count;
    const x = k * 6.4 + (3 + depth / 15) * sin(p * 3);
    const top = base - height * (0.28 + r.random[j % 1000] * 0.75);
    const hue = j % 4 === 1 ? 0x80e4ff : j % 3 ? 0xffc073 : 0xf1759b;
    for (let col = Math.max(0, Math.floor(x / r.dx)); col < Math.min(r.cols, (x + 5.85) / r.dx); col++) {
      for (let row = Math.max(0, Math.floor(top / r.dy)); row < base / r.dy; row++) {
        const i = row * r.cols + col;
        if (r.z[i] > depth) continue;
        const window = (row % 2 === 0 || j % 3 === 1) && (col + j) % 3 !== 0;
        const u = r.random[(i + 11 * j) % 4096];
        const gate = clamp((u + 0.15 * sin(p * 5 + u * 71 + j) - 0.27) * 2.4, 0, 1);
        r.z[i] = depth;
        if (window && gate > 0) r.ink(i, hue, 0.23 + gate * 0.59, u < 0.64 ? windows : light);
        else r.ink(i, 0x15224b, 0.48);
      }
    }
    if (j % 4 === 2) r.dot(x + 2.4, top - 1, 0.68, 0xff4149, 0.75 + 0.22 * cos(j + 26 * p), sparkle);
  }
}

export function seoul(r: Stage) {
  const { phase: p, w, h } = r, shore = h * 0.8;
  const x = r.cx - Math.min(7, r.wide / 4), foot = shore - h * 0.29;
  const scale = 1 + (h - 100) / 190;
  r.sky(0x03051b, 0x442654);
  r.halo(x, foot + 5, w * 0.7, h * 0.49, 0xf65264, 0.12);
  hills(r, shore, h * 0.32, 0x9165c6);
  r.layer(1, OTHER);
  for (let i = 0; i < r.cols; i++) {
    const xx = i * r.dx, d = (xx - x) / 42;
    const y = shore - 4 - (shore - foot - 5) * Math.exp(-d * d) + 1.5 * sin(xx * 0.44 + sin(3 * p));
    r.stroke(xx, y, xx, shore, r.dx * 0.67, r.dx, 0x121938);
    if (i % 3 === 0) r.dot(xx, y + 3 + 6 * r.random[i % 4096], 0.44, 0xc481d5, 0.61, grain);
  }

  // The hilltop observation drum has a narrower lower gallery, a white
  // concrete shaft, a lattice antenna and a red aircraft beacon.
  r.layer(3);
  r.frame(x, foot, 0, scale);
  const hue = blend(0x27daff, 0xff7241, 0.5 + 0.5 * sin(p * 3));
  r.stroke(0, 1, 0, -22, 1.82, 1.19, 0xabc4de);
  r.stroke(-0.74, 0, -0.5, -20, 0.52, 0.47, 0xffede3);
  r.stroke(-3.2, -19, 3.2, -19, 1.15, 1.15, hue);
  r.stroke(0, -25, 0, -41, 1.12, 0.36, 0xc9dffb);
  for (let j = 0; j < 6; j++) {
    const y = -29 - 1.75 * j, a = 1.64 - j * 0.2;
    r.stroke(-a, y, a, y, 0.44, 0.4, j % 2 ? 0xff5d46 : 0xffedd6);
  }
  r.dot(0, -42, 0.85, 0xff3345, 0.75 + 0.38 * sin(36 * p), sparkle);
  for (let j = 0; j <= 6; j++) {
    const y = -27 + j * 0.92, a = 4.2 + 1.06 * sin(Math.PI * j / 6);
    r.stroke(-a, y, a, y, 0.71, 0.71, j % 2 ? 0xffc67c : hue, j === 6 ? 1.3 : 0.89);
  }
  r.stroke(-5.4, 0, 5.4, 0, 1.2, 1.2, 0xff745c);
  r.frame();
  r.halo(x, foot - scale * 24, 19, 14, hue, 0.15);
  blocks(r, shore - 3, 17, 7);
  r.layer(9, OTHER);
  for (let j = 0; j <= w / 23; j++) {
    const x0 = j * 23 + 3 * sin(p * 2);
    r.stroke(x0, shore, x0, shore - 5, 1.2, 1.22, 0xd94e41);
    r.arc(x0 + 11.5, shore, 11.5, 4.6, Math.PI, TAU, 0.62, 0xff9a5d);
  }
  r.stroke(0, shore - 4.8, w, shore - 4.8, 0.69, 0.68, 0xe36354);
  for (let i = 0; i < 38; i++) {
    const xx = frac(r.random[i] + (i % 2 ? -1 : 1) * (2 + i % 3) * p / TAU) * w;
    r.stroke(xx, shore - 6, xx + 1.7, shore - 6, 0.45, 0.27, i % 2 ? 0xff453c : 0xfff0a2);
  }
  r.reflection(shore, 0.9);
}

const spectrum = [0xff2b73, 0x00d3ff, 0x8e5aff, 0xff8d1d, 0x63ffe5];
export function fireworks(r: Stage, willow: boolean) {
  const { phase: p, w, h, random: rd } = r, shore = h * 0.82;
  r.sky(0x050418, willow ? 0x321732 : 0x0b163b);
  hills(r, shore, 8, 0x39429a);
  if (willow) blocks(r, shore, 12, 0);
  r.layer(2, SUBJECT, true);
  const count = 4 + Math.floor(r.wide / 68);
  for (let i = 0; i < count; i++) {
    const cycle = 15 * p / TAU + i / count;
    const u = frac(cycle), serial = (Math.floor(cycle) % 15) * 37 + i * 17;
    const center = w * ((i + 0.5) / count * 0.72 + 0.14);
    const x = center + (rd[serial % 4096] - 0.5) * Math.min(18, w * 0.17);
    const y = h * (0.25 + 0.19 * rd[(serial + 78) % 4096]);
    const hue = willow ? (i % 2 ? 0xff9b31 : 0xffd760) : spectrum[(serial + i) % spectrum.length];
    const radius = (32 + 11 * rd[(serial + 835) % 4096]) * Math.min(1.14, w / 108);
    if (u < 0.18) {
      const travel = u / 0.18;
      const py = y + (shore - y) * (1 - travel) ** 2;
      r.stroke(x, py + Math.min(11, shore - py), x, py, 0.14, 0.79, 0xffad5d, travel);
      r.dot(x, py, 1.22, 0xfff8de, travel);
      continue;
    }
    const age = (u - 0.18) / 0.82, fade = 1 - age ** 1.47;
    const total = willow ? 84 : 66;
    r.halo(x, y, 36, 31, hue, 0.32 * Math.exp(-age * 7));
    for (let j = 0; j < total; j++) {
      const a = j * 2.39996323 + i;
      const v = (0.56 + 0.54 * rd[(j * 17 + serial) % 4096]) * radius;
      const vx = v * cos(a), vy = v * sin(a);
      const color = j % 8 === 0 ? 0xfff6df : !willow && j % 3 ? spectrum[(serial + j) % 5] : hue;
      let ax = x, ay = y;
      for (let k = 0; k <= 9; k++) {
        const f = k / 9, t = age * (willow ? 0.15 + f * 0.85 : 0.06 + f * 0.94);
        const travel = 1 - Math.exp(-5.5 * t);
        const bx = x + vx * travel + t * t * 9;
        const by = y + vy * travel + t * t * (willow ? 66 : 31);
        if (k) r.stroke(ax, ay, bx, by, 0.31 + f * 0.32, 0.32 + f * 0.32, color, fade * (0.52 + 0.98 * f));
        ax = bx; ay = by;
      }
      r.dot(ax, ay, 0.83, color, fade * (1.31 + 0.28 * sin(160 * p + j)), sparkle);
      if (j % 4 === 0) r.halo(ax, ay, 5, 5, color, fade * 0.12);
    }
  }
  r.reflection(shore, 0.75);
}

export function volcano(r: Stage) {
  const { phase: p, w, h, cx } = r;
  const summit = h * 0.43, base = h * 0.94;
  const heat = 0.5 + 0.5 * sin(p * 8 + sin(p * 3));
  r.sky(0x140b26, 0x691728);
  r.layer(-8, OTHER);
  for (let i = 0; i < 49; i++) {
    const age = frac(i * 0.618 + 8 * p / TAU);
    const x = cx + age * (12 + 19 * sin(p * 2)) + 11 * age * cos(4 * p + i);
    const y = summit - age * 0.48 * h;
    const size = 5 + 18 * age;
    r.oval(x, y, size, size * 0.64, blend(0xf44414, 0x493053, age * 1.82), (1 - age) * 0.65);
  }
  r.layer(1);
  const span = Math.min(w * 0.49, 94);
  for (let c = 0; c < r.cols; c++) {
    const x = (c + 0.5) * r.dx, side = (x - cx) / span;
    const slope = Math.max(0, Math.abs(side) - 0.1);
    const y0 = summit + (base - summit) * (1 - (1 - Math.min(1, slope)) ** 1.55)
      + 1.5 * sin(0.58 * (x - cx)) + 0.5 * cos(1.69 * (x - cx));
    for (let row = Math.max(0, Math.floor(y0 / r.dy)); row < r.rows; row++) {
      const i = row * r.cols + c, t = (row * r.dy - summit) / (base - summit);
      const rock = sin(48 * side / (0.45 + t) + 0.26 * sin(8 * t));
      r.z[i] = 1;
      r.ink(i, blend(0x21132b, 0xbd351b, (1 - t) * 0.73), 0.47 + 0.27 * rock + 0.19 * heat);
    }
  }
  r.depth++;
  for (let j = -4; j <= 4; j++) {
    let ax = cx + j * 1.6, ay = summit;
    for (let k = 1; k <= 44; k++) {
      const q = k / 44, bx = cx + j * (1.6 + span * 0.185 * q ** 1.46) + 3 * sin(23 * q + j) * q;
      const by = summit + q * (base - summit + 6);
      const b = sin(27 * q - 8 * p + j);
      r.stroke(ax, ay, bx, by, 1.5 - q, 1.4 - q, blend(0xff2307, 0xffd02a, b * 0.6 + 0.23), 0.93 - 0.31 * q + 0.16 * b);
      ax = bx; ay = by;
    }
  }
  r.oval(cx, summit, 10, 2.4, 0xffcd56, 1.32);
  r.halo(cx, summit, 39, 38, 0xff3806, 0.19 + 0.13 * heat);
  r.halo(cx, summit, 14, 11, 0xffd624, 0.25);
  r.layer(4, SUBJECT, true);
  for (let j = 0; j < 183; j++) {
    const t = frac(r.random[j] + (19 + j % 5) * p / TAU);
    const speed = 61 + r.random[376 + j] * 63;
    const vx = (r.random[826 + j] - 0.5) * 92;
    const x = cx + vx * t, y = summit - speed * t + 132 * t * t;
    const a = t - 0.065;
    r.stroke(cx + vx * a, summit - speed * a + 132 * a * a, x, y, 0.12, 0.61, t < 0.35 ? 0xffcb38 : 0xff4406,
      (1 - t * t) * (0.68 + 0.47 * heat));
  }
}
