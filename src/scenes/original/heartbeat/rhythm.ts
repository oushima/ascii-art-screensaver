// Original scene for this project (not derived from any other work).
// Heart rhythm: beat times with a breathing tempo, the lub-dub swell envelope and an ECG waveform.
// Everything is a pure function of the time inside the loop.
import { TAU, mulberry32 } from '../../kit/math.js';

export const mod = (a: number, m: number) => ((a % m) + m) % m;

/** Rising then decaying kick, peak 1 at x = tau. */
const kick = (x: number, tau: number) => (x <= 0 ? 0 : (x / tau) * Math.exp(1 - x / tau));
const gauss = (x: number, s: number) => Math.exp(-(x * x) / (2 * s * s));

export class Rhythm {
  /** Time of each beat (the R spike, the "lub") inside the loop. */
  readonly beatT: Float64Array;
  /** Per-beat strength, 0.8..1.2: no two beats are quite alike. */
  readonly strength: Float32Array;
  private w: number;
  private c1: number; private c2: number;

  constructor(readonly L: number, readonly N: number, private eps: number, private ph: number, private eps2: number, private ph2: number, seed: number) {
    this.w = TAU / L;
    this.c1 = Math.cos(ph); this.c2 = Math.cos(ph2);
    this.beatT = new Float64Array(N);
    this.strength = new Float32Array(N);
    const rnd = mulberry32(seed);
    for (let b = 0; b < N; b++) {
      let lo = 0, hi = L;
      for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (this.phi(m) < b) lo = m; else hi = m; }
      this.beatT[b] = (lo + hi) / 2;
      this.strength[b] = 0.82 + 0.36 * rnd();
    }
  }

  /** Beat phase at time tm in [0, L]: 0 at the first beat, N at the end of the loop; rate breathes. */
  phi(tm: number): number {
    const { N, L, w } = this;
    return (N * tm) / L - (this.eps * N / TAU) * (Math.cos(w * tm + this.ph) - this.c1) - (this.eps2 * N / (2 * TAU)) * (Math.cos(2 * w * tm + this.ph2) - this.c2);
  }

  /** Index of the latest beat at or before tm. */
  current(tm: number): number {
    const b = Math.floor(this.phi(mod(tm, this.L)));
    return b < 0 ? 0 : b >= this.N ? this.N - 1 : b;
  }
  /** Seconds since beat b (b may be any integer; wraps). */
  age(b: number, tm: number): number { return mod(mod(tm, this.L) - this.beatT[mod(b, this.N)], this.L); }
  /** Seconds between beat b and the next one. */
  period(b: number): number { return mod(this.beatT[mod(b + 1, this.N)] - this.beatT[mod(b, this.N)], this.L); }
  str(b: number): number { return this.strength[mod(b, this.N)]; }

  /** Lub-dub swell, about 0..1.3: a quick contraction-swell, the dub, and a damped jelly wobble after each. */
  swell(tm: number): number {
    const b = this.current(tm);
    let s = 0;
    for (let k = 0; k < 2; k++) {
      const bb = b - k;
      const a = this.age(bb, tm);
      if (a > 2.5) continue;
      const d = 0.34 * Math.min(0.95, this.period(bb));
      s += this.str(bb) * (kick(a, 0.065) + 0.62 * kick(a - d, 0.06) + wobble(a) + 0.5 * wobble(a - d));
    }
    return s;
  }

  /** ECG trace value (R peak about 1) at time tm. */
  ecg(tm: number): number {
    const b = this.current(tm);
    let v = 0;
    for (let k = -1; k <= 1; k++) {
      const bb = b + k;
      let x = mod(mod(tm, this.L) - this.beatT[mod(bb, this.N)], this.L);
      if (x > this.L / 2) x -= this.L;
      if (x < -0.4 || x > 0.7) continue;
      const s = this.str(bb);
      // drawn a little broader than life so the complex reads on a grid of letters
      v += 0.13 * gauss(x + 0.19, 0.03) // P: the atria
        - 0.14 * gauss(x + 0.045, 0.012) // Q
        + (0.9 + 0.25 * s) * gauss(x, 0.016) // R
        - 0.3 * gauss(x - 0.048, 0.014) // S
        + 0.27 * s * gauss(x - 0.31, 0.06); // T: recovery
    }
    return v;
  }
}

function wobble(x: number): number {
  return x <= 0.04 ? 0 : 0.16 * Math.exp(-(x - 0.04) / 0.22) * Math.sin(TAU * (x - 0.04) / 0.19);
}
