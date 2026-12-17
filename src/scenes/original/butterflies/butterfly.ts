// Original scene for this project (not derived from any other work).
// A butterfly: two pairs of thin, patterned wings hinged on a furry body, flapping in bursts with
// glides between them, flying a periodic path and shedding a trail of glitter dust.
import { Raster, G, lineGlyph } from '../../dragon/raster.js';
import { TAU, clamp, ease, glyphId } from '../../kit/math.js';
import { LOOP, W, KEY, MOON, cam, h01, type Rgb } from './common.js';

export interface Species {
  base: Rgb; base2: Rgb; border: Rgb; spot: Rgb; vein: Rgb;
  ventral: Rgb; ventral2: Rgb; vvein: Rgb;
  eyeRing: Rgb; eyeCore: Rgb;
  /** dorsal eyespots */ eyes: number;
  tails: number; irid: number; veinW: number; borderW: number; translucency: number;
  glitter: Rgb; body: Rgb; fur: Rgb;
}

export const SPECIES: Record<string, Species> = {
  // iridescent blue with a black, white-dotted margin; brown below with gold eyespots
  morpho: {
    base: [0.16, 0.5, 1.0], base2: [0.3, 0.95, 1.0], border: [0.03, 0.05, 0.16], spot: [0.92, 0.97, 1.0], vein: [0.1, 0.3, 0.85],
    ventral: [0.5, 0.33, 0.2], ventral2: [0.78, 0.58, 0.34], vvein: [0.26, 0.15, 0.08],
    eyeRing: [1.0, 0.72, 0.2], eyeCore: [0.95, 0.95, 0.88], eyes: 0,
    tails: 0, irid: 1, veinW: 0.012, borderW: 0.16, translucency: 0.35,
    glitter: [0.45, 0.85, 1.0], body: [0.16, 0.13, 0.16], fur: [0.42, 0.46, 0.6],
  },
  // orange with black veins, a black margin and two rows of white dots
  monarch: {
    base: [1.0, 0.52, 0.08], base2: [1.0, 0.72, 0.2], border: [0.07, 0.03, 0.02], spot: [1.0, 0.96, 0.86], vein: [0.1, 0.04, 0.02],
    ventral: [1.0, 0.74, 0.32], ventral2: [1.0, 0.86, 0.5], vvein: [0.12, 0.05, 0.03],
    eyeRing: [1.0, 0.8, 0.3], eyeCore: [1, 1, 1], eyes: 0,
    tails: 0, irid: 0, veinW: 0.016, borderW: 0.13, translucency: 0.6,
    glitter: [1.0, 0.78, 0.35], body: [0.12, 0.06, 0.04], fur: [0.62, 0.5, 0.42],
  },
  // a pale moon swallowtail: silver-cyan, a soft grey margin, gold-rimmed eyespots, long tails
  pale: {
    base: [0.66, 0.88, 1.0], base2: [0.88, 0.98, 1.0], border: [0.18, 0.24, 0.38], spot: [1.0, 1.0, 1.0], vein: [0.3, 0.42, 0.6],
    ventral: [0.78, 0.86, 0.84], ventral2: [0.92, 0.96, 0.9], vvein: [0.45, 0.5, 0.5],
    eyeRing: [1.0, 0.7, 0.25], eyeCore: [0.55, 0.15, 0.4], eyes: 1,
    tails: 1, irid: 0, veinW: 0.01, borderW: 0.1, translucency: 0.9,
    glitter: [0.85, 0.95, 1.0], body: [0.5, 0.55, 0.62], fur: [0.85, 0.9, 1.0],
  },
};

