// Original scene for this project (not derived from any other work).
// The meadow: rows of grass blades swaying in travelling gusts, glowing flowers on bending stems
// and blinking fireflies. Everything is laid out once from the seed and posed per frame from t.
import { Raster, G, lineGlyph } from '../../dragon/raster.js';
import { TAU, clamp, glyphId, mulberry32 } from '../../kit/math.js';
import { W, KEY, MOON, cam, wind, noise, type Rgb } from './common.js';

export interface MeadowOpts { pitch: number; viewW: number; viewH: number; rows: number; cols: number; camD: number; yG: number; pan: number; seed: number }

const FLOWER_HUES: Rgb[] = [
  [1.0, 0.34, 0.72], // rose
  [0.62, 0.92, 1.0], // moon white
  [0.72, 0.45, 1.0], // violet
];

const FF_G = [G.star, glyphId('o'), G.plus, G.dot];
const GO = glyphId('o'), GLP = glyphId('('), GRP = glyphId(')'), GQ = glyphId("'");
const BL = 7; // blade stride: x, z, h, lean, phase, tint, hue

export class Meadow {
  private blades: Float32Array; // x, z, h, lean, phase, tint
  private nBlades: number;
  private flowers: Float32Array; // x, z, h, size, kind, phase, petals, lean
  private nFlowers: number;
  private head: Float32Array[] = []; // per petal count: u, v, kind(0 centre,1 petal,2 vein), shade
  private flies: Float32Array; // x, y, z, p1, p2, p3, blink freq, blink phase
  private nFlies: number;
  private cellWorld: number;
  private tmp = new Float64Array(3);

  constructor(private o: MeadowOpts) {
    const rnd = mulberry32(o.seed ^ 0x6a55);
    const cw = o.viewH / o.rows;
    this.cellWorld = cw;
    const cwx = cw * (12 / 18);
    const camD = o.camD, yG = o.yG;
    // ---- grass: rows of blades at depths spaced about two screen rows apart, gathered in clumps
    const bl: number[] = [];
    let z = -2.3;
    const cp = Math.cos(o.pitch), spp = Math.sin(o.pitch);
    const rowOf = (zz: number) => { const y2 = cp * yG - spp * zz, z2 = spp * yG + cp * zz; return o.rows / 2 - (camD / (camD + z2)) * y2 / cw; };
    const horizon = o.rows / 2 + (spp / cp) * camD / cw;
    while (z < 90) {
      const rowG = rowOf(z);
      if (rowG < horizon + 1.0) break;
      const depth = camD + z;
      const hw = (o.viewW / 2 + o.pan + 0.4) * depth / camD;
      const spacing = 2.3 * cwx * depth / camD;
      const n = Math.ceil((2 * hw) / spacing);
      const farK = clamp((z + 2) / 40, 0, 1);
      for (let i = 0; i < n; i++) {
        const x = -hw + (i + rnd()) * spacing;
        // clumps: the meadow keeps dark gaps between tufts
        const clump = noise(x * 1.3 + 30, z * 0.9 + 11);
        if (clump < 0.36 + 0.14 * farK || rnd() < farK * 0.3) continue;
        const near = clamp(1 - (z + 2.3) / 6, 0, 1);
        let h = (0.18 + 0.4 * rnd() * rnd() + 0.22 * near * rnd()) * (0.5 + 0.9 * clump);
        // now and then a tall tuft standing out of the foreground
        if (near > 0.5 && rnd() < 0.22) h *= 1.7 + 0.5 * rnd();
        // hue: blue-teal sedge to olive grass, in patches
        const hue = clamp(noise(x * 0.7 + 70, z * 0.5 + 3) * 1.6 - 0.3 + 0.3 * (rnd() - 0.5), 0, 1);
        bl.push(x, z + (rnd() - 0.5) * 0.1, h, (rnd() - 0.5) * 0.5, rnd() * TAU, clamp((clump - 0.36) * 2.2, 0, 1) * (0.5 + 0.5 * rnd()), hue);
      }
      const dz = 0.05 * 2.2 / Math.max(1e-4, rowOf(z) - rowOf(z + 0.05));
      z += Math.max(0.03, dz);
    }
    this.blades = Float32Array.from(bl);
    this.nBlades = bl.length / BL;
    // ---- flowers in three depth bands
    const fl: number[] = [];
    const band = (z0: number, z1: number, perUnit: number, hMin: number, hMax: number, sMin: number, sMax: number) => {
      const zMid = (z0 + z1) / 2;
      const hw = (o.viewW / 2 + o.pan + 0.3) * (camD + zMid) / camD;
      const n = Math.max(1, Math.round(2 * hw * perUnit));
      for (let i = 0; i < n; i++) {
        const zz = z0 + (z1 - z0) * rnd();
        const x = -hw + (i + 0.2 + 0.6 * rnd()) * (2 * hw / n);
        const kind = rnd() < 0.5 ? 0 : rnd() < 0.6 ? 1 : 2;
        fl.push(x, zz, hMin + (hMax - hMin) * rnd(), sMin + (sMax - sMin) * rnd(), kind, rnd() * TAU, rnd() < 0.5 ? 5 : 6, (rnd() - 0.5) * 0.4);
      }
    };
    band(-2.1, -1.7, 0.12, 1.2, 1.6, 0.2, 0.26); // a few big ones right in front
    band(-1.4, 0.6, 0.32, 0.9, 1.5, 0.16, 0.24);
    band(0.8, 5, 0.6, 0.7, 1.3, 0.12, 0.18);
    band(5, 18, 0.7, 0.5, 1.0, 0.11, 0.16);
    this.flowers = Float32Array.from(fl);
    this.nFlowers = fl.length / 8;
    // flower head samples on a unit disc, for 5 and 6 petals
    for (const np of [5, 6]) {
      const hs: number[] = [];
      const st = 0.05;
      for (let v = -1; v <= 1; v += st) for (let u = -1; u <= 1; u += st * 0.67) {
        const rho = Math.hypot(u, v);
        if (rho > 1) continue;
        const th = Math.atan2(v, u);
        const seg = TAU / np;
        let d = ((th % seg) + seg) % seg - seg / 2; // angle from the petal's middle
        const R = 0.18 + 0.82 * Math.pow(Math.max(0, Math.cos((d * np) / 2)), 1.1);
        if (rho > R) continue;
        if (rho < 0.22) { hs.push(u, v, 0, 1 - rho / 0.22); continue; }
        d = Math.abs(d) * rho;
        hs.push(u, v, d < 0.03 ? 2 : 1, rho / R);
      }
      this.head[np] = Float32Array.from(hs);
    }
    // ---- fireflies
    const ff: number[] = [];
    const nF = Math.round(o.viewW * 3.2) + 4;
    for (let i = 0; i < nF; i++) {
      const zz = -1.2 + 14 * rnd() * rnd();
      const hw = (o.viewW / 2 + o.pan) * (camD + zz) / camD;
      ff.push((rnd() * 2 - 1) * hw, yG + 0.25 + 1.8 * rnd(), zz, rnd() * TAU, rnd() * TAU, rnd() * TAU, 5 + Math.floor(rnd() * 9), rnd() * TAU);
    }
    this.flies = Float32Array.from(ff);
    this.nFlies = nF;
  }

