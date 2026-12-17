// Original scene for this project (not derived from any other work).
// The snowman: three snow spheres shaded per cell (a warm key light, a cool moon rim, blue ambient),
// coal eyes, mouth and buttons placed on the spheres so they turn with the head, a carrot nose that
// foreshortens, stick arms, a knitted scarf whose ends stream in the wind, a hat that hops in the gust,
// and for the hero a lantern on a string and a robin that lands on the other arm.
import { Canvas, rampGlyph, lineGlyph, C } from './canvas.ts';
import { TAU } from '../../kit/math.ts';
import { W, wrapTime, tab, keys, cloudLight, SWAY, HEADLAG, HAT, HATTILT, LANT, SAG, WIND, noise2, ihash, LAND_T, LEAVE_T } from './tables.ts';

export type Rgb = [number, number, number];
export interface FigStyle {
  scarf: Rgb; stripe: Rgb;
  hat: 0 | 1; // 0 top hat, 1 knitted cap with a bobble
  lantern: boolean; bird: boolean;
  phase: number; look: number;
  /** fixed warm light (local x, y, z, intensity) when there is no lantern */
  light: [number, number, number, number];
}

const R0 = 1.0, R1 = 0.72, R2 = 0.5;
const Y0 = 0.92, Y1 = 2.3, Y2 = 3.28;

// look-around keys (hero time): the lantern, the incoming robin, its departure, a glance left
const KT = [0, 4, 8.5, 10.5, 12.6, 15, 19.5, 22.5, 26, 30.2, 31.8, 34.5, 38.5, 44, 50, 55.5, 60];
const KYAW = [0, -0.5, -0.42, 0.2, 0.78, 0.62, 0.5, 0.72, 0.58, 0.55, 0.85, 0.95, 0.25, -0.32, -0.38, 0.0, 0];
const KPITCH = [0, -0.18, -0.12, 0.05, 0.22, 0.06, -0.02, 0.04, 0.0, 0.08, 0.26, 0.34, 0.08, 0.0, 0.05, 0.0, 0];
const KROLL = [0, 0.06, 0.04, 0.0, -0.08, -0.12, -0.16, -0.08, -0.14, -0.05, 0.02, 0.06, 0.0, 0.05, 0.08, 0.0, 0];

