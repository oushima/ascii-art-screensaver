// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Mount Emei, Sichuan; fetched: Wikipedia "Mount Emei" and "Jinding", trip.com
// and Lonely Planet pages; marked "by eye" where the layout comes from photos and memory, not a fetched source):
// - The Golden Summit (Jinding) at 3,077 m, the edge of the Sheshen cliff: a paved summit plaza with white
//   stone balustrades, the gilded bronze Golden Hall (Huazang temple) with a golden hip roof beside it.
// - The Ten-Directional Samantabhadra (Puxian) stupa-statue: 48 m, 660 t, cast bronze covered in gold leaf
//   (2006); the bodhisattva holds a ruyi sceptre, the other hand in dhyana, and has ten faces (fetched; the
//   sheet's "four-faced" is corrected). By eye and simplified on purpose (three blind checks read a seated
//   figure on a pedestal as Tian Tan): a TALL SLENDER gilt column at the cliff edge, four elephants at its foot,
//   three tiers of four faces round the pillar with crown bands, Samantabhadra on his elephant at the top;
//   white stone elephants line the approach (fetched caption).
// - The "four wonders" of Jinding: sunrise, the sea of clouds, the Buddha's light (the glory: a rainbow ring
//   round the viewer's own shadow on the clouds opposite a low sun) and the "holy lamps" at night.
// - Tibetan macaques take food from visitors (fetched): here on the stair and its balustrade. By eye: the
//   stone stair up the forested south face, pilgrims, the censer, fir forest falling into the clouds, the
//   east face dropping sheer, two gilt double-eave halls on the west side, far snow peaks (Gongga). The glory
//   is held beside the statue over the cloud sea for most of the loop (a moon glory at night): artistic licence.
// - Light: night with the column floodlit gold over a moonlit cloud sea, a cold blue dawn, golden sunrise with
//   the glory on the clouds, a misty morning, golden evening and dusk. Camera: drifting on a closed loop out
//   over the void east of the Sheshen cliff, looking back at the summit above the clouds.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Mesh, Lights, mat, cylinder } from '../kit/mesh.js';
import { balustrade, glazedTile, hall, marble, paving, ridgeTile, terrace } from '../kit/arch.js';
import { Flora } from '../kit/flora.js';
import { figure, flock, lantern, smoke, blob, stroke } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, noise, rng, smooth } from '../kit/core.js';
import { BUDDHA_STYLES, ellipsoid, frame, limb, lotusThrone, seatedBuddha } from '../kit/c04-buddha.js';
import { cloudSea, glory } from '../kit/c04-cloudsea.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const CLOUD_Y = -260;
const EDGE_X = 46, EDGE_Z = 72;
const STATUE = [34, 6]; // the column stands at the cliff edge // the plaza ends at the cliff on the east (+x) and north (+z)

const NIGHT = { ...MOODS.night, key: [0.42, 0.46, 0.64], amb: [0.1, 0.11, 0.17], exposure: 1.45, clouds: [0.2, 0.22, 0.32] };
const STAIR_TOP = -70, STAIR_BOT = -200, STAIR_DROP = 42;
const stairY = (z: number) => -STAIR_DROP * clamp01((STAIR_TOP - z) / (STAIR_TOP - STAIR_BOT));
const DAWN = { ...MOODS.dawn, sunElev: 3, fogDensity: 0.0006 };
const GOLD = { ...MOODS.golden, sunElev: 8, fogDensity: 0.0005 };
const MORN = { ...MOODS.mist, sunElev: 16, fogDensity: 0.0009, key: [0.8, 0.78, 0.7] };

