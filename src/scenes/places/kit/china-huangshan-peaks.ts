// Original scene for this project (not derived from any other work).
// Places kit extension (added by the china-huangshan scene, shared by china-mount-hua and china-mount-tai): the
// pieces a granite-mountain place needs that the kit lacks.
// - CloudSea: a lit, rolling sea of clouds at a level, depth-tested, that peaks rise out of; it laps against
//   the rock (terrain or meshes below a billowing line are covered), letters only on the crests.
// - mistStream: a stream of cloud puffs flowing along a path (clouds pouring over a col, wisps up a gully).
// - FarRidges: layers of far ridge silhouettes rising from the cloud sea, ink-wash style, one per depth.
// - granite(): a granite material with vertical joints and sheeting planes keyed to the face (u, v).
// - rockFace(): a displaced grid of quads (a sheer wall), spire(): a lumpy fluted column with a domed top.
// - huangPine(): a Huangshan pine (Pinus hwangshanensis): a twisting trunk from a crack, level branches with
//   flat, layered needle pads, one long reaching arm (the welcoming pine) when asked.
// Every function is a pure function of loop time; nothing keeps state between frames.
import { Canvas, FAR, GL, RAMP, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { Material, Mesh, mat } from './mesh.js';
import { blob, stroke } from './draw.js';
import { wind } from './flora.js';
import { TAU, clamp01, fract, ihash, noiseP } from './core.js';

const fr = fract;
const PUFF = Uint8Array.from([...'.:;o*o@'].map((c) => c.charCodeAt(0) - 32));

// ---- the sea of clouds ------------------------------------------------------------------------------------
export interface CloudSeaOptions {
  /** World height of the cloud top (m). */
  level: number;
  /** Billow height (m): the top undulates by about +-amp. */
  amp?: number;
  /** Billow size (m per noise unit) and drift (whole noise periods per loop, along +x; negative goes -x). */
  scale?: number; drift?: number; drift2?: number;
  /** Brightness multiplier. */
  gain?: number;
  /** Extra moonlight on the cloud at night (rgb) so the darkest frame still reads. */
  moonlit?: number[];
  /** Canvas tag (skip it in outline). */
  tag?: number;
  /** Letter density on the crests (0 = wash only, default 1). */
  letters?: number;
  /** Forward scatter towards the sun (glow on the light's side), default 1. Lower it where a glow path would read as sun glitter on water. */
  scatter?: number;
  /** Swell: the whole sea rises by `swell[0]` m `swell[1]` times per loop (integer), highest at phase swell[2]. */
  swell?: number[];
}

/**
 * A sea of clouds: every cell whose ray reaches the cloud top before anything else becomes cloud (and rock below
 * the billowing line is covered). Draw it after the geometry and before atmosphere(..., false), so it is fogged
 * with the rest; it writes depth, so the sky pass leaves it alone.
 */
export class CloudSea {
  readonly o: Required<CloudSeaOptions>;
  constructor(private L: number, o: CloudSeaOptions) {
    this.o = { amp: 18, scale: 160, drift: 1, drift2: -2, gain: 1, moonlit: [0.16, 0.19, 0.27], tag: 7, letters: 1, scatter: 1, swell: [0, 1, 0], ...o };
  }
  /** The cloud top height at a world point (m). */
  top(x: number, z: number, tt: number): number {
    const o = this.o;
    const u = x / o.scale, w = z / o.scale;
    return this.level(tt) + o.amp * (this.dens(u, w, tt) - 0.5) * 2;
  }
  level(tt: number) {
    const sw = this.o.swell;
    // highest at phase sw[2] (the clouds close in), lowest half a cycle away
    return this.o.level + (sw[0] ? sw[0] * (0.5 + 0.5 * Math.cos(TAU * (sw[1] * tt / this.L - sw[2]))) : 0);
  }
  private dens(u: number, w: number, tt: number) {
    const o = this.o, P = 32;
    const a = noiseP(u + (P * o.drift * tt) / this.L, w, P);
    const b = noiseP(u * 2.3 + 7 + (2 * P * o.drift2 * tt) / this.L, w * 2.3 + 3, 2 * P);
    return 0.62 * a + 0.38 * b;
  }

  draw(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    const o = this.o, { cols, rows } = cv;
    const lev = this.level(tt);
    const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
    const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    if (ey <= lev - o.amp) return;
    const P = 32;
    const sc = 1 / o.scale, d1 = (P * o.drift * tt) / this.L, d2 = (2 * P * o.drift2 * tt) / this.L;
    // light: key from above-side; the moon adds a silver floor at night
    const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
    const kh = Math.hypot(kx, kz) || 1, lx = (kx / kh) * 0.35, lz = (kz / kh) * 0.35;
    const keyUp = Math.max(0.15, ky);
    const g = o.gain;
    const mn = s.night * Math.max(s.moon, 0.4);
    const baseR = (s.clouds[0] * 0.75 + s.amb[0] * 0.6 + o.moonlit[0] * mn) * g;
    const baseG = (s.clouds[1] * 0.75 + s.amb[1] * 0.6 + o.moonlit[1] * mn) * g;
    const baseB = (s.clouds[2] * 0.75 + s.amb[2] * 0.6 + o.moonlit[2] * mn) * g;
    const keyR = s.key[0] * 0.35 * keyUp * g, keyG = s.key[1] * 0.35 * keyUp * g, keyB = s.key[2] * 0.35 * keyUp * g;
    // forward scatter towards the sun (or moon): the cloud glows on the light's side
    const sd = s.night > 0.5 ? s.moonDir : s.sun;
    const sdl = Math.hypot(sd[0], sd[2]) || 1, sdx = sd[0] / sdl, sdz = sd[2] / sdl;
    const sk = (s.night > 0.5 ? 0.25 : 0.7) * g * o.scatter;
    const glR = s.glow[0] * sk, glG = s.glow[1] * sk, glB = s.glow[2] * sk;
    const cpmK = cam.f / 12;
    const letters = o.letters, tag = o.tag, amp2 = o.amp * 2;
    const gl = cv.g.glyph, ink = cv.g.ink;
    // puffy letters for billow tops (no dashes or equals signs: those read as ripples on water)
    const ramp = PUFF;
    for (let r = 0; r < rows; r++) {
      const Y = RY[r];
      for (let c = 0; c < cols; c++) {
        const a = CA[c], b = CB[c];
        const rdy = ry * a + uy * Y + fy * b;
        if (rdy > -1e-4) continue;
        const i = r * cols + c;
        const rdx = rx * a + ux * Y + fx * b, rdz = rz * a + uz * Y + fz * b;
        // where the ray meets the top of the billows (upper bound) and the mean level
        let t = (lev + o.amp - ey) / rdy;
        if (t < 0) t = 0.1;
        const zi = Z[i];
        if (zi < t) continue; // something solid stands in front of even the highest billow
        const tm = (lev - ey) / rdy;
        // sample the billow at the mean-level hit (cheap; good enough at grazing angles)
        let hx = ex + rdx * tm, hz = ez + rdz * tm, depth = tm;
        if (zi < tm) {
          // rock between the billow top and the mean level: covered if it lies below the billow line there
          const yy = ey + rdy * zi;
          hx = ex + rdx * zi; hz = ez + rdz * zi;
          const u0 = hx * sc, w0 = hz * sc;
          const n0 = 0.62 * noiseP(u0 + d1, w0, P) + 0.38 * noiseP(u0 * 2.3 + 7 + d2, w0 * 2.3 + 3, 2 * P);
          if (yy > lev + amp2 * (n0 - 0.5)) continue;
          depth = zi * 0.999;
        }
        const u = hx * sc, w = hz * sc;
        const n = 0.62 * noiseP(u + d1, w, P) + 0.38 * noiseP(u * 2.3 + 7 + d2, w * 2.3 + 3, 2 * P);
        const nl = noiseP(u + lx + d1, w + lz, P);
        const lit = clamp01(0.55 + (n - nl) * 3.2);
        const crest = clamp01((n - 0.32) * 1.6);
        // forward scatter: cosine between the ray's horizontal direction and the light's
        const hl = Math.hypot(rdx, rdz) || 1;
        const cz = (rdx * sdx + rdz * sdz) / hl;
        const sc4 = cz > 0 ? cz * cz * cz * cz : 0;
        const k = 0.45 + 0.55 * crest;
        const R = baseR * k + keyR * lit * crest + glR * sc4 * (0.4 + 0.6 * crest);
        const G = baseG * k + keyG * lit * crest + glG * sc4 * (0.4 + 0.6 * crest);
        const B = baseB * k + keyB * lit * crest + glB * sc4 * (0.4 + 0.6 * crest);
        cv.tone(R, G, B, s.exposure);
        Z[i] = depth; cv.tag[i] = tag;
        cv.washSet(i, cv.tr * 0.85, cv.tg * 0.85, cv.tb * 0.85);
        // letters on the crests only, anchored to the moving cloud (they travel with it)
        const cpm = cpmK / depth;
        // wrap the drifted coordinate to the noise period so the letters do not re-roll at the loop seam
        let ud = (u + d1) % P; if (ud < 0) ud += P;
        const gx = Math.floor(ud * o.scale * cpm * 0.5), gz = Math.floor(w * o.scale * cpm * 0.75);
        const hsh = ihash(gx, gz, 41);
        if (letters > 0 && crest > 0.45 && hsh < (crest - 0.45) * 1.6 * letters) {
          gl[i] = rampGlyph(ramp, cv.tl * 0.8 + 0.2 * lit, hsh * 2 - 0.5);
          const j = i * 3;
          ink[j] = cv.tr * 0.9; ink[j + 1] = cv.tg * 0.9; ink[j + 2] = cv.tb * 0.9;
        } else { gl[i] = 0; const j = i * 3; ink[j] = 0; ink[j + 1] = 0; ink[j + 2] = 0; }
      }
    }
  }
}

/**
 * A stream of cloud puffs flowing along a polyline (pts: x y z), n puffs, `laps` passes per loop (integer),
 * each puff growing from r0 to r1 metres and fading at both ends. Soft wash with sparse letters.
 */
export function mistStream(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, pts: number[][], n: number, laps: number, r0: number, r1: number, gain = 1, seed = 1) {
  const m = pts.length;
  let total = 0;
  for (let i = 0; i + 1 < m; i++) total += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]);
  const mn = s.night * Math.max(s.moon, 0.4);
  const cr = (s.clouds[0] * 0.8 + s.amb[0] + 0.16 * mn) * gain, cg = (s.clouds[1] * 0.8 + s.amb[1] + 0.19 * mn) * gain, cb = (s.clouds[2] * 0.8 + s.amb[2] + 0.27 * mn) * gain;
  for (let k = 0; k < n; k++) {
    const q = fr((laps * tt) / L + k / n + ihash(k, seed) * 0.37 / n);
    let u = q * total, i = 0, seg = 0;
    for (; i + 1 < m; i++) { seg = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]); if (u <= seg || i === m - 2) break; u -= seg; }
    const a = pts[i], b = pts[Math.min(m - 1, i + 1)], f = seg > 0 ? Math.min(1, u / seg) : 0;
    const jx = (ihash(k, seed, 1) - 0.5) * r1 * 1.2, jy = (ihash(k, seed, 2) - 0.5) * r1 * 0.5, jz = (ihash(k, seed, 3) - 0.5) * r1 * 1.2;
    const x = a[0] + (b[0] - a[0]) * f + jx * q, y = a[1] + (b[1] - a[1]) * f + jy * q, z = a[2] + (b[2] - a[2]) * f + jz * q;
    if (!cam.project(x, y, z)) continue;
    const env = Math.sin(Math.PI * q);
    const rad = (r0 + (r1 - r0) * q) * cam.ppm * 1.5;
    if (rad < 0.6) continue;
    const e = env * 0.55;
    const sx = cam.sx, sy = cam.sy, d = cam.sd;
    cv.washGlow(sx, sy, rad, cr * e * 0.55, cg * e * 0.55, cb * e * 0.55);
    // a few letters on the denser middle, anchored to the puff
    const nl = Math.min(14, Math.floor(rad * 0.9));
    for (let j = 0; j < nl; j++) {
      const ang = ihash(j, k, seed + 5) * TAU, rr = Math.sqrt(ihash(j, k, seed + 6)) * rad * 0.7;
      const px = sx + Math.cos(ang) * rr, py = sy + Math.sin(ang) * rr / 1.5;
      const c = Math.floor(px), r = Math.floor(py);
      if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
      const ii = r * cv.cols + c;
      if (cv.z[ii] < d) continue;
      const kk = e * (1 - rr / (rad + 1e-3)) * 1.3;
      cv.tone(cr * kk, cg * kk, cb * kk);
      cv.set(ii, rampGlyph(RAMP.cloud, cv.tl, ihash(j, k, 9) - 0.5), cv.tr, cv.tg, cv.tb);
    }
  }
}

