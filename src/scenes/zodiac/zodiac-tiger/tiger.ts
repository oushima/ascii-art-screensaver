// Original scene for this project (not derived from any other work).
// The tiger: proportions for the quadruped rig and its coat (orange fur, cream belly and face, dark
// stripes that wrap the body and are drawn as line letters along the stripe, ringed tail, black-backed
// ears with a pale spot).
import { clamp } from '../../kit/math.js';
import { glyphId } from '../../kit/math.js';
import { M, K, type Coat, type CoatOut, type Quad, type QuadShape } from './quad.js';

export const TIGER: QuadShape = {
  len: 1.0, shoulderH: 0.8, hipH: 0.78, halfW: 0.15,
  core: [[0, 0.26, 0.15], [0.4, 0.235, 0.1], [0.75, 0.265, 0.14], [1, 0.28, 0.2]],
  belly: [[0, 0.21, 0.13], [0.4, 0.2, 0.12], [0.78, 0.27, 0.24], [1, 0.25, 0.28]],
  scapR: 0.2, haunchR: 0.24,
  front: [0.37, 0.35, 0.12], hind: [0.4, 0.37, 0.26],
  legR: [0.15, 0.11, 0.08, 0.08], hindK: 1.05, pawR: 0.09,
  neckBase: [0.1, 0.06], neckLen: 0.36, neckPitch: 0.12, neckR: [0.22, 0.19],
  head: 'cat', headR: 0.23, headPitch: -0.22,
  earLen: 0.12, earR: 0.075, earSpread: 0.12, earOut: 0.6,
  tailN: 20, tailSeg: 0.056, tailR: [0.08, 0.06], tailA0: -0.85, tailCurl: 2.7, tailWave: 0.5,
  lift: 0.16, bobWalk: 0.02, bobTrot: 0.045,
};

const ORANGE = [1.0, 0.5, 0.1], DEEP = [0.85, 0.3, 0.05], CREAM = [1.0, 0.93, 0.8], STRIPE = [0.3, 0.1, 0.035];
const NOSE = [0.75, 0.38, 0.36], MOUTH = [0.55, 0.06, 0.08], DARK = [0.16, 0.09, 0.07];
const G_O = glyphId('o');

function frac(x: number) { return x - Math.floor(x); }
function set(o: CoatOut, c: number[], k = 1) { o.r = c[0] * k; o.g = c[1] * k; o.b = c[2] * k; }
function mix(o: CoatOut, a: number[], b: number[], t: number) {
  t = clamp(t, 0, 1);
  o.r = a[0] + (b[0] - a[0]) * t; o.g = a[1] + (b[1] - a[1]) * t; o.b = a[2] + (b[2] - a[2]) * t;
}