/** An elephant facing -z (local), standing on y = 0, about 5.4 m to the back at scale 1; six tusks (Puxian's). */
function elephant(m: Mesh, x: number, y: number, z: number, yaw: number, s: number, body: ReturnType<typeof mat>, tusk: ReturnType<typeof mat>) {
  const T = frame(x, y, z, yaw, s);
  ellipsoid(m, T, 0, 3.3, 0.3, 1.95, 1.75, 2.6, 16, 10, body);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) limb(m, T, [sx * 1.05, 2.4, sz * 1.5 + 0.3], [sx * 1.05, 0.3, sz * 1.5 + 0.3], 0.78, 0.72, 8, body);
  ellipsoid(m, T, 0, 4.2, -2.6, 1.35, 1.4, 1.2, 14, 9, body);
  // big flared ears, the trunk curling down and forward
  for (const sx of [-1, 1]) ellipsoid(m, T, sx * 1.45, 4.1, -2.2, 0.3, 1.45, 1.25, 10, 7, body);
  limb(m, T, [0, 3.7, -3.6], [0, 2.3, -4.1], 0.48, 0.36, 8, body);
  limb(m, T, [0, 2.3, -4.1], [0, 1.0, -4.0], 0.36, 0.26, 8, body);
  limb(m, T, [0, 1.0, -4.0], [0, 0.9, -4.6], 0.26, 0.2, 8, body);
  for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) limb(m, T, [sx * (0.35 + k * 0.18), 3.55 - k * 0.15, -3.4], [sx * (0.5 + k * 0.25), 2.9 - k * 0.2, -4.6 + k * 0.25], 0.1, 0.05, 5, tusk, false);
  // a saddle cloth (gold edge) under the lotus
  limb(m, T, [0, 5.2, 0.2], [0, 5.3, 0.2], 1.6, 1.6, 12, tusk, false);
}

