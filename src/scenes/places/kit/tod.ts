// Original scene for this project (not derived from any other work).
// Places kit: time of day inside the loop. A scene lists moods (presets) at phases of the loop; tod.at(tt)
// blends them smoothly and gives sun and moon directions, key / ambient / rim light, sky gradient colours,
// fog, star, moon and window-light visibility. Bias the list to dusk and night: a bright daytime sky lights
// a whole OLED panel.
import { TAU, clamp01, smooth } from './core.js';

/** One mood. Colours are linear-ish 0..1 (may exceed 1 for strong light). Angles in degrees. */
export interface Mood {
  zenith: number[]; horizon: number[]; glow: number[]; // sky top, sky at the horizon, glow around the sun/moon azimuth
  sunElev: number; // degrees above the horizon (negative: below)
  key: number[]; amb: number[]; rim: number[]; // key light (sun or moon), ambient from the sky, back rim
  fog: number[]; fogDensity: number; // haze colour and density per metre (aerial perspective)
  stars: number; moon: number; lights: number; // 0..1 visibility of stars, the moon disc, lit windows and lanterns
  clouds: number[]; // colour of lit cloud
  exposure: number;
}

const m = (o: Mood) => o;
/** Ready-made moods. Copy and tweak: `{ ...MOODS.dusk, glow: [1, .3, .1] }`. */
export const MOODS = {
  dawn: m({ zenith: [0.03, 0.04, 0.1], horizon: [0.32, 0.18, 0.2], glow: [0.7, 0.32, 0.18], sunElev: 2, key: [1.0, 0.62, 0.42], amb: [0.16, 0.15, 0.22], rim: [1.0, 0.55, 0.35], fog: [0.36, 0.3, 0.36], fogDensity: 0.0012, stars: 0.25, moon: 0, lights: 0.3, clouds: [0.9, 0.5, 0.45], exposure: 1 }),
  mist: m({ zenith: [0.05, 0.06, 0.07], horizon: [0.17, 0.19, 0.19], glow: [0.2, 0.2, 0.16], sunElev: 14, key: [0.62, 0.66, 0.6], amb: [0.3, 0.34, 0.33], rim: [0.5, 0.55, 0.5], fog: [0.3, 0.33, 0.32], fogDensity: 0.0028, stars: 0, moon: 0, lights: 0, clouds: [0.6, 0.62, 0.6], exposure: 1 }),
  morning: m({ zenith: [0.05, 0.08, 0.16], horizon: [0.2, 0.23, 0.26], glow: [0.4, 0.34, 0.22], sunElev: 18, key: [1.1, 0.98, 0.84], amb: [0.22, 0.26, 0.32], rim: [0.8, 0.75, 0.6], fog: [0.28, 0.31, 0.34], fogDensity: 0.0012, stars: 0, moon: 0, lights: 0, clouds: [0.85, 0.85, 0.82], exposure: 1 }),
  day: m({ zenith: [0.05, 0.1, 0.22], horizon: [0.2, 0.25, 0.32], glow: [0.3, 0.3, 0.25], sunElev: 45, key: [1.2, 1.12, 1.0], amb: [0.22, 0.27, 0.34], rim: [0.6, 0.6, 0.55], fog: [0.28, 0.32, 0.38], fogDensity: 0.0009, stars: 0, moon: 0, lights: 0, clouds: [0.9, 0.9, 0.9], exposure: 0.95 }),
  golden: m({ zenith: [0.06, 0.08, 0.18], horizon: [0.46, 0.3, 0.16], glow: [0.9, 0.5, 0.18], sunElev: 7, key: [1.25, 0.8, 0.42], amb: [0.16, 0.14, 0.18], rim: [1.2, 0.66, 0.3], fog: [0.46, 0.34, 0.24], fogDensity: 0.0011, stars: 0, moon: 0, lights: 0.1, clouds: [1.0, 0.66, 0.38], exposure: 1 }),
  sunset: m({ zenith: [0.04, 0.04, 0.12], horizon: [0.5, 0.2, 0.12], glow: [1.0, 0.36, 0.1], sunElev: 0.5, key: [1.1, 0.5, 0.26], amb: [0.13, 0.1, 0.16], rim: [1.2, 0.5, 0.2], fog: [0.42, 0.22, 0.2], fogDensity: 0.0012, stars: 0.05, moon: 0, lights: 0.45, clouds: [1.0, 0.45, 0.3], exposure: 1 }),
  dusk: m({ zenith: [0.025, 0.03, 0.1], horizon: [0.22, 0.12, 0.16], glow: [0.5, 0.2, 0.12], sunElev: -4, key: [0.5, 0.36, 0.42], amb: [0.1, 0.09, 0.16], rim: [0.6, 0.3, 0.3], fog: [0.2, 0.13, 0.2], fogDensity: 0.0012, stars: 0.4, moon: 0.4, lights: 0.85, clouds: [0.45, 0.25, 0.3], exposure: 1.1 }),
  blue: m({ zenith: [0.02, 0.03, 0.1], horizon: [0.08, 0.1, 0.2], glow: [0.14, 0.1, 0.16], sunElev: -8, key: [0.3, 0.36, 0.55], amb: [0.07, 0.09, 0.16], rim: [0.3, 0.4, 0.65], fog: [0.08, 0.1, 0.18], fogDensity: 0.001, stars: 0.6, moon: 0.7, lights: 1, clouds: [0.2, 0.22, 0.32], exposure: 1.15 }),
  night: m({ zenith: [0.006, 0.008, 0.025], horizon: [0.03, 0.035, 0.07], glow: [0.06, 0.07, 0.1], sunElev: -25, key: [0.24, 0.28, 0.4], amb: [0.04, 0.05, 0.09], rim: [0.28, 0.34, 0.5], fog: [0.04, 0.05, 0.09], fogDensity: 0.0008, stars: 1, moon: 1, lights: 1, clouds: [0.1, 0.11, 0.16], exposure: 1.2 }),
};

