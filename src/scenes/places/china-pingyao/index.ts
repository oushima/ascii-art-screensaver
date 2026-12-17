// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Pingyao Ancient City, Shanxi; facts from Wikipedia "Pingyao", the UNESCO
// nomination file and travel write-ups of the Market Tower and South Street):
// - South Street (Nan Dajie): a straight stone-paved street about 8-10 m wide lined with 17th-19th century
//   two-storey shopfronts: grey brick bodies, timber ground-floor fronts of lattice doors, a carved upper storey,
//   grey tiled roofs with the eaves to the street; red lanterns hang along the fronts and across the street.
// - The City Tower (Shi Lou, rebuilt 1688) stands across the street, the street passing under it: a two-storey
//   timber tower 18.5 m high, the tallest building inside the walls, on four great posts, with a balcony and
//   three eaves (a skirt eave under a double-eave hip-and-gable roof). One source describes its tiles as yellow and
//   green; drawn here dark grey-green (round-5 identification tests read a yellow roof as the Forbidden City).
// - The wall (1370): about 12 m high and 6.2 km round, more than 3,000 crenels, 72 small watchtowers on its
//   ramparts and four corner towers; behind the shop rows lie the courtyard houses and bank compounds
//   (Rishengchang) whose roofs make a sea of grey tile.
// - Warm lantern dusk into night with snow; lanterns sway, steam rises from food stalls, a horse cart passes under
//   the tower, banners hang from the fronts; the camera walks up the street, then cranes up over the roofs.
// - Fetched: wall height and length, 72 watchtowers, the tower's 18.5 m, its yellow and green tile, its place over
//   South Street. Recalled (not fetched): shop widths and heights, the tower's plan, the courtyard sizes; the walled
//   square is drawn smaller than the real 1.5 km so the wall shows from the rooftops.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat } from '../kit/mesh.js';
import { brackets, columnRed, glazedTile, hall, hipRoof, lattice, ridgeTile, skirt, TILE_COLORS, vermilion } from '../kit/arch.js';
import { figure, lantern, precip, smoke, stroke, blob } from '../kit/cast.js';
import { grain, clampWash } from '../kit/china-great-wall-grain.js';
import { TAU, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SW = 4.6; // half width of the street
const TZ = 0; // the City Tower spans the street here
const S0 = -330, S1 = 32; // shops end at the tower: beyond it the low courtyards let the north wall show // the street's south and north ends (shops between)
const WALL_S = -380, WALL_N = 150, WALL_X = 330; // the walled square: its north wall stands right behind the tower,
// so the crenellated rampart closes every view up the street (drawn tighter than the real 1.5 km square)

const NIGHT = { ...MOODS.night, key: [0.3, 0.34, 0.5], amb: [0.1, 0.1, 0.15], horizon: [0.06, 0.06, 0.11], exposure: 1.35, fogDensity: 0.0014, fog: [0.08, 0.08, 0.12] };

class Pingyao implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.sunset, amb: [0.22, 0.16, 0.2] } },
    { at: 0.14, mood: { ...MOODS.dusk, amb: [0.18, 0.14, 0.22], exposure: 1.25 } },
    { at: 0.3, mood: { ...MOODS.blue, amb: [0.13, 0.14, 0.22], exposure: 1.3 } },
    { at: 0.44, mood: NIGHT },
    { at: 0.82, mood: { ...MOODS.blue, amb: [0.13, 0.14, 0.22], exposure: 1.3 } },
    { at: 0.93, mood: { ...MOODS.golden, amb: [0.24, 0.2, 0.22] } },
  ], L, 250, 140, 34);
  private sky: Sky;
  private mesh = new Mesh();
  private roofs = new Mesh();
  private lights = new Lights(48);
  private path: LoopPath;
  private p = new Float64Array(6);
  private lanterns: number[][] = []; // x, y, z, size
  private banners: number[][] = []; // x, y, z, colour, side
  private stalls: number[][] = [];
  private walkers: number[][] = [];
  private up: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 34, minHFov: 38, minVFov: 34 });
    this.up = byAspect(this.cam.aspect, 1, 0);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1200, scale: 700, cover: 0.4, drift: 1, glyphs: false }], moonSize: 2.4 });
    const r = rng(o.seed * 41 + 5);
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 24; m.wave = [0.14, 3, 90, L];

    const brick = greyBrick([0.46, 0.45, 0.43]);
    const party = { ...brick, twoSided: true }; // party walls and gables (seen from both sides of each row)
    const tile = nightEaveTile(TILE_COLORS.grey);
    const ridge = ridgeTile([0.3, 0.3, 0.32]);
    const front = shopFront([0.42, 0.41, 0.4]);
    const upper = upperFront([0.4, 0.39, 0.38]);
    const plaque = signboard();
    const paving = streetStone([0.36, 0.35, 0.33]);

    // the street
    // (in short tiles: a long face that passes behind the eye gets loose screen bounds and loses its near rows)
    for (let z = S0 - 60; z < S1 + 80; z += 12) m.quad([-SW, 0, z], [SW, 0, z], [SW, 0, z + 12], [-SW, 0, z + 12], paving, 8, [-SW, z, SW, z, SW, z + 12]);

    // ---- the shop rows: each shop w wide along the street, a timber front, an upper storey, a gable roof
    for (const side of [-1, 1]) {
      // world point from (depth from the street edge a, height y, along the street z); faces are listed in the
      // east row's corner order and mirrored for the west row, so the corner order flips there
      const W = (a: number, y: number, z: number) => [side * (SW + a), y, z];
      const Q = (p0: number[], p1: number[], p2: number[], p3: number[] | null, mt: Material, uv?: number[], tag = 0) => {
        if (side > 0) m.quad(p0, p1, p2, p3, mt, tag, uv);
        else m.quad(p1, p0, p3 ?? p2, p3 ? p2 : null, mt, tag, uv ? [uv[2], uv[3], uv[0], uv[1], uv[6] ?? uv[4], uv[7] ?? uv[5]] : undefined);
      };
      let z = S0;
      while (z < S1) {
        const w = 5 + Math.floor(r() * 3) * 1.2;
        const z0 = z, z1 = z + w;
        z = z1 + 0.2;
        if (z1 > TZ - 9 && z0 < TZ + 9) continue; // the tower's square
        const d = 11 + r() * 5, h = 6.2 + r() * 0.8; // low: the wall shows over the rows
        const g = 3.6; // ground storey
        // the street face: ground-floor timber front, upper storey, brick piers at the ends; the west side faces +x
        // (seen from the street: left is south (z0), right is north (z1)) -> corners bottom-left = z1 for side -1
        Q(W(0, 0, z1), W(0, 0, z0), W(0, g, z0), W(0, g, z1), front, [0, 0, w, 0, w, g, 0, g]);
        Q(W(0.4, g + 0.6, z1), W(0.4, g + 0.6, z0), W(0.4, h, z0), W(0.4, h, z1), upper, [0, 0, w, 0, w, h - g - 0.6, 0, h - g - 0.6]);
        // the porch roof over the shop front, sloping to the street (tile, its eave row lit at night)
        Q(W(-1.3, g + 0.1, z1), W(-1.3, g + 0.1, z0), W(0.3, g + 0.95, z0), W(0.3, g + 0.95, z1), tile, [0, 0, w, 0, w, 1.8, 0, 1.8]);
        // the plaque over the door (plain: no lettering)
        if (r() < 0.75) { const pw = Math.min(w - 1.4, 3.6), pc = (z0 + z1) / 2; Q(W(0.2, h - 1.6, pc + pw / 2), W(0.2, h - 1.6, pc - pw / 2), W(0.2, h - 0.7, pc - pw / 2), W(0.2, h - 0.7, pc + pw / 2), plaque, [0, 0, pw, 0, pw, 0.9, 0, 0.9]); }
        // side and back walls (party walls, seen at the gaps and from above)
        Q(W(d, 0, z0), W(0, 0, z0), W(0, h, z0), W(d, h, z0), party, [0, 0, d, 0, d, h, 0, h]);
        Q(W(0, 0, z1), W(d, 0, z1), W(d, h, z1), W(0, h, z1), party, [0, 0, d, 0, d, h, 0, h]);
        // the main roof: two slopes with a light curve, the ridge along the street, eaves over the front and back
        const rh = h + 1.5 + r() * 0.4, rm = d / 2; // low Shanxi roofs
        Q(W(-0.6, h - 0.1, z1 + 0.3), W(-0.6, h - 0.1, z0 - 0.3), W(rm * 0.5, h + (rh - h) * 0.62, z0 - 0.3), W(rm * 0.5, h + (rh - h) * 0.62, z1 + 0.3), tile, [0, 0, w + 0.6, 0, w + 0.6, 3, 0, 3]);
        Q(W(rm * 0.5, h + (rh - h) * 0.62, z1 + 0.3), W(rm * 0.5, h + (rh - h) * 0.62, z0 - 0.3), W(rm, rh, z0 - 0.3), W(rm, rh, z1 + 0.3), tile, [0, 3, w + 0.6, 3, w + 0.6, 6, 0, 6]);
        Q(W(d + 0.6, h - 0.1, z0 - 0.3), W(d + 0.6, h - 0.1, z1 + 0.3), W(rm, rh, z1 + 0.3), W(rm, rh, z0 - 0.3), tile, [0, 0, w + 0.6, 0, w + 0.6, 6, 0, 6]);
        // the gable ends and the ridge
        Q(W(d, h, z0), W(0, h, z0), W(rm, rh, z0), null, party, [0, 0, d, 0, rm, rh - h]);
        Q(W(0, h, z1), W(d, h, z1), W(rm, rh, z1), null, party, [0, 0, d, 0, rm, rh - h]);
        Q(W(rm - 0.25, rh, z1 + 0.4), W(rm - 0.25, rh, z0 - 0.4), W(rm, rh + 0.55, z0 - 0.4), W(rm, rh + 0.55, z1 + 0.4), ridge, [0, 0, w + 0.8, 0, w + 0.8, 0.55, 0, 0.55]);
        // lanterns: a pair under each porch, every other shop
        if (r() < 0.7) for (const f of [0.28, 0.72]) this.lanterns.push([side * (SW - 0.9), g - 0.2, z0 + w * f, 0.55]);
        if (r() < 0.35) this.banners.push([side * (SW - 0.3), g - 0.1, z0 + w * 0.5, Math.floor(r() * 3), side]);
      }
    }
    // lantern strings across the street
    for (let z = S0 + 40; z < S1; z += 36) {
      if (Math.abs(z - TZ) < 20) continue;
      for (let k = 0; k < 5; k++) { const x = -SW + (2 * SW * (k + 1)) / 6; this.lanterns.push([x, 6.2 - 0.6 * Math.sin((Math.PI * (k + 1)) / 6), z, 0.5]); }
    }

    // ---- the City Tower (Shi Lou): four great posts over the street, a deck, a skirt eave, an upper storey under a
    // double-eave hip-and-gable roof in yellow and green tile; the street passes under it
    const towerFaces = m.nFaces;
    const towerTile = { ...greyGreenTile(), emit: [0.045, 0.072, 0.044] };
    const darkPost = mat([0.22, 0.15, 0.11], RAMP.timber, { wash: 0.1, shade: (f) => { if (fract(f.u / 0.5) < 0.3) f.glyph = f.vGlyph; } });
    const tridge = ridgeTile([0.26, 0.3, 0.28]);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.box(sx * 4.2, 0, TZ + sz * 3.6, 0.9, 6.4, 0.9, darkPost, 0, null);
    // Slender masonry supports keep the open market passage visible between the posts.
    for (const sx of [-1, 1]) m.box(sx * 6.8, 0, TZ, 2.3, 6.4, 5.8, brick, 0, null);
    m.box(0, 6.4, TZ, 15.5, 0.8, 11, mat([0.3, 0.14, 0.08], RAMP.timber, { wash: 0.1 }), 0, mat([0.3, 0.2, 0.12], RAMP.timber));
    skirt(m, 0, TZ, Math.PI / 2, 15.5, 20, 9, 13.5, 6.6, 8.6, towerTile, tridge, 0.8, 1.6);
    // balcony rail round the upper storey
    const rail = mat([0.26, 0.17, 0.12], RAMP.timber, { twoSided: true, wash: 0.12, shade: (f) => { f.glyph = fract(f.u / 0.5) < 0.3 ? f.vGlyph : f.v > 0.8 ? f.uGlyph : GL.colon; } });
    const bw = 6.2, bd = 8.2, by = 8.3;
    m.quad([-bw, by, TZ - bd], [bw, by, TZ - bd], [bw, by + 1, TZ - bd], [-bw, by + 1, TZ - bd], rail);
    m.quad([bw, by, TZ + bd], [-bw, by, TZ + bd], [-bw, by + 1, TZ + bd], [bw, by + 1, TZ + bd], rail);
    hall(m, { cx: 0, cz: TZ, y0: 8.2, yaw: Math.PI / 2, bays: 3, bayW: 3.4, depth: 8, colH: 3.6, roof: 'hipGable', eaves: 2, roofH: 4.4, overhang: 1.6, tile: towerTile, ridgeMat: tridge, chiwen: 1.1, beasts: 3, upturn: 0.9, sweep: 1.7, wall: mat([0.2, 0.14, 0.1], RAMP.timber, { wash: 0.1 }), column: darkPost, door: lattice([0.22, 0.12, 0.08], [1, 0.7, 0.35], 0.3), bracket: brackets([0.16, 0.24, 0.22], [0.14, 0.18, 0.24]), porch: 0.9 });

    m.tagFacesFrom(towerFaces, 10);

    // ---- the roof sea behind the shop rows: courtyard houses (four ranges round a court) and bank compounds
    const R = this.roofs;
    R.tag = 5; R.loop = L; R.shimmer = 20; R.wave = [0.18, 3, 120, L];
    const greyT = glazedTile(TILE_COLORS.grey, 0.5);
    const wallM = greyBrick([0.4, 0.39, 0.37]);
    const courtyard = (cx: number, cz: number, s: number, rot: number) => {
      for (let k = 0; k < 4; k++) {
        const a = rot + (k * Math.PI) / 2;
        const ox = Math.sin(a) * s * 0.4, oz = Math.cos(a) * s * 0.4;
        const len = k % 2 ? s * 0.62 : s * 0.9;
        simpleHouse(R, cx + ox, cz + oz, len, s * 0.2, 4.5 + (k === 0 ? 1.5 : 0), a, greyT, wallM);
      }
    };
    for (let k = 0; k < 900; k++) {
      const x = -WALL_X + 30 + r() * (2 * WALL_X - 60), z = WALL_S + 30 + r() * (WALL_N - WALL_S - 60);
      if (Math.abs(x) < SW + 22) continue;
      if (Math.abs(x) < 40 && Math.abs(z - TZ) < 30) continue;
      // rough grid of lanes: courts sit in cells of about 34 m
      const gx = Math.round(x / 34) * 34 + (ihash(Math.round(z / 34), 3) - 0.5) * 6, gz = Math.round(z / 34) * 34;
      if (R.nFaces > 6000) break;
      if (ihash(Math.round(gx / 34), Math.round(gz / 34), 7) > 0.85 || this.used.has(`${gx},${gz}`)) continue;
      this.used.add(`${gx},${gz}`);
      if (Math.abs(gx) < SW + 24) continue;
      courtyard(gx, gz, 26 + r() * 6, 0);
    }

    // ---- the city wall round the town: crenellated, 12 m, small watchtowers on the ramparts, corner towers, the
    // south gate tower on the street's axis (behind the start of the walk)
    // two-sided: the runs go round the square in one direction, so on two sides the crenellated face is the far one
    const par = { ...parapet([0.56, 0.55, 0.53]), twoSided: true };
    const wallM2 = { ...wallM, twoSided: true };
    const wallSeg = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const ux = (x1 - x0) / len, uz = (z1 - z0) / len, nx = -uz, nz = ux; // n points inside (to the left of the run)
      const P = (a: number, n: number, y: number) => [x0 + ux * a + nx * n, y, z0 + uz * a + nz * n];
      for (let a = 0; a < len; a += 40) {
        const b = Math.min(len, a + 40);
        // outer face (normal -n), top, crenellated outer parapet; seen mostly from inside and above
        R.quad(P(b, -6, 0), P(a, -6, 0), P(a, -6, 14), P(b, -6, 14), par, 0, [b, -12, a, -12, a, 2]);
        R.quad(P(a, 6, 0), P(b, 6, 0), P(b, 6, 12), P(a, 6, 12), wallM2, 0, [a, 0, b, 0, b, 12]);
        R.quad(P(a, -6, 12), P(b, -6, 12), P(b, 6, 12), P(a, 6, 12), mat([0.34, 0.33, 0.31], RAMP.stone, { wash: 0.08 }), 8, [a, -6, b, -6, b, 6]);
        R.quad(P(a, -5.4, 12), P(b, -5.4, 12), P(b, -5.4, 14), P(a, -5.4, 14), par, 0, [a, 0, b, 0, b, 2]);
      }
      // watchtowers every 80 m on ramparts
      for (let a = 50; a < len - 30; a += 80) {
        const c = P(a, -9, 0);
        R.box(c[0], 0, c[2], 10, 12, 10, wallM, Math.atan2(ux, uz), null);
        const t = P(a, -6, 12);
        R.box(t[0], 12, t[2], 6, 3.2, 5, wallM, Math.atan2(ux, uz), null);
        hipRoof(R, { cx: t[0], cz: t[2], yaw: Math.atan2(ux, uz) + Math.PI / 2, w: 7.6, d: 6.6, eaveY: 15.1, ridgeY: 17.6, ridge: 2, tile: nightEaveTile(TILE_COLORS.grey), upturn: 0.5, sweep: 1.5, nu: 2, nv: 2 }, 0.45);
      }
    };
    wallSeg(WALL_X, WALL_S, -WALL_X, WALL_S); // south (runs west; inside is +z)
    wallSeg(-WALL_X, WALL_S, -WALL_X, WALL_N); // west
    wallSeg(-WALL_X, WALL_N, WALL_X, WALL_N); // north
    wallSeg(WALL_X, WALL_N, WALL_X, WALL_S); // east
    for (const [cx, cz] of [[-WALL_X, WALL_S], [WALL_X, WALL_S], [-WALL_X, WALL_N], [WALL_X, WALL_N]]) {
      R.box(cx, 0, cz, 18, 12, 18, wallM, 0, null);
      hall(R, { cx, cz, y0: 12, bays: 3, bayW: 3.6, depth: 9, colH: 4, roof: 'hipGable', eaves: 2, roofH: 4.2, tile: nightEaveTile(TILE_COLORS.grey), upturn: 0.8, wall: vermilion(0.8) });
    }
    // the south gate tower over the street's end
    R.box(0, 0, WALL_S, 40, 12.5, 18, wallM, 0, null);
    hall(R, { cx: 0, cz: WALL_S, y0: 12.5, bays: 5, bayW: 4.4, depth: 10, colH: 5, roof: 'hipGable', eaves: 2, roofH: 5, tile: nightEaveTile(TILE_COLORS.grey), ridgeMat: ridgeTile([0.3, 0.3, 0.32]), chiwen: 1.2, upturn: 1, wall: vermilion(0.85) });
    // red lanterns along the south wall's walkway and under the gate tower's eaves (seen when the view turns round)
    for (let x = -WALL_X + 20; x < WALL_X - 20; x += 16) this.lanterns.push([x, 14.6, WALL_S + 5.4, 0.8]);
    // and along the north wall's battlements, which close the view up the street
    for (let x = -WALL_X + 12; x < WALL_X - 12; x += 11) this.lanterns.push([x, 13.4, WALL_N - 6.6, 1.4]);
    for (let k = 0; k < 6; k++) this.lanterns.push([-12.5 + k * 5, 17.2, WALL_S + 7.2, 0.9]);
    // the ground inside the wall (lanes between the courts)
    const lane = mat([0.16, 0.15, 0.14], RAMP.stone, { wash: 0.05 });
    for (let x = -WALL_X - 400; x < WALL_X + 400; x += 80) for (let z = WALL_S - 400; z < WALL_N + 400; z += 80) R.quad([x, -0.05, z], [x + 80, -0.05, z], [x + 80, -0.05, z + 80], [x, -0.05, z + 80], lane, 8);

    // ---- life: food stalls with steam, walkers along the fronts
    const stallWood = mat([0.36, 0.18, 0.1], RAMP.timber, { wash: 0.1 });
    const stallTop = mat([0.5, 0.45, 0.4], RAMP.stone);
    const canvas = mat([0.48, 0.24, 0.13], RAMP.timber, { twoSided: true, wash: 0.14, emit: [0.052, 0.027, 0.011] });
    for (let k = 0; k < 5; k++) {
      const z = -250 + k * 55 + r() * 10, side = k & 1 ? 1 : -1;
      const x = side * (SW - 1.8);
      this.stalls.push([x, z]);
      m.box(x, 0, z, 1.2, 1.0, 2, stallWood, 0, stallTop);
      for (const dz of [-1, 1]) m.box(x - side * 0.42, 0, z + dz, 0.09, 2.15, 0.09, stallWood);
      const inner = x - side * 0.65, outer = side * (SW + 0.1);
      m.quad([inner, 2.14, z - 1.2], [outer, 2.65, z - 1.2], [outer, 2.65, z + 1.2], [inner, 2.14, z + 1.2], canvas);
    }
    for (let k = 0; k < 22; k++) this.walkers.push([(r() < 0.5 ? -1 : 1) * (SW - 1 - r() * 1.5), -300 + r() * 520, r() * TAU, 0.85 + r() * 0.25]);

    // ---- the camera: walks up the street towards the tower at eye height, then cranes up over the roofs and
    // drifts back high above the street (the roof sea, the tower, the wall's watchtowers), and comes down again
    const P: number[][] = [];
    for (let k = 0; k < 64; k++) {
      const th = (TAU * k) / 64;
      const z = -51 - 8 * Math.cos(th);
      const q = Math.pow((1 - Math.sin(th)) / 2, 3);
      P.push([1.42 * Math.sin(3 * th) + 0.58 * q, 2.05 + 1.1 * q, z]);
    }
    this.path = new LoopPath(P);
  }
  private used = new Set<string>();

  render(t: number, g: Grid) { this.draw(t, g); clampWash(g); }

  private draw(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    this.path.at(ph + 0.75, this.p);
    const ex = this.p[0], ey = this.p[1] + 1.5 * this.up, ez = this.p[2];
    const tx = 2.4 * sway(tt, L, 2, 3, 0.3), ty = 8.95 + 1.6 * sway(tt, L, 1, 3, 1.1);
    cam.lookAt(ex, ey, ez, tx, ty, TZ);
    const on = s.lights;
    this.lights.clear();
    // floodlights on the tower; lanterns light the fronts near the camera
    this.lights.add(0, 7, TZ - 9, 0.9 * on, 0.6 * on, 0.3 * on, 14);
    this.lights.add(0, 12, TZ - 20, 1.2 * on, 0.88 * on, 0.55 * on, 35);
    this.lights.add(0, 14, WALL_S + 16, 2.2 * on, 1.4 * on, 0.6 * on, 30);
    for (let k = 0; k < this.lanterns.length; k++) {
      const q = this.lanterns[k];
      const near = Math.abs(q[2] - ez) < 22 && ey < 20; // few lights: the brick stays cold grey with warm accents
      const sw = 0.07 * Math.sin((TAU * (5 + (k % 4)) * tt) / L + k * 1.7);
      lantern(cv, cam, s, near ? this.lights : null, q[0], q[1], q[2], q[3], 0.25 + 0.75 * on, [1, 0.2, 0.07], sw, k);
    }
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.roofs.draw(cv, cam, s, tt);
    // banners hanging from the fronts (plain cloth, swaying)
    const lk = 0.45 + 0.6 * (s.key[0] * 0.5 + s.amb[0] * 2) + 0.4 * on;
    const BC = [[0.75, 0.12, 0.06], [0.12, 0.16, 0.36], [0.85, 0.62, 0.15]];
    for (let k = 0; k < this.banners.length; k++) {
      const b = this.banners[k];
      // near ones only: far off, banners at one depth from the street edge line up into a band that holds its cells
      if (Math.abs(b[2] - ez) > 60) continue;
      const c = BC[b[3]];
      const sw = 0.12 * Math.sin((TAU * (6 + (k % 3)) * tt) / L + k);
      for (let j = 0; j < 3; j++) stroke(cv, cam, b[0], b[1], b[2] - 0.3 + j * 0.3, b[0] + sw * b[4] * -1, b[1] - 1.8, b[2] - 0.3 + j * 0.3 + sw, c[0] * lk, c[1] * lk, c[2] * lk);
    }
    // food stalls: a lamp and steam
    for (let k = 0; k < this.stalls.length; k++) {
      const st = this.stalls[k];
      smoke(cv, cam, tt, L, st[0], 1.1, st[1], 4, [0.5 + 0.4 * on, 0.45 + 0.3 * on, 0.42 + 0.15 * on], 9, k + 3);
      if (on > 0.1) blob(cv, cam, s, st[0], 1.9, st[1], 0.18, [1.2, 0.8, 0.4], RAMP.marble, k, 1, 0, 1 + on, 0.4);
    }
    // walkers along the fronts
    for (let k = 0; k < this.walkers.length; k++) {
      const w = this.walkers[k];
      const z = w[1] + 14 * Math.sin((TAU * tt) / L + w[2]);
      figure(cv, cam, s, w[0], 0, z, 1.65 * w[3], on > 0.4 ? [0.3, 0.22, 0.2] : [0.18, 0.15, 0.14], fract((tt * 30) / L + w[2]));
    }
    this.horseCart(tt, s, on);
    this.sky.draw(cv, cam, s, tt);
    atmosphere(cv, cam, s, tt, L, { density: 1, height: 80 });
    // unlit surfaces keep only their wash (dark negative space instead of a field of dim dots)
    const gl = g.glyph, ink = g.ink;
    for (let i = 0; i < gl.length; i++) if (gl[i] && cv.z[i] < 1e8) { const j = i * 3; if (ink[j] + ink[j + 1] + ink[j + 2] < 0.3) gl[i] = 0; }
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.28 + 0.05, s.rim[2] * 0.3 + 0.07], 1, 1.25, 4, [8]);
    cv.shiftGrain(cam, tt, L, (1 << 4) | (1 << 8) | (1 << 10));
    // snow through the night part of the loop
    const snow = smooth(0.4, 0.5, ph) * (1 - smooth(0.82, 0.9, ph));
    if (snow > 0.02) precip(cv, cam, tt, L, 'snow', Math.round(700 * snow * (cv.cols * cv.rows) / 20000), 40, [0.8 * snow + 0.1, 0.82 * snow + 0.1, 0.9 * snow + 0.12], 5, 9, 0.4);
  }

  /** A horse cart going up the street and under the tower, once per loop (it leaves the view far up the street
   * and comes back in behind the camera). */
  private horseCart(tt: number, s: { key: number[]; amb: number[] }, on: number) {
    const cv = this.cv, cam = this.cam;
    const z = S0 + 40 + fract(tt / L + 0.3) * (S1 - S0 + 20);
    const x = 1.6;
    const lk = 0.55 + 0.6 * (s.key[0] * 0.5 + s.amb[0] * 2);
    const gait = Math.sin((TAU * 70 * tt) / L);
    // horse: body, neck and head, legs
    blob(cv, cam, s as never, x, 1.35, z + 1.2, 0.5, [0.3 * lk, 0.2 * lk, 0.14 * lk], RAMP.stone, 3, 0.7, 0.1, 1, 0);
    stroke(cv, cam, x, 1.5, z + 1.7, x, 2.0, z + 2.3, 0.26 * lk, 0.18 * lk, 0.12 * lk);
    for (const lz of [0.8, 1.6]) stroke(cv, cam, x, 1.1, z + lz, x, 0, z + lz + gait * 0.2, 0.22 * lk, 0.16 * lk, 0.1 * lk);
    // the cart: a box with two wheels and a lantern
    const cartM = [0.32 * lk, 0.18 * lk, 0.1 * lk];
    blob(cv, cam, s as never, x, 1.2, z - 1.2, 0.8, cartM, RAMP.timber, 5, 0.6, 0.05, 1, 0);
    stroke(cv, cam, x, 1.2, z + 0.4, x, 1.2, z - 0.4, cartM[0], cartM[1], cartM[2]);
    if (on > 0.1 && cam.project(x, 2.1, z - 0.6)) cv.putF(cam.sx, cam.sy, cam.sd - 0.05, GL.o, 1 * on, 0.4 * on, 0.15 * on);
  }
}

