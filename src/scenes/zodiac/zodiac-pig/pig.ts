// Original scene for this project (not derived from any other work).
// The pig's 60-second story in a night pond: it wades along, dips its snout and blows bubbles,
// wallows and rocks from side to side with its front legs paddling, gets up, wades on, then stops,
// turns to the viewer and gives a big shake that flings a halo of droplets off its body (ears
// flapping, tail spinning), wades on, noses a lotus leaf and goes on its way. Step keys drive
// springs integrated at create(), so render(t) stays a pure function of t.
import { Pose } from '../zodiac-rat/beast.js';
import { springTable, sampleTab, step, wrapT } from '../zodiac-rat/common.js';

export const LOOP = 60;
const HZ = 60;
const N = LOOP * HZ;
const W = (Math.PI * 2) / LOOP;

export const DIP_T0 = 8.9, DIP_T1 = 11.4;
export const WAL_T0 = 12.0, WAL_T1 = 19.0;
export const SHAKE_T0 = 27.7, SHAKE_T1 = 30.7;
export const SNIFF_T0 = 40.2, SNIFF_T1 = 44.0;
export const GROUND = -0.38; // pond bottom under the feet

const C_SPEED = 0, C_WAL = 1, C_ROLL = 2, C_HP = 3, C_HY = 4, C_NP = 5, C_TURN = 6, C_SHK = 7, C_CAM = 8, C_EAR = 9;
const NC = 10;
const FREQ = [0.6, 0.55, 0.5, 1.2, 0.9, 1.0, 0.45, 1.4, 0.3, 1.6];
const DAMP = [0.95, 0.85, 0.3, 0.6, 0.55, 0.7, 0.8, 0.9, 1.0, 0.35];

const K_SPEED = [0, 0.8, 8.4, 0, 19.6, 0.55, 21.0, 0.85, 26.9, 0, 31.4, 0.9, 39.6, 0.25, 44.2, 0.85, 51.5, 0.42, 54.1, 0.8];
const K_WAL = [0, 0, WAL_T0, 1, WAL_T1, 0];
const K_ROLL = [0, 0, WAL_T0 + 0.6, 0.5, WAL_T0 + 2.6, -0.4, WAL_T0 + 4.4, 0.55, WAL_T1 - 0.9, 0];
const K_HP = [0, -0.08, DIP_T0, -0.55, DIP_T1, -0.05, WAL_T0, 0.15, WAL_T1, -0.08, SHAKE_T0 - 1, 0.19, SHAKE_T1, -0.08, SNIFF_T0, -0.4, SNIFF_T1, -0.08];
const K_HY = [0, 0, DIP_T0, 0.15, DIP_T1, 0, WAL_T0, -0.3, 15.5, 0.4, WAL_T1, 0, 26.6, 0.35, SHAKE_T1, 0, SNIFF_T0, -0.45, 42.2, -0.2, SNIFF_T1, 0];
const K_NP = [0, 0, DIP_T0, -0.28, DIP_T1, 0, SNIFF_T0, -0.2, SNIFF_T1, 0];
const K_TURN = [0, 0, WAL_T0 - 0.4, 0.35, WAL_T1 + 0.4, 0, 26.2, 0.5, SHAKE_T1 + 0.6, 0];
const K_SHK = [0, 0, SHAKE_T0, 1, SHAKE_T1 - 0.6, 0];
const K_CAM = [0, 0, SHAKE_T0 - 0.8, 1, SHAKE_T1 + 0.8, 0];
const K_EAR = [0, 0.1, DIP_T0, 0.3, DIP_T1, 0.05, WAL_T0, -0.25, WAL_T1, 0.1, SNIFF_T0, 0.35, SNIFF_T1, 0.1];

const BLINKS = [4.2, 16.4, 24.9, 35.3, 47.8];

export interface Splash { t: number; x: number; z: number; s: number; drops: number; seed: number; bubble: boolean }

export class PigMotion {
  P: number;
  stride: number;
  private tab: Float32Array;
  dist: Float64Array;
  camX: Float64Array;
  splashes: Splash[] = [];
  // the shake halo: start time, position and velocity of each droplet
  halo: Float32Array = new Float32Array(0);