// ---- far ridges: ink-wash layers --------------------------------------------------------------------------
export interface RidgeLayer { dist: number; height: number; rough: number; seed: number; fog: number; jag?: number }
/**
 * Layers of far ridges standing on the cloud sea (or the horizon), as silhouettes by azimuth: each layer a band
 * whose top follows periodic noise around the compass, coloured towards the horizon colour by `fog` (0 near ..
 * 1 gone), with a rim on its crest and sparse letters only on the nearest layers. Cheap: one projection per
 * column per layer. Draw after the terrain and the cloud sea, before the sky.
 */
export class FarRidges {
  constructor(public layers: RidgeLayer[], public base = 0, public tag = 8) {}
  draw(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, rock = [0.3, 0.3, 0.32]) {
    const { cols, rows } = cv;
    const Z = cv.z;
    const hr = s.horizon[0] * 0.85 + s.fog[0] * 0.15, hg = s.horizon[1] * 0.85 + s.fog[1] * 0.15, hb = s.horizon[2] * 0.85 + s.fog[2] * 0.15;
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    for (let li = 0; li < this.layers.length; li++) {
      const Ly = this.layers[li];
      const D = Ly.dist, jag = Ly.jag ?? 1;
      // body colour: lit rock mixed into the horizon colour by the layer's haze
      const lr = rock[0] * (s.amb[0] * 1.6 + s.key[0] * 0.25), lg = rock[1] * (s.amb[1] * 1.6 + s.key[1] * 0.25), lb = rock[2] * (s.amb[2] * 1.6 + s.key[2] * 0.25);
      const f = Ly.fog;
      const R = lr * (1 - f) + hr * f * 0.9, G = lg * (1 - f) + hg * f * 0.9, B = lb * (1 - f) + hb * f * 0.9;
      const rimK = (1 - f) * 0.6;
      for (let c = 0; c < cols; c++) {
        cam.columnDir(c);
        const dx = cam.dx, dz = cam.dz;
        // azimuth of the ridge point as seen from the world origin side (parallax is tiny at these distances)
        const az = Math.atan2(dx, dz);
        const v = az / TAU * 48 + 48;
        const P = 48;
        const n = 0.62 * noiseP(v * Ly.rough, Ly.seed, Math.round(P * Ly.rough)) + 0.3 * noiseP(v * Ly.rough * 3, Ly.seed + 7, Math.round(P * Ly.rough * 3)) + 0.08 * jag * noiseP(v * Ly.rough * 7, Ly.seed + 3, Math.round(P * Ly.rough * 7));
        const h = this.base + Ly.height * Math.pow(Math.max(0, n - 0.18) / 0.82, 1.6);
        if (!cam.project(ex + dx * D, h, ez + dz * D)) continue;
        const top = cam.sy;
        cam.project(ex + dx * D, this.base - 40, ez + dz * D);
        const bot = Math.min(rows - 1, Math.floor(cam.sy));
        const r0 = Math.max(0, Math.floor(top));
        for (let r = r0; r <= bot; r++) {
          const i = r * cols + c;
          if (Z[i] <= D) continue;
          Z[i] = D; cv.tag[i] = this.tag; cv.fogged[i] = 1;
          const edge = r === r0;
          const dk = 0.82 + 0.18 * Math.min(1, (r - top) / 6);
          const er = edge ? s.rim[0] * rimK * 0.5 : 0, eg = edge ? s.rim[1] * rimK * 0.5 : 0, eb = edge ? s.rim[2] * rimK * 0.5 : 0;
          cv.washSet(i, R * dk + er * 0.5, G * dk + eg * 0.5, B * dk + eb * 0.5);
          if (edge && f < 0.75) {
            // the crest line: a slash that follows the ridge, lit by the rim
            cv.set(i, GL.under, R * 1.6 + er, G * 1.6 + eg, B * 1.6 + eb);
          } else if (f < 0.5 && ihash(Math.floor(v * Ly.rough * 60), Math.floor((r - top) * 0.7), li) < 0.06) {
            cv.set(i, GL.colon, R * 1.2, G * 1.2, B * 1.2);
          } else { cv.g.glyph[i] = 0; }
        }
      }
    }
    void tt; void L;
  }
}

