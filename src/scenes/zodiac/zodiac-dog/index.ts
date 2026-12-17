// Original scene for this project (not derived from any other work).
// Dog of Earth: a sturdy guardian dog (shiba build, foo-dog mane, curled tail, pricked ears) trots along
// a ridge of clay and sandstone at sunset, kicking up dust. It slows, sniffs, digs (earth flies), finds a
// glinting crystal in the hole, wags wildly, then howls at the sun and trots on. The camera travels
// with the dog; wide canvases let it roam and show other dogs further back on the ridge.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { CH, CW, lineGlyph } from '../../dragon/raster.js';
import { clamp, glyphId, mulberry32, TAU } from '../../kit/math.js';
import { Quad, restPose, type LightRig, type QuadView } from '../zodiac-tiger/quad.js';
import { touchdowns, ph } from '../zodiac-tiger/paws.js';
import { win } from '../zodiac-tiger/timeline.js';
import { DOG, DogCoat } from './dog.js';
import { DIG_HZ, DogTimeline, LOOP, T_DIG0, T_DIG1, T_GO, T_HOWL0, T_HOWL1, T_REVEAL, T_STOP, VW, W } from './timeline.js';
import { Ridge, type RidgeState } from './ridge.js';

const PAINT: PaintStyle = { near: 0.6, far: 0.52, rays: 0.07, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };

function norm(v: number[]) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
// the low sun is ahead of the dog (screen right) and a little behind the camera's line
const LIGHT: LightRig = {
  key: norm([0.55, 0.45, -0.7]), keyCol: [1.07, 1.02, 0.93], amb: [0.23, 0.21, 0.21],
  rimCol: [1.0, 0.72, 0.39], rimDir: [0.85, 0.5], edgeCol: [0.66, 0.43, 0.25], fill: 0.28, lumGain: 1.16,
};
const G = { at: glyphId('@'), hash: glyphId('#'), o: glyphId('o'), O: glyphId('O'), dot: glyphId('.'), comma: glyphId(','), colon: glyphId(':'), tick: glyphId("'"), star: glyphId('*'), plus: glyphId('+'), under: glyphId('_'), lp: glyphId('('), rp: glyphId(')'), slash: glyphId('/'), back: glyphId('\\'), lt: glyphId('<'), gt: glyphId('>'), pipe: glyphId('|'), dash: glyphId('-'), tilde: glyphId('~'), A: glyphId('A'), V: glyphId('V'), hat: glyphId('^') };

class DogScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private quad: Quad;
  get cv() { return this.quad; }
  private coat = new DogCoat();
  private tl: DogTimeline;
  private view: QuadView;
  private ppu: number; private groundY: number; private yaw: number; private roam: number; private cs: number;
  private pose = restPose();
  private ridge: Ridge;
  private st: RidgeState = { camX: 0 };
  private cols: number; private rows: number;
  private tmp = new Float64Array(3);
  private cousins: { q: Quad; pose: ReturnType<typeof restPose>; view: QuadView; p: number; toff: number; u0: number; period: number }[] = [];

  constructor(o: SceneOptions) {
    this.cols = o.cols; this.rows = o.rows;
    const aspect = (o.cols * CW) / (o.rows * CH);
    this.yaw = 0.9 + (0.25 - 0.9) * clamp((aspect - 0.6) / 1.6, 0, 1);
    const len = 1.45 * Math.cos(this.yaw) + 0.35;
    const viewH = Math.max(2.12, len / (aspect * (aspect < 1 ? 0.83 : 0.78)));
    const viewW = viewH * aspect;
    this.ppu = (o.rows * CH) / viewH;
    this.groundY = o.rows * CH * 0.8;
    this.roam = Math.max(0.16, (viewW - 2.0) / 2 * 0.85);
    this.cs = Math.cos(this.yaw);
    this.quad = new Quad(DOG, o.cols, o.rows, viewH / o.rows, true);
    this.tl = new DogTimeline(this.yaw);
    this.view = { ax: 0, ay: 0, ppu: this.ppu, yaw: this.yaw, pitch: 0.1, camD: 6, pivotY: 0.5 };
    this.ridge = new Ridge(o.cols, o.rows, o.seed | 0, this.tl.motion.D * this.cs, this.ppu, this.groundY, LOOP);
    if (o.cols >= 300) {
      const rnd = mulberry32((o.seed | 0) ^ 0xd09);
      const n = o.cols >= 420 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const p = 0.5 - 0.12 * i;
        const travel = p * this.tl.motion.D * this.cs * this.ppu;
        const mm = Math.max(1, Math.floor(travel / (o.cols * CW * 1.3)));
        this.cousins.push({ q: new Quad(DOG, o.cols, o.rows, (viewH / o.rows) / p), pose: restPose(), view: { ax: 0, ay: 0, ppu: 0, yaw: 0.1 + 0.3 * rnd(), pitch: 0.08, camD: 6, pivotY: 0.5 }, p, toff: 9 + 23 * i + 5 * rnd(), u0: rnd() * 30, period: travel / mm });
      }
    }
  }

  /** Where the dog stands relative to the middle of the screen; during the stop the camera keeps panning slowly. */
  private offset(t: number) { return this.roam * Math.sin(W * t + 2.2) + 0.05 * Math.sin(3 * W * t) + 0.035 * Math.sin(7 * W * t + 1) - 0.2 + 0.38 * win(t, 16.5, 31.5, 38, 50); }
  private camX(tt: number) { return this.cs * this.tl.motion.x(tt) - this.offset(tt); }

  /** Framing: the camera leans in while the dog digs and howls, keeping its feet on the ridge line. */
  private frame(tt: number) {
    const v = this.view;
    const zoom = 1 + 0.07 * win(tt, T_STOP - 2.5, T_STOP + 0.5, T_GO, T_GO + 3);
    const ax0 = this.cols * CW / 2 + this.ppu * (this.offset(tt) - 0.12 * this.cs);
    const hx = ax0 + this.ppu * 0.3 * this.cs;
    v.ppu = this.ppu * zoom;
    v.ax = hx - (hx - ax0) * zoom;
    v.ay = this.groundY - this.ppu * 0.5 * zoom;
  }

  render(t: number, g: Grid) {
    clearGrid(g);
    const tl = this.tl, p = this.pose, m = tl.motion;
    const tt = ((t % LOOP) + LOOP) % LOOP;
    p.t = tt; p.W = W;
    p.phase = m.phase(tt); p.gait = tl.gait(tt); p.speedK = clamp(m.speed(tt) / VW, 0, 1.3); p.stride = tl.stride(tt);
    p.headYaw = tl.yaw.at(tt); p.headPitch = tl.pitch.at(tt); p.neckShare = 0.5;
    p.jaw = tl.jaw.at(tt); p.tongue = tl.pant.at(tt) * (0.85 + 0.15 * Math.sin(TAU * 3 * tt + 1));
    p.crouch = tl.crouch.at(tt); p.earBack = tl.earBack.at(tt);
    p.breath = Math.sin(W * 30 * tt);
    p.tailT = tt; p.tailWag = tl.wag.at(tt); p.tailWagPhase = TAU * 4 * tt; p.tailLift = 0;
    p.digL = tl.dig.at(tt); p.digPhase = DIG_HZ * (tt - T_DIG0);
    p.bounce = tl.bounce.at(tt);
    this.quad.build(p);
    this.frame(tt);
    this.quad.setView(this.view);
    this.st.camX = this.camX(tt);
    this.ridge.back(g, tt, this.st);
    this.drawCousins(g, tt);
    this.drawHole(g, tt, true);
    this.quad.render(g, this.view, this.coat, LIGHT);
    this.quad.features(g, [1.0, 0.82, 0.5], 0.62, null);
    this.drawHole(g, tt, false);
    this.dust(g, tt);
    this.spray(g, tt);
    this.howl(g, tt);
    this.ridge.front(g, tt, this.st);
  }

  private put(g: Grid, i: number, gl: number, r: number, gg: number, b: number) {
    g.glyph[i] = gl; g.ink[i * 3] = clamp(r, 0, 1); g.ink[i * 3 + 1] = clamp(gg, 0, 1); g.ink[i * 3 + 2] = clamp(b, 0, 1);
  }
  private cell(x: number, y: number, z: number): number {
    const o = this.tmp;
    this.quad.project(x, y, z, o);
    const c = Math.floor(o[0] / CW), r = Math.floor(o[1] / CH);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  /** Where the hole is in the dog's frame now: it stays put on the ground as the dog moves on. */
  private holeX(tt: number) { return 0.92 - (this.tl.motion.x(tt) - this.tl.motion.x(T_STOP)); }

  /** The hole, its heap and the crystal. `behind` draws the parts the dog may cover. */
  private drawHole(g: Grid, tt: number, behind: boolean) {
    if (tt < T_DIG0) return;
    const hx = this.holeX(tt), hz = -0.17;
    const pr = clamp((tt - T_DIG0) / (T_DIG1 - T_DIG0), 0, 1);
    if (behind) {
      // heap of thrown earth behind the paws, then the dark mouth of the hole
      const n = 7;
      for (let k = 0; k < n; k++) {
        const u = (k / (n - 1)) * 2 - 1;
        const hgt = 0.06 * pr * (1 - u * u);
        for (let j = 0; j <= 2; j++) {
          const i = this.cell(hx - 0.3 + u * 0.16, hgt * (j / 2), hz + 0.02);
          if (i < 0) continue;
          const k2 = 0.35 + 0.25 * (j / 2);
          this.put(g, i, j === 2 ? G.o : G.O, 0.85 * k2, 0.5 * k2, 0.26 * k2);
        }
      }
      for (let k = -3; k <= 3; k++) {
        const i = this.cell(hx + k * 0.035 * (0.4 + pr), 0.0, hz - 0.03);
        if (i < 0) continue;
        const rim = Math.abs(k) === 3;
        this.put(g, i, rim ? (k < 0 ? G.lp : G.rp) : G.under, rim ? 0.5 : 0.18, rim ? 0.3 : 0.1, rim ? 0.16 : 0.07);
      }
      return;
    }
    if (tt < T_REVEAL) return;
    // the crystal rises a little out of the soil and glints
    const rise = clamp((tt - T_REVEAL) / 0.6, 0, 1);
    const y = -0.03 + 0.07 * rise;
    const o = this.tmp;
    this.quad.project(hx, y, hz - 0.04, o);
    const c = Math.floor(o[0] / CW), r = Math.floor(o[1] / CH);
    const pulse = 0.5 + 0.5 * Math.sin(TAU * 1.5 * tt);
    // a dark pocket of fresh soil around it so it stands out from the ridge texture
    for (let dr = -3; dr <= 2; dr++) for (let dc = -3; dc <= 4; dc++) {
      const cc = c + dc, rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue;
      const i = rr * this.cols + cc;
      if (dr < -1 && g.glyph[i] !== 0 && g.ink[i * 3] > 0.3) continue; // keep the dog's paws
      if ((dc * dc) / 16 + (dr * dr) / 6 > 1) continue;
      g.glyph[i] = (dc + dr) % 3 === 0 ? G.dot : 0; g.ink[i * 3] = 0.16; g.ink[i * 3 + 1] = 0.09; g.ink[i * 3 + 2] = 0.05;
    }
    const flash = Math.pow(Math.max(0, Math.sin(TAU * 0.4 * tt + 1)), 12);
    // a faceted crystal: pointed top and bottom, bright core
    const shape: [number, number, number, number][] = [
      [0, -2, G.slash, 0.8], [1, -2, G.back, 0.8],
      [-1, -1, G.slash, 0.7], [0, -1, G.hash, 1], [1, -1, G.at, 1], [2, -1, G.back, 0.7],
      [-1, 0, G.back, 0.6], [0, 0, G.at, 0.95], [1, 0, G.hash, 0.85], [2, 0, G.slash, 0.6],
      [0, 1, G.back, 0.5], [1, 1, G.slash, 0.5],
    ];
    for (const [dc, dr, gl, b] of shape) {
      const cc = c + dc, rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue;
      if (dr === 1 && rise < 0.8) continue;
      const sweep = 0.5 + 0.5 * Math.sin(TAU * 0.9 * tt - dc * 1.4 + dr);
      const k = b * (0.55 + 0.45 * sweep) * (0.5 + 0.5 * rise);
      this.put(g, rr * this.cols + cc, gl, 1.0 * k, (0.78 + 0.15 * sweep) * k, (0.4 + 0.45 * sweep) * k);
    }
    // the glint: a star with rays that flare now and then
    const gr = Math.round(1 + 2 * pulse + 4 * flash * rise);
    const gc = c + 2, grr = r - 3;
    for (let k = -gr; k <= gr; k++) {
      for (const [cc, rr, gl] of [[gc + k * 2, grr, G.dash], [gc, grr + k, G.pipe]] as [number, number, number][]) {
        if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue;
        const kk = (k === 0 ? 1 : 0.8 - 0.15 * Math.abs(k)) * (0.5 + 0.5 * pulse + flash) * rise;
        this.put(g, rr * this.cols + cc, k === 0 ? G.star : gl, kk, 0.95 * kk, 0.8 * kk);
      }
    }
  }

  /** Dust kicked up by every paw that lands; bigger at the trot. */
  private dust(g: Grid, tt: number) {
    const m = this.tl.motion, p = this.pose;
    touchdowns(m, tt, p.phase, p.gait, 1.5, (leg, age, tTouch, vTouch) => {
      if (vTouch < 0.12) return;
      const front = leg < 2, side = leg % 2 === 0 ? -1 : 1;
      const fx = (front ? 0.45 : -0.43) + p.stride * 0.28 - (m.x(tt) - m.x(tTouch));
      const amt = clamp(vTouch / VW, 0.3, 2.4);
      const fade = 1 - age / 1.5;
      for (let k = 0; k < 9; k++) {
        const r1 = ph(k, leg, 1), r2 = ph(k, leg, 2), r3 = ph(k, leg, 3);
        const sp = (0.08 + 0.18 * r1) * amt;
        const ang = Math.PI * (0.1 + 0.8 * r2);
        const x = fx + Math.cos(ang) * sp * Math.sqrt(age) * 1.2 - 0.12 * age;
        const y = 0.01 + Math.sin(ang) * sp * 0.6 * Math.sqrt(age) + 0.03 * age;
        const i = this.cell(x, y, side * 0.13 + (r3 - 0.5) * 0.2);
        if (i < 0) continue;
        const kk = (0.18 + 0.4 * fade * fade) * (0.7 + 0.3 * r3);
        this.put(g, i, age < 0.35 ? G.o : age < 0.8 ? G.colon : G.dot, 0.95 * kk, 0.66 * kk, 0.38 * kk);
      }
    });
  }

  /** Earth flung back between the legs by each stroke of the digging paw. */
  private spray(g: Grid, tt: number) {
    if (tt < T_DIG0 || tt > T_DIG1 + 1.4) return;
    const hx = this.holeX(tt);
    const k0 = Math.max(0, Math.floor((tt - T_DIG0 - 1.3) * DIG_HZ)), k1 = Math.floor((Math.min(tt, T_DIG1) - T_DIG0) * DIG_HZ);
    for (let k = k0; k <= k1; k++) {
      const age = tt - (T_DIG0 + (k + 0.45) / DIG_HZ); // earth leaves at the end of each backward scrape
      if (age < 0 || age > 1.3) continue;
      for (let j = 0; j < 14; j++) {
        const r1 = ph(j, k, 4), r2 = ph(j, k, 5), r3 = ph(j, k, 6);
        const vx = -(0.8 + 1.8 * r1), vy = 0.9 + 1.7 * r2, vz = (r3 - 0.5) * 0.9;
        const x = hx + vx * age, y = vy * age - 2.6 * age * age, z = -0.2 + vz * age;
        if (y < -0.01) continue;
        const i = this.cell(x, y, z);
        if (i < 0) continue;
        const kk = (0.75 + 0.4 * r3) * (1 - 0.4 * age);
        this.put(g, i, j % 4 === 0 ? G.O : j % 4 === 1 ? G.o : j % 4 === 2 ? G.comma : G.star, 1.0 * kk, 0.62 * kk, 0.32 * kk);
      }
    }
  }

  /** The howl: arcs of sound rolling out of the raised muzzle towards the sun. */
  private howl(g: Grid, tt: number) {
    if (tt < T_HOWL0 + 0.5 || tt > T_HOWL1 + 1.6) return;
    const H = this.quad.head, k = DOG.headR / 0.2;
    const mx = H[0] + 0.4 * k * H[3], my = H[1] + 0.4 * k * H[4], mz = H[2] + 0.4 * k * H[5];
    for (let n = 0; n < 12; n++) {
      const born = T_HOWL0 + 0.5 + n * 0.42;
      if (born > T_HOWL1) break;
      const age = tt - born;
      if (age < 0 || age > 1.6) continue;
      const d = 0.08 + 0.5 * age, fade = 1 - age / 1.6;
      const span = 0.55;
      const steps = Math.max(3, Math.ceil(d * 18));
      for (let s = 0; s <= steps; s++) {
        const th = -span + (2 * span * s) / steps;
        const c = Math.cos(th), sn = Math.sin(th);
        const x = mx + d * (c * H[3] + sn * H[6]), y = my + d * (c * H[4] + sn * H[7]), z = mz + d * (c * H[5] + sn * H[8]);
        const o = this.tmp;
        this.quad.project(x, y, z, o);
        const x0 = o[0], y0 = o[1];
        this.quad.project(x - sn * H[3] + c * H[6], y - sn * H[4] + c * H[7], z - sn * H[5] + c * H[8], o);
        const gl = lineGlyph(o[0] - x0, o[1] - y0);
        const cc = Math.floor(x0 / CW), rr = Math.floor(y0 / CH);
        if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue;
        const kk = 0.75 * fade * (1 - 0.5 * Math.abs(th) / span);
        this.put(g, rr * this.cols + cc, gl, kk, 0.75 * kk, 0.35 * kk);
      }
    }
  }

  /** Other dogs further back on the ridge on wide canvases: the same trot, other moments of the loop. */
  private drawCousins(g: Grid, tt: number) {
    for (const c of this.cousins) {
      const ts = (((tt + c.toff) % LOOP) + LOOP) % LOOP;
      const p = c.pose, tl = this.tl, m = tl.motion;
      p.t = ts; p.W = W; p.phase = m.phase(ts); p.gait = tl.gait(ts); p.speedK = clamp(m.speed(ts) / VW, 0, 1.3); p.stride = tl.stride(ts);
      p.headYaw = 0.2 * Math.sin(W * 3 * ts + c.toff); p.headPitch = 0.05 * Math.sin(W * 5 * ts); p.neckShare = 0.5;
      p.jaw = tl.jaw.at(ts) * 0.6; p.tongue = tl.pant.at(ts); p.breath = Math.sin(W * 30 * ts); p.tailT = ts;
      p.tailWag = tl.wag.at(ts); p.tailWagPhase = TAU * 4 * ts; p.bounce = tl.bounce.at(ts);
      c.q.build(p);
      const ppu = this.ppu * c.p;
      let x = (((m.x(ts) - m.x(c.toff)) * this.cs + c.u0 - this.st.camX) * ppu) % c.period;
      x = ((x % c.period) + c.period) % c.period - (c.period - g.cols * CW) / 2;
      const v = c.view;
      v.ppu = ppu; v.ax = x; v.ay = this.groundY - (1 - c.p) * g.rows * CH * 0.15 - ppu * 0.5;
      c.q.render(g, v, this.coat, LIGHT, 0.4 * c.p + 0.15, [0.14, 0.07, 0.05], 0.3);
    }
  }
}

export const scene = { id: 'zodiac-dog', name: 'Dog of Earth', create: (o: SceneOptions) => new DogScene(o) } satisfies SceneDef;
