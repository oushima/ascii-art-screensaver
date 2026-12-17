import { clamp, glyphId, TAU } from '../kit/math.js';
import { blend } from '../dragon/common.js';
import { Stage, OTHER, SUBJECT, cos, sin, frac, ring, sparkle } from './stage.js';

function water(r: Stage, violet: boolean) {
  const { phase: p, random: rnd, w, h, settings } = r;
  r.sky(violet ? 0x100c27 : 0x072134, violet ? 0x060514 : 0x010b19, false);
  r.layer(-28, 0);
  if (settings['fx.shafts'] !== false) {
    for (let i = 0; i < Math.ceil(w / 27); i++) {
      const x = (i + 0.26) * 27 + 8 * sin(3 * p + i);
      r.halo(x, 0, 27, h * 0.85, 0x20ccea, 0.042);
      r.stroke(x, 0, x - 24, h * 0.78, 3.2, 0.1, 0x69edff, 0.19);
    }
  }
  if (settings['fx.plankton'] !== false) for (let i = 0; i < w * 0.63; i++) {
    const t = frac(rnd[i % 1024] + p * (3 + i % 4) / TAU);
    const x = rnd[i % 1024 + 1080] * w + 3 * sin(p * 7 + i);
    const y = h * (1 - t);
    r.dot(x, y, 0.24 + 0.75 * rnd[i % 1024 + 2020], 0x88f8ff, sin(t * Math.PI) * 0.59, i % 4 ? ring : sparkle);
  }
  r.layer(-23, OTHER);
  for (let i = 0; i < w / 3; i++) {
    const x = i * 3, a = rnd[i % 2048], len = (0.03 + 0.22 * a) * h;
    r.curve(x, h + 2, x - 4, h - 4, x + 7, h - len * 0.78, x + 7 * sin(p * 7 + i), h - len,
      1.65, 0.2, violet ? 0x5246ad : 0x0d807d, 0.64);
  }
}

function tentacles(r: Stage, x: number, y: number, size: number, violet: boolean, fishX: number, fishY: number, front: boolean) {
  const p = r.phase;
  const density = Math.min(1, r.rows / 87);
  const n = Math.round((front ? 23 : 45) * density);
  r.layer(front ? 36 : 1, violet ? SUBJECT : OTHER);
  const base = violet ? 0x6533b2 : 0x066d88, tip = violet ? 0xff75e4 : 0x30edbb;
  for (let j = 0; j < n; j++) {
    const k = j * 7 + (front ? 301 : 0);
    const side = j / (n - 1) * 2 - 1;
    const spread = side * (front ? 29 : 38) * size;
    const len = (0.66 + 0.46 * r.random[k]) * (front ? 28 : 57) * size;
    let ax = x + spread * 0.64, ay = y, theta = 0;
    for (let i = 1; i <= 16; i++) {
      const u = i / 16;
      const bend = 0.62 * sin(p * 7 - u * 6 + side * 2) + 0.4 * cos(p * 13 + k - 7 * u);
      theta = side * 0.52 + u * bend + 0.18 * sin(k);
      const bx = ax + len / 16 * sin(theta), by = ay - len / 16 * cos(theta);
      const rad = size * (1.76 - u) * (front ? 1.17 : 1);
      const color = blend(base, tip, u * u);
      r.stroke(ax, ay, bx, by, rad + 0.08, rad, color, 0.72 + 0.24 * sin(k + 3 * u));
      ax = bx; ay = by;
    }
    const distance = Math.hypot((ax - fishX) * 0.54, ay - fishY);
    const touch = r.settings['fx.touch'] === false ? 0 : clamp(1.8 - distance / 16, 0, 1);
    r.dot(ax, ay, 1.58 * size, blend(tip, 0xfffee1, touch), 0.95 + 0.22 * touch);
    r.halo(ax, ay, 6, 6, tip, 0.045 + 0.16 * touch);
  }
}

const cream = 0xfffae6, orange = 0xff540a, black = 0x170d22;
const eye = glyphId('@');

