// Original scene for this project (not derived from any other work).
// Heartbeat: a large glossy 3D heart turns slowly and beats lub-dub. Each beat swells the surface
// with a ripple from the top to the apex, flashes the coronary vessels, throws a ring of light and
// sheds little hearts and sparks that float up. A monitor trace sweeps across the width behind it.
// Wide canvases get more hearts beating out of phase in the depth, and more of the floating cast.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { TAU, mulberry32, clamp } from '../../kit/math.js';
import { Rhythm, mod } from './rhythm.js';
import { heartSurface, Vessels, Y_MID, type HeartSurface } from './surface.js';
import { HeartPainter, type HeartParams } from './heart.js';
import { ring, Floaters, Motes, Shed, type Shedder } from './cast.js';
import { Ecg } from './ecg.js';

export const LOOP = 60;
/** Beats needed to cover particles living `life` seconds at the fastest tempo of a rhythm. */
function beatsFor(rh: Rhythm, life: number): number {
  let minP = Infinity;
  for (let b = 0; b < rh.N; b++) minP = Math.min(minP, rh.period(b));
  return Math.min(12, Math.ceil(life / minP) + 1);
}
const W = TAU / LOOP;
const CAM_D = 3.2;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.07, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };

/**
 * The uneven turn: yaw as a function of the loop phase. A heart seen edge-on is an unreadable sliver,
 * so the turn is slow at the front, back and three-quarter views and quick through edge-on. On
 * narrow (portrait) canvases the broad front view also passes quickly, because the narrower
 * three-quarter view lets the heart fill more of the height. Built once: speed over yaw is
 * integrated into time and inverted into a table, so yaw(t) is a pure lookup and one full turn per loop.
 */
class Turn {
  private tab: Float64Array;
  private static N = 2048;
  constructor(frontQuick: number) {
    const K = 16384;
    const cum = new Float64Array(K + 1);
    for (let k = 0; k < K; k++) {
      const y = ((k + 0.5) / K) * TAU;
      const m = mod(y, Math.PI);
      const dFront = Math.min(m, Math.PI - m); // 0 at the front and the back, pi/2 edge-on
      // beyond about 35 degrees from the front the cleft and the apex stop reading: sweep through
      const away = Math.min(1, Math.max(0, (dFront - 0.5) / 0.45));
      let speed = 0.42 + 3.6 * away * away * (3 - 2 * away);
      // narrow canvases: the broad straight-on view passes a little quicker, the dwell sits just off it
      speed += frontQuick * 0.9 * Math.exp(-((dFront / 0.2) ** 2));
      cum[k + 1] = cum[k] + 1 / speed;
    }
    const n = Turn.N;
    this.tab = new Float64Array(n + 1);
    let k = 0;
    for (let j = 0; j <= n; j++) {
      const target = (j / n) * cum[K];
      while (k < K && cum[k + 1] < target) k++;
      const f = cum[k + 1] > cum[k] ? (target - cum[k]) / (cum[k + 1] - cum[k]) : 0;
      this.tab[j] = ((k + Math.min(1, Math.max(0, f))) / K) * TAU;
    }
  }
  /** Yaw at loop phase u (any real; one turn per unit). */
  yaw(u: number): number {
    const turns = Math.floor(u);
    const x = (u - turns) * Turn.N;
    const i = Math.floor(x);
    const f = x - i;
    return turns * TAU + this.tab[i] + (this.tab[Math.min(Turn.N, i + 1)] - this.tab[i]) * f;
  }
  /** Fraction of the loop spent within `within` radians of edge-on. */
  edgeShare(within: number): number {
    let n = 0;
    for (let j = 0; j < Turn.N; j++) if (Math.abs(mod(this.tab[j], Math.PI) - Math.PI / 2) < within) n++;
    return n / Turn.N;
  }
}

/** Projected width of the heart (local units) at a yaw: from its half width 1.14 and half depth 0.78. */
const widthAt = (yaw: number, slim: number) => 2 * Math.hypot(1.14 * slim * Math.cos(yaw), 0.78 * Math.sin(yaw));

/** Rotate a local vector by the yaw, pitch and roll in pose[3..5] (same order as the painter). */
function rotate(p: Float64Array, vx: number, vy: number, vz: number, out: Float64Array, o: number) {
  const cy = Math.cos(p[3]), sy = Math.sin(p[3]), cp = Math.cos(p[4]), sp = Math.sin(p[4]), cr = Math.cos(p[5]), sr = Math.sin(p[5]);
  const x1 = cy * vx + sy * vz, z1 = -sy * vx + cy * vz;
  const y2 = cp * vy - sp * z1, z2 = sp * vy + cp * z1;
  out[o] = cr * x1 - sr * y2; out[o + 1] = sr * x1 + cr * y2; out[o + 2] = z2;
}

