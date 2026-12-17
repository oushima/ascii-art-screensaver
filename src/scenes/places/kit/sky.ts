// Original scene for this project (not derived from any other work).
// Places kit: the sky dome (gradient in the wash, sun and moon discs with halos, stars that twinkle and live
// on a clock, drifting cloud layers on a plane overhead, light shafts) and the atmosphere pass (aerial
// perspective and drifting mist over everything already drawn). Sky cells are only those left empty.
import { Canvas, FAR, GL, RAMP, rampGlyph, thinGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod, skyColor } from './tod.js';
import { TAU, clamp01, fbmP, ihash, noiseP, rng } from './core.js';

export interface SkyOptions {
  /** Stars per 1000 sky cells at full visibility (default 9). */
  starDensity?: number;
  /** Cloud layers: altitude (m above the eye), scale (m per noise unit), coverage 0..1, drift cycles per loop. */
  clouds?: { alt: number; scale: number; cover: number; drift: number; glyphs?: boolean; gain?: number }[];
  /** Size of the moon disc in degrees (default 2.2: larger than life so it reads as a disc). */
  moonSize?: number;
  /** Draw the sun disc when it is up (default true). */
  sun?: boolean;
  seed?: number;
}

const CLOUD_G = RAMP.cloud;
const FAR_ = FAR;

export class Sky {
  private stars: Float32Array; // az, el, magnitude, phase
  private nStars: number;
  private o: Required<Omit<SkyOptions, 'seed'>>;
  private col = [0, 0, 0];
  /** Screen position of the sun or moon after draw() (for rays, glints); vis 0 when off screen. */
  lightX = 0; lightY = 0; lightVis = 0;

  constructor(private L: number, o: SkyOptions = {}) {
    this.o = { starDensity: o.starDensity ?? 9, clouds: o.clouds ?? [], moonSize: o.moonSize ?? 2.2, sun: o.sun ?? true };
    const r = rng((o.seed ?? 1) * 7919 + 13);
    this.nStars = 2400;
    this.stars = new Float32Array(this.nStars * 4);
    for (let i = 0; i < this.nStars; i++) {
      this.stars[i * 4] = r() * TAU;
      this.stars[i * 4 + 1] = Math.asin(r() * 0.97 + 0.015);
      this.stars[i * 4 + 2] = Math.pow(r(), 3);
      this.stars[i * 4 + 3] = r();
    }
  }