  draw(r: Raster, t: number) {
    this.drawGrass(r, t);
    this.drawFlowers(r, t);
    this.drawFlies(r, t);
  }

  private drawGrass(r: Raster, t: number) {
    const b = this.blades, yG = this.o.yG;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const midX = r.midX, scale = r.scale;
    for (let i = 0; i < this.nBlades; i++) {
      const o = i * BL;
      const x = b[o], z = b[o + 1], h = b[o + 2], lean = b[o + 3], ph = b[o + 4], tint = b[o + 5], hue = b[o + 6];
      const depth = r.camD + z - cz;
      // quick cull on x
      const sx = midX + (scale * r.camD / depth) * (x - cx);
      if (sx < -60 || sx > r.g.cols * 12 + 60) continue;
      // each blade has its own stiffness and flutter; far blades sway further so they move on screen too
      const stiff = 0.65 + 0.7 * ((ph * 7.13) % 1);
      const wv = wind(x, t) * stiff + 0.16 * Math.sin(11 * W * t + ph) + 0.07 * Math.sin(23 * W * t + ph * 3);
      const bend = lean + 0.75 * wv * (1 + (z > 0 ? z / 10 : 0));
      const fog = clamp(1 - (z + 2) / 55, 0.12, 1);
      // draw the upper two thirds; the roots stay in the dark
      let x0 = 0, y0 = 0;
      const segs = 3;
      for (let k = 0; k <= segs; k++) {
        const q = 0.38 + 0.62 * (k / segs);
        const xx = x + h * bend * (0.3 * q + 0.7 * q * q) * 0.7, yy = yG + h * q * (1 - 0.15 * bend * bend);
        if (k > 0) {
          const g = (k / segs);
          // moonlit tips; tint is how far into a lit tuft the blade stands
          const moon = (0.25 + 0.75 * g * g * g) * (0.45 + 0.75 * tint);
          const kr = (0.03 + moon * (0.22 + 0.3 * hue)) * fog, kg = (0.1 + 0.5 * moon) * fog, kb = (0.1 + moon * (0.5 - 0.32 * hue)) * fog;
          r.stroke(x0, y0, z, xx, yy, z, kr, kg, kb, cx, cy, cz);
        }
        x0 = xx; y0 = yy;
      }
    }
  }

