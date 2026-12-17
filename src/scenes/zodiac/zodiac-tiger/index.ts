// Original scene for this project (not derived from any other work).
// Tiger of Wood: a tiger prowls through a moonlit bamboo grove at night. It walks, breaks into a trot,
// stops, turns its head to the viewer and roars; the bamboo shudders and sheds a burst of leaves.
// The camera travels with the tiger, so the grove scrolls past in layers; wide canvases let the
// tiger roam across the width and show smaller tigers deeper in the grove.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { CH, CW } from '../../dragon/raster.js';
import { clamp, mulberry32, TAU } from '../../kit/math.js';
import { Quad, restPose, type LightRig, type QuadView } from './quad.js';
import { TIGER, TigerCoat } from './tiger.js';
import { LOOP, W, TigerTimeline, VW, win, T_SHOCK } from './timeline.js';
import { Grove, type GroveState } from './grove.js';
import { touchdowns, ph } from './paws.js';

const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };

const LIGHT: LightRig = {
  key: norm([-0.35, 0.6, -0.72]), keyCol: [1.0, 0.97, 0.9], amb: [0.075, 0.089, 0.075],
  rimCol: [0.3, 0.85, 0.6], rimDir: [0.8, 0.6], edgeCol: [0.2, 0.5, 0.35], fill: 0.2,
};
function norm(v: number[]) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }

class TigerScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private quad: Quad;
  get cv() { return this.quad; }
  private coat = new TigerCoat();
  private tl: TigerTimeline;
  private view: QuadView;
  private viewW: number; private ppu: number; private groundY: number; private yaw: number; private roam: number;
  private pose = restPose();
  private grove: Grove;
  private st: GroveState = { camX: 0, shockX: 0, shockY: 0, shockT: -1 };
  private shockX0 = 0; private shockCam0 = 0; private shockY0 = 0;
  private cols: number;
  private cousins: { q: Quad; pose: ReturnType<typeof restPose>; view: QuadView; p: number; toff: number; u0: number; period: number }[] = [];

  constructor(o: SceneOptions) {
    const aspect = (o.cols * CW) / (o.rows * CH);
    this.yaw = 0.95 + (0.25 - 0.95) * clamp((aspect - 0.6) / 1.6, 0, 1);
    const len = 1.95 * Math.cos(this.yaw) + 0.45;
    const viewH = Math.max(2.3, len / (aspect * (aspect < 1 ? 0.83 : 0.8)));
    this.viewW = viewH * aspect;
    this.ppu = (o.rows * CH) / viewH;
    this.groundY = o.rows * CH * 0.9;
    this.roam = Math.max(0.1, (this.viewW - 2.7) / 2 * 0.85);
    this.quad = new Quad(TIGER, o.cols, o.rows, viewH / o.rows, true);
    this.tl = new TigerTimeline(this.yaw);
    this.view = { ax: 0, ay: 0, ppu: this.ppu, yaw: this.yaw, pitch: 0.13, camD: 6, pivotY: 0.6 };
    this.cols = o.cols;
    this.cs = Math.cos(this.yaw);
    if (o.cols >= 300) {
      const rnd = mulberry32((o.seed | 0) ^ 0x7193);
      const n = o.cols >= 420 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const p = 0.42 - 0.12 * i;
        const travel = p * this.tl.motion.D * this.cs * this.ppu;
        const mm = Math.max(1, Math.floor(travel / (o.cols * CW * 1.3)));
        this.cousins.push({ q: new Quad(TIGER, o.cols, o.rows, (viewH / o.rows) / p), pose: restPose(), view: { ax: 0, ay: 0, ppu: 0, yaw: -0.15 + 0.3 * rnd(), pitch: 0.1, camD: 6, pivotY: 0.6 }, p, toff: 13 + 21 * i + 6 * rnd(), u0: rnd() * 40, period: travel / mm });
      }
    }
    this.grove = new Grove(o.cols, o.rows, o.seed | 0, this.tl.motion.D * this.cs, this.ppu, this.groundY, LOOP);
    // where the roar happens on the screen, and where the camera was then
    this.frame(T_SHOCK);
    this.shockX0 = this.view.ax + this.view.ppu * 0.95 * Math.cos(this.yaw);
    this.shockY0 = this.groundY - this.view.ppu * 1.15;
    this.shockCam0 = this.camX(T_SHOCK);
    this.grove.clearFore(this.shockCam0, this.view.ax - this.ppu * 1.0, this.view.ax + this.ppu * 1.6);
  }

  /** Smaller tigers deeper in the grove on wide canvases: same gait, a different moment of the loop. */
  private drawCousins(g: Grid, tt: number, camX: number) {
    for (const c of this.cousins) {
      const ts = (((tt + c.toff) % LOOP) + LOOP) % LOOP;
      const p = c.pose, tl = this.tl, m = tl.motion;
      p.t = ts; p.W = W; p.phase = m.phase(ts); p.gait = tl.gait(ts); p.speedK = clamp(m.speed(ts) / VW, 0, 1); p.stride = tl.stride(ts);
      p.headYaw = 0.25 * Math.sin(W * 3 * ts + c.toff); p.headPitch = 0.05 * Math.sin(W * 5 * ts); p.neckShare = 0.45;
      p.breath = Math.sin(W * 24 * ts); p.tailT = ts;
      c.q.build(p);
      // its own ring: the scroll it sees over the loop is a whole number of periods
      const ppu = this.ppu * c.p;
      let x = (((m.x(ts) - m.x(c.toff)) * this.cs + c.u0 - camX) * ppu) % c.period;
      x = ((x % c.period) + c.period) % c.period - (c.period - g.cols * CW) / 2;
      const v = c.view;
      v.ppu = ppu; v.ax = x; v.ay = this.groundY - (1 - c.p) * g.rows * CH * 0.16 - ppu * 0.6;
      c.q.render(g, v, this.coat, LIGHT, 0.42 * c.p + 0.12, [0.03, 0.12, 0.09], 0.35);
      c.q.features(g, [0.8, 1.0, 0.3], 0.8, null, 0.8);
    }
  }

  /** Each paw that lands flicks up a few bits of leaf litter and spores that drift and fade. */
  private pawPuffs(g: Grid, tt: number) {
    const m = this.tl.motion, q = this.quad, p = this.pose;
    const o = this.tmp3;
    touchdowns(m, tt, p.phase, p.gait, 1.6, (leg, tau, tTouch, vTouch) => {
      if (vTouch < 0.15) return;
      const front = leg < 2, side = leg % 2 === 0 ? -1 : 1;
      // where that paw was planted, in the tiger's frame now
      const fx = (front ? 0.55 : -0.53) + p.stride * 0.3 - (m.x(tt) - m.x(tTouch));
      const amt = clamp(vTouch / VW, 0.4, 1.6);
      for (let k = 0; k < 6; k++) {
        const r1 = ph(k, leg, 1), r2 = ph(k, leg, 2);
        const vx = (r1 - 0.6) * 0.5 * amt, vy = (0.35 + 0.5 * r2) * amt;
        const x = fx + vx * tau, y = 0.02 + vy * tau - 0.45 * tau * tau;
        if (y < 0) continue;
        q.project(x, y, side * 0.15 - 0.05, o);
        const c = Math.floor(o[0] / CW), r = Math.floor(o[1] / CH);
        if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) continue;
        const i = r * g.cols + c;
        const fade = 1 - tau / 1.6;
        const kk = (0.25 + 0.45 * fade) * (k % 2 ? 1 : 0.7);
        g.glyph[i] = k % 3 === 0 ? 7 /* ' */ : k % 3 === 1 ? 14 /* . */ : 12 /* , */;
        g.ink[i * 3] = 0.45 * kk; g.ink[i * 3 + 1] = 0.9 * kk; g.ink[i * 3 + 2] = 0.4 * kk;
      }
    });
  }
  private tmp3 = new Float64Array(3);

  /** Screen-plane travel: the tiger walks at an angle to the screen, so the floor moves cos(yaw) as fast. */
  private camX(tt: number) { return this.cs * this.tl.motion.x(tt) - this.offset(tt); }
  private cs = 1;

  /** Camera framing at loop time tt: zoom about the tiger's feet while it stops and roars. */
  private frame(tt: number) {
    const v = this.view;
    const zoom = 1 + 0.13 * win(tt, 31.0, 34.2, 40.2, 43.6);
    const ax0 = this.cols * CW / 2 + this.ppu * (this.offset(tt) - 0.22 * Math.cos(this.yaw));
    const hx = ax0 + this.ppu * 0.45 * Math.cos(this.yaw);
    v.ppu = this.ppu * zoom;
    v.ax = hx - (hx - ax0) * zoom;
    v.ay = this.groundY - this.ppu * 0.6 * zoom;
  }

  /** Where the tiger stands relative to the middle of the screen, world units. */
  private offset(t: number) { return this.roam * Math.sin(W * t + 1.3) + 0.06 * Math.sin(2 * W * t) - 0.1; }

  render(t: number, g: Grid) {
    clearGrid(g);
    const tl = this.tl, p = this.pose, m = tl.motion;
    const tt = ((t % LOOP) + LOOP) % LOOP;
    p.t = tt; p.W = W;
    p.phase = m.phase(tt);
    p.gait = tl.gait(tt);
    p.speedK = clamp(m.speed(tt) / VW, 0, 1);
    p.stride = tl.stride(tt);
    p.headYaw = tl.yaw.at(tt); p.headPitch = tl.pitch.at(tt); p.neckShare = 0.45;
    p.jaw = tl.jaw.at(tt); p.crouch = tl.crouch.at(tt); p.earBack = tl.earBack.at(tt);
    p.breath = Math.sin(W * 24 * tt);
    p.tailT = tt; p.tailWag = 0.5 * tl.lash.at(tt); p.tailWagPhase = W * 78 * tt; p.tailLift = 0.25 * tl.lash.at(tt);
    this.quad.build(p);
    const v = this.view;
    this.frame(tt);
    const st = this.st;
    st.camX = this.camX(tt);
    st.shockT = tt - T_SHOCK;
    st.shockX = this.shockX0 - (st.camX - this.shockCam0) * this.ppu;
    st.shockY = this.shockY0;
    this.grove.backFar(g, tt, st);
    this.drawCousins(g, tt, st.camX);
    this.grove.back(g, tt, st);
    this.grove.front(g, tt, st);
    this.quad.render(g, v, this.coat, LIGHT);
    const eye = 0.85 + 0.15 * Math.sin(W * 9 * tt) + 0.3 * win(tt, 33, 34, 40, 41);
    this.quad.features(g, [0.8, 1.0, 0.3], eye, [0.85, 0.9, 0.8]);
    this.pawPuffs(g, tt);
  }
}

export const scene = { id: 'zodiac-tiger', name: 'Tiger of Wood', create: (o: SceneOptions) => new TigerScene(o) } satisfies SceneDef;
