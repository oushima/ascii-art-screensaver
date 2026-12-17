// Original scene for this project (not derived from any other work).
// Ox of Earth: a massive water-buffalo-like ox plods through a dusty ochre valley under amber light shafts.
// Hooves kick up dust and crack the ground; once per loop it stops, rears a foreleg and stamps, and a
// shock ring of dust and pebbles lifts off the ground.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Cam, Canvas, Light, GL, CW, CH, ihash } from './canvas.js';
import { Beast, BeastPose, type BeastSpec } from './beast.js';
import { Valley } from './valley.js';
import { TAU, clamp } from '../../kit/math.js';

const LOOP = 60;
const W = TAU / LOOP;
const STRIDES = 26; // whole strides per loop: the gait closes
const STRIDE = 1.36;
const D = STRIDES * STRIDE; // world distance walked per loop
const BETA = 0.68; // stance share of a stride
export const TS = 41.6; // the stamp
const STOP0 = 38.6, STOP1 = 40.2, GO0 = 44.2, GO1 = 46.0;
const LEG_OFF = [0.25, 0.75, 0.0, 0.5]; // FL FR HL HR, lateral walk sequence
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };

const smooth = (a: number, b: number, x: number) => { let v = (x - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };
const wrapT = (t: number) => ((t % LOOP) + LOOP) % LOOP;
/** Age of an event at te seen at time t, wrapped into [0, LOOP). */
const age = (t: number, te: number) => ((((t - te) % LOOP) + LOOP) % LOOP);

export const OX: BeastSpec = {
  torso: [
    { x: -1.16, y: 1.13, hT: 0.08, hB: 0.08, w: 0.07 },
    { x: -1.07, y: 1.14, hT: 0.27, hB: 0.32, w: 0.27 },
    { x: -0.82, y: 1.12, hT: 0.34, hB: 0.42, w: 0.37 },
    { x: -0.42, y: 1.08, hT: 0.35, hB: 0.42, w: 0.41 },
    { x: 0.0, y: 1.05, hT: 0.38, hB: 0.5, w: 0.45 },
    { x: 0.38, y: 1.07, hT: 0.44, hB: 0.5, w: 0.43 },
    { x: 0.68, y: 1.12, hT: 0.52, hB: 0.47, w: 0.37 },
    { x: 0.97, y: 1.04, hT: 0.38, hB: 0.52, w: 0.31 },
    { x: 1.15, y: 0.99, hT: 0.27, hB: 0.38, w: 0.25 },
    { x: 1.3, y: 0.94, hT: 0.2, hB: 0.24, w: 0.19 },
  ],
  box: 0.82,
  lobes: [
    { x: 0.7, e: 0.05, sx: 0.2, se: 0.55, amp: 0.150, leg: 0 }, // shoulder
    { x: 0.95, e: -0.75, sx: 0.14, se: 0.42, amp: 0.135, leg: 0 }, // chest / forearm root
    { x: 0.5, e: 0.65, sx: 0.22, se: 0.35, amp: -0.075, leg: -1 }, // groove behind the hump
    { x: -0.8, e: 0.1, sx: 0.24, se: 0.6, amp: 0.165, leg: 1 }, // haunch
    { x: -0.55, e: -0.45, sx: 0.16, se: 0.4, amp: 0.105, leg: 1 }, // thigh
    { x: -0.28, e: -0.2, sx: 0.12, se: 0.5, amp: -0.075, leg: -1 }, // flank hollow
  ],
  ribs: 0.018,
  neckFrom: 0.85, neckTo: 1.3,
  headPivot: [1.3, 0.97],
  headRest: -0.95,
  head: [
    { a: -0.1, b: 0.0, hT: 0.15, hB: 0.12, w: 0.18 },
    { a: 0.07, b: 0.01, hT: 0.21, hB: 0.18, w: 0.24 },
    { a: 0.29, b: 0.0, hT: 0.17, hB: 0.18, w: 0.2 },
    { a: 0.5, b: -0.01, hT: 0.13, hB: 0.15, w: 0.165 },
    { a: 0.69, b: -0.02, hT: 0.145, hB: 0.165, w: 0.185 },
    { a: 0.81, b: -0.02, hT: 0.11, hB: 0.12, w: 0.155 },
    { a: 0.86, b: -0.025, hT: 0.02, hB: 0.02, w: 0.04 },
  ],
  horn: {
    base0: [0.06, 0.16, 0.15],
    pts: [[0, 0, 0], [0.27, 0.0, 0.1], [0.48, 0.07, 0.22], [0.6, 0.22, 0.42], [0.56, 0.38, 0.64], [0.42, 0.46, 0.82]],
    r0: 0.115, r1: 0.018, ridges: 15,
    base: [0.55, 0.5, 0.42], mid: [1.0, 0.96, 0.86], tip: [0.3, 0.24, 0.2],
  },
  ear: { a: 0.05, b: -0.02, c: 0.21, len: 0.27, wid: 0.085, droop: 0.35, lift: 0.0 },
  eye: [0.23, 0.09, 0.2],
  nostril: [0.85, 0.0, 0.065],
  beard: null,
  forelock: 0.12,
  legs: {
    front: { anchor: [0.72, 1.18, 0.24], upper: [0.06, -0.5], l1: 0.38, l2: 0.31, pastern: 0.12, r: [0.25, 0.165, 0.11, 0.08, 0.085], front: true },
    hind: { anchor: [-0.82, 1.2, 0.22], upper: [0.22, -0.48], l1: 0.42, l2: 0.36, pastern: 0.12, r: [0.27, 0.17, 0.1, 0.078, 0.085], front: false },
  },
  tail: { root: [-1.12, 1.3], len: 0.85, r: 0.04, tuft: 0.2, up: 1.0 },
  coat: [0.56, 0.31, 0.15], coatTop: [0.72, 0.47, 0.25], belly: [0.3, 0.17, 0.09], sock: [0.74, 0.6, 0.42], muzzle: [0.86, 0.72, 0.54], hoof: [0.2, 0.14, 0.1], face: [0.4, 0.21, 0.1],
  shag: 0,
  gloss: 0.12,
};

/** Distance walked by time t: slows to a halt for the stamp, otherwise a heavy uneven plod. Table based. */
class Travel {
  private tab: Float64Array;
  private n = LOOP * 120;
  constructor() {
    const n = this.n;
    this.tab = new Float64Array(n + 1);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / 120;
      acc += this.speed(t) / 120;
      this.tab[i + 1] = acc;
    }
    const k = D / acc;
    for (let i = 0; i <= n; i++) this.tab[i] *= k;
  }
  speed(t: number): number {
    const stop = smooth(STOP0, STOP1, t) * (1 - smooth(GO0, GO1, t));
    return (1 + 0.08 * Math.sin(2 * W * t + 0.3) + 0.05 * Math.sin(5 * W * t + 1.1)) * (1 - stop);
  }
  stopAmount(t: number): number { return smooth(STOP0 - 0.4, STOP1, t) * (1 - smooth(GO0, GO1 + 0.3, t)); }
  at(t: number): number {
    const tt = wrapT(t) * 120;
    const i = Math.min(this.n - 1, Math.floor(tt)), f = tt - i;
    return this.tab[i] + (this.tab[i + 1] - this.tab[i]) * f;
  }
  /** Time at which distance s (0..D) is reached. */
  inv(s: number): number {
    let lo = 0, hi = this.n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.tab[m] < s) lo = m; else hi = m; }
    const a = this.tab[lo], b = this.tab[hi];
    return (lo + (b > a ? (s - a) / (b - a) : 0)) / 120;
  }
}

