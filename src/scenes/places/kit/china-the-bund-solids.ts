// Original scene for this project (not derived from any other work).
// Places kit addition (added by china-the-bund, also used by china-hongyadong): floodlit masonry facades of
// stone blocks lit from below at night (windows, pilasters, cornices and rustication keyed to object
// coordinates), a hemispherical dome, a square pyramid roof and a clock face. General enough for any
// western-style or modern facade scene (the Bund, Gulangyu, Harbin) and for stacked lit buildings.
import { GL, RAMP, Ramp, rampGlyph } from './canvas.js';
import { Material, Mesh, mat } from './mesh.js';
import { TAU, ihash } from './core.js';

const fr = (x: number) => x - Math.floor(x);

export interface FacadeSpec {
  albedo: number[];
  /** Storey height and window bay width (m). */
  storey: number; bay: number;
  /** Height of the rusticated base (m, 0 = none) and of the top of the building (m above y0). */
  base: number; H: number; y0?: number;
  /** Giant order: pilasters between these heights (m above y0) every `bay` (null = none). */
  giant?: number[] | null;
  /** Cornice heights (m above y0): bright floodlit lines. */
  cornices?: number[];
  /** Floodlight colour (times intensity) and the share of windows lit. */
  flood: number[]; on?: number; win?: number[];
  /** Ramp (stone by default), dither and shimmer (texel re-picks per loop, whole number). */
  ramp?: Ramp; shimmer?: number;
  /** Extra glow at the top edge (roof floodlights), 0..1. */
  crown?: number;
  /** Window sill/head shares of the storey (default 0.3 .. 0.82) and width share (default 0.5). */
  winLo?: number; winHi?: number; winW?: number;
}

/**
 * A stone facade floodlit from below at night (warm uplight falling off with height, a brighter crown at the
 * top), with recessed windows (a few lit), pilasters, rusticated base courses and cornice lines. Every pattern is
 * keyed to the face's u, v and the world height, so it moves with the building (burn-in rule).
 */
export function floodFacade(o: FacadeSpec): Material {
  const ramp = o.ramp ?? RAMP.stone;
  const y0 = o.y0 ?? 0, H = o.H;
  const fl = o.flood, al = o.albedo, on = o.on ?? 0.3, win = o.win ?? [1, 0.78, 0.45];
  const sh = o.shimmer ?? 0;
  const corn = o.cornices ?? [];
  const lo = o.winLo ?? 0.3, hi = o.winHi ?? 0.82, ww = (o.winW ?? 0.5) / 2;
  const crown = o.crown ?? 0.5;
  return mat(al, ramp, {
    wash: 0.16,
    shade: (f, cv) => {
      const h = f.y - y0;
      const lt = f.lights;
      const k = lt * (0.25 + 0.95 * Math.exp(-Math.max(0, h) / (H * 0.32)) + crown * Math.exp(-Math.max(0, H - h) / 2.5));
      let R = f.R + al[0] * fl[0] * k, G = f.G + al[1] * fl[1] * k, B = f.B + al[2] * fl[2] * k;
      const rpm = f.cpm / 1.5; // rows per metre
      // window recess and pilaster tests need the bay resolved on screen
      const bayOk = o.bay * f.cpm >= 2.2, stOk = o.storey * rpm >= 1.6;
      let glyph = -1;
      if (h > o.base + 0.3 && h < H - 1.2) {
        const iu = Math.floor(f.u / o.bay), iv = Math.floor(h / o.storey);
        const a = fr(f.u / o.bay), b = fr(h / o.storey);
        const inWin = b > lo && b < hi && Math.abs(a - 0.5) < ww;
        if (bayOk && stOk) {
          if (o.giant && h > o.giant[0] && h < o.giant[1] && (a < 0.12 || a > 0.94)) { R *= 1.25; G *= 1.25; B *= 1.2; glyph = f.vGlyph; }
          else if (inWin) {
            const lit = lt > 0.1 && ihash(iu, iv, f.face * 13 + 7) < on;
            if (lit) {
              const w = 0.55 + 0.45 * ihash(iv, iu, 5);
              R = R * 0.3 + win[0] * w * lt; G = G * 0.3 + win[1] * w * lt; B = B * 0.3 + win[2] * w * lt;
              glyph = w > 0.8 ? GL.hash : GL.eq;
            } else { R *= 0.28; G *= 0.28; B *= 0.32; glyph = b > (lo + hi) / 2 ? GL.colon : GL.dot; }
          }
        } else if (stOk) {
          // bays too small: storeys read as bands of darker window strips, broken by hashed lit windows
          if (b > lo && b < hi) {
            const uc = Math.floor(f.u * f.cpm);
            if (lt > 0.1 && ihash(uc >> 1, iv, f.face * 13 + 7) < on * 0.7) { R = R * 0.4 + win[0] * 0.6 * lt; G = G * 0.4 + win[1] * 0.6 * lt; B = B * 0.4 + win[2] * 0.6 * lt; glyph = GL.eq; }
            else { R *= 0.5; G *= 0.5; B *= 0.55; }
          }
        }
      }
      // rusticated base: horizontal joints every 0.9 m
      if (glyph < 0 && h < o.base && 0.9 * rpm >= 1.2 && fr(h / 0.9) < 0.16) glyph = GL.under;
      // cornices: the row that holds the cornice height carries a bright line (world-anchored)
      for (let q = 0; q < corn.length; q++) {
        const cy = corn[q];
        if (Math.abs(h - cy) < 0.45 || Math.floor((y0 + cy) * rpm) === Math.floor(f.y * rpm)) { R *= 1.45; G *= 1.4; B *= 1.3; glyph = fr(f.u / 0.8) < 0.5 || f.cpm < 1.3 ? GL.eq : f.uGlyph; break; }
      }
      cv.tone(R, G, B, 1.12);
      f.oR = cv.tr; f.oG = cv.tg; f.oB = cv.tb; f.lum = cv.tl;
      if (glyph < 0) {
        const iu = Math.floor(f.u * 1.7), iv = Math.floor(f.v * 1.3);
        const s = sh ? Math.floor((f.tt * sh) / f.L + ihash(iu, iv, 13)) % sh : 0;
        glyph = rampGlyph(ramp, cv.tl, (ihash(iu, iv, f.seed * 977 + f.face * 31 + s * 7919) - 0.5) * 0.9);
      }
      f.glyph = glyph;
      f.wash = 0.12 + 0.3 * Math.min(1, k * 0.6);
    },
  });
}

