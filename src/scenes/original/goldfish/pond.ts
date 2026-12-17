// Original scene for this project (not derived from any other work).
// The pond around the fish: drifting lily pads, lotus flowers, bubbles that rise and pop into ripple
// rings, silt, moon glints on the surface, slanted light shafts and the caustic web on the bottom.
import { Raster, G, lineGlyph } from '../../dragon/raster.js';
import { TAU, clamp, glyphId, mulberry32 } from '../../kit/math.js';
import { LOOP, W, KEY, cam, caustic, noiseP, h01 } from './common.js';

export interface PondOpts { viewW: number; zNear: number; zFar: number; cellWorld: number; seed: number; pan: number }

const PAD_STRIDE = 4; // u, v, rho, angle

const GO = glyphId('o'), GBIG = glyphId('O'), GCOMMA = glyphId(','), GCOLON = glyphId(':'), GTILDE = glyphId('~'), GQUOTE = glyphId("'");
const BOTTOM_G = [G.dot, GCOMMA, GCOLON, GTILDE];
const BOTTOM_Y = -2.1;
const G_PEB = [glyphId('.'), glyphId(':'), glyphId('o'), glyphId('0')];

export class Pond {
  private pads: Float32Array; // x0, z0, R, notch, rot0, ph, lotus, tint
  private nPads: number;
  private padSamples: Float32Array[] = [];
  private bubbles: Float32Array; // period count m, offset, rise speed, size, visible
  private nBub: number;
  private silt: Float32Array;
  private nSilt: number;
  private glints: Float32Array;
  private nGlint: number;
  private pebbles: Float32Array; // x, z, radius, hue, tilt
  private nPeb: number;
  private weeds: Float32Array; // x, z, height, phase, lean, shade
  private nWeed: number;
  private tmp = new Float64Array(3);