  private drawFlowers(r: Raster, t: number) {
    const f = this.flowers, yG = this.o.yG;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const out = r.out;
    for (let i = 0; i < this.nFlowers; i++) {
      const o = i * 8;
      const x = f[o], z = f[o + 1], h = f[o + 2], size = f[o + 3], kind = f[o + 4], ph = f[o + 5], np = f[o + 6], lean = f[o + 7];
      const depth = r.camD + z - cz;
      const sxq = r.midX + (r.scale * r.camD / depth) * (x - cx);
      if (sxq < -200 || sxq > r.g.cols * 12 + 200) continue;
      const wv = wind(x, t) * 0.7 + 0.1 * Math.sin(7 * W * t + ph);
      const bend = lean + 0.32 * wv;
      const fog = clamp(1 - (z + 1) / 40, 0.25, 1);
      // stem: a curve bending with the wind
      let x0 = x, y0 = yG + h * 0.25;
      for (let k = 1; k <= 4; k++) {
        const q = 0.25 + 0.75 * (k / 4);
        const xx = x + h * bend * q * q * 0.5, yy = yG + h * q * (1 - 0.1 * bend * bend);
        r.stroke(x0, y0, z, xx, yy, z, 0.12 * fog, 0.34 * fog, 0.22 * fog, cx, cy, cz);
        x0 = xx; y0 = yy;
      }
      // head: faces up and towards the viewer, nodding with the stem
      let nx = bend * 0.8 + 0.15 * Math.sin(3 * W * t + ph * 2), ny = 1, nz = -0.85 + 0.2 * Math.sin(2 * W * t + ph);
      let l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      // basis on the head
      let e1x = ny, e1y = -nx, e1z = 0; // perpendicular in the xy plane
      l = Math.hypot(e1x, e1y, e1z); e1x /= l; e1y /= l;
      const e2x = ny * e1z - nz * e1y, e2y = nz * e1x - nx * e1z, e2z = nx * e1y - ny * e1x;
      const spin = ph + 0.25 * Math.sin(W * t + ph);
      const cs = Math.cos(spin), sn = Math.sin(spin);
      const hue = FLOWER_HUES[kind];
      const pulse = 0.5 + 0.5 * Math.sin((2 + (i % 3)) * W * t + ph * 3);
      const hx = x0, hy = y0 + size * 0.15, hz = z;
      const shrink = r.project(hx, hy, hz, cx, cy, cz);
      if (shrink === 0) continue;
      const pix = shrink * size; // radius in pixels
      const kdN = Math.max(0, nx * KEY[0] + ny * KEY[1] + nz * KEY[2]);
      if (pix < 14) {
        // far away: a tiny three-letter bloom, petals either side of a glowing heart
        const k = (0.45 + 0.4 * pulse) * fog;
        const sx = out[0], sy = out[1], d = out[2];
        const big = pix >= 7;
        r.put(sx, sy, d, big ? G.at : (pulse > 0.5 ? G.star : GO), 1.0 * k + 0.1, 0.82 * k + 0.05, 0.35 * k + 0.05);
        const pk = k * (0.75 + 0.25 * Math.sin(5 * W * t + ph));
        r.put(sx - 12, sy, d, big ? GLP : G.dash, hue[0] * pk, hue[1] * pk, hue[2] * pk);
        r.put(sx + 12, sy, d, big ? GRP : G.dash, hue[0] * pk, hue[1] * pk, hue[2] * pk);
        if (big) r.put(sx, sy - 18, d, GQ, hue[0] * pk * 0.8, hue[1] * pk * 0.8, hue[2] * pk * 0.8);
        continue;
      }
      const hs = this.head[np];
      const n = hs.length / 4;
      // centre on the screen for the vein direction
      const csx = out[0], csy = out[1];
      // skip samples finer than a third of a cell
      const stepSkip = Math.max(1, Math.floor(6 / Math.max(1, pix / 6)));
      for (let s = 0; s < n; s += pix > 60 ? 1 : stepSkip > 3 ? 3 : stepSkip) {
        const so = s * 4;
        const u0 = hs[so], v0 = hs[so + 1], kd = hs[so + 2], rr = hs[so + 3];
        const u = u0 * cs - v0 * sn, v = u0 * sn + v0 * cs;
        const cup = (u * u + v * v) * 0.35 - (kd === 0 ? 0.1 * rr : 0);
        const px = hx + (e1x * u + e2x * v + nx * cup) * size, py = hy + (e1y * u + e2y * v + ny * cup) * size, pz = hz + (e1z * u + e2z * v + nz * cup) * size;
        const sh = r.project(px, py, pz, cx, cy, cz);
        if (sh === 0) continue;
        if (kd === 0) {
          const lum = 0.75 + 0.25 * rr;
          r.splat(px, py, pz, lum, 1.0, 0.78 + 0.1 * pulse, 0.3, cx, cy, cz);
        } else if (kd === 2) {
          r.put(out[0], out[1], out[2], lineGlyph(out[0] - csx, out[1] - csy), hue[0] * 0.8 * fog + 0.15, hue[1] * 0.8 * fog + 0.15, hue[2] * 0.8 * fog + 0.15);
        } else {
          // glowing petals: brightest at the base, a rim at the tip
          const glow = (0.3 + 0.35 * pulse) * (1 - 0.5 * rr) + 0.25 * kdN + (rr > 0.9 ? 0.25 : 0);
          const lum = clamp(glow * fog + 0.08, 0, 1);
          r.splat(px, py, pz, lum, hue[0] + 0.25 * rr * rr, hue[1] + 0.2 * rr * rr, hue[2] + 0.2 * rr * rr, cx, cy, cz);
        }
      }
      // petal outline: a bright rim of line letters that gives each petal its shape
      if (pix >= 20) {
        const N = np * 8;
        let qx = 0, qy = 0, qz = 0;
        const k = (0.55 + 0.35 * pulse) * fog;
        for (let j = 0; j <= N; j++) {
          const th = (j / N) * TAU;
          const seg = TAU / np;
          const d = ((th % seg) + seg) % seg - seg / 2;
          const R = 0.18 + 0.82 * Math.pow(Math.max(0, Math.cos((d * np) / 2)), 1.1);
          const u0 = Math.cos(th) * R, v0 = Math.sin(th) * R;
          const u = u0 * cs - v0 * sn, v = u0 * sn + v0 * cs;
          const cup = R * R * 0.35;
          const px = hx + (e1x * u + e2x * v + nx * cup) * size, py = hy + (e1y * u + e2y * v + ny * cup) * size, pz = hz + (e1z * u + e2z * v + nz * cup) * size;
          if (j > 0) r.stroke(qx, qy, qz, px, py, pz, hue[0] * k + 0.2, hue[1] * k + 0.18, hue[2] * k + 0.2, cx, cy, cz);
          qx = px; qy = py; qz = pz;
        }
      }
    }
  }

