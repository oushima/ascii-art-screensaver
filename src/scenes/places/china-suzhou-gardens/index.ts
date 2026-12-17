// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Classical Gardens of Suzhou, UNESCO 1997; the central part of the Humble
// Administrator's Garden after Wikipedia "Humble Administrator's Garden" and "Classical Gardens of Suzhou"):
// - The garden is built round a pond (the central part is mostly water) with islands, the main hall (Hall of
//   Distant Fragrance) on its south side looking north over lotus; a hexagonal pavilion with flying eaves stands
//   in the water, another pavilion sits on a rockery island; the Small Flying Rainbow is a covered corridor
//   bridge, the only arched one in a Suzhou garden; low zigzag stone bridges cross the shallow arms.
// - Whitewashed walls capped with dark grey tiles divide it into courtyards; round moon gates and lattice "leaky
//   windows" frame the next view; Taihu stones (grey, holed, vertical limestone) form the rockeries; bamboo
//   throws its shadow on white walls; pines on the rocks, willows at the water, lotus and koi in the pond.
// - Roofs are grey tile with strongly upturned (flying) corners; timber is dark brown, not imperial red.
// - Light: grey ink-wash morning with a passing shower (rings on the pond), soft gold, dusk, a moonlit night
//   with warm lattice windows. The camera glides out through one moon gate and back through the other.
// - Scale is real (pond about 60 x 45 m, walls 4.5 m, moon gates 3.4 m across); the borrowed view of the
//   North Temple Pagoda is left out so that the scene cannot be mistaken for a lake with a pagoda.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { Lights, Material, Mesh, cylinder, extrude, mat } from '../kit/mesh.js';
import { gableRoof, glazedTile, hall, lattice, moonGateWall, paving, polyRoofRing, timber, whitewash, TILE_COLORS } from '../kit/arch.js';
import { flock, lantern, precip } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, noise, rng, smooth } from '../kit/core.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.56, far: 0.48, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
// x east, z north, y up; metres. The camera's wall runs along z = 0 with two moon gates; the pond lies north.
const GATES = [-6, 6], WALL_H = 4.5, GATE_R = 1.7, GATE_Y = 2.05;
const ISLAND = [6, 31], ROCK = [25, 40], HALL = [0, 60];
/** Pond outline: inside when < 0 (a lobed shape with arms to the left and right). */
const pond = (x: number, z: number) => {
  const dx = (x - 2) / 38, dz = (z - 31) / 24;
  let q = dx * dx + dz * dz - 1;
  q = Math.min(q, ((x + 27) / 11) ** 2 + ((z - 22) / 9) ** 2 - 1); // the left arm under the covered bridge
  q += 0.12 * Math.sin(x / 4.3) * Math.cos(z / 3.7);
  return q;
};

const INK = { ...MOODS.mist, zenith: [0.05, 0.055, 0.06], horizon: [0.16, 0.17, 0.17], fogDensity: 0.006, key: [0.5, 0.53, 0.52], amb: [0.3, 0.33, 0.33], exposure: 1.05 };
const NIGHT = { ...MOODS.night, key: [0.38, 0.44, 0.62], amb: [0.07, 0.08, 0.12], exposure: 1.4, fogDensity: 0.003, fog: [0.05, 0.06, 0.1] };