  constructor(private o: PondOpts) {
    const rnd = mulberry32(o.seed ^ 0x90d);
    const cw = o.cellWorld;
    // ---- lily pads: spread along the width, never too close to each other
    const pads: number[] = [];
    const span = o.viewW + 2 * o.pan + 1.2;
    const nP = Math.max(3, Math.round(span * 0.5));
    for (let i = 0; i < nP; i++) {
      const x0 = -span / 2 + span * ((i + 0.15 + 0.7 * rnd()) / nP);
      // most pads float in the far water, a few near the front, so the fish stay in view
      const near = i % 4 === 3;
      const z0 = near ? o.zNear + 0.2 + 0.4 * rnd() : 2.3 + (o.zFar - 2.3) * rnd();
      const R = 0.22 + 0.26 * rnd();
      pads.push(x0, z0, R, rnd() * TAU, rnd() * TAU, rnd() * TAU, 0, rnd());
    }
    // a lotus on every third pad or so, at least one
    for (let i = 0; i < nP; i++) if (i % 3 === 1 || nP < 3) pads[i * 8 + 6] = 1;
    this.pads = Float32Array.from(pads);
    this.nPads = nP;
    for (let i = 0; i < nP; i++) {
      const R = pads[i * 8 + 2];
      const st = (cw * 0.42) / R;
      const s: number[] = [];
      for (let v = -1; v <= 1; v += st) for (let u = -1; u <= 1; u += st * 0.67) {
        const rho = Math.hypot(u, v);
        if (rho > 1) continue;
        s.push(u, v, rho, Math.atan2(v, u));
      }
      this.padSamples.push(Float32Array.from(s));
    }
    // ---- bubbles: each rises in its own cycle and pops into a ripple; some events are ripples only
    const nB = Math.round(span * 2.2) + 6;
    const bb: number[] = [];
    const periods = [4, 6, 8];
    for (let i = 0; i < nB; i++) bb.push(periods[i % 3], rnd(), 0.4 + 0.25 * rnd(), 0.5 + rnd(), rnd() < 0.7 ? 1 : 0);
    this.bubbles = Float32Array.from(bb);
    this.nBub = nB;
    // ---- silt motes in the water
    const nS = Math.round(span * 14);
    this.silt = new Float32Array(nS * 5);
    for (let i = 0; i < nS; i++) { this.silt[i * 5] = (rnd() - 0.5) * span; this.silt[i * 5 + 1] = -0.2 - 1.7 * rnd(); this.silt[i * 5 + 2] = o.zNear + (o.zFar - o.zNear) * rnd(); this.silt[i * 5 + 3] = rnd() * TAU; this.silt[i * 5 + 4] = rnd(); }
    this.nSilt = nS;
    // ---- moon glints on the surface, gathered in a wavering column
    const nG = Math.round(span * 9);
    this.glints = new Float32Array(nG * 4);
    for (let i = 0; i < nG; i++) { this.glints[i * 4] = (rnd() - 0.5) * span; this.glints[i * 4 + 1] = o.zNear + (o.zFar - o.zNear) * rnd(); this.glints[i * 4 + 2] = rnd() * TAU; this.glints[i * 4 + 3] = 3 + Math.floor(rnd() * 6); }
    this.nGlint = nG;
    // ---- the bottom: pebbles in drifts, and ribbon weeds rising from them
    const pb: number[] = [];
    const nPb = Math.round(span * 34);
    for (let i = 0; i < nPb; i++) {
      const x = (rnd() - 0.5) * span * 1.15, z = -3.4 + 6.5 * rnd() * rnd();
      if (rnd() > 0.35 + 0.65 * noiseP(x * 0.8 + 20, z * 0.8 + 40, 256)) continue; // gathered in drifts
      const near = z < -1.5 ? 1.6 : 1; // bigger stones in front
      pb.push(x, z, (0.06 + 0.12 * rnd() * rnd() + 0.03 * rnd()) * near, rnd(), rnd() - 0.5);
    }
    this.pebbles = Float32Array.from(pb);
    this.nPeb = pb.length / 5;
    const wd: number[] = [];
    const nW = Math.round(span * 5) + 6;
    for (let i = 0; i < nW; i++) {
      const x = -span / 2 + span * ((i + rnd()) / nW);
      wd.push(x, -3.2 + 2.8 * rnd() * rnd(), 1.0 + 0.9 * rnd(), rnd() * TAU, (rnd() - 0.5) * 0.3, rnd());
    }
    this.weeds = Float32Array.from(wd);
    this.nWeed = nW;
  }

  private bub = { age: 0, rise: 0, x: 0, z: 0, cyc: 0 };
  /** Bubble i at time t: its age in the current cycle, rise time and where it surfaces. */
  private bubbleAt(i: number, t: number) {
    const b = this.bubbles, o = i * 5;
    const m = b[o], Tc = LOOP / m;
    const v = t / Tc + b[o + 1];
    const cyc = Math.floor(v);
    const age = (v - cyc) * Tc;
    const id = ((cyc % m) + m) % m;
    const span = this.o.viewW + 2 * this.o.pan + 1.2;
    const x = (h01(i * 31 + 7, id) - 0.5) * span;
    const z = this.o.zNear + (this.o.zFar - this.o.zNear) * h01(i * 17 + 3, id + 50);
    const rise = 1.7 / b[o + 2];
    const B = this.bub;
    B.age = age; B.rise = rise; B.x = x; B.z = z; B.cyc = id;
    return B;
  }

  draw(r: Raster, t: number) {
    this.drawPads(r, t);
    this.drawBubbles(r, t);
    this.drawSilt(r, t);
    this.drawGlints(r, t);
    this.drawBottom(r, t);
  }

  padPos(i: number, t: number, out: Float64Array) {
    const p = this.pads, o = i * 8;
    // pads drift by more than their own size and turn once per loop
    out[0] = p[o] + (p[o + 2] + 0.35) * Math.sin(W * t + p[o + 5]) + 0.08 * Math.sin(3 * W * t + p[o + 3]);
    out[2] = p[o + 1] + 0.4 * Math.sin(2 * W * t + p[o + 5] * 1.7);
    out[1] = p[o + 4] + (o % 16 ? 1 : -1) * W * t + 0.2 * Math.sin(2 * W * t + p[o + 5] * 2.1); // rotation
  }

