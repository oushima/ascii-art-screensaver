// Original scene for this project (not derived from any other work).
// The dog: a sturdy, compact guardian dog (shiba build with a foo-dog mane) for the quadruped rig, and
// its coat: red-ochre back, cream underside, cheeks, throat and tail underside, a curled mane drawn with
// curl letters, black nose, pink tongue.
import { clamp, glyphId } from '../../kit/math.js';
import { M, K, type Coat, type CoatOut, type Quad, type QuadShape } from '../zodiac-tiger/quad.js';

export const DOG: QuadShape = {
  len: 0.8, shoulderH: 0.6, hipH: 0.6, halfW: 0.13,
  core: [[0, 0.19, 0.12], [0.4, 0.17, 0.095], [0.75, 0.2, 0.11], [1, 0.22, 0.15]],
  belly: [[0, 0.16, 0.095], [0.4, 0.14, 0.095], [0.78, 0.19, 0.17], [1, 0.19, 0.2]],
  scapR: 0.17, haunchR: 0.2,
  front: [0.28, 0.27, 0.1], hind: [0.3, 0.28, 0.2],
  legR: [0.11, 0.08, 0.062, 0.062], hindK: 1.05, pawR: 0.072,
  neckBase: [0.05, 0.07], neckLen: 0.27, neckPitch: 0.62, neckR: [0.15, 0.118],
  head: 'dog', headR: 0.19, headPitch: -0.12,
  earLen: 0.205, earR: 0.061, earSpread: 0.104, earOut: 0.32,
  tailN: 16, tailSeg: 0.049, tailR: [0.094, 0.042], tailA0: 1.23, tailCurl: 2.46, tailWave: 0.15, tailEven: 1,
  lift: 0.14, bobWalk: 0.02, bobTrot: 0.045,
};

const SABLE = [0.57, 0.59, 0.65], DEEP = [0.30, 0.33, 0.40], CREAM = [1.0, 0.98, 0.94], RUFF = [0.67, 0.69, 0.73];
const NOSE = [0.12, 0.08, 0.08], MOUTH = [0.5, 0.08, 0.08], TONGUE = [1.0, 0.45, 0.5];
const CURL = [glyphId('@'), glyphId('&'), glyphId('%'), glyphId('8'), glyphId('o'), glyphId('c'), glyphId(',')];

function set(o: CoatOut, c: number[], k = 1) { o.r = c[0] * k; o.g = c[1] * k; o.b = c[2] * k; }
function mix(o: CoatOut, a: number[], b: number[], t: number) {
  t = clamp(t, 0, 1);
  o.r = a[0] + (b[0] - a[0]) * t; o.g = a[1] + (b[1] - a[1]) * t; o.b = a[2] + (b[2] - a[2]) * t;
}

export class DogCoat implements Coat {
  private hl = new Float64Array(3);
  private c3 = [0, 0, 0];
  shade(q: Quad, _si: number, mat: number, s: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number, lum: number, o: CoatOut) {
    const L = q.sh.len;
    // the evening wind ruffles the fur: a slow ripple of brightness running back along the coat
    o.lum = lum * (1 + 0.22 * Math.sin(q.pose.W * 11 * q.pose.t + px * 19 - py * 7 + pz * 11));
    switch (mat) {
      case M.BODY: case M.BELLY: case M.SCAP: case M.HAUNCH: {
        const under = clamp((-ny - 0.2) * 2.4, 0, 1);
        const chest = px > L * 0.45 ? clamp((nx - 0.2) * 2, 0, 1) * clamp((0.4 - ny) * 2, 0, 1) : 0;
        mix(o, SABLE, DEEP, clamp((ny - 0.55) * 2, 0, 1) * 0.5);
        const c = this.c3; c[0] = o.r; c[1] = o.g; c[2] = o.b;
        mix(o, c, CREAM, Math.max(under, chest));
        return;
      }
      case M.NECK: {
        // the mane: thick curls around the neck, gold on the outside, cream at the throat
        const throat = clamp((nx * 0.8 - ny * 0.6 - 0.1) * 2, 0, 1);
        mix(o, RUFF, CREAM, throat);
        // curls only on the ruff at the back and sides of the neck
        if (throat < 0.3 && s < 0.75) {
          const wind = q.pose.W * 23 * q.pose.t;
          const curl = 0.5 + 0.5 * Math.sin(px * 46 + Math.sin(py * 39 - wind) * 2) * Math.sin(py * 43 + pz * 31);
          const l = clamp(o.lum * 1.05, 0, 1) * (0.58 + 0.42 * curl);
          o.kind = K.GLYPH; o.glyph = CURL[Math.min(CURL.length - 1, Math.floor((1 - clamp(l, 0, 1)) * (CURL.length - 0.01)))];
          o.lum = l;
        }
        return;
      }
      case M.LEG: case M.PAW: {
        const seg = s % 10;
        const low = clamp((seg - 1.4) * 1.3, 0, 1);
        mix(o, SABLE, CREAM, Math.max(low * 0.8, clamp((-nx * (s < 20 ? 1 : 1) - 0.2) * 1.2, 0, 0.7)));
        if (mat === M.PAW) set(o, CREAM);
        return;
      }
      case M.TAIL: {
        // red on top of the curl, cream underneath and inside
        const inside = clamp((0.2 - ny) * 1.6, 0, 1);
        mix(o, SABLE, CREAM, inside * 0.85);
        if (lum < 0.35) o.kind = K.FLOW;
        return;
      }
      case M.HEAD: case M.CHEEK: case M.MUZZLE: case M.JAW: {
        const h = this.hl;
        q.headLocal(px, py, pz, h);
        const k = q.sh.headR / 0.2;
        const a = h[0] / k, b = h[1] / k, c = h[2] / k;
        mix(o, SABLE, DEEP, clamp((b - 0.12) * 5, 0, 1) * 0.4);
        // cream cheeks, muzzle, chin and two brow dots
        let cream = 0;
        if (mat === M.MUZZLE || mat === M.JAW) cream = clamp((0.03 - b) * 14 + (a - 0.3) * 6, 0, 1) * 0.9 + (mat === M.JAW ? 0.6 : 0.3);
        if (mat === M.CHEEK) cream = clamp((-b - 0.02) * 10, 0, 1);
        const brow = Math.hypot(a - 0.12, (b - 0.12) * 1.6, Math.abs(c) - 0.06);
        if (brow < 0.04) cream = 1;
        const cc = this.c3; cc[0] = o.r; cc[1] = o.g; cc[2] = o.b;
        mix(o, cc, CREAM, cream);
        return;
      }
      case M.NOSE: set(o, NOSE); o.lum = lum * 0.5 + 0.15; return;
      case M.MOUTH: set(o, MOUTH); o.lum = lum * 0.6; return;
      case M.TONGUE: set(o, TONGUE); return;
      case M.EAR: {
        const fwd = nx * q.head[3] + ny * q.head[4] + nz * q.head[5];
        if (fwd > 0.2 && s > 0.15) set(o, CREAM, 0.95); else set(o, SABLE);
        return;
      }
      default: set(o, SABLE);
    }
  }
}
