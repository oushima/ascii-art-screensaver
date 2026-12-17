// Original scene for this project (not derived from any other work).
//
// Places kit addition (c04): a sea of clouds seen from a summit (Emei, Huangshan, Lushan, Tai Shan) and the
// Buddha's Glory (the optical glory: a small rainbow ring around the viewer's own shadow on the cloud tops,
// opposite the sun).
//
// cloudSea(cv, cam, s, tt, L, o) fills every cell whose ray reaches the cloud top plane (o.y) nearer than
// what is already drawn: billows from periodic noise drifting a whole number of periods per loop, lit from
// the key light by their slope (fake relief), aerial fade to the horizon colour, sparse cloud letters on the
// lit crests only (so the sea stays soft light in the wash, not a wall of text), and it marks the cells it
// fogged itself. Peaks drawn earlier that stand above the plane stay in front (depth test). Call it after
// terrain and meshes, before the sky.
//
// glory(cv, cam, s, tt, L, strength, tag) draws the glory on cloud-sea cells only: a bright aureole with a
// dark human-shaped shadow at its centre and a ring red outside and blue inside, centred on the antisolar
// point (where the viewer's shadow falls); it shimmers and fades with `strength` (0..1, scene decides: low
// sun behind the viewer). Call it AFTER sky.draw: it also lights the open sky just above the cloud tops.
import { Canvas, FAR, GL, RAMP, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { TAU, clamp01, fbmP, ihash, noiseP } from './core.js';

export interface CloudSeaOptions {
  /** Height of the cloud tops (m, world y). */
  y: number;
  /** Billow scale (m per noise unit) and drift (noise periods per loop, integer). */
  scale?: number; drift?: number;
  /** Distance over which the sea fades into the horizon colour (m). */
  fade?: number;
  /** Cloud albedo (default soft white) and letter density 0..1. */
  albedo?: number[]; letters?: number;
  /** Canvas tag written (default 7). */
  tag?: number;
  /** Brightness multiplier. */
  gain?: number;
}

const P = 64;

export function cloudSea(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, o: CloudSeaOptions) {
  const { cols, rows } = cv;
  const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  const Y = o.y, sc = 1 / (o.scale ?? 260), dr = o.drift ?? 1, fade = o.fade ?? 9000, tag = o.tag ?? 7;
  const al = o.albedo ?? [0.86, 0.87, 0.9], dens = o.letters ?? 0.55, gain = o.gain ?? 1;
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  const K = s.key, A = s.amb;
  const hr = s.horizon[0] * 0.75 + s.fog[0] * 0.25, hg = s.horizon[1] * 0.75 + s.fog[1] * 0.25, hb = s.horizon[2] * 0.75 + s.fog[2] * 0.25;
  const ph = (P * dr * tt) / L;
  const ink = cv.g.ink, gl = cv.g.glyph;
  const cpmK = cam.f / 12;
  const hk = Math.hypot(kx, kz) || 1;
  const lkx = kx / hk, lkz = kz / hk;
  if (ey <= Y) return;
  for (let r = 0; r < rows; r++) {
    const Yr = RY[r];
    for (let c = 0; c < cols; c++) {
      const a = CA[c], b = CB[c];
      const dy = ry * a + uy * Yr + fy * b;
      if (dy >= -1e-5) continue;
      const d = (Y - ey) / dy;
      const i = r * cols + c;
      if (d <= 0 || d >= Z[i]) continue;
      const dx = rx * a + ux * Yr + fx * b, dz = rz * a + uz * Yr + fz * b;
      const x = ex + dx * d, z = ez + dz * d;
      const px = x * sc + ph, pz = z * sc;
      // billows: two octaves; the slope towards the light shades them (relief without geometry)
      const n0 = fbmP(px, pz, P);
      const e = 0.18;
      const nx = fbmP(px + e, pz, P) - n0, nz = fbmP(px, pz + e, P) - n0;
      const slope = clamp01(0.5 + (nx * lkx + nz * lkz) * -7);
      const crest = clamp01((n0 - 0.32) * 2.4);
      const dif = Math.max(0, ky) * 0.55 + slope * 0.65 * Math.max(0.15, 1 - ky);
      let R = al[0] * (K[0] * dif + A[0] * 1.6) * (0.55 + 0.6 * crest) * gain;
      let G = al[1] * (K[1] * dif + A[1] * 1.6) * (0.55 + 0.6 * crest) * gain;
      let B = al[2] * (K[2] * dif + A[2] * 1.6) * (0.55 + 0.6 * crest) * gain;
      // aerial fade
      const f = 1 - Math.exp(-d / fade);
      R = R * (1 - f) + hr * f; G = G * (1 - f) + hg * f; B = B * (1 - f) + hb * f;
      cv.tone(R, G, B, s.exposure);
      Z[i] = d; cv.tag[i] = tag; cv.fogged[i] = 1;
      const w = 0.55 + 0.25 * crest;
      cv.washSet(i, cv.tr * w, cv.tg * w, cv.tb * w);
      // letters on the lit crests, keyed to the cloud (moves with the drift), fewer towards the horizon
      const cpm = cpmK / d;
      const q = Math.max(0.15, Math.min(1, cpm * 40));
      const kq = Math.max(1, Math.round(P * 9 * q)); // whole letter cells per noise period: periodic in the drift
      const hsh = ihash(Math.floor((px / P - Math.floor(px / P)) * kq), Math.floor(pz * 6 * q), 17 + kq);
      if (crest > 0.25 && hsh < dens * crest * (1 - f * 0.9)) {
        gl[i] = rampGlyph(RAMP.cloud, cv.tl * 0.9 + 0.1, hsh * 2 - 0.5);
        const j = i * 3, k = 0.75;
        ink[j] = cv.tr * k; ink[j + 1] = cv.tg * k; ink[j + 2] = cv.tb * k;
      } else { gl[i] = 0; const j = i * 3; ink[j] = 0; ink[j + 1] = 0; ink[j + 2] = 0; }
    }
  }
}

/** The glory (Buddha's light) on cloud-sea cells: aureole, shadow figure and rainbow ring at the antisolar point. */
/**
 * `toward`: optional unit vector from the light source (default: the sun); the glory centres on the point
 * opposite it. Scenes may pass a light direction of their own (a moon glory, or a light held just above the
 * horizon so the ring sits on the cloud tops over a longer share of the loop).
 */
export function glory(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, strength: number, tag = 7, radiusDeg = 6, toward: number[] | null = null) {
  if (strength <= 0.01) return;
  const sd = toward ?? s.sun;
  if (!cam.project(cam.ex - sd[0] * 1e4, cam.ey - sd[1] * 1e4, cam.ez - sd[2] * 1e4)) return;
  const cx = cam.sx, cy = cam.sy;
  const R = (radiusDeg * Math.PI) / 180 * cam.f / 12; // ring radius in columns
  const { cols, rows } = cv;
  const c0 = Math.max(0, Math.floor(cx - R * 1.5)), c1 = Math.min(cols - 1, Math.ceil(cx + R * 1.5));
  const r0 = Math.max(0, Math.floor(cy - R)), r1 = Math.min(rows - 1, Math.ceil(cy + R));
  const ink = cv.g.ink, gl = cv.g.glyph;
  const sh = 0.85 + 0.15 * Math.sin((TAU * 7 * tt) / L);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const i = r * cols + c;
    // on the cloud tops, and on the open sky just above them (the billows and mist that rise there)
    if (cv.tag[i] !== tag && !(cv.z[i] >= FAR && r > cy - R * 0.9)) continue;
    const dx = (c + 0.5 - cx) / R, dy = ((r + 0.5 - cy) * 1.5) / R;
    const q = Math.sqrt(dx * dx + dy * dy);
    if (q > 1.4) continue;
    // a slow shimmer that runs around the ring (keyed to the angle, periodic in the loop)
    const ang = Math.atan2(dy, dx);
    const run = 0.8 + 0.2 * noiseP((ang / TAU) * 16 + 16 + (32 * tt) / L, 2.3, 16);
    let R0 = 0, G0 = 0, B0 = 0;
    // aureole: warm white inside
    if (q < 0.62) { const k = (1 - q / 0.62) * 0.55; R0 += k; G0 += k * 0.93; B0 += k * 0.78; }
    // the ring: blue/violet inside, green, yellow, red outside
    const band = (q - 0.66) / 0.42; // 0..1 across the ring
    if (band > 0 && band < 1) {
      const e = Math.sin(Math.PI * band);
      const h = band; // hue: 0 blue -> 1 red
      R0 += e * (0.25 + 0.95 * h); G0 += e * (0.35 + 0.55 * Math.sin(Math.PI * h)); B0 += e * (0.95 - 0.85 * h);
    }
    const k = strength * sh * run;
    R0 *= k; G0 *= k; B0 *= k;
    cv.washAdd(i, R0 * 0.55, G0 * 0.55, B0 * 0.55);
    const j = i * 3;
    if (band > 0.08 && band < 0.92 && ihash(c - Math.round(cx), r - Math.round(cy), Math.floor((tt * 6) / L + ihash(c, r, 3) * 6) % 6) < 0.6) {
      gl[i] = band < 0.33 ? GL.lpar : band > 0.66 ? GL.rpar : GL.star;
      if (dx > 0) gl[i] = band < 0.33 ? GL.rpar : band > 0.66 ? GL.lpar : GL.star;
      ink[j] = Math.min(1, R0 * 1.3 + ink[j] * 0.3); ink[j + 1] = Math.min(1, G0 * 1.3 + ink[j + 1] * 0.3); ink[j + 2] = Math.min(1, B0 * 1.3 + ink[j + 2] * 0.3);
    } else if (q < 0.62 && gl[i]) {
      ink[j] = Math.min(1, ink[j] + R0 * 0.6); ink[j + 1] = Math.min(1, ink[j + 1] + G0 * 0.6); ink[j + 2] = Math.min(1, ink[j + 2] + B0 * 0.6);
    }
  }
  // the viewer's shadow: a small dark figure (head, shoulders, body) at the centre
  const hR = Math.max(1, R * 0.16);
  for (let r = Math.floor(cy - hR * 0.9); r <= Math.ceil(cy + hR * 1.1); r++) for (let c = Math.floor(cx - hR); c <= Math.ceil(cx + hR); c++) {
    if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
    const i = r * cols + c;
    if (cv.tag[i] !== tag) continue;
    const u = (c + 0.5 - cx) / hR, v = (r + 0.5 - cy) * 1.5 / hR;
    const head = u * u + (v + 0.85) * (v + 0.85) < 0.16;
    const body = v > -0.45 && Math.abs(u) < 0.55 - Math.max(0, -v) * 0.2 + Math.max(0, v) * 0.15 && v < 1.6;
    if (!head && !body) continue;
    const j = i * 3, w = cv.wash;
    const k = 1 - 0.85 * strength;
    w[j] *= k; w[j + 1] *= k; w[j + 2] *= k;
    cv.g.glyph[i] = 0;
  }
}
export { FAR };
