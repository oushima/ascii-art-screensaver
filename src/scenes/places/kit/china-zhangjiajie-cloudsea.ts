// Original scene for this project (not derived from any other work).
// Places kit addition (by china-zhangjiajie, reusable): a sea of cloud seen from above. A horizontal cloud deck
// at `level` metres whose tops are drifting periodic noise: where it is dense it hides everything below it
// (pillar feet, valleys), where it thins it veils them, and through its holes the valley shows. The deck is lit
// by the key light with a cheap slope term (denser towards the light = lit flank), tinted by the sun or moon
// glow near the light's azimuth, and lettered sparsely with cloud glyphs that ride with the drift (keyed to the
// cloud's own coordinates, never to the screen cell). Call it after solid geometry and before the sky.
import { Canvas, FAR, rampGlyph, thinGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { clamp01, fbmP, glyphOf, ihash, smooth } from './core.js';

/** Billow letters, light to heavy: soft specks (no dashes, which read as water; no o, which thins into < >). */
const BILLOW = Uint8Array.from([...".,':;"].map(glyphOf));

export interface CloudSeaOptions {
  /** Height of the deck top (m). */
  level: number;
  /** Metres per noise unit (size of the billows). */
  scale: number;
  /** Coverage 0..1 near the eye; it closes towards 1 with distance (a sea at the horizon). */
  cover: number;
  /** Noise periods the deck drifts per loop (integer). */
  drift: number;
  /** Distances (m) over which the cover closes: [start, end]. */
  close?: number[];
  /** Albedo of the cloud tops. */
  albedo?: number[];
  /** Light multiplier. */
  gain?: number;
  /** Height of the billows (m): the deck top rises and falls with its density, so it has relief. */
  billow?: number;
  /** Share of dense cells that carry a letter (0..1). */
  letters?: number;
  tag?: number;
}

const P = 32;

export function cloudSea(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, o: CloudSeaOptions) {
  const { cols, rows } = cv;
  const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  if (ey <= o.level) return;
  const ink = cv.g.ink, gl = cv.g.glyph, tagA = cv.tag;
  const tag = o.tag ?? 7;
  const isc = 1 / o.scale, drift = (P * o.drift * tt) / L;
  const c0 = o.close?.[0] ?? 500, c1 = o.close?.[1] ?? 2600;
  const al = o.albedo ?? [0.86, 0.87, 0.9];
  const gain = o.gain ?? 1;
  const lettersK = o.letters ?? 0.45;
  const bil = o.billow ?? 0;
  // light: key direction (horizontal part decides which flank of a billow is lit)
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  const kh = Math.hypot(kx, kz) || 1;
  const ox = (kx / kh) * 0.12, oz = (kz / kh) * 0.12;
  const K = s.key, A = s.amb, G = s.glow;
  const sd = s.night > 0.5 ? s.moonDir : s.sun;
  const sh = Math.hypot(sd[0], sd[2]) || 1;
  const sgx = sd[0] / sh, sgz = sd[2] / sh, glowK = s.night > 0.5 ? 0.25 : 0.9;
  const exp = s.exposure;
  const top = ky > 0.05 ? ky : 0.05;
  for (let r = 0; r < rows; r++) {
    const Y = RY[r];
    for (let c = 0; c < cols; c++) {
      const a = CA[c], b = CB[c];
      const dy = ry * a + uy * Y + fy * b;
      if (dy >= -1e-4) continue;
      const i = r * cols + c;
      let t = (o.level + bil * 0.5 - ey) / dy;
      if (t >= Z[i] && Z[i] < FAR) continue;
      const dx = rx * a + ux * Y + fx * b, dz = rz * a + uz * Y + fz * b;
      // one fixed-point step onto the billowed surface (tops at level + bil, troughs at level - bil / 2)
      let qx = (ex + dx * t) * isc + drift, qz = (ez + dz * t) * isc;
      let v = fbmP(qx, qz, P);
      // (far off the relief is below a cell: it fades out, and past 1400 m the second sample is skipped)
      const bk = t < 800 ? bil : t < 1400 ? bil * (1400 - t) / 600 : 0;
      if (bk > 0) {
        t = (o.level + bil * 0.5 + bk * (v - 0.5) * 1.5 - bk * 0.5 - ey) / dy;
        if (t <= 0) continue;
        qx = (ex + dx * t) * isc + drift; qz = (ez + dz * t) * isc;
        v = fbmP(qx, qz, P);
      }
      if (t >= Z[i] && Z[i] < FAR) continue;
      const hd = t * Math.sqrt(dx * dx + dz * dz);
      const cov = o.cover + (1 - o.cover) * 0.75 * smooth(c0, c1, hd);
      const dens = clamp01((v - (1 - cov)) * 3.2);
      if (dens <= 0.02) continue;
      // lit flank: denser towards the light
      const v2 = fbmP(qx + ox, qz + oz, P);
      const shade = clamp01(0.45 + (v2 - v) * 9);
      const lk = 0.15 + 0.85 * shade * shade;
      // glow towards the sun or moon azimuth (strongest far off)
      const hl = Math.sqrt(dx * dx + dz * dz) || 1;
      const cz = (dx * sgx + dz * sgz) / hl;
      const gw = cz > 0 ? cz * cz * cz * glowK * smooth(200, 2500, hd) : 0;
      const thick = 0.75 + 0.25 * dens;
      const R = (al[0] * (K[0] * lk * (0.4 + top) + A[0] * 1.6) * thick + G[0] * gw) * gain;
      const Gc = (al[1] * (K[1] * lk * (0.4 + top) + A[1] * 1.6) * thick + G[1] * gw) * gain;
      const B = (al[2] * (K[2] * lk * (0.4 + top) + A[2] * 1.6) * thick + G[2] * gw) * gain;
      cv.tone(R, Gc, B, exp);
      const tr = cv.tr, tg = cv.tg, tb = cv.tb, tl = cv.tl;
      const op = dens > 0.55 ? 1 : dens / 0.55;
      const j = i * 3;
      // letter grain: finer with distance in powers of two of the cloud's own lattice (about one cell each)
      // (grain in metres: a power of two near hd / 50, so a grain stays about a cell or two wide)
      const gm = hd < 100 ? 2 : hd < 200 ? 4 : hd < 400 ? 8 : hd < 800 ? 16 : hd < 1600 ? 32 : 64;
      // (x wrapped to the noise period so the letters ride the drift and close the loop; P * scale / gm is whole
      // for the power-of-two grains when scale is a multiple of 2)
      const qw = qx - P * Math.floor(qx / P);
      const hs = ihash(Math.floor((qw * o.scale) / gm), Math.floor((qz * o.scale) / (gm * 0.6)), 41 + gm);
      const letter = hs < lettersK * dens * (0.6 + 0.4 * shade) ? rampGlyph(BILLOW, tl * (0.6 + 0.5 * shade), hs * 3 - 0.5) : 0;
      if (op >= 1 || Z[i] >= FAR) {
        Z[i] = t; tagA[i] = tag;
        const k = op;
        gl[i] = letter && op > 0.5 ? letter : 0;
        ink[j] = tr * k; ink[j + 1] = tg * k; ink[j + 2] = tb * k;
        cv.washSet(i, tr * 0.55 * k, tg * 0.55 * k, tb * 0.55 * k);
      } else {
        // a thin veil over whatever is below: mix towards the cloud, letters thinned
        const k = 1 - op;
        ink[j] = ink[j] * k + tr * op; ink[j + 1] = ink[j + 1] * k + tg * op; ink[j + 2] = ink[j + 2] * k + tb * op;
        if (gl[i]) gl[i] = op > 0.6 && letter ? letter : thinGlyph(gl[i], op);
        cv.washMix(i, tr * 0.55, tg * 0.55, tb * 0.55, op);
        if (op > 0.6) { Z[i] = t; tagA[i] = tag; }
      }
    }
  }
}