  private drawPads(r: Raster, t: number) {
    const p = this.pads, tmp = this.tmp;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    for (let i = 0; i < this.nPads; i++) {
      const o = i * 8;
      this.padPos(i, t, tmp);
      const px = tmp[0], pz = tmp[2], rot = tmp[1];
      const R = p[o + 2], notch = p[o + 3], tint = p[o + 7];
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const bob = 0.012 * Math.sin(4 * W * t + p[o + 5]);
      const sm = this.padSamples[i];
      const n = sm.length / PAD_STRIDE;
      // centre on the screen for the vein direction
      r.project(px, bob, pz, cx, cy, cz);
      const csx = r.out[0], csy = r.out[1];
      for (let s = 0; s < n; s++) {
        const so = s * PAD_STRIDE;
        const u = sm[so], v = sm[so + 1], rho = sm[so + 2], ang = sm[so + 3];
        // the notch: a wedge cut from the rim to the centre
        let da = ang - notch; da = ((da + Math.PI) % TAU + TAU) % TAU - Math.PI;
        if (Math.abs(da) < 0.16 + 0.05 * (1 - rho) && rho > 0.04) continue;
        const wx = (u * cr - v * sr) * R, wz = (u * sr + v * cr) * R;
        const curl = 0.05 * R * rho * rho * rho * rho;
        const x = px + wx, y = bob + curl, z = pz + wz;
        // normal of the slightly curled rim
        const g = 0.2 * rho * rho * rho;
        let nx = -(wx / (R * (rho || 1))) * g, ny = 1, nz = -(wz / (R * (rho || 1))) * g;
        const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
        const kd = nx * KEY[0] + ny * KEY[1] + nz * KEY[2];
        const ripple = 0.5 + 0.5 * Math.sin(rho * 14 - ang * 2 + 3 * W * t * 2);
        let lum = 0.16 + 0.42 * kd * (0.8 + 0.2 * ripple) + 0.3 * (rho > 0.9 ? (rho - 0.9) * 10 : 0);
        // veins: radial lines
        const vv = (ang - notch) * 13 / TAU;
        const vf = Math.abs(vv - Math.round(vv));
        let gr = 0.3 + 0.32 * (1 - rho) * 0.5, gg = 0.62 + 0.15 * rho, gb = 0.28;
        // older pads redden at the rim
        if (tint > 0.6 && rho > 0.8) { const q = (rho - 0.8) * 5 * (tint - 0.6) * 2.5; gr += 0.5 * q; gg -= 0.25 * q; gb -= 0.08 * q; }
        lum = clamp(lum, 0, 1);
        if (vf * rho < 0.035 && rho > 0.12 && rho < 0.93) {
          if (r.project(x, y, z, cx, cy, cz)) r.put(r.out[0], r.out[1], r.out[2], lineGlyph(r.out[0] - csx, r.out[1] - csy), gr * 0.5 * (0.4 + lum), gg * 0.6 * (0.4 + lum), gb * 0.5 * (0.4 + lum));
        } else r.splat(x, y, z, lum * 0.85, gr, gg, gb, cx, cy, cz);
      }
      // rim
      const N = Math.ceil((TAU * R) / (this.o.cellWorld * 0.6));
      let qx = 0, qy = 0, qz = 0, first = true;
      for (let j = 0; j <= N; j++) {
        const a = notch + 0.2 + ((TAU - 0.4) * j) / N;
        const lu = Math.cos(a), lv = Math.sin(a);
        const wx = (lu * cr - lv * sr) * R, wz = (lu * sr + lv * cr) * R;
        const X = px + wx, Y = bob + 0.05 * R, Z = pz + wz;
        // the rim catches the light in short arcs that travel as the pad turns
        if (!first && Math.sin(a * 5 + 3 * W * t * 2 + i) > -0.55) r.stroke(qx, qy, qz, X, Y, Z, 0.4, 0.78, 0.42, cx, cy, cz);
        qx = X; qy = Y; qz = Z; first = false;
      }
      if (p[o + 6] > 0) this.drawLotus(r, t, px + Math.cos(rot) * R * 0.25, bob + 0.02, pz + Math.sin(rot) * R * 0.25, 0.3 + 0.2 * R, p[o + 5]);
    }
  }

