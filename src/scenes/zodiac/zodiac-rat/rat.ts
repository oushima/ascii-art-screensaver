// Original scene for this project (not derived from any other work).
// The rat's 60-second story: it scurries along the wet path, stops and rises on its hind legs to sniff
// the rain (whiskers trembling, ears turning, head turning to the viewer), walks on, speeds up,
// crouches and leaps a wide puddle (a crown of droplets where it lands), drinks from a pool with
// rings spreading from its nose, runs again and glances back. Targets are step keys; springs
// integrated at create() turn them into lagging, overshooting motion, so render(t) stays pure.
import { Pose } from './beast.js';
import { springTable, sampleTab, step, wrapT, ihash } from './common.js';

export const LOOP = 60;
const HZ = 60;
const N = LOOP * HZ;
const W = (Math.PI * 2) / LOOP;

// leap
export const LEAP_T0 = 23.35, LEAP_D = 0.82, LEAP_H = 0.55, LEAP_V = 2.7;
export const DRINK_T0 = 27.6, DRINK_T1 = 31.3;
export const REAR_T0 = 8.4, REAR_T1 = 13.6;

// spring channels
const C_SPEED = 0, C_REAR = 1, C_HP = 2, C_HY = 3, C_NP = 4, C_CROUCH = 5, C_EARL = 6, C_EARR = 7, C_WH = 8, C_TAIL = 9, C_HEAD = 10, C_CAMY = 11;
const NC = 12;
const FREQ = [0.75, 0.8, 1.3, 1.0, 1.1, 1.6, 2.2, 2.0, 1.5, 0.9, 0.6, 0.35];
const DAMP = [0.95, 0.72, 0.6, 0.55, 0.7, 0.8, 0.35, 0.4, 0.8, 0.5, 0.75, 1.0];

const K_SPEED = [0, 2.0, 7.0, 0, 14.4, 0.7, 15.6, 2.1, 22.2, 1.0, 24.3, 2.0, 26.8, 0, 31.6, 1.0, 32.6, 2.2, 39.8, 0, 41.8, 2.0, 49.5, 0.48, 52.8, 1.2, 54.5, 2.0];
const K_REAR = [0, 0, REAR_T0, 1, REAR_T1, 0];
const K_HP = [0, -0.12, 7.0, -0.05, REAR_T0, -0.45, 10.2, -0.7, 11.6, -0.35, REAR_T1, -0.1, 22.4, -0.2, 24.4, -0.1, DRINK_T0, -0.4, DRINK_T1, 0.05, 32.6, -0.12, 39.8, 0.1, 42, -0.12, 49.7, -0.33, 51.3, -0.09, 52, -0.29, 53.2, -0.12];
const K_HY = [0, 0, 7.0, 0.25, REAR_T0, 0.6, 10.4, -0.25, 12.0, 0.75, REAR_T1, 0.1, 15.5, 0, DRINK_T0, 0.1, DRINK_T1, 0, 39.8, 0.95, 41.6, 0];
const K_NP = [0, 0, REAR_T0, -0.15, REAR_T1, 0, DRINK_T0, -0.32, DRINK_T1, 0];
const K_CROUCH = [0, 0, 7.2, 0.3, 8.0, 0, 22.5, 1, LEAP_T0, 0, LEAP_T0 + LEAP_D, 0.8, LEAP_T0 + LEAP_D + 0.35, 0, DRINK_T0, 0.55, DRINK_T1, 0];
const K_EARL = [0, 0.15, 7.4, 0.7, 9.6, -0.3, 10.9, 0.8, 12.4, 0.1, 15, 0.3, 28.5, 0.7, 30.0, 0.0, 40.2, -0.4, 41.4, 0.3];
const K_EARR = [0, 0.2, 7.6, 0.5, 9.9, 0.9, 11.4, -0.2, 12.9, 0.4, 15.2, 0.2, 28.8, -0.3, 30.4, 0.6, 40.4, 0.8, 41.6, 0.2];
const K_WH = [0, 0.2, 7.0, 0.5, REAR_T0, 1, REAR_T1, 0.3, DRINK_T0, 0.8, DRINK_T1, 0.25, 39.8, 0.7, 41.8, 0.2];
const K_TAIL = [0, 0.28, 7.0, 0.24, REAR_T0, 0.27, REAR_T1, 0.28, 22.4, 0.3, LEAP_T0, 0.75, LEAP_T0 + LEAP_D, 0.38, DRINK_T0, 0.48, DRINK_T1, 0.28];
const K_HEAD = [0, 0, REAR_T0, 0.55, 11.0, 0.8, REAR_T1, 0.05, 16, 0, DRINK_T0, -0.2, DRINK_T1, 0, 39.8, 0.3, 41.8, 0];
const K_CAMY = [0, 0, REAR_T0, 1, REAR_T1 + 0.5, 0];

