// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Great Wall, Badaling / Jinshanling ridge sections north of Beijing; facts from
// Wikipedia "Badaling", "Jinshanling" and travel-guide figures for the Ming wall):
// - The Ming wall at Badaling is 7-8.5 m high, about 6.5 m wide at the base and 4.5-5.8 m on top ("five horses
//   abreast"): grey brick over a granite footing, a walkway of brick with steps where it climbs steeply.
// - The outer (north) side carries a crenellated parapet (merlons about 1.7-1.9 m high with square crenels), the
//   inner side a low parapet about 1 m; the wall follows the very crest of the ridges and climbs and drops at up to
//   30-45 degrees.
// - Square two-storey watchtowers (about 10-12 m square, 12-15 m high from the ground) stand every 150-300 m
//   (Jinshanling: 67 towers on 10.5 km): arched doors where the walkway passes through, three arched windows a side,
//   a crenellated roof platform; some carry a small tiled pavilion roof (Jinshanling).
// - Ridges 800-1000 m high (Badaling's top tower about 1015 m) in layers that fade blue into haze, scrub and pine
//   on the flanks, mist in the valleys; golden dawn to blue dusk, lanterns in the towers at night, flags, walkers.
// - Fetched: wall height, top and base width, Jinshanling's 67 towers on 10.5 km, Badaling's 1015 m top. Recalled
//   from photos (not fetched): merlon and crenel sizes, tower size and storeys, slopes, the branch wall on a far
//   ridge (many sections show walls on several ridges at once).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Mesh, Lights, Material, mat } from '../kit/mesh.js';
import { glazedTile, hipRoof, TILE_COLORS } from '../kit/arch.js';
import { Flora } from '../kit/flora.js';
import { figure, flock, lantern, stroke } from '../kit/cast.js';
import { grain, clampWash } from '../kit/china-great-wall-grain.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };

/** The wall's line in plan: x of the crest for a given z (north is +z, the outer side is +x). */
const xw = (z: number) => 95 * Math.sin(z / 330 + 0.4) + 38 * Math.sin(z / 140 + 2.1);
/** Walkway height along the wall: rolling climbs and drops, then a long climb to a high summit far ahead. */
const hw = (z: number) => 520 + 52 * Math.sin(z / 230) + 26 * Math.sin(z / 92 + 1.3) + 180 * smooth(1300, 2200, z) + 40 * Math.sin(z / 170 + 0.5) * smooth(1000, 1600, z) - 110 * smooth(2500, 3000, z);
const HALF = 3.0; // half width of the wall top (6 m)
const PAR = 0.5; // parapet thickness
const WALL_H = 9; // from the walkway down to below the ground
const Z0 = -500, Z1 = 3000;

/** A second wall on a far ridge across the view (east-west, seen on wide screens and in the reveal), joining the
 * main wall at a tower. Local frame: p runs along it (world x = -p), its offset is world z. */
const zb = (p: number) => 1180 + 120 * Math.sin(p / 310 + 1) + 40 * Math.sin(p / 120);
const PJ = (() => { let p = 0; for (let k = 0; k < 40; k++) p = -xw(zb(p)); return p; })();
const HJ = hw(zb(PJ));
const hb = (p: number) => { const q = p - PJ; return HJ + 55 * Math.sin(q / 200) + 24 * Math.sin(q / 77 + 0.4) * smooth(0, 60, Math.abs(q)) + 130 * smooth(300, 1300, Math.abs(q)); };
interface WallDef { xo: (p: number) => number; h: (p: number) => number; p0: number; p1: number; T: (x: number, y: number, z: number) => number[]; yawOff: number; lite: boolean }
const MAIN: WallDef = { xo: xw, h: hw, p0: Z0, p1: Z1, T: (x, y, z) => [x, y, z], yawOff: 0, lite: false };
const BRANCH: WallDef = { xo: zb, h: hb, p0: -1750, p1: 1950, T: (x, y, z) => [-z, y, x], yawOff: -Math.PI / 2, lite: true };

