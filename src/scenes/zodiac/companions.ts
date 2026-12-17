// Foreground details belong to the setting. The existing animal mask keeps
// every branch, hand, hoof and whisker in front of them at any aspect ratio.
import type { Animal } from '../../shared/zodiac.js';
import { type TagRaster } from '../dragon/tagraster.js';
import { TAU, clamp } from '../kit/math.js';

const { sin, cos, PI } = Math;

function hoop(r: TagRaster, x: number, y: number, w: number, h: number, size: number, color: number) {
  let ax = x + w, ay = y;
  for (let j = 1; j <= 24; j++) {
    const bx = x + w * cos(TAU * j / 24), by = y + h * sin(TAU * j / 24);
    r.stroke(ax, ay, bx, by, size, size, color);
    ax = bx; ay = by;
  }
}

function piglet(r: TagRaster, x: number, y: number, scale: number, p: number, direction: number) {
  const phase = 24 * p;
  r.frame(x, y + 0.6 * scale * sin(phase * 2), 0.06 * cos(phase), scale, direction);
  r.curve(-7, -2, -17, -4, -15, -12, -11, -9, 0.85, 0.66, 0xff8f90);
  r.curve(-11, -9, -9, -6, -15, -5, -17, -9, 0.67, 0.5, 0xff9ca8);
  for (let i = 0; i < 4; i++) {
    const u = i * 4 - 7, v = phase + i * PI * 0.77;
    r.stroke(u, 1, u + 2.6 * cos(v), 10 - 2.3 * Math.max(0, sin(v)), 1.8, 1.13, i % 2 ? 0xfb8386 : 0xb15664);
  }
  r.stroke(-5, 0, 3, 0, 7.6, 6.7, 0xee797e);
  r.stroke(-7, -3, 1, -4, 2.4, 1.6, 0xffb3a5);
  r.dot(6, -3, 7.3, 0xff9b95);
  for (const sign of [-1, 1]) {
    const xx = 6 + sign * 4.5;
    r.stroke(xx, -7, xx + sign * 3, -13 + sin(phase + sign), 2.8, 0.54, 0xe06775);
    r.dot(6 + sign * 3.5, -4.5, 1.24, 0x210f29);
  }
  r.stroke(4.5, -0.5, 9.5, -0.5, 3.08, 3.08, 0xffc7ba);
  r.dot(5.1, -0.5, 1.03, 0x5b203c);
  r.dot(9.1, -0.5, 1.03, 0x5b203c);
}

function bananas(r: TagRaster, x: number, p: number, scale: number) {
  const sway = 0.22 * sin(6 * p + 1);
  const height = 17 + 3 * cos(4 * p);
  r.stroke(x, -1, x + height * sin(sway), height, 1.4, 1.08, 0x78972c);
  r.frame(x + height * sin(sway), height, -sway, scale);
  r.curve(0, 0, 9, -8, 12, -3, 18, -6, 3.2, 0.18, 0x68a33a);
  for (let j = 0; j < 5; j++) {
    const ox = -2 + 0.93 * j, tx = -17 + 7 * j, ty = 9 + 1.7 * j;
    r.curve(ox, 0, ox + 6, 13, tx + 3, ty + 9, tx, ty, 2.1, 1.52, 0xb16a13);
    r.curve(ox, 0, ox + 5.2, 12, tx + 3, ty + 7.4, tx, ty, 1.57, 1.3, 0xffdf24, 1.1);
    r.dot(tx, ty, 0.85, 0x702616);
  }
  r.stroke(-1, -4, 0, 2, 0.96, 2, 0xa59f21);
}

function cart(r: TagRaster, x: number, y: number, scale: number, p: number) {
  r.frame(x, y, 0, scale);
  r.stroke(2, 0, 30, -5, 0.82, 0.64, 0xe09b50);
  for (let j = 0; j < 4; j++) {
    r.stroke(-11 - j, -4 - j * 2, 11 + j, -4 - j * 2, 1.06, 1.06, j % 2 ? 0x9b4726 : 0xe4963c);
  }
  r.curve(-12, -12, -10, -20, 6, -22, 12, -12, 1.9, 1.39, 0xe7be5b);
  r.dot(0, 1, 10.1, 0x28202a);
  hoop(r, 0, 1, 9.4, 9.4, 0.96, 0xffd07b);
  for (let j = 0; j < 8; j++) {
    const a = 5 * p + j * PI / 4;
    r.stroke(0, 1, cos(a) * 9, 1 + sin(a) * 9, 0.64, 0.51, 0xc98b57);
  }
  r.dot(0, 1, 2, 0xfed373);
}