// event tables (times are fixed in the loop)
const TAIL_SWISH = [6.5, 17.2, 26.8, 33.0, 47.5, 55.4];
const EAR_L = [4.1, 4.5, 15.3, 29.9, 30.3, 51.2];
const EAR_R = [9.8, 22.6, 23.0, 36.4, 49.0, 57.7];
const BLINKS = [3.3, 11.9, 19.4, 27.1, 35.6, 43.4, 50.8, 58.2];
const BREATHS = 16;

class OxScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  readonly cv = new Canvas();
  private cam = new Cam();
  private L = new Light();
  private ox = new Beast(OX);
  private pose = new BeastPose();
  private cast: { beast: Beast; pose: BeastPose; x0: number; z: number; sc: number; ph: number }[] = [];
  private travel = new Travel();
  private valley: Valley;
  private events: Float64Array; // t, x, z, strength
  private nEv = 0;
  private aspect: number; private yawBase: number; private viewH: number; private cw = 0.02; private driftA = 0;
  private noseRel = new Float64Array(6);
  private rest = new Float64Array(12);
  private heroOnly: boolean;
  private yawDbg: number;

  constructor(o: SceneOptions) {
    this.aspect = (o.cols * CW) / (o.rows * CH);
    this.heroOnly = o.settings['zodiac.heroOnly'] === true;
    this.yawDbg = typeof o.settings['zodiac.yaw'] === 'number' ? (o.settings['zodiac.yaw'] as number) : NaN;
    const a = this.aspect;
    this.yawBase = 1.34 - 0.89 * smooth(0.6, 1.6, a);
    const yaw = this.yawBase;
    const lx = this.extent(yaw);
    this.viewH = Math.max(1.98 / 0.7, (lx * (0.85 + 0.21 * smooth(0.6, 1.4, a))) / a);
    const viewW = this.viewH * a;
    this.cw = (this.viewH / o.rows) * (CW / CH);
    this.driftA = Math.max(0.04 * viewW, 0.5 * (viewW - lx * 1.15));
    this.valley = new Valley(o.cols, o.rows, D, o.seed, viewW * 1.25, this.cw);
    // rest stance (local x, y, z) of each hoof
    const fr = OX.legs.front, hd = OX.legs.hind;
    const rest = [fr.anchor[0] + 0.04, 0, -0.27, fr.anchor[0] + 0.04, 0, 0.27, hd.anchor[0] + 0.08, 0, -0.25, hd.anchor[0] + 0.08, 0, 0.25];
    this.rest.set(rest);
    // footfall events: each hoof lands when its phase crosses a whole stride
    const ev: number[] = [];
    for (let leg = 0; leg < 4; leg++) {
      for (let k = 0; k <= STRIDES + 1; k++) {
        const s = (k - LEG_OFF[leg]) * STRIDE;
        if (s < 0 || s >= D) continue;
        const te = this.travel.inv(s);
        if (this.travel.stopAmount(te) > 0.5) continue;
        ev.push(te, s + rest[leg * 3] + BETA * STRIDE * 0.5, rest[leg * 3 + 2], leg < 2 ? 0.8 : 1.0);
      }
    }
    // the stamp
    ev.push(TS, -1, rest[2], 4);
    this.nEv = ev.length / 4;
    this.events = Float64Array.from(ev);
    // a few smaller oxen far behind on very wide canvases
    if (o.cols >= 300) {
      let h = (o.seed * 2654435761) >>> 0;
      const n = o.cols >= 420 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
        // offset from the hero along the path: one ahead, one behind, by a share of the view width
        const x0 = (i === 0 ? -1 : 1) * viewW * (0.42 + 0.12 * (h / 4294967296));
        this.cast.push({ beast: new Beast(OX), pose: new BeastPose(), x0, z: 4.6 + i * 2.8, sc: 0.8 - 0.08 * i, ph: i * 1.7 + (h & 7) });
      }
    }
    // light: key from the upper right front, low sun behind for the rim
    this.L.kx = 0.42; this.L.ky = 0.78; this.L.kz = -0.5;
    this.L.bx = -0.65; this.L.by = 0.38; this.L.bz = 0.66;
    this.L.norm();
  }

  /** Screen-horizontal span (lo, hi) of the ox's bounding corners for a camera yaw, with perspective. */
  private spanLo = 0; private spanHi = 0;
  private span(yaw: number) {
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? 2.0 : -1.25, z = i & 2 ? 0.85 : -0.85, y = i & 4 ? 1.9 : 0;
      const d = 7.5 + (-sn * x + c * z) * 0.99 - 0.13 * (y - 1);
      const v = (c * x + sn * z) * 7.5 / d;
      if (v < lo) lo = v; if (v > hi) hi = v;
    }
    this.spanLo = lo; this.spanHi = hi;
  }
  private extent(yaw: number): number { this.span(yaw); return this.spanHi - this.spanLo; }
  private mid(yaw: number): number { this.span(yaw); return (this.spanLo + this.spanHi) * 0.5; }

  /** Hoof targets and body motion for a walker whose travelled distance is s (world x of the body). */
  private gait(p: BeastPose, s: number, stride: number, stand: number, ox0: number) {
    const ph = s / stride;
    for (let leg = 0; leg < 4; leg++) {
      let psi = ph + LEG_OFF[leg];
      psi -= Math.floor(psi);
      let lx: number, ly = 0;
      const half = BETA * stride * 0.5;
      if (psi < BETA) { lx = half - psi * stride; }
      else {
        const q = (psi - BETA) / (1 - BETA);
        const e = q * q * (3 - 2 * q);
        lx = -half + e * 2 * half;
        ly = 0.2 * Math.pow(Math.sin(Math.PI * q), 0.85) * (leg < 2 ? 1.1 : 0.9);
        p.lift[leg] = Math.sin(Math.PI * Math.min(1, q * 1.2));
      }
      if (psi < BETA) p.lift[leg] = 0;
      const rx = this.rest[leg * 3], rz = this.rest[leg * 3 + 2] * p.scale;
      // lx is already in world units of this walker's stride; only the stance offset scales with its size
      const fx = rx * p.scale + lx, fy = ly * p.scale;
      p.feet[leg * 3] = ox0 + fx * (1 - stand) + rx * p.scale * stand;
      p.feet[leg * 3 + 1] = fy * (1 - stand);
      p.feet[leg * 3 + 2] = p.z + rz;
      p.lift[leg] *= 1 - stand;
      p.swing[leg] = clamp(lx * (1 - stand) * (leg < 2 ? 0.5 : 0.42), -0.38, 0.38);
    }
    const bob = 1 - stand;
    p.y = (-0.03 * Math.cos(4 * Math.PI * ph) - 0.02) * bob * p.scale;
    p.roll = 0.03 * Math.sin(TAU * ph) * bob;
    p.pitch = 0.012 * Math.sin(4 * Math.PI * ph + 1) * bob;
    p.tailPhase = TAU * ph;
  }

  /** A target the head looks towards (yaw), smoothed with a damped spring kernel: a pure function of t. */
  private lookTarget(t: number): number {
    let v = 0.2 * Math.sin(W * t + 0.4) + 0.12 * Math.sin(3 * W * t + 2.0) + 0.06 * Math.sin(7 * W * t + 0.7);
    const st = smooth(STOP0, STOP1 + 0.5, t) * (1 - smooth(TS + 1.2, GO1, t));
    v = v * (1 - st) - 0.42 * st; // turns towards the viewer for the stamp
    return v;
  }
  private headYaw(t: number): number {
    let acc = 0, wsum = 0;
    for (let k = 0; k < 10; k++) {
      const dt = k * 0.12;
      const w = Math.exp(-dt / 0.45) * (1 + 0.6 * Math.cos(dt * 5.5));
      acc += w * this.lookTarget(wrapT(t - dt)); wsum += w;
    }
    return acc / wsum;
  }

  private pulses(t: number, list: number[], dur: number): number {
    let v = 0;
    for (let i = 0; i < list.length; i++) { const a = age(t, list[i]); if (a < dur) v += Math.sin(Math.PI * a / dur); }
    return v;
  }

  render(tIn: number, g: Grid) {
    const t = wrapT(tIn);
    const cv = this.cv, cam = this.cam, L = this.L, p = this.pose, valley = this.valley;
    cv.begin(g);
    const s = this.travel.at(t);
    const stop = this.travel.stopAmount(t);
    // camera: follows the ox, drifts across the frame, swings a little round it, shakes after the stamp
    const stampAge = age(t, TS);
    const shake = stampAge < 2 ? 0.045 * Math.exp(-3 * stampAge) * Math.sin(48 * stampAge) : 0;
    const drift = this.driftA * Math.sin(W * t + 0.3);
    const sway = 0.4 + 0.6 * smooth(0.8, 1.4, this.aspect);
    const yaw = this.yawBase + (0.1 * Math.sin(W * t + 1.2) + 0.05 * Math.sin(2 * W * t) + 0.12 * stop) * sway;
    const yawU = Number.isNaN(this.yawDbg) ? yaw : this.yawDbg;
    valley.wind = 0.5 + 0.3 * Math.sin(2 * W * t + 0.6) + 0.2 * Math.sin(5 * W * t + 1.3);
    // ---- the ox ----
    p.x = s; p.z = 0; p.heading = 0; p.scale = 1; p.t = t;
    this.gait(p, s, STRIDE, stop, s);
    p.x = s;
    // the stamp: rear the near foreleg, hold, slam
    const raise = smooth(40.3, 41.2, t) * (1 - smooth(41.48, 41.62, t));
    const tremble = raise > 0.9 ? 0.012 * Math.sin(t * 70) : 0;
    if (raise > 0) {
      p.feet[0] += (0.2 * raise) ; p.feet[1] = (0.5 * raise + tremble); p.lift[0] = raise; p.swing[0] = 0.45 * raise;
    }
    const jolt = stampAge < 1.5 ? -0.05 * Math.exp(-4 * stampAge) : 0;
    // The ox settles over its planted feet before the striking hoof comes down.
    p.y += jolt - 0.025 * raise;
    p.pitch += 0.032 * raise - 0.03 * (stampAge < 1 ? Math.exp(-3 * stampAge) : 0);
    const ph = s / STRIDE;
    const toss = stampAge < 2.5 ? 0.35 * Math.exp(-2 * stampAge) * Math.sin(Math.min(Math.PI, stampAge * 4)) : 0;
    p.headPitch = 0.07 * Math.sin(4 * Math.PI * ph - 0.8) * (1 - stop) - 0.22 * raise + toss + 0.05 * Math.sin(2 * W * t);
    p.headYaw = this.headYaw(t);
    p.headRoll = 0.06 * Math.sin(TAU * ph + 0.5) * (1 - stop) + 0.1 * raise;
    p.breath = Math.sin((TAU * BREATHS * t) / LOOP);
    let sw = 0;
    for (let i = 0; i < TAIL_SWISH.length; i++) { const a = age(t, TAIL_SWISH[i]); if (a < 3) sw += 0.7 * Math.exp(-1.4 * a) * Math.sin(TAU * 1.2 * a); }
    p.tailSwing = sw + 0.08 * Math.sin(TAU * ph * 0.5);
    p.tailLift = 0.5 * smooth(40.8, 41.6, t) * (1 - smooth(42.5, 44.5, t));
    p.earL = this.pulses(t, EAR_L, 0.32) + 0.4 * raise; p.earR = this.pulses(t, EAR_R, 0.32) + 0.4 * raise;
    p.blink = this.pulses(t, BLINKS, 0.16) > 0.2 ? 1 : 0;
    p.wind = valley.wind; p.windPhase = 3 * W * t;
    // frame the ox from its actual outermost points (horn tips, muzzle, tail, hooves): a first camera, then recentre
    const zoom = 1 + 0.03 * Math.sin(2 * W * t + 0.4) + 0.04 * stop;
    const scl = ((g.rows * CH) / this.viewH) * zoom, pitch = -0.13 + 0.02 * Math.sin(W * t * 3);
    const cy = Math.cos(yawU), sy = Math.sin(yawU);
    let camX = s + 0.35 * cy, camZ = 0.35 * sy;
    cam.set(g.cols, g.rows, scl, yawU, pitch, camX, 0.98 + shake, camZ, 7.5);
    this.ox.extent(cam, p);
    const off = (((this.ox.extMin + this.ox.extMax) * 0.5 - g.cols * 0.5) * CW) / scl - drift;
    camX += off * cy; camZ += off * sy;
    cam.set(g.cols, g.rows, scl, yawU, pitch, camX, 0.98 + shake, camZ, 7.5);
    valley.shafts(L, t, camX, LOOP);
    cv.curTag = 1;
    this.ox.draw(cv, cam, L, p);
    cv.curTag = 0;
    for (let k = 0; k < 6; k++) this.noseRel[k] = this.ox.nose[k] - (k % 3 === 0 ? s : 0);
    valley.shadowX = s - 0.75; valley.shadowZ = 0.85; valley.shadowR = 1.35;
    valley.shadow2X = s; valley.shadow2Z = 0; valley.shadow2R = 1.15;

    // ---- small oxen far behind (wide canvases) ----
    for (let i = 0; i < this.cast.length; i++) {
      const c = this.cast[i], q = c.pose;
      // travels with the hero (so it halts with the herd), drifting ahead and back; A < D / 2pi keeps it walking forwards
      const A = Math.min(4.2, 0.18 * this.viewH * this.aspect);
      const x = s + c.x0 + A * Math.sin((TAU * s) / D + c.ph);
      q.scale = c.sc; q.z = c.z; q.heading = 0;
      // a stride in proportion to its size that still fits a whole number of times into D (the loop closes)
      const strideC = D / Math.round(D / (STRIDE * c.sc));
      this.gait(q, x, strideC, stop, x);
      q.x = x;
      q.headPitch = 0.07 * Math.sin((4 * Math.PI * x) / strideC) * (1 - stop) - 0.25 - 0.15 * Math.sin(2 * W * t + c.ph) - 0.2 * stop;
      q.headYaw = 0.25 * Math.sin(W * 2 * t + c.ph); q.headRoll = 0;
      q.tailSwing = 0.3 * Math.sin(3 * W * t + c.ph); q.tailLift = 0; q.earL = 0; q.earR = 0; q.blink = 0; q.breath = 0;
      if (cam.project(x, 1, c.z) && cam.sx > -60 && cam.sx < g.cols + 60) c.beast.draw(cv, cam, L, q);
    }

    if (this.heroOnly) return;
    // ---- dust, steam, pebbles ----
    this.drawEvents(t, s);
    this.drawBreath(t);
    valley.drawMotes(cv, L, t, LOOP);
    valley.drawBoulders(cv, cam, L, camX);
    valley.drawGrass(cv, cam, L, camX, t, LOOP, this.ox);
    valley.drawCliffs(cv, cam, L, camX, this.cw);
    valley.drawGround(cv, cam, L, t);
    valley.drawSky(cv, cam, L, t, LOOP);
  }

  /** Footfall dust, hoofprints and cracks; the stamp's shock ring, rising dust wall and flying pebbles. */
  private drawEvents(t: number, s: number) {
    const cv = this.cv, cam = this.cam, L = this.L, ev = this.events;
    for (let e = 0; e < this.nEv; e++) {
      const te = ev[e * 4];
      const a = age(t, te);
      const stamp = ev[e * 4 + 3] > 2;
      if (a > (stamp ? 22 : 14)) continue;
      // world position of the event; the stamp lands where the near forehoof is
      let x = stamp ? this.travel.at(TS) + this.rest[0] : ev[e * 4 + 1];
      const z = ev[e * 4 + 2];
      // an event from the previous lap sits one loop's distance behind
      if (te > t) x -= D;
      void s;
      const str = ev[e * 4 + 3];
      // hoofprint
      if (cam.project(x, 0.0, z)) {
        const v = 0.3 * (1 - a / 14);
        // pulled towards the camera so the ground pass (about 0.2 deep per row here) does not cover it
        if (v > 0.02 && a > 0.2) cv.put(cam.sx, cam.sy, cam.sd - 0.25, GL.o, v * 0.55, v * 0.3, v * 0.14);
      }
      // cracks: radial strokes in the ground, longer for the stamp
      const nCr = stamp ? 14 : 3;
      const life = stamp ? 22 : 9;
      if (a < life) {
        const fade = Math.pow(1 - a / life, 0.7) * (stamp ? 1 : 0.75);
        for (let k = 0; k < nCr; k++) {
          const ang = TAU * ihash(e, k, 3) ;
          const grow = stamp ? smooth(0, 0.35, a) : smooth(0, 0.15, a);
          const len = (stamp ? 0.7 + 1.3 * ihash(e, k, 4) : 0.12 + 0.18 * ihash(e, k, 4)) * grow;
          const r0 = stamp ? 0.12 : 0.08;
          let px = x + Math.cos(ang) * r0, pz = z + Math.sin(ang) * r0 * 0.8;
          const segs = stamp ? 4 : 2;
          for (let q = 1; q <= segs; q++) {
            const jag = (ihash(e, k * 7 + q, 5) - 0.5) * 0.7;
            const nx = x + Math.cos(ang + jag * 0.5) * (r0 + (len * q) / segs), nz = z + Math.sin(ang + jag * 0.5) * (r0 + (len * q) / segs) * 0.8;
            const hot = stamp ? Math.exp(-a * 0.8) : 0;
            const v = fade * (0.35 + 0.6 * hot);
            this.ox.stroke(cv, cam, px, 0.0, pz, nx, 0.0, nz, v * 0.85 + hot * 0.3, v * 0.48 + hot * 0.2, v * 0.18, 0.25);
            px = nx; pz = nz;
          }
        }
      }
      // dust puff
      const dl = stamp ? 3.4 : 2.2;
      if (a < dl) {
        const n = stamp ? 70 : 14;
        for (let k = 0; k < n; k++) {
          const h1 = ihash(e, k, 9), h2 = ihash(e, k, 10), h3 = ihash(e, k, 11);
          const ang = TAU * h1;
          const sp = (stamp ? 0.5 + 0.9 * h2 : 0.25 + 0.35 * h2) * (1 - Math.exp(-2.2 * a)) / 2.2 * 2.2;
          const rise = (stamp ? 0.6 : 0.22) * h3 * (1 - Math.exp(-1.5 * a)) * (0.5 + 0.5 * str / 4);
          const px = x + Math.cos(ang) * sp - 0.35 * a * (0.4 + h3), py = 0.04 + rise, pz = z + Math.sin(ang) * sp * 0.7;
          if (!cam.project(px, py, pz)) continue;
          const f = 1 - a / dl;
          const sh = L.shaft(cam.sx, cam.sy);
          const v = f * (0.35 + 0.5 * sh) * (stamp ? 1.2 : 0.9);
          const gl = f > 0.75 ? (h2 < 0.5 ? GL.o : GL.semi) : f > 0.45 ? (h1 < 0.5 ? GL.colon : GL.semi) : h3 < 0.5 ? GL.dot : GL.tick;
          cv.put(cam.sx, cam.sy, cam.sd, gl, v * 0.95, v * 0.66, v * 0.34);
        }
      }
      if (!stamp) continue;
      // shock ring along the ground
      if (a < 3.4) {
        const R = 0.25 + 3.6 * (1 - Math.exp(-1.4 * a));
        const f = 1 - a / 3.4;
        const lift = 0.4 * a * Math.exp(-0.9 * a);
        const nRing = Math.min(900, Math.ceil((TAU * R) / (this.cw * 0.45)));
        for (let k = 0; k < nRing; k++) {
          const ang = (k / nRing) * TAU;
          const jit = ihash(k, 3, 7);
          const py = 0.03 + lift * (0.5 + jit);
          if (!cam.project(x + Math.cos(ang) * R, py, z + Math.sin(ang) * R)) continue;
          const v = Math.pow(f, 0.6) * (0.65 + 0.35 * jit);
          const gl = f > 0.7 ? (jit < 0.5 ? GL.O : GL.zero) : f > 0.4 ? GL.o : f > 0.2 ? GL.colon : GL.dot;
          cv.put(cam.sx, cam.sy, cam.sd, gl, v, v * 0.7 + 0.1 * f, v * 0.3);
          // the dust wall behind the ring front
          for (let layer = 1; layer <= 3; layer++) {
            if (ihash(k, layer, 9) > 0.55) continue;
            const R2 = R * (0.9 - 0.12 * layer + 0.08 * jit), py2 = py + (0.12 + 0.2 * layer) * Math.sqrt(f) * (0.4 + jit) * (1 - Math.exp(-3 * a));
            if (!cam.project(x + Math.cos(ang) * R2, py2, z + Math.sin(ang) * R2)) continue;
            const vv = v * (0.75 - 0.15 * layer);
            const gl2 = f > 0.6 ? (layer === 1 ? GL.o : GL.semi) : f > 0.3 ? GL.colon : GL.dot;
            cv.put(cam.sx, cam.sy, cam.sd, gl2, vv, vv * 0.68, vv * 0.32);
          }
        }
      }
      // pebbles thrown up
      if (a < 2.6) {
        for (let k = 0; k < 44; k++) {
          const h1 = ihash(k, 21, 1), h2 = ihash(k, 22, 1), h3 = ihash(k, 23, 1);
          const ang = TAU * h1, v0 = 0.8 + 1.8 * h2, up = 1.4 + 2.2 * h3;
          let py = 0.05 + up * a - 4.9 * a * a;
          let d = v0 * a;
          if (py < 0) { const tl = (up + Math.sqrt(up * up + 0.98)) / 9.8; d = v0 * tl + 0.3 * v0 * Math.min(a - tl, 0.3); py = 0.01; }
          if (!cam.project(x + Math.cos(ang) * d, py, z + Math.sin(ang) * d * 0.9)) continue;
          const f = 1 - a / 2.6;
          const gl = py > 0.3 ? (h2 < 0.4 ? GL.star : GL.o) : h3 < 0.5 ? GL.o : GL.dot;
          cv.put(cam.sx, cam.sy, cam.sd - 0.01, gl, 0.95 * f + 0.1, 0.62 * f + 0.05, 0.3 * f);
        }
      }
    }
  }

  /** Breath steams from the nostrils on every exhale; a big snort after the stamp. */
  private drawBreath(t: number) {
    const cv = this.cv, cam = this.cam, L = this.L, nr = this.noseRel;
    for (let k = 0; k < BREATHS + 1; k++) {
      const big = k === BREATHS;
      const te = big ? TS + 0.35 : ((k + 0.5) / BREATHS) * LOOP;
      const a = age(t, te);
      const dl = big ? 3.2 : 2.4;
      if (a > dl) continue;
      const sx0 = this.travel.at(te);
      let bx = sx0 + nr[0], by = nr[1], bz = nr[2];
      if (te > t) bx -= D;
      // head direction at emission is not kept; breath blows forward and down, then rises and drifts back
      const f = 1 - a / dl;
      const n = big ? 40 : 16;
      for (let i = 0; i < n; i++) {
        const h1 = ihash(k, i, 41), h2 = ihash(k, i, 42), h3 = ihash(k, i, 43);
        const side = i & 1 ? 1 : -1;
        const out = (big ? 0.9 : 0.45) * (1 - Math.exp(-2.5 * a)) * (0.6 + 0.6 * h1);
        const px = bx + out * 0.8 - 0.12 * a * a, py = by - out * 0.45 + 0.12 * a * a * (0.5 + h2), pz = bz + side * 0.05 + (h3 - 0.5) * out * 0.8 - (big ? 0.3 : 0.1) * out;
        if (!cam.project(px, py, pz)) continue;
        const sh = L.shaft(cam.sx, cam.sy);
        const v = f * (0.32 + 0.4 * sh) * (big ? 1.3 : 1);
        const gl = f > 0.7 ? (h1 < 0.5 ? GL.o : GL.tilde) : f > 0.35 ? (h2 < 0.5 ? GL.tilde : GL.colon) : GL.dot;
        cv.put(cam.sx, cam.sy, cam.sd, gl, v * 0.95, v * 0.88, v * 0.76);
      }
    }
  }
}

export const scene = { id: 'zodiac-ox', name: 'Ox of Earth', create: (o: SceneOptions) => new OxScene(o) } satisfies SceneDef;
