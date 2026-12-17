import { blend } from '../dragon/common.js';
import { TAU, glyphId } from '../kit/math.js';
import { Stage, SUBJECT, OTHER, cos, sin, frac, sparkle, ring } from './stage.js';
import { hills } from './sky.js';

function reeds(r: Stage, deep: boolean) {
  const { phase: p, w, h, random: rd } = r;
  r.layer(deep ? -11 : 0, OTHER);
  for (let i = 0; i < w / 2.6; i++) {
    const x = rd[i % 4096] * w, length = (0.17 + 0.42 * rd[(i + 92) % 4096]) * h;
    const wind = 7 * sin(p * 4 + x * 0.083) + 2.5 * sin(11 * p + i);
    const y = h - length;
    const hue = deep ? 0x126764 : 0x397d44;
    r.curve(x, h + 1, x - 1, h - 15, x + 3, y + 18, x + wind, y, 0.93, 0.14, hue, 0.59);
    const d = i % 2 ? 1 : -1;
    r.curve(x, h, x - 5 * d, h - 4, x + 7 * d, y + 11, x + wind + 11 * d, y + 6, 1.53, 0.16, hue, 0.49);
    if (i % 5 === 0) r.stroke(x + wind, y, x + wind * 1.21, y - 9, 1.62, 1.01, deep ? 0x147173 : 0xa57937, 0.64);
  }
}

export function fireflies(r: Stage) {
  const { phase: p, w, h, random: rnd } = r;
  r.sky(0x020920, 0x09342a);
  r.halo(w * 0.66, h * 0.67, w * 0.51, h * 0.48, 0x468f38, 0.061);
  reeds(r, true);
  reeds(r, false);
  r.layer(2);
  for (let j = 0; j < Math.round(0.65 * w); j++) {
    const a = rnd[j % 1024] * TAU, b = rnd[j % 1024 + 788] * TAU;
    const x = w * a / TAU + 7 * cos(4 * p + b) + 3 * sin(p * (8 + j % 4) + a);
    const y = h * (0.13 + b / TAU * 0.76) + 5.2 * sin(6 * p + 2 * a) + 1.5 * cos(13 * p + b);
    const beat = 0.5 + 0.5 * sin(p * (24 + j % 6) + b + 1.1 * cos(p * 6 + a));
    const k = 0.21 + 0.83 * beat ** 4;
    const size = 0.48 + 1.1 * rnd[j % 1024 + 1913];
    const color = j % 3 ? 0xcaff43 : 0xffc633;
    r.dot(x, y, size, color, k, j % 3 === 1 ? sparkle : ring);
    r.halo(x, y, 6 * size, 6 * size, color, k * 0.27);
  }
  // Three insects near the lens, with folded elytra and faster translucent hind wings.
  for (let i = 0; i < 3; i++) {
    const a = p * 5 + 2.15 * i;
    const x = r.cx + (i - 1) * Math.min(37, w * 0.28) + 11 * sin(a);
    const y = r.cy - 6 - 13 * cos(p * 3 - i) + 6 * sin(2 * a);
    const size = i === 1 ? 1.08 : 0.68;
    const angle = -0.37 + 0.49 * sin(a + 0.5);
    const beat = 0.45 + 0.55 * (0.5 + 0.5 * cos(32 * p + i)) ** 2;
    r.layer(7 + 4 * i);
    r.frame(x, y, angle, size);
    for (const sign of [-1, 1]) {
      const wing = (6 + 6.3 * sin(p * 144 + i)) * sign;
      r.curve(2, 0, 0, wing, -7, wing, -11, 0.86 * wing, 2.12, 0.31, 0x92e4bf, 0.78);
      r.curve(3, 0, 1, 5 * sign, -3, 6 * sign, -8, 6 * sign, 1.27, 0.21, 0x78a684, 0.66);
      r.curve(4, 0, 6, sign, 7, 4 * sign, 10, 4 * sign, 0.48, 0.13, 0xc5c893);
    }
    r.stroke(-6, 0, 5, 0, 2.84, 1.73, 0x172b32);
    r.stroke(1.7, 0, 3.8, 0, 2.59, 2.18, 0xff6634);
    r.dot(5.6, 0, 1.8, 0x14252c);
    r.stroke(-7, 0, -3, 0, 2.1, 2.68, 0xecff55, 1.2 * beat);
    r.dot(-5, 0, 1.36, 0xfffbc3, 1.29 * beat);
    r.halo(x - 5 * size * cos(angle), y - 5 * size * sin(angle), 16 * size, 16 * size, 0xcfff28, 0.28 * beat);
  }
}