class MountEmei implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: NIGHT }, { at: 0.13, mood: MOODS.blue }, { at: 0.22, mood: DAWN }, { at: 0.3, mood: GOLD },
    { at: 0.44, mood: MORN }, { at: 0.58, mood: GOLD }, { at: 0.68, mood: MOODS.sunset }, { at: 0.78, mood: MOODS.dusk }, { at: 0.88, mood: NIGHT },
  ], L, 206, 28, 24, 0.55);
  private sky: Sky;
  private hf: Heightfield;
  private near: Heightfield;
  private statue = new Mesh();
  private plaza = new Mesh();
  private flora = new Flora();
  private lights = new Lights(24);
  private path: LoopPath;
  private p = new Float64Array(6);
  private wide: boolean;
  private aimX: number;
  private top: number[];
  private chest: number[];
  private pilgrims: number[][] = [];
  /** Direction of the glory's light: the sun's azimuth, 3 degrees up (fixed: the ring keeps its place). */
  private gdir = [Math.sin((206 * Math.PI) / 180) * Math.cos(0.052), Math.sin(0.052), Math.cos((206 * Math.PI) / 180) * Math.cos(0.052)];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 40, minHFov: 34, minVFov: 40 });
    this.wide = this.cam.cyl;
    this.aimX = byAspect(this.cam.aspect, 0, 8);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1600, scale: 1400, cover: 0.3, drift: 1, gain: 0.5 }], moonSize: 2.6 });
    // ---- far ranges rising out of the cloud sea: fir ridges near, snow peaks on the far horizon
    const hf = new Heightfield(256, 90, -11520, -11520);
    this.hf = hf;
    hf.each(() => -1250);
    hf.ridges(620, 2600, o.seed);
    hf.hills(260, 1500, o.seed + 3);
    const r = rng(o.seed * 17 + 3);
    // the Golden Summit's neighbour ridges: dark forested shoulders that just pierce the clouds
    const peak = (x: number, z: number, R: number, H: number, sharp: number, seed: number) => hf.stamp(x, z, R * 1.3, (q, ang) => {
      const wob = 1 + 0.3 * Math.sin(3 * ang + seed) + 0.15 * Math.sin(5 * ang + seed * 2);
      const qq = q / wob;
      return qq >= 1 ? -1e9 : -1250 + (H + 1250) * Math.pow(1 - Math.pow(qq, sharp), 1.4);
    });
    for (const [x, z, R, H] of [[1300, 2100, 600, -170], [-1600, 2800, 800, -140], [3100, 1500, 700, -200], [-3100, 1300, 600, -190], [2400, 5000, 1300, -60], [-600, 6200, 1100, -120]]) peak(x, z, R, H, 1.3, x * 0.001);
    // the snow giants far to the west / north-west (Gongga): jagged, high, pale
    for (let k = 0; k < 7; k++) {
      const a = -0.75 + k * 0.2 + r() * 0.08, d = 9600 + r() * 900;
      peak(Math.sin(a) * d, Math.cos(a) * d, 650 + r() * 350, 560 + r() * 380 + (k === 3 ? 300 : 0), 0.75, k * 1.7);
    }
    // keep the summit's own column clear (the plaza is a mesh)
    hf.flatten(-1250, (x, z) => 1 - smooth(500, 900, Math.hypot(x, z)));
    hf.paint([{ ...TERRAIN_MATS.forest, albedo: [0.08, 0.2, 0.14] }, { ...TERRAIN_MATS.rock, albedo: [0.36, 0.36, 0.38] }, { ...TERRAIN_MATS.snow, albedo: [0.88, 0.9, 0.96] }],
      (_x, _z, h, slope) => (h > 60 ? 2 : h > -60 || slope > 0.85 ? 1 : 0), 0.2);

    // ---- the summit itself: a forested mound falling into the clouds, the stone stair cut up its south face
    const nh = new Heightfield(256, 4, -540, -560);
    this.near = nh;
    nh.each((x, z) => {
      const rr = Math.hypot((x + 30) * 0.9, z * 1.05);
      let h = rr < 95 ? -1.5 : -1.5 - 0.42 * (rr - 95) - 25 * smooth(95, 300, rr) * noise(x / 60 + 3, z / 60);
      // the east face is the Sheshen cliff: a sheer drop past the balustrade
      if (x > EDGE_X + 2) h = Math.min(h, -1.5 - 6 * (x - EDGE_X) - 200 * smooth(EDGE_X, EDGE_X + 40, x));
      if (Math.abs(x) < 9 && z < STAIR_TOP + 2 && z > STAIR_BOT - 6) h = Math.min(h, stairY(z) - 1.2);
      return Math.max(-420, h);
    });
    nh.paint([{ ...TERRAIN_MATS.forest, albedo: [0.1, 0.27, 0.15] }, { ...TERRAIN_MATS.rock, albedo: [0.34, 0.33, 0.32] }, { ...TERRAIN_MATS.forest, albedo: [0.16, 0.34, 0.16] }],
      (x, z, h, slope) => (slope > 0.82 ? 1 : noise(x / 40, z / 40) > 0.55 ? 2 : 0), 0.3);
    // ---- the statue: a TALL SLENDER gilt column at the cliff edge (round 4 after three blind checks confused a
    // seated figure on a pedestal with Tian Tan): a plinth with four elephants at the foot, a square pedestal, a
    // slender pillar ringed with three tiers of four faces each (the ten-directional faces), crown bands between
    // the tiers, and on top Samantabhadra on his elephant. Overall about 48 m high and 8 m wide.
    const S = this.statue;
    S.tag = 4; S.loop = L; S.shimmer = 26; S.wave = [0.27, 5, 40, L];
    const gold = BUDDHA_STYLES.gold;
    const stone = marble(0.8, 2.2, [0.82, 0.8, 0.75]);
    const goldM = mat(gold.albedo, RAMP.metal, { gloss: 0.8, wash: 0.2, shade: (f) => { if (f.cpm * 1.2 > 1.6 && fract(f.v / 1.2) < 0.15) f.glyph = f.uGlyph; } });
    const whiteE = mat([0.97, 0.88, 0.61], RAMP.marble, { wash: 0.23, gloss: 0.4, emit: [0.12, 0.094, 0.043] });
    const stoneE = mat([0.86, 0.85, 0.82], RAMP.marble, { wash: 0.16, gloss: 0.15 });
    void stoneE;
    const [SX, SZ] = STATUE;
    S.box(SX, 0, SZ, 15, 1.6, 15, stone);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      elephant(S, SX + Math.sin(a) * -5.1, 1.6, SZ + Math.cos(a) * -5.1, a, 1.22, whiteE, goldM);
    }
    S.box(SX, 1.6, SZ, 5.2, 8, 5.2, goldM, Math.PI / 4, goldM);
    cylinder(S, SX, SZ, 9.6, 36, 2.4, 1.9, 12, goldM, goldM);
    // three tiers of four faces round the pillar, turned 45 degrees from tier to tier, with crown bands
    const faceM = (cx: number, cy: number, cz: number, yaw: number, r: number) => mat(gold.albedo, RAMP.metal, {
      gloss: 0.7, wash: 0.2,
      shade: (f) => {
        const dx = f.x - cx, dz = f.z - cz, c = Math.cos(yaw), sn = Math.sin(yaw);
        const x = (dx * c - dz * sn) / r, y = (f.y - cy) / r, z = (dx * sn + dz * c) / r;
        if (z > -0.45 || r * f.cpm < 2.5) return;
        const ax = Math.abs(x);
        const d = (g: number, k: number) => { f.glyph = g; f.oR *= k; f.oG *= k; f.oB *= k; };
        if (ax > 0.15 && ax < 0.55 && Math.abs(y - 0.12) < 0.09) d(GL.dash, 0.4);
        else if (ax > 0.15 && ax < 0.6 && Math.abs(y - 0.35) < 0.08) d(GL.under, 0.6);
        else if (ax < 0.1 && y < 0.05 && y > -0.25) d(GL.pipe, 1.15);
        else if (ax < 0.25 && Math.abs(y + 0.45) < 0.08) d(GL.tilde, 0.45);
      },
    });
    const tiers = [[14.5, 0], [21.5, Math.PI / 4], [28.5, 0]];
    for (const [ty, rot] of tiers) {
      for (let k = 0; k < 4; k++) {
        const a = rot + (k * Math.PI) / 2;
        const hx = SX + Math.sin(a) * -2.3, hz = SZ + Math.cos(a) * -2.3, r = 1.9;
        ellipsoid(S, frame(0, 0, 0, 0), hx, ty, hz, r, r * 1.3, r * 1.05, 12, 8, faceM(hx, ty, hz, a, r));
      }
      cylinder(S, SX, SZ, ty + 2.4, ty + 3.4, 3.6, 3.1, 12, goldM, goldM);
      // crown points on the band
      for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4 + rot; S.quad([SX + Math.sin(a - 0.2) * 3.1, ty + 3.4, SZ + Math.cos(a - 0.2) * 3.1], [SX + Math.sin(a + 0.2) * 3.1, ty + 3.4, SZ + Math.cos(a + 0.2) * 3.1], [SX + Math.sin(a) * 3.3, ty + 4.6, SZ + Math.cos(a) * 3.3], null, { ...goldM, twoSided: true }); }
    }
    // the top: Samantabhadra seated on his elephant, small against the column
    elephant(S, SX, 36, SZ, 0, 0.75, whiteE, goldM);
    const b = seatedBuddha(S, { x: SX, y: 36 + 4.1, z: SZ + 0.2, H: 7, pose: 'lotus', mudra: 'ruyi', hair: 'crown', style: gold, detail: 0.6 });
    this.top = b.top; this.chest = [SX, 24, SZ];
    // ---- the plaza: paving to the cliff edge, balustrades along the edge, the Golden Hall, the censer
    const P = this.plaza;
    P.tag = 5; P.loop = L; P.shimmer = 12; P.wave = [0.25, 3, 60, L];
    for (let k = 0; k < 10; k++) { const z = STAIR_TOP - 4 - (k >> 1) * 26; P.box((k & 1 ? 1 : -1) * 6.5, stairY(z), z, 0.3, 3, 0.3, mat([0.2, 0.18, 0.16], RAMP.stone), 0, null); }
    // the paving in tiles (a single huge face partly under the eye is bounded badly and leaves holes)
    const pave = paving([0.26, 0.25, 0.24], 1.6);
    for (let x0 = -114; x0 < EDGE_X; x0 += 32) for (let z0 = STAIR_TOP; z0 < EDGE_Z; z0 += 35.5) {
      const x1 = Math.min(EDGE_X, x0 + 32), z1 = Math.min(EDGE_Z, z0 + 35.5);
      P.quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], pave, 0, [x0, z0, x1, z0, x1, z1]);
    }
    const rail = balustrade([0.92, 0.9, 0.85]);
    for (let z = STAIR_TOP; z < EDGE_Z; z += 26) P.quad([EDGE_X, 0, z], [EDGE_X, 0, z + 26], [EDGE_X, 1.15, z + 26], [EDGE_X, 1.15, z], rail);
    for (let x = -114; x < EDGE_X; x += 26) P.quad([x + 26, 0, EDGE_Z], [x, 0, EDGE_Z], [x, 1.15, EDGE_Z], [x + 26, 1.15, EDGE_Z], rail);
    // the cliff below the edge (seen on wide screens and when the camera turns)
    const rock = mat([0.3, 0.29, 0.3], RAMP.rock, { wash: 0.08, shade: (f) => { if (fract(f.u / 7) < 0.2) f.glyph = f.vGlyph; } });
    void rock;
    // the south edge of the plaza: a retaining wall either side of the stair head
    P.quad([-114, -14, STAIR_TOP], [-7, -14, STAIR_TOP], [-7, 0, STAIR_TOP], [-114, 0, STAIR_TOP], stone);
    P.quad([7, -14, STAIR_TOP], [EDGE_X, -14, STAIR_TOP], [EDGE_X, 0, STAIR_TOP], [7, 0, STAIR_TOP], stone);
    // the stone stair: 130 m of flights up the south face, with balustrades
    const stepM = mat([0.6, 0.58, 0.54], RAMP.stone, { wash: 0.14, shade: (f) => { const q = fract(f.v / 0.5); f.glyph = q < 0.3 ? f.uGlyph : q < 0.55 ? GL.colon : f.glyph; } });
    const run = Math.hypot(STAIR_TOP - STAIR_BOT, STAIR_DROP);
    P.quad([-7, -STAIR_DROP, STAIR_BOT], [7, -STAIR_DROP, STAIR_BOT], [7, 0, STAIR_TOP], [-7, 0, STAIR_TOP], stepM, 0, [-7, 0, 7, 0, 7, run]);
    for (const sx of [-1, 1]) {
      const a = [sx * 7, -STAIR_DROP, STAIR_BOT], bb = [sx * 7, 0, STAIR_TOP], c = [sx * 7, 1.1, STAIR_TOP], d = [sx * 7, 1.1 - STAIR_DROP, STAIR_BOT];
      if (sx > 0) P.quad(a, bb, c, d, rail); else P.quad(bb, a, d, c, rail);
    }
    // the Golden Hall: gilded walls and a double-eave golden hip roof on a stone terrace
    const gtile = { ...glazedTile([1.0, 0.74, 0.26]), emit: [0.18, 0.14, 0.038] };
    const hy = terrace(P, { cx: -42, cz: 22, tiers: [{ w: 30, d: 24, h: 1.6 }], stone, railH: 0.9, stairW: 6 });
    const goldHall = { y0: hy, bays: 5, bayW: 4.4, depth: 15, colH: 7, roof: 'hip' as const, eaves: 2 as const, roofH: 8.5, overhang: 2.4, tile: gtile, ridgeMat: ridgeTile([1, 0.78, 0.3]), chiwen: 1.6, beasts: 5, upturn: 1.6, wall: mat([0.75, 0.52, 0.2], RAMP.metal, { gloss: 0.6, wash: 0.2 }), column: mat([0.8, 0.56, 0.22], RAMP.timber, { gloss: 0.5 }), porch: 1.6 };
    // the second gilt hall on the east side, so the statue stands between two golden double-eave roofs
    terrace(P, { cx: -44, cz: -30, yaw: Math.PI / 2, tiers: [{ w: 27, d: 22, h: 1.6 }], stone, railH: 0.9, stairW: 6 });
    hall(P, { ...goldHall, cx: -44, cz: -30, yaw: Math.PI / 2, bays: 5, bayW: 4 });
    hall(P, { cx: -42, cz: 22, y0: hy, bays: 5, bayW: 4.6, depth: 15, colH: 7, roof: 'hip', eaves: 2, roofH: 8.5, overhang: 2.2, tile: gtile, ridgeMat: ridgeTile([1, 0.78, 0.3]), chiwen: 1.4, beasts: 5, upturn: 1.4, wall: mat([0.75, 0.52, 0.2], RAMP.metal, { gloss: 0.6, wash: 0.2 }), column: mat([0.8, 0.56, 0.22], RAMP.timber, { gloss: 0.5 }), porch: 1.6 });
    // the bronze censer (a ding on three legs) on the axis before the statue
    const bronze = mat([0.36, 0.28, 0.18], RAMP.metal, { gloss: 0.5, wash: 0.12 });
    S.box(0, 0, -40, 3.2, 2.4, 3.2, bronze, 0.3, bronze);
    S.box(0, 2.4, -40, 2.2, 1.6, 2.2, bronze, 0.3, null);
    // fir trees on the west side of the plaza and below the north edge
    for (let k = 0; k < 18; k++) {
      const x = -112 + r() * 26, z = -60 + r() * 120;
      if (Math.abs(x + 42) < 20 && Math.abs(z - 22) < 16) continue;
      this.flora.add(r() < 0.6 ? 'cypress' : 'pine', x, 0, z, 9 + r() * 8, 0, k);
    }
    // fir and rhododendron forest down the slopes of the summit, either side of the stair
    for (let k = 0; k < 110; k++) {
      const x = -160 + r() * 210, z = -260 + r() * 200;
      if (Math.abs(x) < 13 || (z > STAIR_TOP - 4 && x > -116)) continue;
      const h = nh.height(x, z);
      if (h < -160 || h > -12) continue; // down the slopes only (the camera walks the plaza and the stair)
      this.flora.add(r() < 0.55 ? 'cypress' : r() < 0.6 ? 'pine' : 'broadleaf', x, h, z, 7 + r() * 9, 0, 100 + k);
    }
    this.flora.colors = { leaf: [0.08, 0.24, 0.16], leaf2: [0.16, 0.34, 0.2], trunk: [0.22, 0.16, 0.12], flower: [1, 1, 1] };
    for (let k = 0; k < 10; k++) this.pilgrims.push([r(), r(), r()]);
    // the camera: a slow closed climb along the plaza (out of the morning mist and back), always facing the statue
    // the camera: out over the void east of the Sheshen cliff, drifting on a closed loop and looking back at the
    // summit, so the cliff face drops into the cloud sea below the column and the temple roofs
    this.path = new LoopPath([[132, 30, -87], [153, 35, -18], [139, 33, 67], [119, 27, 53], [110, 28, -41]]);
  }

  /** A macaque: hunched body, head, curled tail; sits or walks along the rail (pose 0..1). */
  private monkey(s: ReturnType<Timeline['at']>, x: number, y: number, z: number, h: number, walk: number, face: number) {
    const cv = this.cv, cam = this.cam;
    const col = [0.42, 0.34, 0.26];
    blob(cv, cam, s, x, y + h * 0.45, z, h * 0.32, col, RAMP.foliage, 31, 1.15, 0.2, 1.1, 0.1);
    blob(cv, cam, s, x + face * h * 0.28, y + h * 0.8, z, h * 0.17, [0.5, 0.4, 0.32], RAMP.stone, 32, 1, 0.05, 1.2, 0.1);
    const sw = Math.sin(walk * TAU) * 0.15 * h;
    stroke(cv, cam, x - face * h * 0.25, y + h * 0.35, z, x - face * h * 0.55, y + h * 0.1 + sw, z, col[0] * 0.8, col[1] * 0.8, col[2] * 0.8);
    stroke(cv, cam, x + face * h * 0.15, y + h * 0.25, z, x + face * h * 0.2 + sw, y, z, col[0], col[1], col[2]);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    // phase offset: the night hours find the camera up on the plaza beside the statue and the cloud sea, the
    // stair climb falls in the day
    this.path.at(tt / L + 0.45, this.p);
    // during the glory the portrait framing turns towards it (the wide framings hold it beside the statue)
    // the glory: physically it needs a low light behind the viewer; here the ring rides on the cloud tops for
    // most of the loop (by day from the sun's side, at night as a faint moon glory), with its light held 3 degrees
    // up so it sits on the clouds just below the horizon (artistic licence, reported)
    const gs = (1 - s.night) * (0.65 + 0.35 * smooth(0.4, 3, s.sunElev) * (1 - smooth(10, 20, s.sunElev))) + s.night * 0.45;
    const tz = STATUE[1] + 10 * sway(tt, L, 2, 3, 0.4) - byAspect(this.cam.aspect, 0, 14), ty = 17 + 4 * sway(tt, L, 1, 3, 1.3);
    cam.lookAt(this.p[0], this.p[1], this.p[2], STATUE[0] - 10, ty, tz);
    void gs;
    const night = s.lights;
    this.lights.clear();
    if (night > 0.02) {
    // floodlights at the plinth wash the gold upwards at night ("holy lamps"), lamps in the hall
    for (const [lx, ly, lz] of [[12, 3, 0], [10, 20, -6], [10, 20, 6], [9, 38, 0], [-8, 3, -8], [-8, 3, 8]]) this.lights.add(STATUE[0] + lx, ly, STATUE[1] + lz, 1.3 * night, 0.9 * night, 0.42 * night, 30);
    this.lights.add(-42, 4, 10, 1.2 * night, 0.7 * night, 0.3 * night, 22);
    this.lights.add(-30, 4, -30, 1.2 * night, 0.7 * night, 0.3 * night, 22);
    }
    // palace lamps on posts along the approach (the summit's lamps at night)
    for (let k = 0; k < 10; k++) {
      const lx = (k & 1 ? 1 : -1) * 6.5, lz = STAIR_TOP - 4 - (k >> 1) * 26;
      lantern(cv, cam, s, this.lights, lx, stairY(lz) + 3.4, lz, 0.8, night, [1, 0.62, 0.25], 0.05 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k), k);
    }
    this.statue.draw(cv, cam, s, tt, this.lights);
    this.plaza.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 600, 1);
    // pilgrims walking slow circuits on the plaza, a few bowing at the censer
    const pc = [0.18 + 0.2 * night, 0.15 + 0.15 * night, 0.14 + 0.1 * night];
    for (let k = 0; k < this.pilgrims.length; k++) {
      const q = this.pilgrims[k];
      const a = TAU * (fract(tt / L * (k % 2 ? 1 : -1) + q[0]));
      const rr = 30 + q[1] * 30;
      figure(cv, cam, s, Math.sin(a) * rr, 0, -20 + Math.cos(a) * rr * 0.7, 1.7, pc, fract((tt * 23) / L + q[2]), false, 0);
    }
    // macaques on the east balustrade: two sit, one walks along the rail and back each loop (a closed circuit)
    // pilgrims climbing and coming down the stair
    for (let k = 0; k < 8; k++) {
      const q = fract((tt * (k % 3 ? 1 : 2)) / L + ihash(k, 4));
      const z = k & 1 ? STAIR_BOT + (STAIR_TOP - STAIR_BOT) * q : STAIR_TOP - (STAIR_TOP - STAIR_BOT) * q;
      if (q < 0.04 || q > 0.96) continue;
      figure(cv, cam, s, (ihash(k, 6) - 0.5) * 10, stairY(z), z, 1.7, pc, fract((tt * 40) / L + k * 0.3), false, 0);
    }
    // macaques on the stair: one walks up and down the balustrade, two sit on it, one begs on the steps
    const mw = fract(tt / L);
    const mz = -150 + 40 * Math.sin(TAU * mw);
    this.monkey(s, 7, stairY(mz) + 1.1, mz, 0.8, fract(tt * 40 / L), Math.cos(TAU * mw) > 0 ? 1 : -1);
    this.monkey(s, -7, stairY(-120) + 1.1, -120 + 2 * Math.sin(TAU * 3 * tt / L), 0.75, 0, 1);
    this.monkey(s, 7, stairY(-104) + 1.1, -104, 0.7, 0, -1);
    this.monkey(s, -3 + 2 * Math.sin(TAU * 2 * tt / L), stairY(-170), -170, 0.7, fract(tt * 20 / L), Math.cos(TAU * 2 * tt / L) > 0 ? 1 : -1);
    // and the bold ones by the censer, one sitting on its rim, one walking round it (in front of the camera)
    this.monkey(s, 1.4 + 0.3 * Math.sin(TAU * 2 * tt / L), 4.0, -41.2, 0.75, 0, Math.sin(TAU * 2 * tt / L) > 0 ? 1 : -1);
    const ma = TAU * tt / L * 2;
    this.monkey(s, 5.5 * Math.cos(ma), 0, -40 + 5.5 * Math.sin(ma), 0.7, fract(tt * 30 / L), Math.sin(ma) > 0 ? -1 : 1);
    // incense from the censer
    const inc = [0.55 + 0.3 * night, 0.5 + 0.25 * night, 0.45 + 0.2 * night];
    smoke(cv, cam, tt, L, 0, 4.2, -40, 14, inc, 12, 3);
    smoke(cv, cam, tt, L, 0.8, 4.2, -39.5, 10, inc, 8, 9);
    drawTerrain(cv, cam, this.near, s, { near: 2, far: 520, grow: 0.015, wave: [0.2, 3, 200, L], tt, tag: 2 });
    drawTerrain(cv, cam, this.hf, s, { near: 500, far: 11000, grow: 0.022, gain: 0.9, wave: [0.2, 3, 3000, L], tt, tag: 2 });
    cloudSea(cv, cam, s, tt, L, { y: CLOUD_Y, scale: 320, drift: 1, fade: 9000, letters: 0.5, tag: 7, gain: 1.05 + 1.6 * s.night });
    // the glory: once the sun is up behind the viewer, round the viewer's shadow on the clouds
    atmosphere(cv, cam, s, tt, L, { density: 0.6, height: 600, mist: 0.6, mistLo: -60, mistHi: -10, mistScale: 70, mistDrift: 1, drop: 0.92 }, false);
    this.sky.draw(cv, cam, s, tt);
    // the glory: the sun just up behind the viewer, round the viewer's shadow on the cloud tops at the horizon
    // the glory's centre: just below the horizon, beside the statue over the open cloud sea on the cliff side
    {
      const a = cam.yaw + byAspect(cam.aspect, 0.22, 0.36), e = -0.16;
      const gd = this.gdir;
      gd[0] = -Math.sin(a) * Math.cos(e); gd[1] = -Math.sin(e); gd[2] = -Math.cos(a) * Math.cos(e);
      glory(cv, cam, s, tt, L, gs, 7, 9, gd);
    }
    // choughs over the cliff edge
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.6] : [0.06, 0.06, 0.08];
    flock(cv, cam, tt, L, this.wide ? 12 : 7, 80 + 40 * Math.sin(fa), 30 + 8 * Math.sin(fa * 1.5), 20 + 50 * Math.cos(fa), 18, bc, 4);
    atmosphere(cv, cam, s, tt, L, { density: 0.6, height: 600, mist: 0.6, mistLo: -60, mistHi: -10, mistScale: 70, mistDrift: 1, drop: 0.92 });
    // a warm halo round the gold at night and at sunrise
    if (cam.project(this.chest[0], this.chest[1] + 6, this.chest[2])) {
      const k = 0.1 * night + 0.06 * gs;
      cv.washGlow(cam.sx, cam.sy, 26 * cam.ppm, 1 * k, 0.7 * k, 0.3 * k, true);
    }
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.26 + 0.05, s.rim[2] * 0.2 + 0.04], 1, 1.15, 4, [6, 7]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 5));
    void this.top; void ihash; void clamp01; void GL;
  }
}

export const scene = { id: 'china-mount-emei', name: 'Mount Emei', create: (o: SceneOptions) => new MountEmei(o) } satisfies SceneDef;
