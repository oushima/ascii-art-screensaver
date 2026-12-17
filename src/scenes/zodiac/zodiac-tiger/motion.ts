// Original scene for this project (not derived from any other work).
// Motion tables computed once in create(): ground speed, travelled distance and gait phase over one
// loop, plus periodic channels smoothed by springs. Everything is looked up by time, so render(t) stays
// a pure function of t and the loop closes exactly.

/** A periodic channel sampled over one loop, read back with linear interpolation. */
export class Channel {
  readonly v: Float32Array;
  constructor(readonly L: number, readonly hz: number, fn: (t: number) => number) {
    const N = Math.round(L * hz);
    this.v = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) this.v[i] = fn((i % N) / hz);
  }
  at(t: number): number {
    const N = this.v.length - 1;
    let x = (t / this.L) % 1;
    if (x < 0) x += 1;
    const f = x * N, i = Math.floor(f), u = f - i;
    return this.v[i] + (this.v[i + 1] - this.v[i]) * u;
  }
}

/**
 * A target channel followed by a damped spring: integrated over two loops, the second is kept so the
 * value at the wrap matches its own start (no pop when the loop restarts).
 */
export function springChannel(L: number, hz: number, target: (t: number) => number, omega: number, zeta = 1): Channel {
  const N = Math.round(L * hz), dt = 1 / hz, sub = 4, h = dt / sub;
  const out = new Float32Array(N);
  let x = target(0), vel = 0;
  for (let lap = 0; lap < 3; lap++) {
    for (let i = 0; i < N; i++) {
      if (lap === 2) out[i] = x;
      for (let s = 0; s < sub; s++) {
        const tt = (i + s / sub) * dt;
        const a = omega * omega * (target(tt) - x) - 2 * zeta * omega * vel;
        vel += a * h; x += vel * h;
      }
    }
  }
  return new Channel(L, hz, (t) => out[Math.round(t * hz) % N]);
}

export interface MotionSpec {
  loop: number;
  hz: number;
  /** Ground speed in world units per second. */
  speed(t: number): number;
  /** Nominal stride length (world units per gait cycle) at time t for speed v. */
  stride(t: number, v: number): number;
}

/** Travelled distance and gait phase over the loop; the phase makes a whole number of cycles. */
export class Motion {
  readonly L: number; readonly N: number; readonly hz: number;
  readonly vTab: Float64Array; readonly xTab: Float64Array; readonly phTab: Float64Array;
  /** Distance travelled per loop and gait cycles per loop. */
  readonly D: number; readonly C: number;
  constructor(spec: MotionSpec) {
    const L = (this.L = spec.loop), hz = (this.hz = spec.hz);
    const N = (this.N = Math.round(L * hz));
    const v = (this.vTab = new Float64Array(N + 1));
    const x = (this.xTab = new Float64Array(N + 1));
    const ph = (this.phTab = new Float64Array(N + 1));
    const f = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = (i % N) / hz;
      v[i] = Math.max(0, spec.speed(t));
      f[i] = v[i] / Math.max(1e-6, spec.stride(t, v[i]));
    }
    const dt = 1 / hz;
    for (let i = 1; i <= N; i++) {
      x[i] = x[i - 1] + 0.5 * (v[i - 1] + v[i]) * dt;
      ph[i] = ph[i - 1] + 0.5 * (f[i - 1] + f[i]) * dt;
    }
    this.D = x[N];
    const C = Math.max(1, Math.round(ph[N]));
    const k = C / ph[N];
    for (let i = 0; i <= N; i++) ph[i] *= k;
    this.C = C;
  }
  private lk(tab: Float64Array, tt: number): number {
    const fi = tt * this.hz, i = Math.min(this.N - 1, Math.floor(fi)), u = fi - i;
    return tab[i] + (tab[i + 1] - tab[i]) * u;
  }
  private split(t: number): [number, number] {
    const k = Math.floor(t / this.L);
    return [k, t - k * this.L];
  }
  /** World distance travelled at time t (unwrapped: grows by D every loop). */
  x(t: number): number { const [k, tt] = this.split(t); return this.lk(this.xTab, tt) + k * this.D; }
  /** Gait phase in cycles (unwrapped). */
  phase(t: number): number { const [k, tt] = this.split(t); return this.lk(this.phTab, tt) + k * this.C; }
  speed(t: number): number { const [, tt] = this.split(t); return this.lk(this.vTab, tt); }
  /** Earliest time at which the unwrapped phase reaches `target`. */
  timeAtPhase(target: number): number {
    const k = Math.floor(target / this.C);
    const p = target - k * this.C;
    const ph = this.phTab;
    let lo = 0, hi = this.N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ph[m] >= p) hi = m; else lo = m; }
    const seg = ph[hi] - ph[lo];
    const u = seg > 1e-12 ? (p - ph[lo]) / seg : 1;
    return k * this.L + (lo + u) / this.hz;
  }
}
