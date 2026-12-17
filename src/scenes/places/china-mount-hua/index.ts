// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Mount Hua, Huashan, Shaanxi; facts from Wikipedia "Mount Hua" and "Chang Kong
// Cliff Road", Travel China Guide and other visitor descriptions of the plank walk):
// - Five granite peaks: South Peak 2,154.9 m (the highest), East 2,096 m, West 2,082 m, Centre 2,042 m, North
//   1,614.9 m; enormous, smooth, near-vertical granite walls hundreds of metres high, pale grey-pink, streaked by
//   vertical joints, with pines on the ledges and on the domed tops.
// - The Changkong plank walk on the east side of the South Peak: boards about 30 cm wide nailed together on iron
//   pegs driven into the vertical face, a steel cable or chain on the wall to hold, some stretches only footholds
//   cut in the rock, reached down a steep ladder of iron rungs; it ends at a small cave shrine. Hundreds of
//   metres of air below. Walkers wear a safety harness clipped to the cable and move facing the rock; red
//   ribbons are tied to the chains. One-way traffic, so everyone shuffles the same way.
// - Steep stairs cut into the granite with chains on both sides climb the ridges between the peaks.
// - Below and around: a sea of clouds, other peaks rising from it; people start in the night to see the sunrise.
// - Light: moonlit night with head torches on the walk, blue hour, the dawn glow, then the sun striking the east
//   face in raking orange light (it shows every rib of the wall), gold morning, clouds closing in, dusk, night.
//   World: x along the wall (north), y up (0 is the plank walk, about 2,050 m), z out of the wall (east).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import type { Tod } from '../kit/tod.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Mesh, mat } from '../kit/mesh.js';
import { blob, figure, flock, glowPoint, stroke } from '../kit/cast.js';
import { CloudSea, FarRidges, HUANG_PINE, granite, huangPine, mistStream, thinShadows, rockFace } from '../kit/china-huangshan-peaks.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SUN_AZ = 68, MOON_AZ = 30;
const JACKETS = [[0.95, 0.75, 0.12], [0.85, 0.14, 0.1], [0.95, 0.62, 0.1], [0.8, 0.2, 0.12], [0.9, 0.82, 0.2], [0.2, 0.36, 0.7]];
const X0 = -90, X1 = 110; // the plank walk runs from x0 to x1
const WX0 = -320; // the modelled wall starts here (x)

const NIGHT = { ...MOODS.night, key: [0.3, 0.35, 0.52], amb: [0.07, 0.08, 0.13], rim: [0.42, 0.5, 0.72], exposure: 1.35, clouds: [0.16, 0.18, 0.26] };
const DAWN = { ...MOODS.dawn, horizon: [0.42, 0.22, 0.26], glow: [0.9, 0.42, 0.3], clouds: [0.95, 0.55, 0.55], sunElev: -1 };
const SUNRISE = { ...MOODS.sunset, sunElev: 2, horizon: [0.55, 0.28, 0.18], glow: [1.1, 0.5, 0.16], clouds: [1.05, 0.62, 0.42], key: [1.35, 0.66, 0.36] };
const GOLD = { ...MOODS.golden, sunElev: 10, clouds: [1.0, 0.8, 0.6], fogDensity: 0.0008 };
const CLOSE = { ...MOODS.mist, sunElev: 6, zenith: [0.05, 0.05, 0.08], horizon: [0.22, 0.2, 0.22], glow: [0.3, 0.22, 0.16], fog: [0.3, 0.28, 0.3], fogDensity: 0.0024, clouds: [0.62, 0.6, 0.62], exposure: 0.95 };

