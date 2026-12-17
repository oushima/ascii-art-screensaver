// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Temple of Heaven, Beijing; facts from Wikipedia "Temple of Heaven", UNESCO
// listing and park descriptions; sizes marked "by eye" come from photos):
// - The Hall of Prayer for Good Harvests (Qiniandian): a round timber hall 38 m tall and about 32-36 m across,
//   28 columns (4 inner, 12 middle, 12 outer), three round conical roofs of dark blue glazed tile stacked one
//   above the other with a gilded finial, vermilion columns and lattice, blue-green-gold painted brackets.
// - It stands on the Altar of Prayer for Grain: three round tiers of white marble with balustrades, about 6 m
//   high and about 90 m across at the bottom (by eye), with stairs on four sides.
// - South of its courtyard the Danbi (Vermilion Steps) Bridge, a raised path 360 m long and about 30 m wide
//   rising from about 1 m to 4 m towards the north, runs to the Imperial Vault of Heaven (a small round hall with
//   one blue conical roof inside the round Echo Wall) and then the Circular Mound Altar: three open round tiers
//   of white marble, no roof.
// - Groves of ancient cypresses (thuja and juniper, many 500+ years old) fill the park around the walled courts.
// - Changes for the screen: the courtyard is drawn larger than life (about 270 x 260 m) so the camera can orbit
//   the hall at 100 m; light runs from golden dusk through deep blue to a floodlit night with warm lanterns.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat, cylinder, sphere } from '../kit/mesh.js';
import { balustrade, brackets, columnRed, glazedTile, greyBrick, hall, lattice, marble, paving, polyRoofRing, ridgeTile, TILE_COLORS, vermilion, wall } from '../kit/arch.js';
import { Flora } from '../kit/flora.js';
import { flockLoop } from '../kit/china-temple-of-heaven-flock.js';
import { lantern, precip, smoke } from '../kit/cast.js';
import { TAU, clamp01, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const VAULT_Z = -560, MOUND_Z = -760;

const NIGHT = { ...MOODS.night, key: [0.3, 0.36, 0.55], amb: [0.06, 0.08, 0.14], exposure: 1.35, horizon: [0.04, 0.05, 0.11], zenith: [0.01, 0.014, 0.04] };
const BLUE = { ...MOODS.blue, exposure: 1.25, zenith: [0.02, 0.035, 0.12], horizon: [0.1, 0.12, 0.26] };

/** A rotation about y for building parts (front faces -z before the turn). */
const rot = (yaw: number) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (x: number, y: number, z: number, cx = 0, cz = 0) => [cx + x * c + z * s, y, cz - x * s + z * c];
};

/** Round Xumizuo tiers of marble with balustrades and four stairs; returns the top height. */
function roundTerrace(m: Mesh, cx: number, cz: number, tiers: number[][], stone: Material, top: Material, rail: Material | null, stairW: number, stairs = 4) {
  let y = 0;
  const stairM = marble(0.16, 3, [0.82, 0.8, 0.75]);
  const ramp = marble(0.5, 0.5, [0.92, 0.9, 0.84]);
  for (const [r, h] of tiers) {
    cylinder(m, cx, cz, y, y + h, r, r, 48, stone, top);
    if (rail) cylinder(m, cx, cz, y + h, y + h + 1.1, r - 0.3, r - 0.3, 48, rail, null);
    for (let k = 0; k < stairs; k++) {
      const P = rot((k * TAU) / 4);
      const run = h * 2, zf = -r + 0.4;
      const q = (x: number, yy: number, z: number) => P(x, yy, z, cx, cz);
      m.quad(q(-stairW / 2, y, zf - run), q(stairW / 2, y, zf - run), q(stairW / 2, y + h, zf), q(-stairW / 2, y + h, zf), stairM, 0, [0, 0, stairW, 0, stairW, Math.hypot(run, h)]);
      if (k % 2 === 0) m.quad(q(-stairW * 0.15, y + 0.05, zf - run), q(stairW * 0.15, y + 0.05, zf - run), q(stairW * 0.15, y + h + 0.05, zf), q(-stairW * 0.15, y + h + 0.05, zf), ramp);
    }
    y += h;
  }
  return y;
}