const SKY_GLOW_NIGHT = { ...MOODS.night, key: [0.36, 0.4, 0.58], amb: [0.06, 0.07, 0.12], rim: [0.35, 0.42, 0.62], horizon: [0.05, 0.06, 0.11], exposure: 1.45, fogDensity: 0.0007 };

class GreatWall implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.dawn, amb: [0.24, 0.21, 0.3], exposure: 1.1 } },
    { at: 0.1, mood: { ...MOODS.golden, amb: [0.3, 0.24, 0.24], fog: [0.24, 0.24, 0.34] } },
    { at: 0.3, mood: { ...MOODS.golden, sunElev: 4, amb: [0.28, 0.22, 0.24], fog: [0.26, 0.22, 0.32] } },
    { at: 0.4, mood: { ...MOODS.sunset, amb: [0.24, 0.17, 0.22], fog: [0.28, 0.17, 0.26] } },
    { at: 0.5, mood: { ...MOODS.dusk, exposure: 1.25 } },
    { at: 0.6, mood: { ...MOODS.blue, exposure: 1.3 } },
    { at: 0.7, mood: SKY_GLOW_NIGHT },
    { at: 0.88, mood: { ...MOODS.blue, exposure: 1.3 } },
  ], L, 272, 60, 32);
  private sky: Sky;
  private hf: Heightfield;
  private wall = new Mesh();
  private flora = new Flora();
  private lights = new Lights(48);
  private path: LoopPath;
  private p = new Float64Array(6);
  private towers: number[][] = []; // z, x, y (walkway), yaw, half size, roofed
  private walkers: number[][] = [];
  private glow: Glow = { on: [], towers: this.towers };
  private side = -11;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 40, minHFov: 52, minVFov: 30 });
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1400, scale: 900, cover: 0.4, drift: 1, glyphs: false }, { alt: 700, scale: 380, cover: 0.28, drift: 2, gain: 0.55 }], moonSize: 2.4 });
    const r = rng(o.seed * 17 + 3);

    // ---- terrain: the wall's own ridge (a crest that falls away on both sides) over ranges of ridged mountains
    const hf = new Heightfield(512, 8, -2048, -1100);
    this.hf = hf;
    hf.each((x, z) => {
      const d = Math.abs(x - xw(z));
      const dd = Math.max(0, d - 4);
      const spur = 0.75 + 0.5 * fbm(x / 140 + 11, z / 140);
      const rough = 30 * (fbm(x / 80, z / 80) - 0.5);
      const crest = hw(z) - 8 - dd * 0.85 * spur - dd * dd * 0.0009 + rough * smooth(6, 45, d);
      const d2 = Math.abs(z - zb(-x)), dd2 = Math.max(0, d2 - 4);
      const crest2 = hb(-x) - 8 - dd2 * 0.8 * spur - dd2 * dd2 * 0.0009 + rough * smooth(6, 45, d2);
      const n = fbm(x / 900 + 3.1, z / 900);
      const ridge = 1 - Math.abs(2 * n - 1);
      // the far ranges rise only away from the walls' ridges, so their crests stay the skyline nearby and the walls
      // read against the sky or against hazier ridges behind
      const far = smooth(120, 1600, Math.min(d, d2));
      let bg = 140 + (330 * ridge * ridge + 90 * fbm(x / 260, z / 260) + 150 * fbm(x / 1700 + 7, z / 1700)) * (0.35 + 0.65 * far);
      bg = Math.min(bg, hw(z) - 40 - 0.25 * dd + 700 * smooth(120, 1600, d), hb(-x) - 40 - 0.25 * dd2 + 700 * smooth(120, 1600, d2));
      const c = Math.max(crest, crest2);
      return Math.max(c, bg);
    });
    hf.paint([
      { ...TERRAIN_MATS.forest, albedo: [0.08, 0.12, 0.06] },
      { ...TERRAIN_MATS.rock, albedo: [0.3, 0.28, 0.25] },
      { ...TERRAIN_MATS.forest, albedo: [0.22, 0.1, 0.05], ramp: RAMP.foliage },
      { ...TERRAIN_MATS.forest, albedo: [0.07, 0.11, 0.07] },
    ], (x, z, h, slope) => (slope > 0.62 && ihash(Math.floor(x / 24), Math.floor(z / 24)) < 0.7 ? 1 : h < 330 ? 3 : ihash(Math.floor(x / 48), Math.floor(z / 48), 2) < 0.22 ? 2 : 0), 0.3);

    // ---- the wall: segments along z with a walkway, two faces, the crenellated outer parapet and the low inner one
    this.wall.tag = 4; this.wall.loop = L; this.wall.shimmer = 24; this.wall.wave = [0.18, 3, 160, L];
    const mainSites = this.buildTowerSites(r, MAIN, 130, 110);
    const branchSites = this.buildTowerSites(r, BRANCH, 170, 140, PJ);
    this.mainSites = mainSites;
    this.buildWall(MAIN, mainSites);
    this.buildWall(BRANCH, branchSites);
    this.towers.forEach((t, k) => this.buildTower(t, k));

    // pines and scrub on the flanks near the camera's stretch (foreground depth)
    for (let k = 0; k < 260; k++) {
      const z = -150 + r() * 950, side = r() < 0.5 ? -1 : 1;
      const x = xw(z) + side * (28 + Math.pow(r(), 1.2) * 160);
      if (this.nearTower(z, 14)) continue;
      this.flora.add(r() < 0.55 ? 'pine' : 'broadleaf', x, hf.height(x, z), z, 4 + r() * 5, (r() - 0.5) * 2, k);
    }
    this.flora.colors = { leaf: [0.16, 0.24, 0.12], leaf2: [0.42, 0.28, 0.12], trunk: [0.26, 0.2, 0.14], flower: [0.8, 0.3, 0.15] };

    // walkers on the walkway: each paces a stretch (tiny faceless silhouettes)
    for (let k = 0; k < 16; k++) this.walkers.push([-60 + r() * 900, (r() - 0.5) * 3, r() * TAU, 0.55 + r() * 0.3]);

    // ---- the camera: rides the walkway forward (looking along the wall), then cranes up and out over the outer
    // flank and drifts back, still looking ahead along the wall (the reveal), and drops onto the walkway again
    // portrait: walk the walkway itself (the narrow view then holds the wall ahead, not the flank below it)
    this.side = byAspect(this.cam.aspect, -1.5, -11);
    const P: number[][] = [];
    const N = 64;
    for (let k = 0; k < N; k++) {
      const th = (TAU * k) / N;
      // forward along the walkway while sin(th) > 0, out over the flank and back while it is < 0 (no corners)
      const z = 200 - 230 * Math.cos(th);
      const q = Math.pow((1 - Math.sin(th)) / 2, 4);
      P.push([xw(z) + this.side - 75 * q, hw(z) + 12.5 + (this.side > -5 ? 5 : 0) * (1 - q) + 58 * q, z]);
    }
    this.path = new LoopPath(P);
  }

  private mainSites: number[][] = [];
  private nearTower(z: number, m: number, sites = this.mainSites) { for (const t of sites) if (Math.abs(t[0] - z) < t[1] + m) return true; return false; }

  /** Tower sites along a wall (local p and half size), added to the world list (z, x, y, yaw, half, roofed). */
  private buildTowerSites(r: () => number, w: WallDef, gap: number, jitter: number, start = w.p0 + 60): number[][] {
    const sites: number[][] = [];
    const add = (p: number, k: number) => {
      const yawL = Math.atan2((w.xo(p + 1) - w.xo(p - 1)) / 2, 1);
      const a = 6 + r() * 0.7;
      const P = w.T(w.xo(p), w.h(p), p);
      sites.push([p, a]);
      this.towers.push([P[2], P[0], P[1], yawL + w.yawOff, a, k % 2 === 1 ? 1 : 0]);
    };
    // the branch starts at its junction tower and runs both ways from it
    let k = 0;
    for (let p = start; p < w.p1 - 40; p += gap + r() * jitter) add(p, k++);
    if (start > w.p0 + 60) for (let p = start - gap - r() * jitter; p > w.p0 + 40; p -= gap + r() * jitter) add(p, k++);
    return sites;
  }

  private buildWall(w: WallDef, sites: number[][]) {
    const m = this.wall, T = w.T;
    const walk = walkway([0.78, 0.72, 0.6]);
    const outerPar = parapet([0.8, 0.74, 0.62], 1.95, true);
    const innerPar = parapet([0.76, 0.7, 0.6], 1.0, false);
    let s = 0;
    let z = w.p0;
    while (z < w.p1) {
      const step = w.lite ? 10 : z > 900 || z < -200 ? 9 : 4;
      const z1 = z + step;
      const c0 = w.xo(z), c1 = w.xo(z1), h0 = w.h(z), h1 = w.h(z1);
      const ds = Math.hypot(step, c1 - c0, h1 - h0);
      const s1 = s + ds;
      if (!this.nearTower((z + z1) / 2, -0.8, sites)) {
        const wi = HALF - PAR, ob = HALF + 0.35; // walkway half width; the batter makes the foot wider
        // walkway (between the parapets)
        m.quad(T(c0 - wi, h0, z), T(c0 + wi, h0, z), T(c1 + wi, h1, z1), T(c1 - wi, h1, z1), walk, 0, [0, s, 2 * wi, s, 2 * wi, s1]);
        // outer face from below the ground to the top of the crenellated parapet, inner face to the low parapet
        m.quad(T(c0 + ob, h0 - WALL_H, z), T(c1 + ob, h1 - WALL_H, z1), T(c1 + HALF, h1 + 1.95, z1), T(c0 + HALF, h0 + 1.95, z), outerPar.face, 0, [s, -WALL_H, s1, -WALL_H, s1, 1.95]);
        m.quad(T(c1 - ob, h1 - WALL_H, z1), T(c0 - ob, h0 - WALL_H, z), T(c0 - HALF, h0 + 1.0, z), T(c1 - HALF, h1 + 1.0, z1), innerPar.face, 0, [s1, -WALL_H, s, -WALL_H, s, 1.0]);
        if (!w.lite) {
          // parapet inner faces (seen from the walkway) and tops
          m.quad(T(c1 + wi, h1, z1), T(c0 + wi, h0, z), T(c0 + wi, h0 + 1.95, z), T(c1 + wi, h1 + 1.95, z1), outerPar.face, 0, [s1, 0, s, 0, s, 1.95]);
          m.quad(T(c0 + wi, h0 + 1.95, z), T(c0 + HALF, h0 + 1.95, z), T(c1 + HALF, h1 + 1.95, z1), T(c1 + wi, h1 + 1.95, z1), outerPar.top, 0, [0, s, PAR, s, PAR, s1]);
          m.quad(T(c0 - wi, h0, z), T(c1 - wi, h1, z1), T(c1 - wi, h1 + 1.0, z1), T(c0 - wi, h0 + 1.0, z), innerPar.face, 0, [s, 0, s1, 0, s1, 1.0]);
          m.quad(T(c0 - HALF, h0 + 1.0, z), T(c0 - wi, h0 + 1.0, z), T(c1 - wi, h1 + 1.0, z1), T(c1 - HALF, h1 + 1.0, z1), innerPar.top, 0, [0, s, PAR, s, PAR, s1]);
        }
      }
      s = s1; z = z1;
    }
  }

  private buildTower(t: number[], idx: number) {
    const m = this.wall;
    const [tz, tx, ty, yaw, a, roofed] = t;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (x: number, y: number, z: number) => [tx + x * c + z * sn, y, tz - x * sn + z * c];
    const base = ty - WALL_H - 2, top = ty + 8.5, par = top + 1.7;
    const stone = wallBrick([0.7, 0.64, 0.55], true);
    const upper = towerWall([0.78, 0.72, 0.62], 2 * a, this.glow, idx);
    const crown = parapet([0.8, 0.74, 0.64], 1.7, true);
    const corners = [[-a, -a], [a, -a], [a, a], [-a, a]];
    for (let k = 0; k < 4; k++) {
      const [x0, z0] = corners[k], [x1, z1] = corners[(k + 1) & 3];
      const w = 2 * a;
      // lower storey down to the rock (no openings), upper storey with doors (walkway faces) and windows
      m.quad(P(x0 * 1.04, base, z0 * 1.04), P(x1 * 1.04, base, z1 * 1.04), P(x1, ty, z1), P(x0, ty, z0), stone, 0, [0, 0, w, 0, w, ty - base]);
      const door = k === 0 || k === 2 ? 1 : 0;
      const mt = door ? upper.door : upper.win;
      m.quad(P(x0, ty, z0), P(x1, ty, z1), P(x1, top, z1), P(x0, top, z0), mt, 0, [0, 0, w, 0, w, top - ty]);
      // crenellated parapet round the roof platform, outside and inside faces
      m.quad(P(x0, top, z0), P(x1, top, z1), P(x1, par, z1), P(x0, par, z0), crown.face, 0, [k * w, 0, k * w + w, 0, k * w + w, 1.7]);
      const i0 = 0.92;
      m.quad(P(x1 * i0, top, z1 * i0), P(x0 * i0, top, z0 * i0), P(x0 * i0, par, z0 * i0), P(x1 * i0, par, z1 * i0), crown.face, 0, [k * w + w, 0, k * w, 0, k * w, 1.7]);
      m.quad(P(x0 * i0, par, z0 * i0), P(x0, par, z0), P(x1, par, z1), P(x1 * i0, par, z1 * i0), crown.top, 0, [k * w, 0, k * w, 0.5, k * w + w, 0.5]);
    }
    // the roof platform (brick paving)
    m.quad(P(-a, top, -a), P(a, top, -a), P(a, top, a), P(-a, top, a), mat([0.42, 0.38, 0.33], RAMP.brick, { wash: 0.1 }));
    if (roofed) {
      // a small tiled pavilion on the platform (Jinshanling)
      const pw = a * 0.9;
      const room = towerWall([0.54, 0.49, 0.42], pw * 2, this.glow, idx);
      const pc = [[-pw / 2, -pw / 2], [pw / 2, -pw / 2], [pw / 2, pw / 2], [-pw / 2, pw / 2]];
      for (let k = 0; k < 4; k++) {
        const [x0, z0] = pc[k], [x1, z1] = pc[(k + 1) & 3];
        m.quad(P(x0, top, z0), P(x1, top, z1), P(x1, top + 2.8, z1), P(x0, top + 2.8, z0), room.win, 0, [0, 1.4, pw, 1.4, pw, 4.2]);
      }
      hipRoof(m, { cx: tx, cz: tz, yaw, w: pw + 1.8, d: pw + 1.8, eaveY: top + 2.8, ridgeY: top + 5.4, ridge: pw * 0.4, tile: glazedTile(TILE_COLORS.grey, 0.45), upturn: 0.5, sweep: 1.6, nu: 3, nv: 3 }, 0.45);
    }
  }

  private towerOn(k: number, s: number) {
    // lanterns light up tower by tower along the wall at dusk (near ones first) and go out at dawn
    const tw = this.towers[k];
    const d = clamp01(Math.hypot(tw[0] - 150, tw[1]) / 2600);
    return smooth(0.44 + d * 0.1, 0.5 + d * 0.1, s) * (1 - smooth(0.96, 0.995, s));
  }

  render(t: number, g: Grid) { this.draw(t, g); clampWash(g); }

  private draw(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    // the high reveal over the flank falls in the golden part of the loop, the walk along the walkway at dusk and night
    this.path.at(ph + 0.5, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    // look ahead along the wall, a little up the line; the aim wanders across and up/down
    const az = ez + 240 + 40 * sway(tt, L, 1, 3);
    const tx = xw(az) + 26 * sway(tt, L, 2, 3, 0.7), ty = hw(az) + 4 + 0.5 * Math.max(0, ey - hw(ez) - 12) + 10 * sway(tt, L, 3, 5, 1.3);
    cam.lookAt(ex, ey, ez, tx, ty, az);
    this.lights.clear();
    // tower lanterns and lit windows
    for (let k = 0; k < this.towers.length; k++) {
      const tw = this.towers[k];
      const on = this.towerOn(k, ph) * s.lights;
      const c = Math.cos(tw[3]), sn = Math.sin(tw[3]);
      for (const side of [-1, 1]) {
        const lz = side * (tw[4] + 0.7);
        const lx = tw[1] + 1.6 * c + lz * sn, lzz = tw[0] - 1.6 * sn + lz * c;
        const sw = 0.07 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k + side);
        lantern(cv, cam, s, this.lights, lx, tw[2] + 4.2, lzz, 0.75, on, [1, 0.26, 0.1], sw, k * 2 + (side > 0 ? 1 : 0));
      }
      if (on > 0.05) this.lights.add(tw[1], tw[2] + 3, tw[0], 0.9 * on, 0.5 * on, 0.2 * on, 16);
      this.flag(tw, k, tt, s.key, s.amb);
    }
    for (let k = 0; k < this.towers.length; k++) this.glow.on[k] = this.towerOn(k, ph);
    this.wall.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 700, 0.9);
    // walkers pacing the walkway
    for (let k = 0; k < this.walkers.length; k++) {
      const w = this.walkers[k];
      const z = w[0] + 22 * Math.sin((TAU * tt) / L + w[2]);
      const pose = fract((tt * 34) / L + w[2]);
      const col = s.lights > 0.5 ? [0.3, 0.3, 0.38] : [0.22, 0.18, 0.15];
      figure(cv, cam, s, xw(z) + w[1], hw(z), z, 1.7 * w[3] + 0.6, col, pose);
    }
    drawTerrain(cv, cam, this.hf, s, { gain: 0.72 * (1 - 0.22 * s.night), far: 3400, grow: 0.016, wave: [0.22, 3, 500, L], tt });
    const fogO = { density: 0.75, height: 600, base: 150, mist: 0.6, mistLo: 180, mistHi: 380, mistScale: 300, mistDrift: 1, thin: 1.2 };
    this.sky.draw(cv, cam, s, tt);
    // birds wheeling over the valley on the outer side
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.07, 0.06, 0.06];
    flock(cv, cam, tt, L, cv.cols > 300 ? 14 : 9, xw(ez + 300) + 180 + 120 * Math.sin(fa), hw(ez + 300) + 40 + 15 * Math.sin(fa * 1.5), ez + 300 + 80 * Math.cos(fa), 30, bc, 4);
    atmosphere(cv, cam, s, tt, L, fogO);
    // unlit slopes keep only their wash (true dark negative space at night instead of a field of dim dots)
    const gl = g.glyph, ink = g.ink, tag = cv.tag;
    for (let i = 0; i < gl.length; i++) if (tag[i] === 2 && gl[i]) { const j = i * 3; if (ink[j] + ink[j + 1] + ink[j + 2] < 0.24) gl[i] = 0; }
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.27 + 0.05, s.rim[2] * 0.25 + 0.06], 1, 1.25, 2, [6]);
  }

  /** A small red flag on a pole at a corner of the tower top, waving. */
  private flag(tw: number[], k: number, tt: number, key: number[], amb: number[]) {
    const cv = this.cv, cam = this.cam;
    const c = Math.cos(tw[3]), sn = Math.sin(tw[3]);
    const lx = tw[4] * 0.85, lz = -tw[4] * 0.85;
    const x = tw[1] + lx * c + lz * sn, z = tw[0] - lx * sn + lz * c;
    const y0 = tw[2] + 8.5 + 1.7, y1 = y0 + 5;
    if (!cam.project(x, y1, z) || cam.sd > 1400) return;
    const lk = 0.5 + 0.6 * (key[0] * 0.5 + amb[0] * 2);
    stroke(cv, cam, x, y0, z, x, y1, z, 0.3 * lk, 0.28 * lk, 0.25 * lk);
    const R = 0.85 * lk, G = 0.16 * lk, B = 0.08 * lk;
    for (let j = 0; j < 5; j++) {
      const q = j / 4;
      const w0 = Math.sin((TAU * (9 + (k % 4)) * tt) / L - q * 4 + k) * 0.35 * q;
      const fx = x + q * 2.6, fz = z + w0;
      stroke(cv, cam, fx, y1, fz, fx, y1 - 1.5 + w0 * 0.3, fz, R, G, B);
    }
  }
}