class MountHua implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: NIGHT }, { at: 0.14, mood: MOODS.blue }, { at: 0.24, mood: DAWN }, { at: 0.33, mood: SUNRISE },
    { at: 0.45, mood: GOLD }, { at: 0.57, mood: GOLD }, { at: 0.66, mood: CLOSE }, { at: 0.76, mood: MOODS.dusk }, { at: 0.87, mood: NIGHT },
  ], L, SUN_AZ, MOON_AZ, 34);
  private sky: Sky;
  private hf: Heightfield;
  private sea: CloudSea;
  private ridges: FarRidges;
  private wall = new Mesh();
  private walk = new Mesh();
  private path: LoopPath;
  private disp: (u: number, v: number) => number;
  private p = new Float64Array(6);
  private pegs: number[][] = [];
  private chain: number[][] = [];
  private rungs: number[][] = [];
  private stairs: number[][] = [];
  private pines: number[][] = [];
  private wide: boolean;
  private lookOut: number; private lift: number;
  private ladderReach: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 50, minHFov: 56, minVFov: 40 });
    this.wide = this.cam.cyl;
    this.lookOut = byAspect(this.cam.aspect, 0.3, 0.16); this.lift = byAspect(this.cam.aspect, 1, 0);
    this.ladderReach = 54 * smooth(1.05, 1.7, this.cam.aspect);
    this.sky = new Sky(L, { seed: o.seed, sun: false, starDensity: 8, clouds: [{ alt: 800, scale: 650, cover: 0.3, drift: 1, gain: 0.5 }] });
    this.sea = new CloudSea(L, { level: -380, amp: 45, scale: 260, drift: 1, drift2: -1, letters: 0, scatter: 0.3, swell: [60, 1, 0.66] });
    this.ridges = new FarRidges([
      { dist: 9000, height: 1900, rough: 1.1, seed: 31, fog: 0.8, jag: 2 },
      { dist: 5200, height: 1300, rough: 1.8, seed: 17, fog: 0.6, jag: 2.5 },
    ], -440);

    // ---- the wall: a sheer granite face, ribbed by vertical joints, bulging gently, the walk cut along it
    const disp = (u: number, v: number) => {
      const x = u + WX0, y = v - 260;
      let d = 5 * (fbm(x / 90, y / 120) - 0.5) + 8 * Math.pow(0.5 + 0.5 * Math.sin(x / 19 + 3 * fbm(x / 70, y / 90)), 3) + 2 * Math.sin(x / 7.5 + 2 * fbm(x / 40, y / 60));
      // the face leans back above the walk and bellies out below it (the walk hangs where the wall is sheer)
      d += -0.012 * Math.max(0, y) * Math.max(0, y) / 10 + (y < -30 ? 0.05 * (y + 30) : 0);
      // near the walk the rock is smoothed so the boards hug it
      const nearWalk = Math.exp(-(y * y) / 250);
      d *= 1 - nearWalk; // the rock is dressed flat where the walk is pinned, so the boards run dead straight
      // the face curves away out of sight at both ends (so the walk recedes round a bend, never to an edge)
      const bx = Math.max(0, x - 140) + Math.max(0, -150 - x);
      return d - (bx * bx) / 380;
    };
    this.disp = disp;
    const G = granite([0.62, 0.55, 0.49], 2.6, 9, 0.45);
    const W = this.wall;
    W.tag = 4; W.loop = L; W.shimmer = 28; W.wave = [0.16, 3, 90, L];
    rockFace(W, [WX0, -260, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 820, 400, 82, 40, disp, G);
    // ---- the plank walk: boards on iron pegs, a chain on the wall above; a ladder of rungs at the start, footholds
    // cut in the rock at the far end, then a steep stair with chains going up the face
    const plank = mat([0.86, 0.6, 0.34], RAMP.timber, { wash: 0.28, emit: [0.07, 0.045, 0.02], shade: (f) => {
      // boards with grain along the walk: the letter alternates every 0.35 m so a slow pass never holds one letter
      const a = fract(f.u / 0.35), grain = ihash(Math.floor(f.u / 0.35), Math.floor(f.v / 0.12), 3);
      f.glyph = a < 0.15 && f.cpm * 0.35 > 1.2 ? f.vGlyph : grain < 0.45 ? GL.eq : grain < 0.8 ? GL.dash : GL.under;
      if (fract(f.u / 1.6) < 0.06) f.glyph = f.vGlyph;
    } });
    const fascia = mat([0.8, 0.52, 0.27], RAMP.timber, { wash: 0.3, emit: [0.06, 0.035, 0.015], shade: (f) => {
      // board ends every 0.8 m (a joint line) and nail heads; far off, a plain bright band
      const a = fract(f.u / 0.8);
      if (f.cpm * 0.8 > 2 && a < 0.1) { f.glyph = f.vGlyph; f.oR *= 0.55; f.oG *= 0.5; f.oB *= 0.45; return; }
      f.glyph = f.v > 0.22 ? GL.eq : ihash(Math.floor(f.u / 0.4), 1, 5) < 0.5 ? GL.hash : GL.eq;
    } });
    const P = this.walk; P.tag = 5; P.loop = L; P.shimmer = 24;
    const wz = (x: number, y: number) => disp(x - WX0, y + 260);
    for (let x = X0; x < X1; x += 1.6) {
      const z0 = wz(x, 0), z1 = wz(x + 1.6, 0);
      // the boards: three planks, 30 cm out from the rock, a thin front edge
      // (corners counter-clockwise seen from outside: the boards face up, their edge faces out)
      // deck boards 0.6 m out from the rock, and a 0.3 m fascia board on the front edge with its joints
      P.quad([x, 0, z0 + 0.05], [x + 1.6, 0, z1 + 0.05], [x + 1.6, 0, z1 + 0.65], [x, 0, z0 + 0.65], plank, 0, [0, 0, 1.6, 0, 1.6, 0.6]);
      P.quad([x + 1.6, -0.32, z1 + 0.65], [x, -0.32, z0 + 0.65], [x, 0, z0 + 0.65], [x + 1.6, 0, z1 + 0.65], fascia);
      this.pegs.push([x + 0.4, z0]);
      this.chain.push([x, z0]);
    }
    // the ladder down to the walk at its start (iron rungs in a shallow groove)
    for (let y = 0.5; y < 30; y += 0.45) this.rungs.push([X0 + 1.5, y, wz(X0 + 1.5, y)]);
    // the stair climbing the face beyond the corner: a groove of steps rising steeply, chains both sides
    for (let k = 0; k < 120; k++) {
      const q = k / 120;
      const x = X1 + 8 + q * 40, y = 2 + q * 70;
      this.stairs.push([x, y, wz(x, y)]);
    }
    {
      const stepM = mat([0.6, 0.55, 0.5], RAMP.stone, { wash: 0.12, shade: (f) => { if (fract(f.v / 0.25) < 0.35) f.glyph = f.uGlyph; } });
      for (let k = 0; k + 1 < this.stairs.length; k += 1) {
        const a = this.stairs[k], b = this.stairs[k + 1];
        P.quad([a[0], a[1], a[2] + 0.1], [b[0], b[1], b[2] + 0.1], [b[0], b[1], b[2] + 1.2], [a[0], a[1], a[2] + 1.2], stepM, 0, [0, 0, Math.hypot(b[0] - a[0], b[1] - a[1]), 0, Math.hypot(b[0] - a[0], b[1] - a[1]), 1.1]);
      }
    }
    // the cave shrine at the end of the walk: a small red-framed niche
    {
      const red = mat([0.62, 0.1, 0.07], RAMP.plaster, { wash: 0.2 });
      const dark = mat([0.05, 0.04, 0.04], RAMP.stone, { wash: 0.02 });
      const x = X1 + 2, z = wz(X1 + 2, 0);
      P.quad([x + 1.4, 0, z + 0.3], [x - 1.4, 0, z + 0.3], [x - 1.4, 2.6, z + 0.3], [x + 1.4, 2.6, z + 0.3], red);
      P.quad([x + 0.8, 0, z + 0.35], [x - 0.8, 0, z + 0.35], [x - 0.8, 2, z + 0.35], [x + 0.8, 2, z + 0.35], dark);
      P.quad([x + 1.7, 2.6, z + 0.9], [x - 1.7, 2.6, z + 0.9], [x - 1.7, 3.1, z + 0.1], [x + 1.7, 3.1, z + 0.1], mat([0.3, 0.32, 0.3], RAMP.tile, { wash: 0.1 }));
    }
    // pines on the ledges of the wall and on its crest
    const r = rng(o.seed * 41 + 9);
    for (let k = 0; k < 26; k++) {
      const x = X0 - 40 + r() * 300, y = k < 8 ? 110 + r() * 25 : -120 + r() * 220;
      if (Math.abs(y) < 14) continue;
      this.pines.push([x, y, wz(x, y) + 1, 4 + r() * 6, r() * TAU, k * 3 + 1]);
    }

    // ---- across the void: Huashan's other granite ranges rising from the clouds
    const hf = new Heightfield(512, 8, -1400, -300);
    this.hf = hf;
    // long granite ranges with serrated crests (knife-edge ridges and pinnacles) standing out of the cloud sea;
    // no isolated cones: the ridges run on for kilometres and only their saw-tooth tops rise above the clouds
    hf.each((x, z) => {
      const rn = 1 - Math.abs(2 * fbm(x / 650 + 3.1, z / 420) - 1);
      const sw = 1 - Math.abs(2 * fbm(x / 55 + 7, z / 40 + 2) - 1);
      const fin = 1 - Math.abs(2 * fbm(x / 22 + 1, z / 18 + 5) - 1);
      const near = smooth(650, 1150, z) * smooth(-900, -300, x);
      return -650 + near * (rn * rn * 620 + rn * (170 * sw * sw * sw + 45 * fin * fin));
    });
    hf.paint([{ ...TERRAIN_MATS.rock, albedo: [0.6, 0.56, 0.52], hatch: 0.75 }, { ...TERRAIN_MATS.forest, albedo: [0.1, 0.24, 0.15] }],
      (x, z, h, slope) => (slope < 0.35 && ihash(Math.floor(x / 20), Math.floor(z / 20)) < 0.8 ? 1 : 0), 0.2);

    // the camera: a closed glide out in the air beside the walk, along the wall one way and back further out
    const cP: number[][] = [];
    for (let k = 0; k < 10; k++) {
      const a = (TAU * k) / 10;
      cP.push([-45 + 28 * Math.sin(a), 3.4 + this.lift + 0.8 * Math.sin(2 * a + 1), 9 + 1.5 * Math.cos(a)]);
    }
    this.path = new LoopPath(cP);
  }

  private walkerX(h: number, tt: number) {
    // one-way traffic: every walker shuffles north along the boards; a whole pass per loop (they enter at the
    // ladder and leave round the shrine corner)
    // a single-file queue about 4.5 m apart that shuffles along the boards (wrapping round the whole walk)
    return X0 + 2 + fract(tt / L + (h * 3.6) / (X1 - X0 - 3)) * (X1 - X0 - 3);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    // The outside arc also takes in the iron ladder at the start of the walk.
    const ex = Math.max(-107.5, this.p[0] - this.ladderReach * smooth(-22, -47, this.p[0]));
    const ey = this.p[1], ez = this.p[2];
    // look along the wall (north) and a little out into the void; the aim breathes up and down the face
    const yaw = Math.PI / 2 + this.lookOut + 0.07 * sway(tt, L, 1, 3);
    cam.set(ex, ey, ez, yaw, -0.17 + 0.05 * sway(tt, L, 2, 3, 1));

    this.wall.draw(cv, cam, s, tt);
    this.walk.draw(cv, cam, s, tt);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: -470, near: 150, far: 3000, grow: 0.016, wave: [0.2, 2, 300, L], tt });
    const dz = this.disp;
    const wz = (x: number, y: number) => dz(x - WX0, y + 260);
    const k = 0.3 * (s.amb[0] + s.key[0] * 0.5) + 0.05;
    // iron pegs under the boards, the chain (cable) on the wall at waist height with a slight sag
    // the boards' front edge as one crisp warm line, so the walk reads from far off as a thread across the wall
    const wl = 0.35 + 0.9 * (s.amb[0] + s.key[0] * 0.55) + 0.25 * s.lights;
    for (let i = 0; i + 1 < this.chain.length; i++) {
      const a = this.chain[i], b = this.chain[i + 1];
      // the shadow the boards throw on the rock just below them: a dark seam that makes the ribbon stand out
      stroke(cv, cam, a[0], -0.75, a[1] + 0.05, b[0], -0.75, b[1] + 0.05, 0.02, 0.018, 0.015);
    }
    // iron pegs: a bracket under every board joint, from the fascia's foot down into the rock (doubled for weight)
    for (const p of this.pegs) for (const o of [0, 0.07]) stroke(cv, cam, p[0] + o, -0.32, p[1] + 0.6, p[0] + o - 0.15, -1.15, p[1] + 0.02, k * 0.75 + 0.03, k * 0.72 + 0.03, k * 0.8 + 0.04);
    const ch = this.chain;
    const ck = 0.12 + 1.1 * (s.amb[0] + s.key[0] * 0.45) + 0.25 * s.lights;
    for (let i = 0; i + 2 < ch.length; i += 2) {
      const a = ch[i], b = ch[i + 2];
      const mx = (a[0] + b[0]) / 2;
      // the chain: a heavy sagging line between eyebolts, drawn twice for thickness
      for (const dy of [0, -0.06]) {
        stroke(cv, cam, a[0], 1.2 + dy, a[1] + 0.1, mx, 1.0 + dy, (a[1] + b[1]) / 2 + 0.14, ck * 0.82, ck * 0.82, ck * 0.86);
        stroke(cv, cam, mx, 1.0 + dy, (a[1] + b[1]) / 2 + 0.14, b[0], 1.2 + dy, b[1] + 0.1, ck * 0.82, ck * 0.82, ck * 0.86);
      }
      // red ribbons tied to the chain, fluttering
      if (ihash(i, 7) < 0.28) {
        const fl = Math.sin((TAU * 13 * tt) / L + i) * 0.3;
        const rk = 0.55 + 0.9 * (s.amb[0] + s.key[0] * 0.6) + 0.3 * s.lights;
        for (const o of [0, 0.06]) stroke(cv, cam, mx + o, 1.0, (a[1] + b[1]) / 2 + 0.18, mx + 0.2 + fl + o, 0.35, (a[1] + b[1]) / 2 + 0.45, 0.95 * rk, 0.1 * rk, 0.07 * rk);
      }
      // a string of small lamps along the chain at night (every 6.4 m), so the walk reads in the dark
      if (s.lights > 0.08 && (i & 3) === 0) glowPoint(cv, cam, a[0], 1.45, a[1] + 0.12, GL.o, s.lights, 0.72 * s.lights, 0.35 * s.lights, 0.9, 0.6);
    }
    cv.curTag = 5;
    for (const q of this.rungs) stroke(cv, cam, q[0] - 0.44, q[1], q[2] + 0.28, q[0] + 0.44, q[1], q[2] + 0.28, k * 1.65, k * 1.68, k * 1.75);
    const st = this.stairs;
    for (let i = 0; i + 4 < st.length; i += 4) for (const off of [0.15, 1.15]) {
      const a = st[i], b = st[i + 4];
      stroke(cv, cam, a[0], a[1] + 1, a[2] + off, b[0], b[1] + 1, b[2] + off, k * 1.4, k * 1.3, k * 1.3);
    }
    // walkers in red harnesses facing the rock, clipped to the cable; head torches before dawn
    const night = s.lights;
    for (let h = 0; h < 9; h++) {
      // walker 8 keeps pace about 14 m ahead of the camera (always near and large); the others queue in single file
      // the queue keeps a little ahead of the drifting camera, so it is always in view and the nearest walker is large
      const x = Math.max(X0 + 1.5, ex + 5.5) + h * 3.8 + 1.2 * Math.sin((TAU * 3 * tt) / L + h * 1.3);
      const z = wz(x, 0) + 0.42;
      const col = JACKETS[h % JACKETS.length];
      climber(cv, cam, s, x, z, col, fract((tt * 37) / L + h * 0.31), h);
      // the harness: a red band at the waist and the tether up to the cable
      const hk = 0.55 + 0.6 * (s.amb[0] + s.key[0] * 0.6);
      for (const dy of [0, 0.05]) stroke(cv, cam, x - 0.24, 0.92 + dy, z + 0.2, x + 0.24, 0.92 + dy, z + 0.2, 1, 0.12 * hk, 0.08 * hk);
      stroke(cv, cam, x - 0.15, 1.42, z + 0.2, x + 0.12, 0.95, z + 0.2, 1, 0.12 * hk, 0.08 * hk);
      stroke(cv, cam, x, 0.95, z + 0.1, x + 0.5, 1.15, z - 0.15, 0.9 * hk, 0.2 * hk, 0.12 * hk);
      if (night > 0.2) glowPoint(cv, cam, x, 1.72, z + 0.2, GL.star, night, night * 0.92, night * 0.72, 0.3, 0.35);
    }
    // a few climbers on the stair beyond
    for (let h = 0; h < 4; h++) {
      const q = fract((2 * tt) / L + h / 4);
      const f = q * (st.length - 1), i = Math.floor(f), a = st[i], b = st[Math.min(st.length - 1, i + 1)], w = f - i;
      const x = a[0] + (b[0] - a[0]) * w, y = a[1] + (b[1] - a[1]) * w, z = a[2] + (b[2] - a[2]) * w + 0.6;
      figure(cv, cam, s, x, y, z, 1.7, [0.4, 0.36, 0.34], fract((tt * 41) / L + h * 0.2));
      if (night > 0.2) glowPoint(cv, cam, x, y + 1.72, z + 0.2, GL.star, night, night * 0.92, night * 0.72, 0.3, 0.35);
    }
    for (const p of this.pines) huangPine(cv, cam, s, tt, L, p[0], p[1], p[2], p[3], p[4], 0.35, p[5] | 0, HUANG_PINE, p[5] % 2 ? p[3] * 0.8 : 0, Math.PI * 0.05, 1);

    this.sea.draw(cv, cam, s, tt);
    this.ridges.draw(cv, cam, s, tt, L);
    // clouds rising up the face on the updraft, wisps streaming past the walk
    const lv = this.sea.level(tt);
    mistStream(cv, cam, s, tt, L, [[40, lv - 10, 60], [30, lv + 150, 30], [20, -60, 14], [0, 40, 10], [-30, 120, 20]], 18, 2, 6, 24, 0.3, 5);
    mistStream(cv, cam, s, tt, L, [[220, lv, 200], [160, -80, 90], [120, 10, 40], [60, 60, 30]], 12, 3, 8, 26, 0.3, 11);
    const fogO = { density: 1.2, height: 400, base: lv - 20, mist: 0.75, mistLo: lv - 10, mistHi: lv + 60, mistScale: 150, mistDrift: 1, thin: 0.25, drop: 0.86, mistGlyphs: false };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.sky.draw(cv, cam, s, tt);
    this.sun(cv, cam, s, tt);
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.1, 0.09, 0.1];
    flock(cv, cam, tt, L, this.wide ? 10 : 6, 120 + 100 * Math.sin(fa), -40 + 30 * Math.sin(fa * 1.5), 160 + 60 * Math.cos(fa), 25, bc, 4);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.3 + 0.05, s.rim[2] * 0.3 + 0.07], 1, 1.3, 2, [6, 7, 8]);
    thinShadows(cv, 0.1 * (1 - 0.6 * s.night), [2, 4]);
    cv.shiftGrain(cam, tt, L, 1 << 4);
  }

  private sun(cv: Canvas, cam: Camera, s: ReturnType<Timeline['at']>, tt: number) {
    const ph = tt / L;
    const vis = smooth(0.23, 0.31, ph) * (1 - smooth(0.58, 0.68, ph));
    if (vis <= 0.01) return;
    const sd = s.sun;
    if (!cam.project(cam.ex + sd[0] * 1e5, cam.ey + sd[1] * 1e5, cam.ez + sd[2] * 1e5)) return;
    const cx = cam.sx, cy = cam.sy;
    const R = ((2.6 * Math.PI) / 360) * cam.f / 12;
    cv.washGlow(cx, cy, R * 9, s.glow[0] * 0.4 * vis, s.glow[1] * 0.4 * vis, s.glow[2] * 0.4 * vis, true);
    const ry = R / 1.5;
    for (let r = Math.floor(cy - ry - 1); r <= cy + ry + 1; r++) for (let c = Math.floor(cx - R - 1); c <= cx + R + 1; c++) {
      if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
      const i = r * cv.cols + c;
      if (cv.z[i] < 1e8) continue;
      const dx = (c + 0.5 - cx) / R, dy = (r + 0.5 - cy) / ry, q = dx * dx + dy * dy;
      if (q > 1) continue;
      const sh = 0.9 + 0.1 * Math.sin((TAU * 11 * tt) / L + c * 1.7 + r);
      cv.set(i, q < 0.45 ? GL.at : GL.O, 1 * vis * sh, 0.74 * vis * sh, 0.42 * vis * sh);
      cv.washAdd(i, 0.5 * vis, 0.28 * vis, 0.1 * vis);
    }
    rays(cv, cx, cy, tt, L, clamp01(1 - Math.abs(ph - 0.35) / 0.12) * 0.25 * vis, [1, 0.62, 0.32], 55);
  }
}