  constructor() {
    this.tab = springTable(LOOP, HZ, NC, FREQ, DAMP, (t, o) => {
      o[C_SPEED] = step(K_SPEED, LOOP, t); o[C_WAL] = step(K_WAL, LOOP, t); o[C_ROLL] = step(K_ROLL, LOOP, t);
      o[C_HP] = step(K_HP, LOOP, t); o[C_HY] = step(K_HY, LOOP, t); o[C_NP] = step(K_NP, LOOP, t);
      o[C_TURN] = step(K_TURN, LOOP, t); o[C_SHK] = step(K_SHK, LOOP, t); o[C_CAM] = step(K_CAM, LOOP, t); o[C_EAR] = step(K_EAR, LOOP, t);
    });
    const raw = new Float64Array(N + 1);
    for (let i = 0; i < N; i++) raw[i + 1] = raw[i] + Math.max(0, this.ch(i / HZ, C_SPEED)) / HZ;
    this.P = Math.round(raw[N]);
    const sc = this.P / raw[N];
    this.dist = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) this.dist[i] = raw[i] * sc;
    this.stride = this.P / Math.round(this.P / 0.62);
    const dev = new Float64Array(N);
    for (let i = 0; i < N; i++) dev[i] = this.dist[i] - (this.P * i) / N;
    this.camX = new Float64Array(N);
    const sig = 0.7 * HZ, R = Math.ceil(sig * 3);
    let wsum = 0;
    for (let j = -R; j <= R; j += 2) wsum += Math.exp(-(j * j) / (2 * sig * sig));
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let j = -R; j <= R; j += 2) s += dev[(i + j + N * 4) % N] * Math.exp(-(j * j) / (2 * sig * sig));
      this.camX[i] = s / wsum;
    }
  }

  ch(t: number, c: number) { return sampleTab(this.tab, NC, HZ, LOOP, t, c); }
  distAt(t: number): number {
    const tt = wrapT(t, LOOP);
    const f = tt * HZ, i = Math.floor(f), a = f - i;
    return this.dist[i] + (this.dist[i + 1] - this.dist[i]) * a;
  }
  speedAt(t: number): number { return (this.distAt(t + 0.05) - this.distAt(t - 0.05) + (wrapT(t + 0.05, LOOP) < wrapT(t - 0.05, LOOP) ? this.P : 0)) / 0.1; }
  pathZ(s: number): number {
    const k = (2 * Math.PI) / this.P;
    return 0.3 * Math.sin(2 * k * s + 0.2) + 0.1 * Math.sin(5 * k * s + 1.3);
  }
  pathSlope(s: number): number {
    const k = (2 * Math.PI) / this.P;
    return 0.3 * 2 * k * Math.cos(2 * k * s + 0.2) + 0.1 * 5 * k * Math.cos(5 * k * s + 1.3);
  }
  camOffset(t: number): number {
    const tt = wrapT(t, LOOP);
    const f = tt * HZ, i = Math.floor(f) % N, a = f - Math.floor(f);
    return this.camX[i] * (1 - a) + this.camX[(i + 1) % N] * a;
  }
  camLift(t: number) { return this.ch(t, C_CAM); }
  shake(t: number) { return Math.max(0, this.ch(t, C_SHK)); }
  wallow(t: number) { return Math.max(0, Math.min(1, this.ch(t, C_WAL))); }

  pose(t: number, P: Pose) {
    const tt = wrapT(t, LOOP);
    const s = this.distAt(tt), v = this.speedAt(tt);
    const wal = this.wallow(tt), shk = this.shake(tt);
    P.x = s; P.z = this.pathZ(s);
    P.heading = -Math.atan(this.pathSlope(s)) + this.ch(tt, C_TURN);
    P.gait = s / this.stride; P.stride = this.stride;
    P.bound = 0; P.lift = 0.12;
    const gp = P.gait * Math.PI * 2;
    const walk = Math.min(1, v / 0.5);
    P.ground = GROUND;
    P.y = GROUND + 0.72 - 0.15 * wal + 0.018 * walk * Math.sin(gp * 2 + 0.4) + 0.025 * shk * Math.sin(W * 297 * tt * 2);
    P.pitch = -0.03 + 0.03 * walk * Math.sin(gp * 2) + 0.025 * wal;
    P.arch = 0;
    P.roll = this.ch(tt, C_ROLL) * wal + 0.05 * walk * Math.sin(gp);
    // the shake: a skin twist running along the body, very fast, fading out
    P.twist = 0.42 * shk;
    P.twistPhase = W * 297 * tt;
    P.neckPitch = this.ch(tt, C_NP) - 0.15 + 0.1 * wal;
    P.headPitch = this.ch(tt, C_HP) + 0.12 + 0.05 * walk * Math.sin(gp * 2 + 1);
    P.headYaw = this.ch(tt, C_HY) + 0.35 * shk * Math.sin(W * 297 * tt + 2.2);
    P.headRoll = 0.3 * shk * Math.sin(W * 297 * tt + 1.0);
    // ears flop with the steps, flap hard in the shake
    const ear = this.ch(tt, C_EAR);
    P.earL = ear; P.earR = ear * 0.8;
    P.earFlap = 0.12 * walk * Math.sin(gp * 2 + 0.7) + 0.75 * shk * Math.sin(W * 297 * tt + 0.9) + 0.25 * wal * Math.sin(W * 40 * tt);
    // front legs paddle while wallowing
    P.tuck = wal * (0.55 + 0.4 * Math.sin(W * 81 * tt));
    P.sit = wal * 0.7; P.air = 0;
    P.tailPhase = W * 108 * tt + shk * 3 * Math.sin(W * 297 * tt);
    P.tailWag = 0.3 + 1.2 * shk;
    P.tailLift = 0.3 * walk;
    P.tailSide = 0;
    P.whisker = 0;
    P.blink = 0;
    for (const b of BLINKS) if (tt >= b && tt < b + 0.18) P.blink = 1;
  }

  /** footfalls, paddling splashes, snout bubbles; found by sampling the pose */
  findSplashes(feet: (t: number, out: Float64Array) => void, snout: (t: number, out: Float64Array) => void) {
    const f = new Float64Array(16), prev = new Float64Array(4).fill(1);
    for (let i = 0; i < N; i++) {
      const t = i / HZ;
      feet(t, f);
      for (let l = 0; l < 4; l++) {
        const h = f[l * 4 + 3];
        if (prev[l] > 0.03 && h <= 0.03) {
          // the ring spreads on the surface above the hoof
          this.splashes.push({ t, x: f[l * 4], z: f[l * 4 + 2], s: 0.7, drops: 3, seed: i * 4 + l, bubble: false });
        }
        prev[l] = h;
      }
    }
    // paddling while wallowing
    for (let t = WAL_T0 + 0.8; t < WAL_T1 - 0.6; t += 0.33) {
      feet(t, f);
      const l = Math.round(t * 3) % 2;
      this.splashes.push({ t, x: f[l * 4], z: f[l * 4 + 2], s: 1.3, drops: 9, seed: Math.round(t * 1000), bubble: false });
    }
    // bubbles from the snout
    for (let t = DIP_T0 + 0.6; t < DIP_T1 - 0.2; t += 0.3) {
      snout(t, f);
      this.splashes.push({ t, x: f[0], z: f[2], s: 0.45, drops: 0, seed: Math.round(t * 1000), bubble: true });
    }
  }

  /** the halo of the shake: droplets leave the body tangentially, fanned by the twist */
  makeHalo(body: (t: number, u: number, a: number, out: Float64Array) => void) {
    // six bursts at the peaks of the twist: each throws a shell of droplets that grows into a halo
    const bursts = 6, per = 72, n = bursts * per;
    const h = new Float32Array(n * 7);
    const o = new Float64Array(9);
    const T5 = 1 / 5.5;
    for (let b = 0; b < bursts; b++) {
      const t = SHAKE_T0 + 0.35 + b * T5 * 2.5;
      const amp = 1 - b / (bursts + 1);
      for (let j = 0; j < per; j++) {
        const i = b * per + j;
        const u = 0.1 + 0.85 * ((j * 0.618034 + b * 0.3) % 1);
        const a = -0.45 + (Math.PI + 0.9) * ((j * 0.381966 + b * 0.17) % 1); // upper side of the body
        body(t, u, a, o);
        const tw = Math.cos(W * 297 * t - u * 2.4) >= 0 ? 1 : -1;
        const sp = (0.75 + 0.6 * ((j * 0.7548) % 1)) * (0.6 + 0.4 * amp);
        h[i * 7] = t + 0.02 * (j % 5);
        h[i * 7 + 1] = o[0]; h[i * 7 + 2] = o[1]; h[i * 7 + 3] = o[2];
        h[i * 7 + 4] = o[3] * sp + o[6] * sp * 0.7 * tw;
        h[i * 7 + 5] = o[4] * sp + o[7] * sp * 0.7 * tw + 1.9;
        h[i * 7 + 6] = o[5] * sp + o[8] * sp * 0.7 * tw;
      }
    }
    this.halo = h;
  }
}
