// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Summer Palace, Beijing; facts from Wikipedia "Summer Palace", "Tower of
// Buddhist Incense", "Seventeen-Arch Bridge", "Long Corridor" and UNESCO; positions simplified, sizes by eye
// where marked):
// - Kunming Lake (2.2 km2, man-made) fills the south; Longevity Hill (about 60 m) rises on its north shore. At
//   the centre of the hill's front stands the Tower of Buddhist Incense: an octagonal tower 41 m tall, three
//   storeys with four eaves, yellow glazed tile with green edges, on a 20 m stone base; below it the Hall of
//   Dispelling Clouds steps down to a memorial archway on the shore.
// - The Long Corridor (728 m, painted beams, red posts, green tile) runs along the foot of the hill; the Marble
//   Boat (36 m, white, two decks) lies at its west end.
// - The Seventeen-Arch Bridge (150 m long, 8 m wide, 17 arches, the largest in the middle) joins the east shore to
//   Nanhu Island with its small temple; the octagonal Kuoru Pavilion stands at its east end.
// - Willows line the shores and the West Causeway; lotus grows in the shallows; the Jade Spring Hill with its
//   slim pagoda and the Western Hills stand beyond the lake to the west, where the sun sets.
// - Distances are compressed (the hill shore 330 m from the camera instead of about 1 km) so the tower reads.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings } from '../kit/water.js';
import { Mesh, Lights, Material, mat, cylinder } from '../kit/mesh.js';
import { balustrade, brackets, columnRed, gableRoof, glazedTile, greyBrick, hall, hipRoof, lattice, marble, polyRoofRing, ridgeTile, TILE_COLORS } from '../kit/arch.js';
import { Flora } from '../kit/flora.js';
import { flockLoop } from '../kit/china-temple-of-heaven-flock.js';
import { canopyBoatMesh, glowPoint, lantern, wake } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 110;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SHORE = 260, TOWER_Z = 355, BX0 = 0, BX1 = 150;
// the bridge runs from Nanhu Island (west end) north-east to the east shore, receding on the right of the view
const BRIDGE_O = [-20, 85], BRIDGE_YAW = -0.32;
const eastShore = (z: number) => 152 + 0.0009 * (z - 165) * (z - 165);
/** Bridge-local (x along the bridge from its west end, z across) to world. */
const bp = (x: number, y: number, z: number) => [BRIDGE_O[0] + x * Math.cos(BRIDGE_YAW) + z * Math.sin(BRIDGE_YAW), y, BRIDGE_O[1] - x * Math.sin(BRIDGE_YAW) + z * Math.cos(BRIDGE_YAW)];
const ISLE = [BRIDGE_O[0] - 22 * Math.cos(BRIDGE_YAW), BRIDGE_O[1] + 22 * Math.sin(BRIDGE_YAW)];
const westCauseway = (z: number) => -650 + 60 * Math.sin(z / 300);

const fr = (x: number) => x - Math.floor(x);
const NIGHT = { ...MOODS.night, key: [0.34, 0.4, 0.6], amb: [0.08, 0.1, 0.17], horizon: [0.07, 0.07, 0.13], zenith: [0.012, 0.016, 0.045], exposure: 1.5 };

/** Yellow glazed tile with the green edge band of the Summer Palace's great buildings. */
function trimmedTile(edge = 1.1): Material {
  const base = glazedTile([1, 0.76, 0.18], 0.5);
  base.emit = [0.05, 0.035, 0.0];
  return { ...base, shade: (f, cv) => { base.shade!(f, cv); if (f.v < edge) { const k = 0.7; f.oR *= 0.25 * k; f.oG *= 0.95 * k; f.oB *= 0.55 * k; } } };
}