export interface Key { at: number; mood: Mood }

/** The blended state at one moment. Reused object; read fields, do not keep references across frames. */
export class Tod {
  zenith = [0, 0, 0]; horizon = [0, 0, 0]; glow = [0, 0, 0]; key = [0, 0, 0]; amb = [0, 0, 0]; rim = [0, 0, 0];
  fog = [0, 0, 0]; clouds = [0, 0, 0];
  fogDensity = 0; stars = 0; moon = 0; lights = 0; exposure = 1; sunElev = 0;
  /** Unit vectors towards the sun and the moon, and towards whichever lights the scene now (key). */
  sun = [0, 0, 1]; moonDir = [0, 0, 1]; keyDir = [0, 1, 0];
  /** 0..1: how much of the key is moonlight. */
  night = 0;
}

const F3 = ['zenith', 'horizon', 'glow', 'key', 'amb', 'rim', 'fog', 'clouds'] as const;
const F1 = ['fogDensity', 'stars', 'moon', 'lights', 'exposure', 'sunElev'] as const;

/**
 * A timeline of moods around the loop. Keys are phases 0..1 (sorted); the last blends back into the first, so
 * the cycle closes. `blend` is the share of each gap spent cross-fading (the rest holds the mood).
 * sunAz / moonAz: compass direction (degrees, 0 = +z, 90 = +x) of the sun and the moon in the world.
 */
export class Timeline {
  readonly s = new Tod();
  constructor(private keys: Key[], private L: number, private sunAz = 250, private moonAz = 120, private moonElev = 28, private blend = 0.6) {}

  at(tt: number): Tod {
    const ks = this.keys, n = ks.length, s = this.s;
    const p = tt / this.L;
    let i = n - 1;
    for (let k = 0; k < n; k++) if (ks[k].at <= p) i = k;
    const a = ks[i], b = ks[(i + 1) % n];
    let span = b.at - a.at; if (span <= 0) span += 1;
    let x = p - a.at; if (x < 0) x += 1;
    const u = x / span;
    const w = smooth(1 - this.blend, 1, u);
    for (const f of F3) for (let c = 0; c < 3; c++) s[f][c] = a.mood[f][c] + (b.mood[f][c] - a.mood[f][c]) * w;
    for (const f of F1) (s as unknown as Record<string, number>)[f] = a.mood[f] + (b.mood[f] - a.mood[f]) * w;
    // sun: moves along its azimuth with the elevation of the mood; moon fixed in the sky (it rises with night)
    const az = (this.sunAz * TAU) / 360, el = (s.sunElev * TAU) / 360;
    s.sun[0] = Math.sin(az) * Math.cos(el); s.sun[1] = Math.sin(el); s.sun[2] = Math.cos(az) * Math.cos(el);
    const maz = (this.moonAz * TAU) / 360, mel = ((this.moonElev - 10 * (1 - s.moon)) * TAU) / 360;
    s.moonDir[0] = Math.sin(maz) * Math.cos(mel); s.moonDir[1] = Math.sin(mel); s.moonDir[2] = Math.cos(maz) * Math.cos(mel);
    // key light direction: the sun while it is up, the moon after
    s.night = clamp01((2 - s.sunElev) / 10);
    const kn = s.night;
    let kx = s.sun[0] * (1 - kn) + s.moonDir[0] * kn, ky = Math.max(0.12, s.sun[1]) * (1 - kn) + s.moonDir[1] * kn, kz = s.sun[2] * (1 - kn) + s.moonDir[2] * kn;
    const l = Math.hypot(kx, ky, kz) || 1;
    s.keyDir[0] = kx / l; s.keyDir[1] = ky / l; s.keyDir[2] = kz / l;
    return s;
  }
}

/** Sky colour in a direction (unit dy, and cosine to the sun/moon azimuth glow) into out. Used by sky and water. */
export function skyColor(s: Tod, dx: number, dy: number, dz: number, out: number[]) {
  const e = dy < 0 ? 0 : dy > 1 ? 1 : dy;
  const q = 1 - e, q2 = q * q, h = q2 * q;
  let r = s.zenith[0] + (s.horizon[0] - s.zenith[0]) * h;
  let g = s.zenith[1] + (s.horizon[1] - s.zenith[1]) * h;
  let b = s.zenith[2] + (s.horizon[2] - s.zenith[2]) * h;
  // glow around the sun's azimuth (or the moon's at night), strongest near the horizon
  const nt = s.night > 0.5;
  const sd = nt ? s.moonDir : s.sun;
  const hl = sd[0] * sd[0] + sd[2] * sd[2], dl = dx * dx + dz * dz;
  if (hl > 1e-9 && dl > 1e-12) {
    const cz = (dx * sd[0] + dz * sd[2]) / Math.sqrt(hl * dl);
    if (cz > 0) {
      const gw = cz * cz * cz * q2 * q2 * (nt ? 0.35 : 1);
      r += s.glow[0] * gw; g += s.glow[1] * gw; b += s.glow[2] * gw;
    }
  }
  out[0] = r; out[1] = g; out[2] = b;
}
