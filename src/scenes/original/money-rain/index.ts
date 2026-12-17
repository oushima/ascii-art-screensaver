// Original scene for this project (not derived from any other work).
// Money rain: gold coins and banknotes fall through warm light at every depth, past giant coins that
// turn slowly in the foreground, onto a heap of coins that heaves and glints. Coins are ray-cast
// cylinders with an embossed relief; notes are rippling sheets; the heap is a marched height field.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { CW, CH } from '../../dragon/raster.js';
import { TAU, clamp, mulberry32 } from '../../kit/math.js';
import { Cam, DIST, GL, VIEW_H, h2, lineGlyph } from './cam.js';
import { drawCoin, setLight, COLTOP, COLS, type CoinPose } from './coin.js';
import { drawNote, type NotePose } from './note.js';
import { Pile, PILE_FRONT } from './pile.js';

const LOOP = 60;
const W = TAU / LOOP;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const PILE_BASE = -2.45;
const FOG = 0.075;
const SPARKS = 12;
const SPARK_LIFE = 1.1;

/** Half the visible height at depth d (world units), with a margin for the camera's drift. */
const halfH = (d: number) => (VIEW_H / 2) * (d / DIST) + 0.12 * d / DIST + 0.25;

class MoneyRain implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private cam: Cam;
  private pile: Pile;
  private viewW: number;
  private camK = 1;
  // rain coins
  private nC: number;
  private c: Float64Array; // per coin: CS fields
  // notes
  private nN: number;
  private n: Float64Array;
  // heroes
  private nH: number;
  private h: Float64Array;
  // dust
  private nD: number;
  private d: Float64Array;
  private pose: CoinPose = { x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 1, ex: 1, ey: 0, ez: 0, R: 1, T: 0.1, tint: 0, env: 0.35 };
  private note: NotePose = { x: 0, y: 0, z: 0, e1x: 1, e1y: 0, e1z: 0, e2x: 0, e2y: 0, e2z: 1, L: 0.3, b1: 0, p1: 0, b2: 0, p2: 0, b3: 0, hue: 0 };

  constructor(o: SceneOptions) {
    const { cols, rows } = o;
    this.cam = new Cam(cols, rows);
    const aspect = (cols * CW) / (rows * CH);
    this.viewW = VIEW_H * aspect;
    const rnd = mulberry32((o.seed ^ 0x6f1d) >>> 0);
    this.pile = new Pile(rnd() * 200, PILE_BASE);
    const widthK = Math.max(0.6, this.viewW / 4.8);

    // ---- falling coins
    this.nC = Math.round(95 * widthK);
    this.c = new Float64Array(this.nC * CS);
    for (let i = 0; i < this.nC; i++) {
      const o2 = i * CS;
      const near = rnd() < 0.12;
      const z = near ? -4.3 + rnd() * 2.6 : -1.4 + 11.5 * Math.pow(rnd(), 0.85);
      const d = z + DIST;
      const R = near ? 0.075 + rnd() * 0.05 : 0.085 + rnd() * 0.07;
      const hw = (this.viewW / 2) * (d / DIST) + 0.4;
      this.c[o2] = (rnd() * 2 - 1) * hw;
      this.c[o2 + 1] = z;
      this.c[o2 + 2] = R;
      const top = halfH(d) + R;
      const range = top - (z >= PILE_FRONT ? PILE_BASE + 0.4 : -top);
      const v = (near ? 2.2 : 1.5) + rnd() * 1.1;
      this.c[o2 + 3] = Math.max(1, Math.round((v * LOOP) / range));
      this.c[o2 + 4] = rnd();
      this.c[o2 + 5] = 0.05 + rnd() * 0.12; // sway
      this.c[o2 + 6] = 3 + Math.floor(rnd() * 6);
      this.c[o2 + 7] = rnd() * TAU;
      // spin axis (in the coin's plane) and the plane it turns in
      let sx = rnd() * 2 - 1, sy = rnd() * 2 - 1, sz = rnd() * 2 - 1;
      let l = Math.hypot(sx, sy, sz) || 1; sx /= l; sy /= l; sz /= l;
      // q1 perpendicular to s
      let qx = sy * 0 - sz * 1, qy = sz * 0 - sx * 0, qz = sx * 1 - sy * 0; // s x (0,1,0)
      l = Math.hypot(qx, qy, qz);
      if (l < 0.2) { qx = 0; qy = -sz; qz = sy; l = Math.hypot(qy, qz) || 1; }
      qx /= l; qy /= l; qz /= l;
      this.c[o2 + 8] = sx; this.c[o2 + 9] = sy; this.c[o2 + 10] = sz;
      this.c[o2 + 11] = qx; this.c[o2 + 12] = qy; this.c[o2 + 13] = qz;
      this.c[o2 + 14] = (rnd() < 0.5 ? -1 : 1) * (25 + Math.floor(rnd() * 50)); // turns per loop
      this.c[o2 + 15] = rnd() * TAU;
      this.c[o2 + 16] = rnd() < 0.1 ? 0.85 : 0; // a few silver coins
    }

    // ---- banknotes
    this.nN = Math.round(10 * widthK);
    this.n = new Float64Array(this.nN * NS);
    for (let i = 0; i < this.nN; i++) {
      const o2 = i * NS;
      const near = rnd() < 0.18;
      const z = near ? -3.6 + rnd() * 2 : -1.2 + 10 * Math.pow(rnd(), 0.9);
      const d = z + DIST;
      const L = 0.3 + rnd() * 0.08;
      const hw = (this.viewW / 2) * (d / DIST) + 0.3;
      this.n[o2] = (rnd() * 2 - 1) * hw;
      this.n[o2 + 1] = z;
      this.n[o2 + 2] = L;
      const top = halfH(d) + L;
      const range = top - (z >= PILE_FRONT ? PILE_BASE + 0.2 : -top);
      const v = 0.42 + rnd() * 0.3;
      this.n[o2 + 3] = Math.max(1, Math.round((v * LOOP) / range));
      this.n[o2 + 4] = rnd();
      this.n[o2 + 5] = 11 + Math.floor(rnd() * 9); // swings per loop
      this.n[o2 + 6] = rnd() * TAU;
      this.n[o2 + 7] = 0.18 + rnd() * 0.2; // swing width
      this.n[o2 + 8] = rnd() < 0.35 ? (rnd() < 0.5 ? -1 : 1) * (8 + Math.floor(rnd() * 10)) : 0; // tumbling turns per loop
      this.n[o2 + 9] = Math.floor(rnd() * 7) - 3; // slow yaw turns per loop
      this.n[o2 + 10] = rnd() * TAU;
      this.n[o2 + 11] = rnd();
      this.n[o2 + 12] = 3 + Math.floor(rnd() * 5);
    }

    // ---- hero coins: the big ones that turn slowly in front, and a few slow fallers behind
    const mainN = this.viewW > 9 ? 2 : 1;
    const secN = 2 + Math.floor(this.viewW / 3);
    this.nH = mainN + secN;
    this.h = new Float64Array(this.nH * HS);
    const Rm = Math.min(1.12, this.viewW * 0.36);
    this.camK = clamp((this.viewW - 1) / 4.5, 0.3, 1);
    for (let i = 0; i < this.nH; i++) {
      const o2 = i * HS;
      if (i < mainN) {
        this.h[o2] = 1;
        this.h[o2 + 1] = i === 0 ? -0.8 : -0.15;
        this.h[o2 + 2] = i === 0 ? Rm : Rm * 0.9;
        this.h[o2 + 3] = Math.max(0, this.viewW / 2 - Rm * 1.45) * 0.85; // travel
        this.h[o2 + 4] = i * 2.4 + rnd() * 0.5;
      } else {
        const k = i - mainN;
        this.h[o2] = 0;
        this.h[o2 + 1] = 1.2 + rnd() * 3;
        const d = this.h[o2 + 1] + DIST;
        this.h[o2 + 2] = 0.34 + rnd() * 0.2;
        const span = (this.viewW / 2) * (d / DIST);
        this.h[o2 + 3] = (((k + 0.5) / secN) * 2 - 1) * span * 0.92 + (rnd() - 0.5) * 0.4;
        this.h[o2 + 4] = (k + rnd() * 0.5) / secN;
      }
      this.h[o2 + 5] = rnd() * TAU;
      this.h[o2 + 6] = rnd() < 0.5 ? -1 : 1;
    }

    // ---- golden dust in the air (screen space)
    this.nD = Math.round((cols * rows) / 120);
    this.d = new Float64Array(this.nD * 5);
    for (let i = 0; i < this.nD * 5; i++) this.d[i] = rnd();
  }

  render(t0: number, g: Grid) {
    // reduce to the loop on a binary grid so t and t + LOOP give identical frames
    let t = ((t0 % LOOP) + LOOP) % LOOP;
    t = Math.round(t * 65536) / 65536;
    clearGrid(g);
    const cam = this.cam;
    cam.begin(g,
      this.camK * (0.34 * Math.sin(W * t + 0.3) + 0.1 * Math.sin(3 * W * t + 1)),
      0.15 * Math.sin(2 * W * t + 1.2) + 0.07 * Math.sin(5 * W * t),
      -DIST + 0.3 * Math.sin(W * t + 2.0),
      0.03 * Math.sin(W * t),
      0.045 + 0.02 * Math.sin(2 * W * t + 0.5),
      0.012 * Math.sin(3 * W * t));
    setLight(0.6 + 0.4 * Math.sin(W * t), 0.85 + 0.1 * Math.sin(2 * W * t), -0.55 + 0.3 * Math.cos(W * t));
    this.pile.frame(t, W);

    this.nStreak = 0;
    this.drawHeroes(t);
    this.drawNotes(t);
    this.drawCoins(t);
    this.pile.draw(cam); // last of the solids: cells already covered are skipped
    this.drawStreaks(g);
    this.drawSparks(t);
    this.drawShafts(t, g);
    this.drawDust(t, g);
  }

  private drawHeroes(t: number) {
    const cam = this.cam, P = this.pose;
    for (let i = 0; i < this.nH; i++) {
      const o = i * HS;
      const main = this.h[o] === 1;
      const z = this.h[o + 1], R = this.h[o + 2], ph = this.h[o + 5], dir = this.h[o + 6];
      let x: number, y: number, th: number;
      let sx: number, sy: number, sz: number;
      if (main) {
        x = this.h[o + 3] * Math.sin(W * t + this.h[o + 4]);
        y = 0.1 + 0.12 * Math.sin(2 * W * t + ph) + 0.05 * Math.sin(5 * W * t + 1.3 + ph);
        // uneven turn: dwell near face-on and three-quarter views, sweep through edge-on fast
        const phi = 2 * W * t + 0.3 * Math.sin(W * t + ph) + ph;
        th = dir * (phi - 0.36 * Math.sin(2 * phi));
        sx = 0.2 * Math.sin(W * t + ph); sy = 1; sz = 0.22 * Math.sin(3 * W * t + 1 + ph);
      } else {
        const d = z + DIST;
        const top = halfH(d) + R;
        const u = ((this.h[o + 4] + t / LOOP) % 1);
        // eases into the heap: falls, then sinks
        y = top - u * (top - (PILE_BASE - 0.2 - R));
        x = this.h[o + 3] + 0.25 * Math.sin(2 * W * t + ph);
        th = dir * 4 * W * t + ph;
        sx = 0.5 * Math.sin(W * t + ph); sy = 1; sz = 0.4 * Math.cos(2 * W * t + ph);
      }
      let l = Math.hypot(sx, sy, sz); sx /= l; sy /= l; sz /= l;
      // q1: towards the camera, perpendicular to s; q2 = s x q1
      const sd = -sz;
      let q1x = -sx * sd, q1y = -sy * sd, q1z = -1 - sz * sd;
      l = Math.hypot(q1x, q1y, q1z); q1x /= l; q1y /= l; q1z /= l;
      const q2x = sy * q1z - sz * q1y, q2y = sz * q1x - sx * q1z, q2z = sx * q1y - sy * q1x;
      const ct = Math.cos(th), st = Math.sin(th);
      const ax = q1x * ct + q2x * st, ay = q1y * ct + q2y * st, az = q1z * ct + q2z * st;
      // e1 = s x a
      let ex = sy * az - sz * ay, ey = sz * ax - sx * az, ez = sx * ay - sy * ax;
      l = Math.hypot(ex, ey, ez); ex /= l; ey /= l; ez /= l;
      P.x = x; P.y = y; P.z = z; P.ax = ax; P.ay = ay; P.az = az; P.ex = ex; P.ey = ey; P.ez = ez;
      P.R = R; P.T = R * 0.14; P.tint = 0; P.env = 0.34;
      drawCoin(cam, P, FOG);
    }
  }

  private drawCoins(t: number) {
    const cam = this.cam, P = this.pose, C = this.c;
    for (let i = 0; i < this.nC; i++) {
      const o = i * CS;
      const z = C[o + 1], R = C[o + 2], ncy = C[o + 3];
      const d = z + DIST;
      const top = halfH(d) + R;
      const x = C[o] + C[o + 5] * Math.sin(C[o + 6] * W * t + C[o + 7]);
      const onPile = z >= PILE_FRONT;
      const bot = onPile ? this.pile.height(x, z) - R - 0.06 : -top;
      const u = (C[o + 4] + (ncy * t) / LOOP) % 1;
      const y = top - u * (top - bot);
      // tumbling: the axis turns in the plane perpendicular to s
      const sx = C[o + 8], sy = C[o + 9], sz = C[o + 10];
      const qx = C[o + 11], qy = C[o + 12], qz = C[o + 13];
      const rx = sy * qz - sz * qy, ry = sz * qx - sx * qz, rz = sx * qy - sy * qx;
      const th = C[o + 14] * W * t + C[o + 15];
      const ct = Math.cos(th), st = Math.sin(th);
      P.ax = qx * ct + rx * st; P.ay = qy * ct + ry * st; P.az = qz * ct + rz * st;
      P.ex = sx; P.ey = sy; P.ez = sz;
      P.x = x; P.y = y; P.z = z; P.R = R; P.T = R * 0.16; P.tint = C[o + 16]; P.env = 0.3;
      const pr = drawCoin(cam, P, FOG);
      // motion streaks behind the near, fast ones
      if (pr > 1.2) {
        const v = ((top - bot) * ncy) / LOOP;
        if (!cam.project(x, y, z)) continue;
        const trail = (cam.f * v * 0.09) / cam.sd; // pixels per 0.09 s
        if (trail < CH * 1.5) continue;
        const nr = Math.ceil(trail / CH);
        const fog = clamp(1.2 - (cam.sd - 4) * FOG, 0.2, 1);
        const cc0 = COLS.c0, cc1 = COLS.c1;
        for (let c = cc0; c <= cc1; c++) {
          const rTop = COLTOP[c];
          if (rTop < 0) continue;
          const isEdge = c === cc0 || c === cc1 || COLTOP[c - 1] < 0 || COLTOP[c + 1] < 0;
          if (!isEdge && ((c - cc0) % 3) !== 1) continue;
          const k0 = (isEdge ? 0.42 : 0.22) * fog;
          for (let k = 1; k <= nr; k++) {
            const f = 1 - (k - 1) / nr;
            const gl = f > 0.6 ? GL.pipe : f > 0.3 ? GL.colon : GL.quote;
            const kk = k0 * f;
            this.queueStreak(c, rTop - k, gl, kk);
          }
        }
      }
    }
  }

  // streak cells are drawn after the solids, without depth, and only where they add light
  private streaks = new Float32Array(STREAK_MAX * 4);
  private nStreak = 0;
  private queueStreak(c: number, r: number, gl: number, k: number) {
    if (this.nStreak >= STREAK_MAX || r < 0 || c < 0 || c >= this.cam.cols) return;
    const o = this.nStreak++ * 4;
    this.streaks[o] = c; this.streaks[o + 1] = r; this.streaks[o + 2] = gl; this.streaks[o + 3] = k;
  }
  private drawStreaks(g: Grid) {
    const S = this.streaks;
    for (let s = 0; s < this.nStreak; s++) {
      const o = s * 4, i = S[o + 1] * g.cols + S[o];
      const k = S[o + 3];
      if (g.glyph[i] !== 0 && g.ink[i * 3] >= k) continue;
      g.glyph[i] = S[o + 2];
      g.ink[i * 3] = k; g.ink[i * 3 + 1] = k * 0.62; g.ink[i * 3 + 2] = k * 0.18;
    }
    this.nStreak = 0;
  }

  private drawNotes(t: number) {
    const cam = this.cam, N = this.n, P = this.note;
    for (let i = 0; i < this.nN; i++) {
      const o = i * NS;
      const z = N[o + 1], L = N[o + 2], ncy = N[o + 3];
      const d = z + DIST;
      const top = halfH(d) + L;
      const sw = N[o + 5] * W * t + N[o + 6];
      const x = N[o] + N[o + 7] * Math.sin(sw);
      const onPile = z >= PILE_FRONT;
      const bot = onPile ? this.pile.height(x, z) - 0.25 : -top;
      const u = (N[o + 4] + (ncy * t) / LOOP) % 1;
      // a falling leaf: rocks as it swings, and lifts a little at each end of the swing
      const y = top - u * (top - bot) + 0.07 * Math.cos(2 * sw);
      const rho = 0.75 * Math.cos(sw);
      const beta = N[o + 8] * W * t + 0.35 * Math.sin(sw + 1.1);
      const psi = N[o + 9] * W * t + N[o + 10];
      // e1 = rotZ(rho) x; e2 = z rotated about e1 by beta; then yaw both
      const cr = Math.cos(rho), sr = Math.sin(rho);
      let e1x = cr, e1y = sr, e1z = 0;
      // e1 x (0,0,1) = (sr, -cr, 0)
      const cb = Math.cos(beta), sb = Math.sin(beta);
      let e2x = sr * sb, e2y = -cr * sb, e2z = cb;
      const cp = Math.cos(psi), sp = Math.sin(psi);
      let tx = e1x * cp + e1z * sp; e1z = -e1x * sp + e1z * cp; e1x = tx;
      tx = e2x * cp + e2z * sp; e2z = -e2x * sp + e2z * cp; e2x = tx;
      P.x = x; P.y = y; P.z = z; P.L = L;
      P.e1x = e1x; P.e1y = e1y; P.e1z = e1z; P.e2x = e2x; P.e2y = e2y; P.e2z = e2z;
      const fl = N[o + 12] * W * t;
      P.b1 = 0.16 * Math.sin(fl + N[o + 6]);
      P.p1 = 0.8 * Math.sin(fl * 0.5 + 1);
      P.b2 = 0.045;
      P.p2 = 2 * fl + N[o + 10];
      P.b3 = 0.14 * Math.sin(sw + 0.7);
      P.hue = N[o + 11];
      drawNote(cam, P, FOG);
    }
  }

  /** Sparks where falling coins strike the heap. */
  private drawSparks(t: number) {
    const cam = this.cam, C = this.c;
    for (let i = 0; i < this.nC; i++) {
      const o = i * CS;
      const z = C[o + 1];
      if (z < PILE_FRONT) continue;
      const R = C[o + 2], ncy = C[o + 3];
      const d = z + DIST;
      const top = halfH(d) + R;
      const xNow = C[o] + C[o + 5] * Math.sin(C[o + 6] * W * t + C[o + 7]);
      let hp = this.pile.height(xNow, z);
      const bot = hp - R - 0.06;
      const raw = C[o + 4] + (ncy * t) / LOOP;
      const u = raw - Math.floor(raw);
      const uImp = (top - hp) / (top - bot);
      // time since the last strike, which may belong to the previous fall
      const du = u >= uImp ? u - uImp : u - uImp + 1;
      const tau = (du * LOOP) / ncy;
      if (tau > SPARK_LIFE) continue;
      let cyc = Math.floor(raw) - (u >= uImp ? 0 : 1);
      cyc = ((cyc % ncy) + ncy) % ncy;
      // where it struck: the burst stays put while the next coin sways on
      const tImp = t - tau;
      const x = C[o] + C[o + 5] * Math.sin(C[o + 6] * W * tImp + C[o + 7]);
      hp = this.pile.height(x, z);
      const fog = clamp(1.25 - (d - 4) * FOG, 0.25, 1);
      const life = tau / SPARK_LIFE;
      // the flash
      if (tau < 0.22 && cam.project(x, hp + 0.02, z)) {
        const k = (1 - tau / 0.22) * fog;
        const c0 = Math.floor(cam.sx / CW), r0 = Math.floor(cam.sy / CH);
        const rw = 1 + Math.floor(tau * 14); // a ring of light spreading over the coins
        cam.put(c0, r0, cam.sd - 0.05, GL.star, k, k * 0.95, k * 0.7);
        cam.put(c0 - rw, r0, cam.sd - 0.05, GL.dash, k * 0.9, k * 0.6, k * 0.2);
        cam.put(c0 + rw, r0, cam.sd - 0.05, GL.dash, k * 0.9, k * 0.6, k * 0.2);
        cam.put(c0, r0 - 1, cam.sd - 0.05, GL.pipe, k * 0.8, k * 0.55, k * 0.2);
        cam.put(c0 - rw, r0 - 1, cam.sd - 0.05, GL.back, k * 0.6, k * 0.4, k * 0.15);
        cam.put(c0 + rw, r0 - 1, cam.sd - 0.05, GL.slash, k * 0.6, k * 0.4, k * 0.15);
      }
      for (let s = 0; s < SPARKS; s++) {
        const ha = h2(i * 31 + s, cyc), hb = h2(s * 7 + 3, i + cyc * 13), hc = h2(i + s * 101, cyc * 7 + 1);
        const ang = ha * TAU;
        const sp = 0.8 + 1.6 * hb;
        const vx = Math.cos(ang) * sp, vz = Math.sin(ang) * sp * 0.6, vy = 1.8 + 2.4 * hc;
        const k = (1 - life) * fog;
        // the spark and its trail: earlier points of the same arc, dimmer, drawn as strokes along the path
        for (let q = 3; q >= 0; q--) {
          const tq = tau - q * 0.035;
          if (tq < 0) continue;
          const px = x + vx * tq, py = hp + vy * tq - 4.9 * tq * tq, pz = z + vz * tq;
          if (py < hp - 0.3) continue;
          if (!cam.project(px, py, pz)) continue;
          if (q === 0) {
            const gl = life < 0.2 ? GL.star : life < 0.55 ? GL.plus : hb > 0.5 ? GL.quote : GL.dot;
            cam.putPx(cam.sx, cam.sy, cam.sd - 0.01, gl, k * 1.0, k * (0.92 - 0.4 * life), k * (0.65 - 0.6 * life));
          } else {
            // direction of travel on screen
            const sx0 = cam.sx, sy0 = cam.sy, sd0 = cam.sd;
            const vyq = vy - 9.8 * tq;
            cam.project(px + vx * 0.02, py + vyq * 0.02, pz + vz * 0.02);
            const gl = lineGlyph(cam.sx - sx0, cam.sy - sy0);
            const kq = k * (0.75 - q * 0.18);
            cam.putPx(sx0, sy0, sd0 - 0.005, gl, kq, kq * 0.6, kq * 0.2);
          }
        }
      }
    }
  }

  /** Faint shafts of warm light slanting down from the upper right, drifting sideways. Only in empty cells. */
  private drawShafts(t: number, g: Grid) {
    const { cols, rows } = g;
    const z = this.cam.z;
    // position along the slant, in cells; shafts are bands of a periodic profile that slides with time
    const per = 70; // cells between shafts at 190 columns
    const slide = (t / LOOP) * per * 2; // two shaft spacings per loop
    const sw = 0.55; // slant: columns per row
    for (let r = 0; r < rows; r++) {
      const fall = 1 - r / rows; // brighter high up
      if (fall < 0.15) continue;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (z[i] < 1e8) continue;
        const s = c + r * sw - slide;
        const p = s / per;
        const u = p - Math.floor(p);
        const band = Math.sin(u * TAU) * 0.6 + Math.sin(u * TAU * 2 + 1.3) * 0.4 + 0.25 * Math.sin(u * TAU * 5 + 0.4 + 0.3 * Math.sin(W * t * 3));
        if (band < 0.55) continue;
        const k = (band - 0.55) * fall;
        if (((c * 7 + r * 13) & 3) !== 0 && k < 0.25) continue; // sparse grain
        const b = 0.05 + 0.14 * k;
        g.glyph[i] = k > 0.3 ? GL.slash : GL.tick;
        g.ink[i * 3] = b; g.ink[i * 3 + 1] = b * 0.62; g.ink[i * 3 + 2] = b * 0.22;
      }
    }
  }

  /** Fine golden dust drifting up through the light. Only in empty cells. */
  private drawDust(t: number, g: Grid) {
    const { cols, rows } = g;
    const D = this.d, z = this.cam.z;
    for (let i = 0; i < this.nD; i++) {
      const o = i * 5;
      const k = 1 + ((D[o + 2] * 3) | 0);
      const yv = (D[o + 1] - (k * t) / LOOP + 2) % 1;
      const xv = D[o] + (0.012 * Math.sin(W * t * (2 + k) + D[o + 3] * TAU) + 0.006 * Math.sin(W * t * 7 + D[o + 4] * 9)) / Math.max(1, cols / 190);
      const c = Math.floor(((xv % 1) + 1) % 1 * cols), r = Math.floor(yv * rows);
      const idx = r * cols + c;
      if (z[idx] < 1e8 || g.glyph[idx] !== 0) continue;
      const tw = 0.5 + 0.5 * Math.sin(W * t * (9 + k * 4) + D[o + 4] * TAU);
      const b = (0.12 + 0.3 * tw) * (0.5 + D[o + 3]);
      g.glyph[idx] = tw > 0.93 ? GL.plus : D[o + 4] > 0.5 ? GL.dot : GL.quote;
      g.ink[idx * 3] = clamp(b * 1.0, 0, 1); g.ink[idx * 3 + 1] = clamp(b * 0.7, 0, 1); g.ink[idx * 3 + 2] = clamp(b * 0.28, 0, 1);
    }
  }
}

const CS = 17; // fields per falling coin
const NS = 13; // fields per note
const HS = 7; // fields per hero coin
const STREAK_MAX = 30000;

export const scene: SceneDef = { id: 'money-rain', name: 'Money rain', create: (o) => new MoneyRain(o) };
