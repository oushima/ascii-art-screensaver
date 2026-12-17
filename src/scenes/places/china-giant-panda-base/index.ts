// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Chengdu Research Base of Giant Panda Breeding; facts from Wikipedia "Giant
// panda" and "Chengdu Research Base of Giant Panda Breeding", and the base's visitor descriptions):
// - Giant pandas: 1.2-1.9 m long, 60-90 cm at the shoulder, a 10-15 cm white tail; white body and head with black
//   ears, eye patches, nose, legs and a band across the shoulders that joins the forelegs; a broad round head.
// - They eat bamboo 10-16 hours a day, sitting up on the haunches with the hind legs splayed forward, holding a
//   stalk in the forepaws (the "pseudo-thumb", an enlarged wrist bone) and biting and chewing it; they climb
//   trees well and rest in forks; cubs (about 45 kg at a year) play, tumble and roll.
// - The base (founded 1987, north of Chengdu) is a park of tall moso and other bamboo groves around open
//   enclosures with grass, climbing trees and piles of fresh-cut bamboo; Chengdu mornings are soft and misty.
// - Bamboo culms here are 6-12 m tall and 3-10 cm thick with a node every 25-40 cm (a pale waxy ring under
//   each), side twigs from the upper half carrying fans of narrow drooping leaves.
// - The loop: misty green morning with dappled light, golden afternoon, dusk, a moonlit night with fireflies
//   and boardwalk lamps, blue dawn; a mother eats, a second adult climbs into a fork and back down, a cub
//   bumbles about and somersaults twice (the memorable moment), a fourth walks the far side on wide screens.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Mood, Timeline, Tod } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { glowPoint, line, precip, stroke } from '../kit/cast.js';
import { TAU, fract, ihash, loopTime, rng, smooth, clamp01 } from '../kit/core.js';
import { Frame, PandaDrawer, PandaPose } from './panda.js';
import { climbPose, quadPose, sitPose } from './poses.js';
import { Grove, climbTree, dapple } from './grove.js';

const L = 96;
/** Lawn and leaf litter: sparse marks over the wash, so the animals stand clear of the ground. */
const LAWN = Uint8Array.from([..."  .,'`.,:;\"*"].map((c) => c.charCodeAt(0) - 32));
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };

// world (metres): x east (screen right), z north (away from the camera), y up
const MOTHER = [0.3, 6.0], MOTHER_YAW = Math.PI - 0.2;
const TREE = [-2.9, 7.4], TREE_R = 0.24, FORK = 2.5;
const CLIMB_YAW = 0.95; // the climber faces the trunk from the west, turned a little towards the viewer
const WALK_C = [2.6, 11.2], WALK_R = [3.4, 1.5];

const fogK = 26;
const grove = (m: Mood, f = 1): Mood => ({ ...m, fogDensity: m.fogDensity * fogK * f });
const MORNING: Mood = grove({ ...MOODS.morning, key: [1.0, 1.0, 0.78], amb: [0.16, 0.24, 0.17], fog: [0.2, 0.27, 0.2], horizon: [0.16, 0.22, 0.18], zenith: [0.04, 0.07, 0.07] }, 1.6);
const MIST: Mood = grove({ ...MOODS.mist, key: [0.7, 0.78, 0.66], amb: [0.2, 0.26, 0.22], fog: [0.25, 0.3, 0.27], horizon: [0.2, 0.24, 0.22] }, 0.75);
const GOLDEN: Mood = grove({ ...MOODS.golden, amb: [0.14, 0.15, 0.12], fog: [0.36, 0.3, 0.18] }, 0.9);
const DUSK: Mood = grove({ ...MOODS.dusk, key: [0.62, 0.42, 0.42], amb: [0.1, 0.1, 0.15] }, 1.2);
const NIGHT: Mood = grove({ ...MOODS.night, key: [0.42, 0.5, 0.7], amb: [0.06, 0.08, 0.13], rim: [0.4, 0.5, 0.75], exposure: 1.45, fog: [0.05, 0.07, 0.1] }, 1.4);
const BLUE: Mood = grove({ ...MOODS.blue, key: [0.4, 0.46, 0.66], exposure: 1.3 }, 1.2);