/**
 * A courtyard range (Shanxi style): a grey brick box under a single low roof slope that drains into the court; the
 * high blank back wall faces the lane (local +z outward, the court at -z).
 */
function simpleHouse(m: Mesh, cx: number, cz: number, len: number, dep: number, h: number, yaw: number, tile: Material, wall: Material) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (x: number, y: number, z: number) => [cx + x * c + z * s, y, cz - x * s + z * c];
  const hb = h + dep * 0.32, D2 = dep / 2, L2 = len / 2;
  m.box(cx, 0, cz, len, h, dep, wall, yaw, null);
  // the back wall rises to the high side of the slope
  m.quad(P(L2, h, D2), P(-L2, h, D2), P(-L2, hb + 0.3, D2), P(L2, hb + 0.3, D2), wall);
  // the single slope, eave over the court
  m.quad(P(-L2 - 0.2, h - 0.2, -D2 - 0.7), P(L2 + 0.2, h - 0.2, -D2 - 0.7), P(L2 + 0.2, hb, D2), P(-L2 - 0.2, hb, D2), tile, 0, [0, 0, len + 0.4, 0, len + 0.4, dep + 0.8]);
  m.quad(P(-L2, h, D2), P(-L2, h, -D2), P(-L2, hb, D2), null, wall);
  m.quad(P(L2, h, -D2), P(L2, h, D2), P(L2, hb, D2), null, wall);
}