// ---- materials ----------------------------------------------------------------------------------------------
const fr = (x: number) => x - Math.floor(x);
/** Grey brick in courses with a granite footing (big blocks) near the bottom; object-anchored everywhere. */
function wallBrick(al: number[], tower = false): Material {
  return mat(al, RAMP.brick, {
    wash: 0.14, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      const course = 0.45, block = 1.1;
      if (f.cpm * course * 1.5 < 1.1) { if (ihash(Math.floor(f.u * f.cpm), Math.floor(f.v * f.cpm * 1.5), 5) < 0.3) f.glyph = f.vGlyph; return; }
      const row = Math.floor(f.v / course);
      if (fr(f.v / course) < 0.2) f.glyph = GL.under;
      else if (fr(f.u / block + (row & 1) * 0.5) < 0.1) f.glyph = f.vGlyph;
      void tower;
    },
  });
}
/** The walkway: brick paving, steps where the walk climbs (the face tilts), a worn middle. */
function walkway(al: number[]): Material {
  return mat(al, RAMP.marble, {
    wash: 0.12, dither: 1,
    shade: (f) => {
      grain(f, RAMP.marble);
      const steep = f.ny < 0.975;
      const p = steep ? 0.38 : 0.6;
      if (f.cpm * p * 1.5 < 1.2) return;
      const a = fr(f.v / p);
      if (a < (steep ? 0.3 : 0.12)) { f.glyph = steep ? GL.under : GL.dash; if (steep) { f.oR *= 1.15; f.oG *= 1.12; f.oB *= 1.08; } }
      else if (steep && a > 0.75) { f.oR *= 0.6; f.oG *= 0.6; f.oB *= 0.62; f.glyph = GL.dot; }
    },
  });
}
/** A parapet: brick faces with crenels cut out of the top (outer side) and the coping on top. */
function parapet(al: number[], h: number, crenel: boolean): { face: Material; top: Material } {
  const per = 2.3, gap = 0.62, cut = h - 0.75;
  const isGap = (u: number) => fr(u / per) > 1 - gap / per;
  const face = mat(al, RAMP.brick, {
    wash: 0.14, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      if (crenel && f.v > cut) {
        if (per * f.cpm >= 1.8) { if (isGap(f.u)) { f.discard = true; return; } }
        else if ((Math.floor(f.u * f.cpm) & 1) === 0) f.glyph = GL.pipe;
      }
      // square loopholes under each merlon (outer parapet only)
      if (crenel && f.v > 0.55 && f.v < 0.95 && per * f.cpm >= 4 && Math.abs(fr(f.u / per) - 0.35) < 0.06) { f.glyph = GL.hash; f.oR *= 0.25; f.oG *= 0.25; f.oB *= 0.25; return; }
      if (f.cpm * 0.45 * 1.5 >= 1.1) {
        const row = Math.floor(f.v / 0.45);
        if (fr(f.v / 0.45) < 0.2) f.glyph = GL.under; else if (fr(f.u / 1.1 + (row & 1) * 0.5) < 0.1) f.glyph = f.vGlyph;
      }
    },
  });
  const top = mat([al[0] * 1.1, al[1] * 1.1, al[2] * 1.1], RAMP.stone, {
    wash: 0.16,
    shade: (f) => { if (crenel && per * f.cpm >= 1.8 && isGap(f.v)) { f.discard = true; return; } f.glyph = fr(f.v / 0.9) < 0.5 ? GL.eq : f.vGlyph; },
  });
  return { face, top };
}
/** Window light handed over from render (which towers are lit, and how much). */
type Glow = { on: number[]; towers: number[][] };
/** Upper storey of a tower: brick with three arched windows a side, or an arched door in the middle on the faces
 * the walkway passes through. At night the openings glow with lamplight (tower by tower). */