  /** Fill every empty cell: gradient + clouds into the wash (and sparse cloud glyphs), then stars, moon, sun. */
  draw(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    const { cols, rows } = cv;
    const col = this.col;
    const clouds = this.o.clouds;
    const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
    const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
    for (let r = 0; r < rows; r++) {
      const Y = RY[r];
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (Z[i] < FAR_) continue;
        const a = CA[c], b = CB[c];
        const x0 = rx * a + ux * Y + fx * b, y0 = ry * a + uy * Y + fy * b, z0 = rz * a + uz * Y + fz * b;
        const il = 1 / Math.sqrt(x0 * x0 + y0 * y0 + z0 * z0);
        const dx = x0 * il, dy = y0 * il, dz = z0 * il;
        skyColor(s, dx, dy, dz, col);
        let R = col[0], G = col[1], B = col[2];
        // tiny ordered dither against 8-bit banding of a dim gradient
        const dth = (ihash(c, r, 77) - 0.5) * 0.006;
        R += dth; G += dth; B += dth;
        let glyph = 0, gk = 0, gh = 0;
        for (let k = 0; k < clouds.length && dy > 0.02; k++) {
          const cl = clouds[k];
          const d = cl.alt / dy;
          const px = (cam.ex + dx * d) / cl.scale, pz = (cam.ez + dz * d) / cl.scale;
          const P = 64;
          const v = fbmP(px + (P * cl.drift * tt) / this.L, pz, P);
          const dens = clamp01((v - (1 - cl.cover)) * 3.2) * clamp01(dy * 6) * (cl.gain ?? 1);
          if (dens <= 0) continue;
          const lit = 0.55 + 0.45 * noiseP(px * 2.3 + 5, pz * 2.3, 128);
          R += (s.clouds[0] * lit - R) * dens * 0.75; G += (s.clouds[1] * lit - G) * dens * 0.75; B += (s.clouds[2] * lit - B) * dens * 0.75;
          if ((cl.glyphs ?? true) && dens > gk) { gk = dens; gh = ihash(Math.floor(px * 40), Math.floor(pz * 40), k); glyph = rampGlyph(CLOUD_G, dens * 0.9, gh - 0.5); }
        }
        cv.washSet(i, R, G, B);
        // sparse letters only on the denser cloud, so clouds stay soft light rather than blocks of text
        if (glyph && gk > 0.4 && gh < 0.25 + 0.5 * gk) {
          const k = 0.3 + 0.5 * gk;
          cv.set(i, glyph, s.clouds[0] * k * 0.55, s.clouds[1] * k * 0.55, s.clouds[2] * k * 0.55);
        }
      }
    }
    this.drawStars(cv, cam, s, tt);
    this.drawDiscs(cv, cam, s, tt);
  }

  private drawStars(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    if (s.stars < 0.02) return;
    const { cols, rows } = cv;
    const want = Math.min(this.nStars, Math.round((cols * rows * this.o.starDensity) / 1000 / Math.max(0.3, cam.vfov) * 0.9));
    const L = this.L;
    for (let k = 0; k < want; k++) {
      const az = this.stars[k * 4], el = this.stars[k * 4 + 1], mag = this.stars[k * 4 + 2], ph = this.stars[k * 4 + 3];
      // each star lives a few times per loop (fades in, shines, fades out), so nothing stays lit for long
      const lives = 3 + (k % 3);
      const u = (tt * lives) / L + ph;
      const env = Math.sin(Math.PI * (u - Math.floor(u)));
      if (env < 0.15) continue;
      const ce = Math.cos(el);
      if (!cam.project(cam.ex + Math.sin(az) * ce * 1e5, cam.ey + Math.sin(el) * 1e5, cam.ez + Math.cos(az) * ce * 1e5)) continue;
      const c = Math.floor(cam.sx), r = Math.floor(cam.sy);
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const i = r * cols + c;
      if (cv.z[i] < FAR || cv.g.glyph[i] !== 0) continue;
      const tw = 0.6 + 0.4 * Math.sin((TAU * (7 + (k % 5)) * tt) / L + ph * 30);
      const b = (0.18 + 0.75 * mag) * tw * env * s.stars;
      if (b < 0.05) continue;
      const g = mag > 0.7 && tw > 0.8 ? GL.plus : mag > 0.92 ? GL.star : GL.dot;
      cv.set(i, g, b * 0.85, b * 0.9, b);
    }
  }

  private drawDiscs(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    this.lightVis = 0;
    // moon
    if (s.moon > 0.02) {
      const md = s.moonDir;
      if (cam.project(cam.ex + md[0] * 1e5, cam.ey + md[1] * 1e5, cam.ez + md[2] * 1e5)) {
        const R = (this.o.moonSize * Math.PI) / 360 * cam.f / 12; // radius in columns
        const cx = cam.sx, cy = cam.sy;
        this.lightX = cx; this.lightY = cy; this.lightVis = s.moon * s.night;
        const a = s.moon;
        cv.washGlow(cx, cy, R * 7, 0.07 * a, 0.08 * a, 0.11 * a, true);
        cv.washGlow(cx, cy, R * 2.2, 0.12 * a, 0.13 * a, 0.15 * a, true);
        const ry = R / 1.5;
        for (let r = Math.floor(cy - ry - 1); r <= cy + ry + 1; r++) for (let c = Math.floor(cx - R - 1); c <= cx + R + 1; c++) {
          if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
          const i = r * cv.cols + c;
          if (cv.z[i] < FAR) continue;
          const dx = (c + 0.5 - cx) / R, dy = (r + 0.5 - cy) / ry, q = dx * dx + dy * dy;
          if (q > 1) continue;
          // maria: dim patches fixed to the disc; a slow shimmer keeps the cells alive
          const mare = ihash(Math.floor((dx + 1) * 3), Math.floor((dy + 1) * 3), 5) > 0.62 ? 0.72 : 1;
          const sh = 0.92 + 0.08 * Math.sin((TAU * 9 * tt) / this.L + c * 0.9 + r * 1.3);
          const b = a * mare * sh * (1 - 0.25 * q);
          cv.set(i, q > 0.6 ? GL.O : mare < 1 ? GL.zero : GL.at, 0.95 * b, 0.93 * b, 0.82 * b);
          cv.washAdd(i, 0.25 * b, 0.25 * b, 0.22 * b);
        }
      }
    }
    // sun
    if (this.o.sun && s.sunElev > -3 && s.night < 0.9) {
      const sd = s.sun;
      if (cam.project(cam.ex + sd[0] * 1e5, cam.ey + sd[1] * 1e5, cam.ez + sd[2] * 1e5)) {
        const cx = cam.sx, cy = cam.sy;
        const v = 1 - s.night;
        this.lightX = cx; this.lightY = cy; this.lightVis = Math.max(this.lightVis, v);
        const R = (2.4 * Math.PI) / 360 * cam.f / 12;
        cv.washGlow(cx, cy, R * 9, s.glow[0] * 0.35 * v, s.glow[1] * 0.35 * v, s.glow[2] * 0.35 * v, true);
        const ry = R / 1.5;
        for (let r = Math.floor(cy - ry - 1); r <= cy + ry + 1; r++) for (let c = Math.floor(cx - R - 1); c <= cx + R + 1; c++) {
          if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
          const i = r * cv.cols + c;
          if (cv.z[i] < FAR) continue;
          const dx = (c + 0.5 - cx) / R, dy = (r + 0.5 - cy) / ry, q = dx * dx + dy * dy;
          if (q > 1) continue;
          const sh = 0.9 + 0.1 * Math.sin((TAU * 11 * tt) / this.L + c * 1.7 + r);
          cv.set(i, q < 0.4 ? GL.at : GL.O, 1 * v * sh, 0.78 * v * sh, 0.45 * v * sh);
          cv.washAdd(i, 0.5 * v, 0.3 * v, 0.12 * v);
        }
      }
    }
  }
}

