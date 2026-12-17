// The profile is a relief. The far antler, ear and feeler show in front of the crest
// as the skull yaws. The lower jaw pivots at the cheek, carrying the chin and beard.
import { clamp, glyphId } from '../kit/math.js';
import { type DragonStyle, blend, W } from './common.js';
import { Flight, response } from './flight.js';
import { TagRaster, TAG_EYE, TAG_HEAD, TAG_HORN, TAG_MOUTH } from './tagraster.js';

const IVORY = 0xfff4ce, BLACK = 0x080720, SCARLET = 0xdc163a;
const iris = glyphId('@'), shine = glyphId('*');

function antler(r: TagRaster, s: DragonStyle, far: boolean, yaw: number) {
  const x = far ? 3 + yaw * 8 : -3.2;
  const h = far ? -3 : 0;
  const k = far ? 0.78 : 1.08;
  const horn = s.horn;
  const span = s.element === 'water' ? 26 : s.element === 'metal' ? 16 : 21;
  const lift = s.element === 'wood' ? 22 : s.element === 'fire' ? 24 : 19;
  r.curTag = TAG_HORN;
  r.curve(x, -6, x + 3, -18, x - 12, h - 11, x - span, h - lift, 2.95, 0.84, BLACK);
  r.curve(x, -6, x + 3, -18, x - 12, h - 11, x - span, h - lift, 2.25, 0.38, horn, k);
  r.curve(x, -7, x + 1, -17, x - 10, h - 12, x - span, h - lift - 0.2, 0.85, 0.22, IVORY, k);
  r.curve(x - 4, h - 13, x - 9, h - 16, x - 2, h - 20, x - 6, h - lift - 2, 1.36, 0.38, horn, k);
  r.curve(x - 11, h - 15, x - 16, h - 18, x - 10, h - 20, x - 15, h - lift - 1, 0.91, 0.19, horn, k);
  if (s.element === 'wood') {
    r.curve(x - 7, h - 17, x - 6, h - 20, x - 2, h - 20, x - 3, h - 23, 0.74, 0.12, IVORY, k);
    r.curve(x - 16, h - 18, x - 21, h - 18, x - 22, h - 16, x - 25, h - 19, 0.8, 0.17, horn, k);
    r.stroke(x - 23, h - 18, x - 26, h - 22, 1.28, 0.06, s.rim, k);
  } else if (s.element === 'metal') {
    r.stroke(x - 3, h - 14, x - 5, h - 10, 0.88, 0.7, IVORY, k);
    r.stroke(x - 6, h - 15, x - 7, h - 12, 0.76, 0.5, IVORY, k);
  }
}

function mane(r: TagRaster, f: Flight, t: number) {
  const s = f.style;
  const heat = s.element === 'fire', water = s.element === 'water';
  const n = s.element === 'metal' ? 8 : 10;
  r.curTag = TAG_HEAD;
  for (let i = n; i >= 0; i--) {
    const u = i / n, y = 16 * u - 8;
    const wave = 2.8 * Math.sin(W * (heat ? 41 : 23) * t - u * 7) + 4 * f.lift;
    const end = -16 - (water ? 14 : 9) * Math.sin(u * Math.PI) - (i % 3) * 2 - f.reach * 3;
    const ty = y * 1.88 + wave - (heat ? 7 : water ? -3 : 1);
    const bend = 7 * Math.cos(6 * u + W * 15 * t) + 2.8 * (i % 2);
    r.curve(1, y * 0.7, -13, y - 2, end + 9, ty + bend + 4, end, ty - 1, 4.1, 0.25, s.shade, 0.82);
    r.curve(0, y * 0.7, -14, y - 4, end + 7, ty + bend + 3, end, ty - 1, 3.2, 0.28, s.locks, 0.93);
    r.curve(-7, y * 0.92 - 1.8, -14, y - 4, end + 6, ty + bend + 3, end, ty - 1, 1.05, 0.2, s.tips);
  }
  // Pointed ear, with an inset fold.
  r.curve(-1, -3, -5, -12, -11, -7, -16, -12, 3.1, 0.28, s.rim);
  r.curve(-2, -3, -6, -9, -9, -6, -14, -10, 2.25, 0.18, s.shade);
  r.curve(-2, -4, -6, -8, -9, -5, -12, -9, 0.83, 0.12, s.locks);
}