class SuzhouGardens implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: INK },
    { at: 0.18, mood: { ...MOODS.morning, fogDensity: 0.004, exposure: 0.95 } },
    { at: 0.32, mood: { ...MOODS.golden, fogDensity: 0.003 } },
    { at: 0.45, mood: { ...MOODS.dusk, fogDensity: 0.003 } },
    { at: 0.56, mood: { ...MOODS.blue, fogDensity: 0.003, key: [0.36, 0.42, 0.6], exposure: 1.3 } },
    { at: 0.66, mood: NIGHT },
    { at: 0.84, mood: NIGHT },
    { at: 0.93, mood: { ...MOODS.dawn, fogDensity: 0.005 } },
  ], L, 250, 20, 38);
  private sky: Sky;
  private hf: Heightfield;
  private water = new Water({ level: 0, body: [0.05, 0.1, 0.08], ripple: 0.3, scale: 3, streak: 0.5, reflect: 0.9, glitter: 0.4 });
  private flora = new Flora();
  private lotus = new Flora();
  private walls = new Mesh();
  private build = new Mesh();
  private rocks = new Mesh();
  private rings = makeRings(64);
  private lights = new Lights(24);
  private path: LoopPath;
  private p = new Float64Array(6);
  private koi: number[][] = [];
  private lanterns: number[][] = [];
  private back: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 40, minHFov: 58, minVFov: 30 });
    this.back = byAspect(this.cam.aspect, 0.35, 1);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 500, scale: 300, cover: 0.45, drift: 1, gain: 0.6 }], moonSize: 2.4 });
    const r = rng(o.seed * 29 + 11);

    // ---- ground: paved banks a little above the pond, low mounds for the rockeries, the pond bed
    const hf = new Heightfield(256, 1, -128, -64);
    this.hf = hf;
    hf.each((x, z) => {
      const q = pond(x, z);
      if (z > 4 && q < 0) return -1.2;
      let h = 0.5;
      // a mound under the rockery island and one behind the pond on the left
      const m1 = Math.hypot(x - ROCK[0], z - ROCK[1]) / 9, m2 = Math.hypot(x + 30, z - 48) / 12;
      h = Math.max(h, 0.5 + 3.5 * Math.max(0, 1 - m1 * m1), 0.5 + 4 * Math.max(0, 1 - m2 * m2));
      const mi = Math.hypot(x - ISLAND[0], z - ISLAND[1]) / 5;
      if (mi < 1) h = Math.max(h, 0.45);
      return h;
    });
    hf.paint([
      { ...TERRAIN_MATS.rock, albedo: [0.4, 0.4, 0.38] },
      { ...TERRAIN_MATS.grass, albedo: [0.18, 0.3, 0.16] },
      { ...TERRAIN_MATS.earth, albedo: [0.34, 0.33, 0.31] },
    ], (x, z, h, slope) => (h > 1.2 ? (slope > 0.5 ? 0 : 1) : Math.hypot(x - ISLAND[0], z - ISLAND[1]) < 6 ? 1 : 2), 0.2);

    // ---- the walls: the camera's wall with two moon gates and leaky windows, the garden's boundary walls
    const W = this.walls;
    W.tag = 4; W.loop = L; W.shimmer = 22; W.wave = [0.16, 3, 25, L];
    const white = { ...whitewash([0.9, 0.9, 0.86]), emit: [0.07, 0.07, 0.075], wash: 0.42 };
    // whitewash reads as a soft lit field (the wash) with sparse letters: about a third of its cells stay blank,
    // keyed to the wall's own surface so the pattern moves with it
    const sparse = (f: { u: number; v: number; cpm: number; glyph: number; tt: number }) => {
      const k = Math.max(0.6, f.cpm * 0.8);
      const iu = Math.floor(f.u * k), iv = Math.floor(f.v * k * 1.5);
      if (ihash(iu, iv, 31 + (Math.floor((f.tt * 9) / L + ihash(iu, iv, 5)) % 9)) < 0.34) f.glyph = 0;
    };
    const plain: Material = { ...white, shade: (f) => { if (ihash(Math.floor(f.u * 1.3), Math.floor(f.v * 1.1), 7) < 0.06) f.glyph = GL.colon; sparse(f); } };
    const coping = glazedTile(TILE_COLORS.black, 0.35);
    const leak = lattice([0.50, 0.52, 0.48], [0.8, 0.87, 0.66], 0.22);
    const gate0 = moonGateWall([0.9, 0.9, 0.86], GATE_R, 2, GATE_Y);
    // the kit draws the gate's rim as a band of O letters: close up that band is many cells wide, so it becomes a
    // soft shaded ring instead
    const gate: Material = { ...gate0, emit: [0.116, 0.126, 0.129], wash: 0.45, shade: (f, cv) => { gate0.shade!(f, cv); if (f.discard) return; if (f.glyph === GL.O && f.cpm > 2.2) f.glyph = f.cpm > 5 ? GL.colon : GL.o; else if (f.glyph !== GL.O) sparse(f); } };
    const reveal = mat([0.55, 0.55, 0.52], RAMP.marble, { twoSided: true, wash: 0.15, emit: [0.04, 0.046, 0.048] });
    const z0 = 0, th = 0.25;
    W.box(-41, 0, z0, 10, WALL_H, th * 2, plain, 0, null); W.box(41, 0, z0, 10, WALL_H, th * 2, plain, 0, null);
    for (let x = -36, idx = 0; x < 36; x += 4, idx++) {
      const firstFace = W.nFaces;
      const xc = x + 2;
      const isGate = GATES.some((g) => Math.abs(g - xc) < 0.1);
      const m = isGate ? gate : plain;
      W.quad([x, 0, z0 - th], [x + 4, 0, z0 - th], [x + 4, WALL_H, z0 - th], [x, WALL_H, z0 - th], m);
      W.quad([x + 4, 0, z0 + th], [x, 0, z0 + th], [x, WALL_H, z0 + th], [x + 4, WALL_H, z0 + th], m);
      if (isGate) {
        // the stone reveal round the opening
        for (let k = 0; k < 14; k++) {
          const a0 = (TAU * k) / 14, a1 = (TAU * (k + 1)) / 14;
          const p0 = [xc + Math.cos(a0) * GATE_R, GATE_Y + Math.sin(a0) * GATE_R], p1 = [xc + Math.cos(a1) * GATE_R, GATE_Y + Math.sin(a1) * GATE_R];
          if (p0[1] < 0.02 && p1[1] < 0.02) continue;
          W.quad([p0[0], Math.max(0, p0[1]), z0 - th], [p1[0], Math.max(0, p1[1]), z0 - th], [p1[0], Math.max(0, p1[1]), z0 + th], [p0[0], Math.max(0, p0[1]), z0 + th], reveal);
        }
        W.tagFacesFrom(firstFace, 10);
      } else if (idx % 2 === 0) {
        // a leaky window in every other panel, both faces
        for (const s of [-1, 1]) {
          const zz = z0 + s * (th + 0.02);
          if (s < 0) W.quad([xc - 0.7, 1.5, zz], [xc + 0.7, 1.5, zz], [xc + 0.7, 2.9, zz], [xc - 0.7, 2.9, zz], leak);
          else W.quad([xc + 0.7, 1.5, zz], [xc - 0.7, 1.5, zz], [xc - 0.7, 2.9, zz], [xc + 0.7, 2.9, zz], leak);
        }
      }
    }
    gableRoof(W, 0, z0, 0, 92, 0.9, WALL_H, WALL_H + 0.5, coping, null, 0.2, 1.2, 0.25);
    // boundary walls left, right and far
    const bound = (x0: number, za: number, x1: number, zb: number) => {
      const dx = x1 - x0, dz = zb - za, l = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx);
      W.box((x0 + x1) / 2, 0, (za + zb) / 2, l, WALL_H, 0.4, plain, yaw, null);
      gableRoof(W, (x0 + x1) / 2, (za + zb) / 2, yaw, l, 0.9, WALL_H, WALL_H + 0.5, coping, null, 0.2, 1.2, 0.25);
    };
    bound(-46, 2, -46, 78); bound(46, 78, 46, 2); bound(-46, 78, 46, 78); bound(-34, -14, 34, -14);
    bound(-34, -14, -34, 0); bound(34, 0, 34, -14);
    // brick paving in the courtyard and along the near bank (a pattern that moves under the camera)
    const pave0 = paving([0.4, 0.39, 0.36], 0.9);
    // close up, the bricks get a grain of small marks keyed to the ground (so the ground never holds a letter)
    const pave: Material = { ...pave0, shade: (f, cv) => { pave0.shade!(f, cv); if (f.cpm > 6 && f.glyph !== GL.slash && f.glyph !== GL.back) { const h = ihash(Math.floor(f.u * 7), Math.floor(f.v * 7), 3); f.glyph = h < 0.3 ? GL.dot : h < 0.55 ? GL.comma : h < 0.75 ? GL.colon : 0; } } };
    W.quad([-34, 0.52, -14], [34, 0.52, -14], [34, 0.52, -0.3], [-34, 0.52, -0.3], pave, 2);
    W.quad([-46, 0.52, 0.3], [46, 0.52, 0.3], [46, 0.52, 5], [-46, 0.52, 5], pave, 2);

    // ---- buildings: the hall on the far bank, the hexagonal pavilion on the island, a pavilion on the rockery,
    // the covered bridge, the zigzag bridge, a covered corridor along the right wall
    const B = this.build;
    B.tag = 5; B.loop = L; B.shimmer = 18; B.wave = [0.14, 3, 30, L];
    const tile = glazedTile(TILE_COLORS.grey, 0.32);
    const ridge = mat([0.2, 0.21, 0.22], RAMP.tile, { wash: 0.1, shade: (f) => { const a = fract(f.u / 0.6); f.glyph = a < 0.4 ? GL.eq : f.uGlyph; } });
    const wood = timber([0.3, 0.17, 0.1]);
    const winM = lattice([0.36, 0.22, 0.12], [1, 0.72, 0.36], 0.25);
    hall(B, { cx: HALL[0], cz: HALL[1], y0: 0.9, yaw: 0, bays: 5, bayW: 4, depth: 11, colH: 4.2, roof: 'hipGable', roofH: 3.8, overhang: 1.6, tile, ridgeMat: ridge, wall: winM, column: wood, door: winM, bracket: wood, doors: 5, upturn: 1.3, sweep: 1.5, porch: 1.4 });
    B.box(HALL[0], 0, HALL[1], 24, 0.9, 14, mat([0.5, 0.5, 0.48], RAMP.stone, { wash: 0.1 }));
    this.hexPavilion(B, ISLAND[0], ISLAND[1], 0.5, 2.6, 3.2, tile, wood);
    this.hexPavilion(B, ROCK[0], ROCK[1], hf.height(ROCK[0], ROCK[1]) - 0.2, 2.2, 2.9, tile, wood);
    this.coveredBridge(B, -25, 12, -25, 31, tile, wood);
    this.zigzag(B);
    // corridor along the right boundary wall
    for (let z = 6; z < 76; z += 3.5) B.box(43, 0.5, z, 0.25, 2.8, 0.25, wood, 0, null);
    gableRoof(B, 43.5, 41, Math.PI / 2, 72, 3.4, 3.3, 4.3, tile, null, 0.3, 1.2, 0.2);
    this.lanterns.push([GATES[0] - 2.6, 3.3, -0.7], [GATES[0] + 2.6, 3.3, -0.7], [GATES[1] - 2.6, 3.3, -0.7], [GATES[1] + 2.6, 3.3, -0.7], [HALL[0] - 6, 4.6, HALL[1] - 6.8], [HALL[0] + 6, 4.6, HALL[1] - 6.8], [ISLAND[0], 3, ISLAND[1] - 2.2], [43, 3.1, 30], [43, 3.1, 60]);

    // ---- Taihu stones: tall holed grey rocks in clusters (rockery by the island, at the foot of the wall)
    const R = this.rocks;
    R.tag = 7; R.loop = L; R.shimmer = 14;
    const stone: Material = mat([0.5, 0.5, 0.48], RAMP.rock, {
      wash: 0.1, dither: 1,
      shade: (f) => {
        // eroded holes: dark rounded pits keyed to the stone's own surface
        const n = noise(f.u * 0.9 + f.seed, f.v * 0.75 + f.x * 0.13);
        if (n > 0.72) { f.glyph = n > 0.8 ? GL.O : GL.o; f.oR *= 0.25; f.oG *= 0.25; f.oB *= 0.27; }
        else if (n > 0.66) { f.glyph = GL.lpar; f.oR *= 0.6; f.oG *= 0.6; f.oB *= 0.6; }
      },
    });
    const rockAt = (x: number, z: number, h: number, w: number, seed: number) => {
      const y0 = hf.height(x, z) - 0.3;
      const plan = (k: number, out: number[]) => { const a = (TAU * k) / 9; const rr = w * (0.75 + 0.5 * ihash(k, seed)); out[0] = Math.sin(a) * rr; out[1] = Math.cos(a) * rr * 0.8; };
      const ys = [y0, y0 + h * 0.25, y0 + h * 0.5, y0 + h * 0.75, y0 + h];
      extrude(R, x, z, 9, plan, ys, (y) => { const q = (y - y0) / h; return 0.85 - 0.35 * Math.sin(Math.PI * q * 0.9) + 0.35 * q; }, (y) => (y - y0) * 0.25 + seed, stone);
      // a cap
      for (let k = 0; k < 9; k++) {
        const p = [0, 0], q = [0, 0];
        plan(k, p); plan((k + 1) % 9, q);
        const s = 0.85 - 0.35 * Math.sin(Math.PI * 0.9) + 0.35, a = h * 0.25 + seed, c = Math.cos(a), sn = Math.sin(a);
        const P = (u: number[]) => [x + (u[0] * c + u[1] * sn) * s, y0 + h, z + (-u[0] * sn + u[1] * c) * s];
        R.quad(P(q), P(p), [x, y0 + h + 0.15, z], null, stone);
      }
    };
    let seed = 1;
    for (const [cx, cz, n, hh] of [[ROCK[0] - 6, ROCK[1] - 5, 6, 3.4], [-30, 44, 7, 4], [-14, 6, 3, 2.6], [17, 7, 3, 2.4], [ISLAND[0] - 4, ISLAND[1] + 3, 2, 2]]) {
      for (let k = 0; k < n; k++) {
        const x = cx + (r() - 0.5) * 9, z = cz + (r() - 0.5) * 6;
        if (z > 4 && pond(x, z) < 0.05 && Math.hypot(x - ISLAND[0], z - ISLAND[1]) > 6) continue;
        rockAt(x, z, hh * (0.55 + 0.6 * r()), 0.6 + r() * 0.7, seed++);
      }
    }

    // ---- plants: bamboo against the walls (courtyard and pond side), pines on the rocks, willows at the water,
    // broad trees behind the far wall, lotus in the pond
    for (let k = 0; k < 18; k++) {
      const x = -32 + r() * 64;
      if (GATES.some((g) => Math.abs(g - x) < 3)) continue;
      this.flora.add('bamboo', x, 0, -1.2 - r() * 1.5, 5 + r() * 3, (r() - 0.5) * 1.2, 100 + k);
    }
    for (let k = 0; k < 8; k++) this.flora.add('bamboo', -44 + r() * 3, 0.5, 50 + r() * 25, 6 + r() * 3, 0.8, 200 + k);
    for (const [x, z] of [[ROCK[0] - 3, ROCK[1] + 3], [-30, 48], [-36, 42], [ROCK[0] + 5, ROCK[1] - 2]]) this.flora.add('pine', x, hf.height(x, z), z, 6 + r() * 3, (r() - 0.5) * 3, Math.floor(r() * 99));
    for (const [x, z] of [[-14, 10], [36, 20], [-12, 52], [20, 55], [-38, 24]]) this.flora.add('willow', x, 0.5, z, 7 + r() * 2, 0, Math.floor(r() * 99));
    for (let k = 0; k < 14; k++) this.flora.add('broadleaf', -60 + r() * 120, 0, 84 + r() * 25, 14 + r() * 8, 0, 300 + k);
    this.flora.colors = { leaf: [0.16, 0.32, 0.18], leaf2: [0.3, 0.44, 0.22], trunk: [0.24, 0.2, 0.16], flower: [1, 0.6, 0.7] };
    for (let k = 0; k < 110; k++) {
      const x = -30 + r() * 60, z = 36 + r() * 16;
      if (pond(x, z) > -0.15 || Math.hypot(x - ISLAND[0], z - ISLAND[1]) < 7) continue;
      this.lotus.add('lotus', x, 0, z, 1.1 + r() * 0.7, 0, Math.floor(r() * 3000));
    }
    this.lotus.colors = { leaf: [0.16, 0.34, 0.2], leaf2: [0.28, 0.46, 0.24], trunk: [0.2, 0.2, 0.1], flower: [1, 0.62, 0.72] };
    this.lotus.windK = 0.3;
    // koi: each on its own closed swim (centre, radii, laps per loop, colour)
    for (let k = 0; k < 14; k++) this.koi.push([-12 + r() * 30, 12 + r() * 20, 3 + r() * 6, 2 + r() * 4, (1 + Math.floor(r() * 3)) * (r() < 0.5 ? -1 : 1), r() * TAU, r() < 0.7 ? 0 : 1]);

    // ---- camera: out through the left moon gate, a curve along the pond's edge, back in through the right one
    this.path = new LoopPath([
      [-7, 1.76, -7.5], [-6.3, 1.9, -6.2], [-5.4, 2.03, -6.4], [-5.2, 1.85, -7.8], [-6.1, 1.67, -8.4],
    ]);
  }

  private hexPavilion(m: Mesh, cx: number, cz: number, y0: number, rad: number, h: number, tile: Material, wood: Material) {
    for (let k = 0; k < 6; k++) {
      const a = (TAU * k) / 6 + TAU / 12;
      m.box(cx + Math.sin(a) * rad, y0, cz + Math.cos(a) * rad, 0.22, h, 0.22, wood, a, null);
    }
    // a low bench rail between the posts (the "goose-neck" seat)
    cylinder(m, cx, cz, y0 + 0.45, y0 + 0.75, rad, rad, 6, wood, null);
    // the roof: six slopes rising to a point, flying corners
    polyRoofRing(m, cx, cz, rad * 1.75, 0.05, y0 + h, y0 + h + rad * 1.35, 6, tile, rad * 0.55, 1.7);
    polyRoofRing(m, cx, cz, rad * 1.75, rad * 1.1, y0 + h - 0.15, y0 + h + 0.1, 6, tile, rad * 0.55, 1);
    cylinder(m, cx, cz, y0 + h + rad * 1.3, y0 + h + rad * 1.3 + 0.8, 0.14, 0.02, 6, mat([0.3, 0.3, 0.3], RAMP.metal), null);
  }

  private coveredBridge(m: Mesh, x0: number, z0: number, x1: number, z1: number, tile: Material, wood: Material) {
    const n = 8, len = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(x1 - x0, z1 - z0);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const deckM = mat([0.42, 0.41, 0.38], RAMP.stone, { wash: 0.08 });
    for (let i = 0; i < n; i++) {
      const f0 = i / n, f1 = (i + 1) / n;
      const y = (f: number) => 0.6 + 1.1 * Math.sin(Math.PI * f);
      const P = (f: number, lx: number, yy: number) => [x0 + (x1 - x0) * f + lx * c, yy, z0 + (z1 - z0) * f - lx * s];
      m.quad(P(f0, 1.2, y(f0)), P(f0, -1.2, y(f0)), P(f1, -1.2, y(f1)), P(f1, 1.2, y(f1)), deckM);
      m.quad(P(f0, -1.2, y(f0) - 0.35), P(f0, 1.2, y(f0) - 0.35), P(f1, 1.2, y(f1) - 0.35), P(f1, -1.2, y(f1) - 0.35), deckM);
      for (const lx of [-1.15, 1.15]) {
        const p = P(f0, lx, y(f0));
        m.box(p[0], y(f0), p[2], 0.16, 2.4, 0.16, wood, yaw, null);
        // the side rail
        m.quad(P(f0, lx, y(f0) + 0.2), P(f1, lx, y(f1) + 0.2), P(f1, lx, y(f1) + 0.75), P(f0, lx, y(f0) + 0.75), { ...wood, twoSided: true });
      }
      const fm = (f0 + f1) / 2, pm = P(fm, 0, 0);
      gableRoof(m, pm[0], pm[2], yaw + Math.PI / 2, len / n + 0.05, 3.1, y(fm) + 2.4, y(fm) + 3.1, tile, null, 0.05, 1.2, 0);
    }
  }

  private zigzag(m: Mesh) {
    const slab = mat([0.56, 0.55, 0.5], RAMP.stone, { wash: 0.12, shade: (f) => { if (fract(f.u / 1.6) < 0.08) f.glyph = f.vGlyph; } });
    const post = mat([0.5, 0.49, 0.45], RAMP.stone, { wash: 0.08 });
    // from the near bank to the island in five legs that turn left and right
    const pts = [[-6, 4.5], [-4, 10], [-7, 14], [-2, 18], [1, 23], [ISLAND[0] + 2, ISLAND[1] - 4]];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const l = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax);
      m.box((ax + bx) / 2, 0.35, (az + bz) / 2, l + 0.6, 0.22, 1.5, slab, yaw);
      const n = Math.max(2, Math.round(l / 2));
      for (let k = 0; k <= n; k++) for (const side of [-0.7, 0.7]) {
        const f = k / n, nx = -(bz - az) / l, nz = (bx - ax) / l;
        m.box(ax + (bx - ax) * f + nx * side, 0.57, az + (bz - az) * f + nz * side, 0.14, 0.55, 0.14, post, yaw, null);
      }
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    this.path.at(ph, this.p);
    // portrait: stand further back behind the gate so the round frame and the pavilion fit the narrow view
    const ez = Math.max(-13, this.p[2] - (1 - this.back) * 1.5);
    cam.lookAt(this.p[0], this.p[1], ez, GATES[0] + 0.55 * sway(tt, L, 1, 2), GATE_Y + 0.3 * sway(tt, L, 2, 3, 1), 0);
    const night = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    for (let k = 0; k < this.lanterns.length; k++) {
      const q = this.lanterns[k];
      // pale paper lanterns (restrained, unlike the red lantern night of the Shanghai bazaar gardens)
      lantern(cv, cam, s, this.lights, q[0], q[1], q[2], 0.45, night, [1, 0.8, 0.55], 0.04 * Math.sin((TAU * (5 + k)) * tt / L + k), 30 + k);
    }
    this.walls.draw(cv, cam, s, tt, this.lights);
    this.build.draw(cv, cam, s, tt, this.lights);
    this.rocks.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 200, 0.82); // trees stay secondary to the white walls (and off the burn-in limit)
    this.lotus.draw(cv, cam, s, tt, L, 90, 0.72);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 180, grow: 0.02, tag: 2, wave: [0.15, 3, 30, L], tt });
    // the passing shower (ink-wash part of the loop): rain rings all over the pond
    const rain = smooth(0.03, 0.08, ph) * (1 - smooth(0.17, 0.24, ph));
    if (rain > 0.02) {
      const n = Math.round(36 * rain);
      for (let k = 0; k < n; k++) {
        const per = 1.5 + ihash(k, 4) * 1.5, kk = Math.round(L / per);
        const age = fract((tt * kk) / L + ihash(k, 5)) * (L / kk);
        const cell = Math.floor((tt * kk) / L + ihash(k, 5));
        const x = -30 + 62 * ihash(k, cell % 997, 6), z = 10 + 42 * ihash(k, cell % 997, 7);
        if (pond(x, z) < 0) addRing(this.rings, x, z, age, 0.45 * rain);
      }
    }
    // koi rising: a ring now and then where one touches the surface
    for (let k = 0; k < this.koi.length; k++) {
      const q = this.koi[k];
      const a = q[5] + (TAU * q[4] * tt) / L;
      const x = q[0] + Math.cos(a) * q[2], z = q[1] + Math.sin(a) * q[3];
      if (k % 3 === 0) addRing(this.rings, x, z, fract((tt * 10) / L + k * 0.3) * (L / 10), 0.3);
    }
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.6, mistLo: 0, mistHi: 6, mistScale: 18, mistDrift: 1, height: 30 }, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    // koi under the surface: orange and white bodies swimming in loops (drawn into the water cells)
    for (let k = 0; k < this.koi.length; k++) {
      const q = this.koi[k];
      const a = q[5] + (TAU * q[4] * tt) / L;
      const x = q[0] + Math.cos(a) * q[2], z = q[1] + Math.sin(a) * q[3];
      if (pond(x, z) > -0.05) continue;
      const vx = -Math.sin(a) * q[2] * Math.sign(q[4]), vz = Math.cos(a) * q[3] * Math.sign(q[4]);
      if (!cam.project(x, -0.15, z)) continue;
      const hx = cam.sx, hy = cam.sy, d = cam.sd;
      if (!cam.project(x - vx * 0.25, -0.15, z - vz * 0.25)) continue;
      const tx = cam.sx, ty = cam.sy;
      const i0 = Math.floor(hy) * cv.cols + Math.floor(hx);
      if (hy < 0 || hy >= cv.rows || hx < 0 || hx >= cv.cols || cv.tag[i0] !== 3) continue;
      const k2 = (0.45 + 0.9 * (s.key[0] + s.amb[0])) * (1 - 0.5 * s.night);
      const col = q[6] ? [0.9 * k2, 0.88 * k2, 0.82 * k2] : [1 * k2, 0.42 * k2, 0.1 * k2];
      const dirG = hx > tx ? GL.gt : GL.lt;
      cv.putF(hx, hy, d - 1, dirG, col[0], col[1], col[2]);
      cv.putF((hx + tx) / 2, (hy + ty) / 2, d - 1, GL.tilde, col[0] * 0.7, col[1] * 0.7, col[2] * 0.7);
    }
    this.sky.draw(cv, cam, s, tt);
    const fk = clamp01((ph - 0.25) * 15) * clamp01((0.5 - ph) * 15);
    if (fk > 0.05) flock(cv, cam, tt, L, 5, 10 + 30 * Math.sin(TAU * ph), 24, 60, 10, [0.15 * fk, 0.15 * fk, 0.16 * fk], 2);
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.6, mistLo: 0, mistHi: 6, mistScale: 18, mistDrift: 1, height: 30 });
    cv.outline([s.rim[0] * 0.2 + 0.04, s.rim[1] * 0.2 + 0.04, s.rim[2] * 0.2 + 0.05], 1, 1.25, 4, [6, 3, 2]);
    cv.shiftGrain(cam, tt, L, (1 << 1) | (1 << 2) | (1 << 4) | (1 << 5) | (1 << 10));
    if (rain > 0.02) precip(cv, cam, tt, L, 'rain', Math.round(500 * rain * (cv.cols * cv.rows) / 20000), 25, [0.45 * rain, 0.5 * rain, 0.52 * rain], 5, 9, 0.3);
    // petals drifting through the garden in the golden part of the loop
    const pet = smooth(0.24, 0.3, ph) * (1 - smooth(0.42, 0.5, ph));
    if (pet > 0.02) precip(cv, cam, tt, L, 'petals', Math.round(120 * pet * (cv.cols * cv.rows) / 20000), 18, [0.95 * pet, 0.6 * pet, 0.68 * pet], 2, 4, 1);
  }
}

export const scene = { id: 'china-suzhou-gardens', name: 'Suzhou Gardens', create: (o: SceneOptions) => new SuzhouGardens(o) } satisfies SceneDef;