function towerWall(al: number[], w: number, winGlow: Glow, idx: number): { win: Material; door: Material } {
  const mk = (door: boolean) => mat(al, RAMP.brick, {
    wash: 0.14, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      const k = Math.min(2, Math.max(0, Math.floor(f.u / (w / 3))));
      const cu = (k + 0.5) * (w / 3);
      const isDoor = door && k === 1;
      const hw2 = isDoor ? 1.05 : 0.6, v0 = isDoor ? 0 : 2.1, v1 = isDoor ? 2.4 : 3.6;
      const du = f.u - cu;
      const inside = Math.abs(du) < hw2 && f.v > v0 && (f.v < v1 || du * du + (f.v - v1) * (f.v - v1) * 2.2 < hw2 * hw2);
      // tower index from the world position (nearest site), for the lamplight
      const on = f.lights > 0.05 ? (winGlow.on[idx] ?? 0) * f.lights : 0;
      const fl = 0.8 + 0.2 * Math.sin((TAU * 13 * f.tt) / f.L + cu * 3 + f.face);
      if (hw2 * 2 * f.cpm < 1.4) {
        // too small to draw the arch: a lit slit where the opening is
        if (Math.abs(du) < hw2 && f.v > v0 && f.v < v1 + hw2 * 0.6) {
          if (on > 0.1) { f.glyph = GL.colon; f.oR = Math.min(1, 1.0 * on * fl); f.oG = Math.min(1, 0.55 * on * fl); f.oB = 0.2 * on; f.wash = 0.5; }
          else { f.oR *= 0.35; f.oG *= 0.35; f.oB *= 0.35; }
        }
        return;
      }
      if (inside) {
        if (on > 0.1) { f.glyph = fr(f.v * 1.3) < 0.5 ? GL.hash : GL.eq; f.oR = Math.min(1, 1.0 * on * fl); f.oG = Math.min(1, 0.58 * on * fl); f.oB = 0.22 * on; f.wash = 0.55; }
        else { f.glyph = GL.colon; f.oR *= 0.18; f.oG *= 0.18; f.oB *= 0.2; f.wash = 0.02; }
        return;
      }
      // the arch ring of bricks around each opening
      const ring = Math.abs(du) < hw2 + 0.3 && f.v > v1 - 0.1 && du * du + (f.v - v1) * (f.v - v1) * 2.2 < (hw2 + 0.3) * (hw2 + 0.3);
      if (ring) { f.glyph = Math.abs(du) < 0.25 ? GL.caret : du < 0 ? GL.slash : GL.back; return; }
      if (f.cpm * 0.45 * 1.5 >= 1.1) {
        const row = Math.floor(f.v / 0.45);
        if (fr(f.v / 0.45) < 0.2) f.glyph = GL.under; else if (fr(f.u / 1.1 + (row & 1) * 0.5) < 0.1) f.glyph = f.vGlyph;
      }
    },
  });
  return { win: mk(false), door: mk(true) };
}


export const scene: SceneDef = { id: 'china-great-wall', name: 'Great Wall', create: (o: SceneOptions) => new GreatWall(o) };