function mouth(r: TagRaster, f: Flight, t: number) {
  const s = f.style;
  const open = 0.33 + 0.092 * Math.sin(f.phase * 2 - 0.5) + (s.element === 'fire' ? 0.36 : 0.29) * f.reach;
  const x = 19 * Math.cos(open), y = 3 + 15 * Math.sin(open);
  r.curTag = TAG_MOUTH;
  r.stroke(2, 2, 15, y * 0.41, 5.3, y * 0.54, 0x440922);
  r.stroke(5, 2.5, 16, y * 0.42, 3.1, y * 0.39, BLACK);
  // Tongue curls away from the tooth row.
  r.curve(5, 4, 10, y + 1, 15, y - 4.8, 20, y - 3 + 0.76 * Math.sin(2 * f.phase), 1.7, 0.24, SCARLET);
  r.curve(7, 4, 12, y - 1, 15, y - 4.7, 18, y - 3.7, 0.6, 0.14, 0xff8163);
  for (let i = 0; i < 4; i++) {
    const u = 0.48 + 0.12 * i;
    r.stroke(x * u, 3 + (y - 3) * u, x * u + 0.7, 0.7 + (y - 3) * u, 0.95, 0.15, IVORY);
  }
  r.curve(x, y, x + 1.2, y - 1.5, x + 1.3, y - 3.7, x + 0.65, y - 4.7, 1.15, 0.22, IVORY);
  r.curve(0, 4, 6, 5, x - 3, y + 3, x + 1.3, y - 0.5, 3.7, 1.45, s.belly);
  r.curve(1, 3.5, 7, 5, x - 4, y + 1, x + 1, y - 1, 2.4, 0.75, s.skin);
  // A tufted chin with delayed secondary motion, pulled down by its own weight.
  for (let i = 0; i < 6; i++) {
    const a = i / 5, bx = x - 6 + 6 * a, by = y + 1 - 2 * a;
    const lag = 4 * f.lift + Math.sin(W * t * 19 - 3 * a) * 2.8;
    const len = 17 + 6 * Math.sin(a * Math.PI) + 4 * f.reach;
    r.curve(bx, by, bx - 1, by + 11, bx - len * 0.68, by + 2 + lag, bx - len - 2 * a, by + 8 + lag + 6 * a,
      1.55, 0.17, i % 2 ? s.tips : s.locks);
  }
  for (let i = 0; i < 4; i++) r.stroke(8.5 + i * 2.15, 0, 7.6 + i * 2.15, 2.45 + i * 0.16, 1.05, 0.2, IVORY);
  r.curve(18.9, -0.5, 19.2, 2.4, 17.5, 4, 16.4, 5.4, 1.78, 0.28, IVORY, 1.22);
}