// ---- wing outlines in the wing's own polar coordinates (angle from the outward axis towards the head)
const F0 = -0.42, F1 = 0.55; // forewing angle range
const H0 = -1.75, H1 = -0.1; // hindwing angle range
function foreR(u: number): number {
  const e = ease((u - 0.78) / 0.22);
  return 0.6 + 0.44 * Math.pow(u, 1.35) - 0.12 * e * e + 0.012 * Math.cos(u * 46);
}
function hindR(u: number, tails: number): number {
  const s = Math.sin(Math.PI * u);
  return 0.8 * (0.58 + 0.42 * Math.pow(s, 0.7)) - 0.032 * Math.abs(Math.sin(u * Math.PI * 6.5)) + tails * 0.62 * Math.exp(-(((u - 0.2) / 0.05) ** 2));
}
const FORE_ROOT_B = 0.05, HIND_ROOT_B = -0.03, ROOT_A = 0.03;

const STRIDE = 12; // a, b, dR, dG, dB, dL, vR, vG, vB, vL, flags, iridescent weight
const FL_VEIN = 1, FL_DARK = 2;
const OUT_N = 30;

const GO = glyphId('o');
const GLINT = [G.star, G.plus, glyphId("'"), G.dot];

export interface FlightOpts {
  species: Species; scale: number;
  xc: number; ax: number; yc: number; ay: number; zc: number; az: number;
  kx: number; ky: number; kz: number; // integer harmonics of the path
  ph: number; flaps: number; // flaps per loop (integer)
  facing: number; // how much the back is turned towards the camera, 0..1
  zNear: number; // nearest depth on the path, for the sampling density
  trail: number; // glitter particles
  seed: number;
}

export class Butterfly {
  readonly sp: Species;
  readonly o: FlightOpts;
  private wing: Float32Array[] = [];
  private nWing = [0, 0];
  private outline: Float32Array[] = []; // a, b pairs
  // pose of the frame
  px = 0; py = 0; pz = 0;
  private F = new Float64Array(3); private U = new Float64Array(3); private S = new Float64Array(3);
  private alpha = 0; private flex = 0;
  private tmp = new Float64Array(3);

  constructor(o: FlightOpts, cellWorld: number, camD: number) {
    this.o = o;
    this.sp = o.species;
    // sampling step in wing units: about half a row at the nearest point of the path
    const near = Math.max(0.8, camD + o.zNear) / camD;
    const step = Math.max(0.006, (cellWorld * 0.42 * near) / o.scale);
    for (let w = 0; w < 2; w++) this.buildWing(w, step);
    for (let w = 0; w < 2; w++) {
      const out = new Float32Array((OUT_N + 2) * 2);
      const a0 = w === 0 ? F0 : H0, a1 = w === 0 ? F1 : H1;
      let k = 0;
      for (let i = 0; i <= OUT_N; i++) {
        const u = w === 0 ? 1 - i / OUT_N : i / OUT_N; // forewing from the apex backwards
        const phi = a0 + (a1 - a0) * u;
        const R = (w === 0 ? foreR(u) : hindR(u, this.sp.tails)) * 0.985;
        out[k++] = ROOT_A + Math.cos(phi) * R; out[k++] = (w === 0 ? FORE_ROOT_B : HIND_ROOT_B) + Math.sin(phi) * R;
      }
      this.outline.push(out);
    }
  }

