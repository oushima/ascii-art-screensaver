// Original scene for this project (not derived from any other work).
// The rabbit's timeline over one loop: bouts of hops with pauses, a sit-up under the blossom branch,
// the bump that shakes the blossoms loose, a crouch and a high twisting jump, then more hopping.
// Everything is precomputed at create() from the seed and the world period D, so pose(t) is pure.
import { mulberry32, clamp, ease } from '../../kit/math.js';

export const LOOP = 60;
export const HOP = 0.56; // seconds per hop
export const JUMP_D = 0.95; // distance of the high jump
// fixed script moments (seconds in the loop)
export const T_SIT = 21.0; // starts rising
export const T_UP = 22.3; // fully upright
export const T_STRETCH = 28.7; // stretches up on its toes
export const T_BUMP = 29.35; // ears hit the branch
export const T_DROP = 29.9; // drops back to all fours
export const T_COIL = 30.9; // crouches for the jump
export const T_JUMP = 31.35; // leaves the ground
export const T_AIR = 1.05; // airborne time
export const T_LAND = T_JUMP + T_AIR;
export const T_GO = T_LAND + 0.6; // back to rest, bout B starts

export const enum Kind { REST = 0, HOP = 1, SIT = 2, JUMP = 3 }

export interface Pose {
  X: number; // world x of the body centre
  lift: number; // body raised above its rest height
  pitch: number; // nose up (+)
  upright: number; // 0 on all fours, 1 sitting up tall
  crouch: number; // 0..1
  stretch: number; // 0..1 on its toes reaching up
  spin: number; // extra yaw (twisting jump)
  roll: number;
  // feet, local x (relative X) and height; hind toe, front paws L/R
  hx: number; hy: number; hAng: number; // hind toe position and heel lift angle
  hx2: number; hy2: number; hAng2: number; // second hind foot (a touch behind in phase)
  fxL: number; fyL: number; fxR: number; fyR: number;
  tuck: number; // front paws tucked to the chest (sitting up / jumping)
  kick: number; // hind legs kicked out in the jump
  sniff: number; // nose wiggle intensity
  kind: Kind;
  hopP: number; // phase within the hop
}

export function newPose(): Pose {
  return { X: 0, lift: 0, pitch: 0, upright: 0, crouch: 0, stretch: 0, spin: 0, roll: 0, hx: 0, hy: 0, hAng: 0, hx2: 0, hy2: 0, hAng2: 0, fxL: 0, fyL: 0, fxR: 0, fyR: 0, tuck: 0, kick: 0, sniff: 0, kind: Kind.REST, hopP: 0 };
}

// rest pose feet (local x relative to the body centre)
export const HIND_REST = 0.03;
export const FRONT_REST = 0.44;

const smooth = (a: number, b: number, x: number) => ease((x - a) / (b - a));

export class Script {
  readonly D: number;
  readonly hopLen: number;
  readonly xSit: number;
  readonly hopT: Float64Array; // start times of hops
  readonly hopX: Float64Array; // start x of hops
  readonly n: number;

  constructor(D: number, seed: number) {
    this.D = D;
    const rnd = mulberry32((seed | 0) ^ 0x7ab17);
    const N = Math.max(10, Math.round((D - JUMP_D) / 0.72));
    this.hopLen = (D - JUMP_D) / N;
    const lenA = T_SIT - 0.0, lenB = LOOP - T_GO;
    const NA = Math.round((N * lenA) / (lenA + lenB));
    const NB = N - NA;
    this.n = N;
    this.hopT = new Float64Array(N);
    this.hopX = new Float64Array(N);
    this.xSit = NA * this.hopLen;
    let k = 0;
    const bout = (t0: number, t1: number, nh: number, x0: number) => {
      // runs of 2..5 hops separated by pauses
      const runs: number[] = [];
      let left = nh;
      while (left > 0) { const r = Math.min(left, 2 + Math.floor(rnd() * 4)); runs.push(r); left -= r; }
      const pauses = runs.length + 1;
      const free = Math.max(0, t1 - t0 - nh * HOP);
      const w: number[] = [];
      let ws = 0;
      for (let i = 0; i < pauses; i++) { const v = 0.6 + rnd() * (i === pauses - 1 ? 0.3 : 1.2); w.push(v); ws += v; }
      let t = t0, x = x0;
      for (let i = 0; i < runs.length; i++) {
        t += (free * w[i]) / ws;
        for (let h = 0; h < runs[i]; h++) { this.hopT[k] = t; this.hopX[k] = x; k++; t += HOP; x += this.hopLen; }
      }
    };
    bout(0, T_SIT, NA, 0);
    bout(T_GO, LOOP, NB, this.xSit + JUMP_D);
  }

