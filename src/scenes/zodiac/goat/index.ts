// Original scene for this project (not derived from any other work).
// Goat of Earth: a bearded mountain goat leaps from ledge to ledge across clay-coloured crags in
// a low golden sun. The ledges form a closed loop (the crag repeats every D world units, the goat goes round
// it once per loop). Memorable moment: a long jump across a wide gap while a rock breaks away and tumbles.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Cam, Canvas, Light, GL, CW, CH, ihash } from '../ox/canvas.js';
import { Beast, BeastPose, type BeastSpec } from '../ox/beast.js';
import { Valley } from '../ox/valley.js';
import { Crag, type Ledge } from './crag.js';
import { TAU, clamp, mulberry32 } from '../../kit/math.js';

const LOOP = 60;
const SEAM_SHIFT = 2.7;
const W = TAU / LOOP;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.12, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const STRIDE = 0.62, BETA = 0.62;
const LEG_OFF = [0.25, 0.75, 0.0, 0.5];
const smooth = (a: number, b: number, x: number) => { let v = (x - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };
const wrapT = (t: number) => ((t % LOOP) + LOOP) % LOOP;
const age = (t: number, te: number) => ((((t - te) % LOOP) + LOOP) % LOOP);

export const GOAT: BeastSpec = {
  torso: [
    { x: -0.68, y: 0.9, hT: 0.06, hB: 0.06, w: 0.05 },
    { x: -0.61, y: 0.91, hT: 0.17, hB: 0.2, w: 0.15 },
    { x: -0.44, y: 0.9, hT: 0.2, hB: 0.25, w: 0.19 },
    { x: -0.16, y: 0.88, hT: 0.21, hB: 0.28, w: 0.21 },
    { x: 0.14, y: 0.89, hT: 0.22, hB: 0.3, w: 0.2 },
    { x: 0.38, y: 0.93, hT: 0.23, hB: 0.29, w: 0.17 },
    { x: 0.54, y: 1.0, hT: 0.2, hB: 0.24, w: 0.135 },
    { x: 0.64, y: 1.12, hT: 0.16, hB: 0.17, w: 0.105 },
    { x: 0.72, y: 1.24, hT: 0.12, hB: 0.12, w: 0.09 },
  ],
  box: 0.9,
  lobes: [
    { x: 0.38, e: 0.0, sx: 0.14, se: 0.55, amp: 0.1, leg: 0 },
    { x: 0.5, e: -0.8, sx: 0.1, se: 0.4, amp: 0.1, leg: 0 },
    { x: -0.48, e: 0.1, sx: 0.16, se: 0.6, amp: 0.12, leg: 1 },
    { x: -0.32, e: -0.5, sx: 0.1, se: 0.4, amp: 0.08, leg: 1 },
  ],
  ribs: 0.012,
  neckFrom: 0.5, neckTo: 0.78,
  headPivot: [0.74, 1.25],
  headRest: -0.88,
  head: [
    { a: -0.06, b: 0.0, hT: 0.09, hB: 0.08, w: 0.1 },
    { a: 0.06, b: 0.01, hT: 0.12, hB: 0.1, w: 0.115 },
    { a: 0.22, b: 0.0, hT: 0.1, hB: 0.1, w: 0.095 },
    { a: 0.31, b: -0.01, hT: 0.08, hB: 0.085, w: 0.087 },
    { a: 0.41, b: -0.015, hT: 0.072, hB: 0.078, w: 0.080 },
    { a: 0.48, b: -0.02, hT: 0.048, hB: 0.052, w: 0.060 },
    { a: 0.51, b: -0.02, hT: 0.01, hB: 0.01, w: 0.018 },
  ],
  horn: {
    // Heavy ridged horns curl beside the cheeks; the beard hangs clear of the curl.
    base0: [0.05, 0.11, 0.07],
    pts: [[0, 0, 0], [0.05, 0.07, 0.13], [0.12, 0.2, 0.2], [0.19, 0.33, 0.12], [0.24, 0.35, -0.05], [0.26, 0.23, -0.16], [0.25, 0.07, -0.18], [0.22, -0.01, -0.08]],
    r0: 0.07, r1: 0.022, ridges: 24,
    base: [0.5, 0.42, 0.33], mid: [0.86, 0.76, 0.58], tip: [0.96, 0.9, 0.74],
  },
  ear: { a: 0.05, b: -0.03, c: 0.09, len: 0.11, wid: 0.045, droop: 0.8, lift: 0.0 },
  eye: [0.16, 0.06, 0.095],
  nostril: [0.48, 0.0, 0.03],
  beard: { a: 0.37, b: -0.07, len: 0.30, strands: 10 },
  forelock: 0.05,
  legs: {
    front: { anchor: [0.38, 0.95, 0.14], upper: [0.03, -0.32], l1: 0.28, l2: 0.25, pastern: 0.08, r: [0.12, 0.075, 0.047, 0.036, 0.042], front: true },
    hind: { anchor: [-0.46, 0.98, 0.13], upper: [0.16, -0.33], l1: 0.3, l2: 0.28, pastern: 0.08, r: [0.14, 0.085, 0.045, 0.035, 0.042], front: false },
  },
  tail: { root: [-0.66, 1.0], len: 0.20, r: 0.033, tuft: 0.06, up: 0.78 },
  coat: [0.84, 0.79, 0.68], coatTop: [0.96, 0.91, 0.80], belly: [0.56, 0.48, 0.38], sock: [0.42, 0.35, 0.28], muzzle: [0.57, 0.50, 0.42], hoof: [0.18, 0.14, 0.11], face: [0.87, 0.79, 0.67],
  shag: 0.16,
  gloss: 0.08,
};

// The ledges: length, gap after it, height of the top. Ledge 3 ends in the long jump.
const LEDGES: [number, number, number][] = [
  [2.0, 0.9, 0.0], [1.4, 0.8, 0.55], [1.6, 0.9, 1.0], [1.8, 1.9, 0.6], [1.3, 0.8, 0.2], [1.5, 1.0, -0.3],
];
const LONG = 3;
const HIND = -0.44, FRONT = 0.4; // hoof x relative to the body origin

interface Seg { t0: number; land: number; idle1: number; walk: number; idle2: number; crouch: number; fly: number; xa: number; xb: number; ya: number; yb: number; k: number }

class GoatScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  readonly cv = new Canvas();
  private cam = new Cam();
  private L = new Light();
  private goat = new Beast(GOAT);
  private pose = new BeastPose();
  private ledges: Ledge[] = [];
  private D: number;
  private segs: Seg[] = [];
  private crag: Crag;
  private valley: Valley;
  private viewH: number; private aspect: number; private yawBase: number; private cw: number;
  private heroOnly: boolean;
  private cast: { beast: Beast; pose: BeastPose; x: number; y: number; z: number; ph: number }[] = [];
  // KEEP: render advances the route by SEAM_SHIFT. Apply the inverse to the
  // impact, otherwise the foreground reacts 2.7 seconds after the landing.
  get impactTime() { return wrapT(this.segs[LONG + 1].t0 - SEAM_SHIFT); }
  private driftA = 0;
  private yawDbg: number;
  // body state for the current frame
  private fxa = 0; private fxb = 0; private fya = 0; private fyb = 0;
  private bx = 0; private by = 0; private bpitch = 0; private mode = 0; private local = 0; private fly = 0; private crouch = 0; private landAge = 9; private seg = 0;

  constructor(o: SceneOptions) {
    this.heroOnly = o.settings['zodiac.heroOnly'] === true;
    this.yawDbg = typeof o.settings['zodiac.yaw'] === 'number' ? (o.settings['zodiac.yaw'] as number) : NaN;
    this.aspect = (o.cols * CW) / (o.rows * CH);
    const a = this.aspect;
    let x = 0;
    for (const [len, gap, y] of LEDGES) { this.ledges.push({ x, len, y, z0: -0.42, z1: 0.42 }); x += len + gap; }
    this.D = x;
    // timeline: each ledge gets landing, a look round, a walk to the edge, a look at the gap, a crouch and the leap
    const n = LEDGES.length;
    const fixed: number[] = [];
    let sumFixed = 0;
    for (let k = 0; k < n; k++) {
      const lg = this.ledges[k];
      const walk = Math.max(0.2, lg.len - (FRONT - HIND) - 0.2) / 0.42;
      const gap = LEDGES[k][1];
      const fly = k === LONG ? 1.35 : 0.55 + 0.2 * gap;
      const f = 0.55 + walk + 0.45 + fly;
      fixed.push(walk, fly);
      sumFixed += f;
    }
    const idle = (LOOP - sumFixed) / (2 * n);
    let t = 0;
    for (let k = 0; k < n; k++) {
      const lg = this.ledges[k], nx = this.ledges[(k + 1) % n];
      const xa = lg.x - HIND + 0.08, xb = lg.x + lg.len - FRONT - 0.06;
      const seg: Seg = { t0: t, land: 0.55, idle1: idle * (k === LONG ? 0.6 : 1.1), walk: fixed[k * 2], idle2: idle * (k === LONG ? 1.4 : 0.9), crouch: 0.45, fly: fixed[k * 2 + 1], xa, xb, ya: lg.y, yb: nx.y, k };
      this.segs.push(seg);
      t += seg.land + seg.idle1 + seg.walk + seg.idle2 + seg.crouch + seg.fly;
    }
    this.yawBase = 1.05 - 0.6 * smooth(0.6, 1.6, a);
    const yaw = this.yawBase;
    const ext = 1.75 * Math.abs(Math.cos(yaw)) + 0.9 * Math.abs(Math.sin(yaw));
    this.viewH = Math.max(1.58 / 0.6, (ext * (0.95 + 0.25 * smooth(0.6, 1.4, a))) / a);
    this.cw = (this.viewH / o.rows) * (CW / CH);
    // a second row of crags further back (dimmer, in the haze); goats stand on two of them on very wide canvases
    const nearN = this.ledges.length;
    const rnd = mulberry32(o.seed * 977 + 3);
    const nf = 5;
    for (let k = 0; k < nf; k++) {
      const len = 1.0 + 0.9 * rnd();
      const z0 = 3.0 + 1.6 * rnd();
      this.ledges.push({ x: (k / nf) * this.D + rnd() * 1.2, len, y: -0.2 + 1.7 * rnd(), z0, z1: z0 + 0.9 });
    }
    if (o.cols >= 300) {
      for (let i = 0; i < 2; i++) {
        const lg = this.ledges[nearN + i * 2 + 1];
        const b = new Beast(GOAT); b.exposure = 0.95;
        this.cast.push({ beast: b, pose: new BeastPose(), x: lg.x + lg.len * 0.5, y: lg.y, z: (lg.z0 + lg.z1) * 0.5, ph: i * 2.3 + rnd() * 3 });
      }
    }
    this.driftA = Math.max(0.05 * this.viewH * a, 0.32 * (this.viewH * a - 2.4));
    this.crag = new Crag(this.ledges, this.D, o.cols, o.rows);
    this.valley = new Valley(o.cols, o.rows, this.D, o.seed + 5, this.viewH * a * 1.25, this.cw);
    this.valley.peaks = true;
    this.L.kx = 0.45; this.L.ky = 0.7; this.L.kz = -0.55;
    this.L.bx = -0.7; this.L.by = 0.25; this.L.bz = 0.67;
    this.L.rim = [1.0, 0.62, 0.2];
    this.L.norm();
    this.goat.exposure = 1.55;
  }

  /** Where the goat is at time t: body x, y, pitch, mode (0 stand, 1 walk, 2 fly), local walk distance. */
  private body(tIn: number) {
    const t = wrapT(tIn);
    let k = 0;
    while (k < this.segs.length - 1 && this.segs[k + 1].t0 <= t) k++;
    const s = this.segs[k];
    let u = t - s.t0;
    this.seg = k; this.crouch = 0; this.fly = 0; this.landAge = 9; this.bpitch = 0; this.local = 0;
    const lap = 0;
    void lap;
    const tl = s.land, t1 = tl + s.idle1, t2 = t1 + s.walk, t3 = t2 + s.idle2, t4 = t3 + s.crouch;
    // landing age carries over from the previous leap
    this.landAge = u;
    if (u < t1) { this.mode = 0; this.bx = s.xa; this.by = s.ya; return; }
    if (u < t2) {
      const q = (u - t1) / s.walk;
      const e = q * q * (3 - 2 * q) * 0.6 + q * 0.4;
      this.mode = 1; this.bx = s.xa + (s.xb - s.xa) * e; this.by = s.ya; this.local = this.bx - s.xa; return;
    }
    if (u < t4) {
      this.mode = 0; this.bx = s.xb; this.by = s.ya;
      this.crouch = smooth(t3, t4, u) * (u < t3 ? 0 : 1) + (u >= t3 ? 0 : 0);
      return;
    }
    // the leap: a ballistic arc from the edge of this ledge to the next one
    u -= t4;
    const q = u / s.fly;
    const nx = this.segs[(k + 1) % this.segs.length];
    const xb2 = nx.xa + (k === this.segs.length - 1 ? this.D : 0);
    const gapH = 0.35 + 0.18 * (xb2 - s.xb) + Math.max(0, s.yb - s.ya) * 0.6;
    this.mode = 2; this.fly = q;
    this.bx = s.xb + (xb2 - s.xb) * q;
    this.by = s.ya + (s.yb - s.ya) * q + gapH * 4 * q * (1 - q);
    // pitch follows the arc's slope
    const dy = (s.yb - s.ya) + gapH * 4 * (1 - 2 * q), dx = xb2 - s.xb;
    // the arc's pitch fades in after the push and out before touchdown; the crouch unwinds over the push
    this.bpitch = Math.atan2(dy, dx) * 0.55 * smooth(0, 0.22, q) * (1 - smooth(0.78, 1, q));
    this.crouch = 1 - smooth(0, 0.2, q);
    this.fxa = s.xb; this.fxb = xb2; this.fya = s.ya; this.fyb = s.yb;
  }

  /** Smoothed camera target: the body position averaged over the last second (pure in t). */
  private camTarget(t: number, out: Float64Array) {
    let sx = 0, sy = 0, sw = 0;
    const t0 = wrapT(t);
    this.body(t0);
    const refX = this.bx;
    // a window centred on t: the camera anticipates a leap as much as it trails it
    for (let k = -6; k <= 6; k++) {
      const dt = k * 0.13;
      const w = Math.exp(-(dt * dt) / 0.25);
      this.body(t0 - dt);
      let x = this.bx;
      x += this.D * Math.round((refX - x) / this.D);
      sx += w * x; sy += w * this.by; sw += w;
    }
    out[0] = sx / sw; out[1] = sy / sw;
  }
  private ct = new Float64Array(2);

  render(tIn: number, g: Grid) {
    // the timeline is offset so the loop seam falls while the goat stands on a ledge (never on a landing)
    const t = wrapT(tIn + SEAM_SHIFT);
    const cv = this.cv, cam = this.cam, L = this.L, p = this.pose;
    cv.begin(g);
    this.camTarget(t, this.ct);
    this.body(t);
    const yaw = Number.isNaN(this.yawDbg) ? this.yawBase + 0.1 * Math.sin(W * t + 0.7) + 0.05 * Math.sin(3 * W * t) : this.yawDbg;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const drift = this.driftA * Math.sin(W * t + 0.4) + 0.03 * this.viewH * this.aspect * Math.sin(W * t * 3);
    const mid = 0.1;
    const tx = this.ct[0] + (mid - drift) * c, tz = (mid - drift) * sn;
    // keep the body origin near the middle; jumps lift the frame with a lag
    // rise with the goat when it is above where the smoothing has the camera (upward leaps)
    const ty = this.ct[1] + 0.7 + 0.45 * Math.max(0, this.by - this.ct[1]);
    // pull back a little for the long jump so both ledges and the gap are in view
    const sL = this.segs[LONG];
    const tLong = sL.t0 + sL.land + sL.idle1 + sL.walk + sL.idle2 + sL.crouch + sL.fly * 0.5;
    const dl = (t - tLong) / 1.6;
    const pull = Math.exp(-dl * dl) * (1 - smooth(1.3, 2.4, this.aspect)) * 0.6;
    const v = this.valley;
    v.wind = 0.6 + 0.3 * Math.sin(2 * W * t + 0.6) + 0.25 * Math.sin(5 * W * t + 1.3);
    this.pose3(p, t);
    const scl = (g.rows * CH) / this.viewH * (1 + 0.03 * Math.sin(2 * W * t)) * (1 - 0.36 * pull), pitch = -0.05 + 0.02 * Math.sin(3 * W * t + 1);
    cam.set(g.cols, g.rows, scl, yaw, pitch, tx, ty, tz, 7);
    // the smoothed camera keeps its lag and lead, but is pushed so horns, muzzle and tail never leave the frame
    this.goat.extent(cam, p);
    const m = 2.5;
    let push = 0;
    if (this.goat.extMax - this.goat.extMin > g.cols - 2 * m) push = (this.goat.extMin + this.goat.extMax) * 0.5 - g.cols * 0.5;
    else if (this.goat.extMin < m) push = this.goat.extMin - m;
    else if (this.goat.extMax > g.cols - m) push = this.goat.extMax - (g.cols - m);
    const sh = (push * CW) / scl;
    const tx2 = tx + sh * c, tz2 = tz + sh * sn;
    cam.set(g.cols, g.rows, scl, yaw, pitch, tx2, ty, tz2, 7);
    v.shafts(L, t, tx2, LOOP);
    v.lift = (ty - 1) * (g.rows / this.viewH) * 0.4;

    // ---- the goat ----
    cv.curTag = 1;
    this.goat.draw(cv, cam, L, p);
    cv.curTag = 0;
    if (this.heroOnly) return;
    // the far goats: standing on the back crags, looking round, ears and tails busy
    for (let i = 0; i < this.cast.length; i++) {
      const c = this.cast[i], q = c.pose;
      const x = c.x + this.D * Math.round((tx2 - c.x) / this.D);
      q.scale = 0.62; q.x = x; q.y = c.y; q.z = c.z; q.heading = i === 0 ? 0.4 : Math.PI - 0.5; q.pitch = 0; q.roll = 0;
      const ch = Math.cos(q.heading), sh = Math.sin(q.heading);
      for (let leg = 0; leg < 4; leg++) {
        const lx = (leg < 2 ? FRONT : HIND) * q.scale, lz = (leg % 2 === 0 ? -0.13 : 0.13) * q.scale;
        q.feet[leg * 3] = x + ch * lx - sh * lz; q.feet[leg * 3 + 1] = c.y; q.feet[leg * 3 + 2] = c.z + sh * lx + ch * lz;
        q.lift[leg] = 0; q.swing[leg] = 0;
      }
      const graze = Math.max(0, Math.sin(W * 3 * t + c.ph));
      q.headPitch = -0.7 * graze * graze + 0.15 * Math.sin(W * 7 * t + c.ph); q.headYaw = 0.5 * Math.sin(W * 2 * t + c.ph) * (1 - graze); q.headRoll = 0;
      q.tailSwing = 0.3 * Math.sin(W * 11 * t + c.ph); q.tailLift = 0; q.tailPhase = W * 13 * t;
      q.earL = Math.max(0, Math.sin(W * 9 * t + c.ph)) ** 10; q.earR = 0; q.blink = 0; q.breath = 0; q.wind = this.valley.wind; q.windPhase = W * 18 * t;
      if (cam.project(x, c.y + 0.5, c.z) && cam.sx > -40 && cam.sx < g.cols + 40) c.beast.draw(cv, cam, L, q);
    }
    this.drawKicks(t);
    v.drawMotes(cv, L, t, LOOP);
    this.crag.drawPillars(cv, cam, L, tx2, t, LOOP);
    v.drawCliffs(cv, cam, L, tx2, this.cw);
    // the sun sits low behind the far peaks, upper left, drifting a little with the camera
    const hz = cam.horizonRow();
    this.crag.drawSun(cv, t, LOOP, g.cols * (0.24 + 0.03 * Math.sin(W * t)) , hz - g.rows * 0.3 + v.lift * 0.2, Math.max(3, g.rows * 0.07));
    v.drawSky(cv, cam, L, t, LOOP);
    this.crag.drawHaze(cv, t, LOOP, L);
  }

  /** Pose for time t: legs walk, stand, crouch, tuck and reach; head looks round; beard and fur in the wind. */
  private pose3(p: BeastPose, t: number) {
    this.body(t);
    const s = this.segs[this.seg];
    p.scale = 1; p.heading = 0; p.z = 0; p.t = t;
    p.x = this.bx;
    const crouch = this.crouch;
    const landK = this.mode === 2 ? 0 : Math.exp(-this.landAge * 5) * (this.landAge < 1 ? 1 : 0);
    p.y = this.by - 0.1 * crouch - 0.12 * landK * Math.sin(Math.min(Math.PI, this.landAge * 9) + 0.3);
    p.pitch = this.bpitch + 0.1 * crouch - 0.06 * landK;
    p.roll = 0;
    const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
    if (this.mode === 2) {
      // flight: hind legs push back at takeoff then tuck; forelegs fold, then reach for the landing
      const q = this.fly;
      const push = 1 - smooth(0, 0.35, q), reach = smooth(0.6, 0.95, q);
      for (let leg = 0; leg < 4; leg++) {
        const front = leg < 2, side = leg % 2 === 0 ? -1 : 1;
        // targets in the body's frame (x forward, y up from the hoof line)
        let lx: number, ly: number;
        if (front) { lx = FRONT + 0.05 + 0.2 * reach - 0.12 * (1 - reach) * (1 - push); ly = 0.3 * (1 - reach) * (1 - 0.4 * push) - 0.04 * reach; }
        else { lx = HIND - 0.3 * push + 0.08 * (1 - push); ly = 0.26 * (1 - push) + 0.02 * push; }
        const tx = p.x + cp * lx - sp * ly, ty = p.y + sp * lx + cp * ly;
        // hooves leave the takeoff spot and arrive on the landing spot instead of jumping there
        const w0 = front ? 1 - smooth(0, 0.26, q) : 1 - smooth(0.04, 0.34, q);
        const w1 = front ? smooth(0.8, 1, q) : smooth(0.86, 1, q);
        const rx = front ? FRONT : HIND;
        const wt = 1 - w0 - w1;
        p.feet[leg * 3] = tx * wt + (this.fxa + rx) * w0 + (this.fxb + rx) * w1;
        p.feet[leg * 3 + 1] = ty * wt + this.fya * w0 + this.fyb * w1;
        p.feet[leg * 3 + 2] = side * 0.13;
        p.lift[leg] = (front ? 1 - reach * 0.6 : 1 - push * 0.5) * wt;
        p.swing[leg] = front ? 0.35 - 0.6 * reach : -0.4 * push + 0.2 * (1 - push);
      }
    } else {
      const stand = this.mode === 1 ? 1 - smooth(0, 0.25, this.local) * smooth(s.xb - s.xa, s.xb - s.xa - 0.25, this.local) : 1;
      const ph = this.local / STRIDE;
      for (let leg = 0; leg < 4; leg++) {
        const front = leg < 2, side = leg % 2 === 0 ? -1 : 1;
        const rx = front ? FRONT : HIND;
        let psi = ph + LEG_OFF[leg]; psi -= Math.floor(psi);
        let lx: number, ly = 0, lift = 0;
        const half = BETA * STRIDE * 0.5;
        if (psi < BETA) lx = half - psi * STRIDE;
        else { const q = (psi - BETA) / (1 - BETA); const e = q * q * (3 - 2 * q); lx = -half + e * 2 * half; ly = 0.12 * Math.sin(Math.PI * q); lift = Math.sin(Math.PI * q); }
        p.feet[leg * 3] = p.x + rx + lx * (1 - stand);
        p.feet[leg * 3 + 1] = this.by + ly * (1 - stand);
        p.feet[leg * 3 + 2] = side * 0.13;
        p.lift[leg] = lift * (1 - stand);
        p.swing[leg] = clamp(lx * (1 - stand) * 0.6, -0.35, 0.35) + (front ? 0 : -0.15 * crouch);
      }
      if (this.mode === 1) { p.y += -0.02 * Math.cos(4 * Math.PI * ph) * (1 - stand); p.roll = 0.03 * Math.sin(TAU * ph) * (1 - stand); }
    }
    // head: during the first idle it looks round (and once towards the viewer); before the leap it eyes the gap
    const seg = this.segs[this.seg];
    const u = wrapT(t) - seg.t0;
    const inIdle1 = u > seg.land && u < seg.land + seg.idle1;
    const inIdle2 = u > seg.land + seg.idle1 + seg.walk && u < seg.land + seg.idle1 + seg.walk + seg.idle2 + seg.crouch;
    const look = inIdle1 ? Math.sin(((u - seg.land) / seg.idle1) * Math.PI) : 0;
    const eye = inIdle2 ? smooth(0, 0.6, u - seg.land - seg.idle1 - seg.walk) : 0;
    const towardsViewer = (this.seg % 2 === 0 ? -0.75 : 0.45) * look;
    p.headYaw = towardsViewer * (1 - eye) + 0.08 * Math.sin(W * 7 * t);
    p.headPitch = 0.25 * look - 0.3 * eye + (this.mode === 2 ? (0.15 + 0.2 * (this.fly - 0.5)) * smooth(0, 0.3, this.fly) * (1 - smooth(0.75, 1, this.fly)) - 0.3 * (1 - smooth(0, 0.3, this.fly)) : 0) + 0.05 * Math.sin(W * 5 * t);
    p.headRoll = 0.1 * look * Math.sin(W * 11 * t);
    p.tailSwing = 0.25 * Math.sin(W * 13 * t) + (this.mode === 2 ? 0.3 : 0);
    p.tailPhase = W * 17 * t; p.tailLift = this.mode === 2 ? 0.4 : 0;
    p.earL = Math.max(0, Math.sin(W * 9 * t + 1)) ** 12; p.earR = Math.max(0, Math.sin(W * 7 * t + 2)) ** 12;
    p.blink = Math.max(0, Math.sin(W * 10 * t)) > 0.995 ? 1 : 0;
    p.breath = Math.sin(W * 14 * t);
    p.wind = this.valley.wind + (this.mode === 2 ? 0.6 : 0); p.windPhase = W * 6 * t * 3;
  }

  /** Pebbles from the hooves at each takeoff and landing; the rock that breaks off at the long jump. */
  private drawKicks(t: number) {
    const cv = this.cv, cam = this.cam, L = this.L;
    const n = this.segs.length;
    for (let k = 0; k < n; k++) {
      const s = this.segs[k];
      const tTake = s.t0 + s.land + s.idle1 + s.walk + s.idle2 + s.crouch;
      const tLand = tTake + s.fly;
      // takeoff: grit sprays back off the edge and falls into the gap
      const a = age(t, tTake);
      if (a < 2.2) {
        let x0 = s.xb + HIND;
        if (tTake > t + 1e-6 && a > 0) x0 -= this.D;
        for (let i = 0; i < (k === LONG ? 26 : 12); i++) {
          const h1 = ihash(k, i, 1), h2 = ihash(k, i, 2), h3 = ihash(k, i, 3);
          const vx = -0.4 - 0.9 * h1, vy = 0.5 + 1.2 * h2, vz = (h3 - 0.5) * 0.9;
          const px = x0 + vx * a + 0.6, py = s.ya + 0.02 + vy * a - 4.9 * a * a, pz = vz * a;
          if (!cam.project(px, py, pz)) continue;
          const f = 1 - a / 2.2;
          const sh = L.shaft(cam.sx, cam.sy);
          const v = (0.45 + 0.4 * sh) * f + 0.1;
          cv.put(cam.sx, cam.sy, cam.sd, h1 < 0.3 ? GL.o : h1 < 0.7 ? GL.dot : GL.comma, v, v * 0.66, v * 0.36);
        }
        // a dust puff where the hind hooves pushed off
        for (let i = 0; i < 10; i++) {
          const h1 = ihash(k, i, 7), h2 = ihash(k, i, 8);
          const r = 0.1 + 0.4 * (1 - Math.exp(-2 * a)) * h1;
          const px = x0 - 0.2 * a + Math.cos(h2 * TAU) * r, py = s.ya + 0.05 + 0.25 * a * h2, pz = Math.sin(h2 * TAU) * r * 0.5;
          if (a > 1.4 || !cam.project(px, py, pz)) continue;
          const v = 0.35 * (1 - a / 1.4);
          cv.put(cam.sx, cam.sy, cam.sd, a < 0.5 ? GL.semi : GL.dot, v, v * 0.7, v * 0.4);
        }
      }
      // landing: a puff and a scatter of pebbles rolling forward
      const b = age(t, tLand);
      if (b < 1.8) {
        const nx = this.segs[(k + 1) % n];
        let x0 = nx.xa + FRONT;
        if (k === n - 1) x0 += this.D;
        if (tLand > t + 1e-6 && b > 0) x0 -= this.D;
        const y0 = nx.ya;
        for (let i = 0; i < 18; i++) {
          const h1 = ihash(k, i, 21), h2 = ihash(k, i, 22), h3 = ihash(k, i, 23);
          const ang = TAU * h1;
          const r = (0.12 + 0.55 * h2) * (1 - Math.exp(-2.5 * b));
          const px = x0 + Math.cos(ang) * r - 0.2, py = y0 + 0.04 + (0.3 * h3) * b * Math.exp(-b), pz = Math.sin(ang) * r * 0.6;
          if (!cam.project(px, py, pz)) continue;
          const f = 1 - b / 1.8;
          const v = 0.42 * f + 0.06;
          cv.put(cam.sx, cam.sy, cam.sd, f > 0.6 ? (h3 < 0.5 ? GL.o : GL.semi) : f > 0.3 ? GL.colon : GL.dot, v, v * 0.7, v * 0.38);
        }
      }
    }
    // the long jump: a rock breaks from the lip of the takeoff ledge and tumbles into the gap
    const s = this.segs[LONG];
    const tTake = s.t0 + s.land + s.idle1 + s.walk + s.idle2 + s.crouch;
    const a = age(t, tTake + 0.08);
    if (a < 4.5) {
      let x0 = this.ledges[LONG].x + this.ledges[LONG].len - 0.12;
      if (tTake + 0.08 > t + 1e-6 && a > 0) x0 -= this.D;
      const y0 = this.ledges[LONG].y - 0.1;
      // falls along the pillar face, knocks once against it, then drops away
      const g = 9.8 * 0.55;
      const bounce = 0.55;
      let px: number, py: number;
      if (a < bounce) { px = x0 + 0.35 * a; py = y0 - 0.5 * g * a * a; }
      else { const b = a - bounce; px = x0 + 0.35 * bounce + 0.55 * b; py = y0 - 0.5 * g * bounce * bounce + 0.9 * b - 0.5 * g * b * b - g * bounce * b * 0.4; }
      const pz = -0.8 - 0.25 * a;
      const R = 0.16;
      const rot = a * 7;
      for (let i = 0; i < 26; i++) {
        const th = (i / 26) * TAU;
        for (let j = 0; j < 3; j++) {
          const rr = R * (0.4 + 0.3 * j) * (1 + 0.25 * Math.sin(th * 3 + rot));
          const qx = px + Math.cos(th + rot) * rr, qy = py + Math.sin(th + rot) * rr * 0.85;
          if (!cam.project(qx, qy, pz)) continue;
          const lit = 0.5 + 0.5 * Math.cos(th + rot - 2.2);
          const v = 0.25 + 0.55 * lit * (j === 2 ? 1 : 0.7);
          cv.put(cam.sx, cam.sy, cam.sd, j === 2 ? (lit > 0.6 ? GL.O : GL.o) : lit > 0.5 ? glyphHash(i) : GL.hash, v, v * 0.6, v * 0.32);
        }
      }
      // its dust trail and the grit that follows it down
      for (let i = 1; i <= 16; i++) {
        const da = a - i * 0.07;
        if (da < 0) break;
        let qx: number, qy: number;
        if (da < bounce) { qx = x0 + 0.35 * da; qy = y0 - 0.5 * g * da * da; }
        else { const b = da - bounce; qx = x0 + 0.35 * bounce + 0.55 * b; qy = y0 - 0.5 * g * bounce * bounce + 0.9 * b - 0.5 * g * b * b - g * bounce * b * 0.4; }
        qx += (ihash(i, 5, 1) - 0.5) * 0.1 * i * 0.3; qy += 0.04 * i * 0.3;
        if (!cam.project(qx, qy, -0.8 - 0.25 * da)) continue;
        const v = 0.35 * (1 - i / 17);
        cv.put(cam.sx, cam.sy, cam.sd + 0.01, i < 5 ? GL.colon : GL.dot, v, v * 0.68, v * 0.36);
      }
    }
  }
}
function glyphHash(i: number): number { return i % 3 === 0 ? GL.at : i % 3 === 1 ? GL.zero : GL.hash; }

export const scene = { id: 'zodiac-goat', name: 'Goat of Earth', create: (o: SceneOptions) => new GoatScene(o) } satisfies SceneDef;
