// Original scene for this project (not derived from any other work).
// The world around the snowman: a night sky with drifting stars and a moon behind passing wisps, misty
// mountains, a snow field in perspective (drift relief, the lantern's warm pool and the snowman's shadow,
// glints, spindrift that runs with the wind), pines that sway, cabins with lit windows and chimney smoke,
// and on wide canvases more snowmen along the field.
import { mulberry32, TAU } from '../../kit/math.ts';
import { Canvas, rampGlyph, lineGlyph, C } from './canvas.ts';
import { glyphId } from '../../kit/math.ts';
const GROUND = Uint8Array.from([...'.,:;~=+xo%8'].map(glyphId));
const MOON = Uint8Array.from([...'.:=o0O8@'].map(glyphId));
import { LOOP, W, OSC, WIND, tab, noise2, noise2p, ihash, cloudLight } from './tables.ts';
import type { View } from './view.ts';
import type { FigStyle, Rgb } from './figure.ts';

export const enum Kind { Pine = 0, Cabin = 1, Figure = 2 }
export interface Obj { kind: Kind; X: number; D: number; H: number; w: number; seed: number; style?: FigStyle }

const SCARVES: [Rgb, Rgb][] = [
  [[0.15, 0.72, 0.68], [0.92, 0.92, 0.85]],
  [[1.0, 0.72, 0.18], [0.75, 0.2, 0.12]],
  [[0.32, 0.5, 1.0], [0.95, 0.95, 1.0]],
  [[0.85, 0.25, 0.55], [0.98, 0.9, 0.8]],
  [[0.35, 0.82, 0.38], [0.95, 0.3, 0.2]],
];

export class Land {
  objs: Obj[] = [];
  private stars: Float32Array;
  /** window lights on the ground: X, D, intensity (per frame) */
  lights = new Float64Array(3 * 64);
  nLights = 0;