const dir = (az: number, el: number): Rgb => [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
const EYES = [dir(-0.3, 0.24), dir(0.3, 0.24)];
const GLINT = [dir(-0.34, 0.29), dir(0.26, 0.29)];
const MOUTH: Rgb[] = [];
for (let i = 0; i < 6; i++) { const az = -0.32 + (0.64 * i) / 5; MOUTH.push(dir(az, -0.24 + 0.1 * (az / 0.32) * (az / 0.32))); }
const BUTTONS_M = [dir(0, 0.42), dir(0, 0.08)];
const BUTTONS_B = [dir(0, 0.5), dir(0, 0.2)];
const COS_EYE = Math.cos(0.19), COS_GLINT = Math.cos(0.055), COS_MOUTH = Math.cos(0.075), COS_BTN_M = Math.cos(0.105), COS_BTN_B = Math.cos(0.075);

// moon rim direction in the screen plane (upper right, behind)
const RIMX = 0.72, RIMY = 0.69;

const SNOW_AMB: Rgb = [0.3, 0.42, 0.85];
const KEY: Rgb = [1.0, 0.84, 0.62];
const RIM: Rgb = [0.66, 0.82, 1.0];

export class Figure {
  sx = new Float64Array(3); sy = new Float64Array(3);
  sr = Float64Array.of(R0, R1, R2);
  m = new Float64Array(9); // head frame -> local
  yaw = 0; pitch = 0; roll = 0; bodyYaw = 0;
  hatA = 0; hatLift = 0;
  lx = 0; ly = 0; lz = 0; li = 0;
  ox = 0; oy = 0; pr = 1; pc = 1;
  arm = new Float64Array(12); // L shoulder, elbow, tip, R shoulder, elbow, tip
  lant = new Float64Array(4); // pivot x, y, angle, string length
  ts = 0;
  /** scene time (not phase shifted) and world x of the figure, for the cloud shadows */
  ts0 = 0; cloudX = 0;
  wind = 0;
  neckX = 0; neckY = 0;
  // bird state
  bird = { on: false, x: 0, y: 0, fd: -1, flap: 0, flying: false, peck: 0, flick: 0 };
  private tail = new Float64Array(2 * 12 * 2);
  private tmp = new Float64Array(3);

  /** Pose at loop time tt; style decides phase and accessories. */
  pose(tt: number, st: FigStyle) {
    const ts = wrapTime(tt + st.phase);
    this.ts = ts;
    this.wind = tab(WIND, ts);
    const selfS = 0.03 * Math.sin(2 * W * ts + 1.0) + 0.012 * Math.sin(5 * W * ts + 0.3);
    const selfH = 0.03 * Math.sin(2 * W * ts + 0.4) + 0.016 * Math.sin(7 * W * ts + 2.0);
    const th = tab(SWAY, ts) + selfS;
    const thh = tab(HEADLAG, ts) + selfH;
    const { sx, sy } = this;
    sx[0] = th * 0.3; sy[0] = Y0;
    sx[1] = th * Y1; sy[1] = Y1;
    sx[2] = sx[1] + thh * (Y2 - Y1) * 1.5; sy[2] = Y2 - Math.abs(thh) * 0.06;
    this.yaw = keys(KT, KYAW, ts) * st.look;
    this.pitch = keys(KT, KPITCH, ts);
    this.roll = keys(KT, KROLL, ts) - thh * 0.9;
    this.bodyYaw = this.yaw * 0.12;
    // head rotation: Ry(yaw) Rx(pitch) Rz(roll)
    const cy = Math.cos(this.yaw), syw = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), cr = Math.cos(this.roll), sr = Math.sin(this.roll);
    const m = this.m;
    for (let j = 0; j < 3; j++) {
      let x = j === 0 ? 1 : 0, y = j === 1 ? 1 : 0, z = j === 2 ? 1 : 0;
      const x1 = cr * x - sr * y, y1 = sr * x + cr * y; x = x1; y = y1;
      const y2 = cp * y + sp * z, z2 = -sp * y + cp * z; y = y2; z = z2;
      const x3 = cy * x + syw * z, z3 = -syw * x + cy * z;
      m[j] = x3; m[3 + j] = y; m[6 + j] = z3;
    }
    this.hatLift = tab(HAT, ts);
    this.hatA = this.roll * 0.8 - tab(HATTILT, ts) * 1.2;
    // arms
    const a = this.arm, mx = sx[1];
    const wl = 0.05 * Math.sin(3 * W * ts + 0.8) + 0.03 * Math.sin(8 * W * ts);
    const sag = st.bird ? tab(SAG, ts) : 0;
    const wr = 0.04 * Math.sin(4 * W * ts + 2.0) - 0.05 * sag;
    setArm(a, 0, mx - 0.6, 2.47, -0.47, 0.17, -0.46, 0.3, -wl);
    setArm(a, 6, mx + 0.6, 2.49, 0.47, 0.25, 0.46, 0.3, wr);
    a[11] -= sag * 0.07;
    // lantern from the left tip
    const L = this.lant;
    L[0] = a[4]; L[1] = a[5]; L[2] = tab(LANT, ts); L[3] = 0.3;
    const flick = 1 + 0.07 * Math.sin(37 * W * ts) + 0.05 * Math.sin(61 * W * ts + 1.3) + 0.04 * Math.sin(97 * W * ts + 0.5);
    if (st.lantern) {
      const len = L[3] + 0.17;
      this.lx = L[0] + Math.sin(L[2]) * len; this.ly = L[1] - Math.cos(L[2]) * len; this.lz = 1.25; this.li = 1.35 * flick;
    } else {
      this.lx = st.light[0] + sx[1]; this.ly = st.light[1]; this.lz = st.light[2]; this.li = st.light[3];
    }
    this.neckX = sx[1] * 0.35 + sx[2] * 0.65; this.neckY = Y1 + R1 * 0.82;
    if (st.bird) this.poseBird(ts); else this.bird.on = false;
  }

  /** Lantern position in local units, for the ground pool and shadow. */
  lightPos(out: Float64Array) { out[0] = this.lx; out[1] = this.ly; out[2] = this.lz; out[3] = this.li; }

  private poseBird(ts: number) {
    const b = this.bird, a = this.arm;
    // perch point on the right forearm (elbow -> tip), body sits just above the stick
    let s = 0.86;
    const hop = (t0: number, s0: number, s1: number) => {
      const u = (ts - t0) / 0.38;
      if (u <= 0) return;
      if (u >= 1) { s = s1; return; }
      s = s0 + (s1 - s0) * u; hopY = Math.max(hopY, 0.07 * Math.sin(Math.PI * u));
    };
    let hopY = 0;
    hop(20.0, 0.86, 0.66); hop(26.6, 0.66, 0.78);
    const px = a[8] + (a[10] - a[8]) * s, py = a[9] + (a[11] - a[9]) * s + 0.095 + hopY;
    b.peck = 0; b.flick = 0; b.flying = false; b.on = true;
    for (const p of [17.2, 18.0, 24.3, 29.0]) { const d = ts - p; if (d > 0 && d < 0.32) b.peck = Math.max(b.peck, Math.sin((Math.PI * d) / 0.32)); }
    for (const p of [16.0, 21.4, 25.5, 28.2]) { const d = ts - p; if (d > 0 && d < 0.4) b.flick = Math.max(b.flick, Math.sin((Math.PI * d) / 0.4)); }
    b.fd = ts > 22.4 && ts < 27.4 ? 1 : -1;
    const ARR = 9.0, GONE = 37.5;
    if (ts >= LAND_T && ts < LEAVE_T) { b.x = px; b.y = py; return; }
    if (ts >= ARR && ts < LAND_T) {
      const u0 = (ts - ARR) / (LAND_T - ARR), u = 1 - (1 - u0) * (1 - u0);
      const p0x = 5.2, p0y = 5.9, p1x = 2.6, p1y = 5.4;
      b.x = (1 - u) * (1 - u) * p0x + 2 * u * (1 - u) * p1x + u * u * px;
      b.y = (1 - u) * (1 - u) * p0y + 2 * u * (1 - u) * p1y + u * u * py + 0.05 * Math.sin(TAU * 3 * ts) * (1 - u0);
      b.flying = true; b.fd = -1; b.flap = u0 > 0.88 ? 0.9 : Math.sin(TAU * 7 * ts);
      return;
    }
    if (ts >= LEAVE_T && ts < GONE) {
      const u0 = (ts - LEAVE_T) / (GONE - LEAVE_T), u = Math.pow(u0, 1.5);
      const p1x = px + 0.9, p1y = py + 1.3, p2x = 6.5, p2y = 6.6;
      b.x = (1 - u) * (1 - u) * px + 2 * u * (1 - u) * p1x + u * u * p2x;
      b.y = (1 - u) * (1 - u) * py + 2 * u * (1 - u) * p1y + u * u * p2y;
      b.flying = true; b.fd = 1; b.flap = Math.sin(TAU * 8 * ts);
      return;
    }
    b.on = false;
  }

  /** Draw the whole figure with its ground point at cell (ox, oy). fog dims far figures. */
  draw(cv: Canvas, st: FigStyle, ox: number, oy: number, pr: number, pc: number, fog: number) {
    this.ox = ox; this.oy = oy; this.pr = pr; this.pc = pc;
    this.drawArms(cv, fog);
    this.drawBody(cv, st, fog);
    this.drawScarfBand(cv, st, fog);
    this.drawNose(cv, fog);
    this.drawHat(cv, st, fog);
    this.drawScarfTails(cv, st, fog);
    if (st.lantern) this.drawLantern(cv);
    if (st.bird && this.bird.on) this.drawBird(cv);
  }

  /** Light a surface point with normal n; writes colour to tmp and returns brightness. */
  private shade(px: number, py: number, pz: number, nx: number, ny: number, nz: number, alb: Rgb, keyGain: number): number {
    const cl = cloudLight(px + this.cloudX, py, this.ts0);
    const vx = this.lx - px, vy = this.ly - py, vz = this.lz - pz;
    const dd = vx * vx + vy * vy + vz * vz;
    const ndl = (nx * vx + ny * vy + nz * vz) / Math.sqrt(dd + 1e-6);
    const diff = ndl > 0 ? (ndl * this.li * keyGain) / (1 + 0.2 * dd) : 0;
    const rd = nx * RIMX + ny * RIMY;
    const e = 1 - (nz > 0 ? nz : 0);
    const rim = rd > 0 ? rd * e * e * 0.95 * cl : 0;
    const fm = nx * 0.45 + ny * 0.55 + nz * 0.7;
    const amb = (0.09 + 0.05 * ny + (fm > 0 ? fm * 0.3 : 0)) * cl;
    const t = this.tmp;
    t[0] = alb[0] * (amb * SNOW_AMB[0] + diff * KEY[0] + rim * RIM[0]);
    t[1] = alb[1] * (amb * SNOW_AMB[1] + diff * KEY[1] + rim * RIM[1]);
    t[2] = alb[2] * (amb * SNOW_AMB[2] + diff * KEY[2] + rim * RIM[2]);
    return 0.36 * t[0] + 0.46 * t[1] + 0.18 * t[2];
  }

  private drawBody(cv: Canvas, st: FigStyle, fog: number) {
    const { sx, sy, sr, ox, oy, pr, pc, m } = this;
    const cols = cv.cols;
    const minX = Math.min(sx[0] - R0, sx[1] - R1, sx[2] - R2) - 0.4, maxX = Math.max(sx[0] + R0, sx[1] + R1, sx[2] + R2) + 0.4;
    const c0 = Math.max(0, Math.floor(ox + minX * pc)), c1 = Math.min(cols - 1, Math.ceil(ox + maxX * pc));
    const r0 = Math.max(0, Math.floor(oy - (sy[2] + R2) * pr - 1)), r1 = Math.min(cv.rows - 1, Math.floor(oy - 0.01));
    if (c0 > c1 || r0 > r1) return;
    const alb: Rgb = [0.96, 0.97, 1.0];
    const t = this.tmp;
    const cby = Math.cos(this.bodyYaw), sby = Math.sin(this.bodyYaw);
    const hatch = st.lantern ? 1 : 0.7;
    for (let r = r0; r <= r1; r++) {
      const y = (oy - (r + 0.5)) / pr;
      for (let c = c0; c <= c1; c++) {
        const x = (c + 0.5 - ox) / pc;
        let best = -1, bz = -1, z2 = -1, bdx = 0, bdy = 0, inside = 0;
        for (let s = 0; s < 3; s++) {
          const dx = x - sx[s], dy = y - sy[s], d2 = dx * dx + dy * dy, rr = sr[s] * sr[s];
          if (d2 < rr) {
            const z = Math.sqrt(rr - d2);
            inside++;
            if (z > bz) { z2 = bz; bz = z; best = s; bdx = dx; bdy = dy; } else if (z > z2) z2 = z;
          }
        }
        const i = r * cols + c;
        if (best < 0) {
          // a mound of packed snow around the base
          const mx = (x - sx[0]) / 1.22;
          const hm = 0.16 * (1 - mx * mx);
          if (y < hm && mx > -1 && mx < 1) {
            const lum = this.shade(x, y, 0.6, mx * 0.4, 0.85, 0.35, alb, 0.75) * fog;
            const mh = ihash(Math.floor(x * pc + 4096), Math.floor(y * pr + 4096));
            if (lum > 0.05) cv.set(i, (y > hm - 0.6 / pr) ? (mh > 0.5 ? C.under : C.dot) : mh * lum > 0.12 ? C.colon : mh > 0.6 ? C.comma : C.dot, t[0] * fog + 0.03, t[1] * fog + 0.04, t[2] * fog + 0.07);
          }
          continue;
        }
        const rad = sr[best];
        const nx = bdx / rad, ny = bdy / rad, nz = bz / rad;
        // coal features
        let coal = 0;
        if (best === 2) {
          const hx = m[0] * nx + m[3] * ny + m[6] * nz, hy = m[1] * nx + m[4] * ny + m[7] * nz, hz = m[2] * nx + m[5] * ny + m[8] * nz;
          for (let e = 0; e < 2; e++) {
            const E = EYES[e];
            if (hx * E[0] + hy * E[1] + hz * E[2] > COS_EYE) {
              const G = GLINT[e];
              coal = hx * G[0] + hy * G[1] + hz * G[2] > COS_GLINT ? 2 : 1;
            }
          }
          if (!coal) for (let k = 0; k < MOUTH.length; k++) { const M = MOUTH[k]; if (hx * M[0] + hy * M[1] + hz * M[2] > COS_MOUTH) { coal = 3; break; } }
        } else {
          const bx = cby * nx - sby * nz, bzz = sby * nx + cby * nz;
          const list = best === 1 ? BUTTONS_M : BUTTONS_B;
          for (let k = 0; k < 2; k++) { const B = list[k]; if (bx * B[0] + ny * B[1] + bzz * B[2] > (best === 1 ? COS_BTN_M : COS_BTN_B)) coal = 1; }
        }
        if (coal) {
          if (nz < 0.25) continue;
          if (coal === 2) cv.set(i, C.quote, 0.95 * fog, 0.95 * fog, 1.0 * fog);
          else cv.clearCell(i);
          continue;
        }
        let lum = this.shade(x, y, bz, nx, ny, nz, alb, 1);
        const tex = 0.78 + 0.44 * noise2(nx * 6.5 + best * 11.7 + 40, ny * 6.5 + nz * 4.1 + 40);
        lum *= tex;
        const R = t[0] * tex * fog, G = t[1] * tex * fog, B = t[2] * tex * fog;
        lum *= fog;
        const rho = Math.sqrt(bdx * bdx + bdy * bdy) / rad;
        const edge = rho > 1 - 1.15 / (rad * pr);
        if (edge && inside === 1) {
          // silhouette: a line glyph along the outline, lit by the rim or the key
          let gl = lineGlyph(bdy * pr, bdx * pc);
          const eh = ihash(Math.floor(y * pr + 4096), Math.floor(x * pc + 4096) * 3 + best);
          if (gl === C.pipe) gl = eh < 0.3 ? (bdx < 0 ? C.lp : C.rp) : eh < 0.45 ? (bdx < 0 ? C.lb : C.rb) : C.pipe;
          else if (gl !== C.dash && eh < 0.3) gl = bdx < 0 ? C.lp : C.rp;
          const k = 0.35 + 1.1 * lum;
          cv.set(i, gl, R * 1.2 + 0.08 * k, G * 1.2 + 0.1 * k, B * 1.1 + 0.16 * k);
          continue;
        }
        if (inside > 1 && bz - z2 < 0.9 / pr) {
          // the crease where two balls meet
          cv.set(i, C.under, 0.16 * fog, 0.22 * fog, 0.42 * fog);
          continue;
        }
        if (lum < 0.2) {
          // form shading on the shadow side: strokes along the meridians of the ball, crossed along the
          // parallels where it is darkest, cool blue, with a few cold sparkles
          const q = lum / 0.2, dark = 1 - q;
          const sh = ihash(Math.floor((nx + 1) * 40) + best * 991, Math.floor((ny + 1) * 40));
          if (sh > 0.986) {
            const tw = Math.sin((5 + (Math.floor(sh * 7000) % 11)) * W * this.ts + sh * 70);
            if (tw > 0.45) { cv.set(i, tw > 0.85 ? C.star : C.plus, 0.55 * fog, 0.72 * fog, 1.0 * fog); continue; }
          }
          const sp = rad * pr * 0.42;
          const lon = Math.atan2(nx, nz), lat = Math.asin(ny > 1 ? 1 : ny < -1 ? -1 : ny);
          let fm = lon * sp + this.ts0 * 0.75; fm -= Math.floor(fm);
          const k = (0.3 + 0.9 * q) * fog * hatch;
          if (fm < 0.3 + 0.25 * dark) {
            cv.set(i, lineGlyph(-nx * ny * pc, -(1 - ny * ny) * pr), 0.2 * k, 0.34 * k, 0.78 * k);
            continue;
          }
          if (dark > 0.5) {
            let fl = lat * sp + this.ts0 * 0.5; fl -= Math.floor(fl);
            if (fl < 0.3) { cv.set(i, C.dash, 0.14 * k, 0.24 * k, 0.6 * k); continue; }
          }
          if (q > 0.45 && sh > 0.55) cv.set(i, C.dot, 0.18 * k, 0.3 * k, 0.7 * k);
          continue;
        }
        if (lum > 0.42) {
          const h = ihash(Math.floor((nx + 1) * 36) + best * 997, Math.floor((ny + 1) * 36));
          if (h > 0.982) {
            const tw = Math.sin((7 + Math.floor(h * 4000) % 9) * W * this.ts + h * 90);
            if (tw > 0.55) { cv.set(i, C.star, 1, 1, 1); continue; }
          }
        }
        const dh = ihash(Math.floor(x * pc + 4096), Math.floor(y * pr + 4096)) - 0.5;
        const lg = 1 - Math.exp(-lum * 2.5) + dh * 0.12;
        cv.set(i, rampGlyph(lg), R * 1.1 + 0.03, G * 1.1 + 0.04, B * 1.05 + 0.07);
      }
    }
  }

  private drawArms(cv: Canvas, fog: number) {
    const a = this.arm, { ox, oy, pr, pc } = this;
    const X = (x: number) => ox + x * pc, Y = (y: number) => oy - y * pr;
    for (let s = 0; s < 2; s++) {
      const o = s * 6;
      for (let seg = 0; seg < 2; seg++) {
        const x0 = a[o + seg * 2], y0 = a[o + seg * 2 + 1], x1 = a[o + seg * 2 + 2], y1 = a[o + seg * 2 + 3];
        const lit = this.stickLight((x0 + x1) / 2, (y0 + y1) / 2);
        const R = (0.36 + 0.5 * lit) * fog, G = (0.22 + 0.32 * lit) * fog, B = (0.13 + 0.12 * lit) * fog;
        cv.line(X(x0), Y(y0), X(x1), Y(y1), -1, R, G, B);
        if (seg === 0 && pr > 9) cv.line(X(x0), Y(y0) + 0.6, X(x1), Y(y1) + 0.55, -1, R * 0.6, G * 0.6, B * 0.6);
      }
      // twigs
      const sg = s === 0 ? -1 : 1;
      const ex = a[o + 2], ey = a[o + 3], tx = a[o + 4], ty = a[o + 5];
      const mx = ex + (tx - ex) * 0.45, my = ey + (ty - ey) * 0.45;
      const lit = this.stickLight(tx, ty);
      const R = (0.4 + 0.5 * lit) * fog, G = (0.25 + 0.3 * lit) * fog, B = (0.15 + 0.1 * lit) * fog;
      const sw = 0.03 * Math.sin(9 * W * this.ts + s);
      cv.line(X(mx), Y(my), X(mx + sg * 0.06 + sw), Y(my + 0.24), -1, R, G, B);
      cv.line(X(tx), Y(ty), X(tx + sg * 0.17 + sw), Y(ty + 0.13), -1, R, G, B);
      cv.line(X(tx - sg * 0.05), Y(ty - 0.02), X(tx + sg * 0.15), Y(ty - 0.1 + sw), -1, R, G, B);
    }
  }
  private stickLight(x: number, y: number): number {
    const dx = this.lx - x, dy = this.ly - y;
    const v = this.li / (1 + 2.5 * (dx * dx + dy * dy));
    return v > 1 ? 1 : v;
  }

  private drawScarfBand(cv: Canvas, st: FigStyle, fog: number) {
    const { ox, oy, pr, pc } = this;
    const ncx = this.neckX, ncy = this.neckY, wS = 0.53, th = 0.1;
    const c0 = Math.max(0, Math.floor(ox + (ncx - wS) * pc)), c1 = Math.min(cv.cols - 1, Math.ceil(ox + (ncx + wS) * pc));
    const r0 = Math.max(0, Math.floor(oy - (ncy + th) * pr)), r1 = Math.min(cv.rows - 1, Math.ceil(oy - (ncy - th - 0.07) * pr));
    const t = this.tmp;
    const sc = st.scarf, sp = st.stripe;
    for (let r = r0; r <= r1; r++) {
      const y = (oy - (r + 0.5)) / pr;
      for (let c = c0; c <= c1; c++) {
        const x = (c + 0.5 - ox) / pc;
        const dx = x - ncx;
        const q = dx / wS;
        if (q <= -1 || q >= 1) continue;
        const front = Math.sqrt(1 - q * q);
        const dyc = y - (ncy - 0.06 * front);
        const v = dyc / th;
        if (v <= -1 || v >= 1 || Math.abs(q) > 1 - 0.18 * v * v) continue;
        let nx = q, ny = v * 0.55, nz = front;
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
        const ang = Math.asin(q);
        const stripe = (Math.floor(ang * 3.2 + 20) % 3) === 0;
        const alb = stripe ? sp : sc;
        let lum = this.shade(x, y, nz * wS, nx, ny, nz, alb, 1.15);
        lum = lum * fog;
        const k = 0.25 + 0.9 * Math.min(1, lum * 1.6);
        const R = Math.min(1, t[0] * 1.5 + alb[0] * 0.18) * fog, G = Math.min(1, t[1] * 1.5 + alb[1] * 0.18) * fog, B = Math.min(1, t[2] * 1.5 + alb[2] * 0.18) * fog;
        // knit: chevrons anchored to the scarf, so they travel with it
        const kc = Math.floor(c - (ox + ncx * pc)) & 1;
        const edge = v > 0.72 || v < -0.72;
        const gl = edge ? C.tilde : lum > 0.5 ? rampGlyph(lum) : kc ? C.back : C.slash;
        cv.set(r * cv.cols + c, gl, R * k + 0.02, G * k, B * k);
      }
    }
    // the knot at the front left
    const kx = ncx - 0.22, ky = ncy - 0.06;
    const kr = 0.1;
    for (let r = Math.floor(oy - (ky + kr) * pr); r <= Math.ceil(oy - (ky - kr) * pr); r++) for (let c = Math.floor(ox + (kx - kr) * pc); c <= Math.ceil(ox + (kx + kr) * pc); c++) {
      if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
      const x = (c + 0.5 - ox) / pc, y = (oy - (r + 0.5)) / pr;
      const dx = (x - kx) / kr, dy = (y - ky) / kr, d2 = dx * dx + dy * dy;
      if (d2 >= 1) continue;
      const nz = Math.sqrt(1 - d2);
      const lum = this.shade(x, y, 0.6, dx, dy, nz, sc, 1.2) * fog;
      cv.set(r * cv.cols + c, d2 > 0.55 ? C.O : rampGlyph(lum * 1.2), Math.min(1, t[0] * 1.5 + sc[0] * 0.2) * fog, t[1] * 1.5 * fog, t[2] * 1.5 * fog);
    }
  }

  private drawScarfTails(cv: Canvas, st: FigStyle, fog: number) {
    const { ox, oy, pr, pc } = this;
    const P = this.tail;
    const sc = st.scarf, sp = st.stripe;
    const t = this.tmp;
    for (let j = 0; j < 2; j++) {
      const n = j === 0 ? 8 : 6, segL = j === 0 ? 0.11 : 0.1;
      let px = this.neckX - (j === 0 ? 0.27 : 0.15), py = this.neckY - 0.1;
      const o = j * 24;
      P[o] = px; P[o + 1] = py;
      for (let i = 0; i < n; i++) {
        const w = tab(WIND, this.ts - 0.07 * i - j * 0.15);
        const wd = w - 0.12;
        const defl = Math.atan(wd * (0.85 + 0.11 * i));
        const fl = (0.05 + 0.16 * Math.min(1.5, Math.max(0, w - 0.3))) * Math.sin(96 * W * this.ts - 0.95 * i + j * 1.7);
        const ang = -Math.PI / 2 + defl + fl + (j === 0 ? -0.05 : 0.12);
        px += segL * Math.cos(ang); py += segL * Math.sin(ang);
        P[o + (i + 1) * 2] = px; P[o + (i + 1) * 2 + 1] = py;
      }
      // ribbon
      let along = 0;
      for (let i = 0; i < n; i++) {
        const x0 = P[o + i * 2], y0 = P[o + i * 2 + 1], x1 = P[o + i * 2 + 2], y1 = P[o + i * 2 + 3];
        const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1e-6;
        const ux = dx / len, uy = dy / len, qx = -uy, qy = ux;
        const twist = 0.9 * Math.sin(64 * W * this.ts - 0.7 * i + j * 2.0);
        const hw = 0.085 * (0.45 + 0.55 * Math.abs(Math.cos(twist))) * (i === n - 1 ? 0.9 : 1);
        const ns = Math.max(2, Math.ceil(len * pr * 2.2));
        const nw = Math.max(1, Math.ceil(hw * pr * 2.4));
        const edgeG = lineGlyph(dx * pc, -dy * pr);
        const nnx = Math.sin(twist), nnz = Math.abs(Math.cos(twist));
        for (let a = 0; a < ns; a++) {
          const f = a / ns;
          const cx = x0 + dx * f, cy = y0 + dy * f;
          const sAl = along + len * f;
          const stripe = (Math.floor(sAl / 0.15) % 3) === 2;
          const alb = stripe ? sp : sc;
          for (let b = -nw; b <= nw; b++) {
            const wv = (b / nw) * hw;
            const x = cx + qx * wv, y = cy + qy * wv;
            const lum = this.shade(x, y, 0.5, nnx, 0.1, nnz, alb, 1.15) * fog;
            const k = 0.3 + 0.9 * Math.min(1, lum * 1.6);
            const R = Math.min(1, t[0] * 1.5 + alb[0] * 0.18) * fog * k, G = Math.min(1, t[1] * 1.5 + alb[1] * 0.18) * fog * k, B = Math.min(1, t[2] * 1.5 + alb[2] * 0.18) * fog * k;
            const gl = Math.abs(b) === nw ? edgeG : rampGlyph(0.25 + lum);
            cv.put(ox + x * pc, oy - y * pr, gl, R, G, B);
          }
        }
        along += len;
      }
      // fringe
      const ex = P[o + n * 2], ey = P[o + n * 2 + 1], qx0 = P[o + n * 2] - P[o + n * 2 - 2], qy0 = P[o + n * 2 + 1] - P[o + n * 2 - 1];
      const ql = Math.hypot(qx0, qy0) || 1;
      const ux = qx0 / ql, uy = qy0 / ql;
      for (let f = -2; f <= 2; f++) {
        const bx = ex - uy * f * 0.035, by = ey + ux * f * 0.035;
        const wig = 0.04 * Math.sin(130 * W * this.ts + f * 1.3 + j);
        const tx = bx + ux * 0.11 - uy * wig, ty = by + uy * 0.11 + ux * wig;
        cv.line(ox + bx * pc, oy - by * pr, ox + tx * pc, oy - ty * pr, -1, sp[0] * 0.8 * fog, sp[1] * 0.75 * fog, sp[2] * 0.7 * fog);
      }
    }
  }

  private drawNose(cv: Canvas, fog: number) {
    const { m, ox, oy, pr, pc, sx, sy } = this;
    // base and tip directions in the head frame -> local
    const bdx = m[1] * 0.03 + m[2], bdy = m[4] * 0.03 + m[5], bdz = m[7] * 0.03 + m[8];
    if (bdz < -0.1) return;
    const tl = Math.hypot(0, -0.14, 1);
    const tdx = (m[1] * -0.14 + m[2]) / tl, tdy = (m[4] * -0.14 + m[5]) / tl, tdz = (m[7] * -0.14 + m[8]) / tl;
    const hx = sx[2], hy = sy[2];
    const bx = hx + bdx * R2 * 0.94, by = hy + bdy * R2 * 0.94;
    const L = R2 + 0.44;
    const tx = hx + tdx * L, ty = hy + tdy * L;
    void tdz;
    const dxs = (tx - bx) * pc, dys = -(ty - by) * pr;
    const lenCells = Math.hypot(dxs, dys);
    const n = Math.max(3, Math.ceil(lenCells * 2) + 2);
    const tipG = lineGlyph(dxs, dys);
    for (let a = 0; a <= n; a++) {
      const q = a / n;
      const x = bx + (tx - bx) * q, y = by + (ty - by) * q;
      const rad = 0.075 * (1 - q) + 0.008;
      const rc = rad * pc, rr = rad * pr;
      const c0 = Math.floor(ox + x * pc - rc), c1 = Math.floor(ox + x * pc + rc), r0 = Math.floor(oy - y * pr - rr), r1 = Math.floor(oy - y * pr + rr);
      const ring = (Math.floor(q * 6) & 1) === 1;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
        const ddx = (c + 0.5 - ox) / pc - x, ddy = (oy - (r + 0.5)) / pr - y;
        const d2 = (ddx * ddx + ddy * ddy) / (rad * rad + 1e-6);
        if (d2 > 1.15 && !(r === Math.floor(oy - y * pr) && c === Math.floor(ox + x * pc))) continue;
        const side = Math.min(1, Math.sqrt(d2));
        const lit = Math.max(0, -ddx / (rad + 1e-6)) * 0.5 + 0.35 + 0.25 * (1 - side);
        const lum = Math.min(1, lit * (0.6 + 0.5 * this.li / 1.25));
        const gl = q > 0.62 && lenCells > 3 ? tipG : ring && lenCells > 3 ? C.eq : rampGlyph(0.35 + lum * 0.6);
        cv.set(r * cv.cols + c, gl, (0.55 + 0.5 * lum) * fog, (0.22 + 0.25 * lum) * fog, 0.04 * fog);
      }
    }
  }

  private drawHat(cv: Canvas, st: FigStyle, fog: number) {
    const { ox, oy, pr, pc, sx, sy } = this;
    const a = this.hatA;
    const ca = Math.cos(a), sa = Math.sin(a);
    const hx = sx[2] - sa * R2 * 0.84, hy = sy[2] + ca * R2 * 0.84 + this.hatLift;
    const ext = 0.78;
    const c0 = Math.max(0, Math.floor(ox + (hx - ext) * pc)), c1 = Math.min(cv.cols - 1, Math.ceil(ox + (hx + ext) * pc));
    const r0 = Math.max(0, Math.floor(oy - (hy + ext) * pr)), r1 = Math.min(cv.rows - 1, Math.ceil(oy - (hy - 0.12) * pr));
    const t = this.tmp;
    const cols = cv.cols;
    const felt: Rgb = [0.2, 0.19, 0.28];
    for (let r = r0; r <= r1; r++) {
      const y = (oy - (r + 0.5)) / pr;
      for (let c = c0; c <= c1; c++) {
        const x = (c + 0.5 - ox) / pc;
        const dx = x - hx, dy = y - hy;
        const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        const i = r * cols + c;
        if (st.hat === 0) {
          // top hat: brim, crown, band and a sprig of holly
          if (v > -0.06 && v < 0.05 && Math.abs(u) < 0.5 - 2 * Math.max(0, Math.abs(v) - 0.03)) {
            const lum = this.shade(x, y, 0.3, u * 0.6, v > 0 ? 0.8 : -0.4, 0.5, felt, 1.2) * fog;
            const k = 0.5 + 1.2 * lum;
            cv.set(i, Math.abs(u) > 0.44 || (Math.floor(u * pc + 40) % 3 === 0) ? C.dash : C.eq, (t[0] * 2 + 0.1) * k * fog, (t[1] * 2 + 0.1) * k * fog, (t[2] * 2 + 0.16) * k * fog);
            continue;
          }
          const hw = 0.29 + 0.03 * Math.max(0, v - 0.05);
          if (v >= 0.05 && v < 0.6 && Math.abs(u) < hw) {
            const nx = u / hw, nz = Math.sqrt(Math.max(0, 1 - nx * nx));
            const band = v < 0.15;
            const top = v > 0.6 - 0.8 / pr;
            const alb = band ? st.scarf : felt;
            const lum = this.shade(x, y, nz * hw, nx, top ? 0.9 : 0, top ? 0.3 : nz, alb, 1.25) * fog;
            const k = 0.45 + 1.3 * lum;
            let gl: number;
            if (top) gl = C.under;
            else if (Math.abs(nx) > 1 - 1.3 / (hw * pc)) gl = C.pipe;
            else if (band) gl = C.eq;
            else gl = band ? C.eq : rampGlyph(0.74 + lum * 0.3 + (ihash(Math.floor(u * pc + 999), Math.floor(v * pr + 999)) - 0.5) * 0.12);
            if (band && u < -0.09 && u > -0.22) {
              // holly: two leaves and a berry
              const hu = (u + 0.155) / 0.065, hv = (v - 0.1) / 0.06;
              if (hu * hu + hv * hv < 1) { cv.set(i, hu < 0 ? C.lc : C.rc, 0.15 * fog, 0.75 * fog, 0.35 * fog); continue; }
            }
            cv.set(i, gl, (t[0] * 2 + alb[0] * 0.1) * k * fog, (t[1] * 2 + alb[1] * 0.1) * k * fog, (t[2] * 2 + alb[2] * 0.15) * k * fog);
            continue;
          }
          // berries above the band
          if (Math.abs(u + 0.17) < 0.035 && Math.abs(v - 0.19) < 0.04) cv.set(i, C.o, 1 * fog, 0.15 * fog, 0.12 * fog);
        } else {
          // knitted cap with a bobble
          const capH = 0.48, capW = 0.52;
          const bob = 0.04 * Math.sin(11 * W * this.ts) + this.wind * 0.03;
          const bu = u - 0.04 - bob, bv = v - capH - 0.06;
          if (bu * bu + bv * bv < 0.1 * 0.1) {
            const lum = this.shade(x, y, 0.4, bu * 8, bv * 8, 0.5, st.stripe, 1.2) * fog;
            cv.set(i, rampGlyph(0.3 + lum), (t[0] * 1.4 + 0.15) * fog, (t[1] * 1.4 + 0.15) * fog, (t[2] * 1.4 + 0.15) * fog);
            continue;
          }
          if (v > -0.04 && v < capH) {
            const qv = Math.max(0, v) / capH;
            const hw = capW * Math.sqrt(Math.max(0, 1 - qv * qv));
            if (Math.abs(u) < hw) {
              const nx = u / capW, ny = qv;
              const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
              const cuff = v < 0.12;
              const alb = cuff ? st.stripe : st.scarf;
              const lum = this.shade(x, y, nz * 0.5, nx, ny, nz, alb, 1.2) * fog;
              const k = 0.35 + 1.1 * lum;
              const rib = Math.floor((u * pc) + 50) & 1;
              const gl = Math.abs(u) > hw - 1.1 / pc ? lineGlyph(ny * pr, nx * pc) : cuff ? C.eq : rib ? C.pipe : rampGlyph(0.2 + lum);
              cv.set(i, gl, Math.min(1, t[0] * 1.5 + alb[0] * 0.15) * k * fog, Math.min(1, t[1] * 1.5 + alb[1] * 0.15) * k * fog, Math.min(1, t[2] * 1.5 + alb[2] * 0.15) * k * fog);
            }
          }
        }
      }
    }
  }

  private drawLantern(cv: Canvas) {
    const { ox, oy, pr, pc } = this;
    const L = this.lant;
    const px = L[0], py = L[1], phi = L[2], len = L[3];
    const sp = Math.sin(phi), cp = Math.cos(phi);
    const tx = px + sp * len, ty = py - cp * len;
    cv.line(ox + px * pc, oy - py * pr, ox + tx * pc, oy - ty * pr, -1, 0.45, 0.4, 0.32);
    const cx = px + sp * (len + 0.17), cy = py - cp * (len + 0.17);
    const hw = 0.12, hh = 0.17;
    const ext = 0.26;
    const fl = 0.012 * Math.sin(53 * W * this.ts) + 0.01 * Math.sin(89 * W * this.ts + 1);
    for (let r = Math.floor(oy - (cy + ext) * pr); r <= Math.ceil(oy - (cy - ext) * pr); r++) {
      for (let c = Math.floor(ox + (cx - ext) * pc); c <= Math.ceil(ox + (cx + ext) * pc); c++) {
        if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
        const x = (c + 0.5 - ox) / pc, y = (oy - (r + 0.5)) / pr;
        const dx = x - cx, dy = y - cy;
        const u = dx * cp + dy * sp, v = -dx * sp + dy * cp;
        const i = r * cv.cols + c;
        if (v > hh - 0.04 && v < hh + 0.09 && Math.abs(u) < hw + 0.02 - (v - hh + 0.04) * 1.1) {
          cv.set(i, v > hh + 0.04 ? C.caret : (Math.floor(u * pc + 99 + this.ts * 0.6) & 1) ? C.eq : C.dash, 0.85, 0.6, 0.25); continue;
        }
        if (v < -hh + 0.04 && v > -hh - 0.04 && Math.abs(u) < hw + 0.01) { cv.set(i, (Math.floor(u * pc + 99 + this.ts * 0.6) & 1) ? C.eq : C.under, 0.75, 0.5, 0.2); continue; }
        if (Math.abs(v) <= hh - 0.04 && Math.abs(u) < hw) {
          if (Math.abs(u) > hw - 0.035) { cv.set(i, C.pipe, 0.8, 0.55, 0.22); continue; }
          const fx = u / 0.05, fy = (v + 0.02 - fl) / 0.085;
          const fd = fx * fx + fy * fy;
          if (fd < 0.35) cv.set(i, C.at, 1, 0.98, 0.85);
          else if (fd < 1) cv.set(i, C.dollar, 1, 0.82, 0.4);
          else cv.set(i, C.colon, 0.95, 0.6, 0.22);
        }
      }
    }
  }

  private drawBird(cv: Canvas) {
    const { ox, oy, pr, pc } = this;
    const b = this.bird;
    const fd = b.fd;
    const bx = b.x, by = b.y;
    const BW = 0.15, BH = 0.095;
    const hcx = bx + fd * 0.125, hcy = by + 0.08 - b.peck * 0.07;
    const hr = 0.068;
    const ext = 0.3;
    const back: Rgb = [0.55, 0.42, 0.32], breast: Rgb = [1.0, 0.4, 0.14], belly: Rgb = [0.9, 0.85, 0.75];
    for (let r = Math.floor(oy - (by + ext) * pr); r <= Math.ceil(oy - (by - ext) * pr); r++) {
      for (let c = Math.floor(ox + (bx - ext) * pc); c <= Math.ceil(ox + (bx + ext) * pc); c++) {
        if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
        const x = (c + 0.5 - ox) / pc, y = (oy - (r + 0.5)) / pr;
        const dx = (x - bx) / BW, dy = (y - by) / BH;
        const i = r * cv.cols + c;
        const hdx = (x - hcx) / hr, hdy = (y - hcy) / hr;
        if (hdx * hdx + hdy * hdy < 1) {
          const ey = hdy - 0.25, ex = hdx * fd - 0.2;
          if (ex * ex + ey * ey < 0.12) { cv.set(i, C.dot, 0.9, 0.9, 0.9); continue; }
          const lum = 0.55 + 0.35 * hdy;
          cv.set(i, C.at, back[0] * (0.6 + lum), back[1] * (0.6 + lum), back[2] * (0.6 + lum));
          continue;
        }
        if (dx * dx + dy * dy < 1) {
          const front = dx * fd > -0.15 && dy < 0.35;
          const alb = dy < -0.55 ? belly : front ? breast : back;
          const lum = 0.5 + 0.35 * dy + 0.15 * dx * fd;
          const gl = alb === belly ? C.o : alb === breast ? (dx * dx + dy * dy > 0.6 ? C.lp + (fd > 0 ? 1 : 0) : C.pct) : dy > 0.6 ? C.under : C.eight;
          cv.set(i, gl, alb[0] * (0.55 + 0.6 * lum), alb[1] * (0.55 + 0.6 * lum), alb[2] * (0.55 + 0.6 * lum));
        }
      }
    }
    // beak
    cv.put(ox + (hcx + fd * 0.09) * pc, oy - (hcy - 0.01) * pr, fd > 0 ? C.gt : C.lt, 1, 0.78, 0.3);
    // tail
    const ta = 0.35 + b.flick * 0.6;
    cv.line(ox + (bx - fd * 0.1) * pc, oy - (by + 0.01) * pr, ox + (bx - fd * 0.25) * pc, oy - (by + 0.01 + 0.15 * Math.sin(ta)) * pr, -1, 0.5, 0.38, 0.3);
    if (b.flying) {
      const f = b.flap;
      for (const off of [-0.03, 0.04]) {
        cv.line(ox + (bx + off) * pc, oy - (by + 0.03) * pr, ox + (bx + off - fd * 0.1) * pc, oy - (by + 0.03 + 0.2 * f) * pr, -1, 0.65, 0.5, 0.38);
      }
    } else {
      // feet on the stick
      cv.put(ox + bx * pc, oy - (by - BH - 0.02) * pr, C.pipe, 0.5, 0.35, 0.25);
    }
  }
}

/** Shoulder, elbow, tip of one arm from offsets, swung by angle w about the shoulder. */
function setArm(a: Float64Array, o: number, sx: number, sy: number, ex: number, ey: number, tx: number, ty: number, w: number) {
  const c = Math.cos(w), s = Math.sin(w);
  a[o] = sx; a[o + 1] = sy;
  const e1x = ex * c - ey * s, e1y = ex * s + ey * c;
  a[o + 2] = sx + e1x; a[o + 3] = sy + e1y;
  const t1x = tx * c - ty * s, t1y = tx * s + ty * c;
  a[o + 4] = a[o + 2] + t1x; a[o + 5] = a[o + 3] + t1y;
}