// Body sections project as ellipses. Phase increases from nose to caudal peduncle,
// carrying a lateral swimming stroke through the spine into the tail fan.
function clown(r: Stage, x: number, y: number, scale: number, angle: number, direction: number, depth: number, main: boolean) {
  const p = r.phase, beat = 49 * p + depth;
  const c = cos(angle), s = sin(angle), dx = r.dx, dy = r.dy;
  const wag = sin(beat) * 0.2, tail = 0.82 + 0.18 * cos(beat);
  const tag = main ? SUBJECT : OTHER;
  r.layer(depth, tag);
  r.frame(x, y, angle, scale, direction);
  for (let j = 0; j <= 18; j++) {
    const u = j / 9 - 1;
    const end = -28 - (19 - 3 * u * u) * tail;
    const py = 14 * u + 16 * wag;
    r.curve(-23, u * 3.5, -31, u * 3.6, end + 4, py, end, py,
      2.45, 1.38, j === 0 || j === 18 ? cream : black);
    r.stroke(-29, u * 4.65, end + 3, py * 0.91, 1, 0.85, j % 3 ? orange : 0xffaa2b);
  }
  // Spiny dorsal fan, soft dorsal, and paired pelvic fins.
  for (let i = 0; i < 32; i++) {
    const u = i / 31, at = -22 + 39 * u;
    const upper = -11 - 10 * sin(Math.PI * u) - 5 * Math.abs(sin(2 * Math.PI * u)) + sin(beat - 5 * u);
    r.stroke(at, -4, at - 5, upper, 1.45, 1.29, black);
    r.stroke(at, -4, at - 4, upper + 2.6, 1.35, 0.9, i % 4 ? orange : 0xffaf3c);
  }
  r.curve(2, 11, -1, 20, -14, 25, -19, 21, 5, 0.36, black);
  r.curve(1, 12, -3, 18, -12, 21, -17, 21, 4, 0.15, orange);

  r.layer(depth + 1, tag);
  const size = 42 * scale;
  const c0 = Math.max(0, Math.floor((x - size) / dx)), c1 = Math.min(r.cols, Math.ceil((x + size) / dx));
  const r0 = Math.max(0, Math.floor((y - size) / dy)), r1 = Math.min(r.rows, Math.ceil((y + size) / dy));
  for (let j = r0; j < r1; j++) for (let i = c0; i < c1; i++) {
    const px = ((i + 0.5) * dx - x) / scale, py = ((j + 0.5) * dy - y) / scale;
    const f = direction * (px * c + py * s), u = (f + 32) / 65;
    if (u <= 0 || u >= 1) continue;
    const flex = 2.8 * (1 - u) ** 2 * sin(beat + 3 * u);
    const height = 4 + 15.7 * Math.sqrt(1 - (u * 2 - 1) ** 2) * (0.14 + 1.27 * u) * (1.12 - 0.24 * u);
    const v = (s * px - c * py + flex + 0.6) / height;
    if (Math.abs(v) > 1 || (u > 0.97 && v * v + ((u - 0.97) / 0.03) ** 2 > 1)) continue;
    const z = Math.sqrt(1 - v * v);
    const bar = Math.min(Math.abs(f - 13 + 3.2 * v * v + v) - 3.3,
      Math.abs(f + 5 - 4.4 * Math.exp(-v * v * 9)) - 4, Math.abs(f + 23 + v) - 2.1);
    const shade = 0.65 + 0.33 * z + 0.15 * v;
    const color = bar < 0 ? blend(0x608daa, cream, shade) : bar < 1.7 || Math.abs(v) > 0.939
      ? black : blend(0xb72308, 0xff8a0d, 0.52 + 0.42 * v + 0.11 * cos(0.35 * f));
    const i0 = j * r.cols + i;
    const scales = 0.92 + 0.07 * cos(2 * f + 2 * sin(v * 22));
    r.z[i0] = r.depth;
    r.ink(i0, color, shade * scales, 0, 0.15);
  }
  r.layer(depth + 2, tag);
  r.frame(x, y, angle, scale, direction);
  const flutter = 0.5 + 0.5 * sin(29 * p + depth);
  for (let i = 0; i <= 14; i++) {
    const u = i / 14, a = -9 - 6 * flutter + 3 * u * u, b = 1 + u * 16;
    r.stroke(11, 2, a, b, 1.9, 1.17, black);
    r.stroke(10, 2, a + 3, b - 1, 1.6, 0.78, i % 3 ? 0xff7812 : 0xffc248);
  }
  r.curve(16, 0, 21, 4, 15, 8, 18, 12, 0.49, 0.25, 0x87260a);
  r.curve(33, 2.3, 30, 2, 27, 4 + 0.8 * sin(17 * p), 24, 2, 0.95, 0.17, black);
  r.dot(23, -5, 4.4, black);
  r.dot(23, -5, 3.59, 0xffda49);
  r.dot(23.5, -5, 2.68, black, 1, eye);
  r.dot(24.4, -6.25, 0.81, cream, 1.25, sparkle);
  if (r.settings['fx.glint'] !== false) r.curve(20, -7, 12, -17, 0, -18, -11, -11, 0.42, 0.17, cream, 0.69 + 0.3 * sin(8 * p));
  r.frame();
}