  constructor(private cols: number, private rows: number, v: View, seed: number) {
    const rnd = mulberry32((seed * 7919 + 1013) >>> 0);
    const half = (D: number) => (D * (cols / 2 + 10)) / v.pc + 0.7 * (D + 1);
    // more snowmen along the field (only reached on wide canvases)
    let fi = 0;
    for (const side of [-1, 1]) {
      let X = 9.5 + rnd() * 2;
      while (X < half(2.1) + 1.5) {
        const D = 1.75 + rnd() * 0.5;
        const sc = SCARVES[(fi + Math.floor(rnd() * 5)) % SCARVES.length];
        this.objs.push({ kind: Kind.Figure, X: side * X, D, H: 0, w: 2, seed: fi, style: { scarf: sc[0], stripe: sc[1], hat: (fi + (side > 0 ? 1 : 0)) % 2 === 0 ? 1 : 0, lantern: true, bird: false, phase: rnd() * LOOP, look: 0.5 + 0.5 * rnd(), light: [side * -2.4, 2.6, 1.6, 0.6] } });
        fi++;
        X += 9 + rnd() * 5;
      }
    }
    // cabins
    const cabins: Obj[] = [];
    {
      let X = -half(5.5) - 4 + rnd() * 5;
      while (X < half(5.5) + 4) {
        const D = 3.8 + rnd() * 1.8;
        if (Math.abs(X) > 3.2 * (D / 4)) cabins.push({ kind: Kind.Cabin, X, D, H: 1.7 + rnd() * 0.3, w: 1.4 + rnd() * 0.4, seed: Math.floor(rnd() * 1e6) });
        X += 11 + rnd() * 8;
      }
    }
    this.objs.push(...cabins);
    // pines in several depth rows
    for (const D0 of [3.2, 4.7, 6.3, 8.6, 11.5, 15]) {
      let X = -half(D0 + 0.6) - 2 + rnd() * 2;
      while (X < half(D0 + 0.6) + 2) {
        const D = D0 + rnd() * 0.6;
        let ok = true;
        for (const cb of cabins) if (Math.abs(X - cb.X) < cb.w + 1.2 && Math.abs(D - cb.D) < 1.6) ok = false;
        for (const f of this.objs) if (f.kind === Kind.Figure && Math.abs(X - f.X) < 2.5 && D < 3) ok = false;
        if (D0 < 3 && Math.abs(X) < 2.5) ok = false;
        if (ok) this.objs.push({ kind: Kind.Pine, X, D, H: (2.3 + rnd() * 3.4) * (D0 > 10 ? 1.4 : 1), w: 0, seed: Math.floor(rnd() * 1e6) });
        X += (2.2 + rnd() * 4.5) * Math.sqrt(D0 / 3);
      }
    }
    this.objs.sort((a, b) => b.D - a.D);
    // stars
    const n = Math.round((cols * rows) / 170);
    this.stars = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      this.stars[i * 5] = rnd() * cols; this.stars[i * 5 + 1] = rnd(); this.stars[i * 5 + 2] = rnd() * TAU;
      this.stars[i * 5 + 3] = 1 + rnd() * 2.2; this.stars[i * 5 + 4] = rnd();
    }
  }

  // ---------------------------------------------------------------- sky
  drawSky(cv: Canvas, v: View, tt: number) {
    const cols = this.cols;
    const hr = v.hr;
    const skyShift = v.hx + v.a * v.pc;
    // stars: each on a small circle (never parked), twinkling
    const st = this.stars;
    for (let s = 0; s < st.length; s += 5) {
      const ph = st[s + 2], rad = st[s + 3], h = st[s + 4];
      let x = st[s] + skyShift + rad * Math.cos(W * tt + ph);
      x -= cols * Math.floor(x / cols);
      const y = st[s + 1] * (hr - 2) + rad * 0.6 * Math.sin(W * tt + ph);
      if (y < 0 || y >= hr - 1) continue;
      const tw = 0.5 + 0.5 * Math.sin((3 + Math.floor(h * 9)) * W * tt + ph * 3);
      const k = (0.15 + 0.45 * tw) * (0.5 + h);
      const gl = h > 0.8 && tw > 0.7 ? C.plus : h > 0.93 && tw > 0.4 ? C.star : C.dot;
      cv.put(x, y, gl, 0.6 * k, 0.7 * k, k);
    }
    // moon
    const rm = Math.max(2.5, this.rows * 0.068);
    const off = Math.min(this.rows * 0.62, cols / 2 - rm * 1.5 - 3);
    const mx = v.cx0 + skyShift + off, my = Math.max(rm + 1, hr * 0.32 + v.hy);
    const r0 = Math.max(0, Math.floor(my - rm * 2.6)), r1 = Math.min(Math.floor(hr) - 1, Math.ceil(my + rm * 2.6));
    const c0 = Math.max(0, Math.floor(mx - rm * 3.9)), c1 = Math.min(cols - 1, Math.ceil(mx + rm * 3.9));
    const cloudShift = (16 * tt) / LOOP;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const dx = (c + 0.5 - mx) / 1.5 / rm, dy = (r + 0.5 - my) / rm;
      const d2 = dx * dx + dy * dy;
      const i = r * cols + c;
      // wisps of cloud passing in front
      const cl = noise2p((c - v.cx0 - skyShift) * 0.085 / Math.max(1, rm / 7) - cloudShift * 1, r * 0.33, 16);
      const rad2 = d2 / 6;
      const veil = cl > 0.6 && rad2 < 1 ? (cl - 0.6) * 2.5 * (1 - rad2) : 0;
      if (d2 < 1) {
        const nz = Math.sqrt(1 - d2);
        // gibbous, lit from the right
        const lit = dx * 0.62 + nz * 0.78 - dy * 0.05;
        const crater = noise2(dx * 2.6 + 30, dy * 2.6 + 30);
        let lum = lit > 0 ? (0.45 + 0.55 * lit) * (0.72 + 0.4 * crater) : 0.06;
        lum *= 1 - 0.7 * veil;
        const gl = d2 > 0.86 && lit > 0 ? lineGlyph(dy, -dx * 1.5) : MOON[Math.max(0, Math.min(7, Math.floor(lum * 8.5 + (ihash(Math.floor(c - mx + 999), Math.floor(r - my + 999)) - 0.5) * 2.2)))];
        cv.set(i, gl, 0.85 * lum + 0.04, 0.9 * lum + 0.05, lum + 0.08);
      } else if (veil > 0.05) {
        const near = Math.max(0, 1 - (Math.sqrt(d2) - 1) / 1.6);
        const k = 0.12 + 0.5 * near * veil;
        const wh = ihash(Math.floor((c - v.cx0 - skyShift) * 0.5 - cloudShift * 16), r);
        cv.set(i, veil > 0.5 ? C.tilde : wh < 0.25 ? C.under : wh < 0.4 ? C.tilde : C.dash, 0.5 * k, 0.6 * k, 0.85 * k);
      } else if (d2 < 2.3) {
        // a faint halo of dots that turns with the loop
        const ang = Math.atan2(dy, dx) + W * tt;
        const hh = noise2p((ang / TAU) * 16, Math.sqrt(d2) * 3 + 50, 16);
        if (hh > 0.62) { const k = (2.3 - d2) * 0.12; cv.set(i, C.dot, 0.6 * k, 0.7 * k, k); }
      }
    }
  }

  // ---------------------------------------------------------------- mountains under mist
  drawMountains(cv: Canvas, v: View, tt: number) {
    const D = 45, cols = this.cols;
    const hr = v.hr;
    const mist = (64 * tt) / LOOP;
    const k = D / v.pc;
    for (let c = 0; c < cols; c++) {
      const X = v.a + D * ((c + 0.5 - v.cx0 - v.hx) / v.pc - v.a);
      const h = mh(X);
      const top = v.row(h, D);
      const slope = (mh(X + k) - mh(X - k)) * 0.5 * (v.pr / D); // rows per column, up positive
      const facing = slope < 0 ? Math.min(1, -slope * 1.5) : 0; // slopes falling to the right face the moon
      const rs = Math.max(0, Math.floor(top)), re = Math.min(this.rows - 1, Math.floor(hr));
      for (let r = rs; r <= re; r++) {
        const i = r * cols + c;
        const depth = r + 0.5 - top;
        const m = noise2p(X * 0.3 - mist, r * 0.45 + 7, 64);
        if (r === rs) {
          if (m > 0.32) {
            const kk = 0.16 + 0.3 * facing;
            cv.set(i, m > 0.7 ? C.tilde : lineGlyph(1, -slope), 0.55 * kk, 0.65 * kk, kk);
          } else cv.clearCell(i);
          continue;
        }
        const fade = Math.exp(-depth * 0.22);
        const lum = (0.05 + 0.18 * facing) * fade + 0.07 * m * (1 - fade);
        if (lum * (0.5 + m) > 0.07) cv.set(i, m > 0.66 ? C.colon : C.dot, 0.5 * lum * 2, 0.6 * lum * 2, lum * 2.3);
        else cv.clearCell(i);
      }
    }
  }

  // ---------------------------------------------------------------- snow field
  drawGround(cv: Canvas, v: View, tt: number, LX: number, LD: number, LY: number, LI: number, heroX: number) {
    const cols = this.cols, rows = this.rows;
    const hr = v.hr;
    const wind = tab(WIND, tt);
    const drift = (64 * tt) / LOOP + 0.9 * tab(OSC, tt);
    const sdThr = 0.86 - 0.17 * Math.min(1.4, Math.max(0, wind - 0.3));
    const sdK = 0.35 + 0.35 * Math.min(1, wind);
    const LY2 = LY * LY;
    const lights = this.lights, nl = this.nLights;
    for (let r = Math.max(0, Math.floor(hr) + 1); r < rows; r++) {
      const den = r + 0.5 - hr;
      if (den < 0.4) continue;
      const D = (v.camHt * v.pr) / den;
      if (D > 60) continue;
      const fog = D > 1 ? Math.exp(-(D - 1) * 0.06) : 1;
      const k = D / v.pc;
      const X0 = v.a + D * ((0.5 - v.cx0 - v.hx) / v.pc - v.a);
      const Dq = Math.floor(D * 45);
      const dz = D - LD;
      const dz2 = dz * dz;
      for (let c = 0; c < cols; c++) {
        const X = X0 + c * k;
        const i = r * cols + c;
        const n1 = noise2(X * 0.42, D * 0.9);
        const n2 = noise2(X * 0.42 + 0.2, D * 0.9);
        const slope = (n1 - n2) * 6;
        let moon = (0.05 + 0.08 * n1 + 0.16 * (slope > 0 ? (slope < 1 ? slope : 1) : 0)) * fog * cloudLight(X, D * 0.6, tt);
        // lantern pool and shadow of the snowman
        const dx = X - LX;
        const q = dx * dx + dz2 + LY2;
        let pool = (LI * 0.95 * LY) / (q * Math.sqrt(q)) * 1.7;
        if (pool > 0.02) {
          // shadow: does the ray to the lantern pass the snowman?
          const sxp = heroX - X, szp = 1 - D, lx = LX - X, lz = LD - D;
          const ll = lx * lx + lz * lz + 1e-6;
          let s = (sxp * lx + szp * lz) / ll;
          if (s > 0 && s < 1) {
            const cx = X + lx * s - heroX, cz = D + lz * s - 1;
            const dist = Math.sqrt(cx * cx + cz * cz);
            const hgt = LY * s;
            const rad = hgt < 1.85 ? 0.95 : hgt < 3.0 ? 0.68 : 0.45;
            if (dist < rad) pool *= 0.12 + 0.88 * Math.max(0, (dist - rad * 0.75) / (rad * 0.25));
          } else s = 0;
        }
        let warmW = 0;
        for (let L = 0; L < nl; L++) {
          const ddx = X - lights[L * 3], ddz = D - lights[L * 3 + 1];
          if (ddx > 3 || ddx < -3 || ddz > 2.5 || ddz < -2.5) continue;
          const q2 = 1 + (ddx * ddx + ddz * ddz * 1.5) * 1.6;
          warmW += (lights[L * 3 + 2] * 0.5) / (q2 * q2);
        }
        warmW *= fog;
        const lum = moon + pool + warmW;
        // spindrift running with the wind
        const sd = noise2p(X * 1.6 - drift, D * 3.2, 64);
        if (sd > sdThr && D < 25) {
          const kk = sdK * fog * (0.6 + (sd - sdThr) * 3);
          cv.set(i, (Math.floor(X * 3) & 1) ? C.tilde : C.dash, 0.55 * kk + pool * 0.6, 0.65 * kk + pool * 0.45, 0.85 * kk + pool * 0.25);
          continue;
        }
        const h = ihash(Math.floor(X * 34), Dq);
        if (h > 0.9935 - Math.min(0.006, pool * 0.02) && D < 18) {
          const tw = Math.sin((4 + Math.floor(h * 1e5) % 9) * W * tt + h * 300);
          if (tw > 0.2) { const kk = 0.35 + 0.6 * tw * fog + pool; cv.set(i, tw > 0.75 ? C.star : C.plus, 0.8 * kk, 0.88 * kk, kk); continue; }
        }
        // a smooth dithered gradient in two letter classes: more and brighter dots where the light is
        const dens = lum < 0.05 ? 0 : Math.min(0.8, (lum - 0.05) * 2.0);
        if (h > dens) continue;
        const R = moon * 0.5 + pool * 1.0 + warmW * 1.0, G = moon * 0.62 + pool * 0.78 + warmW * 0.62, B = moon * 0.95 + pool * 0.5 + warmW * 0.3;
        const gl = lum > 0.3 && h < dens * 0.6 ? C.colon : C.dot;
        cv.set(i, gl, R * 1.5 + 0.03, G * 1.5 + 0.04, B * 1.5 + 0.07);
      }
    }
  }

  /** Window lights of the cabins in view (for the ground pass). */
  collectLights(v: View, tt: number) {
    this.nLights = 0;
    for (const o of this.objs) {
      if (o.kind === Kind.Figure) {
        const cc = v.col(o.X, o.D);
        if (cc < -60 || cc > this.cols + 60 || this.nLights >= 60) continue;
        const L = this.nLights++;
        this.lights[L * 3] = o.X - 1.6; this.lights[L * 3 + 1] = o.D - 0.4; this.lights[L * 3 + 2] = 1.3 * flicker(o.seed + 7, tt);
        continue;
      }
      if (o.kind !== Kind.Cabin) continue;
      const cc = v.col(o.X, o.D);
      if (cc < -60 || cc > this.cols + 60 || this.nLights >= 58) continue;
      for (const s of [-1, 1]) {
        const L = this.nLights++;
        this.lights[L * 3] = o.X + s * o.w * 0.55;
        this.lights[L * 3 + 1] = o.D - 0.6;
        this.lights[L * 3 + 2] = flicker(o.seed + s, tt);
      }
    }
  }

  // ---------------------------------------------------------------- pines
  drawPine(cv: Canvas, v: View, o: Obj, tt: number) {
    const D = o.D, H = o.H;
    const prD = v.pr / D, pcD = v.pc / D;
    const bc = v.col(o.X, D), br = v.row(0, D);
    const wMax = 0.42 * H;
    if (bc + wMax * pcD + 3 < 0 || bc - wMax * pcD - 3 > this.cols) return;
    const fog0 = Math.exp(-(D - 1) * 0.07);
    const wind = tab(WIND, tt - D * 0.05);
    const ph = (o.seed % 1000) * 0.0063;
    const sway = (wind * 0.045 + 0.02 * Math.sin((5 + (o.seed % 4)) * W * tt + ph)) * H;
    const rTop = Math.max(0, Math.floor(br - H * prD) - 1), rBot = Math.min(this.rows - 1, Math.floor(br));
    const cols = this.cols;
    const tiers = 4 + (o.seed % 2);
    const dy1 = 1 / prD;
    for (let r = rTop; r <= rBot; r++) {
      const y = (br - (r + 0.5)) / prD;
      if (y < 0) continue;
      const g = y / H;
      const so = sway * g * g;
      const w = pineW(y, H, tiers), wUp = pineW(y + dy1, H, tiers);
      const c0 = Math.max(0, Math.floor(bc + (so - w) * pcD)), c1 = Math.min(cols - 1, Math.ceil(bc + (so + w) * pcD));
      const gu = (y + dy1) / H, soU = sway * gu * gu;
      for (let c = c0; c <= c1; c++) {
        const x = (c + 0.5 - bc) / pcD - so;
        if (x <= -w || x >= w) continue;
        const i = r * cols + c;
        const fog = fog0 * cloudLight(o.X + x, y * 0.7, tt);
        if (y < 0.14 * H) { cv.set(i, ihash(Math.floor(y * 9), o.seed) < 0.5 ? C.pipe : C.l, 0.25 * fog, 0.17 * fog, 0.12 * fog); continue; }
        const xu = (c + 0.5 - bc) / pcD - soU;
        const q = x / w;
        if (Math.abs(xu) >= wUp || y + dy1 > H) {
          // snow lying on the bough: bright where it faces the moon
          const kk = (0.42 + 0.4 * Math.max(0, q)) * fog;
          const gl = Math.abs(q) < 0.3 ? (y + dy1 > H ? C.caret : C.under) : q < 0 ? C.slash : C.back;
          cv.set(i, gl, 0.72 * kk, 0.82 * kk, kk);
          continue;
        }
        if (Math.abs(q) > 1 - 1.1 / (w * pcD + 1e-6)) {
          const kk = (0.16 + 0.22 * Math.max(0, q)) * fog;
          cv.set(i, q < 0 ? C.slash : C.back, 0.25 * kk, 0.75 * kk, 0.7 * kk);
          continue;
        }
        const n = noise2(x * 3 + o.seed * 0.01, y * 2.5);
        const clump = ihash(Math.floor(x * 6) + o.seed, Math.floor(y * 5));
        if (clump > 0.86) { const kk = (0.3 + 0.35 * Math.max(0, q)) * fog; cv.set(i, clump > 0.95 ? C.o : C.star, 0.75 * kk, 0.85 * kk, kk); continue; }
        const lum = (0.07 + 0.2 * Math.max(0, q + 0.3) * n) * fog;
        if (lum < 0.05) continue;
        const ph2 = ihash(Math.floor(x * pcD + 2048), Math.floor(y * prD + 2048) + o.seed);
        cv.set(i, rampGlyph(lum * 1.4 + (ph2 - 0.5) * 0.22), 0.12 * lum * 4, 0.42 * lum * 4, 0.4 * lum * 4);
      }
    }
  }

  // ---------------------------------------------------------------- cabins
  drawCabin(cv: Canvas, v: View, o: Obj, tt: number) {
    const D = o.D, wall = o.H, hw = o.w, roof = 1.15;
    const prD = v.pr / D, pcD = v.pc / D;
    const bc = v.col(o.X, D), br = v.row(0, D);
    if (bc + (hw + 0.4) * pcD + 2 < 0 || bc - (hw + 0.4) * pcD - 2 > this.cols) return;
    const fog0 = Math.exp(-(D - 1) * 0.07);
    const cols = this.cols;
    const top = wall + roof;
    const chx0 = hw * 0.42, chx1 = hw * 0.68, chTop = top - 0.05;
    const rTop = Math.max(0, Math.floor(br - (top + 0.3) * prD) - 1), rBot = Math.min(this.rows - 1, Math.floor(br));
    const c0 = Math.max(0, Math.floor(bc - (hw + 0.35) * pcD)), c1 = Math.min(cols - 1, Math.ceil(bc + (hw + 0.35) * pcD));
    const fl0 = flicker(o.seed - 1, tt), fl1 = flicker(o.seed + 1, tt);
    for (let r = rTop; r <= rBot; r++) {
      const y = (br - (r + 0.5)) / prD;
      if (y < 0) continue;
      for (let c = c0; c <= c1; c++) {
        const x = (c + 0.5 - bc) / pcD;
        const i = r * cols + c;
        const fog = fog0 * cloudLight(o.X + x, y * 0.7, tt);
        // chimney
        if (x > chx0 && x < chx1 && y > wall + roof * 0.35 && y < chTop) {
          const capSnow = y > chTop - 1.2 / prD;
          const kk = fog * (capSnow ? 0.7 : 0.3);
          cv.set(i, capSnow ? C.under : C.hash, (capSnow ? 0.75 : 0.6) * kk, (capSnow ? 0.85 : 0.22) * kk, (capSnow ? 1 : 0.18) * kk);
          continue;
        }
        if (y >= wall - 0.05) {
          const rw = (hw + 0.3) * (1 - (y - wall + 0.05) / (roof + 0.05));
          if (Math.abs(x) < rw) {
            const edge = Math.abs(x) > rw - 1.1 / pcD;
            const eave = y < wall + 0.9 / prD;
            const kk = (0.4 + 0.35 * (x > 0 ? 1 : 0.4) + 0.15 * noise2(x * 4 + o.seed, y * 6)) * fog;
            const gl = edge ? (x < 0 ? C.slash : C.back) : eave ? C.under : rampGlyph(kk * 0.8);
            cv.set(i, gl, 0.68 * kk, 0.78 * kk, 0.95 * kk);
          }
          continue;
        }
        if (Math.abs(x) < hw) {
          // windows glow, logs elsewhere, a door in the middle
          const wy = y > wall * 0.38 && y < wall * 0.78;
          const wxl = Math.abs(x + hw * 0.55) < hw * 0.22, wxr = Math.abs(x - hw * 0.55) < hw * 0.22;
          if (wy && (wxl || wxr)) {
            const f = wxl ? fl0 : fl1;
            const cross = Math.abs(x - (wxl ? -1 : 1) * hw * 0.55) < 0.7 / pcD || Math.abs(y - wall * 0.58) < 0.6 / prD;
            const kk = f * (0.55 + 0.45 * fog);
            cv.set(i, cross ? C.plus : rampGlyph(0.35 + 0.6 * f), 1.0 * kk, 0.7 * kk, 0.3 * kk);
            continue;
          }
          if (Math.abs(x) < hw * 0.16 && y < wall * 0.7) { cv.set(i, C.pipe, 0.35 * fog, 0.22 * fog, 0.12 * fog); continue; }
          const log = Math.floor(y * 4.5) & 1;
          const kk = (0.14 + 0.06 * log + 0.06 * (x < 0 ? 1 : 0)) * fog;
          const lh = ihash(Math.floor(x * pcD + 999), Math.floor(y * 4.5) + o.seed);
          cv.set(i, log ? (lh < 0.7 ? C.eq : C.dash) : lh < 0.6 ? C.dash : lh < 0.8 ? C.under : C.tilde, 0.9 * kk, 0.58 * kk, 0.36 * kk);
          // window light falling on the snow at the foot of the wall
        }
      }
    }
    // chimney smoke
    const sx0 = (chx0 + chx1) / 2;
    const wind = tab(WIND, tt);
    for (let p = 0; p < 9; p++) {
      let life = (tt * 12) / LOOP + p / 9 + (o.seed % 97) * 0.01;
      life -= Math.floor(life);
      const yy = chTop + life * 2.4;
      const xx = sx0 + life * (0.6 + 1.4 * wind) + 0.15 * Math.sin(TAU * life * 2 + p);
      const kk = (1 - life) * 0.4 * fog0;
      if (kk < 0.04) continue;
      cv.put(bc + xx * pcD, br - yy * prD, life < 0.3 ? C.o : life < 0.65 ? C.tilde : C.dot, 0.6 * kk, 0.62 * kk, 0.7 * kk);
    }
  }
}

function pineW(y: number, H: number, tiers: number): number {
  const base = 0.14 * H;
  if (y < base) return 0.05 * H;
  if (y >= H) return 0;
  const g = (y - base) / (H - base);
  const local = g * tiers * 0.999;
  const q = local - Math.floor(local);
  const env = 0.38 * H * (1 - g) + 0.03 * H;
  return env * (1 - 0.5 * q);
}

/** Mountain height (units) along the far ridge. */
function mh(X: number): number {
  return 9 + 15 * noise2(X * 0.022 + 100, 3.3) + 5 * noise2(X * 0.07 + 7, 9.1);
}

/** Candle-like flicker on integer harmonics of the loop. */
function flicker(seed: number, tt: number): number {
  const a = (seed * 0.37) % 6.283;
  return 0.8 + 0.1 * Math.sin(23 * W * tt + a) + 0.06 * Math.sin(41 * W * tt + a * 2) + 0.04 * Math.sin(67 * W * tt + a * 3);
}