export class TigerCoat implements Coat {
  private hl = new Float64Array(3);
  shade(q: Quad, _si: number, mat: number, s: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number, lum: number, o: CoatOut) {
    switch (mat) {
      case M.BODY: case M.BELLY: case M.SCAP: case M.HAUNCH: case M.NECK: {
        // cream under the belly and inside the legs, orange above, darker along the spine
        const under = clamp((-ny - 0.25) * 2.2, 0, 1);
        const top = clamp((ny - 0.6) * 2.5, 0, 1);
        mix(o, ORANGE, DEEP, top);
        if (under > 0) mix(o, [o.r, o.g, o.b], CREAM, under);
        // stripes: bands around the body, wavy and forked, fading out under the belly
        const x = mat === M.NECK ? px * 1.1 : px;
        const v = x * 5.2 + 0.45 * Math.sin(x * 2.9 + 1.3) + 0.3 * Math.sin(py * 10 + pz * 6 + x * 3) + 0.14 * Math.sin(px * 21 + py * 7);
        const f = frac(v);
        const w = 0.2 * clamp(0.3 + (ny + 0.35) * 1.4, 0, 1) * (mat === M.NECK ? 0.8 : 1);
        if (w > 0.02 && (f < w || (f > 0.5 && f < 0.5 + w * 0.45 && ny > 0.3))) {
          set(o, STRIPE); o.kind = K.RING; o.lum = lum * 0.5;
        }
        return;
      }
      case M.LEG: case M.PAW: {
        const inner = clamp(-nz * 0.0 + (pz > 0 ? 0 : 0), 0, 1);
        const seg = s % 10;
        const low = clamp((seg - 1.6) * 1.2, 0, 1);
        mix(o, ORANGE, CREAM, Math.max(low * 0.6, clamp((-ny - 0.3) * 2, 0, 1)) + inner);
        if (mat === M.LEG && seg < 2.2) {
          const v = seg * 2.6 + 0.2 * Math.sin(px * 17);
          if (frac(v) < 0.2 && nx * 0 + ny > -0.6) { set(o, STRIPE); o.kind = K.RING; o.lum = lum * 0.5; }
        }
        if (mat === M.PAW) { mix(o, CREAM, ORANGE, 0.35); }
        return;
      }
      case M.TAIL: {
        mix(o, ORANGE, CREAM, clamp((-ny - 0.3) * 1.5, 0, 0.5));
        if (s > 0.86) { set(o, DARK); o.lum = lum * 0.5; return; }
        const v = s * 8.5;
        if (frac(v) < 0.3 + 0.2 * s) { set(o, STRIPE); o.kind = K.RING; o.lum = lum * 0.55; }
        return;
      }
      case M.HEAD: case M.CHEEK: {
        const h = this.hl;
        q.headLocal(px, py, pz, h);
        const a = h[0], b = h[1], c = h[2];
        const k = q.sh.headR / 0.2;
        mix(o, ORANGE, DEEP, clamp((b / k - 0.12) * 6, 0, 1) * 0.6);
        // pale brows over the eyes and pale lower cheeks and chin
        const brow = Math.hypot((a / k - 0.15) * 1.4, (b / k - 0.12) * 2.2, (Math.abs(c / k) - 0.075) * 2.2);
        if (brow < 0.07) mix(o, [o.r, o.g, o.b], CREAM, 1);
        if (mat === M.CHEEK) {
          const low = clamp((-b / k - 0.1) * 14, 0, 1) + clamp((a / k - 0.08) * 10, 0, 1) * clamp((-b / k - 0.03) * 12, 0, 1);
          mix(o, [o.r, o.g, o.b], CREAM, low * 0.9);
          // cheek stripes run back from the face
          const v = b / k * 17 + Math.abs(c / k) * 4 - a / k * 3;
          if (frac(v) < 0.24 && a / k < 0.06) { set(o, STRIPE); o.kind = K.FLOW; o.lum = lum * 0.5; }
        } else if (b / k > 0.04 && a / k < 0.16) {
          // forehead: narrow stripes fanning from the brow ridge
          const v = c / k * 15 + (b / k) * 2 * Math.sign(c);
          if (frac(v) < 0.2 && Math.abs(c / k) > 0.02) { set(o, STRIPE); o.kind = K.RING; o.lum = lum * 0.5; }
          else if (Math.abs(c / k) < 0.02 && b / k > 0.1) { set(o, STRIPE); o.kind = K.RING; o.lum = lum * 0.5; }
        }
        return;
      }
      case M.MUZZLE: case M.JAW: set(o, CREAM, 0.85); o.lum = lum * 0.85; return;
      case M.NOSE: set(o, NOSE); return;
      case M.MOUTH: set(o, MOUTH); o.lum = lum * 0.6; return;
      case M.EAR: {
        const h = this.hl;
        q.headLocal(px, py, pz, h);
        // the back of the ear is dark with a pale spot, the inside is pale
        const fwd = nx * q.head[3] + ny * q.head[4] + nz * q.head[5];
        if (fwd > 0.25) set(o, CREAM, 0.9);
        else if (s > 0.25 && s < 0.7) { set(o, CREAM); o.kind = K.GLYPH; o.glyph = G_O; }
        else set(o, DARK);
        return;
      }
      default: set(o, ORANGE);
    }
  }
}