const BLINKS = [3.1, 11.8, 19.5, 29.9, 36.2, 44.0];

export interface Splash { t: number; x: number; z: number; s: number; drops: number; seed: number }

export class RatMotion {
  P: number; // world period: distance travelled per loop
  stride: number;
  private tab: Float32Array;
  dist: Float64Array; // distance at each table sample (N + 1)
  camX: Float64Array; // smoothed travel for the camera
  splashes: Splash[] = [];

  constructor() {
    this.tab = springTable(LOOP, HZ, NC, FREQ, DAMP, (t, o) => {
      o[C_SPEED] = step(K_SPEED, LOOP, t);
      o[C_REAR] = step(K_REAR, LOOP, t);
      o[C_HP] = step(K_HP, LOOP, t);
      o[C_HY] = step(K_HY, LOOP, t);
      o[C_NP] = step(K_NP, LOOP, t);
      o[C_CROUCH] = step(K_CROUCH, LOOP, t);
      o[C_EARL] = step(K_EARL, LOOP, t);
      o[C_EARR] = step(K_EARR, LOOP, t);
      o[C_WH] = step(K_WH, LOOP, t);
      o[C_TAIL] = step(K_TAIL, LOOP, t);
      o[C_HEAD] = step(K_HEAD, LOOP, t);
      o[C_CAMY] = step(K_CAMY, LOOP, t);
    });
    // distance: integrate the speed, the leap forces its own speed
    const raw = new Float64Array(N + 1);
    for (let i = 0; i < N; i++) raw[i + 1] = raw[i] + Math.max(0, this.speedRaw(i / HZ)) / HZ;
    this.P = Math.round(raw[N]);
    const sc = this.P / raw[N];
    this.dist = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) this.dist[i] = raw[i] * sc;
    const cyc = Math.round(this.P / 0.78);
    this.stride = this.P / cyc;
    // camera: circular gaussian low-pass of the deviation from steady travel
    const dev = new Float64Array(N);
    for (let i = 0; i < N; i++) dev[i] = this.dist[i] - (this.P * i) / N;
    this.camX = new Float64Array(N);
    const sig = 0.6 * HZ, R = Math.ceil(sig * 3);
    let wsum = 0;
    for (let j = -R; j <= R; j++) wsum += Math.exp(-(j * j) / (2 * sig * sig));
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let j = -R; j <= R; j += 2) s += 2 * dev[(i + j + N * 4) % N] * Math.exp(-(j * j) / (2 * sig * sig));
      this.camX[i] = s / wsum;
    }
  }

  private speedRaw(t: number): number {
    let v = sampleTab(this.tab, NC, HZ, LOOP, t, C_SPEED);
    const lp = this.leapS(t);
    if (lp >= 0) v = LEAP_V;
    else {
      // ease into and out of the leap speed
      const a = Math.exp(-Math.abs(t - LEAP_T0) * 3) + Math.exp(-Math.abs(t - LEAP_T0 - LEAP_D) * 3);
      v += (LEAP_V * 0.8 - v) * Math.min(1, a);
    }
    return v;
  }

  /** leap progress 0..1, or -1 outside */
  leapS(t: number): number {
    const s = (wrapT(t, LOOP) - LEAP_T0) / LEAP_D;
    return s >= 0 && s <= 1 ? s : -1;
  }

  distAt(t: number): number {
    const tt = wrapT(t, LOOP);
    const f = tt * HZ, i = Math.floor(f), a = f - i;
    return this.dist[i] + (this.dist[i + 1] - this.dist[i]) * a;
  }
  speedAt(t: number): number { return (this.distAt(t + 0.05) - this.distAt(t - 0.05) + (wrapT(t + 0.05, LOOP) < wrapT(t - 0.05, LOOP) ? this.P : 0)) / 0.1; }
  ch(t: number, c: number) { return sampleTab(this.tab, NC, HZ, LOOP, t, c); }

  /** path: z as a function of the distance travelled (periodic in P) */
  pathZ(s: number): number {
    const P = this.P;
    return 0.28 * Math.sin((2 * Math.PI * 2 * s) / P + 0.7) + 0.12 * Math.sin((2 * Math.PI * 5 * s) / P + 2.1);
  }
  pathSlope(s: number): number {
    const P = this.P, k = (2 * Math.PI) / P;
    return 0.28 * 2 * k * Math.cos(2 * k * s + 0.7) + 0.12 * 5 * k * Math.cos(5 * k * s + 2.1);
  }

  camOffset(t: number): number {
    const tt = wrapT(t, LOOP);
    const f = tt * HZ, i = Math.floor(f) % N, a = f - Math.floor(f);
    return this.camX[i] * (1 - a) + this.camX[(i + 1) % N] * a;
  }
  camLift(t: number) { return this.ch(t, C_CAMY); }
  /** smooth height of the leap for the camera to follow */
  leapLift(t: number) {
    const tt = wrapT(t, LOOP), c = LEAP_T0 + LEAP_D / 2;
    const d = (tt - c) / 0.9;
    return Math.exp(-d * d);
  }

  pose(t: number, P: Pose) {
    const tt = wrapT(t, LOOP);
    const s = this.distAt(tt);
    const v = this.speedAt(tt);
    P.x = s;
    P.z = this.pathZ(s);
    const rear = clamp01(this.ch(tt, C_REAR));
    const headTurn = this.ch(tt, C_HEAD);
    P.heading = -Math.atan(this.pathSlope(s)) + headTurn * 0.55;
    P.gait = s / this.stride;
    P.stride = this.stride;
    P.bound = clamp01((v - 0.9) / 0.9);
    P.lift = 0.07 + 0.07 * P.bound;
    const gp = P.gait * Math.PI * 2;
    const crouch = this.ch(tt, C_CROUCH);
    P.y = 0.43 - 0.1 * crouch - 0.06 * rear + 0.025 * P.bound * Math.sin(gp * 2 + 0.6);
    P.pitch = 0.64 * rear + 0.07 * P.bound * Math.sin(gp + 1.2) - 0.06 * crouch;
    P.arch = 0.05 * P.bound * Math.cos(gp) + 0.04 * crouch;
    P.tuck = rear; P.sit = rear; P.air = 0;
    const lp = this.leapS(tt);
    if (lp >= 0) {
      P.y += 4 * LEAP_H * lp * (1 - lp);
      P.pitch += 0.32 * Math.cos(Math.PI * lp);
      P.air = Math.pow(Math.sin(Math.PI * lp), 0.5);
      P.arch -= 0.06 * P.air;
    }
    P.neckPitch = this.ch(tt, C_NP);
    P.headPitch = this.ch(tt, C_HP) - 0.16 * rear + (lp >= 0 ? -0.3 * Math.cos(Math.PI * lp) : 0);
    P.headYaw = this.ch(tt, C_HY);
    P.headRoll = 0.12 * Math.sin(W * 7 * tt) * rear;
    P.earL = this.ch(tt, C_EARL); P.earR = this.ch(tt, C_EARR);
    const wh = this.ch(tt, C_WH);
    P.whisker = wh * 0.22 * Math.sin(W * 432 * tt) + 0.08 * Math.sin(W * 96 * tt);
    P.tailLift = this.ch(tt, C_TAIL);
    P.tailPhase = W * 22 * tt;
    P.tailWag = 0.18 + 0.12 * P.bound;
    P.tailSide = 0.25 * Math.sin(W * 3 * tt + 0.4) - 0.3 * headTurn;
    P.ground = 0;
    P.blink = 0;
    for (const b of BLINKS) if (tt >= b && tt < b + 0.16) P.blink = 1;
  }

  /** footfalls (touch-downs), the leap take-off and landing and the drinking rings, found by sampling */
  findSplashes(feet: (t: number, out: Float64Array) => void, nose: (t: number, out: Float64Array) => void) {
    const f = new Float64Array(16), prev = new Float64Array(4).fill(1);
    const dt = 1 / 60;
    for (let i = 0; i < N; i++) {
      const t = i * dt;
      feet(t, f);
      for (let l = 0; l < 4; l++) {
        const h = f[l * 4 + 3];
        if (prev[l] > 0.012 && h <= 0.012) {
          const lp = this.leapS(t - 0.02);
          const land = Math.abs(t - (LEAP_T0 + LEAP_D)) < 0.25;
          this.splashes.push({ t, x: f[l * 4], z: f[l * 4 + 2], s: land && l < 2 ? 2.4 : land ? 1.2 : 0.55 + 0.4 * clamp01((this.speedAt(t) - 0.5) / 1.5), drops: land && l < 2 ? 20 : land ? 8 : 4, seed: i * 4 + l });
          void lp;
        }
        prev[l] = h;
      }
    }
    // take-off spray
    {
      const t = LEAP_T0 + 0.02;
      feet(t, f);
      this.splashes.push({ t, x: (f[8] + f[12]) / 2, z: (f[10] + f[14]) / 2, s: 1.4, drops: 12, seed: 7777 });
    }
    // drinking: rings from the nose every 0.7 s
    for (let t = DRINK_T0 + 0.9; t < DRINK_T1 - 0.4; t += 0.7) {
      nose(t, f);
      this.splashes.push({ t, x: f[0], z: f[2], s: 0.8, drops: 0, seed: Math.round(t * 100) });
    }
    void ihash;
  }
}

function clamp01(x: number) { return x < 0 ? 0 : x > 1 ? 1 : x; }