  private drawFlies(r: Raster, t: number) {
    const f = this.flies;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    for (let i = 0; i < this.nFlies; i++) {
      const o = i * 8;
      const k1 = 1 + (i % 3), k2 = 2 + (i % 4), k3 = 1 + (i % 2);
      const x = f[o] + 0.45 * Math.sin(k1 * W * t + f[o + 3]) + 0.06 * Math.sin(23 * W * t + f[o + 4]);
      const y = f[o + 1] + 0.3 * Math.sin(k2 * W * t + f[o + 4]) + 0.05 * Math.sin(31 * W * t + f[o + 5]);
      const z = f[o + 2] + 0.5 * Math.sin(k3 * W * t + f[o + 5]);
      let bl = Math.sin(f[o + 6] * W * t + f[o + 7]);
      bl = bl > 0 ? bl * bl * bl * bl : 0;
      const b = 0.08 + 0.92 * bl;
      if (b < 0.1) continue;
      const sh = r.project(x, y, z, cx, cy, cz);
      if (sh === 0) continue;
      const gl = b > 0.7 ? FF_G[0] : b > 0.45 ? FF_G[1] : b > 0.22 ? FF_G[2] : FF_G[3];
      r.put(r.out[0], r.out[1], r.out[2], gl, 0.7 * b + 0.05, 1.0 * b, 0.25 * b + 0.05);
      void MOON;
    }
  }
}
