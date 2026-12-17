// Original scene for this project (not derived from any other work).
// The tiger's one-minute loop: it prowls at a walk, breaks into a trot, slows and stops, turns its head
// to the viewer, crouches, roars (the bamboo shakes and sheds leaves), then walks on.
import { TAU, clamp, ease } from '../../kit/math.js';
import { Channel, Motion, springChannel } from './motion.js';

export const LOOP = 60;
export const W = TAU / LOOP;
export const HZ = 60;
export const VW = 0.72, VT = 1.65;
export const T_SHOCK = 35.95;

const SPEED: number[][] = [[0, VW], [11.5, VW], [15.5, VT], [25.5, VT], [31.2, 0], [40.3, 0], [43.8, VW], [60, VW]];

export function keyed(keys: number[][], t: number): number {
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) {
    const u = ease((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
    return keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * u;
  }
  return keys[keys.length - 1][1];
}
/** 0 outside [a, d], 1 inside [b, c], eased ramps between. */
export function win(t: number, a: number, b: number, c: number, d: number): number {
  if (t <= a || t >= d) return 0;
  if (t < b) return ease((t - a) / (b - a));
  if (t > c) return 1 - ease((t - c) / (d - c));
  return 1;
}

export class TigerTimeline {
  readonly motion: Motion;
  readonly yaw: Channel; readonly pitch: Channel; readonly jaw: Channel; readonly crouch: Channel;
  readonly earBack: Channel; readonly lash: Channel;
  constructor(viewYaw: number) {
    const gaitOf = (v: number) => clamp((v - VW) / (VT - VW), 0, 1);
    this.motion = new Motion({ loop: LOOP, hz: HZ, speed: (t) => keyed(SPEED, t), stride: (_t, v) => 0.95 + 0.42 * gaitOf(v) });
    // the head turns to face the camera: local forward (sin Y, 0, -cos Y) is yaw pi/2 - Y
    const hv = Math.PI / 2 - viewYaw;
    this.yaw = springChannel(LOOP, HZ, (t) => hv * win(t, 31.6, 33.4, 40.0, 42.0) + 0.3 * win(t, 5, 6.5, 8, 9.5) - 0.22 * win(t, 49, 50.5, 52, 53.5), 5.5, 0.8);
    this.pitch = springChannel(LOOP, HZ, (t) => -0.28 * win(t, 34.6, 35.2, 35.5, 35.8) + 0.42 * win(t, 35.6, 35.95, 38.4, 39.4) + 0.06 * Math.sin(W * 5 * t), 9, 0.65);
    this.jaw = new Channel(LOOP, HZ, (t) => 0.16 * win(t, 34.2, 34.7, 35.2, 35.6) + win(t, 35.55, 35.95, 38.3, 39.2) * (0.92 + 0.08 * Math.sin(TAU * 7 * t)));
    this.crouch = new Channel(LOOP, HZ, (t) => 0.7 * win(t, 34.3, 35.1, 35.4, 35.8) - 0.3 * win(t, 35.7, 36.0, 38.5, 39.5));
    this.earBack = new Channel(LOOP, HZ, (t) => win(t, 34.3, 35.0, 38.6, 39.6));
    this.lash = new Channel(LOOP, HZ, (t) => win(t, 33.5, 34.5, 39, 41));
  }
  gait(t: number): number { return clamp((this.motion.speed(t) - VW) / (VT - VW), 0, 1); }
  /** Actual stride per gait cycle (keeps planted feet planted). */
  stride(t: number): number {
    const m = this.motion, h = 0.05;
    const dp = m.phase(t + h) - m.phase(t - h);
    if (dp < 1e-5) return 0.95;
    return (m.x(t + h) - m.x(t - h)) / dp;
  }
}