  private buildWing(w: number, step: number) {
    const sp = this.sp;
    const a0 = w === 0 ? F0 : H0, a1 = w === 0 ? F1 : H1;
    const rootB = w === 0 ? FORE_ROOT_B : HIND_ROOT_B;
    const list: number[] = [];
    const bMin = w === 0 ? -0.6 : -1.5, bMax = w === 0 ? 0.62 : 0.05;
    const nVein = w === 0 ? 7 : 6;
    for (let b = bMin; b <= bMax; b += step) for (let a = 0; a <= 1.05; a += step * 0.67) {
      const x = a, y = b;
      const rho = Math.hypot(x, y);
      if (rho < 0.03) continue;
      const phi = Math.atan2(y, x);
      if (phi < a0 || phi > a1) continue;
      const u = (phi - a0) / (a1 - a0);
      const R = w === 0 ? foreR(u) : hindR(u, sp.tails);
      if (rho > R) continue;
      const rn = rho / R;
      // ---- dorsal pattern
      let dr: number, dg: number, db: number, dl: number, flags = 0, ir = 0;
      const mid = 1 - Math.abs(rn - 0.5) * 1.3;
      const gr = clamp(rn * 1.4 - 0.1, 0, 1);
      dr = sp.base[0] * (1 - gr) + sp.base2[0] * gr * 0.85 + sp.base[0] * gr * 0.15;
      dg = sp.base[1] * (1 - gr) + sp.base2[1] * gr * 0.85 + sp.base[1] * gr * 0.15;
      db = sp.base[2] * (1 - gr) + sp.base2[2] * gr * 0.85 + sp.base[2] * gr * 0.15;
      dl = 0.62 + 0.38 * clamp(mid, 0, 1);
      ir = sp.irid;
      // body fur near the root
      if (rn < 0.17) { const k = rn / 0.17; dr *= 0.35 + 0.6 * k; dg *= 0.35 + 0.6 * k; db *= 0.4 + 0.6 * k; dl *= 0.55 + 0.45 * k; }
      // the dark margin: wider at the forewing apex
      let bw = sp.borderW * (1 + 0.25 * Math.sin(u * 31));
      if (w === 0) bw += 0.3 * ease((u - 0.62) / 0.38) * (sp.irid ? 0.8 : 1);
      const inBorder = rn > 1 - bw;
      if (inBorder) {
        dr = sp.border[0]; dg = sp.border[1]; db = sp.border[2]; dl = 0.16; flags |= FL_DARK; ir = 0;
        // white dots in one or two rows inside the margin
        const rows = sp.irid ? 1 : 2;
        for (let q = 0; q < rows; q++) {
          const rc = 1 - bw * (q === 0 ? 0.42 : 0.78);
          const n = (w === 0 ? 9 : 7) + q * 2;
          const du = (u * n + q * 0.5) % 1 - 0.5;
          const d = Math.hypot(du * ((a1 - a0) / n) * rho * 1.0, (rn - rc) * R);
          const rad = 0.028 * (q === 0 ? 1 : 0.75) * (w === 0 && u > 0.6 ? 1.3 : 1);
          if (d < rad) { dr = sp.spot[0]; dg = sp.spot[1]; db = sp.spot[2]; dl = 0.95; flags &= ~FL_DARK; }
        }
      }
      // dorsal eyespots
      if (sp.eyes) {
        const ex = w === 0 ? 0.55 : 0.42, ey = w === 0 ? 0.05 : -0.42, er = w === 0 ? 0.085 : 0.11;
        const d = Math.hypot(x - ex, y - ey) / er;
        if (d < 1) {
          if (d < 0.4) { dr = sp.eyeCore[0]; dg = sp.eyeCore[1]; db = sp.eyeCore[2]; dl = 0.6; }
          else if (d < 0.62) { dr = 0.98; dg = 0.98; db = 0.92; dl = 1.0; }
          else if (d < 0.8) { dr = 0.08; dg = 0.06; db = 0.12; dl = 0.2; }
          else { dr = sp.eyeRing[0]; dg = sp.eyeRing[1]; db = sp.eyeRing[2]; dl = 0.9; }
          flags &= ~FL_DARK; ir = 0;
        }
      }
      // ---- ventral pattern: earthy, banded, with a row of eyespots
      let vr = sp.ventral[0], vg = sp.ventral[1], vb = sp.ventral[2], vl = 0.5;
      const band = 0.5 + 0.5 * Math.sin(rn * 17 + u * 3.1);
      vr = vr * (1 - band * 0.5) + sp.ventral2[0] * band * 0.5; vg = vg * (1 - band * 0.5) + sp.ventral2[1] * band * 0.5; vb = vb * (1 - band * 0.5) + sp.ventral2[2] * band * 0.5;
      vl = 0.4 + 0.25 * band;
      if (rn > 0.92) { vl *= 0.55; }
      {
        const n = w === 0 ? 3 : 4;
        for (let k = 0; k < n; k++) {
          const uu = (k + 0.5) / n, rc = 0.7;
          const ph = a0 + (a1 - a0) * uu;
          const Rk = (w === 0 ? foreR(uu) : hindR(uu, 0)) * rc;
          const ex = Math.cos(ph) * Rk, ey = Math.sin(ph) * Rk;
          const er = w === 0 ? 0.06 : 0.075;
          const d = Math.hypot(x - ex, y - ey) / er;
          if (d < 1) {
            if (d < 0.35) { vr = 0.96; vg = 0.96; vb = 0.9; vl = 0.95; }
            else if (d < 0.65) { vr = 0.06; vg = 0.04; vb = 0.04; vl = 0.2; }
            else { vr = sp.eyeRing[0]; vg = sp.eyeRing[1]; vb = sp.eyeRing[2]; vl = 0.85; }
          }
        }
      }
      // ---- veins: radial lines at a constant width in wing units
      if (rn > 0.14 && rn < 0.97) {
        const vv = u * nVein;
        const f = Math.abs((vv % 1) - 0.5);
        const dist = (0.5 - f) * ((a1 - a0) / nVein) * rho;
        if (dist < sp.veinW * (0.6 + 0.5 * rn)) flags |= FL_VEIN;
      }
      // a cross vein closing the cell in the middle of each wing
      if (Math.abs(rn - 0.45) * R < sp.veinW * 0.8 && u > 0.25 && u < 0.85) flags |= FL_VEIN;
      list.push(x + ROOT_A, y + rootB, dr, dg, db, dl, vr, vg, vb, vl, flags, ir);
    }
    this.wing[w] = Float32Array.from(list);
    this.nWing[w] = list.length / STRIDE;
  }

