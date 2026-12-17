// Original scene for this project (not derived from any other work).
// Black hole: a thin accretion disk around a black hole, seen almost edge-on. The far side of the disk is
// bent over the top and under the bottom of the shadow, a thin photon ring hugs the shadow, the side that
// comes towards us is brighter and bluer and the receding side dim and red. The disk turns (each ring at
// its own speed, carried by the letters), dust spirals in, jets leave the poles, background stars are
// pulled into arcs around the hole, and on wide canvases a companion star feeds the disk through a stream.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.ts';
import { TAU, mulberry32 } from '../../kit/math.ts';
import { Canvas, rampGlyph, lineGlyph, C } from './canvas.ts';
import { LOOP, W, BC, wrapTime, rOf, project, noise2p, ihash, heat } from './lens.ts';

const PAINT: PaintStyle = { near: 0.62, far: 0.55, rays: 0.08, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };

const RIN = 3, ROUT = 9.5;
const KS = 11.5;
const FLOW = Uint8Array.from([...".-~=#" + ".'//%" + ".`\\\\%" + ".:!|#"].map((ch) => ch.charCodeAt(0) - 32));
const STAR = Uint8Array.from([...'.:=o0O8@'].map((ch) => ch.charCodeAt(0) - 32)); // lens strength for the background sky (Einstein radius about 3.4)
const M_TEX = 8; // texture repeats around the disk
const Q_TEX = 8; // lattice steps per repeat
const TURNS = 4; // turns per loop at the inner edge