/** A heart in the world: its place, turn and rhythm over the loop. */
class Body implements Shedder {
  readonly pose = new Float64Array(7); // x, y, z, yaw, pitch, roll, size
  constructor(
    readonly size: number,
    readonly rh: Rhythm,
    private surf: HeartSurface,
    private poseFn: (t: number, out: Float64Array) => void,
  ) {}
  at(t: number) { this.poseFn(t, this.pose); return this.pose; }
  private tmpPose = new Float64Array(7);
  emit(te: number, id: number, out: Float64Array) {
    const p = this.tmpPose;
    this.poseFn(te, p);
    const h = Math.abs(Math.sin(id * 91.7 + 0.37) * 5813.11);
    const idx = Math.floor((h - Math.floor(h)) * this.surf.n) * 6;
    const s = this.surf.pts;
    const sz = p[6];
    const x = s[idx] * sz, y = (s[idx + 1] - Y_MID) * sz, z = s[idx + 2] * sz;
    rotate(p, x, y, z, out, 0);
    out[0] += p[0]; out[1] += p[1]; out[2] += p[2];
    rotate(p, s[idx + 3], s[idx + 4], s[idx + 5], out, 3);
  }
}

interface Far { body: Body; stride: number; dim: number; fog: number; shed: Shed; vessels: boolean; nBeats: number; tint: number }

class HeartbeatScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster();
  private painter = new HeartPainter();
  private surf: HeartSurface;
  private ves = new Vessels();
  private hero: Body;
  private far: Far[] = [];
  private ecg: Ecg;
  private floaters: Floaters;
  private motes: Motes;
  private shed: Shed;
  private scale: number;
  private heroBeats: number;
  private heroVessels: boolean;
  private aspect: number;
  private thin: number;
  private slim = 1;
  /** Share of the loop the hero spends within 0.3 rad of edge-on (reported by the check tool). */
  readonly edgeShare: number;
  private beats = new Float64Array(12 * 4);
  private rings = new Float64Array(32 * 4);
  private nRings = 0;
  private P: HeartParams = { x: 0, y: 0, z: 0, size: 1, yaw: 0, pitch: 0, roll: 0, swell: 0, lubAge: 9, dubDelay: 0.3, dim: 1, fog: 0, stride: 1, vessels: true, lightA: 0, lightB: 0, tint: -1, slim: 1 };

  constructor(o: SceneOptions) {
    const { cols, rows } = o;
    this.aspect = (cols * CW) / (rows * CH); // world width; the view is 1 unit high
    this.scale = rows * CH;
    // the hero is about two thirds of the screen high (local height 2.23); on narrow canvases the
    // framing eases back while the broad front view passes, so the lobes stay on screen
    const size = 0.296;
    const frontQuick = clamp((1.05 - this.aspect) / 0.35, 0, 1);
    // portrait: the heart is drawn a little slimmer so it can stand taller in a narrow frame
    const slim = 1 - 0.07 * frontQuick;
    this.slim = slim;
    // the fit includes the average beat swell (about 7 %); peaks may brush the edges
    const fitW = (0.98 * this.aspect) / 1.07;
    const turn = new Turn(frontQuick);
    this.edgeShare = turn.edgeShare(0.3);
    const rnd = mulberry32(o.seed ^ 0x4ea27);
    // density by cell size; the small-grid floor keeps the lobe tops whole where the cells are coarse
    this.surf = heartSurface(Math.max(26000, 110 * (size * rows) * (size * rows)));
    const heroRh = new Rhythm(LOOP, 66, 0.075, 0.6, 0.035, 2.1, o.seed ^ 0x11);
    const aspect = this.aspect;
    const swayA = Math.max(0, 0.5 * (aspect - 2.5 * size) * 0.62);
    this.hero = new Body(size, heroRh, this.surf, (t, out) => {
      const th = W * t;
      out[0] = swayA * (0.88 * Math.sin(th + 0.3) + 0.12 * Math.sin(3 * th + 1.1)) + 0.012 * Math.sin(4 * th);
      out[1] = 0.012 * Math.sin(2 * th + 1) + 0.008 * Math.sin(5 * th + 0.2) - 0.01;
      out[2] = 0.02 * Math.sin(3 * th + 0.7);
      // one full, uneven turn per loop (see Turn), with a small living wobble
      out[3] = turn.yaw(t / LOOP + 0.02) + 0.03 * Math.sin(7 * th);
      out[4] = 0.15 + 0.06 * Math.sin(2 * th + 0.5);
      out[5] = 0.1 * Math.sin(th + 0.4) + 0.04 * Math.sin(4 * th + 2);
      out[6] = Math.min(size, fitW / (widthAt(out[3], slim) * (1 + 0.05 * Math.abs(Math.sin(out[5])))));
    });
    // tiny canvases get a thinner cast so the heart is not lost in it
    const thin = clamp((rows - 24) / 70, 0.35, 1);
    this.shed = new Shed(Math.max(2, Math.round((cols / 28) * thin)), thin < 0.7 ? 1 : 3, 7, 7);
    this.heroBeats = beatsFor(heroRh, 7);
    this.heroVessels = size * rows > 18.5; // vessels need a heart about 40 rows high to read
    // hearts in the depth, beating out of phase
    // tiny canvases keep only the hero; the rest get more hearts the wider they are
    const nFar = rows < 50 && cols < 100 ? 0 : Math.max(1, Math.floor(aspect / 0.5) - 1);
    const rates = [54, 58, 62, 70, 74, 80, 86, 50, 92];
    const farTurn = new Turn(0);
    for (let i = 0; i < nFar; i++) {
      let fx = nFar === 1 ? 0.84 : 0.06 + (0.88 * (i + 0.35 + 0.3 * rnd())) / nFar;
      if (Math.abs(fx - 0.5) < 0.1) fx += fx < 0.5 ? -0.1 : 0.1;
      const z = 1.2 + 2.8 * rnd();
      const spread = (CAM_D + z) / CAM_D;
      const fsize = size * (0.24 + 0.24 * rnd()) * spread * (0.75 + 0.25 * Math.min(1, aspect));
      const bx = (fx - 0.5) * aspect * spread;
      const by = (0.22 * (rnd() - 0.45)) * spread;
      const ph = rnd(), dir = rnd() < 0.5 ? -1 : 1, bob = rnd() * TAU, fturn = farTurn;
      const rh = new Rhythm(LOOP, rates[Math.floor(rnd() * rates.length)], 0.05 + 0.05 * rnd(), rnd() * TAU, 0.03, rnd() * TAU, (o.seed ^ 0x77) + i * 31);
      const body = new Body(fsize, rh, this.surf, (t, out) => {
        const th = W * t;
        // far hearts drift on slow loops of their own, so no outline rests on the same cells
        out[0] = bx + spread * (0.11 * Math.sin(th + ph * TAU) + 0.035 * Math.sin(th * 3 + bob) + 0.018 * Math.sin(th * 7 + bob * 2));
        out[1] = by + spread * (0.06 * Math.sin(th * 2 + bob) + 0.03 * Math.sin(th * 5 + ph * TAU) + 0.012 * Math.sin(th * 9 + bob));
        out[2] = z;
        out[3] = dir * fturn.yaw(t / LOOP + ph);
        out[4] = 0.12 + 0.05 * Math.sin(th * 2 + ph * TAU);
        out[5] = 0.12 * Math.sin(th + bob);
        out[6] = fsize;
      });
      const proj = fsize / spread;
      this.far.push({ body, stride: Math.max(1, Math.round((size / proj) ** 2 * 0.8)), dim: clamp(0.95 - 0.12 * z, 0.45, 0.85), fog: clamp(0.3 + 0.12 * z, 0, 0.75), shed: new Shed(2, 1, 100 + i * 17, 5.2), vessels: proj * rows > 18.5, nBeats: beatsFor(rh, 5.2), tint: (i + Math.floor(o.seed)) % 4 });
    }
    this.ecg = new Ecg(cols, rows, LOOP);
    this.floaters = new Floaters(cols, o.seed, thin);
    this.motes = new Motes(cols, rows, o.seed, thin);
    this.thin = thin;
  }

  /** Fill the beat table for a body: [lub age, dub delay, strength, beat index] for the last n beats. */
  private recent(rh: Rhythm, tm: number, n: number): number {
    const b = rh.current(tm);
    for (let k = 0; k < n; k++) {
      const bb = b - k;
      this.beats[k * 4] = rh.age(bb, tm);
      this.beats[k * 4 + 1] = 0.34 * Math.min(0.95, rh.period(bb));
      this.beats[k * 4 + 2] = rh.str(bb);
      this.beats[k * 4 + 3] = mod(bb, rh.N);
    }
    return n;
  }

  private drawHeart(body: Body, tm: number, camX: number, camY: number, dim: number, fog: number, stride: number, vessels: boolean, ringGain: number, tint: number) {
    const p = body.at(tm);
    const rh = body.rh;
    const b = rh.current(tm);
    const P = this.P;
    P.x = p[0] - camX; P.y = p[1] - camY; P.z = p[2];
    P.size = p[6]; P.yaw = p[3]; P.pitch = p[4]; P.roll = p[5]; P.tint = tint;
    P.slim = tint < 0 ? this.slim : 1;
    P.swell = rh.swell(tm);
    P.lubAge = rh.age(b, tm);
    P.dubDelay = 0.34 * Math.min(0.95, rh.period(b));
    P.dim = dim; P.fog = fog; P.stride = stride; P.vessels = vessels;
    const th = W * tm;
    P.lightA = 0.3 * Math.sin(2 * th + 0.9) + 0.1 * Math.sin(5 * th);
    P.lightB = 0.16 * Math.sin(3 * th + 2.2);
    this.painter.draw(this.r, this.surf, this.ves, P);
    // rings of light from the last two beats, the dub's ring dotted
    const r = this.r;
    const cy = P.y - 0.08 * P.size;
    const sh0 = (r.scale * r.camD) / (r.camD + P.z);
    for (let k = 0; k < 2; k++) {
      const bb = b - k;
      const a = rh.age(bb, tm), dd = 0.34 * Math.min(0.95, rh.period(bb)), s = rh.str(bb);
      for (let j = 0; j < 2; j++) {
        const aa = j === 0 ? a : a - dd;
        if (aa < 0 || aa > 2.6) continue;
        const R = P.size * (1.0 + (j === 0 ? 2.5 : 1.6) * (1 - Math.exp(-aa / 0.75)));
        const I = ringGain * s * (j === 0 ? 1 : 0.4) * Math.exp(-aa / 0.5) * Math.min(1, aa * 25);
        if (j === 1 && this.thin < 0.7) continue; // no dub ring on tiny canvases
        ring(r, P.x, cy, P.z, R, I, j === 1, 0.6 * aa + k);
        if (this.nRings < 32) {
          const o = this.nRings * 4;
          this.rings[o] = r.midX + sh0 * P.x; this.rings[o + 1] = r.midY - sh0 * cy; this.rings[o + 2] = R * sh0; this.rings[o + 3] = I;
          this.nRings++;
        }
      }
    }
    return P.swell;
  }

  render(t: number, g: Grid) {
    // snapped to a microsecond so that t and t + LOOP give the very same frame despite float rounding
    const tm = Math.round(mod(t, LOOP) * 1e6) / 1e6;
    clearGrid(g);
    const r = this.r;
    r.begin(g, this.scale, 0, 0, 0);
    r.camD = CAM_D;
    this.nRings = 0;
    const th = W * tm;
    const camX = 0.012 * Math.sin(2 * th + 0.8), camY = 0.008 * Math.sin(3 * th + 0.1);
    // hero, its sparks and rings
    const swell = this.drawHeart(this.hero, tm, camX, camY, 1, 0, 1, this.heroVessels, 1, -1);
    const n = this.recent(this.hero.rh, tm, this.heroBeats);
    this.shed.draw(r, this.hero, tm, this.beats, n, camX, camY, 1);
    // the hearts in the depth
    for (let i = 0; i < this.far.length; i++) {
      const f = this.far[i];
      this.drawHeart(f.body, tm, camX, camY, f.dim, f.fog, f.stride, f.vessels, 0.45, f.tint);
      const m = this.recent(f.body.rh, tm, f.nBeats);
      f.shed.draw(r, f.body, tm, this.beats, m, camX, camY, 0.55);
    }
    // the monitor trace runs across everything, through the hero
    this.ecg.draw(r, tm, this.hero.rh, -2, g.rows * 0.63, g.rows * 0.22);
    this.floaters.draw(r, tm, LOOP, this.aspect, camX, camY, swell);
    this.motes.draw(r, tm, LOOP, this.rings, this.nRings);
  }
}

export const scene: SceneDef = { id: 'heartbeat', name: 'Heartbeat', create: (o) => new HeartbeatScene(o) };
