// Original scene for this project (not derived from any other work).
// Places kit addition (from the Jiuzhaigou scene): clear water. The kit's Water is an opaque mirror; mountain
// lakes like Jiuzhaigou's are glass-clear, so the bed (and trunks lying on it) shows through, tinted by depth: red
// is absorbed first, so shallow water over pale travertine reads green-turquoise and deep water saturated blue.
// Draw the bed with drawTerrain WITHOUT a waterLevel (and anything lying on it), then run clearWater before the
// atmosphere: every cell whose point lies below the surface becomes water seen through the surface, with Fresnel
// reflection of what stands above the shore (or the sky), travelling ripples and a sun or moon glitter.
import { Canvas, FAR, GL, RAMP, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod, skyColor } from './tod.js';
import { clamp01, ihash, noiseP } from './core.js';

export interface ClearWaterOptions {
  /** Water surface height at x, z (NaN where there is no water). */
  levelAt: (x: number, z: number) => number;
  /** Absorption per metre of path under water (rgb). */
  absorb: number[];
  /** Colour of the light scattered back by the water body (rgb, times the light). */
  scatter: number[];
  /** Reflectivity multiplier (default 1). */
  reflect?: number;
  /** Ripple pattern size (m) and passes per loop (whole number). */
  scale?: number; speed?: number;
  /** Optional white water 0..1 at a surface point (falls, inflows). */
  foamAt?: (x: number, z: number, tt: number) => number;
  /** Glitter strength of the sun or moon (default 1). */
  glitter?: number;
  tag?: number;
}

const FLIP = new Uint8Array(96);
for (let g = 0; g < 96; g++) FLIP[g] = g;
FLIP[GL.slash] = GL.back; FLIP[GL.back] = GL.slash; FLIP[GL.under] = GL.dash; FLIP[GL.caret] = GL.v; FLIP[GL.v] = GL.caret;
FLIP[GL.quote] = GL.comma; FLIP[GL.comma] = GL.quote; FLIP[GL.dot] = GL.tick;
const WATER = RAMP.water;