export function spiderweb(r: Stage) {
  const { phase: p, cx, cy, w, h } = r;
  r.sky(0x041820, 0x071215);
  reeds(r, true);
  r.layer(4);
  const count = 22;
  const wind = sin(5 * p) * 0.11;
  for (let j = 0; j < count; j++) {
    const a = TAU * j / count + wind + 0.043 * sin(j * 2.7);
    const b = TAU * (j + 1) / count + wind + 0.043 * sin(((j + 1) % count) * 2.7);
    const reach = 42 + 7 * sin(j * 7.3) + 2.1 * sin(8 * p + j);
    const next = 42 + 7 * sin(((j + 1) % count) * 7.3) + 2.1 * sin(8 * p + (j + 1) % count);
    const vx = reach * cos(a), vy = reach * sin(a);
    const stretch = j % 4 ? 1 : Math.max(w, h) / reach;
    r.stroke(cx, cy, cx + vx * stretch, cy + vy * stretch, 0.38, 0.26, 0x70bace, 0.73);
    for (let k = 1; k <= 10; k++) {
      const u = k / 10;
      const x = cx + vx * u, y = cy + vy * u;
      const tx = cx + next * cos(b) * u, ty = cy + next * sin(b) * u;
      const dx = (tx - x) / 3, dy = (ty - y) / 3;
      const pull = (0.82 + 0.37 * sin(12 * p + j)) * u;
      const glint = 0.57 + 0.32 * cos(p * 5 - a + u);
      r.curve(x, y, x + dx - pull * cos(a), y + dy + pull, tx - dx - pull * cos(b), ty - dy + pull, tx, ty,
        0.32, 0.27, 0xb1e5fa, glint, 4);
      if (k >= 3 && (k * 7 + j * 3) % 5 === 0) {
        const mx = (x + tx) / 2, my = (y + ty) / 2 + pull;
        const rad = 0.86 + r.random[j * 13 + k] * 1.03;
        r.dot(mx, my, rad, 0x3e9fc8);
        r.dot(mx - 0.38, my - 0.57, rad * 0.53, 0xeeffff, 1.29, sparkle);
        r.halo(mx, my, 4.7, 4.7, 0x5eebff, 0.13 * glint);
      }
    }
  }
  const along = 12 + 6 * sin(4 * p);
  r.frame(cx + along * cos(wind), cy + along * sin(wind), wind);
  for (const sign of [-1, 1]) for (let i = 0; i < 4; i++) {
    const d = (i - 1.5) * 2.3 + 0.6 * sin(40 * p + i * 2 + sign * 2);
    r.curve(0, 0, d, 4 * sign, 1.6 * d, 7 * sign, 2 * d, 5 * sign, 0.61, 0.16, 0xffb96e);
  }
  r.stroke(-2, 0, 1.7, 0, 2.86, 1.63, 0xb0492d);
  r.stroke(-2.2, -2, -2.2, 2, 0.71, 0.66, 0xffcb43);
}

function blossom(r: Stage, x: number, y: number, rad: number, angle: number, front: boolean) {
  const tint = front ? 0xffc7cf : 0xfe669d;
  for (let i = 0; i < 5; i++) {
    const a = angle + TAU * i / 5;
    const u = cos(a) * rad, v = sin(a) * rad;
    r.oval(x + 0.53 * u, y + 0.53 * v, rad * 0.55, rad * 0.34, tint, 0.96, a);
    r.stroke(x, y, x + 0.48 * u, y + 0.48 * v, 0.24 * rad, 0.17, 0xf84089);
  }
  r.dot(x, y, 0.16 * rad + 0.32, 0xffdd71, 1.2, sparkle);
}