// ---- granite --------------------------------------------------------------------------------------------
/**
 * Granite: pale grey with warm or cool tint, vertical joints (cracks) every `joint` metres, sheeting planes every
 * `sheet` metres, dark weather streaks running down. All keyed to the face's u, v (object-anchored).
 */
export function granite(albedo = [0.56, 0.54, 0.5], joint = 3.2, sheet = 7, streak = 0.35): Material {
  return mat(albedo, RAMP.rock, {
    wash: 0.14, dither: 1.2,
    shade: (f) => {
      const cpm = f.cpm;
      const col = Math.floor(f.u / joint);
      const off = (ihash(col, 3) - 0.5) * 0.6;
      const ju = fr(f.u / joint + off * 0.2);
      // weathering streaks: darker vertical bands
      const st = ihash(Math.floor(f.u / 1.7), 11);
      if (st < streak) { const k = 0.72 + 0.2 * st / streak; f.oR *= k; f.oG *= k; f.oB *= k * 1.03; }
      if (joint * cpm >= 2.2) {
        if (ju < 0.07 + 0.05 * ihash(col, Math.floor(f.v / 5))) { f.glyph = f.vGlyph; f.oR *= 0.75; f.oG *= 0.75; f.oB *= 0.8; return; }
      } else if ((Math.floor(f.u * cpm) + Math.floor(ihash(Math.floor(f.v * cpm * 1.5), 7) * 3)) % 4 === 0) { f.glyph = f.vGlyph; return; }
      if (sheet * cpm * 1.5 >= 3 && fr(f.v / sheet + ihash(col, 5) * 0.3) < 0.05) { f.glyph = f.uGlyph; f.oR *= 0.85; f.oG *= 0.85; f.oB *= 0.85; }
    },
  });
}