  /** Position on the flight path at time t (periodic in LOOP). */
  pathAt(t: number, out: Float64Array) {
    const o = this.o;
    out[0] = o.xc + o.ax * Math.sin(o.kx * W * t + o.ph) + o.ax * 0.18 * Math.sin((o.kx + 2) * W * t + o.ph * 1.7);
    out[1] = o.yc + o.ay * Math.sin(o.ky * W * t + o.ph * 2.3 + 1) + o.ay * 0.35 * Math.sin((o.ky + 3) * W * t + o.ph * 0.6);
    out[2] = o.zc + o.az * Math.sin(o.kz * W * t + o.ph * 1.3 + 2);
  }

  /** Flap envelope: 1 while flapping, 0 while gliding. */
  private env(t: number): number {
    const o = this.o;
    const s = Math.sin(3 * W * t + o.ph * 3.1) + 0.6 * Math.sin(7 * W * t + o.ph);
    return ease((s + 0.75) * 1.6);
  }

  pose(t: number) {
    const o = this.o, sc = o.scale, tmp = this.tmp;
    this.pathAt(t + 0.08, tmp);
    const x1 = tmp[0], y1 = tmp[1], z1 = tmp[2];
    this.pathAt(t - 0.08, tmp);
    let fx = x1 - tmp[0], fy = y1 - tmp[1], fz = z1 - tmp[2];
    this.pathAt(t, tmp);
    const phase = TAU * o.flaps * t / LOOP + o.ph * 5;
    const env = this.env(t);
    const f = Math.sin(phase + 0.4 * Math.sin(phase));
    const hero = o.facing >= 0.7;
    // heroes keep the stroke short of folding shut, so the wings stay readable from the front
    this.alpha = hero ? (0.3 + 0.66 * f) * env + 0.12 * (1 - env) : (0.42 + 0.82 * f) * env + 0.14 * (1 - env);
    this.flex = -0.42 * Math.cos(phase + 0.3) * env;
    // the body rises on each down stroke
    this.px = tmp[0]; this.py = tmp[1] + sc * 0.07 * Math.sin(phase - 1.4) * env; this.pz = tmp[2];
    let l: number;
    let ux: number, uy: number, uz: number;
    if (hero) {
      // KEEP: a hero never turns edge-on. Its heading turns in the picture plane (always readable):
      // nose up and to the side it flies, swinging over through straight up quickly (tanh) when the
      // flight reverses, so it dwells at the two three-quarter headings. The back faces the camera
      // with a gentle sideways tilt of at most ~30 degrees. Guard: original-butterflies test
      // "hero stays readable".
      const vmax = o.ax * o.kx * W * 0.16 + 1e-6;
      const k = Math.tanh(fx / (0.3 * vmax));
      const psi = Math.PI / 2 - 0.62 * k + 0.08 * Math.sin(3 * W * t + o.ph);
      fx = Math.cos(psi); fy = Math.sin(psi); fz = 0.16 * Math.sin(2 * W * t + o.ph);
      l = Math.sqrt(fx * fx + fy * fy + fz * fz);
      fx /= l; fy /= l; fz /= l;
      ux = 0.55 * Math.sin(3 * W * t + o.ph * 1.3) - 0.25 * k; uy = 0.28 + 0.12 * Math.sin(2 * W * t); uz = -1;
    } else {
      // forward: along the flight, nose up, never straight at the camera
      l = Math.hypot(fx, fy, fz) || 1;
      fx /= l; fy /= l; fz /= l;
      fy += 0.85; fz *= 0.55;
      fx += 0.12 * Math.sin(2 * W * t + o.ph); // a little yaw wobble
      l = Math.hypot(fx, fy, fz) || 1;
      fx /= l; fy /= l; fz /= l;
      // back: turned towards the camera, swinging so the wings are seen from changing angles
      const sw = Math.sin(2 * W * t + o.ph * 1.9) * 0.9 + 0.35 * Math.sin(5 * W * t + o.ph);
      ux = sw * (1.2 - o.facing); uy = 0.35 + 0.3 * Math.sin(3 * W * t + o.ph); uz = -(0.4 + 1.2 * o.facing);
    }
    let d = ux * fx + uy * fy + uz * fz;
    ux -= fx * d; uy -= fy * d; uz -= fz * d;
    l = Math.hypot(ux, uy, uz);
    if (l < 1e-5) { ux = 0; uy = 0; uz = -1; d = uz * fz; ux -= fx * d; uy -= fy * d; uz -= fz * d; l = Math.hypot(ux, uy, uz) || 1; }
    ux /= l; uy /= l; uz /= l;
    const F = this.F, U = this.U, S = this.S;
    F[0] = fx; F[1] = fy; F[2] = fz; U[0] = ux; U[1] = uy; U[2] = uz;
    S[0] = fy * uz - fz * uy; S[1] = fz * ux - fx * uz; S[2] = fx * uy - fy * ux;
  }