/** Limb or body segment with thickness: a chain of lit blobs (radius r metres) from a to b. */
function limb(cv: Canvas, cam: Camera, s: Tod, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, col: number[], gain: number, id: number) {
  const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / (r * 1.1)));
  for (let i = 0; i <= n; i++) { const f = i / n; blob(cv, cam, s, ax + (bx - ax) * f, ay + (by - ay) * f, az + (bz - az) * f, r, col, RAMP.plaster, id + i, 1, 0.1, gain, 0.08); }
}
/**
 * A walker on the boards, facing the rock and shuffling sideways along it: at a distance the kit's silhouette,
 * close up a body with thickness (dark trousers, a bright jacket, a pale helmet, one arm up on the cable) so it
 * reads as a person and not a blot. No face. `ph` 0..1 steps the legs.
 */
function climber(cv: Canvas, cam: Camera, s: Tod, x: number, z: number, col: number[], ph: number, id: number) {
  if (!cam.project(x, 1, z)) return;
  if (cam.ppm * 1.7 < 7) { figure(cv, cam, s, x, 0, z, 1.7, col, ph * 0.5); blob(cv, cam, s, x, 1.15, z + 0.1, 0.24, col, RAMP.plaster, id * 17 + 3, 1.4, 0.1, 2.2, 0.1); return; }
  const st = Math.sin(ph * TAU) * 0.18;
  const trou = [0.16, 0.16, 0.2];
  limb(cv, cam, s, x - 0.1, 0.9, z, x - 0.14 - st, 0.08, z + 0.05, 0.075, trou, 1.6, id * 31);
  limb(cv, cam, s, x + 0.1, 0.9, z, x + 0.14 + st, 0.08, z + 0.05, 0.075, trou, 1.6, id * 31 + 9);
  // jackets are lit hard (reflective colours read even against the sunset)
  limb(cv, cam, s, x, 0.95, z + 0.02, x, 1.42, z + 0.02, 0.19, col, 3.4, id * 31 + 20);
  // one arm up to the cable ahead, the other down
  limb(cv, cam, s, x + 0.17, 1.38, z, x + 0.42, 1.2, z - 0.15, 0.055, col, 2, id * 31 + 30);
  limb(cv, cam, s, x - 0.17, 1.38, z, x - 0.3, 1.0, z + 0.05, 0.055, col, 2, id * 31 + 40);
  blob(cv, cam, s, x, 1.6, z, 0.115, [0.88, 0.85, 0.78], RAMP.plaster, id * 31 + 50, 1, 0.05, 1.9, 0.1);
}

export const scene = { id: 'china-mount-hua', name: 'Mount Hua', create: (o: SceneOptions) => new MountHua(o) } satisfies SceneDef;