export function reef(r: Stage, garden: boolean) {
  water(r, garden);
  const { phase: p, cx, cy, h, w, settings } = r;
  const sway = settings['fx.orbit'] === false ? 0 : 1;
  const x = cx + Math.min(Math.max(0, w - 101) * 0.19, 17) * sin(5 * p) + (garden ? -7 : 3);
  const y = cy - 4 + 9 * sin(p * 6 + 0.8);
  const size = Math.min(1.18, w / 91) * (1 + sway * 0.055 * cos(3 * p));
  const ax = cx - 2, ay = garden ? cy + 40 : cy + 54;
  const flower = garden ? Math.min(1.55, 1.16 + 0.39 * (r.w - 94) / 58) : 0.89;
  if (h > 116) {
    r.layer(-1, OTHER);
    r.oval(ax, ay + 18, 53, 21, garden ? 0x512764 : 0x134642, 0.67);
  }
  tentacles(r, ax, ay, flower, garden, x, y, false);
  if (garden) {
    clown(r, x + 25, y - 12, 0.39, 0.19 * cos(p * 4), -1, 12, false);
    clown(r, x - 7, y + 1, 0.49, 0.23 * cos(p * 6), 1, 18, false);
  } else {
    clown(r, x, y, size, 0.16 * cos(6 * p) + 0.05 * sway * sin(p * 3), 1, 14, true);
    if (settings['fx.prey'] !== false) {
      r.layer(20, OTHER);
      const tx = x + 38 * size + 8 * (1 + cos(9 * p));
      for (let i = 0; i < 5; i++) r.dot(tx + 2 * i, y + 3 * sin(i + 11 * p) + sin(7 * p) * 5, 0.65, 0xffbf5a, 1, sparkle);
    }
  }
  tentacles(r, ax, ay, flower, garden, x, y, true);
  if (h > 116 || w > 210) {
    for (let i = -1; i <= 1; i += 2) tentacles(r, w * (0.5 + 0.38 * i), h + 4, 0.84, garden, x, y, false);
  }
}