export function sakura(r: Stage) {
  const { phase: p, w, h, random: rd } = r;
  r.sky(0x191027, 0x4f1733);
  const shore = h * 0.87;
  const moonX = w * 0.76 + 4 * cos(2 * p), moonY = h * 0.47 + 6 * sin(2 * p);
  r.layer(-28, OTHER);
  r.oval(moonX, moonY, 15, 15, 0xffddb4, 0.74);
  r.halo(moonX, moonY, 38, 38, 0xff88a2, 0.13);
  hills(r, shore, 18, 0x835299);
  const trunk = w * 0.22 + 7 * sin(2 * p);
  r.layer(3);
  r.curve(trunk - 23, shore + 8, trunk + 11, shore - 10, trunk - 19, h * 0.46, trunk + 4, h * 0.37, 6.1, 2.2, 0x8c3d56);
  r.curve(trunk - 23, shore + 8, trunk + 7, shore - 10, trunk - 21, h * 0.46, trunk + 4, h * 0.37, 4.7, 1.4, 0x2b142d);
  for (let i = 0; i < 12; i++) {
    const dir = i % 4 ? 1 : -1;
    const y = h * (0.49 + 0.18 * rd[i * 9]);
    const tx = trunk + dir * (0.15 + 0.56 * rd[i + 6]) * Math.min(213, w);
    const ty = h * (0.08 + 0.34 * rd[i + 17]) + 3 * sin(p * 5 + i);
    const cx = trunk + 0.34 * (tx - trunk), cy = ty + 9 * sin(i);
    const x0 = trunk - 4;
    r.curve(x0, y, x0 + dir * 16, y - 7, cx, cy, tx, ty, 2.2, 0.17, 0x9d4655);
    for (let j = 0; j < 5; j++) {
      const u = 0.45 + j * 0.135, v = 1 - u;
      const bx = v ** 3 * x0 + 3 * u * v * v * (x0 + dir * 16) + 3 * v * u * u * cx + u ** 3 * tx;
      const by = v ** 3 * y + 3 * u * v * v * (y - 7) + 3 * v * u * u * cy + u ** 3 * ty;
      const n = i * 5 + j, x = bx + 8 * sin(n) + 1.45 * sin(9 * p + n), top = by + 11 * cos(3 * n);
      r.stroke(bx, by, x, top, 0.75, 0.17, 0xb16b75);
      blossom(r, x, top, 2.6 + 3.2 * rd[n + 184], n + 0.31 * sin(p * 4 + i), i % 3 === 0);
    }
  }
  r.reflection(shore);
  r.layer(7, OTHER);
  for (let i = 0; i < 72; i++) {
    const u = frac(rd[i + 300] + p * (5 + i % 5) / TAU);
    const a = 12 * p + i, y = h * u;
    const x = w * rd[i + 512] + 8 * sin(a) + 18 * u;
    r.oval(x, y, 1.3, 0.42 + 0.46 * Math.abs(cos(a)), 0xffb5c9, sin(Math.PI * u), a);
  }
}

const dash = glyphId('|');
export function rain(r: Stage) {
  const { phase: p, w, h, random: rnd } = r;
  r.sky(0x07172b, 0x211428, false);
  r.layer(-16, OTHER, true);
  for (let i = 0; i < 75; i++) {
    const x = rnd[142 + i] * w + 3 * sin(p * 3);
    const y = (0.21 + 0.63 * rnd[702 + i]) * h;
    const rad = 2.7 + 6 * rnd[i + 1344];
    const color = i % 3 === 0 ? 0xff5736 : i % 2 ? 0xffc164 : 0x289ce8;
    r.halo(x, y, rad * 2, rad * 2, color, 0.14);
    r.arc(x, y, rad, rad, 0, TAU, 0.57, color, 0.25);
    if (i % 3 === 0) r.stroke(x, y, x, y + 18, 0.9, 0.36, color, 0.24);
  }
  r.layer(4);
  for (let i = 0; i < w * 1.45; i++) {
    const id = i % 940, age = frac(rnd[id] + (3 + i % 8) * p / TAU);
    // A bead pins to the pane, grows, then accelerates down a wavering wet track.
    const u = Math.max(0, (age - 0.32) / 0.68);
    const y = h * (rnd[id + 1030] * 0.91 * (1 - u * u) + 1.17 * u * u);
    const x = w * rnd[id + 2110] + 0.8 * sin(i + u * 14) + 2 * u;
    const rad = (0.67 + 2.57 * rnd[id + 3130] ** 3) * Math.min(1, age * 5);
    if (rad < 0.14) continue;
    const length = u * u * (h - y + 41);
    if (length > 1) r.stroke(x - 1.1, y - length, x, y, 0.16, 0.54, 0x57a7c7, 0.7, dash);
    r.oval(x, y, rad, rad * (1.3 + u), 0x0b243f);
    r.arc(x, y, rad, rad * (1.3 + u), 0.13, 2.55, 0.45, i % 4 ? 0x68c8ed : 0xff8a59, 0.84);
    r.dot(x - rad * 0.36, y - rad * 0.5, 0.56, 0xa8efff, 1, sparkle);
  }
}