class BlackHole implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private cv = new Canvas();
  private cols: number; private rows: number;
  private S0: number;
  private flag: Uint8Array;
  private col3 = new Float64Array(3);
  private pt = new Float64Array(3);
  // per frame
  private S = 1; private ci = 0.2; private si = 0.98; private cr = 1; private sr = 0; private cx = 0; private cy = 0; private tt = 0;
  private hasCompanion: boolean;
  private seedPh: number;
  private dust: Float32Array; // per particle: arm, phase, height phase, brightness

  constructor(o: SceneOptions) {
    this.cols = o.cols; this.rows = o.rows;
    // the disk (radius ~11.5) spans the width of a 16:9 screen and its lensed far side ~65% of the height
    this.S0 = Math.min(o.rows * 0.07, o.cols / (1.5 * 2 * 4.0));
    this.flag = new Uint8Array(o.cols * o.rows);
    this.hasCompanion = o.cols / (1.5 * this.S0) > 30;
    const rnd = mulberry32((o.seed * 977 + 31) >>> 0);
    this.seedPh = rnd() * TAU;
    const n = 3 * Math.round(15 + (150 * o.cols * o.rows) / (190 * 106));
    this.dust = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { this.dust[i * 4] = i % 3; this.dust[i * 4 + 1] = rnd(); this.dust[i * 4 + 2] = rnd() * TAU; this.dust[i * 4 + 3] = 0.5 + 0.5 * rnd(); }
  }

  render(t: number, g: Grid) {
    const tt = wrapTime(t);
    this.tt = tt;
    const cv = this.cv;
    cv.bind(g);
    this.flag.fill(0);
    // slow camera: tilt, roll and a breath of zoom, all on loop harmonics
    const inc = 1.355 + 0.075 * Math.sin(W * tt + this.seedPh) + 0.025 * Math.sin(2 * W * tt + 1.0);
    this.ci = Math.cos(inc); this.si = Math.sin(inc);
    const roll = 0.085 * Math.sin(W * tt + 0.7) + 0.03 * Math.sin(3 * W * tt);
    this.cr = Math.cos(roll); this.sr = Math.sin(roll);
    this.S = this.S0 * (1 + 0.035 * Math.sin(2 * W * tt + 0.3));
    this.cx = this.cols / 2 + 1.2 * Math.cos(W * tt); this.cy = this.rows / 2 + 0.8 * Math.sin(W * tt);
    this.drawField(cv);
    this.drawJets(cv);
    if (this.hasCompanion) { this.drawCompanion(cv, 0.32, 0.36, 1.2, 0.6, 0); this.drawCompanion(cv, Math.PI - 0.55, 0.42, 0.9, -0.4, 1); }
    this.drawDust(cv);
  }

  /** screen cell -> camera frame (X right, Y up) in Rs */
  private toCam(c: number, r: number, out: Float64Array) {
    const X = (c + 0.5 - this.cx) / (1.5 * this.S), Y = (this.cy - (r + 0.5)) / this.S;
    out[0] = X * this.cr + Y * this.sr; out[1] = -X * this.sr + Y * this.cr;
  }
  /** camera frame -> screen cell (fractional) */
  private toScreen(X: number, Y: number, out: Float64Array) {
    const xs = X * this.cr - Y * this.sr, ys = X * this.sr + Y * this.cr;
    out[0] = this.cx + xs * 1.5 * this.S; out[1] = this.cy - ys * this.S;
  }

  /** Disk light at radius r, azimuth phi: returns brightness and sets col3. */
  private disk(r: number, phi: number): number {
    const tt = this.tt;
    // differential rotation: blend two integer rotation counts so every ring closes the loop
    const nC = TURNS * M_TEX * Math.pow(RIN / Math.max(r, 2.2), 1.5);
    const n0 = Math.floor(nC), f = nC - n0;
    const u0 = (phi / TAU) * M_TEX * Q_TEX;
    const v = r * 5.5;
    const sh0 = (n0 * Q_TEX * tt) / LOOP, sh1 = ((n0 + 1) * Q_TEX * tt) / LOOP;
    const a0 = 0.62 * noise2p(u0 - sh0, v, Q_TEX) + 0.38 * noise2p(2 * (u0 - sh0), v * 2.3 + 40, 2 * Q_TEX);
    const a1 = 0.62 * noise2p(u0 - sh1, v, Q_TEX) + 0.38 * noise2p(2 * (u0 - sh1), v * 2.3 + 40, 2 * Q_TEX);
    const tex = a0 + (a1 - a0) * f;
    // Doppler boost from the orbital speed, gravitational redshift
    const beta = Math.sqrt(0.5 / Math.max(1.2, r - 1));
    const b = beta > 0.6 ? 0.6 : beta;
    const gam = 1 / Math.sqrt(1 - b * b);
    const los = -this.si * Math.cos(phi);
    const dop = 1 / (gam * (1 - b * los));
    const gg = dop * Math.sqrt(Math.max(0.05, 1 - 1 / r));
    let emis = Math.pow(RIN / r, 3.0) * (0.35 + 0.65 * (1 - Math.exp(-(r - RIN + 0.25) * 1.6)));
    if (r < RIN) emis = 0.3 * Math.exp(-(RIN - r) * 2.2);
    if (r > ROUT - 1.5) emis *= Math.max(0, (ROUT - r) / 1.5);
    const band = noise2p(r * 2.4, 3.3, 256);
    emis *= 0.35 + 0.9 * band * band;
    const g2 = gg * gg;
    const I = emis * g2 * Math.sqrt(gg) * (0.22 + 2.6 * tex * tex * tex);
    heat(Math.pow(RIN / Math.max(r, RIN), 0.55) * gg * 1.05, this.col3);
    return 1 - Math.exp(-I * 8.5);
  }

  private drawField(cv: Canvas) {
    const cols = this.cols, rows = this.rows, S = this.S;
    const ci = this.ci, si = this.si, tt = this.tt;
    const ringW = Math.max(0.05, 0.62 / S);
    const p = this.pt;
    const col = this.col3;
    const cs = 1 / S;
    const flag = this.flag;
    const rot1 = ((TAU / 6) * tt) / LOOP, rot2 = (-(TAU / 5) * tt) / LOOP;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        this.toCam(c, r, p);
        const X = p[0], Y = p[1];
        const b = Math.sqrt(X * X + Y * Y) + 1e-9;
        const ct = X / b, st = Y / b;
        const i = r * cols + c;
        // primary image of the disk
        const psi = Math.atan2(ci, -st * si);
        const rd = b < 30 ? rOf(b, psi) : 400;
        const front = psi < Math.PI / 2;
        if (rd > 2.2 && rd < ROUT && (front || b > BC)) {
          const sp = Math.sin(psi), cp = Math.cos(psi);
          const phi = Math.atan2(sp * st * ci - cp * si, sp * ct);
          const lum = this.disk(rd, phi);
          if (lum > 0.09) {
            // the flow direction on screen: perpendicular to the screen gradient of the disk radius
            const r2 = rOf(b * 1.02, psi);
            const psiU = Math.atan2(ci, -Math.min(1, st + 0.02) * si);
            const r3 = rOf(b, psiU);
            const gr = (r2 - rd) / (0.02 * b), ga = ((r3 - rd) * ct) / (0.02 * b);
            const gx = gr * ct - ga * st, gy = gr * st + ga * ct;
            const sx = gx * this.cr - gy * this.sr, sy = gx * this.sr + gy * this.cr;
            const dg = lineGlyph(-sy * 1.5, -sx);
            const fam = dg === C.dash ? 0 : dg === C.slash ? 1 : dg === C.back ? 2 : 3;
            const dh = ihash(Math.floor(rd * 9), Math.floor(((phi + 7) * 40) / (1 + rd * 0.1))) - 0.5;
            const lv = Math.max(0, Math.min(4, Math.floor(lum * 5.2 + dh * 0.9)));
            const gl = FLOW[fam * 5 + lv];
            const k = 0.25 + 0.95 * lum;
            cv.set(i, gl, col[0] * k, col[1] * k, col[2] * k);
            flag[i] = front ? 1 : 2;
            continue;
          }
        }
        if (b < BC) { flag[i] = 3; continue; }
        // photon ring: a thin bright line with gaps that run around it
        const dr = b - BC;
        if (dr < ringW) {
          const th = Math.atan2(st, ct);
          const run = noise2p((th / TAU) * 32 - (2 * 32 * tt) / LOOP, 5.5, 32);
          const k = (0.45 + 0.55 * run) * (0.7 - 0.3 * ct);
          flag[i] = 4;
          if (run < 0.3) continue;
          const sxx = -st * this.cr - ct * this.sr, syy = -st * this.sr + ct * this.cr;
          cv.set(i, run > 0.75 ? C.star : lineGlyph(sxx * 1.5, -syy), 1.0 * k, 0.9 * k, 0.7 * k + 0.1);
          continue;
        }
        // secondary image: the whole disk squeezed into a band just outside the ring
        if (dr < ringW + 0.55) {
          const r2 = RIN + ((dr - ringW) / 0.55) * (ROUT - RIN) * 0.8;
          const sp = Math.sin(psi), cp = Math.cos(psi);
          const phi = Math.atan2(sp * st * ci - cp * si, sp * ct) + Math.PI;
          const lum = this.disk(r2, phi) * 0.75;
          if (lum > 0.05) {
            flag[i] = 4;
            const k = 0.2 + 0.9 * lum;
            const tg = lineGlyph((-st * this.cr - ct * this.sr) * 1.5, -(-st * this.sr + ct * this.cr));
            const fam = tg === C.dash ? 0 : tg === C.slash ? 1 : tg === C.back ? 2 : 3;
            cv.set(i, FLOW[fam * 5 + Math.min(4, Math.floor(lum * 5.5))], col[0] * k, col[1] * k, col[2] * k);
            continue;
          }
        }
        // background stars, pulled into arcs by the lens
        const beta = b - KS / b;
        const fr = 1 + KS / (b * b), ft = Math.abs(beta) / b;
        const bx = beta * ct, by = beta * st;
        let best = 0, arc = false;
        for (let L = 0; L < 2; L++) {
          const R = Math.abs(beta);
          if (R < 1e-6) continue;
          const bi = Math.floor(R / (L === 0 ? 1.7 : 2.3));
          const m = 5 + ((bi * 3 + L * 2) % 6);
          const sp = L === 0 ? 0.85 : 1.15;
          const rot = (L === 0 ? rot1 : rot2) * (6 / m) * ((bi & 1) ? -1 : 1) + ihash(bi, L + 11) * TAU;
          let a = Math.atan2(by, bx) - rot;
          const wsec = TAU / m;
          a -= wsec * Math.floor(a / wsec);
          const qx = R * Math.cos(a), qy = R * Math.sin(a);
          const ix = Math.floor(qx / sp), iy = Math.floor(qy / sp);
          const h = ihash(ix + L * 7919 + bi * 104729, iy);
          if (h < 0.9) continue;
          const h2 = ihash(iy + 31, ix * 3 + L);
          const sx = (ix + 0.15 + 0.7 * h2) * sp, sy = (iy + 0.15 + 0.7 * ((h * 37) % 1)) * sp;
          const dx = sx - qx, dy = sy - qy;
          const urx = qx / R, ury = qy / R;
          const drr = dx * urx + dy * ury, dtt = -dx * ury + dy * urx;
          const rs = 0.004 + 0.012 * (h - 0.9) * 10;
          const er = cs * fr * 0.36 + rs, et = cs * Math.max(ft, 0.02) * 0.36 + rs;
          if ((drr * drr) / (er * er) + (dtt * dtt) / (et * et) < 1) {
            const mag = Math.min(3, 1 / Math.max(0.05, fr * ft));
            const tw = 0.75 + 0.25 * Math.sin((5 + Math.floor(h2 * 7)) * W * tt + h * 50);
            const v = (0.25 + 0.6 * (h - 0.9) * 10) * tw * (0.6 + 0.4 * mag);
            if (v > best) { best = v; arc = ft < 0.45; }
          }
        }
        if (best > 0.05) {
          const k = Math.min(1, best);
          const gl = arc ? lineGlyph((-st * this.cr - ct * this.sr) * 1.5, -(-st * this.sr + ct * this.cr)) : k > 0.75 ? C.star : k > 0.45 ? C.plus : C.dot;
          cv.set(i, gl, 0.7 * k + 0.05, 0.78 * k + 0.05, k);
        }
      }
    }
  }

  /** Put a 3D point (disk frame coords x along e1, y along e2, z along the axis) through the lens. */
  private put3(x: number, y: number, z: number, out: Float64Array): number {
    const ci = this.ci, si = this.si;
    // camera frame: e1 = (1,0,0), e2 = (0, ci, -si), N = (0, si, ci)
    const px = x, py = y * ci + z * si, pz = -y * si + z * ci;
    if (!project(px, py, pz, out)) return -1;
    const b = out[2];
    if (pz < 0 && b < BC + 0.05) return -1;
    this.toScreen(out[0], out[1], out);
    return pz;
  }

  private drawDust(cv: Canvas) {
    const d = this.dust, n = d.length / 4;
    const tt = this.tt, o = this.pt;
    const col = this.col3;
    const wide = this.cols / (1.5 * this.S);
    const rMax = Math.max(16, Math.min(44, wide * 0.62));
    const spin = (TAU * tt) / LOOP;
    for (let i = 0; i < n; i++) {
      const arm = d[i * 4], ph = d[i * 4 + 1], hp = d[i * 4 + 2], br = d[i * 4 + 3];
      let s = (3 * tt) / LOOP + ph;
      s -= Math.floor(s);
      const r = RIN + (rMax - RIN) * Math.pow(1 - s, 1.7);
      const phi = (arm * TAU) / 3 + spin + 2.3 * TAU * Math.pow(s, 1.35) + hp * 0.06;
      const h = 0.5 * (r / rMax) * Math.sin(hp + 6 * s);
      const z = this.put3(r * Math.cos(phi), r * Math.sin(phi), h, o);
      if (z === -1) continue;
      const c = o[0], rr = o[1];
      if (c < 0 || rr < 0 || c >= this.cols || rr >= this.rows) continue;
      const idx = Math.floor(rr) * this.cols + Math.floor(c);
      if (z < 0 && (this.flag[idx] === 1 || this.flag[idx] === 3)) continue;
      const los = -this.si * Math.cos(phi);
      const beta = Math.min(0.6, Math.sqrt(0.5 / Math.max(1.2, r - 1)));
      const g = 1 / (1 - beta * los);
      const T = Math.pow(RIN / r, 0.6);
      heat(0.3 + T * g * 0.9, col);
      const v = Math.min(1, (0.45 + 0.7 * T * g) * br);
      const gl = v > 0.8 ? C.star : v > 0.6 ? C.plus : v > 0.42 ? C.quote : C.dot;
      cv.put(c, rr, gl, col[0] * v + 0.05, col[1] * v + 0.04, col[2] * v + 0.05);
    }
  }

  private drawJets(cv: Canvas) {
    const tt = this.tt, o = this.pt;
    const N = 90;
    const len = Math.min(40, Math.max(14, this.rows / this.S));
    for (let jet = 0; jet < 2; jet++) {
      const sg = jet === 0 ? 1 : -1;
      for (let j = 0; j < N; j++) {
        let s = (5 * tt) / LOOP + j / N;
        s -= Math.floor(s);
        const h = 1.3 + len * Math.pow(s, 1.35);
        const hj = ihash(j, jet);
        const a = j * 2.4 + h * 0.45 + this.seedPh;
        const rad = (0.05 + 0.05 * hj) * h;
        const z = this.put3(rad * Math.cos(a), rad * Math.sin(a), sg * h, o);
        if (z === -1) continue;
        const c = o[0], rr = o[1];
        if (c < 0 || rr < 0 || c >= this.cols || rr >= this.rows) continue;
        const idx = Math.floor(rr) * this.cols + Math.floor(c);
        if (z < 0 && (this.flag[idx] === 1 || this.flag[idx] === 2)) continue;
        const fade = (1 - s) * (sg > 0 ? 1 : 0.7);
        const knot = j % 6 === 0;
        const k = Math.min(1, (knot ? 1.5 : 1.0) * fade);
        if (k < 0.06) continue;
        // direction of the jet on screen
        const ax = 0, ay = this.si * sg;
        const sx = ax * this.cr - ay * this.sr, sy = ax * this.sr + ay * this.cr;
        const gl = knot ? (k > 0.75 ? C.at : k > 0.4 ? C.star : C.plus) : lineGlyph(sx * 1.5, -sy);
        cv.put(c, rr, gl, (0.5 + 0.4 * s) * k + 0.05, (0.75 - 0.3 * s) * k + 0.05, 1.0 * k + 0.05);
        if (knot && k > 0.5) { cv.put(c, rr - sg * 1, lineGlyph(sx * 1.5, -sy), 0.4 * k, 0.6 * k, 0.9 * k); }
      }
    }
  }

  private drawCompanion(cv: Canvas, ang0: number, rf: number, rad: number, zoff: number, idx: number) {
    const tt = this.tt, o = this.pt;
    const ang = ang0 + 0.05 * Math.sin(W * tt + 1.3 + idx * 2);
    const Rc = Math.min(26, (this.cols / (1.5 * this.S)) * rf);
    const ccx = Rc * Math.cos(ang), ccy = Rc * Math.sin(ang);
    if (this.put3(ccx, ccy, zoff, o) === -1) return;
    const sc = o[0], sr = o[1];
    if (sc < -40 || sc > this.cols + 40) return;
    // the hole's direction on screen
    const hx0 = this.cx - sc, hy0 = this.cy - sr;
    const hl = Math.hypot(hx0 / 1.5, hy0) || 1;
    const ux = hx0 / 1.5 / hl, uy = hy0 / hl; // unit towards the hole (in row units)
    const R = rad * this.S;
    const ext = R * 2.2;
    const spin = (TAU * 2 * tt) / LOOP;
    for (let r = Math.max(0, Math.floor(sr - ext)); r <= Math.min(this.rows - 1, Math.ceil(sr + ext)); r++) {
      for (let c = Math.max(0, Math.floor(sc - ext * 1.5)); c <= Math.min(this.cols - 1, Math.ceil(sc + ext * 1.5)); c++) {
        const dx = (c + 0.5 - sc) / 1.5, dy = r + 0.5 - sr;
        const al = dx * ux + dy * uy, pe = -dx * uy + dy * ux;
        // a star pulled into a teardrop towards the hole
        const stretch = al > 0 ? 1 + 0.55 * (al / R) : 1;
        const qa = al / (R * stretch), qp = pe / R;
        const d2 = qa * qa + qp * qp;
        const i = r * this.cols + c;
        if (d2 >= 1) {
          // a thin corona of glowing dots that turns
          if (d2 < 1.9) {
            const th = Math.atan2(qp, qa);
            const cn = noise2p(((th + spin) / TAU) * 32, d2 * 4, 32);
            const k = (1.9 - d2) * cn * 0.55;
            if (k > 0.12) cv.set(i, k > 0.3 ? C.quote : C.dot, 0.45 * k, 0.6 * k, k);
          }
          continue;
        }
        const mu = Math.sqrt(1 - d2);
        const cell = noise2p(((Math.atan2(qp, qa) + spin) / TAU) * 16, mu * 5, 16);
        // limb darkened, white-hot core, the side facing the hole heated and brighter
        const lum = (0.25 + 0.75 * Math.pow(mu, 0.55)) * (0.82 + 0.28 * cell) + Math.max(0, qa) * 0.15;
        const core = mu * mu;
        const i2 = Math.max(0, Math.min(7, Math.floor(lum * 8.2 + (ihash(c - Math.floor(sc), r - Math.floor(sr)) - 0.5) * 1.4)));
        const gl = d2 > 0.82 ? lineGlyph(-qp * 1.5, qa) : STAR[i2];
        const k = 0.3 + 0.8 * lum;
        const warm = Math.max(0, qa) * 0.35;
        cv.set(i, gl, (0.42 + 0.58 * core + warm) * k, (0.6 + 0.4 * core + warm * 0.4) * k, k);
        this.flag[i] = 5;
      }
    }
    const col = this.col3;
    // the stream from the inner point into the disk rim, and a tidal tail trailing behind the star
    const N = 120;
    for (let j = 0; j < N; j++) {
      let s = (4 * tt) / LOOP + j / N;
      s -= Math.floor(s);
      const tail = j % 3 === 2;
      let rs: number, phi: number, zz: number;
      if (!tail) {
        rs = (Rc - rad * 1.15) - (Rc - rad * 1.15 - (ROUT - 0.5)) * s;
        phi = ang - 0.06 + 0.95 * Math.pow(s, 1.3) + 0.04 * Math.sin(j * 1.7);
        zz = zoff * (1 - s);
      } else {
        rs = Rc + rad * 1.1 + 7 * s;
        phi = ang - 0.32 * s * s - 0.03 * Math.sin(j * 1.3);
        zz = zoff + 0.4 * s;
      }
      const z = this.put3(rs * Math.cos(phi), rs * Math.sin(phi), zz, o);
      if (z === -1) continue;
      if (o[0] < 0 || o[1] < 0 || o[0] >= this.cols || o[1] >= this.rows) continue;
      const fi = Math.floor(o[1]) * this.cols + Math.floor(o[0]);
      if (this.flag[fi] === 5) continue;
      if (tail) {
        const k = 0.55 * (1 - s);
        if (k < 0.08) continue;
        cv.put(o[0], o[1], s < 0.3 ? C.tilde : C.dot, 0.45 * k, 0.62 * k, k);
        continue;
      }
      heat(1.4 - 0.75 * s, col);
      const k = 0.5 + 0.25 * Math.sin(j * 2.1 + s * 9);
      cv.put(o[0], o[1], s > 0.92 ? C.star : (j & 3) === 0 ? C.tilde : C.dot, col[0] * k, col[1] * k, col[2] * k);
    }
  }

}

export const scene: SceneDef = { id: 'black-hole', name: 'Black hole', create: (o) => new BlackHole(o) };