/**
 * A sheer rock face as a displaced grid: origin o, along-axis U (unit, horizontal), up V (unit), outward normal N
 * (unit, U x V must point out), W x H metres in nu x nv quads, displaced along N by disp(u, v) metres.
 */
export function rockFace(mesh: Mesh, o: number[], U: number[], V: number[], N: number[], W: number, H: number, nu: number, nv: number, disp: (u: number, v: number) => number, m: Material, tag = 0) {
  const P = (i: number, j: number) => {
    const u = (W * i) / nu, v = (H * j) / nv, d = disp(u, v);
    return [o[0] + U[0] * u + V[0] * v + N[0] * d, o[1] + U[1] * u + V[1] * v + N[1] * d, o[2] + U[2] * u + V[2] * v + N[2] * d];
  };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
    const u0 = (W * i) / nu, u1 = (W * (i + 1)) / nu, v0 = (H * j) / nv, v1 = (H * (j + 1)) / nv;
    // counter-clockwise seen from outside (+N): with U x V = N that is b, a, d then b, d, c
    mesh.quad(b, a, d, null, m, tag, [u1, v0, u0, v0, u0, v1]);
    mesh.quad(b, d, c, null, m, tag, [u1, v0, u0, v1, u1, v1]);
  }
}

/**
 * A granite spire: a lumpy fluted column from y0 to y1, radius r0 at the foot to r1 under the dome, `sides`
 * around and `levels` up, a rounded top. Returns nothing; faces go into `mesh`.
 */