function basket(r: TagRaster, x: number, y: number, scale: number, p: number) {
  r.frame(x, y, 0.042 * sin(7 * p), scale);
  for (let i = 0; i < 9; i++) {
    const radius = 9 + 4 * sin(PI * (i + 1) / 10);
    const v = 1.75 * i;
    r.curve(-radius, v, -radius * 0.3, v + 3.6, radius * 0.3, v + 3.6, radius, v, 1.11, 1.11, i % 2 ? 0x99582c : 0xe3aa64);
  }
  hoop(r, 0, 0, 11, 2.7, 1.12, 0xffd693);
  // A second cobra rises from the open basket. Its hood lags the body's sway.
  const neck = 6 * sin(7 * p), head = 7 * sin(7 * p - 0.3);
  const y0 = -28 - 3 * cos(4 * p);
  r.curve(0, 0, 16, -12, neck - 14, -12, neck, y0 + 4, 3.4, 2.7, 0xdba960);
  r.curve(0, 0, 14, -12, neck - 16, -12, neck, y0 + 4, 1.1, 0.95, 0x825232);
  for (const sign of [-1, 1]) {
    r.curve(neck, y0 + 11, neck + sign * 11, y0 + 4, head + sign * 8, y0 - 4, head, y0, 1.8, 3.3, 0xf0bf68);
    r.curve(neck, y0 + 9, neck + sign * 7, y0 + 3, head + sign * 6, y0, head, y0, 1, 2.9, 0x49284d);
  }
  r.stroke(head - 2, y0 + 0.3, head + 2, y0 + 0.3, 3.29, 3.29, 0xffe491);
  r.dot(head - 2.1, y0, 0.99, 0x241733);
  r.dot(head + 2.1, y0, 0.99, 0x241733);
  const tip = y0 + 7 + sin(54 * p);
  r.stroke(head, y0 + 2, head, tip, 0.8, 0.69, 0xff2717);
  for (const sign of [-1, 1]) r.stroke(head, tip, head + sign * 2.4, tip + 3.2, 0.72, 0.32, 0xff3555);
}