function face(r: TagRaster, f: Flight) {
  const s = f.style, light = blend(s.skin, s.rim, 0.5);
  r.curTag = TAG_HEAD;
  // Broad temples taper to a saddle between the eye and the flared, turned-up nose.
  r.stroke(-1, -1.5, 7, -3.2, 8.6, 6.1, s.shade);
  r.stroke(-2, -2, 6, -4.4, 7.15, 5.26, s.skin, 0.91);
  // Distinct cheek silhouettes catch the wind behind the eye.
  for (let j = 0; j < 3; j++) {
    const y = j * 3 - 4.5;
    if (s.element === 'water') {
      const end = 3.6 * y + 2 * f.lift;
      r.curve(-1, y, -10, y * 1.4, -15, end * 0.47, -21, end, 3.1, 0.24, s.skin);
      r.curve(-2, y - 1, -10, y * 1.4, -15, end * 0.47, -21, end, 0.98, 0.17, s.rim);
    } else if (s.element === 'metal') {
      r.stroke(-1, y, -14 + j * 2, y - 4, 2.9, 0.19, s.shade);
      r.stroke(-1, y, -14 + j * 2, y - 4, 2.1, 0.16, s.horn);
      r.stroke(-1, y - 1, -11 + j * 2, y - 4, 0.87, 0.18, IVORY);
    } else if (s.element === 'fire') {
      r.curve(-1, y, -6, y + 3.6, -8, y - 5, -17 - 3 * f.reach, y - 6 - 4 * f.lift, 2.2, 0.15, s.locks);
      r.curve(-1, y, -6, y + 2, -8, y - 4, -13, y - 5 - 2 * f.lift, 0.91, 0.17, s.tips);
    } else {
      r.curve(-1, y, -5, y + 4, -8, y, -12, y - 2, 2.05, 0.38, s.shade);
      r.curve(-1, y, -5, y + 3, -8, y, -12, y - 2, 0.96, 0.22, s.rim);
    }
  }
  r.curve(3, -5, 11, -2.6, 13, -1, 21, -5.2, 5.4, 3.8, s.skin);
  r.curve(1, 3, 10, -2.7, 15, 2.6, 22.1, -2.5, 2.3, 1.25, s.belly);
  r.curve(6, 0, 13, -1, 17, 1.3, 22.6, -3.5, 0.89, 0.66, s.rim);
  r.curve(8, -7, 13, -5, 14, -4.3, 19, -8.6, 1.25, 0.7, light);
  r.dot(20.3, -6, 3.6, s.skin);
  r.curve(15, -6, 18, -8, 16, -11.2, 21, -11.8, 1.6, 0.18, s.tips);
  r.stroke(19.6, -5.2, 21.3, -6, 1.26, 1.58, BLACK);
  r.curve(18, -6, 18.3, -9, 22, -9.5, 22.8, -6.2, 0.67, 0.78, s.belly);
  r.curve(0, 3, 2, 2, 4, 1, 7, 1.2, 2.9, 0.6, s.shade);
  r.curve(5, -0.4, -1, -0.8, -1, 4, -10, 3, 1.4, 0.25, light);
  r.curve(4, 2, 0, 4, -1, 8, -10, 7, 1.3, 0.2, s.skin);
  r.curve(2, 4, -2, 12, -8, 9.5, -10, 13, 1.66, 0.19, s.tips);
  // Negative space around a luminous round iris. Preserve a heavy, swept brow at thumbnail size.
  r.stroke(0.7, -6.6, 6.2, -4.9, 3, 4.28, BLACK);
  r.curve(10, -6.7, 5, -9, 3, -13, -8, -11, 1.65, 0.58, s.locks);
  r.curve(9.8, -6.3, 5.2, -7.3, 0.4, -13, -9, -10.4, 1, 0.2, s.tips);
  r.curve(10, -6.2, 4, -7.2, 2, -9.9, -5.8, -8.4, 0.78, 0.57, s.horn);
  r.curve(2.2, -3.6, 3.5, -0.7, 7.2, 0, 9.6, -3, 0.64, 0.32, s.rim);
  r.curTag = TAG_EYE;
  const ey = -4.72 + 0.35 * Math.sin(f.phase);
  const coarse = clamp(r.dy / f.headSize - 1.4, 0, 1);
  r.stroke(2, ey - 1.5, 5.8, ey, 0.35, 2.82 + 0.56 * coarse, s.eye, 1.21, iris);
  r.stroke(6.4, ey - 0.9, 6.4, ey + 1.0, 1.36, 0.82, BLACK);
  r.dot(5.67, ey - 0.35, 0.71 + 0.5 * coarse, 0xffffff, 1.35, shine);
  r.curTag = TAG_HEAD;
  r.depth++;
  r.curve(-1, -8.7, 3, -8, 5, -6.7, 9.6, -5.35, 1, 0.78, BLACK);
  r.curve(-3, -9.7, 3, -9.3, 5.2, -7, 10.1, -5.9, 0.82, 0.53, s.horn);
}

export function drawHead(r: TagRaster, f: Flight, t: number) {
  const s = f.style;
  r.frame(f.x[0], f.y[0], f.pitch, f.headSize, Math.cos(f.yaw));
  r.depth = 50;
  antler(r, s, true, f.yaw);
  r.curTag = TAG_HEAD;
  const drift = 5 * response(f.phase, W * (s.beats + 3), 1.35, 0.54);
  r.curve(21, -5, 37, -22, 14, -11, 12, -18 + drift, 0.77, 0.49, s.horn);
  r.curve(12, -18 + drift, 10, -26 + drift, 21, -24 + drift, 16, -20 + drift, 0.49, 0.2, s.horn);
  mane(r, f, t);
  r.depth = 51;
  antler(r, s, false, f.yaw);
  r.depth = 52;
  mouth(r, f, t);
  r.depth = 53;
  face(r, f);
  // Long paired catfish barbels. A travelling bend runs to each tip after a dive.
  r.curTag = TAG_HEAD;
  r.depth = 55;
  const lift = drift + 4 * f.lift;
  r.curve(21, -3, 35, 5, 19, 24 + drift, 6, 19 + lift, 0.86, 0.6, s.horn);
  r.curve(6, 19 + lift, -11, 13 + lift, -20, 29 + lift, -27, 17 + 4 * Math.sin(f.beat), 0.6, 0.23, s.horn);
  // The near barbel is a chain of rigid links. Each section trails the root's
  // rotation further, without stretching when the tip reverses direction.
  let x = 19, y = -3.8;
  for (let j = 0; j < 26; j++) {
    const u = j / 26;
    const bend = 0.38 + 0.49 * Math.sin(7 * u - 0.63) + 0.51 * u *
      response(f.phase - u * 3.3, W * (s.beats + 3), 1.85 - u * 0.7, 0.55);
    const bx = x - 1.95 * Math.cos(bend), by = y + 1.95 * Math.sin(bend);
    r.stroke(x, y, bx, by, 0.72 - 0.49 * u, 0.7 - 0.49 * u, s.horn);
    x = bx; y = by;
  }
  r.frame();
}