function medusa(r: Stage, x: number, y: number, size: number, a: number, main: number, rim: number, z: number, form: number, tag: number) {
  const pulse = 0.5 + 0.5 * sin(a);
  const width = 25 * size * (1.02 - 0.23 * pulse), height = 16 * size * (0.8 + pulse * 0.45);
  r.layer(z, tag);
  // A contraction pulls water into a vortex. Distal tentacle segments feel
  // the current later. Arc length stays fixed while their curvature changes.
  for (let i = 0; i < 23; i++) {
    const v = i / 11 - 1, n = 20;
    const len = size * (50 - 14 * Math.abs(v) + 9 * sin(i * 12.26));
    let ax = x + width * v, ay = y + 2 * size * cos(i * 2.1);
    for (let j = 1; j <= n; j++) {
      const u = j / n;
      const bend = 0.29 * sin(8 * r.phase - 5 * u + x * 0.019) + 0.2 * v + 0.33 * cos(a - u * 11 + i * 0.4)
        + (i % 5 === 0 ? 0.68 : 0.12) * sin(26 * u + i + a);
      const bx = ax + len / n * sin(bend), by = ay + len / n * cos(bend);
      const rad = size * (i % 5 === 0 ? 1.55 : 0.57) * (1.12 - 0.97 * u);
      r.stroke(ax, ay, bx, by, rad + 0.07, rad, i % 5 === 0 ? rim : main, (1 - 0.56 * u) * (0.85 + 0.14 * sin(j + i + a)));
      ax = bx; ay = by;
    }
  }
  r.depth++;
  r.oval(x, y, width, size * 4.4, main, 0.75);
  const y0 = Math.max(0, Math.floor((y - height) / r.dy)), y1 = Math.min(r.rows, Math.ceil(y / r.dy));
  for (let row = y0; row < y1; row++) {
    const v = (y - (row + 0.5) * r.dy) / height;
    for (let col = Math.max(0, Math.floor((x - width) / r.dx)); col < Math.min(r.cols, (x + width) / r.dx); col++) {
      const u = ((col + 0.5) * r.dx - x) / width;
      const q = u * u + v * v;
      if (q > 1 || v < 0) continue;
      const i = row * r.cols + col;
      const stripe = Math.cos((form === 2 ? 18 : 12) * Math.atan2(u, Math.sqrt(1 - q)) + 0.35 * sin(a + 5 * v));
      const k = 0.61 + 0.32 * v + 0.2 * stripe;
      r.z[i] = r.depth;
      r.ink(i, form === 2 && stripe < -0.55 ? 0x9a3016 : blend(main, rim, 0.56 * q), k, 0, 0.18);
    }
  }
  r.depth++;
  r.arc(x, y, width, height, Math.PI, TAU, 0.66 * size, rim);
  for (let i = 0; i < 10; i++) {
    r.arc(x + width * (i * 0.2 - 0.9), y, width * 0.101, size * (2.1 + 1.4 * pulse), 0, Math.PI, size * 0.72, rim);
  }
  if (form === 1) for (let i = 0; i < 4; i++) {
    const t = i * Math.PI / 2 + r.phase * 2;
    r.arc(x + 4.1 * size * cos(t), y - 0.42 * height + size * 2.25 * sin(t), size * 3.2, size * 1.6, 0, TAU, 0.7 * size, 0xffdfff);
  }
  r.halo(x, y - 4 * size, width * 1.68, height * 2.5, main, 0.124);
}

export function jelly(r: Stage, form: number) {
  water(r, true);
  const { phase: p, cx, cy } = r;
  const a = 24 * p + 0.37 * sin(6 * p), y = cy - 15 + 5 * sin(4 * p) + 1.45 * cos(a);
  if (form === 0) {
    const u = 1 + 0.055 * sin(8 * p);
    r.layer(2);
    for (const side of [-1, 1]) {
      r.layer(2);
      r.frame(cx, cy, 0, u, side);
      r.curve(0, 31, 10, 19, 33, 7, 33, -10, 1.56, 1.96, 0xff3775);
      r.curve(33, -10, 36, -36, 12, -39, 0, -18, 1.96, 1.4, 0xff85ad);
      r.curve(0, 31, 11, 17, 31, 5, 32, -10, 0.6, 0.73, 0xffc4c6);
      medusa(r, cx + 17 * side * u, cy - 15 * u, 0.76, a, 0xff316e, 0xffd3da, 5, form, SUBJECT);
    }
    r.halo(cx, cy, 45, 51, 0xf7266b, 0.12);
  } else if (form === 3) {
    for (let i = 0; i < 12; i++) {
      const q = (i + 0.5) / 12, size = 0.18 + (i % 3) * 0.09;
      medusa(r, q * r.w, cy + 0.36 * r.h * sin(3 * p + i * 2.4), size, a + i, 0x7446ed, 0xcd77ff, i * 4, form, SUBJECT);
    }
    medusa(r, cx - 24, y + 9, 0.7, a + 1, 0x9024ff, 0xff9aff, 60, form, SUBJECT);
    medusa(r, cx + 27, y - 9, 0.76, a + 4, 0x6a2cde, 0xafacff, 65, form, SUBJECT);
    medusa(r, cx, y, 1.04, a, 0xc543ff, 0xffb7fb, 70, form, SUBJECT);
  } else {
    const blue = form === 1, body = blue ? 0x1384e8 : 0xff7216, rim = blue ? 0x93faff : 0xffdf84;
    for (let i = 0; i < 5; i++) medusa(r, r.w * r.random[i * 9], cy + 0.31 * r.h * sin(i * 5 + p * 2),
      0.19 + i * 0.048, a + i, body, rim, i * 4, form, OTHER);
    medusa(r, cx + 6 * sin(3 * p), y, 1.24, a, body, rim, 30, form, SUBJECT);
  }
}