export function accompany(r: TagRaster, animal: Animal, phase: number) {
  const scale = clamp(r.width / 168, 0.55, 1.17);
  const left = 20 * scale + 4 * sin(5 * phase);
  const right = r.width - 22 * scale + 4 * cos(4 * phase);
  const floor = 81 + 2.6 * sin(7 * phase);
  r.frame();
  r.depth = 5;
  switch (animal) {
    case 'Monkey': bananas(r, right, phase, scale); break;
    case 'Pig':
      piglet(r, left + 5 * scale + 3 * cos(3 * phase), floor - 2, scale * 1.19, phase, 1);
      piglet(r, right - 4 * scale + 4 * sin(2 * phase), floor - 5, scale * 1.07, phase + 0.67, -1);
      break;
    case 'Ox': cart(r, left + 2.3 * cos(4 * phase), floor, scale, phase); break;
    case 'Snake': basket(r, left, floor - 8, scale, phase); break;
    case 'Horse': {
      // KEEP: the Water Horse's muzzle crossed the hanging shoe at 24s.
      // A low post keeps the iron clear of the head and distinct from the
      // goat's bell. See the horseshoe guard in zodiac-elements.test.ts.
      const x = left + 2 * scale, y = 70 + 2 * sin(4 * phase);
      r.frame(x, y, 0, scale);
      const foot = (105 - y) / scale;
      for (const h of [1, 21]) {
        r.stroke(-40, h, 5, h, 2.4, 2.4, 0x65402a);
        r.stroke(-40, h - 2, 5, h - 2, 0.5, 0.5, 0xa4774b);
      }
      for (let i = -4; i <= 4; i++) {
        const u = i * 2;
        r.stroke(u, -13 + Math.abs(i) * 0.6, u, foot, 1.3, 1.3, i % 2 ? 0x704128 : 0x865235);
      }
      r.stroke(-9, -11, 0, -14, 1.2, 1.2, 0xb9885c);
      r.stroke(0, -14, 9, -11, 1.2, 1.2, 0xa6754e);
      for (const sign of [-1, 1]) {
        r.curve(sign * 8, -9, sign * 13, 2, sign * 9, 11, 0, 11, 2.89, 2.63, 0xd4e1f4);
        r.curve(sign * 6, -8, sign * 10, 0, sign * 8, 9, 0, 9, 0.61, 0.82, 0x637b93);
        r.stroke(sign * 6, -9, sign * 10, -9, 1.24, 1.24, 0xfbf7de);
        r.dot(sign * 9.5, -4, 1.08, 0x182b48);
        r.dot(sign * 9.65, 1, 1.08, 0x182b48);
        r.dot(sign * 7.7, 6, 1.08, 0x182b48);
      }
      break;
    }
    case 'Goat': {
      const sway = 0.31 * sin(8 * phase);
      const x = left + 6, y = 18 * scale + 3 * sin(3 * phase);
      r.stroke(x, -1, x + sway * 13, y, 0.62, 1.29, 0xc13e28);
      r.frame(x + sway * 13, y, -sway, scale);
      hoop(r, 0, -1, 2.7, 3.6, 0.95, 0xffdc82);
      r.stroke(0, 5, 0, 13, 6, 8.15, 0xc67825);
      r.stroke(-2, 2, -4, 13, 1.72, 1.5, 0xffe699);
      r.stroke(-10, 17, 10, 17, 1.71, 1.71, 0xffd779);
      r.dot(-4.3 * sin(8 * phase - 0.42), 20.7, 2.22, 0xffbc41);
      break;
    }
    case 'Dog': {
      // The centre follows a parabola between bounces.
      const t = phase * 14 / TAU, u = t - Math.floor(t);
      const bounce = 4 * u * (1 - u);
      const x = right + 5.4 * cos(phase * 6), y = 81 - 23 * bounce;
      r.frame(x, y, phase * 8, scale);
      r.dot(0, 0, 7.7, 0xe63426);
      r.curve(-7.3, -2, -4, 4, 5, 3, 7.3, -2, 1.18, 1.26, 0xfff2d5);
      r.dot(-3, -4, 1.43, 0xff9979);
      break;
    }
    case 'Rabbit': {
      r.frame(right, floor - 1, 0.7 + 0.16 * sin(5 * phase), scale);
      r.stroke(0, -4, 0, 13, 4.54, 0.32, 0xff7312);
      for (let i = -1; i <= 1; i++) r.curve(0, -6, i * 3, -9, i * 2, -14, 7 * i, -16, 1.83, 0.43, 0x82c63e);
      break;
    }
    case 'Rat': {
      r.frame(right, floor, 0.05 * sin(7 * phase), scale);
      for (let i = 0; i <= 10; i++) r.stroke(-12 + i, 5 - i, 10, 5 - i, 0.95, 1, i < 7 ? 0xf6a325 : 0xffdf74);
      r.dot(5, 1, 2.43, 0x984212); r.dot(-4.5, 3, 1.27, 0x9b4916);
      r.dot(0, -3, 1.38, 0xce6818);
      break;
    }
    case 'Rooster': {
      r.frame(left + 3, floor, 0, scale);
      for (let n = -1; n <= 1; n++) r.stroke(n * 7, 0, n * 7, -2 + cos(n), 3.93, 3.28, 0xfff1cc);
      for (let n = 0; n < 5; n++) {
        const d = 13 - 0.92 * n;
        r.curve(-d, n, -6, n + 4, 6, n + 4, d, n, 0.89, 1.05, n % 2 ? 0xf7b74e : 0x90542e);
      }
      break;
    }
  }
  r.frame();
}
