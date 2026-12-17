// Original scene for this project (not derived from any other work).
// The monkey's route through one loop: it swings on hanging chains, lets go at the top of each forward
// swing, flies to the next chain, and once per loop lands on the rim of a gong, kicks off it and makes
// a tucked somersault to the next chain. Built once at create() from the seed and the world period D,
// so every query is a pure function of t.
import { mulberry32, clamp, ease, TAU } from '../../kit/math.js';

export const LOOP = 60;
export const LM = 0.92; // hand to body centre while hanging
export const SWING_A = 0.62; // swing amplitude (rad)
export const enum Seg { SWING = 0, FLY = 1, TO_GONG = 2, ON_GONG = 3, VAULT = 4 }

export interface Hold { ax: number; ay: number; len: number; z: number }

export interface MPose {
  seg: Seg;
  q: number; // phase in the segment 0..1
  cx: number; cy: number; // body centre (world)
  ang: number; // body angle: 0 upright, + turns the up axis towards -x (body swung forward of the hand)
  hand: number; // which hand holds: 0 left, 1 right, -1 none
  grip: number; // 0 in free flight, 1 with fingers closed around a hold
  hx: number; hy: number; // holding hand position (world)
  nx: number; ny: number; // next hold position (for the free hand and the look)
  vx: number; vy: number; // body velocity (world)
  tuck: number; // 0..1 knees to chest
  reach: number; // 0..1 free arm reaching to the next hold
  crouch: number; // on the gong
  hold: number; // index of the current or last hold
  tSeg0: number; // start time of the segment (loop time)
}

export function newMPose(): MPose {
  return { seg: Seg.SWING, q: 0, cx: 0, cy: 0, ang: 0, hand: 0, grip: 0, hx: 0, hy: 0, nx: 0, ny: 0, vx: 0, vy: 0, tuck: 0, reach: 0, crouch: 0, hold: 0, tSeg0: 0 };
}

interface SegRec { t0: number; t1: number; kind: Seg; hold: number; nhalf: number }

export class Route {
  readonly holds: Hold[] = [];
  readonly segs: SegRec[] = [];
  readonly gong = { x: 0, y: 1.25, r: 0.62, z: 0.28, hit: 0, after: 0 };
  readonly n: number;
  private tmp: MPose = newMPose();

  constructor(readonly D: number, seed: number) {
    const rnd = mulberry32((seed | 0) ^ 0x3a7c5);
    // holds spaced about 1.25 apart; the gap that holds the gong is wider
    const n = Math.max(7, Math.round(D / 1.05));
    this.n = n;
    const gIdx = Math.floor(n * 0.45);
    const w: number[] = [];
    let ws = 0;
    for (let i = 0; i < n; i++) { const v = (i === gIdx ? 2.1 : 1) * (0.85 + 0.3 * rnd()); w.push(v); ws += v; }
    let x = 0;
    for (let i = 0; i < n; i++) {
      const hy = 2.05 + 0.35 * rnd();
      const ay = 4.2 + 0.3 * rnd();
      this.holds.push({ ax: x, ay, len: ay - hy, z: 0 });
      x += (D * w[i]) / ws;
    }
    const g0 = this.holds[gIdx], g1x = gIdx + 1 < n ? this.holds[gIdx + 1].ax : D;
    this.gong.x = (g0.ax + g1x) / 2;
    // timing: swings of one or three half periods, flights by distance; the gong pass is fixed in length
    const sw: number[] = [], fl: number[] = [];
    let tot = 0;
    for (let i = 0; i < n; i++) {
      const s = 1.25 + 1.1 * rnd();
      sw.push(s);
      const nx = i + 1 < n ? this.holds[i + 1].ax : D;
      const f = i === gIdx ? 0.62 + 0.42 + 1.2 : 0.42 + 0.12 * (nx - this.holds[i].ax);
      fl.push(f); tot += s + f;
    }
    const fixed = fl.reduce((a, b) => a + b, 0);
    const k = (LOOP - fixed) / (tot - fixed);
    let t = 0;
    for (let i = 0; i < n; i++) {
      const s = sw[i] * k;
      const nh = Math.max(1, 2 * Math.round((s / 1.45 - 1) / 2) + 1); // odd number of half swings, each about 1.45 s
      this.segs.push({ t0: t, t1: t + s, kind: Seg.SWING, hold: i, nhalf: nh });
      t += s;
      if (i === gIdx) {
        this.segs.push({ t0: t, t1: t + 0.62, kind: Seg.TO_GONG, hold: i, nhalf: 0 }); t += 0.62;
        this.gong.hit = t;
        this.segs.push({ t0: t, t1: t + 0.42, kind: Seg.ON_GONG, hold: i, nhalf: 0 }); t += 0.42;
        this.segs.push({ t0: t, t1: t + 1.2, kind: Seg.VAULT, hold: i, nhalf: 0 }); t += 1.2;
        this.gong.after = t;
      } else {
        this.segs.push({ t0: t, t1: t + fl[i], kind: Seg.FLY, hold: i, nhalf: 0 }); t += fl[i];
      }
    }
    this.segs[this.segs.length - 1].t1 = LOOP;
  }