  private drawLotus(r: Raster, t: number, bx: number, by: number, bz: number, size: number, ph: number) {
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const cell = this.o.cellWorld * 0.5;
    const breathe = 0.08 * Math.sin(2 * W * t + ph);
    const spin = ph + 0.12 * Math.sin(W * t + ph);
    const layers = 3;
    for (let L = 0; L < layers; L++) {
      const n = L === 2 ? 6 : 8;
      const el = (L === 0 ? 0.32 : L === 1 ? 0.72 : 1.12) - breathe * (1 - L * 0.3);
      const len = size * (L === 0 ? 1.0 : L === 1 ? 0.86 : 0.66);
      const nsS = Math.ceil(len / cell), nsW = Math.ceil((len * 0.8) / cell);
      for (let k = 0; k < n; k++) {
        const az = spin + (k + (L % 2) * 0.5) * (TAU / n);
        const dxr = Math.cos(az), dzr = Math.sin(az);
        // petal axis and the across direction
        const ax = dxr * Math.cos(el), ay = Math.sin(el), azz = dzr * Math.cos(el);
        const px = -dzr, pz = dxr;
        for (let si = 1; si <= nsS; si++) {
          const s = si / nsS;
          const half = len * 0.36 * Math.pow(Math.sin(Math.PI * (0.1 + 0.9 * s)), 0.85);
          // the petal cups: its middle sinks, its tip lifts
          const lift = 0.12 * len * s * s;
          for (let wi = -nsW; wi <= nsW; wi++) {
            const w = wi / nsW;
            if (Math.abs(w) * len * 0.36 > half) continue;
            const cupd = 0.18 * half * (1 - w * w);
            const x = bx + ax * len * s + px * w * len * 0.36 - dxr * Math.sin(el) * cupd;
            const y = by + ay * len * s + lift + Math.cos(el) * cupd;
            const z = bz + azz * len * s + pz * w * len * 0.36 - dzr * Math.sin(el) * cupd;
            // outward normal ~ radial tilted by elevation
            const lnx = -dxr * Math.sin(el) * 0.9 + w * px * 0.4, lny = Math.cos(el), lnz = -dzr * Math.sin(el) * 0.9 + w * pz * 0.4;
            const kd = (lnx * KEY[0] + lny * KEY[1] + lnz * KEY[2]) / Math.hypot(lnx, lny, lnz);
            const edge = Math.abs(w) * len * 0.36 > half - cell * 1.2 || si === nsS;
            const lum = clamp(0.3 + 0.45 * Math.max(0, kd) + 0.2 * s + (edge ? 0.2 : 0), 0, 1);
            const tip = s * s;
            r.splat(x, y, z, lum, 1.0, 0.9 - 0.52 * tip, 0.95 - 0.28 * tip, cx, cy, cz);
          }
        }
        // petal edges: a bright pink rim from base to tip on both sides
        for (let sd = -1; sd <= 1; sd += 2) {
          let qx = bx, qy = by, qz = bz;
          const ne = 6;
          for (let e = 1; e <= ne; e++) {
            const s = e / ne;
            const half = len * 0.36 * Math.pow(Math.sin(Math.PI * (0.1 + 0.9 * s)), 0.85);
            const lift = 0.12 * len * s * s;
            const x = bx + ax * len * s + px * sd * half, y = by + ay * len * s + lift, z = bz + azz * len * s + pz * sd * half;
            const k = 0.55 + 0.45 * s;
            r.stroke(qx, qy, qz, x, y, z, 1.0 * k, (0.75 - 0.35 * s) * k, (0.88 - 0.2 * s) * k, cx, cy, cz);
            qx = x; qy = y; qz = z;
          }
        }
      }
    }
    // seed pod and stamens
    if (r.project(bx, by + size * 0.3, bz, cx, cy, cz)) {
      const sx = r.out[0], sy = r.out[1], d = r.out[2] - 0.2;
      r.put(sx, sy, d, glyphId('@'), 1.0, 0.86, 0.3);
      r.put(sx - 12, sy, d, GO, 1.0, 0.75, 0.25); r.put(sx + 12, sy, d, GO, 1.0, 0.75, 0.25);
    }
  }