/** The Tower of Buddhist Incense: octagonal, three storeys, four eaves, gilt finial. Returns the top height. */
function foxiangGe(m: Mesh, cx: number, cz: number, y0: number, tile: Material, gold: Material) {
  const lat = lattice([0.58, 0.12, 0.07], [1, 0.66, 0.32], 0.45);
  const br = brackets([0.12, 0.45, 0.4], [0.2, 0.32, 0.66]);
  const red = mat([0.6, 0.12, 0.07], RAMP.plaster, { wash: 0.18, shade: (f) => { if (fr(f.u / 2.2) < 0.16) f.glyph = f.vGlyph; } });
  // ground storey with its own lower eave (the double eave of the first storey); the roofs are deep and steep so
  // they read as the tower's yellow tiers even from the lake below
  cylinder(m, cx, cz, y0, y0 + 7, 11.5, 11.5, 8, lat, null);
  cylinder(m, cx, cz, y0 + 7, y0 + 7.8, 12, 12, 8, br, null);
  polyRoofRing(m, cx, cz, 17.5, 10.6, y0 + 7.6, y0 + 12, 8, tile, 1.6, 1.5);
  cylinder(m, cx, cz, y0 + 12, y0 + 13.4, 10.6, 10.6, 8, red, null);
  cylinder(m, cx, cz, y0 + 13.4, y0 + 14, 10.9, 10.9, 8, br, null);
  polyRoofRing(m, cx, cz, 15.6, 9.6, y0 + 13.8, y0 + 18.2, 8, tile, 1.4, 1.5);
  // second storey
  cylinder(m, cx, cz, y0 + 18.2, y0 + 21.8, 9.6, 9.6, 8, lat, null);
  cylinder(m, cx, cz, y0 + 21.8, y0 + 22.4, 9.9, 9.9, 8, br, null);
  polyRoofRing(m, cx, cz, 14.2, 8.4, y0 + 22.2, y0 + 26.6, 8, tile, 1.3, 1.5);
  // third storey and the top roof
  cylinder(m, cx, cz, y0 + 26.6, y0 + 29.6, 8.4, 8.4, 8, lat, null);
  cylinder(m, cx, cz, y0 + 29.6, y0 + 30.2, 8.7, 8.7, 8, br, null);
  polyRoofRing(m, cx, cz, 13.2, 0.5, y0 + 30, y0 + 38.6, 8, tile, 1.4, 1.7);
  cylinder(m, cx, cz, y0 + 38.4, y0 + 39.6, 1.1, 0.6, 8, gold, null);
  cylinder(m, cx, cz, y0 + 39.6, y0 + 41.5, 0.9, 0.05, 8, gold, null);
  return y0 + 41.5;
}

/** The Seventeen-Arch Bridge along x (west to east) at z: 17 round arches, the middle one largest, a humped deck. */
function seventeenArch(m0: Mesh, x0: number, x1: number, z: number, w: number, stone: Material, soffit: Material, rail: Material) {
  // built along local x, placed by bp() (yawed so it recedes diagonally)
  const T = (p: number[]) => bp(p[0], p[1], p[2]);
  const m = { quad: (a: number[], b: number[], c: number[], d: number[], mm: Material) => m0.quad(T(a), T(b), T(c), T(d), mm) };
  const n = 17;
  const spans: number[] = [];
  for (let i = 0; i < n; i++) spans.push(4 + 4.2 * (1 - Math.abs(i - 8) / 8));
  const total = x1 - x0, pier = (total - spans.reduce((a, b) => a + b, 0)) / (n + 1);
  const centres: number[] = [];
  let x = x0 + pier;
  for (let i = 0; i < n; i++) { centres.push(x + spans[i] / 2); x += spans[i] + pier; }
  const deck = (xx: number) => { const f = (xx - x0) / total; return 1.9 + 6 * (1 - (2 * f - 1) * (2 * f - 1)); };
  const intrados = (xx: number) => {
    for (let i = 0; i < n; i++) {
      const d = Math.abs(xx - centres[i]), r = spans[i] / 2;
      if (d < r) return 0.2 + Math.sqrt(r * r - d * d) * 1.3;
    }
    return -1; // a pier: solid down to the water
  };
  const seg = 0.75, ns = Math.ceil(total / seg);
  const zs = z - w / 2, zn = z + w / 2;
  for (let k = 0; k < ns; k++) {
    const xa = x0 + (k * total) / ns, xb = x0 + ((k + 1) * total) / ns;
    const ya = deck(xa), yb = deck(xb);
    const ia = intrados(xa), ib = intrados(xb);
    const ba = ia < 0 ? -0.5 : Math.min(ya - 0.6, ia), bb = ib < 0 ? -0.5 : Math.min(yb - 0.6, ib);
    m.quad([xa, ya, zs], [xb, yb, zs], [xb, yb, zn], [xa, ya, zn], stone);
    // spandrel faces (south seen from the lake, north) cut by the arches
    m.quad([xa, ba, zs], [xb, bb, zs], [xb, yb, zs], [xa, ya, zs], stone);
    m.quad([xb, bb, zn], [xa, ba, zn], [xa, ya, zn], [xb, yb, zn], stone);
    if (ia >= 0 && ib >= 0) m.quad([xa, ba, zn], [xb, bb, zn], [xb, bb, zs], [xa, ba, zs], soffit);
    // white marble balustrades with posts
    m.quad([xa, ya, zs + 0.15], [xb, yb, zs + 0.15], [xb, yb + 1.1, zs + 0.15], [xa, ya + 1.1, zs + 0.15], rail);
    m.quad([xb, yb, zn - 0.15], [xa, ya, zn - 0.15], [xa, ya + 1.1, zn - 0.15], [xb, yb + 1.1, zn - 0.15], rail);
  }
  return { centres, spans, deck };
}