/** The Qiniandian: drum of columns and lattice, three round blue roofs, gilt finial. Returns the finial top. */
function qiniandian(m: Mesh, y0: number, tile: Material, gold: Material) {
  const lat = lattice([0.6, 0.12, 0.07], [1, 0.66, 0.3], 0.4);
  const br = brackets([0.12, 0.45, 0.42], [0.85, 0.62, 0.2]);
  // the red bands between the roofs: painted panels between posts, keyed to the face (a rhythm passes as it turns)
  const red = mat([0.66, 0.11, 0.07], RAMP.plaster, {
    wash: 0.2,
    shade: (f) => {
      if (1.4 * f.cpm < 2) { if ((Math.floor(f.u * f.cpm) & 3) === 0) f.glyph = f.vGlyph; else if (f.lum < 0.35) f.glyph = 26; return; }
      const a = f.u / 1.4 - Math.floor(f.u / 1.4);
      if (a < 0.18) f.glyph = f.vGlyph; else if (f.lum < 0.35) f.glyph = a < 0.6 ? 26 : 14; // ':' or '.'
    },
  });
  const col = columnRed();
  // ground storey: lattice drum with the 12 outer and 12 middle columns standing proud (about a quarter of the
  // height: the three blue roofs dominate)
  cylinder(m, 0, 0, y0, y0 + 8.5, 15.4, 15.4, 32, lat, null);
  for (let k = 0; k < 24; k++) {
    const a = (TAU * (k + 0.5)) / 24;
    m.box(Math.sin(a) * 16.3, y0, Math.cos(a) * 16.3, 1.1, 8.5, 1.1, col, a, null);
  }
  let y = y0 + 8.5;
  cylinder(m, 0, 0, y, y + 0.9, 16.8, 16.8, 32, br, null);
  // lower eave
  polyRoofRing(m, 0, 0, 22, 13.4, y + 0.7, y + 5.7, 32, tile, 0, 1.4);
  y += 5.5;
  cylinder(m, 0, 0, y, y + 1.8, 13.4, 13.4, 32, red, null);
  cylinder(m, 0, 0, y + 1.8, y + 2.6, 13.7, 13.7, 32, br, null);
  y += 2.6;
  // middle eave
  polyRoofRing(m, 0, 0, 18, 10.6, y - 0.2, y + 4.4, 32, tile, 0, 1.4);
  y += 4.2;
  cylinder(m, 0, 0, y, y + 1.8, 10.6, 10.6, 32, lat, null);
  cylinder(m, 0, 0, y + 1.8, y + 2.6, 10.9, 10.9, 32, br, null);
  y += 2.6;
  // the top roof: the tallest cone, slightly concave
  polyRoofRing(m, 0, 0, 14.6, 0.6, y - 0.2, y + 10.5, 32, tile, 0, 1.55);
  y += 10.3;
  cylinder(m, 0, 0, y, y + 1.4, 1.2, 0.7, 10, gold, null);
  sphere(m, 0, y + 2.4, 0, 1.25, 10, gold);
  cylinder(m, 0, 0, y + 3.4, y + 4.4, 0.45, 0.05, 8, gold, null);
  return y + 4.4;
}