  private drawBubbles(r: Raster, t: number) {
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const cell = this.o.cellWorld;
    for (let i = 0; i < this.nBub; i++) {
      const b = this.bubbleAt(i, t);
      const bo = i * 5;
      if (b.age < b.rise) {
        if (this.bubbles[bo + 4] === 0) continue;
        const q = b.age / b.rise;
        const y = -1.7 + 1.7 * q;
        const x = b.x + 0.05 * Math.sin(b.age * 6.3 + i) * (0.5 + q);
        const z = b.z + 0.03 * Math.cos(b.age * 5.1 + i);
        if (!r.project(x, y, z, cx, cy, cz)) continue;
        const big = this.bubbles[bo + 3] * (0.6 + 0.6 * q);
        const gl = big > 1.15 ? GBIG : big > 0.75 ? GO : G.dot;
        const k = 0.5 + 0.5 * q;
        r.put(r.out[0], r.out[1], r.out[2], gl, 0.55 * k, 0.85 * k, k);
        if (big > 1.15) r.put(r.out[0] - 4, r.out[1] - 10, r.out[2] - 0.01, GQUOTE, 0.8, 0.95, 1); // highlight above
        continue;
      }
      const age = b.age - b.rise;
      if (age > 5.5) continue;
      // ripple rings on the surface where the bubble broke it
      const fade = Math.pow(1 - age / 5.5, 1.6);
      for (let ring = 0; ring < 2; ring++) {
        const R = (0.04 + 0.16 * Math.pow(age, 0.85)) * (ring === 0 ? 1 : 0.6);
        if (ring === 1 && age < 0.5) continue;
        const k = fade * (ring === 0 ? 0.9 : 0.6);
        const N = Math.max(8, Math.ceil((TAU * R) / (cell * 0.45)));
        let x0 = 0, y0 = 0;
        for (let j = 0; j <= N; j++) {
          const a = (j / N) * TAU;
          const wob = 1 + 0.04 * Math.sin(a * 5 + i);
          if (!r.project(b.x + Math.cos(a) * R * wob, 0, b.z + Math.sin(a) * R * wob, cx, cy, cz)) continue;
          const sx = r.out[0], sy = r.out[1], d = r.out[2] + 0.03;
          if (j > 0) {
            // brighter on the side facing the moon
            const lit = 0.6 + 0.4 * Math.sin(a + 2.2);
            r.put(sx, sy, d, lineGlyph(sx - x0, sy - y0), 0.5 * k * lit, 0.8 * k * lit, 1.0 * k * lit);
          }
          x0 = sx; y0 = sy;
        }
      }
    }
  }

  private drawSilt(r: Raster, t: number) {
    const s = this.silt;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    for (let i = 0; i < this.nSilt; i++) {
      const o = i * 5;
      const x = s[o] + 0.25 * Math.sin(W * t * (1 + (i % 3)) + s[o + 3]);
      const y = s[o + 1] + 0.12 * Math.sin(2 * W * t + s[o + 3] * 2);
      const z = s[o + 2] + 0.2 * Math.cos(W * t + s[o + 3]);
      if (!r.project(x, y, z, cx, cy, cz)) continue;
      const tw = 0.5 + 0.5 * Math.sin((5 + (i % 7)) * W * t + s[o + 3] * 3);
      const k = (0.12 + 0.25 * tw) * (0.6 + 0.4 * s[o + 4]);
      r.put(r.out[0], r.out[1], r.out[2], tw > 0.8 ? GCOMMA : G.dot, 0.6 * k, 0.85 * k, k);
    }
  }