export interface AtmosOptions {
  /** Multiplies the mood's fog density (default 1). */
  density?: number;
  /** Fog thins with height: e-folding height in metres above `base` (default 120). */
  height?: number;
  base?: number;
  /** Drifting mist: 0..1 strength of a noise veil added to the fog (default 0). */
  mist?: number;
  /** Mist noise scale (m) and drift (noise periods per loop, integer keeps the loop). */
  mistScale?: number;
  mistDrift?: number;
  /** Mist band: only between these heights (m). */
  mistLo?: number; mistHi?: number;
  /** How much far glyphs thin out (aerial perspective), default 1. */
  thin?: number;
  /** Write mist glyphs into empty or faint cells (default true). */
  mistGlyphs?: boolean;
  /** Fog share above which a cell's glyph is dropped and only the wash remains (default 0.9). */
  drop?: number;
}

/**
 * Aerial perspective and mist over everything drawn so far: far cells fade towards the fog colour, lose glyph
 * weight and gain a fog wash; a drifting veil of mist sits in a height band. Run after geometry and sky.
 */
export function atmosphere(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, o: AtmosOptions = {}, doSky = true) {
  const dens = s.fogDensity * (o.density ?? 1);
  const H = o.height ?? 120, base = o.base ?? 0;
  const mist = o.mist ?? 0, ms = o.mistScale ?? 90, md = o.mistDrift ?? 1;
  const lo = o.mistLo ?? base, hi = o.mistHi ?? base + 60;
  const thinK = o.thin ?? 1, mg = o.mistGlyphs ?? true, drop = o.drop ?? 0.8;
  // far things end up the colour of the sky at the horizon (aerial perspective), not darker than it
  const hr = s.horizon[0] * 0.8 + s.fog[0] * 0.2, hg = s.horizon[1] * 0.8 + s.fog[1] * 0.2, hb = s.horizon[2] * 0.8 + s.fog[2] * 0.2;
  const { cols, rows } = cv;
  const ink = cv.g.ink, gl = cv.g.glyph;
  const fr = s.fog[0], fgc = s.fog[1], fb = s.fog[2];
  const P = 32;
  const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  const ym = (lo + hi) * 0.5, bandH = (hi - lo) * 0.5 + 1e-3;
  const y0 = ey - base;
  const eyeDensity = Math.exp(-y0 / H), eyeClampedDensity = y0 < 0 ? 1 : eyeDensity;
  const mistAdvance = (P * md * tt) / L;
  for (let r = 0; r < rows; r++) {
    const Y = RY[r];
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (cv.fogged[i]) continue;
      let d = Z[i];
      const sky = d >= FAR_;
      if (sky && (mist <= 0 || !doSky)) continue;
      cv.fogged[i] = 1;
      const a = CA[c], b = CB[c];
      const rdx = rx * a + ux * Y + fx * b, rdy = ry * a + uy * Y + fy * b, rdz = rz * a + uz * Y + fz * b;
      if (sky) d = 6000;
      // mist veil: noise sampled where the ray crosses the middle of the band (or at the hit if nearer)
      let mv = 0;
      if (mist > 0) {
        let sm = rdy !== 0 ? (ym - ey) / rdy : -1;
        if (!(sm > 0) || sm > d) sm = d;
        const hy = ey + rdy * sm;
        const band = 1 - Math.abs(hy - ym) / bandH;
        if (band > 0) {
          const px = (ex + rdx * sm) / ms, pz = (ez + rdz * sm) / ms;
          const v = fbmP(px + mistAdvance, pz * 1.7, P);
          mv = clamp01((v - 0.38) * 2.2) * band * mist * clamp01(sm / 60);
        }
      }
      if (sky) {
        if (mv > 0) cv.washAdd(i, fr * mv * 0.8, fgc * mv * 0.8, fb * mv * 0.8);
        if (mg && mv > 0.35 && gl[i] === 0 && ihash(c, r, Math.floor((tt / L) * 48 + ihash(c, r, 7)) % 48) < 0.15) cv.set(i, rampGlyph(RAMP.mist, mv * 0.8), fr * mv * 0.9, fgc * mv * 0.9, fb * mv * 0.9);
        continue;
      }
      // Sky only receives the mist veil. Solid cells integrate density between the eye and hit.
      const y1 = y0 + rdy * d;
      const dyy = y1 - y0, span = Math.abs(dyy);
      let avg = eyeDensity;
      if (span >= 1) {
        const hitDensity = Math.exp(-Math.max(0, y1) / H);
        avg = (H * (dyy > 0 ? eyeClampedDensity - hitDensity : hitDensity - eyeClampedDensity)) / span;
      }
      const extinction = 1 - Math.exp(-dens * d * Math.min(1, avg));
      const f = clamp01(extinction + mv * (1 - extinction));
      if (f <= 0.01) continue;
      const j = i * 3;
      const k = 1 - f;
      ink[j] = ink[j] * k + fr * f * 0.6; ink[j + 1] = ink[j + 1] * k + fgc * f * 0.6; ink[j + 2] = ink[j + 2] * k + fb * f * 0.6;
      if (gl[i] && thinK > 0) gl[i] = f > drop ? 0 : thinGlyph(gl[i], f * f * thinK);
      cv.washMix(i, hr, hg, hb, f * 0.9);
    }
  }
}

/**
 * Light shafts from a screen point (the sun or the moon): angular streaks in the wash over empty or hazy cells,
 * turning slowly (integer turns per loop keep the loop). strength ~0.1..0.3.
 */
export function rays(cv: Canvas, sx: number, sy: number, tt: number, L: number, strength: number, col: number[], reach = 60) {
  if (strength <= 0) return;
  const { cols, rows } = cv;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const dx = (c + 0.5 - sx) * 0.66, dy = r + 0.5 - sy;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > reach * 2.2 || d < 1) continue;
    const a = Math.atan2(dy, dx);
    // the shafts turn: 48 lattice units per turn and 2 turns per loop keep the loop
    const v = noiseP((a / TAU) * 48 + 48 + (96 * tt) / L, 3.7, 48);
    const st = Math.max(0, v - 0.45) * 2.2 * Math.exp(-d / reach) * strength;
    if (st < 0.004) continue;
    const i = r * cols + c;
    const occ = cv.z[i] < FAR ? 0.35 : 1;
    cv.washAdd(i, col[0] * st * occ, col[1] * st * occ, col[2] * st * occ);
  }
}