class PandaBase implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: MIST },
    { at: 0.1, mood: MORNING },
    { at: 0.36, mood: GOLDEN },
    { at: 0.52, mood: DUSK },
    { at: 0.64, mood: NIGHT },
    { at: 0.86, mood: BLUE },
  ], L, 205, 150, 42, 0.55);
  private sky: Sky;
  private hf: Heightfield;
  private grove: Grove;
  private path: LoopPath;
  private cubPath: LoopPath;
  private drawer = new PandaDrawer();
  private pose = new PandaPose();
  private fr = new Frame();
  private p = new Float64Array(6);
  private q = new Float64Array(6);
  private stalk = [0, 0, 0, 0, 0, 0];
  private piles: number[][] = [];
  private lamps: number[][] = [];
  private back: number;
  private wide: boolean;
  private cubLen: number;
  private cubStride: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 36, minHFov: 50, minVFov: 30 });
    this.wide = this.cam.cyl;
    this.back = byAspect(this.cam.aspect, 1.6, 0);
    this.sky = new Sky(L, { seed: o.seed, starDensity: 6, clouds: [{ alt: 300, scale: 120, cover: 0.4, drift: 1, gain: 0.5 }] });
    const hf = new Heightfield(512, 0.25, -64, -40);
    this.hf = hf;
    hf.hills(0.5, 9, o.seed);
    // the enclosure: a gentle open lawn around the animals, a low bank behind the climbing tree
    hf.each((x, z, h) => {
      const dc = Math.hypot((x - 0.5) / 5.5, (z - 6.5) / 3.6);
      const flat = smooth(0.7, 1.3, dc);
      return h * (0.25 + 0.75 * flat) + 0.6 * smooth(10, 20, z) + 0.35 * Math.exp(-((x - 2.6) ** 2 + (z - 5.4) ** 2) / 1.2);
    });
    hf.paint([
      { ...TERRAIN_MATS.grass, albedo: [0.12, 0.24, 0.09], ramp: LAWN },
      { ...TERRAIN_MATS.earth, albedo: [0.24, 0.19, 0.11], ramp: LAWN },
      { ...TERRAIN_MATS.forest, albedo: [0.06, 0.13, 0.06], ramp: RAMP.grass },
    ], (x, z) => {
      const dc = Math.hypot((x - 0.5) / 5.5, (z - 6.5) / 3.6);
      const n = ihash(Math.floor(x / 0.9), Math.floor(z / 0.9), 4);
      return dc < 0.85 ? (n < 0.3 ? 1 : 0) : n < 0.55 ? 2 : n < 0.8 ? 1 : 0;
    }, 0.35);
    // the grove: clumps of culms around the lawn, thinning into the misty distance; none on the camera's track
    const r = rng(o.seed * 17 + 3);
    const pts: number[][] = [];
    const clear = (x: number, z: number) => {
      if (Math.hypot((x - 0.4) / 5.0, (z - 6.3) / 3.0) < 1) return false; // the lawn
      if (Math.hypot(x - TREE[0], z - TREE[1]) < 1.4) return false;
      if (Math.hypot((x - WALK_C[0]) / (WALK_R[0] + 1.2), (z - WALK_C[1]) / (WALK_R[1] + 1)) < 1) return false;
      if (z > -2.8 && z < 3.2 && x > -3.4 && x < 3.6) return false; // the camera's float
      return true;
    };
    let clumps = 0;
    for (let k = 0; k < 1200 && clumps < 110; k++) {
      // clump centres: a ring around the lawn and the camera, denser towards the back
      const a = r() * TAU, rad = 4 + Math.pow(r(), 0.9) * 34;
      const cx = 0.5 + Math.sin(a) * rad * 1.1, cz = 5 + Math.cos(a) * rad * 0.9;
      if (!clear(cx, cz)) continue;
      clumps++;
      const nC = 3 + Math.floor(r() * 5);
      for (let j = 0; j < nC; j++) {
        const x = cx + (r() - 0.5) * 1.1, z = cz + (r() - 0.5) * 1.1;
        if (!clear(x, z)) continue;
        const near = Math.hypot(x, z) < 6;
        pts.push([x, z, 7 + r() * 6 + (near ? 1 : 0), 0.05 + r() * 0.04 + (near ? 0.01 : 0), r(), pts.length + 1]);
      }
    }
    // the far grove: a wall of culms in the mist that hides the horizon all round
    for (let k = 0; k < 300; k++) {
      const a = r() * TAU, rad = 22 + r() * 18;
      const x = 0.5 + Math.sin(a) * rad, z = 5 + Math.cos(a) * rad;
      if (z < -6 && !this.cam.cyl) continue;
      pts.push([x, z, 9 + r() * 5, 0.06 + r() * 0.03, r(), pts.length + 1]);
    }
    // a few close culms at the sides of the view: foreground layers the camera floats past
    for (const [x, z] of [[-1.45, 4.5], [-3.6, 4.4], [2.3, 4.2], [3.9, 4.3], [-5.2, 3.6], [5.6, 3.2], [-2.6, 11.0], [5.6, 6.2]]) pts.push([x, z, 9 + r() * 3, 0.055 + r() * 0.02, r(), pts.length + 1]);
    this.grove = new Grove(pts);
    // fresh-cut bamboo lying by the mother (the keepers' feeding pile)
    for (let k = 0; k < 7; k++) {
      const x = MOTHER[0] + 0.9 + r() * 0.8, z = MOTHER[1] - 0.6 + r() * 0.9, a = 0.4 + r() * 0.8;
      this.piles.push([x, z, a, 1.2 + r() * 1.0]);
    }
    // the boardwalk lamps behind the enclosure
    for (let x = -14; x <= 14; x += 4.2) this.lamps.push([x + (r() - 0.5), 14 + (r() - 0.5) * 1.5]);
    // camera: a slow float across the front of the lawn, rising and dipping
    this.path = new LoopPath([[-1.6, 1.2, 1.8], [0.2, 1.45, 2.4], [2.0, 1.3, 2.0], [0.6, 1.0, 1.3]]);
    // the cub's wander: from the mother round the hillock and back
    this.cubPath = new LoopPath([[1.3, 0, 5.2], [2.4, 0, 4.4], [3.6, 0, 5.2], [3.0, 0, 6.3], [1.9, 0, 6.6]]);
    this.cubLen = this.cubPath.length;
    this.cubStride = this.cubLen / Math.round(this.cubLen / 0.3);
  }

  private ground(x: number, z: number) { return this.hf.height(x, z); }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    this.path.at(ph, this.p);
    // aim: the mother and cub most of the loop, drifting up to the climber while it sits in the fork
    const wc = Math.pow(0.5 + 0.5 * Math.cos(TAU * (ph - 0.42)), 1.6);
    const tx = 0.9 + (TREE[0] + 0.3 - 0.9) * 0.72 * wc + 0.6 * sway(tt, L, 2, 3);
    const ty = 0.75 + 1.8 * wc + 0.15 * sway(tt, L, 1, 4, 2);
    const tz = 6.3 + 0.4 * sway(tt, L, 1, 2, 1);
    const ex = this.p[0], ey = this.p[1] + 0.25 * wc, ez = this.p[2] + this.back;
    cam.lookAt(ex, ey, ez, tx, ty, tz);
    const light = 0.55 + 0.45 * (1 - s.night);

    // ---- the mother, sitting and eating
    const P = this.pose, fr = this.fr, dr = this.drawer;
    {
      const bite = fract((16 * tt) / L); // 16 bites per loop
      const pull = smooth(0.35, 0.5, bite) * (1 - smooth(0.62, 0.8, bite));
      const chew = 0.5 + 0.5 * Math.sin((TAU * 150 * tt) / L);
      const hy = 0.25 * Math.sin((TAU * 3 * tt) / L) + 0.15 * Math.sin((TAU * 7 * tt) / L + 1);
      fr.set(MOTHER[0], this.ground(MOTHER[0], MOTHER[1]) - 0.04, MOTHER[1], MOTHER_YAW + 0.08 * Math.sin((TAU * 2 * tt) / L));
      sitPose(P, fr, 1, pull, chew * (1 - pull) * 0.8, hy, 0.02 + 0.1 * pull, 0.3 + 0.1 * Math.sin((TAU * 4 * tt) / L), this.stalk);
      P.light = light * dapple(MOTHER[0], MOTHER[1], tt, L); P.id = 11;
      P.ear = Math.sin((TAU * 5 * tt) / L);
      dr.draw(cv, cam, s, P);
      this.bambooStalk(cv, cam, s, tt, light);
    }
    // ---- the climber: up the trunk, a rest in the fork looking round, rump-first back down, a sniff at the foot
    {
      const y0 = 0.32, y1 = FORK - 0.25;
      const up = smooth(0.04, 0.33, ph), down = smooth(0.6, 0.86, ph);
      const y = y0 + (y1 - y0) * (up - down);
      const travelled = (y1 - y0) * (up + down); // monotone over the loop: limbs never jump back
      const climbStride = (2 * (y1 - y0)) / 9; // nine climbing cycles up and down
      const rest = smooth(0.3, 0.36, ph) * (1 - smooth(0.56, 0.62, ph));
      const look = rest * Math.sin((TAU * 3 * (ph - 0.33)) / 0.27) * 0.9;
      fr.set(TREE[0], this.ground(TREE[0], TREE[1]), TREE[1], CLIMB_YAW);
      fr.o[0] -= fr.F[0] * 0; // trunk axis at the frame origin
      climbPose(P, fr, 1, y, travelled / climbStride, climbStride, 1.25 * rest + look * 0.5 + 0.35, 0.2 - 0.5 * rest * (0.5 + 0.5 * Math.cos(TAU * 2 * ph)), TREE_R, rest);
      P.light = light * dapple(TREE[0], TREE[1] + y * 0.3, tt, L); P.id = 23;
      P.ear = Math.sin((TAU * 6 * tt) / L + 2);
      dr.draw(cv, cam, s, P);
      climbTree(cv, cam, s, tt, L, TREE[0], TREE[1], TREE_R, FORK, light);
    }
    // ---- the cub: wanders on a closed path, stops to sniff, and somersaults twice a loop
    {
      // time warp: slows and pauses along the way (monotone, closes)
      const u = ph + (0.85 * Math.sin(TAU * 3 * ph)) / (TAU * 3);
      this.cubPath.at(u, this.q);
      const cx = this.q[0], cz = this.q[2];
      const yaw = Math.atan2(this.q[3], this.q[5]);
      const gy = this.ground(cx, cz);
      const gait = (fract(u) * this.cubLen) / this.cubStride;
      let roll = 0, tuck = 0;
      for (const t0 of [0.12, 0.78]) {
        const w = clamp01((ph - t0) / 0.03);
        if (w > 0 && w < 1) { roll = TAU * smooth(0, 1, w); tuck = Math.sin(Math.PI * w); }
      }
      fr.set(cx, gy, cz, yaw);
      if (roll > 0) { fr.o[1] += 0.12 * tuck; fr.roll(roll, 0.3); }
      quadPose(P, fr, 0.46, gait, 0.3 / 0.46 * 0.46, 0.4 * Math.sin((TAU * 5 * tt) / L), 0.2 * Math.sin((TAU * 4 * tt) / L), Math.min(1, tuck * 1.6), 1, 0);
      P.light = light * dapple(cx, cz, tt, L); P.id = 37;
      P.ear = Math.sin((TAU * 9 * tt) / L);
      dr.draw(cv, cam, s, P);
    }
    // ---- an adult walking the far side of the lawn (seen best on wide screens)
    {
      const a = TAU * ph;
      const wx = WALK_C[0] + Math.sin(a) * WALK_R[0], wz = WALK_C[1] - Math.cos(a) * WALK_R[1];
      const yaw = Math.atan2(Math.cos(a) * WALK_R[0], Math.sin(a) * WALK_R[1]);
      const per = TAU * Math.hypot(WALK_R[0], WALK_R[1]) / Math.SQRT2;
      const steps = Math.round(per / 0.55);
      fr.set(wx, this.ground(wx, wz), wz, yaw);
      quadPose(P, fr, 1, steps * ph, per / steps, 0.3 * Math.sin((TAU * 3 * tt) / L), -0.1, 0, 0, 0);
      P.light = light * dapple(wx, wz, tt, L); P.id = 51;
      dr.draw(cv, cam, s, P);
    }
    // ---- cut bamboo on the ground
    for (const [x, z, a, len] of this.piles) {
      const y = this.ground(x, z) + 0.04;
      const k = (s.amb[1] * 1.6 + s.key[1] * 0.6) * light;
      stroke(cv, cam, x, y, z, x + Math.cos(a) * len, y, z + Math.sin(a) * len, 0.42 * k, 0.55 * k, 0.2 * k);
    }

    this.grove.draw(cv, cam, s, tt, L, this.wide ? 46 : 42, light);
    // boardwalk lamps at night
    const on = s.lights;
    for (let k = 0; k < this.lamps.length; k++) {
      const [x, z] = this.lamps[k];
      const y = this.ground(x, z);
      const kk = 0.2 + 0.2 * (1 - s.night);
      stroke(cv, cam, x, y, z, x, y + 1.1, z, 0.2 * kk, 0.18 * kk, 0.15 * kk);
      if (on > 0.05) {
        const fl = 0.92 + 0.08 * Math.sin((TAU * 13 * tt) / L + k * 2.3);
        if (cam.project(x, y + 1.15, z)) {
          const d = cam.sd, sx = cam.sx, sy = cam.sy;
          cv.putF(sx, sy, d - 0.05, GL.o, 1.0 * on * fl, 0.72 * on * fl, 0.38 * on * fl);
          this.glowBehind(sx, sy, d, Math.max(1.5, cam.ppm * 1.4 * 1.5), 0.7 * on * fl, 0.5 * on * fl, 0.26 * on * fl);
        }
      }
    }
    drawTerrain(cv, cam, this.hf, s, { near: 0.5, far: 60, grow: 0.03, wave: [0.3, 3, 3.5, L], tt, L, shimmer: 6, gain: 0.9 * light });
    const fog = { density: 1, height: 6, mist: 0.6, mistLo: 0, mistHi: 1.6, mistScale: 7, mistDrift: 1, thin: 0.5, drop: 0.7 };
    // (no water here, so one fog pass after the sky covers everything)
    this.sky.draw(cv, cam, s, tt);
    // morning shafts through the canopy gap, upper left
    const shaft = (1 - s.night) * (0.18 + 0.1 * Math.sin((TAU * 2 * tt) / L));
    if (shaft > 0.01) rays(cv, cv.cols * (0.25 + 0.1 * Math.sin((TAU * tt) / L)), -cv.rows * 0.15, tt, L, shaft, [s.key[0] * 0.7, s.key[1] * 0.75, s.key[2] * 0.5], cv.rows * 0.9);
    // fireflies at dusk and night
    if (on > 0.1) {
      const n = this.wide ? 60 : 34;
      for (let k = 0; k < n; k++) {
        const a = ihash(k, 5), b = ihash(k, 6), c = ihash(k, 7);
        const w = (TAU * (2 + (k % 3)) * tt) / L + a * TAU;
        const x = -6 + a * 14 + Math.sin(w) * 0.8, z = 3 + b * 10 + Math.cos(w * 1.3) * 0.6, y = 0.3 + c * 1.6 + 0.3 * Math.sin(w * 2);
        const blink = Math.max(0, Math.sin((TAU * (7 + (k % 5)) * tt) / L + c * 9));
        const v = on * blink * blink;
        if (v < 0.05) continue;
        glowPoint(cv, cam, x, y, z, v > 0.5 ? GL.star : GL.dot, 0.7 * v, 1.0 * v, 0.35 * v, 0.05, 0.4);
      }
    }
    // falling leaves
    const lk = 0.25 + 0.5 * light;
    precip(cv, cam, tt, L, 'leaves', this.wide ? 60 : 36, 7, [0.55 * lk, 0.62 * lk, 0.25 * lk], 4, 5, 0.6);
    atmosphere(cv, cam, s, tt, L, fog);
    cv.outline([s.rim[0] * 0.12 + 0.03, s.rim[1] * 0.12 + 0.04, s.rim[2] * 0.12 + 0.05], 1, 1.15, 8, [7]);
  }

  /** A lamp's halo in the wash, only on cells farther than the lamp (it never glows over a panda in front). */
  private glowBehind(cx: number, cy: number, d: number, rx: number, R: number, G: number, B: number) {
    const cv = this.cv, ry = rx / 1.5, Z = cv.z;
    const c0 = Math.max(0, Math.floor(cx - rx * 2)), c1 = Math.min(cv.cols - 1, Math.ceil(cx + rx * 2));
    const r0 = Math.max(0, Math.floor(cy - ry * 2)), r1 = Math.min(cv.rows - 1, Math.ceil(cy + ry * 2));
    for (let r = r0; r <= r1; r++) {
      const dy = (r + 0.5 - cy) / ry;
      for (let c = c0; c <= c1; c++) {
        const i = r * cv.cols + c;
        if (Z[i] < d - 0.3) continue;
        const dx = (c + 0.5 - cx) / rx;
        const e = Math.exp(-(dx * dx + dy * dy) * 1.2);
        if (e > 0.01) cv.washAdd(i, R * e, G * e, B * e);
      }
    }
  }

  /** The stalk in the mother's paws, with its leafy top. */
  private bambooStalk(cv: Canvas, cam: Camera, s: Tod, tt: number, light: number) {
    const st = this.stalk;
    const k = (s.amb[1] * 1.6 + s.key[1] * 0.8) * light;
    cv.curTag = 7;
    stroke(cv, cam, st[0], st[1], st[2], st[3], st[4], st[5], 0.45 * k, 0.6 * k, 0.2 * k);
    for (let j = 0; j < 9; j++) {
      const a = ihash(j, 91) * TAU, l = 0.25 + 0.15 * ihash(j, 92);
      const f = 0.65 + 0.35 * (j / 9);
      const bx = st[0] + (st[3] - st[0]) * f, by = st[1] + (st[4] - st[1]) * f, bz = st[2] + (st[5] - st[2]) * f;
      const fl = 0.05 * Math.sin((TAU * 7 * tt) / L + j);
      if (!cam.project(bx, by, bz)) continue;
      const sx = cam.sx, sy = cam.sy, sd = cam.sd;
      if (!cam.project(bx + Math.cos(a) * l, by - l * 0.6 + fl, bz + Math.sin(a) * l)) continue;
      line(cv, sx, sy, sd - 0.01, cam.sx, cam.sy, cam.sd - 0.01, 0.32 * k, 0.6 * k, 0.18 * k);
    }
  }
}

export const scene: SceneDef = { id: 'china-giant-panda-base', name: 'Giant Panda Base', create: (o: SceneOptions) => new PandaBase(o) };