  /** Pebbles on the bottom (a few screen cells each, lit by the wandering caustics) and weeds. */
  private drawBottom(r: Raster, t: number) {
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const g = r.g, cols = g.cols, rows = g.rows;
    const pb = this.pebbles;
    for (let i = 0; i < this.nPeb; i++) {
      const o = i * 5;
      const x = pb[o], z = pb[o + 1], rad = pb[o + 2], hue = pb[o + 3];
      const sh = r.project(x, BOTTOM_Y + rad * 0.3, z, cx, cy, cz);
      if (sh === 0) continue;
      const sx = r.out[0] / 12, sy = r.out[1] / 18, d0 = r.out[2];
      const rc = (sh * rad) / 12, rr = (sh * rad * 0.6) / 18; // seen from above at a slant: flat ovals
      if (sx + rc < 0 || sx - rc > cols || sy + rr < 0 || sy - rr > rows) continue;
      const ca = caustic(x * 0.8, z * 0.8);
      const br = 0.5 + 0.5 * hue, bg = 0.42 + 0.12 * hue, bb = 0.3 + 0.25 * (1 - hue);
      const c0 = Math.max(0, Math.floor(sx - rc)), c1 = Math.min(cols - 1, Math.floor(sx + rc));
      const r0 = Math.max(0, Math.floor(sy - rr)), r1 = Math.min(rows - 1, Math.floor(sy + rr));
      for (let ry = r0; ry <= r1; ry++) for (let cxx = c0; cxx <= c1; cxx++) {
        const u = (cxx + 0.5 - sx) / Math.max(0.5, rc), v = (ry + 0.5 - sy) / Math.max(0.5, rr);
        const q = u * u + v * v;
        if (q > 1) continue;
        const dome = Math.sqrt(1 - q);
        // lit from the upper left, plus the caustic web sliding over it
        const lum = clamp(0.1 + 0.28 * dome * (0.8 - 0.3 * u - 0.3 * v) + 0.5 * ca * dome, 0, 1);
        const gi = lum > 0.55 ? G_PEB[3] : lum > 0.4 ? G_PEB[2] : lum > 0.25 ? G_PEB[1] : G_PEB[0];
        const k = 0.2 + 0.75 * lum;
        r.put(cxx * 12 + 6, ry * 18 + 9, d0 - 0.01 * dome, gi, br * k, bg * k, bb * k);
      }
    }
    // ribbon weeds: each a chain that sways with a wave running up it
    const wd = this.weeds;
    for (let i = 0; i < this.nWeed; i++) {
      const o = i * 6;
      const x = wd[o], z = wd[o + 1], h = wd[o + 2], ph = wd[o + 3], lean = wd[o + 4], sh = wd[o + 5];
      let px = x, py = BOTTOM_Y, pz = z;
      const segs = 7;
      for (let k = 1; k <= segs; k++) {
        const q = k / segs;
        const sway = 0.16 * Math.pow(q, 1.3) * Math.sin(3 * W * t * 2 + ph - q * 2.6) + 0.05 * q * Math.sin(11 * W * t + ph * 2 - q * 4);
        const nx = x + (lean + sway) * h * q, ny = BOTTOM_Y + h * q * (1 - 0.1 * q), nz = z + 0.08 * q * Math.sin(2 * W * t + ph);
        const k2 = (0.25 + 0.55 * q) * (0.6 + 0.4 * sh) * (0.7 + 0.3 * caustic(nx, nz));
        r.stroke(px, py, pz, nx, ny, nz, 0.24 * k2, 0.95 * k2, 0.5 * k2, cx, cy, cz);
        // a ribbon: a darker second edge beside the first
        r.stroke(px + 0.025, py, pz, nx + 0.025 + 0.02 * q, ny, nz, 0.12 * k2, 0.5 * k2, 0.26 * k2, cx, cy, cz);
        px = nx; py = ny; pz = nz;
      }
    }
  }

