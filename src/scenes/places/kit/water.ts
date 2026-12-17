// Original scene for this project (not derived from any other work).
// Places kit: a water plane. Travelling ripples (integer cycles per loop), a mirrored reflection of whatever is
// already drawn above the shoreline (flipped glyphs, broken by ripples, streaked for lights), the sky for empty
// reflections, the glitter path of the sun or moon, and rings / wakes from the cast. Run it after the scene's
// geometry and BEFORE the sky (the sky then fills only what is left).
import { Canvas, FAR, GL, RAMP, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod, skyColor } from './tod.js';
import { TAU, clamp01, ihash, noiseP } from './core.js';

export interface WaterOptions {
  level: number;
  /** Body colour of the water seen straight down (lit by ambient), e.g. jade [0.04, 0.12, 0.1]. */
  body: number[];
  /** Reflectivity at grazing angles (0..1, default 0.85) and looking down (default 0.25). */
  reflect?: number; reflectDown?: number;
  /** Ripple strength in cells of displacement (default 0.6) and how much it grows with distance. */
  ripple?: number;
  /** Ripple pattern scale in metres (default 6) and speed in pattern lengths per loop (integer, default 3). */
  scale?: number; speed?: number;
  /** Vertical streaking of bright reflections (night lights), 0..1 (default 0.5). */
  streak?: number;
  /** Strength of the sun/moon glitter path (default 1). */
  glitter?: number;
  /**
   * Draw the glitter as a path: a narrow vertical band under the sun or moon, broken into short crest
   * streaks ('-', '~'), as on a calm river at night, instead of the default round patch. Default false.
   */
  glitterPath?: boolean;
  /** Only where fn(x, z) > 0 is water (optional mask, e.g. a river between banks). */
  mask?: (x: number, z: number) => number;
  tag?: number;
}

/** Ring sources: x, z, age (s), amplitude per ring; fill a Float32Array and pass n. */
export interface Rings { data: Float32Array; n: number }
export const makeRings = (max: number): Rings => ({ data: new Float32Array(max * 4), n: 0 });
export function addRing(R: Rings, x: number, z: number, age: number, amp: number) {
  if (R.n * 4 >= R.data.length || age < 0) return;
  const d = R.data, k = R.n * 4;
  d[k] = x; d[k + 1] = z; d[k + 2] = age; d[k + 3] = amp; R.n++;
}

const FLIP = new Uint8Array(96);
for (let g = 0; g < 96; g++) FLIP[g] = g;
FLIP[GL.slash] = GL.back; FLIP[GL.back] = GL.slash; FLIP[GL.under] = GL.dash; FLIP[GL.caret] = GL.v; FLIP[GL.v] = GL.caret;
FLIP[GL.quote] = GL.comma; FLIP[GL.comma] = GL.quote; FLIP[GL.dot] = GL.tick;

export class Water {
  private shore: Int32Array = new Int32Array(0);
  private col = [0, 0, 0];
  constructor(readonly o: WaterOptions) {}