  /** Hold i (wrapping) with the lap offset. */
  private holdX(i: number) { const lap = Math.floor(i / this.n); return this.holds[((i % this.n) + this.n) % this.n].ax + lap * this.D; }
  private holdR(i: number) { return this.holds[((i % this.n) + this.n) % this.n]; }

  /** Angle of chain i at loop time t (it follows the monkey while held, then rings down). */
  chainAngle(i: number, t: number): number {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    // the swing segment of this hold
    let sIdx = 0;
    for (let k = 0; k < this.segs.length; k++) if (this.segs[k].kind === Seg.SWING && this.segs[k].hold === i) { sIdx = k; break; }
    const s = this.segs[sIdx];
    const L = this.holds[i].len;
    const wn = Math.sqrt(9.8 / L) * 0.9;
    if (tt >= s.t0 && tt < s.t1) {
      const q = (tt - s.t0) / (s.t1 - s.t0);
      // blends from the free motion into the held swing over the first moments
      const held = this.psi(q, s.nhalf) * 0.42;
      const d = tt - s.t0;
      const free = this.freeAngle(i, s, tt + LOOP, wn);
      const b = ease(clamp(d / 0.35, 0, 1));
      return free * (1 - b) + held * b;
    }
    const d = tt >= s.t1 ? tt : tt + LOOP;
    return this.freeAngle(i, s, d, wn);
  }
  private freeAngle(_i: number, s: SegRec, tAbs: number, wn: number) {
    const d = tAbs - s.t1;
    const a0 = this.psi(1, s.nhalf) * 0.42;
    return a0 * Math.exp(-0.45 * d) * Math.cos(wn * d);
  }
  /** Monkey angle on a hold: from behind (-A) forward (+A) over an odd number of half swings. */
  psi(q: number, nhalf: number) { return -SWING_A * Math.cos(Math.PI * nhalf * q); }
  psiDot(q: number, nhalf: number, dur: number) { return (SWING_A * Math.PI * nhalf * Math.sin(Math.PI * nhalf * q)) / dur; }

  /** Hand position on hold i at time t. */
  handAt(i: number, t: number, out: Float64Array) {
    const h = this.holdR(i);
    const ph = this.chainAngle(((i % this.n) + this.n) % this.n, t);
    out[0] = this.holdX(i) + Math.sin(ph) * h.len; out[1] = h.ay - Math.cos(ph) * h.len;
  }

  private h2 = new Float64Array(2);
  private segAt(tt: number): number {
    let lo = 0, hi = this.segs.length - 1, ans = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (this.segs[m].t0 <= tt) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  }

  /** Body centre while hanging on hold i at loop time t (phase q). */
  private hang(i: number, t: number, q: number, nh: number, out: MPose) {
    const h = this.h2;
    this.handAt(i, t, h);
    const a = this.psi(q, nh);
    out.hx = h[0]; out.hy = h[1];
    out.cx = h[0] + Math.sin(a) * LM; out.cy = h[1] - Math.cos(a) * LM;
    out.ang = a; // body up axis points to the hand
  }