  private drawGlints(r: Raster, t: number) {
    const gl = this.glints;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    for (let i = 0; i < this.nGlint; i++) {
      const o = i * 4;
      // the moon's path on the water wavers left and right
      const lane = Math.exp(-((gl[o] - 0.9 * Math.sin(W * t) - cam.x * 0.5 - 0.2 * Math.sin(gl[o + 1] * 2.1 + 3 * W * t)) ** 2) / 0.7);
      const fl = Math.sin(gl[o + 3] * W * t * 2 + gl[o + 2]);
      const b = lane * (fl > 0.55 ? (fl - 0.55) / 0.45 : 0);
      if (b < 0.15) continue;
      const x = gl[o] + 0.15 * Math.sin(W * t * 2 + gl[o + 2]);
      if (!r.project(x, 0.001, gl[o + 1], cx, cy, cz)) continue;
      r.put(r.out[0], r.out[1], r.out[2], b > 0.7 ? G.star : b > 0.4 ? G.plus : G.dash, 0.7 * b + 0.2, 0.85 * b + 0.15, b + 0.1);
    }
  }

  /**
   * Fill the empty cells: slanted light shafts in the water and the caustic web on the bottom,
   * found by casting each cell's ray onto the bottom plane.
   */
  background(r: Raster, t: number, pitch: number, yaw: number) {
    const g = r.g, z = r.z;
    const cols = g.cols, rows = g.rows;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const camD = r.camD, sc = r.scale;
    const P = 9, scroll = (t / LOOP) * P;
    for (let rr = 0; rr < rows; rr++) {
      const b = -((rr + 0.5) * 18 - r.midY) / (sc * camD);
      const den = cp * b + sp;
      for (let c = 0; c < cols; c++) {
        const i = rr * cols + c;
        if (z[i] < 1e8) continue;
        const a = ((c + 0.5) * 12 - r.midX) / (sc * camD);
        // shafts: slanted streaks, broken along their length, drifting slowly
        const q = c * 0.5 + rr * 0.85;
        const band = noiseP(q * 0.045 + scroll, 3.5, P);
        const along = noiseP(q * 0.02 + rr * 0.06 + scroll, 9.5 + (c - rr * 0.6) * 0.03, P);
        let sh = (band - 0.58) * 4 * (0.4 + 0.6 * along);
        if (sh > 0.12) {
          const fine = noiseP(c * 0.6 + rr * 0.3 + scroll * 9, rr * 0.5, P * 9);
          if (fine > 0.4) {
            sh = clamp(sh, 0, 1);
            g.glyph[i] = sh > 0.6 && fine > 0.65 ? G.slash : fine > 0.55 ? GQUOTE : G.dot;
            const k = 0.08 + 0.2 * sh;
            g.ink[i * 3] = 0.45 * k; g.ink[i * 3 + 1] = 0.8 * k; g.ink[i * 3 + 2] = 0.9 * k;
            continue;
          }
        }
        // bottom: where does this cell's ray meet y = BOTTOM_Y ?
        if (den >= -1e-4) continue;
        const lam = (BOTTOM_Y - cam.y - cp * b * camD) / den;
        if (lam < 0) continue;
        const y1 = b * (camD + lam), x1 = a * (camD + lam);
        const z1 = -sp * y1 + cp * lam;
        const wx = cyw * x1 - syw * z1 + cam.x, wz = syw * x1 + cyw * z1 + cam.z;
        const cv = caustic(wx * 0.8, wz * 0.8);
        if (cv < 0.3) continue;
        const fog = clamp(1 - lam / 14, 0.2, 1);
        const v = (cv - 0.3) / 0.7;
        g.glyph[i] = BOTTOM_G[Math.min(3, Math.floor(v * 4))];
        const k = (0.09 + 0.3 * v) * fog;
        g.ink[i * 3] = 0.4 * k; g.ink[i * 3 + 1] = 0.75 * k; g.ink[i * 3 + 2] = 0.7 * k;
      }
    }
  }
}