  draw(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, rings?: Rings) {
    const o = this.o;
    const { cols, rows } = cv;
    if (this.shore.length !== cols) this.shore = new Int32Array(cols);
    const ink = cv.g.ink, gl = cv.g.glyph, z = cv.z, wash = cv.wash;
    const lvl = o.level;
    const refl = o.reflect ?? 0.85, reflD = o.reflectDown ?? 0.25, rip = o.ripple ?? 0.6;
    const sc = 1 / (o.scale ?? 6), sp = o.speed ?? 3, streak = o.streak ?? 0.5, glit = o.glitter ?? 1;
    const tag = o.tag ?? 3;
    const body = o.body;
    const ph = tt / L;
    const hz = cam.horizonRow();
    const sun = s.night > 0.5 ? s.moonDir : s.sun;
    const sunUp = s.night > 0.5 ? s.moon : clamp01((s.sunElev + 2) / 6);
    const wk = cv.washK;
    for (let c = 0; c < cols; c++) {
      let shoreRow = -1, lastWater = -2;
      const ca = cam.colA[c], cb = cam.colB[c];
      for (let r = 0; r < rows; r++) {
        const i = r * cols + c;
        const Y = cam.rowY[r];
        const rdy = cam.ry * ca + cam.uy * Y + cam.fy * cb;
        if (rdy >= -1e-4) continue;
        const sd = (lvl - cam.ey) / rdy;
        if (sd <= 0 || sd >= z[i]) continue;
        cam.dx = cam.rx * ca + cam.ux * Y + cam.fx * cb; cam.dy = rdy; cam.dz = cam.rz * ca + cam.uz * Y + cam.fz * cb;
        if (sd <= 0 || sd >= z[i]) continue;
        const x = cam.ex + cam.dx * sd, wz = cam.ez + cam.dz * sd;
        if (o.mask && o.mask(x, wz) <= 0) continue;
        // a new stretch of water below something standing on it (a bank, a boat, a pier): mirror about its foot
        if (r !== lastWater + 1) shoreRow = r;
        lastWater = r;
        // ripples: two travelling noise fields, periodic in the loop
        const P = 64;
        const n1 = noiseP(x * sc + sp * P * ph, wz * sc * 1.6, P);
        const n2 = noiseP(x * sc * 2.3 - sp * 2 * P * ph + 31, wz * sc * 3.1 + 7, P * 2);
        let w = (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.5;
        // rings
        if (rings) for (let k = 0; k < rings.n; k++) {
          const q = rings.data, b = k * 4;
          const ddx = x - q[b], ddz = wz - q[b + 1];
          const dd = Math.sqrt(ddx * ddx + ddz * ddz);
          const rr = q[b + 2] * 1.6; // ring radius grows 1.6 m/s
          const e = dd - rr;
          if (e > -1.2 && e < 1.2) w += Math.cos(e * 2.6) * q[b + 3] * (1 - Math.abs(e) / 1.2) / (1 + q[b + 2] * 0.5);
        }
        const dist = sd;
        const amp = rip * (0.6 + Math.min(2.5, dist / 120));
        // grazing factor: 0 looking straight down, 1 at the horizon
        const l = Math.sqrt(cam.dx * cam.dx + cam.dy * cam.dy + cam.dz * cam.dz);
        const graze = 1 - Math.min(1, -cam.dy / l * 2.2);
        const fres = reflD + (refl - reflD) * graze * graze;
        // mirror row: about the shoreline (objects standing at the far bank) or about the horizon if no bank
        const mirror = shoreRow > 0 && shoreRow > hz + 0.5 ? 2 * shoreRow - r - 1 : Math.round(2 * hz - r - 1);
        const sxm = Math.round(c + w * amp * 1.8), sym = Math.round(mirror + w * amp * (1 + streak * 2.5) + (ihash(c, r, Math.floor(ph * 40 + ihash(c, r, 9)) % 40) - 0.5) * streak * 2);
        let R = body[0] * (s.amb[0] * 2 + 0.05), G = body[1] * (s.amb[1] * 2 + 0.05), B = body[2] * (s.amb[2] * 2 + 0.05);
        let glyph = 0, gR = 0, gG = 0, gB = 0;
        if (sxm >= 0 && sxm < cols && sym >= 0 && sym < rows) {
          const m = sym * cols + sxm;
          const mj = m * 3;
          if (z[m] < FAR && gl[m]) {
            glyph = FLIP[gl[m]];
            gR = ink[mj] * fres; gG = ink[mj + 1] * fres; gB = ink[mj + 2] * fres;
          }
          // reflected background light (wash already written there, or the sky in the mirrored direction)
          if (z[m] < FAR || wash[mj] + wash[mj + 1] + wash[mj + 2] > 0) {
            R += (wash[mj] / wk) * fres; G += (wash[mj + 1] / wk) * fres; B += (wash[mj + 2] / wk) * fres;
          } else {
            skyColor(s, cam.dx / l, -cam.dy / l, cam.dz / l, this.col);
            R += this.col[0] * fres; G += this.col[1] * fres; B += this.col[2] * fres;
          }
        } else {
          skyColor(s, cam.dx / l, -cam.dy / l, cam.dz / l, this.col);
          R += this.col[0] * fres; G += this.col[1] * fres; B += this.col[2] * fres;
        }
        // glitter path of the sun or moon: reflected ray close to the light direction, broken by the ripples
        let gl2 = 0;
        if (sunUp > 0.05 && glit > 0 && o.glitterPath) {
          // the band: the reflected ray's bearing close to the light's bearing, wider far away; broken by crests
          const rdx = cam.dx / l, rdz = cam.dz / l, hl = Math.hypot(rdx, rdz) || 1, sl = Math.hypot(sun[0], sun[2]) || 1;
          const cb = (rdx * sun[0] + rdz * sun[2]) / (hl * sl);
          const width = 0.003 + 0.013 * graze * graze;
          const off = 1 - cb;
          if (off < width) {
            const crestOn = n2 + w * 0.3 > 0.5 ? 1 : 0;
            gl2 = (1 - off / width) * sunUp * glit * crestOn * 0.75;
          }
        } else if (sunUp > 0.05 && glit > 0) {
          const rdx = cam.dx / l, rdy = -cam.dy / l, rdz = cam.dz / l;
          const al = rdx * sun[0] + rdy * sun[1] + rdz * sun[2] + w * 0.08;
          if (al > 0.985) {
            const k = (al - 0.985) / 0.015;
            gl2 = k * k * sunUp * glit * (n2 > 0.52 ? 1 : 0.25);
          }
        }
        // ripple crests catch a little sky light
        const crest = clamp01((w - 0.12) * 3) * 0.35 * graze;
        z[i] = sd; cv.tag[i] = tag;
        cv.washSet(i, R * (1 + crest), G * (1 + crest), B * (1 + crest));
        if (gl2 > 0.15) {
          const kk = Math.min(1.4, gl2);
          const kc = s.night > 0.5 ? [0.85, 0.88, 1] : s.glow;
          cv.set(i, o.glitterPath ? (gl2 > 0.6 ? GL.eq : gl2 > 0.35 ? GL.tilde : GL.dash) : gl2 > 0.7 ? GL.star : gl2 > 0.35 ? GL.plus : GL.dash, kc[0] * kk, kc[1] * kk, kc[2] * kk);
          cv.washAdd(i, kc[0] * kk * 0.3, kc[1] * kk * 0.3, kc[2] * kk * 0.3);
        } else if (glyph && gR + gG + gB > 0.04) {
          // reflection: the mirrored letter where the surface is calm, a wave letter where it is broken
          const broken = Math.abs(w) * amp > 0.32 ? 1 : 0;
          const lum = 0.3 * gR + 0.55 * gG + 0.15 * gB;
          const g2 = broken ? rampGlyph(RAMP.water, Math.min(1, lum * 2.2), ihash(c, r) - 0.5) : glyph;
          cv.set(i, g2, gR + R * 0.25, gG + G * 0.25, gB + B * 0.25);
        } else if (crest > 0.12 && ihash(Math.floor(x * 2), Math.floor(wz), 3) < 0.35) {
          const k = crest * 1.6 + 0.05;
          cv.set(i, crest > 0.22 ? GL.tilde : GL.dash, R * k * 3, G * k * 3, B * k * 3);
        } else {
          cv.set(i, 0, 0, 0, 0);
        }
      }
      this.shore[c] = shoreRow;
    }
  }
}
export { TAU };
