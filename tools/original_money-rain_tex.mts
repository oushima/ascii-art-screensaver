// Original scene for this project (not derived from any other work).
import sharp from 'sharp';
import { TN } from '../src/scenes/original/money-rain/coin.ts';
const T = 256; const buf = Buffer.alloc(T * T * 2 * 3);
for (let f = 0; f < 2; f++) for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
  const o = (f * T * T + j * T + i) * 3; const p = ((T - 1 - j) * T * 2 + i + f * T) * 3;
  // lit from upper-left: n ~ (gu, gv, 1)
  const l = Math.max(0, Math.min(1, 0.5 + 0.5 * (-TN[o] * 0.5 + TN[o + 1] * 0.7))) * TN[o + 2];
  buf[p] = l * 255; buf[p + 1] = l * 200; buf[p + 2] = l * 80;
}
await sharp(buf, { raw: { width: T * 2, height: T, channels: 3 } }).png().toFile('/tmp/orig-money-rain/tex.png');