  /** Index of the last hop that started at or before t (or -1). */
  private hopAt(t: number): number {
    const T = this.hopT;
    let lo = 0, hi = this.n - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (T[m] <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  }

  /** Times of recent hind-foot landings (for kicked petals); fills out with up to 3 [time, x] pairs. */
  landings(t: number, out: Float64Array): number {
    let c = 0;
    const tt = ((t % LOOP) + LOOP) % LOOP;
    let i = this.hopAt(tt);
    for (let s = 0; s < 4 && c < 3; s++, i--) {
      let idx = i, wrap = 0;
      if (idx < 0) { idx += this.n; wrap = -LOOP; }
      const tl = this.hopT[idx] + wrap + HOP * 0.85;
      if (tt - tl > 1.4) break;
      if (tl <= tt) { out[c * 2] = t - (tt - tl); out[c * 2 + 1] = this.hopX[idx] + this.hopLen + HIND_REST + (wrap ? -this.D : 0); c++; }
    }
    // the big jump landing
    const dj = tt - T_LAND;
    if (dj >= 0 && dj < 1.4 && c < 3) { out[c * 2] = t - dj; out[c * 2 + 1] = this.xSit + JUMP_D + HIND_REST; c++; }
    return c;
  }

  pose(t: number, p: Pose) {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const lap = Math.round((t - tt) / LOOP);
    const base = lap * this.D;
    p.lift = 0; p.pitch = 0; p.upright = 0; p.crouch = 0; p.stretch = 0; p.spin = 0; p.roll = 0;
    p.hx = HIND_REST; p.hy = 0; p.hAng = 0; p.hx2 = HIND_REST - 0.02; p.hy2 = 0; p.hAng2 = 0;
    p.fxL = FRONT_REST; p.fyL = 0; p.fxR = FRONT_REST - 0.05; p.fyR = 0;
    p.tuck = 0; p.kick = 0; p.sniff = 0; p.kind = Kind.REST; p.hopP = 0;

    if (tt >= T_SIT && tt < T_GO) {
      this.special(tt, p);
      p.X += base;
      return;
    }
    const i = this.hopAt(tt);
    let X: number;
    if (i >= 0 && tt < this.hopT[i] + HOP) {
      const q = (tt - this.hopT[i]) / HOP;
      this.hop(q, p);
      X = this.hopX[i] + this.hopLen * p.X;
      // feet are planted in the world: convert to local (relative X)
      const x0 = this.hopX[i], x1 = x0 + this.hopLen;
      p.hx = this.footX(q, x0, x1, HIND_REST, 0.2, 0.86) - X;
      p.hx2 = this.footX(q, x0, x1, HIND_REST - 0.02, 0.22, 0.88) - X;
      p.fxL = this.footX(q, x0, x1, FRONT_REST, 0.12, 0.56) - X;
      p.fxR = this.footX(q, x0, x1, FRONT_REST - 0.05, 0.16, 0.6) - X;
      p.kind = Kind.HOP; p.hopP = q;
    } else {
      // resting between hops
      // first pause of bout A continues the last pause of bout B, which ended at D: X = 0 here
      if (tt >= T_GO && (i < 0 || this.hopT[i] < T_GO)) X = this.xSit + JUMP_D;
      else if (i < 0) X = 0;
      else X = this.hopX[i] + this.hopLen;
      p.sniff = 1;
      p.kind = Kind.REST;
      // breathing settles the body a touch
      p.crouch = 0.08 + 0.04 * Math.sin(tt * 0.10471975511965977 * 51);
    }
    p.X = X + base;
  }

  /** World x of a foot during a hop: planted before lift, swings, planted after landing. */
  private footX(q: number, x0: number, x1: number, off: number, lift: number, land: number) {
    const s = smooth(lift, land, q);
    return x0 + off + (x1 - x0) * s;
  }

  /** One hop: fills X as progress 0..1 plus body and foot heights. */
  private hop(q: number, p: Pose) {
    // body progress: pushes early, glides, settles
    const prog = smooth(0.04, 0.9, q) * 0.85 + clamp((q - 0.04) / 0.86, 0, 1) * 0.15;
    p.X = prog;
    const air = clamp((q - 0.1) / 0.62, 0, 1);
    p.lift = 0.2 * Math.sin(Math.PI * air) - 0.05 * Math.sin(Math.PI * clamp((q - 0.72) / 0.28, 0, 1)) - 0.04 * Math.sin(Math.PI * clamp(q / 0.12, 0, 1));
    p.pitch = 0.2 * Math.sin(Math.PI * clamp((q - 0.02) / 0.34, 0, 1)) - 0.24 * Math.sin(Math.PI * clamp((q - 0.38) / 0.42, 0, 1));
    p.crouch = 0.25 * Math.sin(Math.PI * clamp(q / 0.14, 0, 1)) + 0.3 * Math.sin(Math.PI * clamp((q - 0.7) / 0.3, 0, 1));
    // hind feet: heel lifts during push, extends back in the air, lands flat
    const push = smooth(0.0, 0.18, q) * (1 - smooth(0.55, 0.85, q));
    p.hAng = 1.25 * push; p.hAng2 = 1.25 * smooth(0.02, 0.2, q) * (1 - smooth(0.57, 0.87, q));
    p.hy = 0.14 * Math.sin(Math.PI * clamp((q - 0.2) / 0.66, 0, 1));
    p.hy2 = 0.14 * Math.sin(Math.PI * clamp((q - 0.22) / 0.66, 0, 1));
    p.fyL = 0.1 * Math.sin(Math.PI * clamp((q - 0.12) / 0.44, 0, 1));
    p.fyR = 0.1 * Math.sin(Math.PI * clamp((q - 0.16) / 0.44, 0, 1));
    p.kick = 0.55 * Math.sin(Math.PI * clamp((q - 0.16) / 0.5, 0, 1));
  }

  /** Sit-up, stretch and bump, drop, coil, twisting jump, landing. */
  private special(tt: number, p: Pose) {
    const xs = this.xSit;
    p.X = xs; p.kind = Kind.SIT;
    if (tt < T_DROP) {
      const up = smooth(T_SIT, T_UP, tt);
      p.upright = up;
      p.stretch = smooth(T_STRETCH, T_BUMP, tt) * (1 - smooth(T_BUMP + 0.15, T_DROP, tt) * 0.6);
      p.tuck = up;
      p.sniff = up * (tt < T_STRETCH ? 1 : 0.3);
      // front paws lift with the body
      p.fyL = 0.0; p.fyR = 0.0;
      p.hx = HIND_REST - 0.06 * up; p.hx2 = p.hx - 0.02;
      p.crouch = 0.1 * (1 - up) + 0.04 * Math.sin(tt * 0.10471975511965977 * 39) * up;
      p.hAng = 0.5 * p.stretch; p.hAng2 = p.hAng;
      return;
    }
    if (tt < T_JUMP) {
      // drop to all fours, then coil
      const dn = smooth(T_DROP, T_DROP + 0.45, tt);
      p.upright = (1 - dn) * (1 - dn);
      p.tuck = p.upright;
      const coil = smooth(T_COIL, T_JUMP, tt);
      p.crouch = 0.15 + 0.55 * coil;
      p.pitch = -0.08 * coil;
      p.hx = HIND_REST; p.hx2 = p.hx - 0.02;
      // a quick head shake to throw off the petals
      p.roll = 0.05 * Math.sin((tt - T_DROP) * 22) * (1 - smooth(T_DROP + 0.2, T_COIL, tt)) * dn;
      p.sniff = 0;
      return;
    }
    if (tt < T_LAND) {
      const q = (tt - T_JUMP) / T_AIR;
      p.kind = Kind.JUMP;
      const prog = ease(q) * 0.8 + q * 0.2;
      p.X = xs + JUMP_D * prog;
      p.lift = 1.0 * 4 * q * (1 - q);
      p.pitch = 0.35 * Math.cos(Math.PI * q) * (1 - 0.3 * q);
      // a corkscrew twist around the long axis, with the head swinging out towards us
      p.roll = -6.283185307179586 * ease(clamp((q - 0.1) / 0.75, 0, 1));
      p.spin = 0.45 * Math.sin(Math.PI * clamp((q - 0.05) / 0.9, 0, 1));
      p.kick = Math.sin(Math.PI * clamp((q - 0.15) / 0.6, 0, 1));
      p.tuck = 0.6 * Math.sin(Math.PI * q);
      p.crouch = 0.4 * (1 - smooth(0, 0.18, q)) + 0.3 * smooth(0.85, 1, q);
      const hl = smooth(0.0, 0.2, q) * (1 - smooth(0.7, 1, q));
      p.hAng = 1.3 * hl; p.hAng2 = p.hAng;
      // feet travel with the body in the air
      // feet ride with the body: tucked under, then reaching for the ground
      p.hy = p.lift + 0.12 * Math.sin(Math.PI * q); p.hy2 = p.hy;
      p.fyL = p.lift + 0.12 * Math.sin(Math.PI * q); p.fyR = p.fyL;
      const lag = 0.5 * Math.sin(Math.PI * q);
      p.hx = HIND_REST - 0.12 * lag; p.hx2 = p.hx - 0.02;
      p.fxL = FRONT_REST + 0.1 * lag; p.fxR = p.fxL - 0.05;
      return;
    }
    // landing: compress and settle
    const q = (tt - T_LAND) / (T_GO - T_LAND);
    p.X = xs + JUMP_D;
    p.crouch = 0.55 * (1 - smooth(0, 1, q));
    p.pitch = -0.12 * Math.sin(Math.PI * clamp(q / 0.6, 0, 1));
    p.sniff = smooth(0.5, 1, q);
  }
}