/** A hemispherical dome (upper half only): centre of its base circle, radius, `seg` sectors, `rows` rings. */
export function dome(mesh: Mesh, cx: number, cy: number, cz: number, R: number, seg: number, m: Material, rows = 5, squash = 1) {
  const P = (i: number, j: number) => {
    const th = (Math.PI / 2) * (j / rows), ph = (TAU * i) / seg;
    return [cx + R * Math.cos(th) * Math.sin(ph), cy + R * squash * Math.sin(th), cz + R * Math.cos(th) * Math.cos(ph)];
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
    if (j === rows - 1) mesh.quad(b, a, d, null, m);
    else mesh.quad(b, a, d, c, m);
  }
}

/** A square pyramid roof (axis aligned): centre, half size, base and apex heights. */
export function pyramid(mesh: Mesh, cx: number, cz: number, half: number, y0: number, y1: number, m: Material) {
  const a = half;
  const c = [[-a, -a], [a, -a], [a, a], [-a, a]];
  for (let k = 0; k < 4; k++) {
    const p = c[k], q = c[(k + 1) % 4];
    mesh.quad([cx + p[0], y0, cz + p[1]], [cx + q[0], y0, cz + q[1]], [cx, y1, cz], null, m);
  }
}

/**
 * Clock faces on a square clock stage (u across the face, v up from the stage foot): a pale lit dial of radius r
 * centred at (cu, cv), a ring, and two hands (the minute hand turns once per loop, no numerals). Outside the
 * dial it falls back to `base`.
 */
export function clockStage(base: Material, cu: number, cvv: number, r: number, chime: (tt: number) => number): Material {
  const sub = base.shade;
  return {
    ...base,
    shade: (f, cv) => {
      const du = f.u - cu, dv = f.v - cvv;
      const d = Math.sqrt(du * du + dv * dv);
      if (d > r) { if (sub) sub(f, cv); return; }
      const ch = chime(f.tt);
      const k = 0.35 + 0.65 * f.lights + ch * 0.6;
      const small = r * f.cpm < 2.2;
      let R = 0.95 * k, G = 0.9 * k, B = 0.72 * k;
      let g = small ? GL.O : GL.colon;
      if (!small) {
        if (d > r * 0.8) g = GL.o;
        else {
          const a = Math.atan2(du, dv); // 0 = up, clockwise positive
          const m = (TAU * f.tt) / f.L, hA = 1.9;
          const near = (ang: number, len: number) => { let x = a - ang; x -= TAU * Math.round(x / TAU); return Math.abs(x) * d < 0.35 && d < len; };
          if (near(m, r * 0.78) || near(hA, r * 0.5)) { g = GL.hash; R *= 0.25; G *= 0.22; B *= 0.2; }
          else if (d < r * 0.12) g = GL.plus;
        }
      }
      f.glyph = g; f.oR = Math.min(1, R); f.oG = Math.min(1, G); f.oB = Math.min(1, B); f.wash = 0.45;
    },
  };
}

/** Oxidised copper or glazed roofing with vertical seams, floodlit from below at night (a soft own glow). */
export function copperRoof(albedo: number[], glow: number[], seam = 0.9): Material {
  return mat(albedo, RAMP.tile, {
    gloss: 0.3, wash: 0.2,
    shade: (f, cv) => {
      const k = f.lights;
      cv.tone(f.R + glow[0] * k, f.G + glow[1] * k, f.B + glow[2] * k, 1.1);
      f.oR = cv.tr; f.oG = cv.tg; f.oB = cv.tb;
      f.glyph = seam * f.cpm >= 1.6 ? (fr(f.u / seam) < 0.3 ? f.vGlyph : rampGlyph(RAMP.tile, cv.tl, ihash(Math.floor(f.u / seam), Math.floor(f.v), 3) - 0.5)) : rampGlyph(RAMP.tile, cv.tl, ihash(Math.floor(f.u * f.cpm), Math.floor(f.v * f.cpm), 3) - 0.5);
      f.wash = 0.3;
    },
  });
}