  pose(t: number, p: MPose) {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const lapX = Math.round((t - tt) / LOOP) * this.D;
    const si = this.segAt(tt);
    const s = this.segs[si];
    const q = clamp((tt - s.t0) / (s.t1 - s.t0), 0, 1);
    p.seg = s.kind; p.q = q; p.hold = s.hold; p.tSeg0 = s.t0;
    p.tuck = 0; p.reach = 0; p.crouch = 0; p.grip = 0;
    const i = s.hold;
    const h = this.h2;
    this.handAt(i + 1, t, h);
    p.nx = h[0]; p.ny = h[1];
    if (s.kind === Seg.SWING) {
      this.hang(i, t, q, s.nhalf, p);
      p.hand = i & 1;
      p.grip = 1;
      p.reach = clamp((q - 0.55) / 0.4, 0, 1);
      const dur = s.t1 - s.t0;
      const a = this.psi(q, s.nhalf), ad = this.psiDot(q, s.nhalf, dur);
      p.vx = Math.cos(a) * LM * ad; p.vy = Math.sin(a) * LM * ad;
      p.tuck = 0.25 * (1 - Math.abs(Math.cos(Math.PI * s.nhalf * q)));
    } else {
      p.hand = -1;
      // start: where the previous swing let go; end: where the next catch hangs
      const prev = this.segs[si - 1] ?? this.segs[this.segs.length - 1];
      const ps = this.tmp;
      // release point (previous swing at its end)
      let sw = prev;
      if (s.kind !== Seg.FLY && s.kind !== Seg.TO_GONG) { for (let k = si; k >= 0; k--) if (this.segs[k].kind === Seg.SWING) { sw = this.segs[k]; break; } }
      const g = this.gong;
      const gTopX = g.x - 0.05, gTopY = g.y + g.r + 0.42; // body centre standing crouched on the rim
      if (s.kind === Seg.FLY || s.kind === Seg.TO_GONG) {
        this.hang(i, t - (tt - sw.t1), 1, sw.nhalf, ps);
        const x0 = ps.cx, y0 = ps.cy, a0 = ps.ang;
        let x1: number, y1: number, a1: number, arc: number;
        if (s.kind === Seg.FLY) {
          this.hang(i + 1, t + (s.t1 - tt), 0, 1, ps);
          x1 = ps.cx; y1 = ps.cy; a1 = ps.ang; arc = 0.3 + 0.12 * Math.abs(x1 - x0);
        } else { x1 = gTopX + lapX; y1 = gTopY; a1 = 0; arc = 0.35; }
        if (s.kind === Seg.TO_GONG) { x1 = gTopX + (this.holdX(i) - this.holds[i].ax); }
        const qe = s.kind === Seg.FLY ? ease(q) : q;
        p.cx = x0 + (x1 - x0) * qe; p.cy = y0 + (y1 - y0) * qe + arc * 4 * qe * (1 - qe);
        p.ang = a0 + (a1 - a0) * ease(q);
        const dur = s.t1 - s.t0;
        const speed = (s.kind === Seg.FLY ? 6 * q * (1 - q) : 1) / dur;
        p.vx = (x1 - x0) * speed; p.vy = ((y1 - y0) + arc * 4 * (1 - 2 * qe)) * speed;
        p.tuck = Math.sin(Math.PI * q) * (s.kind === Seg.TO_GONG ? 0.8 : 0.55);
        p.reach = s.kind === Seg.FLY ? Math.sin(Math.PI * q) * q : 0.3;
        if (s.kind === Seg.FLY) {
          p.hand = ((i + 1) % this.n) & 1;
          p.grip = ease(clamp((q - 0.35) / 0.65, 0, 1));
        }
        p.hx = p.nx; p.hy = p.ny;
        return;
      }
      const base = this.holdX(i) - this.holds[i].ax; // lap offset of this pass
      if (s.kind === Seg.ON_GONG) {
        // land, sink, push off
        p.cx = gTopX + base + 0.08 * q; p.cy = gTopY - 0.16 * Math.sin(Math.PI * clamp(q / 0.8, 0, 1)) + 0.12 * clamp((q - 0.75) / 0.25, 0, 1);
        p.ang = -0.25 * Math.sin(Math.PI * q);
        p.crouch = Math.sin(Math.PI * clamp(q / 0.85, 0, 1));
        p.vx = 0.4; p.vy = 0;
        p.hx = p.nx; p.hy = p.ny;
        return;
      }
      // the vault: a high arc with a full forward somersault, tucked in the middle
      this.hang(i + 1, t + (s.t1 - tt), 0, 1, ps);
      const x0 = gTopX + base + 0.08, y0 = gTopY + 0.12, x1 = ps.cx, y1 = ps.cy, a1 = ps.ang;
      const arc = 1.05;
      p.cx = x0 + (x1 - x0) * q; p.cy = y0 + (y1 - y0) * q + arc * 4 * q * (1 - q);
      p.ang = (a1 - TAU) * ease(clamp((q - 0.05) / 0.85, 0, 1));
      const dur = s.t1 - s.t0;
      p.vx = (x1 - x0) / dur; p.vy = ((y1 - y0) + arc * 4 * (1 - 2 * q)) / dur;
      p.tuck = Math.sin(Math.PI * clamp((q - 0.1) / 0.7, 0, 1));
      p.reach = clamp((q - 0.75) / 0.2, 0, 1);
      p.hx = p.nx; p.hy = p.ny;
      void lapX;
    }
  }
}