class TempleOfHeaven implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.golden, amb: [0.3, 0.22, 0.2], exposure: 1.1 } }, { at: 0.13, mood: MOODS.sunset }, { at: 0.26, mood: { ...MOODS.dusk, exposure: 1.2 } },
    { at: 0.4, mood: BLUE }, { at: 0.55, mood: NIGHT }, { at: 0.74, mood: NIGHT }, { at: 0.87, mood: { ...MOODS.dawn, exposure: 1.15 } },
  ], L, 250, 110, 32);
  private sky: Sky;
  private mesh = new Mesh();
  private far = new Mesh();
  private flora = new Flora();
  private lights = new Lights(40);
  private path: LoopPath;
  private p = new Float64Array(6);
  private lanternPos: number[][] = [];
  private top = 0;
  private aimY: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 33, minHFov: 36, minVFov: 28 });
    this.aimY = byAspect(this.cam.aspect, 24, 19);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 600, cover: 0.34, drift: 1, gain: 0.7 }], moonSize: 2.6 });
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 30; m.wave = [0.28, 4, 90, L];
    const tile = glazedTile([0.12, 0.27, 0.66], 0.55);
    const gold = mat([1, 0.74, 0.28], RAMP.metal, { gloss: 1, wash: 0.25, emit: [0.08, 0.05, 0.01] });
    const stone = marble(0.7, 1.8, [0.86, 0.85, 0.8]);
    const terraceTop = paving([0.27, 0.26, 0.25], 1.4);
    // the courtyard: grey paving with the raised marble axis path from the south gate to the stair
    // (in tiles: one huge quad half behind the eye is bounded badly on wide panoramas)
    const pave = paving([0.3, 0.29, 0.27], 1.2);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      const x0 = -135 + i * 45, z0 = -140 + j * (260 / 6), z1 = z0 + 260 / 6;
      m.quad([x0, 0, z0], [x0 + 45, 0, z0], [x0 + 45, 0, z1], [x0, 0, z1], pave, 5);
    }
    m.quad([-4, 0.05, -140], [4, 0.05, -140], [4, 0.05, -50], [-4, 0.05, -50], marble(1.1, 2.2, [0.72, 0.7, 0.66]), 5);
    // the altar: three round marble tiers (bottom ~91 m across), and the hall on top
    const y0 = roundTerrace(m, 0, 0, [[45.5, 2], [39, 2], [32.5, 2]], stone, terraceTop, balustrade([0.95, 0.93, 0.88]), 9);
    this.top = qiniandian(m, y0, tile, gold);
    // the bronze incense burner at the foot of the south stair
    cylinder(m, 0, -58, 0, 1.6, 1.2, 1.5, 10, mat([0.36, 0.26, 0.14], RAMP.metal, { gloss: 0.6 }), mat([0.2, 0.14, 0.08], RAMP.metal));
    // the court walls: vermilion with blue glazed coping; the gate on the south, annex halls east and west
    const red = vermilion(0.9), cop = glazedTile(TILE_COLORS.blue, 0.4);
    wall(m, -135, -140, -16, -140, 0, 3.4, 1.2, red, cop);
    wall(m, 16, -140, 135, -140, 0, 3.4, 1.2, red, cop);
    wall(m, 135, -140, 135, 120, 0, 4.5, 1.4, red, cop);
    wall(m, -135, 120, -135, -140, 0, 4.5, 1.4, red, cop);
    wall(m, 135, 120, 16, 120, 0, 4.5, 1.4, red, cop);
    wall(m, -16, 120, -135, 120, 0, 4.5, 1.4, red, cop);
    const ridge = ridgeTile([0.2, 0.36, 0.7]);
    m.box(0, 0, -142, 34, 1.4, 14, marble(0.7, 1.8, [0.7, 0.68, 0.64]));
    hall(m, { cx: 0, cz: -142, y0: 1.4, yaw: Math.PI, bays: 5, bayW: 5.4, depth: 11, colH: 4.8, roof: 'hip', roofH: 4.4, tile, ridgeMat: ridge, chiwen: 1.4, upturn: 0.9, doors: 3, wall: red });
    for (const sx of [-1, 1]) {
      hall(m, { cx: sx * 124, cz: -10, y0: 1, yaw: sx > 0 ? -Math.PI / 2 : Math.PI / 2, bays: 9, bayW: 4.4, depth: 11, colH: 5.4, roof: 'hipGable', roofH: 4.6, tile, ridgeMat: ridge, chiwen: 1, upturn: 0.6, doors: 9, wall: red });
      m.box(sx * 124, 0, -10, 15, 1, 42, stone);
    }
    // the Hall of Imperial Zenith behind the north wall
    m.box(0, 0, 150, 40, 2, 22, stone);
    hall(m, { cx: 0, cz: 150, y0: 2, bays: 7, bayW: 5, depth: 14, colH: 6.4, roof: 'hip', roofH: 6.4, tile, ridgeMat: ridge, chiwen: 1.6, upturn: 1, doors: 5, wall: red });
    // palace lanterns along the axis path
    const post = greyBrick([0.22, 0.18, 0.15]);
    for (let k = 0; k < 4; k++) for (const sx of [-1, 1]) {
      const x = sx * 9, z = -128 + k * 22;
      m.box(x, 0, z, 0.35, 3, 0.35, post, 0, null);
      this.lanternPos.push([x, 3.4, z]);
    }

    // ---- far: the Danbi Bridge, the Imperial Vault inside the Echo Wall, the Circular Mound
    const F = this.far;
    F.tag = 5; F.loop = L; F.shimmer = 20; F.wave = [0.25, 3, 200, L];
    const side = { ...marble(0.9, 3, [0.5, 0.48, 0.45]), twoSided: true };
    const zN = -150, zS = -510, hN = 4, hS = 1;
    F.quad([-15, hS, zS], [-5, hS, zS], [-5, hN, zN], [-15, hN, zN], paving([0.4, 0.38, 0.35], 1.4));
    F.quad([5, hS, zS], [15, hS, zS], [15, hN, zN], [5, hN, zN], paving([0.4, 0.38, 0.35], 1.4));
    F.quad([-5, hS + 0.05, zS], [5, hS + 0.05, zS], [5, hN + 0.05, zN], [-5, hN + 0.05, zN], marble(1.4, 2.6, [0.75, 0.72, 0.66]));
    F.quad([15, 0, zN], [15, 0, zS], [15, hS, zS], [15, hN, zN], side);
    F.quad([-15, 0, zS], [-15, 0, zN], [-15, hN, zN], [-15, hS, zS], side);
    // the Imperial Vault of Heaven
    const vy = roundTerrace(F, 0, VAULT_Z, [[10.5, 2.2]], stone, terraceTop, balustrade(), 4, 4);
    cylinder(F, 0, VAULT_Z, vy, vy + 6.5, 7.6, 7.6, 24, lattice(), null);
    cylinder(F, 0, VAULT_Z, vy + 6.5, vy + 7.4, 8.2, 8.2, 24, brackets([0.12, 0.45, 0.42], [0.85, 0.62, 0.2]), null);
    polyRoofRing(F, 0, VAULT_Z, 10.6, 0.4, vy + 7.2, vy + 15.5, 24, tile, 0, 1.5);
    sphere(F, 0, vy + 16.3, VAULT_Z, 0.9, 8, gold);
    cylinder(F, 0, VAULT_Z, 0, 3.7, 32.5, 32.5, 48, greyBrick([0.36, 0.33, 0.31]), null);
    polyRoofRing(F, 0, VAULT_Z, 33.3, 31.7, 3.7, 4.3, 48, cop, 0, 1);
    // the Circular Mound: three open marble tiers in a round and a square wall
    roundTerrace(F, 0, MOUND_Z, [[27.5, 1.7], [20.5, 1.7], [11.5, 1.7]], marble(0.6, 1.4, [0.9, 0.89, 0.85]), marble(0.9, 0.9, [0.85, 0.84, 0.8]), balustrade(), 5);
    cylinder(F, 0, MOUND_Z, 0, 1.2, 52, 52, 48, red, null);
    for (const [ax, az, bx, bz] of [[-85, -85, 85, -85], [85, -85, 85, 85], [85, 85, -85, 85], [-85, 85, -85, -85]]) wall(F, ax, MOUND_Z + az, bx, MOUND_Z + bz, 0, 1.4, 0.8, red, cop);
    // ground: dark lawn and earth under the groves
    const lawn = mat([0.05, 0.07, 0.04], RAMP.grass, { wash: 0.05, dither: 1, shade: (f) => { if (f.depth > 420) { f.glyph = 0; return; } const k = f.depth > 200 ? 4 : 1.5, uc = Math.floor(f.u / k), vc = Math.floor(f.v / k); const st = Math.floor((f.tt * 24) / f.L + ihash(uc, vc, 1) * 24) % 24; const h = ihash(uc, vc, 9 + st); f.glyph = h < 0.28 ? 14 : h < 0.4 ? 12 : 0; } });
    for (let i = 0; i < 12; i++) for (let j = 0; j < 10; j++) {
      const x0 = -1600 + i * 270, z0 = -1400 + j * 230;
      F.quad([x0, -0.05, z0], [x0 + 270, -0.05, z0], [x0 + 270, -0.05, z0 + 230], [x0, -0.05, z0 + 230], lawn, 5);
    }

    // the far groves as one dark wall of canopy round the horizon (the park is a forest of old cypresses)
    const canopy = mat([0.05, 0.11, 0.07], RAMP.foliage, { twoSided: true, wash: 0.1, dither: 1, shade: (f) => { if (f.v > 12 + 6 * ihash(Math.floor(f.u / 9), 7)) { f.discard = true; return; } const h = ihash(Math.floor(f.u * f.cpm), Math.floor(f.v * f.cpm * 1.5), 4); f.glyph = h < 0.3 ? 14 : h < 0.55 ? 26 : h < 0.75 ? 27 : 2; } });
    cylinder(F, 0, -250, 0, 20, 520, 520, 72, canopy, null);
    // ---- the cypress groves: around the court, lining the bridge, round the far altars
    const r = rng(o.seed * 7 + 3);
    const fl = this.flora;
    const clear = (x: number, z: number) => {
      if (Math.abs(x) < 142 && z > -150 && z < 128) return false; // the court
      if (Math.abs(x) < 24 && z < -140 && z > -900) return false; // the bridge and the axis
      if (Math.abs(x) < 90 && z < -140 && z > -370) return false; // the camera's way out over the bridge
      if (Math.hypot(x, z - VAULT_Z) < 40 || (Math.abs(x) < 92 && Math.abs(z - MOUND_Z) < 92)) return false;
      if (Math.abs(x) < 26 && Math.abs(z - 150) < 16) return false;
      return true;
    };
    // a dense belt of old trees right behind the court walls: a dark mass the roofs stand against
    for (let k = 0, n = 0; k < 4000 && n < 230; k++) {
      const a = r() * TAU, d = 1 + r() * 0.9;
      const x = Math.sin(a) * 150 * d * 1.05, z = -10 + Math.cos(a) * 140 * d;
      if (!clear(x, z)) continue;
      fl.add('cypress', x, 0, z, 13 + r() * 7, (r() - 0.5) * 2, 600 + n);
      n++;
    }
    for (let k = 0, n = 0; k < 6000 && n < 300; k++) {
      const x = (r() - 0.5) * 900, z = -950 + r() * 1250;
      const near = Math.abs(x) < 220 && z > -200;
      if (!near && r() < 0.45) continue;
      if (!clear(x, z)) continue;
      fl.add(r() < 0.8 ? 'cypress' : 'pine', x, 0, z, 11 + r() * 8, (r() - 0.5) * 2, 100 + n);
      n++;
    }
    fl.colors = { leaf: [0.08, 0.2, 0.12], leaf2: [0.16, 0.3, 0.16], trunk: [0.25, 0.18, 0.12], flower: [0.9, 0.5, 0.3] };
    // the camera: out on the Danbi Bridge (the classic view: the path leading to the gate with the hall rising
    // behind it), then up and round the hall in a slow orbit and back out over the bridge; a crane rides on it
    const P = [[0, 18, -300], [42, 21, -228], [68, 24, -140], [102, 21, -42], [96, 21, 48], [0, 23, 104], [-96, 21, 48], [-102, 21, -42], [-68, 24, -140], [-42, 21, -228]];
    this.path = new LoopPath(P);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const tx = 22 * sway(tt, L, 2, 5, 0.5), tz = 10 * sway(tt, L, 1, 4, 1.3), ty = this.aimY + 3 * sway(tt, L, 3, 5, 2);
    cam.lookAt(this.p[0], this.p[1], this.p[2], tx, ty, tz);
    const night = s.lights;
    this.lights.clear();
    // floodlights come on one after another round the altar at dusk (the loop's moment), warm on the hall
    for (let k = 0; k < 8; k++) {
      const on = smooth(0.25 + k * 0.012, 0.29 + k * 0.012, tt / L) * (1 - smooth(0.86, 0.92, tt / L));
      const a = (TAU * k) / 8 + 0.2;
      this.lights.add(Math.sin(a) * 30, 7.2, Math.cos(a) * 30, 1.5 * on, 1.05 * on, 0.55 * on, 34);
      this.lights.add(Math.sin(a) * 47, 0.8, Math.cos(a) * 47, 0.9 * on, 0.7 * on, 0.45 * on, 20);
    }
    this.lights.add(0, this.top + 6, 0, 0.5 * night, 0.42 * night, 0.3 * night, 30);
    for (let k = 0; k < this.lanternPos.length; k++) {
      const q = this.lanternPos[k];
      const sw = 0.08 * Math.sin((TAU * (5 + (k % 3)) * tt) / L + k);
      lantern(cv, cam, s, this.lights, q[0], q[1], q[2], 0.9, Math.max(night, 0.15), [1, 0.3, 0.1], sw, k);
    }
    // lanterns along the Danbi Bridge and the tall lantern poles by the Circular Mound
    for (let k = 0; k < 9; k++) for (const sx of [-1, 1]) lantern(cv, cam, s, null, sx * 16, 3.6 - k * 0.3, -170 - k * 38, 0.9, night, [1, 0.42, 0.16], 0, 40 + k * 2 + (sx > 0 ? 1 : 0));
    for (let k = 0; k < 3; k++) lantern(cv, cam, s, null, -60 + k * 12, 22, MOUND_Z + 64, 1.6, night, [1, 0.5, 0.2], 0.2 * Math.sin((TAU * 3 * tt) / L + k), 90 + k);
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.far.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 1400, 0.9);
    // incense smoke from the burner, drifting up past the stair
    const sk = clamp01((-this.p[2] - 5) / 60); // fades while the hall stands between the camera and the burner
    if (sk > 0.02) smoke(cv, cam, tt, L, 0, 1.8, -58, 16, [(0.7 + 0.3 * night) * sk, (0.62 + 0.2 * night) * sk, 0.5 * sk], 16, 4);
    atmosphere(cv, cam, s, tt, L, { density: 0.9, height: 180, mist: 0.3, mistLo: -2, mistHi: 4.5, mistScale: 140, mistDrift: 1, thin: 1.2 }, false);
    this.sky.draw(cv, cam, s, tt);
    // swallows wheeling round the roofs
    const a = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.05, 0.05, 0.08];
    flockLoop(cv, cam, tt, L, this.cam.cyl ? 18 : 12, 46 * Math.cos(a), this.top + 6 + 5 * Math.sin(a * 1.5), 46 * Math.sin(a), 16, bc, 7);
    flockLoop(cv, cam, tt, L, 7, -70 * Math.sin(a * 0.5), this.top - 8, 60 * Math.cos(a * 0.5), 20, bc, 11);
    atmosphere(cv, cam, s, tt, L, { density: 0.9, height: 180, mist: 0.3, mistLo: -2, mistHi: 4.5, mistScale: 140, mistDrift: 1, thin: 1.2 });
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.3 + 0.06, s.rim[2] * 0.3 + 0.1], 1, 1.15, 4, [6]);
    // leaves of the old trees falling through the evening
    const lf = clamp01(0.4 + 0.6 * Math.sin((TAU * tt) / L));
    precip(cv, cam, tt, L, 'leaves', Math.round((40 + 50 * lf) * (cv.cols * cv.rows) / 20000), 40, [0.75 * (0.4 + 0.6 * (1 - s.night)), 0.5 * (0.4 + 0.6 * (1 - s.night)), 0.18], 4, 5, 1);
  }
}

export const scene: SceneDef = { id: 'china-temple-of-heaven', name: 'Temple of Heaven', create: (o: SceneOptions) => new TempleOfHeaven(o) };