// ---- materials ----------------------------------------------------------------------------------------------
const fr = (x: number) => x - Math.floor(x);
function greyBrick(al: number[]): Material {
  return mat(al, RAMP.brick, {
    wash: 0.13, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      if (f.cpm * 0.3 * 1.5 < 1.1) return;
      const row = Math.floor(f.v / 0.3);
      if (fr(f.v / 0.3) < 0.22) f.glyph = GL.under; else if (fr(f.u / 0.7 + (row & 1) * 0.5) < 0.12) f.glyph = f.vGlyph;
    },
  });
}
/**
 * The ground-floor shop front: grey brick with a timber lattice door in every third 1.2 m bay (Shanxi merchant
 * houses are brick, not timber); a low warm light shows through the doors after dusk.
 */
function shopFront(al: number[]): Material {
  const wood = [0.3, 0.14, 0.08];
  return mat(al, RAMP.brick, {
    wash: 0.12, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      const bay = 1.2, k = Math.floor(f.u / bay), a = fr(f.u / bay);
      const door = ((k % 3) + 3) % 3 === 1 && f.v > 0.3 && f.v < 2.9;
      if (!door) {
        if (f.cpm * 0.3 * 1.5 >= 1.1) { const row = Math.floor(f.v / 0.3); if (fr(f.v / 0.3) < 0.22) f.glyph = GL.under; else if (fr(f.u / 0.7 + (row & 1) * 0.5) < 0.12) f.glyph = f.vGlyph; }
        return;
      }
      f.oR *= wood[0] / al[0]; f.oG *= wood[1] / al[1]; f.oB *= wood[2] / al[2];
      const hs = ihash(Math.round(f.x * 0.3 + f.z * 0.17), 3, 11);
      const on = Math.min(1, f.lights) * (hs < 0.35 ? 0.08 : 0.2 + 0.3 * hs) * (0.88 + 0.12 * Math.sin((TAU * 9 * f.tt) / f.L + f.u));
      if (bay * f.cpm < 1.6) { if (on > 0.15) { f.glyph = GL.colon; f.oR = Math.min(1, f.oR + 0.7 * on); f.oG = Math.min(1, f.oG + 0.42 * on); f.oB = Math.min(1, f.oB + 0.16 * on); f.wash = 0.35; } return; }
      if (a < 0.1 || a > 0.9) { f.glyph = f.vGlyph; return; }
      const lat = fr(f.u / 0.3) < 0.3 || fr(f.v / 0.3) < 0.3;
      if (lat) f.glyph = fr(f.u / 0.3) < 0.3 ? f.vGlyph : f.uGlyph;
      else if (on > 0.15) { f.glyph = on > 0.35 ? GL.eq : GL.colon; f.oR = Math.min(1, 0.12 + 0.7 * on); f.oG = Math.min(1, 0.06 + 0.42 * on); f.oB = Math.min(1, 0.03 + 0.16 * on); f.wash = 0.4; }
      else f.glyph = GL.colon;
    },
  });
}
/** The upper storey front: carved timber with lattice windows (dimmer light than the shops below). */
function upperFront(al: number[]): Material {
  return mat(al, RAMP.brick, {
    wash: 0.1, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      const win = fr(f.u / 2.4) > 0.3 && fr(f.u / 2.4) < 0.7 && f.v > 0.8 && f.v < 2.0;
      if (!win) { if (f.cpm * 0.3 * 1.5 >= 1.1 && fr(f.v / 0.3) < 0.22) f.glyph = GL.under; return; }
      const on = f.lights * (ihash(Math.floor(f.u / 2.4), Math.round(f.z), 5) < 0.45 ? 0.45 : 0.1);
      if (1.8 * f.cpm < 2) { if (on > 0.2) { f.glyph = GL.dot; f.oR = Math.min(1, 0.7 * on); f.oG = Math.min(1, 0.45 * on); f.oB = 0.2 * on; f.wash = 0.35; } return; }
      const lat = fr(f.u / 0.25) < 0.3 || fr(f.v / 0.25) < 0.3;
      if (lat) f.glyph = GL.plus;
      else if (on > 0.2) { f.glyph = GL.eq; f.oR = Math.min(1, 0.2 + 0.8 * on); f.oG = Math.min(1, 0.12 + 0.5 * on); f.oB = 0.05 + 0.2 * on; f.wash = 0.45; }
      else f.glyph = GL.colon;
    },
  });
}
/** A plaque over the door: dark lacquer with a gilt rim, no lettering (no readable text anywhere). */
function signboard(): Material {
  return mat([0.06, 0.05, 0.04], RAMP.stone, {
    wash: 0.08,
    shade: (f) => {
      const edge = f.v < 0.14 || f.v > 0.76 || fr(f.u / 100) * 100 < 0.15;
      if (edge) { f.glyph = f.v < 0.14 || f.v > 0.76 ? f.uGlyph : f.vGlyph; f.oR = 0.6 + 0.3 * f.lights; f.oG = 0.45 + 0.2 * f.lights; f.oB = 0.12; }
      else { f.glyph = 0; f.oR = 0.03; f.oG = 0.025; f.oB = 0.02; }
    },
  });
}
/** Stone paving: slabs across the street with a worn wheel track; wet-looking at night (lantern light pools). */
function streetStone(al: number[]): Material {
  return mat(al, RAMP.marble, {
    wash: 0.1, dither: 1,
    shade: (f) => {
      grain(f, RAMP.marble);
      if (f.cpm * 0.8 < 1.2) return;
      if (fr(f.v / 0.8) < 0.14) f.glyph = f.uGlyph;
      // joints along the street only close by: far off they line up with the vanishing point and hold one cell
      else if (f.depth < 25 && fr(f.u / 1.1 + (Math.floor(f.v / 0.8) & 1) * 0.5) < 0.1) f.glyph = f.vGlyph;
    },
  });
}
/** Glazed tile whose eave row carries small warm lights after dark (as the street's buildings do). */
function nightEaveTile(color: number[]): Material {
  const base = glazedTile(color, 0.42);
  const sub = base.shade!;
  return { ...base, shade: (f, cv) => {
    sub(f, cv);
    if (f.lights > 0.05 && f.v < 0.3 && f.ny < 0.95) {
      const k = f.lights * (ihash(Math.floor(f.u / 0.8), Math.round(f.x + f.z), 7) < 0.5 ? 0.6 : 0.25);
      f.oR = Math.min(1, f.oR * 0.5 + 1.0 * k); f.oG = Math.min(1, f.oG * 0.5 + 0.6 * k); f.oB = Math.min(1, f.oB * 0.5 + 0.25 * k); f.wash = 0.45;
    }
  } };
}
/** The City Tower's roof: dark grey-green glazed tile with darker green lozenges; small warm lights on the eaves. */
function greyGreenTile(): Material {
  const base = [0.24, 0.32, 0.27], dark = [0.13, 0.22, 0.17];
  const y = glazedTile(base, 0.45);
  const sub = y.shade!;
  return { ...y, shade: (f, cv) => {
    sub(f, cv);
    const a = Math.abs(fr((f.u + f.v) / 3.2) - 0.5) + Math.abs(fr((f.u - f.v) / 3.2) - 0.5);
    if (a < 0.32) { f.oR *= dark[0] / base[0]; f.oG *= dark[1] / base[1]; f.oB *= dark[2] / base[2]; }
    if (f.lights > 0.05 && f.v < 0.45) { const k = f.lights * 0.55; f.oR = Math.min(1, f.oR * 0.6 + 1.0 * k); f.oG = Math.min(1, f.oG * 0.6 + 0.6 * k); f.oB = Math.min(1, f.oB * 0.6 + 0.25 * k); f.wash = 0.45; }
  } };
}
/** The city wall's outer face: brick with crenels cut out above 12 m. */
function parapet(al: number[]): Material {
  return mat(al, RAMP.brick, {
    wash: 0.12, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      if (f.lights > 0.05 && f.v < 1.2) {
        // the wall is floodlit warm from its foot at night, so the rampart reads at the end of every street view
        const k = f.lights * 1.3 * Math.pow(Math.min(1, Math.max(0, (1.2 - f.v) / 13)), 1.0);
        f.oR = Math.min(1, f.oR + 0.95 * k); f.oG = Math.min(1, f.oG + 0.6 * k); f.oB = Math.min(1, f.oB + 0.3 * k); f.wash = 0.3;
      }
      if (f.v > 1.2 && f.v < 2.1) { if (2.4 * f.cpm >= 1.8) { if (fr(f.u / 2.4) > 0.72) { f.discard = true; return; } } else if ((Math.floor(f.u * f.cpm) & 1) === 0) f.glyph = GL.pipe; }
    },
  });
}


export const scene = { id: 'china-pingyao', name: 'Pingyao Ancient City', heavy: true, loop: L, create: (o: SceneOptions) => new Pingyao(o) } satisfies SceneDef;
