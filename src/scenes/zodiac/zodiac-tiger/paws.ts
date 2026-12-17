// Original scene for this project (not derived from any other work).
// Gait bookkeeping shared by the zodiac quadrupeds: which phase each leg runs at, and when each paw
// last touched the ground (for dust, litter and splashes that the scenes draw at the paws).
import type { Motion } from './motion.js';

/** Leg order: near front, far front, near hind, far hind. Walk is a lateral sequence, trot diagonal pairs. */
const WALK = [0.25, 0.75, 0, 0.5], TROT = [0.25, 0.75, -0.25, 0.25];
export function legOffset(leg: number, gait: number): number { return WALK[leg] + (TROT[leg] - WALK[leg]) * gait; }

/** Calls fn for each leg with the time since its last touchdown and the ground speed then. */
export function touchdowns(m: Motion, tt: number, phase: number, gait: number, maxAge: number, fn: (leg: number, age: number, tTouch: number, vTouch: number) => void) {
  for (let leg = 0; leg < 4; leg++) {
    const off = legOffset(leg, gait);
    const tTouch = m.timeAtPhase(Math.floor(phase + off) - off);
    const age = tt - tTouch;
    if (age < 0 || age > maxAge) continue;
    fn(leg, age, tTouch, m.speed(((tTouch % m.L) + m.L) % m.L));
  }
}

/** Two cheap hashes in 0..1 for particle k of leg l. */
export function ph(k: number, l: number, s: number): number { const h = Math.sin(k * 12.9898 + l * 78.233 + s * 37.719) * 43758.5453; return h - Math.floor(h); }