export function clearWater(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, o: ClearWaterOptions, sc: number[] = [0, 0, 0]) {
  const { cols, rows } = cv;
  const Z = cv.z, TG = cv.tag, gl = cv.g.glyph, ink = cv.g.ink, wash = cv.wash, wk = cv.washK;
  const CA = cam.colA, CB = cam.colB, RY = cam.rowY;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  const ab = o.absorb, sct = o.scatter, refl = o.reflect ?? 1, tag = o.tag ?? 3;
  const scl = 1 / (o.scale ?? 5), sp = o.speed ?? 3, ph = tt / L, P = 64;
  const glit = o.glitter ?? 1;
  // light reaching into the water: key from above plus the sky
  const kup = Math.max(0.15, s.keyDir[1]);
  // (moonlight is far weaker than its key colour suggests once it is inside water: scale it down at night)
  const kn = kup * (1 - 0.7 * s.night);
  const LR = s.key[0] * kn + s.amb[0] * 1.6, LG = s.key[1] * kn + s.amb[1] * 1.6, LB = s.key[2] * kn + s.amb[2] * 1.6;
  const sun = s.night > 0.5 ? s.moonDir : s.sun;
  const sunUp = s.night > 0.5 ? s.moon : clamp01((s.sunElev + 2) / 6);
  for (let c = 0; c < cols; c++) {
    const a = CA[c], b = CB[c];
    let shore = -1, prev = false;
    for (let r = 0; r < rows; r++) {
      const i = r * cols + c;
      const d = Z[i];
      if (d >= FAR) { prev = false; continue; }
      const Y = RY[r];
      const Dx = rx * a + ux * Y + fx * b, Dy = ry * a + uy * Y + fy * b, Dz = rz * a + uz * Y + fz * b;
      if (Dy >= -1e-5) { prev = false; continue; }
      const py = ey + Dy * d;
      const lvl = o.levelAt(ex + Dx * d, ez + Dz * d);
      if (!(py < lvl) || ey <= lvl) { prev = false; continue; }
      const ts = (lvl - ey) / Dy;
      if (ts >= d || ts <= 0) { prev = false; continue; }
      const sx = ex + Dx * ts, sz = ez + Dz * ts;
      const l2 = o.levelAt(sx, sz);
      if (!(Math.abs(l2 - lvl) < 0.5)) { prev = false; continue; }
      if (!prev) shore = r;
      prev = true;
      const len = Math.sqrt(Dx * Dx + Dy * Dy + Dz * Dz);
      const path = (d - ts) * len;
      // ripples: two travelling fields (whole passes per loop)
      const n1 = noiseP(sx * scl + sp * P * ph, sz * scl * 1.5, P), n2 = noiseP(sx * scl * 2.4 - 2 * sp * P * ph + 17, sz * scl * 3.2, 2 * P);
      const w = (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.5;
      // the body: what lies on the bed, absorbed by the path, plus light scattered in the water
      const aR = Math.exp(-ab[0] * path), aG = Math.exp(-ab[1] * path), aB = Math.exp(-ab[2] * path);
      const j = i * 3;
      // things lying on the bed (trunks) sit nearer the surface than the bed under them and are paler: they keep
      // more of their own light so they read as shapes through the water
      const ob = TG[i] !== 2 && TG[i] !== tag ? 1 : 0;
      const sR = ob ? Math.sqrt(aR) : aR, sG = ob ? Math.sqrt(aG) : aG, sB = ob ? Math.sqrt(aB) : aB, sk = ob ? 0.3 : 1;
      const inR = ink[j] * sR + sct[0] * LR * (1 - aG) * sk, inG = ink[j + 1] * sG + sct[1] * LG * (1 - aG) * sk, inB = ink[j + 2] * sB + sct[2] * LB * (1 - aB) * sk;
      // reflection (Schlick), of the thing standing above the shore in this column, or of the sky
      const cosI = -Dy / len;
      const q = 1 - cosI;
      const fr = Math.min(1, (0.02 + 0.98 * q * q * q * q * q) * refl * (1 + w * 0.6));
      const mr = shore > 0 ? Math.round(2 * shore - r - 1 + w * 1.5) : -1;
      const mc = Math.max(0, Math.min(cols - 1, Math.round(c + w * 1.2)));
      let rR: number, rG: number, rB: number, rg = 0;
      const m = mr >= 0 && mr < rows ? mr * cols + mc : -1;
      if (m >= 0 && Z[m] < FAR && TG[m] !== tag) {
        const mj = m * 3;
        rR = ink[mj]; rG = ink[mj + 1]; rB = ink[mj + 2]; rg = gl[m];
      } else {
        skyColor(s, Dx / len, -Dy / len, Dz / len, sc);
        rR = sc[0] * 1.3; rG = sc[1] * 1.3; rB = sc[2] * 1.3;
      }
      let R = inR * (1 - fr) + rR * fr, G = inG * (1 - fr) + rG * fr, B = inB * (1 - fr) + rB * fr;
      // glyph: the bed's own letter while it shows through, the mirrored letter where the reflection wins
      let g = gl[i];
      const obj = TG[i] !== 2; // something lying on the bed (a trunk) rather than the bed itself
      const under = 0.3 * inR + 0.55 * inG + 0.15 * inB, over = (0.3 * rR + 0.55 * rG + 0.15 * rB) * fr;
      if (rg && over > under * (1 - fr) * 1.1) g = Math.abs(w) > 0.18 ? rampGlyph(WATER, Math.min(1, over * 2), ihash(c, r) - 0.5) : FLIP[rg];
      else if (obj && g && aG > 0.12) { if (g === GL.dash || g === GL.under) g = GL.eq; }
      else {
        // open water: sparse letters keyed to the surface (ripple crests, a soft grain), the colour does the rest
        const lum = 0.3 * R + 0.55 * G + 0.15 * B;
        const hh = ihash(Math.floor(sx * 1.5), Math.floor(sz * 2.5));
        g = lum < 0.05 ? 0 : w > 0.17 ? GL.tilde : w < -0.2 ? GL.dash : hh < 0.2 ? rampGlyph(WATER, Math.min(1, lum * 1.3), hh * 2 - 0.2) : hh < 0.32 ? GL.dot : 0;
      }
      // sun or moon glitter on the ripples
      if (sunUp > 0.05 && glit > 0) {
        const al = (Dx * sun[0] - Dy * sun[1] + Dz * sun[2]) / len + w * 0.07;
        if (al > 0.982) {
          const k = (al - 0.982) / 0.018, gk = k * k * sunUp * glit * (n2 > 0.5 ? 1 : 0.3);
          if (gk > 0.12) { const kc = s.night > 0.5 ? [0.85, 0.88, 1] : s.glow; R += kc[0] * gk; G += kc[1] * gk; B += kc[2] * gk; g = gk > 0.6 ? GL.star : GL.plus; }
        }
      }
      // white water
      if (o.foamAt) {
        const f = o.foamAt(sx, sz, tt) * (0.6 + 0.8 * n2);
        if (f > 0.15) {
          const k = Math.min(1, f) * (0.35 + 0.6 * (LG / 1.6));
          R = R * (1 - k) + 0.9 * k; G = G * (1 - k) + 0.93 * k; B = B * (1 - k) + 0.95 * k;
          g = f > 0.7 ? GL.star : f > 0.4 ? GL.tilde : GL.dash;
        }
      }
      Z[i] = ts; TG[i] = tag;
      gl[i] = g;
      ink[j] = R > 1 ? 1 : R; ink[j + 1] = G > 1 ? 1 : G; ink[j + 2] = B > 1 ? 1 : B;
      const wb = 0.45;
      wash[j] = R * wb * wk; wash[j + 1] = G * wb * wk; wash[j + 2] = B * wb * wk;
    }
  }
}