export function spire(mesh: Mesh, cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, sides: number, levels: number, seed: number, m: Material,
  { tag = 0, domeScale = 0.9, domeSections = 3 }: { tag?: number; domeScale?: number; domeSections?: number } = {},
) {
  const ring: number[][][] = [];
  // domeK: the rounded crown's height as a share of r1 (0.9 a cap; several times r1 a whole rounded peak)
  const domeH = r1 * domeScale;
  // the crown leans off-centre and the column steps in and out in blocks (joint-bounded slabs), so no two
  // pillars share a silhouette
  const lx = (ihash(seed, 21) - 0.5) * r1 * 0.8, lz = (ihash(seed, 22) - 0.5) * r1 * 0.8;
  for (let j = 0; j <= levels + domeSections; j++) {
    let y: number, r: number, ox = 0, oz = 0;
    if (j <= levels) {
      const q = j / levels; y = y0 + (y1 - domeH - y0) * q;
      r = (r0 + (r1 - r0) * Math.pow(q, 1.6)) * (1 + 0.22 * (ihash(seed, j, 23) - 0.5) * (j > 0 && j < levels ? 1 : 0));
      ox = lx * q * q; oz = lz * q * q;
    } else { const q = (j - levels) / domeSections; const a = q * Math.PI * 0.5; y = y1 - domeH + Math.sin(a) * domeH * (0.7 + 0.5 * ihash(seed, 24)); r = r1 * Math.cos(a) * (1 - 0.25 * q) + 0.02; ox = lx * (1 + q * 0.3); oz = lz; }
    const pts: number[][] = [];
    for (let k = 0; k < sides; k++) {
      const a = (TAU * k) / sides;
      const flute = 1 + 0.24 * (ihash(k, seed) - 0.5) + 0.12 * Math.sin(3 * a + seed) + 0.12 * (ihash(k, j >> 1, seed + 1) - 0.5);
      pts.push([cx + ox + Math.sin(a) * r * flute, y + (j > levels ? (ihash(k, seed, 25) - 0.5) * r1 * 0.3 : (ihash(k, j, seed + 2) - 0.5) * 2), cz + oz + Math.cos(a) * r * flute]);
    }
    ring.push(pts);
  }
  for (let j = 0; j + 1 < ring.length; j++) for (let k = 0; k < sides; k++) {
    const k1 = (k + 1) % sides;
    const a = ring[j][k1], b = ring[j][k], c = ring[j + 1][k], d = ring[j + 1][k1];
    // plan turns like (sin a, cos a): outward faces need the next point first
    const vlen = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
    const ulen = Math.hypot(a[0] - b[0], a[2] - b[2]);
    const u0 = (k1 === 0 ? sides : k1) * ulen, v0 = j * vlen;
    mesh.quad(a, b, c, d, m, tag, [u0, v0, u0 - ulen, v0, u0 - ulen, v0 + vlen]);
  }
  return ring;
}