  draw(r: Raster, t: number) {
    this.pose(t);
    // far wing first does not matter: the depth test sorts it out
    for (let w = 1; w >= 0; w--) for (let s = -1; s <= 1; s += 2) this.drawWing(r, w, s);
    this.drawBody(r, t);
    if (this.o.trail > 0) this.drawTrail(r, t);
  }

  private drawWing(r: Raster, w: number, side: number) {
    const sp = this.sp, sc = this.o.scale;
    const F = this.F, U = this.U, S = this.S;
    // the wing's outward axis O and its dorsal normal P, both turning with the flap angle
    const ca = Math.cos(this.alpha), sa = Math.sin(this.alpha);
    const Ox = S[0] * side * ca + U[0] * sa, Oy = S[1] * side * ca + U[1] * sa, Oz = S[2] * side * ca + U[2] * sa;
    const Px = U[0] * ca - S[0] * side * sa, Py = U[1] * ca - S[1] * side * sa, Pz = U[2] * ca - S[2] * side * sa;
    const flex = this.flex * (w === 0 ? 1 : 0.8);
    const bx = this.px, by = this.py, bz = this.pz;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    // root on the screen, for the direction of the veins
    r.project(bx, by, bz, cx, cy, cz);
    const rx = r.out[0], ry = r.out[1];
    const arr = this.wing[w], n = this.nWing[w];
    const irid = sp.irid;
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE;
      const a = arr[o], b = arr[o + 1];
      // bend: the outer wing lags the stroke
      const dl = flex * a * a;
      const hx = dl * 0.5;
      const qx = Ox + Px * hx, qy = Oy + Py * hx, qz = Oz + Pz * hx;
      const x = bx + (qx * a + F[0] * b) * sc, y = by + (qy * a + F[1] * b) * sc, z = bz + (qz * a + F[2] * b) * sc;
      const sh = r.project(x, y, z, cx, cy, cz);
      if (sh === 0) continue;
      const sxp = r.out[0], syp = r.out[1];
      const ci = Math.floor(sxp / 12), ri = Math.floor(syp / 18);
      if (ci < 0 || ri < 0 || ci >= r.g.cols || ri >= r.g.rows) continue;
      const depth = r.out[2];
      if (depth >= r.z[ri * r.g.cols + ci]) continue;
      // normal after the bend
      let nx = Px - Ox * dl, ny = Py - Oy * dl, nz = Pz - Oz * dl;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
      // which face do we see? the camera looks along +z
      const facing = -nz;
      const dorsal = facing >= 0;
      if (!dorsal) { nx = -nx; ny = -ny; nz = -nz; }
      const af = dorsal ? facing : -facing;
      const kd = nx * KEY[0] + ny * KEY[1] + nz * KEY[2];
      const tm = -(nx * MOON[0] + ny * MOON[1] + nz * MOON[2]); // moon shining through the wing
      const rim = (1 - af) * (1 - af);
      const shade = 0.34 + 0.66 * (kd > 0 ? kd : -kd * 0.3) + (tm > 0 ? tm * sp.translucency * 0.5 : 0) + 0.3 * rim;
      let cr: number, cg: number, cb: number, pl: number;
      if (dorsal) { cr = arr[o + 2]; cg = arr[o + 3]; cb = arr[o + 4]; pl = arr[o + 5]; }
      else { cr = arr[o + 6]; cg = arr[o + 7]; cb = arr[o + 8]; pl = arr[o + 9]; }
      const flags = arr[o + 10];
      if (dorsal && irid > 0 && arr[o + 11] > 0) {
        // structural colour: violet face-on, cyan and brighter at a grazing angle
        const gl = 1 - af;
        cr = cr * (1 - gl) + 0.15 * gl + 0.18 * (1 - gl) * kd; cg = cg * (1 - gl * 0.2) + 0.5 * gl; cb = 1.0;
        pl = pl + 0.3 * gl * gl + 0.25 * Math.max(0, kd) * Math.max(0, kd);
      }
      let lum = pl * shade;
      // a cool rim from the moon along grazing angles
      cr += 0.35 * rim * 0.7; cg += 0.4 * rim * 0.8; cb += 0.5 * rim;
      if (flags & FL_VEIN && lum > 0.05) {
        const gl = lineGlyph(sxp - rx, syp - ry);
        const k = 0.3 + 0.7 * shade;
        const vc = dorsal ? sp.vein : sp.vvein;
        r.put(sxp, syp, depth, gl, vc[0] * k + 0.08 * rim, vc[1] * k + 0.1 * rim, vc[2] * k + 0.14 * rim);
        continue;
      }
      if (flags & FL_DARK) lum = Math.min(lum, 0.2);
      if (lum > 1) lum = 1;
      r.splat(x, y, z, lum, cr, cg, cb, cx, cy, cz);
    }
    // outline: a rim of line letters, lit by the moon behind
    const out = this.outline[w];
    let px0 = 0, py0 = 0, pz0 = 0;
    const facing = -(Pz);
    const af = Math.abs(facing);
    const kd = Math.abs(Px * KEY[0] + Py * KEY[1] + Pz * KEY[2]);
    const lit = 0.3 + 0.5 * (1 - af) + 0.35 * kd;
    const er = clamp(sp.base2[0] * 0.4 + 0.55, 0, 1) * lit, eg = clamp(sp.base2[1] * 0.3 + 0.6, 0, 1) * lit, eb = clamp(sp.base2[2] * 0.25 + 0.72, 0, 1) * lit;
    const m = out.length / 2;
    for (let i = 0; i < m; i++) {
      const a = out[i * 2], b = out[i * 2 + 1];
      const dl = flex * a * a, hx = dl * 0.5;
      const qx = Ox + Px * hx, qy = Oy + Py * hx, qz = Oz + Pz * hx;
      const x = bx + (qx * a + F[0] * b) * sc, y = by + (qy * a + F[1] * b) * sc, z = bz + (qz * a + F[2] * b) * sc;
      if (i > 0) r.stroke(px0, py0, pz0, x, y, z, er, eg, eb, cx, cy, cz);
      px0 = x; py0 = y; pz0 = z;
    }
  }

  private drawBody(r: Raster, t: number) {
    const sp = this.sp, sc = this.o.scale;
    const F = this.F, U = this.U, S = this.S;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const cw = this.cwStep(r);
    // thorax, abdomen and head as one tapered body of rings
    const b0 = -0.58, b1 = 0.2;
    const n = Math.max(6, Math.ceil(((b1 - b0) * sc) / cw));
    for (let i = 0; i <= n; i++) {
      const b = b0 + (b1 - b0) * (i / n);
      let rad: number;
      if (b > 0.13) rad = 0.045 * Math.sqrt(Math.max(0, 1 - ((b - 0.165) / 0.045) ** 2)) + 0.012;
      else if (b > -0.1) rad = 0.06 * Math.sqrt(Math.max(0, 1 - ((b - 0.015) / 0.12) ** 2)) + 0.02;
      else rad = 0.048 * (1 - ((-0.1 - b) / 0.48) ** 1.6) + 0.008;
      rad *= sc;
      const curl = b < -0.1 ? 0.06 * sc * Math.sin(2 * W * t * 3 + b * 4) * ((-0.1 - b) / 0.48) : 0;
      const M = clamp(Math.ceil((TAU * rad) / cw), 5, 24);
      const ox = this.px + F[0] * b * sc + U[0] * curl, oy = this.py + F[1] * b * sc + U[1] * curl, oz = this.pz + F[2] * b * sc + U[2] * curl;
      const furry = b > -0.1 && b < 0.13;
      for (let m = 0; m < M; m++) {
        const th = (m / M) * TAU;
        const c = Math.cos(th), s = Math.sin(th);
        const nx = S[0] * c + U[0] * s, ny = S[1] * c + U[1] * s, nz = S[2] * c + U[2] * s;
        const kd = nx * KEY[0] + ny * KEY[1] + nz * KEY[2];
        const rim = 1 - Math.abs(nz);
        let lum = 0.15 + 0.55 * Math.max(0, kd) + 0.45 * rim * rim * rim;
        const ring = b < -0.1 ? 0.75 + 0.25 * Math.sin(b * sc * 70) : 1;
        lum *= ring;
        const col = furry ? sp.fur : sp.body;
        r.splat(ox + nx * rad, oy + ny * rad, oz + nz * rad, lum, col[0] + 0.25 * rim, col[1] + 0.3 * rim, col[2] + 0.4 * rim, cx, cy, cz);
      }
    }
    // eyes
    for (let s = -1; s <= 1; s += 2) {
      const ex = this.px + (F[0] * 0.18 + S[0] * s * 0.035 + U[0] * 0.02) * sc, ey = this.py + (F[1] * 0.18 + S[1] * s * 0.035 + U[1] * 0.02) * sc, ez = this.pz + (F[2] * 0.18 + S[2] * s * 0.035 + U[2] * 0.02) * sc;
      r.splat(ex, ey, ez - 0.01, 0.75, 0.4, 0.5, 0.65, cx, cy, cz);
    }
    // antennae with clubbed tips, swaying a little
    const ph = 2 * W * t * 4 + this.o.ph;
    for (let s = -1; s <= 1; s += 2) {
      let x0 = this.px + (F[0] * 0.2 + S[0] * s * 0.02) * sc, y0 = this.py + (F[1] * 0.2 + S[1] * s * 0.02) * sc, z0 = this.pz + (F[2] * 0.2 + S[2] * s * 0.02) * sc;
      for (let k = 1; k <= 3; k++) {
        const q = k / 3;
        const fw = 0.2 + 0.42 * q, sd = s * (0.02 + 0.2 * q), up = 0.05 * q + 0.03 * Math.sin(ph + s) * q;
        const x1 = this.px + (F[0] * fw + S[0] * sd + U[0] * up) * sc, y1 = this.py + (F[1] * fw + S[1] * sd + U[1] * up) * sc, z1 = this.pz + (F[2] * fw + S[2] * sd + U[2] * up) * sc;
        r.stroke(x0, y0, z0, x1, y1, z1, sp.fur[0] * 0.7, sp.fur[1] * 0.7, sp.fur[2] * 0.75, cx, cy, cz);
        x0 = x1; y0 = y1; z0 = z1;
      }
      const sh = r.project(x0, y0, z0, cx, cy, cz);
      if (sh) r.put(r.out[0], r.out[1], r.out[2] - 0.03, GO, sp.glitter[0], sp.glitter[1], sp.glitter[2]);
    }
  }

  private cwStep(r: Raster): number {
    // world size of half a row at the butterfly's depth
    const depth = r.camD + this.pz;
    return ((18 * 0.5) / r.scale) * (depth / r.camD);
  }

  private trailPos = new Float64Array(3);
  /** Glitter dust shed along the path: each grain is born at the butterfly, sinks and fades. */
  private drawTrail(r: Raster, t: number) {
    const o = this.o, M = o.trail, sc = o.scale;
    const life = 4, cycles = LOOP / life;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const p = this.trailPos;
    for (let k = 0; k < M; k++) {
      const v = t / life + k / M;
      const cyc = Math.floor(v);
      const u = v - cyc;
      const age = u * life;
      const id = ((cyc % cycles) + cycles) % cycles;
      const h1 = h01(k + o.seed * 131, id), h2 = h01(k * 7 + 3, id + o.seed), h3 = h01(k * 13 + 5, id * 3 + o.seed);
      this.pathAt(t - age, p);
      const x = p[0] + (h1 - 0.5) * sc * 1.4 + 0.12 * Math.sin(age * 2.6 + k) * sc;
      const y = p[1] + (h2 - 0.5) * sc * 0.6 - (0.12 + 0.2 * h3) * age - 0.03 * age * age;
      const z = p[2] + (h3 - 0.5) * sc * 0.5;
      const tw = 0.55 + 0.45 * Math.sin(150 * W * t + k * 2.17);
      const b = (1 - u) * tw * (u < 0.05 ? u * 20 : 1);
      if (b < 0.06) continue;
      const sh = r.project(x, y, z, cx, cy, cz);
      if (sh === 0) continue;
      const gi = b > 0.62 ? GLINT[0] : b > 0.4 ? GLINT[1] : b > 0.2 ? GLINT[2] : GLINT[3];
      const gc = o.species.glitter;
      r.put(r.out[0], r.out[1], r.out[2], gi, gc[0] * b + 0.4 * b * b, gc[1] * b + 0.4 * b * b, gc[2] * b + 0.35 * b * b);
    }
  }
}
