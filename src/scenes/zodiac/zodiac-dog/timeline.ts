// Original scene for this project (not derived from any other work).
// The dog's one-minute loop: a happy bouncing trot along the ridge with the tail wagging and the tongue
// out, a slow sniffing walk, a stop to dig (earth flies), a crystal glints in the hole (the tail goes
// wild), a howl at the setting sun, then off at a trot again.
import { TAU, clamp } from '../../kit/math.js';
import { Channel, Motion, springChannel } from '../zodiac-tiger/motion.js';
import { keyed, win } from '../zodiac-tiger/timeline.js';

export const LOOP = 60;
export const W = TAU / LOOP;
export const HZ = 60;
export const VW = 0.6, VT = 1.45;
export const T_STOP = 18.6, T_DIG0 = 18.9, T_DIG1 = 24.2, T_REVEAL = 24.3, T_HOWL0 = 26.9, T_HOWL1 = 30.9, T_GO = 31.2;
export const DIG_HZ = 2.6;

const SPEED: number[][] = [[0, VT], [11.5, VT], [14.5, VW], [17.4, 0.32], [T_STOP, 0], [T_GO, 0], [33.2, VW], [35.5, VT], [60, VT]];

export class DogTimeline {
  readonly motion: Motion;
  readonly yaw: Channel; readonly pitch: Channel; readonly jaw: Channel; readonly crouch: Channel;
  readonly earBack: Channel; readonly wag: Channel; readonly pant: Channel; readonly dig: Channel; readonly bounce: Channel;
  constructor(viewYaw: number) {
    const gaitOf = (v: number) => clamp((v - VW) / (VT - VW), 0, 1);
    this.motion = new Motion({ loop: LOOP, hz: HZ, speed: (t) => keyed(SPEED, t), stride: (_t, v) => 0.62 + 0.3 * gaitOf(v) });
    const hv = Math.PI / 2 - viewYaw;
    // glance at the viewer while trotting, look at the crystal, then straight ahead at the sun for the howl
    this.yaw = springChannel(LOOP, HZ, (t) => 0.45 * win(t, 6, 7, 8.5, 9.5) + hv * 0.4 * win(t, 22.7, 23.5, 26.2, 26.8) - 0.15 * win(t, 15, 16, 17, 18) + 0.4 * win(t, 46, 47, 48.5, 49.5), 7, 0.7);
    this.pitch = springChannel(LOOP, HZ, (t) =>
      -0.35 * win(t, 14.2, 15.2, 17.6, 18.6) - 0.69 * win(t, 18.4, 18.9, 22.9, 24.8) - 0.32 * win(t, 24.1, 24.7, 26.1, 26.7)
      + 1.05 * win(t, 26.6, 27.4, 30.7, 31.4) + 0.08 * Math.sin(W * 7 * t), 8, 0.7);
    this.dig = new Channel(LOOP, HZ, (t) => win(t, T_STOP, T_DIG0, T_DIG1, T_DIG1 + 0.4));
    this.crouch = new Channel(LOOP, HZ, (t) => 0.45 * this.dig.at(t) - 0.25 * win(t, 26.8, 27.4, 30.6, 31.3));
    this.pant = new Channel(LOOP, HZ, (t) => 1 - win(t, 14.0, 15.4, 32.2, 34.2));
    this.jaw = new Channel(LOOP, HZ, (t) => this.pant.at(t) * (0.32 + 0.12 * Math.sin(TAU * 3 * t)) + 0.62 * win(t, 27.3, 27.7, 30.3, 30.9) * (0.9 + 0.1 * Math.sin(TAU * 2 * t)));
    this.earBack = new Channel(LOOP, HZ, (t) => 0.4 * win(t, 27, 27.6, 30.5, 31.2) + 0.2 * this.dig.at(t));
    this.wag = new Channel(LOOP, HZ, (t) => 0.5 * (1 - win(t, 14.5, 15.5, 33, 35)) + 0.95 * win(t, 24.4, 24.8, 26.2, 26.8) + 0.15);
    this.bounce = new Channel(LOOP, HZ, (t) => 0.05 * (1 - win(t, 11.5, 13.5, 34, 36)));
  }
  gait(t: number): number { return clamp((this.motion.speed(t) - VW) / (VT - VW), 0, 1); }
  stride(t: number): number {
    const m = this.motion, h = 0.05;
    const dp = m.phase(t + h) - m.phase(t - h);
    if (dp < 1e-5) return 0.62;
    return (m.x(t + h) - m.x(t - h)) / dp;
  }
}