// A drifting lens of centric diatoms. Rotate each silica shell in depth so
// the pores on its near face separate from the far rim as it tumbles.
export function plankton(r: Stage) {
  const { phase: p, w, h, cx, cy, random: rnd } = r;
  r.sky(0x041c25, 0x020817);
  r.layer(-1, 0);
  for (let i = 0; i < 180; i++) {
    const x = w * frac(rnd[i] + p / TAU), y = h * frac(rnd[i + 244] + p * (i % 3 + 1) / TAU);
    r.dot(x, y, 0.21 + rnd[i + 600] * 0.82, i % 2 ? 0x59daba : 0x8e7cff, 0.56 + 0.3 * sin(i + 11 * p), sparkle);
  }
  for (let i = 0; i <= 16; i++) {
    const hero = i === 16, a = p * (2 + i % 3) + i * 0.8;
    const x = hero ? cx : w * rnd[i + 133] + 8 * sin(a);
    const y = hero ? cy : h * rnd[i + 163] + 9 * cos(a);
    const size = hero ? 1 : 0.06 + rnd[i + 573] * 0.31;
    const tilt = 0.75 + 0.23 * cos(4 * p + i);
    const color = hero ? 0x32ffe1 : i % 2 ? 0x76adff : 0xb9f944;
    if (hero) r.halo(x, y, 48, 47, color, 0.085);
    r.layer(i, SUBJECT);
    r.frame(x, y, a, size, tilt);
    if (!hero && i % 3 === 1) {
      // Paddle strokes rotate the antennae and push the forked tail in opposition.
      const sweep = 5 * sin(46 * p + i);
      r.stroke(8, 0, -31, 0, 12, 2.1, color, 0.74);
      r.dot(11, 0, 8, 0xd7ffb5);
      r.dot(14, -2, 3.6, 0x031332);
      for (const sign of [-1, 1]) {
        r.curve(8, 0, 22, sign * 17, 15, sign * 23, 5 + sweep, sign * 37, 2.7, 0.42, color);
        r.stroke(-29, 0, -46, 10 * sign - sweep, 2.5, 0.62, color);
        for (let k = 0; k < 5; k++) r.stroke(-4 * k, 0, -4 * k - 8 + sweep, sign * (17 - 2 * k), 2.4, 0.57, color);
      }
      continue;
    }
    r.arc(0, 0, 28, 28, 0, TAU, 1.5, 0x115e80);
    r.arc(3 * sin(a), 0, 27, 27, 0, TAU, 0.78, color);
    const rays = hero ? 48 : 16;
    for (let j = 0; j < rays; j++) {
      const t = TAU * j / rays, c = cos(t), s = sin(t);
      const len = 34 + 4 * cos(3 * t + 6 * p);
      r.stroke(c * 25, s * 25, c * len, s * len, 0.54, 0.11, color, 0.85);
      for (let k = 1; k < (hero ? 8 : 3); k++) {
        const d = 3 + k * 3.1, q = t + 0.035 * k;
        const light = 0.62 + 0.4 * cos(8 * p - 6 * t - k * 0.71);
        r.dot(cos(q) * d, sin(q) * d, 0.85, blend(color, 0xffef82, k / 10), light, ring);
      }
    }
    r.arc(0, 0, 7.5, 7.5, 0, TAU, 1.1, 0xffd77e);
    r.dot(0, 0, 4.4, color);
  }
}