// ---- the Huangshan pine ------------------------------------------------------------------------------------
export interface PineColors { needle: number[]; needle2: number[]; bark: number[] }
export const HUANG_PINE: PineColors = { needle: [0.1, 0.32, 0.2], needle2: [0.2, 0.42, 0.24], bark: [0.36, 0.28, 0.22] };

/**
 * A Huangshan pine at a root point: trunk height h (m) leaning towards `yaw` (radians, 0 = +z) by `lean`, level
 * branches carrying flat needle pads; `arm` > 0 adds the long reaching lower branch (m) of the welcoming pine
 * towards `armYaw`. `gain` scales the light (rim-lit silhouettes at dawn). LOD follows the screen size.
 */
export function huangPine(cv: Canvas, cam: Camera, s: Tod, tt: number, L: number, x: number, y: number, z: number, h: number, yaw: number, lean: number, seed: number, col: PineColors = HUANG_PINE, arm = 0, armYaw = 0, gain = 1, tag = 6) {
  if (!cam.project(x, y + h * 0.5, z)) return;
  const sizeR = h * cam.ppm;
  if (cam.sx < -sizeR * 3 - 4 || cam.sx > cv.cols + sizeR * 3 + 4 || cam.sy < -sizeR * 2 - 4 || cam.sy > cv.rows + sizeR * 2) return;
  cv.curTag = tag;
  const wk = wind(x, z, tt, L, 0.6);
  const k = (s.amb[0] + s.key[0] * 0.45) * gain * 1.5 + 0.05;
  const br = col.bark[0] * k, bg = col.bark[1] * k * 0.95, bb = col.bark[2] * k * 0.9;
  const sy = Math.sin(yaw), cyw = Math.cos(yaw);
  // the trunk: a crooked line of segments; at large sizes a lit bark blob chain gives it body
  const segs = sizeR > 20 ? 7 : 4;
  let px = x, py = y, pz = z;
  const tr = Math.max(0.12, h * 0.035);
  const trunk: number[] = [];
  for (let i = 1; i <= segs; i++) {
    const q = i / segs;
    const kink = (ihash(seed, i) - 0.5) * h * 0.12;
    const nx = x + sy * lean * h * q * q + cyw * kink * (1 - q), ny = y + h * q * 0.92, nz = z + cyw * lean * h * q * q - sy * kink * (1 - q);
    if (sizeR > 14) {
      const nb = Math.max(2, Math.ceil((h / segs) / (tr * 1.2)));
      for (let b = 0; b < nb; b++) { const f = b / nb; blob(cv, cam, s, px + (nx - px) * f, py + (ny - py) * f, pz + (nz - pz) * f, tr * (1.25 - 0.5 * q), col.bark, RAMP.timber, seed * 31 + i * 7 + b, 1, 0.2, gain * 1.2, 0.06); }
    } else stroke(cv, cam, px, py, pz, nx, ny, nz, br, bg, bb);
    trunk.push(nx, ny, nz);
    px = nx; py = ny; pz = nz;
  }
  const pad = (ax: number, ay: number, az: number, r: number, id: number) => {
    const sw = wk * h * 0.25;
    const sq = 0.3 + 0.08 * ihash(id, 2);
    blob(cv, cam, s, ax + sw, ay - r * 0.05, az, r, col.needle, RAMP.foliage, id, sq, 0.55, gain * 0.85, 0.08);
    // the lit upper skin of the pad (needles catch the key light from above)
    blob(cv, cam, s, ax + sw, ay + r * sq * 0.35, az, r * 0.82, col.needle2, RAMP.foliage, id + 1, sq * 0.6, 0.6, gain * 1.15, 0.1);
  };
  // level branches from the upper trunk with pads, alternate sides, the top pad widest (flat crown)
  const tiers = 3 + (seed % 2);
  for (let t = 0; t < tiers; t++) {
    const q = 0.5 + (0.5 * t) / (tiers - 1 || 1) * 0.95;
    const ti = Math.min(segs - 1, Math.floor(q * segs)) * 3;
    const bx = trunk[ti], by = trunk[ti + 1], bz = trunk[ti + 2];
    const side = (ihash(seed, t, 7) < 0.5 ? -1 : 1);
    const a = yaw + side * (0.9 + 0.9 * ihash(seed, t, 3));
    const len = h * (0.22 + 0.18 * ihash(seed, t, 4)) * (t === tiers - 1 ? 1.3 : 1);
    const ex = bx + Math.sin(a) * len, ey = by + h * 0.03, ez = bz + Math.cos(a) * len;
    stroke(cv, cam, bx, by, bz, ex, ey, ez, br, bg, bb);
    const r = h * (t === tiers - 1 ? 0.26 : 0.17) * (0.85 + 0.3 * ihash(seed, t, 5));
    pad(ex, ey + r * 0.1, ez, r, seed * 97 + t * 13);
    if (sizeR > 10) pad((bx + ex) * 0.5, ey + r * 0.05, (bz + ez) * 0.5, r * 0.7, seed * 97 + t * 13 + 5);
  }
  if (arm > 0) {
    // the welcoming arm: leaves the trunk low, runs out nearly level, dips, lifts its tip; pads along it
    const ti = Math.max(0, Math.floor(segs * 0.35)) * 3;
    let ax = trunk[ti], ay = trunk[ti + 1] - h * 0.08, az = trunk[ti + 2];
    const sa = Math.sin(armYaw), ca = Math.cos(armYaw);
    const n = 8;
    for (let i = 1; i <= n; i++) {
      const q = i / n;
      const sw = wk * arm * 0.15 * q * q;
      const nx = trunk[ti] + sa * arm * q + sw, ny = trunk[ti + 1] - h * 0.08 - h * 0.12 * Math.sin(q * 2.6) + h * 0.1 * q * q, nz = trunk[ti + 2] + ca * arm * q;
      if (sizeR > 14) {
        const rr = tr * (0.85 - 0.5 * q);
        const nb = Math.max(2, Math.ceil(Math.hypot(nx - ax, ny - ay, nz - az) / (rr * 1.3)));
        for (let b = 0; b < nb; b++) { const f = b / nb; blob(cv, cam, s, ax + (nx - ax) * f, ay + (ny - ay) * f, az + (nz - az) * f, rr, col.bark, RAMP.timber, seed * 53 + i * 5 + b, 1, 0.2, gain * 1.2, 0.06); }
      } else stroke(cv, cam, ax, ay, az, nx, ny, nz, br, bg, bb);
      if (i >= 3 && (i & 1) === 1) pad(nx + ca * 0.4, ny + h * 0.05, nz - sa * 0.4, h * (0.14 + 0.06 * q), seed * 71 + i);
      ax = nx; ay = ny; az = nz;
    }
    pad(ax, ay + h * 0.06, az, h * 0.2, seed * 71 + 99);
  }
}

/**
 * Shadow thinning: cells of the given tags whose ink is darker than `minInk` (brightest channel) lose their
 * letter and keep only the wash, so deep shade on big rock faces reads as soft dark tone rather than a wall of
 * dim letters (keeps the lit share and the OLED load down). The threshold is per cell, not keyed to the screen.
 */
export function thinShadows(cv: Canvas, minInk: number, tags: number[]) {
  const n = cv.cols * cv.rows, gl = cv.g.glyph, ink = cv.g.ink, tg = cv.tag;
  let mask = 0;
  for (const t of tags) mask |= 1 << t;
  for (let i = 0; i < n; i++) {
    if (!gl[i] || !((mask >> tg[i]) & 1)) continue;
    const j = i * 3, m = ink[j] > ink[j + 1] ? (ink[j] > ink[j + 2] ? ink[j] : ink[j + 2]) : ink[j + 1] > ink[j + 2] ? ink[j + 1] : ink[j + 2];
    if (m < minInk) { gl[i] = 0; ink[j] = 0; ink[j + 1] = 0; ink[j + 2] = 0; }
  }
}

/** Unused-import guard for builds that tree-shake (FAR is part of the canvas contract we rely on). */
export const CLOUD_FAR = FAR;