class SummerPalace implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.golden, exposure: 1.05 } }, { at: 0.16, mood: MOODS.sunset }, { at: 0.3, mood: { ...MOODS.dusk, exposure: 1.2 } },
    { at: 0.42, mood: { ...MOODS.blue, exposure: 1.25 } }, { at: 0.54, mood: NIGHT },
    { at: 0.72, mood: NIGHT }, { at: 0.86, mood: { ...MOODS.dawn, exposure: 1.1 } },
  ], L, 225, 125, 30);
  private sky: Sky;
  private hf: Heightfield;
  private water = new Water({ level: 0, body: [0.015, 0.04, 0.05], ripple: 0.45, scale: 8, streak: 0.7, reflect: 0.9 });
  private mesh = new Mesh();
  private flora = new Flora();
  private lights = new Lights(48);
  private boat = canopyBoatMesh(7);
  private rings = makeRings(40);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private towerTop = 0;
  private arches: number[] = [];
  private bridgeDeck: (x: number) => number;
  private corridorLamps: number[][] = [];
  private aimX: number; private panW: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 24, minHFov: 19, minVFov: 20 });
    this.aimX = byAspect(this.cam.aspect, 10, 15);
    this.panW = byAspect(this.cam.aspect, 18, 37);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1000, scale: 700, cover: 0.38, drift: 1, gain: 0.8 }, { alt: 500, scale: 300, cover: 0.22, drift: 2, gain: 0.5 }], moonSize: 2.4 });
    // ---- land: Longevity Hill on the north shore, Nanhu Island, the east shore, the West Causeway, the hills
    const hf = new Heightfield(512, 8, -2300, -1000);
    this.hf = hf;
    hf.each((x, z) => {
      let h = -3;
      const shoreZ = SHORE + 15 * Math.sin(x / 170);
      if (z > shoreZ) h = 1.6;
      const dx = (x - 30) / 520, dz = (z - 470) / 200, q = dx * dx + dz * dz;
      if (q < 1) h = Math.max(h, 1.6 + 62 * Math.pow(1 - Math.sqrt(q), 1.15) * (0.92 + 0.08 * Math.sin(x / 37 + z / 53)));
      if (Math.hypot(x - ISLE[0], z - ISLE[1]) < 40) h = Math.max(h, 2.2);
      if (x > eastShore(z)) h = Math.max(h, 1.6);
      if (Math.abs(x - westCauseway(z)) < 12) h = Math.max(h, 1.3);
      // the Jade Spring Hill and the Western Hills beyond the lake to the west
      const jx = (x + 1350) / 170, jz = (z - 420) / 130, jq = jx * jx + jz * jz;
      if (jq < 1) h = Math.max(h, 52 * Math.pow(1 - jq, 0.8));
      if (x < -1550) h = Math.max(h, 40 + 170 * clamp01((-1550 - x) / 600) * (0.6 + 0.4 * Math.sin(z / 260) * Math.sin(z / 97 + 1)));
      if (z > 900) h = Math.max(h, 1.6 + clamp01((z - 900) / 300) * 30);
      return h;
    });
    hf.paint([
      { ...TERRAIN_MATS.forest, albedo: [0.05, 0.13, 0.07] },
      { ...TERRAIN_MATS.grass, albedo: [0.18, 0.3, 0.14] },
      { ...TERRAIN_MATS.rock, albedo: [0.32, 0.3, 0.33] },
    ], (x, z, h) => (h < 3 ? 1 : x < -1500 ? 2 : 0), 0.3);

    // ---- buildings
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 24; m.wave = [0.25, 3, 120, L];
    const tile = trimmedTile();
    const gold = mat([1, 0.76, 0.3], RAMP.metal, { gloss: 1, wash: 0.25, emit: [0.09, 0.061, 0.014] });
    // the tower's stone base: coursed blocks near, a slowly re-dithered stone grain far (keyed to the face, so a
    // big plain face never holds one letter)
    const brick = greyBrick([0.3, 0.29, 0.28], 0.6);
    const stone: Material = { ...brick, shade: (f, cv) => {
      if (0.6 * f.cpm * 1.5 >= 1.2) { brick.shade!(f, cv); return; }
      const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5);
      const st = Math.floor((f.tt * 24) / f.L + ihash(uc, vc, 2) * 24) % 24;
      const h = ihash(uc, vc, 11 + st);
      f.glyph = vc % 3 === 0 ? (h < 0.5 ? GL.under : GL.dash) : h < 0.3 ? GL.colon : h < 0.55 ? GL.dot : h < 0.7 ? GL.semi : f.glyph;
    } };
    const white = marble(0.6, 1.6, [0.86, 0.85, 0.8]);
    const ridge = ridgeTile([0.95, 0.66, 0.16]);
    // the tower's 20 m stone base, the stepped terraces of the Hall of Dispelling Clouds below it
    const towerFaces = m.nFaces;
    m.box(0, 18, TOWER_Z + 2, 56, 18, 52, stone);
    m.box(0, 36, TOWER_Z + 2, 54, 0.6, 50, white);
    m.box(0, 36, TOWER_Z + 4, 42, 14, 42, stone);
    m.box(0, 50, TOWER_Z + 4, 44, 0.8, 44, white);
    this.towerTop = foxiangGe(m, 0, TOWER_Z + 4, 50.8, tile, gold);
    m.tagFacesFrom(towerFaces, 10);
    m.box(0, 0, TOWER_Z - 32, 70, 13, 30, stone);
    hall(m, { cx: 0, cz: TOWER_Z - 30, y0: 13, bays: 5, bayW: 5, depth: 15, colH: 5.5, roof: 'hipGable', eaves: 2, roofH: 5, overhang: 2, tile, ridgeMat: ridge, chiwen: 1.2, upturn: 0.9, doors: 5 });
    for (const sx of [-1, 1]) hall(m, { cx: sx * 28, cz: TOWER_Z - 33, y0: 13, yaw: sx > 0 ? -Math.PI / 2 : Math.PI / 2, bays: 3, bayW: 4, depth: 9, colH: 4.4, roof: 'hipGable', roofH: 3.4, tile, ridgeMat: ridge, upturn: 0.5, doors: 3 });
    m.box(0, 0, SHORE + 37, 40, 3, 16, white);
    hall(m, { cx: 0, cz: SHORE + 37, y0: 3, bays: 5, bayW: 4.4, depth: 10, colH: 4.8, roof: 'hipGable', roofH: 4, tile, ridgeMat: ridge, chiwen: 0.9, upturn: 0.6, doors: 3 });
    // the memorial archway on the shore: four posts and three little roofs
    const red = columnRed();
    for (const px of [-9, -3, 3, 9]) m.box(px, 0, SHORE + 2, 0.9, 8, 0.9, red, 0, null);
    for (const [cx, w, y] of [[0, 6.2, 8.6], [-6, 5.4, 7.6], [6, 5.4, 7.6]]) {
      m.box(cx, y - 1.4, SHORE + 2, w, 1.4, 1, brackets(), 0, null);
      hipRoof(m, { cx, cz: SHORE + 2, w: w + 1.6, d: 3, eaveY: y, ridgeY: y + 1.6, ridge: w * 0.6, tile, upturn: 0.5 });
    }
    // the Long Corridor along the shore: posts, painted beams, a green tiled gable roof; lamps at night
    const cz = SHORE + 8;
    const post = mat([0.6, 0.12, 0.07], RAMP.timber, {
      twoSided: true, wash: 0.15,
      shade: (f) => {
        const a = fr(f.u / 3.7);
        if (f.v > 2.6) { // painted beam band: blue, green and gold panels
          const k = Math.floor(f.u / 1.85) % 3;
          f.oR *= k === 2 ? 1.4 : 0.25; f.oG *= k === 0 ? 1.8 : k === 1 ? 2.2 : 1.3; f.oB *= k === 0 ? 3.2 : 1.2;
          f.glyph = a < 0.12 ? f.vGlyph : k === 2 ? GL.eq : GL.hash; return;
        }
        if (a < 0.12) { f.glyph = f.vGlyph; return; }
        if (f.v < 0.55) { f.glyph = f.uGlyph; f.oR *= 0.4; f.oG *= 1.3; f.oB *= 0.8; return; } // green bench rail
        f.discard = true;
      },
    });
    const green = glazedTile(TILE_COLORS.green, 0.4);
    for (let k = 0; k < 14; k++) {
      const xa = -380 + k * 54, xb = xa + 54;
      const z0 = cz + 10 * Math.sin(xa / 170), z1 = cz + 10 * Math.sin(xb / 170);
      if (Math.abs((xa + xb) / 2) < 14) continue; // the archway's opening
      m.quad([xa, 1.6, z0], [xb, 1.6, z1], [xb, 4.9, z1], [xa, 4.9, z0], post);
      const yaw = -Math.atan2(z1 - z0, xb - xa);
      gableRoof(m, (xa + xb) / 2, (z0 + z1) / 2 + 2, yaw, 54, 5, 4.9, 6.6, green, null, 0.1, 1.2, 0.3);
      for (const f of [0.25, 0.75]) this.corridorLamps.push([xa + (xb - xa) * f, 4.2, z0 + (z1 - z0) * f - 0.3]);
    }
    // the Marble Boat at the west end: white hull and two decks of pavilions
    {
      const bx = -400, bz = SHORE - 14;
      const deckM = mat([0.82, 0.8, 0.74], RAMP.plaster, { wash: 0.2, shade: (f) => { if (f.lights > 0.25 && fr(f.u / 2) < 0.5 && fr(f.v / 2.4) > 0.35) { f.glyph = GL.hash; f.oR = 1; f.oG = 0.78; f.oB = 0.45; f.wash = 0.4; } else if (fr(f.u / 2) < 0.12) f.glyph = f.vGlyph; } });
      m.box(bx, -0.5, bz, 36, 2.6, 8, white, Math.PI / 2);
      m.box(bx, 2.1, bz, 30, 3, 6.4, deckM, Math.PI / 2);
      m.box(bx, 5.1, bz, 24, 2.8, 5.6, deckM, Math.PI / 2);
      hipRoof(m, { cx: bx, cz: bz, yaw: Math.PI / 2, w: 26, d: 7.2, eaveY: 7.9, ridgeY: 9.6, ridge: 20, tile: glazedTile(TILE_COLORS.grey, 0.4), upturn: 0.4 });
    }
    // the Seventeen-Arch Bridge, Nanhu Island's temple, the Kuoru Pavilion
    const bstone = marble(0.55, 1.3, [0.82, 0.8, 0.75]);
    const b = seventeenArch(m, BX0, BX1, 0, 8, bstone, mat([0.12, 0.12, 0.13], RAMP.stone, { twoSided: true, wash: 0.04 }), balustrade([0.95, 0.94, 0.9]));
    this.arches = b.centres; this.bridgeDeck = b.deck;
    hall(m, { cx: ISLE[0] - 8, cz: ISLE[1] + 14, y0: 2.2, bays: 3, bayW: 3.6, depth: 8, colH: 3.4, roof: 'hipGable', roofH: 3, tile, ridgeMat: ridge, chiwen: 0.8, upturn: 0.6, doors: 3 });
    cylinder(m, ISLE[0], ISLE[1], -0.5, 2.3, 38, 38, 24, stone, null);
    {
      const pw = bp(172, 0, 0), px = pw[0], pz = pw[2];
      m.box(px, 0, pz, 26, 1.4, 26, white);
      // open octagonal pavilion: posts and a dark interior rather than a glowing wall
      cylinder(m, px, pz, 1.4, 6.4, 7.6, 7.6, 8, mat([0.1, 0.07, 0.06], RAMP.timber, { wash: 0.03 }), null);
      for (let k = 0; k < 16; k++) { const a = (TAU * (k + 0.5)) / 16; m.box(px + Math.sin(a) * 8.6, 1.4, pz + Math.cos(a) * 8.6, 0.6, 5, 0.6, columnRed(), a, null); }
      polyRoofRing(m, px, pz, 12.5, 7.5, 6.2, 8.6, 8, glazedTile(TILE_COLORS.grey, 0.4), 0.7);
      cylinder(m, px, pz, 8.6, 10.2, 7.5, 7.5, 8, columnRed(), null);
      polyRoofRing(m, px, pz, 10.5, 0.4, 10, 15.5, 8, glazedTile(TILE_COLORS.grey, 0.4), 0.8);
    }
    // the slim pagoda on the Jade Spring Hill (borrowed scenery)
    for (let k = 0; k < 7; k++) {
      const y = 50 + k * 5.2, r = 3.4 - k * 0.32;
      cylinder(m, -1350, 420, y, y + 4.2, r, r * 0.96, 8, marble(0.9, 2, [0.75, 0.72, 0.66]), null);
      polyRoofRing(m, -1350, 420, r * 1.45, r * 0.8, y + 4, y + 5.2, 8, glazedTile(TILE_COLORS.grey, 0.4), 0.2);
    }

    // ---- willows on every shore, pines on the hill, lotus in the shallows
    const r = rng(o.seed * 11 + 5);
    const fl = this.flora;
    for (let x = -460; x < 420; x += 18 + r() * 14) {
      if (Math.abs(x) < 20) continue;
      fl.add('willow', x, 1.6, SHORE + 15 * Math.sin(x / 170) + 1 + r() * 3, 9 + r() * 4, (r() - 0.5) * 2, 10 + Math.round(x));
    }
    for (let k = 0; k < 10; k++) { const a = (TAU * k) / 10; fl.add('willow', ISLE[0] + Math.sin(a) * 34, 2.2, ISLE[1] + Math.cos(a) * 34, 8 + r() * 3, 0, 300 + k); }
    for (let z = -700; z < 900; z += 22 + r() * 16) fl.add('willow', westCauseway(z) + (r() - 0.5) * 8, 1.3, z, 10 + r() * 4, 0, 400 + Math.round(z));
    for (let z = -500; z < 330; z += 20 + r() * 20) fl.add('willow', eastShore(z) + 6 + r() * 20, 1.6, z, 9 + r() * 4, 0, 900 + Math.round(z));
    for (let k = 0, n = 0; k < 3000 && n < 170; k++) {
      const x = (r() - 0.5) * 1000, z = SHORE + 40 + r() * 330;
      if (Math.abs(x) < 50 && z < TOWER_Z + 40) continue;
      const h = hf.height(x, z);
      if (h < 6) continue;
      fl.add(r() < 0.5 ? 'cypress' : 'broadleaf', x, h, z, 9 + r() * 6, 0, 1500 + n); n++;
    }
    for (let k = 0; k < 70; k++) {
      const x = -330 + r() * 260, z = SHORE - 40 + r() * 32;
      fl.add('lotus', x, 0, z, 1 + r() * 0.6, 0, 3000 + k);
    }
    for (let k = 0; k < 40; k++) fl.add('lotus', ISLE[0] - 90 + r() * 70, 0, ISLE[1] - 50 + r() * 30, 1 + r() * 0.6, 0, 3200 + k);
    fl.windK = 1.8;
    fl.colors = { leaf: [0.2, 0.42, 0.18], leaf2: [0.42, 0.56, 0.2], trunk: [0.26, 0.2, 0.13], flower: [1, 0.5, 0.62] };
    // the camera: a slow glide on a boat-height loop out on the lake, panning across it
    const P: number[][] = [];
    for (let k = 0; k < 10; k++) {
      const a = (TAU * k) / 10;
      P.push([17 + 34 * Math.sin(a), 27 + 5 * Math.sin(2 * a + 1), 104 + 19 * Math.cos(a)]);
    }
    this.path = new LoopPath(P);
  }

  /** Boats on slow loops across the lake. */
  private boatAt(tt: number, k: number, out: number[]) {
    const a = TAU * fract(tt / L + k * 0.29) * (k & 1 ? -1 : 1);
    const cx = [-120, 40, -260, 120][k], cz = [200, 40, 160, -120][k];
    out[0] = cx + [140, 90, 70, 120][k] * Math.sin(a); out[1] = cz + [50, 40, 60, 40][k] * Math.cos(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    // the pan: the target sweeps along the far shore from the Marble Boat past the tower to the bridge
    const tx = this.aimX + this.panW * sway(tt, L, 1, 2, 0.4), ty = 44 + 5 * sway(tt, L, 2, 3, 1);
    cam.lookAt(this.p[0], this.p[1], this.p[2], tx, ty, TOWER_Z);
    const night = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    // the memorable moment: as the sun sets in the west the arches glow gold, the light running along them
    const gold = smooth(0.1, 0.17, tt / L) * (1 - smooth(0.22, 0.3, tt / L));
    if (gold > 0.01) for (let i = 0; i < this.arches.length; i += 2) {
      const run = clamp01(1.6 - Math.abs((tt / L - 0.13) * 16 - i / 8) * 0.8);
      const k = gold * (0.5 + 0.5 * run);
      const q = bp(this.arches[i], 1.2, 0);
      this.lights.add(q[0], q[1], q[2], 2.2 * k, 1.3 * k, 0.4 * k, 9);
    }
    // floodlights on the tower and the halls at night
    for (const [lx, ly, lz, rg] of [[-14, 62, TOWER_Z - 22, 30], [14, 62, TOWER_Z - 22, 30], [0, 82, TOWER_Z - 22, 26], [0, 15, TOWER_Z - 48, 30], [0, 6, SHORE + 20, 25]]) this.lights.add(lx, ly, lz, 1.9 * night, 1.35 * night, 0.6 * night, rg);
    // corridor lamps
    for (let k = 0; k < this.corridorLamps.length; k++) {
      const q = this.corridorLamps[k];
      lantern(cv, cam, s, null, q[0], q[1], q[2], 0.7, night * (0.6 + 0.4 * ihash(k, 3)), [1, 0.32, 0.12], 0.05 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k), k);
    }
    // lamps along the bridge balustrades
    if (night > 0.05) for (let k = 0; k <= 18; k++) {
      const x = BX0 + ((BX1 - BX0) * k) / 18, y = this.bridgeDeck(x) + 1.4;
      const q = bp(x, y, -4);
      glowPoint(cv, cam, q[0], q[1], q[2], GL.o, 1 * night, 0.82 * night, 0.5 * night, 1.2, 0.35);
    }
    // boats with lanterns and wakes
    const tmp = this.tmp;
    for (let k = 0; k < 4; k++) {
      this.boatAt(tt, k, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boatAt(tt + 0.5, k, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      this.boat.draw(cv, cam, s, tt, this.lights, bx, 0.05 * Math.sin((TAU * 19 * tt) / L + k), bz, yaw, 5 + k);
      lantern(cv, cam, s, null, bx + Math.sin(yaw) * 3.6, 1.8, bz + Math.cos(yaw) * 3.6, 0.45, night, [1, 0.4, 0.14], 0, 60 + k);
      wake(this.rings, (u, out) => this.boatAt(u, k, out), tt, 5, 2.2, 0.6);
    }
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 1600, 1);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 3400, grow: 0.02, wave: [0.22, 3, 300, L], tt });
    const fogO = { density: 0.6, mist: 0.25, mistLo: 0, mistHi: 25, mistScale: 220, mistDrift: 1, height: 400, thin: 1.2 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // birds over the lake, and a few egrets low over the water
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.06, 0.06, 0.08];
    flockLoop(cv, cam, tt, L, cam.cyl ? 16 : 10, -60 + 200 * Math.sin(fa * 0.5), 90 + 12 * Math.sin(fa), 300 + 60 * Math.cos(fa * 0.5), 30, bc, 3);
    flockLoop(cv, cam, tt, L, 4, 120 * Math.cos(fa * 0.5), 6, 60 + 40 * Math.sin(fa * 0.5), 12, [0.7, 0.7, 0.68], 9);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.3 + 0.05, s.rim[2] * 0.3 + 0.08], 1, 1.2, 4, [6]);
    cv.shiftGrain(cam, tt, L, (1 << 4) | (1 << 10));
  }
}

export const scene = { id: 'china-summer-palace', name: 'Summer Palace', create: (o: SceneOptions) => new SummerPalace(o) } satisfies SceneDef;
