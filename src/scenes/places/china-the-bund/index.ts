// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (The Bund, Zhongshan East 1st Road, Shanghai; facts from Wikipedia "The Bund",
// "Custom House, Shanghai", travelchinaguide's Bund architecture pages and China Daily):
// - About 1.6 km of waterfront on the west bank of the Huangpu from Yan'an Road (south) to the Waibaidu Bridge
//   over Suzhou Creek (north), lined by 52 buildings (1900s-1930s, eclectic, neoclassical, Baroque revival and
//   art deco) in light brownish-grey stone, floodlit warm gold at night; a ten-lane road, then the raised flood
//   wall promenade (built after the 1970s-80s floods) and the river, about 400 m wide.
// - From south to north the landmarks encoded: the domed HSBC Building (No. 12, 1923, a wide neoclassical block
//   with a central dome on a drum), the Customs House (No. 13, 1927) with its clock tower of about 80-90 m and
//   a clock modelled on Big Ben, Sassoon House / Peace Hotel (Nos. 19-20, 1929, art deco with the steep green
//   pyramid roof, the Bund's most recognisable top; 77 m recalled, not fetched), the "stunted" Bank of China
//   (No. 23, 1937, kept lower than Sassoon House, crowned with a Chinese hip roof; 15 storeys recalled), with
//   5-9 storey banks between. The HSBC dome on its drum and its size are recalled from photographs.
// - Across the water Lujiazui glows: the Oriental Pearl Tower (pink spheres) about 0.25 km north and 0.4 km east
//   of the foot of Nanjing Road, Jin Mao, SWFC and Shanghai Tower further south-east (positions as in the
//   Lujiazui pilot). Heights of the minor buildings, widths and gaps are by eye from photographs.
// - View: from the promenade looking north down the row (the row is the hero, Pudong the backdrop on the right);
//   blue hour into night; cruise boats with light strips and barge trains, walkers, cars on the road, and once
//   per loop the Customs House clock chimes and pigeons lift off its tower.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat, sphere, cylinder, extrude, tube, ledShow } from '../kit/mesh.js';
import { curtainWall, glazedTile, hipRoof, metal, TILE_COLORS } from '../kit/arch.js';
import { Water, makeRings } from '../kit/water.js';
import { bargeMesh, beacon, cruiseMesh, figure, flock, glowPoint, lightTrail, wake } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';
import { clockStage, copperRoof, dome, floodFacade, pyramid } from '../kit/china-the-bund-solids.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.52, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
// world: x runs north along the Bund (0 = Yan'an Road), z runs WEST (so east, Pudong, is at -z and on the right
// when looking north), y up. Facades stand at z = 0 and the buildings extend to +z.
const PROM0 = 52, PROM1 = 80, PROM_Y = 3.2, BANK = 470;
const PEARL = [1070, -545], JINMAO = [580, -1130], SHT = [390, -1090], SWFC = [520, -1260];
const CUSTOMS_X = 640, CLOCK_Y = 62;

const NIGHT = { ...MOODS.night, horizon: [0.07, 0.06, 0.11], glow: [0.1, 0.07, 0.1], fog: [0.06, 0.055, 0.1], fogDensity: 0.0007, exposure: 1.2 };
const BLUE = { ...MOODS.blue, zenith: [0.02, 0.035, 0.11], horizon: [0.12, 0.13, 0.24], lights: 1 };
const DUSK = { ...MOODS.dusk, lights: 0.95, horizon: [0.26, 0.13, 0.17] };

class Bund implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([{ at: 0, mood: DUSK }, { at: 0.14, mood: BLUE }, { at: 0.36, mood: NIGHT }, { at: 0.78, mood: BLUE }], L, 260, 150, 36);
  private sky: Sky;
  private row = new Mesh();
  private pudong = new Mesh();
  private ground = new Mesh();
  private water = new Water({ level: 0, body: [0.02, 0.035, 0.06], ripple: 0.8, scale: 8, streak: 1, reflect: 0.92, reflectDown: 0.05, mask: (_x, z) => (z < -PROM1 && z > -BANK ? 1 : 0) });
  private boat = cruiseMesh(46, 10, [0.3, 0.3, 0.34], [0.8, 0.3, 0.12]);
  private boat2 = cruiseMesh(34, 8, [0.32, 0.26, 0.22], [0.2, 0.4, 0.8]);
  private barge = bargeMesh(50, 10);
  private rings = makeRings(40);
  private lights = new Lights(32);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private beacons: number[][] = [];
  private lamps: number[] = [];
  private road: number[][]; private road2: number[][];
  private aimK: number;
  private river: LoopPath; private riverK: number; private q = new Float64Array(6);

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 32, minHFov: 27, minVFov: 34 });
    // portrait: a longer lens on the landmark cluster that pans slowly out to the Pearl and back
    this.aimK = byAspect(this.cam.aspect, 0, 1);
    this.sky = new Sky(L, { seed: o.seed, starDensity: 5, clouds: [{ alt: 600, scale: 500, cover: 0.32, drift: 1, gain: 0.55 }] });
    this.buildRow();
    this.buildPudong(o.seed);
    // ground: the road, the raised promenade with its flood wall, the Pudong bank
    const G = this.ground;
    G.tag = 6; G.loop = L;
    const asphalt = mat([0.07, 0.07, 0.08], RAMP.stone, {
      wash: 0.05, dither: 0.3,
      shade: (f) => {
        // lane dashes along the road (object-anchored), sodium sheen near the kerbs
        const lane = Math.abs((f.v % 9) - 4.5);
        if (f.cpm * 3 > 1 && lane < 0.25 && fract(f.u / 9) < 0.5) { f.glyph = GL.dash; f.oR += 0.12; f.oG += 0.1; f.oB += 0.08; }
        else if (f.lum < 0.2) f.glyph = 0;
      },
    });
    // big ground faces are cut into 100 m tiles: a face that passes under the eye is bounded by sampling its edges,
    // and a long edge sampled sparsely misses the part right below the camera
    for (let x = -1500; x < 1900; x += 100) G.quad([x, 0, -PROM0], [x + 100, 0, -PROM0], [x + 100, 0, 6], [x, 0, 6], asphalt);
    const paving = mat([0.11, 0.105, 0.1], RAMP.stone, {
      wash: 0.05, dither: 0.6,
      shade: (f) => {
        // granite slabs: joints across the promenade every 3 m; lamplight pools every 25 m
        const pool = Math.exp(-Math.pow((fract(f.u / 25 + 0.5) - 0.5) * 25 / 4, 2) - Math.pow(f.v - 1.5, 2) / 40) * f.lights;
        f.oR = Math.min(1, f.oR + 0.6 * pool); f.oG = Math.min(1, f.oG + 0.45 * pool); f.oB = Math.min(1, f.oB + 0.25 * pool); f.wash = 0.05 + 0.3 * pool;
        if (f.cpm * 3 >= 2 && fract(f.u / 3) < 0.1) f.glyph = f.vGlyph;
        else if (pool > 0.2) f.glyph = pool > 0.5 ? GL.colon : GL.dot;
        else if (f.lum < 0.15) f.glyph = ihash(Math.floor(f.u), Math.floor(f.v)) < 0.3 ? GL.dot : 0;
      },
    });
    // the flood wall: granite courses, warm lamplight spilling down its river face every 25 m
    const wallM = mat([0.3, 0.28, 0.26], RAMP.stone, {
      wash: 0.12,
      shade: (f, cv) => {
        const pool = f.lights * (0.35 + 0.65 * Math.exp(-Math.pow((fract(f.u / 25 + 0.5) - 0.5) * 25 / 5, 2)));
        cv.tone(f.R + 0.5 * pool, f.G + 0.38 * pool, f.B + 0.22 * pool, 1.1);
        f.oR = cv.tr; f.oG = cv.tg; f.oB = cv.tb;
        if (f.cpm * 0.9 / 1.5 > 1 && fract(f.v / 0.9) < 0.15) f.glyph = GL.under;
        else f.glyph = fract(f.u / 1.8 + (Math.floor(f.v / 0.9) & 1) * 0.5) < 0.12 && f.cpm > 1.2 ? GL.pipe : cv.tl > 0.25 ? GL.colon : GL.dot;
      },
    });
    for (let x = -1500; x < 1900; x += 100) G.box(x + 50, 0, -(PROM0 + PROM1) / 2, 100, PROM_Y, PROM1 - PROM0, wallM, 0, paving);
    // the river-side parapet of the flood wall: a low lit balustrade
    const rail = mat([0.55, 0.52, 0.46], RAMP.marble, { wash: 0.15, twoSided: true, shade: (f) => { const a = fract(f.u / 2.4); f.glyph = a < 0.12 ? GL.pipe : f.v > 0.8 ? GL.eq : (Math.floor(f.u * f.cpm) & 1) ? GL.colon : GL.dot; } });
    for (let x = -1500; x < 1900; x += 100) G.quad([x, PROM_Y, -(PROM1 - 0.3)], [x + 100, PROM_Y, -(PROM1 - 0.3)], [x + 100, PROM_Y + 1.2, -(PROM1 - 0.3)], [x, PROM_Y + 1.2, -(PROM1 - 0.3)], rail, 0);
    const bankM = mat([0.05, 0.05, 0.06], RAMP.stone, { wash: 0.04, shade: (f) => { if (f.lum < 0.25) f.glyph = 0; } });
    G.quad([-1500, 0, -2600], [2600, 0, -2600], [2600, 0, -BANK], [-1500, 0, -BANK], bankM);
    for (let x = -600; x <= 1800; x += 25) this.lamps.push(x);
    this.road = [[-900, 0.6, -14], [1900, 0.6, -14], [1900, 0.6, -32], [-900, 0.6, -32]];
    this.road2 = [[-1400, 1, -BANK - 25], [2400, 1, -BANK - 25], [2400, 1, -BANK - 32], [-1400, 1, -BANK - 32]];
    // the camera: a slow closed glide north along the promenade, out over the river's edge and back
    this.path = new LoopPath([[10, 9, -66], [200, 12, -69], [280, 17, -105], [170, 22, -165], [30, 15, -130]]);
    // ordinary screens: a glide out on the river, a three-quarter view back at the facades (the row fills the
    // frame, Pudong only enters at the right edge when the aim swings east)
    this.river = new LoopPath([[-130, 22, -150], [70, 26, -140], [210, 30, -175], [100, 36, -215], [-70, 28, -200]]);
    this.riverK = this.cam.cyl ? 0 : this.aimK;
  }

  private buildRow() {
    const M = this.row;
    M.tag = 4; M.loop = L; M.shimmer = 24; M.wave = [0.16, 3, 160, L];
    const flood = [1.7, 1.25, 0.75];
    const roofM = mat([0.12, 0.11, 0.1], RAMP.stone, { wash: 0.06 });
    // per building: x0, width, height, depth, storey, tone (stone colour variation), features
    type B = { x: number; w: number; h: number; d?: number; st?: number; c?: number[]; base?: number; giant?: number[] | null; top?: string };
    const S = [0.62, 0.56, 0.46], S2 = [0.66, 0.6, 0.5], S3 = [0.55, 0.52, 0.47], BR = [0.5, 0.34, 0.26];
    const list: B[] = [
      { x: 0, w: 42, h: 34, c: S, top: 'attic2', giant: [8, 26] }, // No. 1
      { x: 46, w: 40, h: 30, c: S2, top: 'cupolas', giant: [7, 24] }, // No. 2 Shanghai Club
      { x: 90, w: 34, h: 33, c: S, top: 'cornerDome' }, // No. 3 Union Building
      { x: 140, w: 24, h: 28, c: S3 }, // No. 5
      { x: 168, w: 20, h: 21, c: BR, top: 'gables' }, // No. 6
      { x: 192, w: 26, h: 23, c: S2, top: 'cupolas', giant: [6, 18] }, // No. 7
      { x: 222, w: 16, h: 17, c: BR, top: 'gables' }, // No. 9
      { x: 258, w: 30, h: 26, c: S, giant: [6, 20] }, // No. 11
      { x: 300, w: 100, h: 30, d: 60, c: S2, top: 'hsbc', giant: [8, 25] }, // No. 12 HSBC
      { x: 404, w: 52, h: 36, d: 50, c: S, top: 'customs', giant: [7, 28] }, // No. 13 Customs House
      { x: 460, w: 30, h: 32, c: S3, top: 'deco' }, // No. 14
      { x: 494, w: 26, h: 22, c: S2, giant: [5, 17] }, // No. 15
      { x: 524, w: 20, h: 25, c: S }, // No. 16
      { x: 548, w: 26, h: 40, c: S2, top: 'twinTowers' }, // No. 17
      { x: 578, w: 28, h: 28, c: S3 }, // No. 18
      { x: 640, w: 74, h: 46, d: 60, c: S, top: 'sassoon' }, // Nos. 19-20 Sassoon House (Nanjing Road gap before)
      { x: 720, w: 54, h: 40, d: 50, c: S3, top: 'boc' }, // No. 23 Bank of China
      { x: 780, w: 36, h: 30, c: S2, top: 'attic2', giant: [6, 23] }, // No. 24
      { x: 840, w: 26, h: 34, c: S }, // No. 26
      { x: 870, w: 46, h: 30, c: S3, giant: [7, 24] }, // No. 27 Jardine
      { x: 920, w: 30, h: 35, c: S2, top: 'deco' }, // No. 28
      { x: 954, w: 26, h: 18, c: S, top: 'cupolas', giant: [5, 14] }, // No. 29
    ];
    for (const b of list) {
      const d = b.d ?? 40, st = b.st ?? 4.2;
      const cx = b.x + b.w / 2, cz = d / 2;
      const crn = [b.base ?? 6.5, b.h - 0.6];
      if (b.giant) crn.push(b.giant[1]);
      const m = floodFacade({ albedo: b.c ?? S, storey: st, bay: 3.6, base: b.base ?? 6.5, H: b.h, giant: b.giant ?? null, cornices: crn, flood, on: 0.28, shimmer: 24, crown: 0.6 });
      // the row: x is north, so a box's width runs along x
      M.box(cx, 0, cz, b.w, b.h, d, m, 0, roofM);
      // cornice slab overhanging the facade
      M.box(cx, b.h - 0.9, cz - 0.4, b.w + 1.2, 0.9, d + 0.8, m, 0, roofM);
      const top = b.top ?? 'attic';
      const sm = (h: number) => floodFacade({ albedo: b.c ?? S, storey: st, bay: 3.2, base: 0, H: h, y0: b.h, cornices: [h - 0.5], flood, on: 0.2, shimmer: 24, crown: 0.9 });
      const lead = mat([0.28, 0.3, 0.3], RAMP.metal, { gloss: 0.3, wash: 0.2 });
      const capM = copperRoof([0.42, 0.4, 0.34], [0.5, 0.36, 0.2]);
      if (top === 'attic' || top === 'attic2') M.box(cx, b.h, cz + 2, b.w * 0.8, top === 'attic2' ? 5 : 3, d * 0.7, sm(top === 'attic2' ? 5 : 3), 0, roofM);
      if (top === 'cupolas') for (const sx of [-1, 1]) {
        const x = cx + sx * (b.w / 2 - 4);
        cylinder(M, x, 4, b.h, b.h + 4, 3, 3, 8, sm(4));
        dome(M, x, b.h + 4, 4, 3.2, 8, capM, 3);
      }
      if (top === 'cornerDome') {
        cylinder(M, b.x + 5, 5, b.h, b.h + 7, 4.5, 4.5, 10, sm(7));
        dome(M, b.x + 5, b.h + 7, 5, 4.8, 10, capM, 4, 1.2);
        cylinder(M, b.x + 5, 5, b.h + 12.5, b.h + 15, 0.8, 0.2, 6, capM);
      }
      if (top === 'gables') for (let k = 0; k < 2; k++) pyramid(M, b.x + b.w * (0.27 + 0.46 * k), 6, 4, b.h, b.h + 6, mat([0.3, 0.2, 0.15], RAMP.tile, { wash: 0.1 }));
      if (top === 'deco') { M.box(cx, b.h, cz - 4, b.w * 0.6, 6, d * 0.5, sm(6), 0, roofM); M.box(cx, b.h + 6, cz - 4, b.w * 0.35, 4, d * 0.3, sm(4), 0, roofM); }
      if (top === 'twinTowers') for (const sx of [-1, 1]) M.box(cx + sx * 7, b.h, 5, 6, 7, 6, sm(7), 0, roofM);
      if (top === 'hsbc') {
        // the central projecting portico, the drum and the dome (top about 50 m)
        M.box(cx, 0, -1.6, 32, b.h + 3, 3.2, floodFacade({ albedo: S2, storey: st, bay: 3.2, base: 7.5, H: b.h + 3, giant: [8, 26], cornices: [7.5, 26, b.h + 2.4], flood, on: 0.2, shimmer: 24 }), 0, roofM);
        cylinder(M, cx, 16, b.h, b.h + 7, 12, 12, 20, floodFacade({ albedo: S, storey: 7, bay: 2.4, base: 0, H: 7, y0: b.h, giant: [0.5, 6], cornices: [6.5], flood, on: 0, shimmer: 24, crown: 1 }));
        dome(M, cx, b.h + 7, 16, 12.5, 20, copperRoof([0.5, 0.48, 0.42], [0.7, 0.52, 0.3], 1.6), 6, 0.95);
        cylinder(M, cx, 16, b.h + 18.5, b.h + 22, 1.8, 1.6, 8, sm(4));
        dome(M, cx, b.h + 22, 16, 2, 8, capM, 3);
      }
      if (top === 'customs') {
        // clock tower: shaft, clock stage with four dials, stepped crown, short spire
        const tx = cx, tz = 10, tw = 14;
        M.box(tx, b.h, tz, tw, CLOCK_Y - 7 - b.h, tw, floodFacade({ albedo: S, storey: 4, bay: 3.5, base: 0, H: CLOCK_Y - 7 - b.h, y0: b.h, giant: [1, CLOCK_Y - 9 - b.h], cornices: [CLOCK_Y - 7.6 - b.h], flood, on: 0.15, shimmer: 24, crown: 0.8 }), 0, null);
        const stage = clockStage(floodFacade({ albedo: S2, storey: 12, bay: 14, base: 0, H: 12, y0: CLOCK_Y - 7, cornices: [11.4], flood, on: 0, shimmer: 24, crown: 1 }), tw * 0.85 / 2, 6, 3.9, (tt) => chime(tt));
        M.box(tx, CLOCK_Y - 7, tz, tw * 0.85, 12, tw * 0.85, stage, 0, null);
        M.box(tx, CLOCK_Y + 5, tz, tw * 0.95, 1, tw * 0.95, sm(1), 0, roofM);
        M.box(tx, CLOCK_Y + 6, tz, tw * 0.7, 6, tw * 0.7, floodFacade({ albedo: S, storey: 6, bay: 2.4, base: 0, H: 6, y0: CLOCK_Y + 6, giant: [0.5, 5.5], cornices: [5.5], flood, on: 0, shimmer: 24, crown: 1 }), 0, roofM);
        M.box(tx, CLOCK_Y + 12, tz, tw * 0.5, 4, tw * 0.5, sm(4), 0, roofM);
        pyramid(M, tx, tz, tw * 0.25, CLOCK_Y + 16, CLOCK_Y + 21, capM);
        cylinder(M, tx, tz, CLOCK_Y + 21, CLOCK_Y + 26, 0.4, 0.05, 4, metal([0.8, 0.7, 0.45]));
        this.beacons.push([tx, CLOCK_Y + 26, tz]);
      }
      if (top === 'sassoon') {
        // the tower on the Nanjing Road corner (south-east) with the steep green copper pyramid, 77 m
        const tx = b.x + 10, tz = 10;
        M.box(tx, b.h, tz, 19, 16, 19, floodFacade({ albedo: S, storey: 4, bay: 2.6, base: 0, H: 16, y0: b.h, cornices: [15.4], flood, on: 0.3, shimmer: 24, crown: 0.9 }), 0, roofM);
        pyramid(M, tx, tz, 10.2, b.h + 16, b.h + 31, copperRoof([0.16, 0.42, 0.3], [0.22, 0.75, 0.45]));
        // stepped art-deco setbacks along the rest of the block
        M.box(cx + 10, b.h, cz - 6, b.w * 0.55, 4, d * 0.5, sm(4), 0, roofM);
        this.beacons.push([tx, b.h + 31, tz]);
      }
      if (top === 'boc') {
        // a stepped tower kept lower than Sassoon House, crowned by a Chinese hip roof with blue-green tiles
        const tx = cx + 4, tz = 12;
        M.box(tx, b.h, tz, 26, 14, 24, floodFacade({ albedo: S3, storey: 3.6, bay: 2.2, base: 0, H: 14, y0: b.h, giant: [0.5, 13], cornices: [13.4], flood, on: 0.25, shimmer: 24, crown: 0.6 }), 0, roofM);
        hipRoof(M, { cx: tx, cz: tz, w: 32, d: 30, eaveY: b.h + 14, ridgeY: b.h + 22, ridge: 3, tile: glazedTile(TILE_COLORS.green), upturn: 1.6, sweep: 1.6 });
      }
    }
    // north end: the park, the Monument to the People's Heroes (three converging shafts) at the tip, and
    // Broadway Mansions beyond Suzhou Creek
    const monM = floodFacade({ albedo: [0.7, 0.68, 0.64], storey: 60, bay: 60, base: 0, H: 60, flood: [0.9, 0.85, 0.8], crown: 1.2, shimmer: 24 });
    for (let k = 0; k < 3; k++) { const a = (TAU * k) / 3; tube(M, [1440 + Math.sin(a) * 7, 0, -60 + Math.cos(a) * 7], [1440, 60, -60], 2.6, 0.5, 4, monM); }
    const bm = floodFacade({ albedo: [0.48, 0.33, 0.26], storey: 3.6, bay: 3, base: 4, H: 76, cornices: [76], flood: [1.1, 0.8, 0.55], on: 0.35, shimmer: 24 });
    M.box(1600, 0, 40, 50, 50, 40, bm, 0.3, roofM);
    M.box(1600, 0, 40, 32, 64, 26, bm, 0.3, roofM);
    M.box(1600, 0, 40, 18, 76, 14, bm, 0.3, roofM);
    // the Waibaidu steel truss bridge across the creek mouth
    const steel = mat([0.25, 0.28, 0.3], RAMP.metal, { twoSided: true, emit: [0.03, 0.04, 0.05], shade: (f) => { const a = fract(f.u / 6); f.glyph = f.v > 6 || f.v < 0.6 ? f.uGlyph : a < 0.1 ? f.vGlyph : Math.abs(a - f.v / 6) < 0.12 || Math.abs(1 - a - f.v / 6) < 0.12 ? (a < 0.5 ? GL.slash : GL.back) : 0; if (!f.glyph) f.discard = true; } });
    for (const z of [-6, -24]) M.quad([1500, 3, z], [1560, 3, z], [1560, 9.6, z], [1500, 9.6, z], steel);
  }

  private buildPudong(seed: number) {
    const T = this.pudong;
    T.tag = 5; T.loop = L; T.shimmer = 16; T.wave = [0.2, 4, 220, L];
    // Oriental Pearl Tower: three slanted legs, three columns, two pink spheres, the small spheres and the spire
    const [px, pz] = PEARL;
    const pink = ledShow(mat([0.72, 0.2, 0.5], RAMP.glass, { gloss: 0.8, wash: 0.3, emit: [0.3, 0.05, 0.2] }), [[1, 0.25, 0.7], [0.9, 0.2, 1], [1, 0.45, 0.8]], 50, 2, 3, L, 1.1);
    const legM = ledShow(mat([0.5, 0.5, 0.58], RAMP.stone, { wash: 0.1, emit: [0.05, 0.04, 0.08] }), [[0.6, 0.4, 1], [1, 0.3, 0.8], [0.4, 0.7, 1]], 360, 4, 2, L, 0.6);
    for (let k = 0; k < 3; k++) {
      const a = (TAU * k) / 3 + 0.3;
      tube(T, [px + Math.sin(a) * 42, 0, pz + Math.cos(a) * 42], [px + Math.sin(a) * 9, 95, pz + Math.cos(a) * 9], 4, 3.5, 5, legM);
      tube(T, [px + Math.sin(a + 1.05) * 7, 0, pz + Math.cos(a + 1.05) * 7], [px + Math.sin(a + 1.05) * 6, 350, pz + Math.cos(a + 1.05) * 6], 4.5, 3.5, 5, legM);
    }
    sphere(T, px, 93, pz, 25, 18, pink);
    for (const [y, r] of [[140, 7], [165, 6], [190, 6], [215, 6], [240, 6]]) sphere(T, px, y, pz, r, 8, pink);
    sphere(T, px, 272, pz, 22.5, 16, pink);
    cylinder(T, px, pz, 294, 336, 6, 5, 8, legM);
    sphere(T, px, 350, pz, 7.5, 8, pink);
    cylinder(T, px, pz, 357, 468, 3, 0.4, 6, metal([0.7, 0.7, 0.75]));
    this.beacons.push([px, 468, pz]);
    // Jin Mao: tiers shrinking upwards; Shanghai Tower: twisting; SWFC: the opening at the top
    {
      const [jx, jz] = JINMAO;
      const gold = ledShow({ ...curtainWall([0.5, 0.44, 0.33], 4, 3.2, 0.5, [1, 0.85, 0.55]), emit: [0.26, 0.19, 0.08] }, [[1, 0.8, 0.4], [1, 0.92, 0.65]], 420, 1, 1, L, 0.55);
      let y = 0, h = 180, r = 27;
      const plan = (k: number, out: number[]) => { const a = (TAU * k) / 8 + TAU / 16; out[0] = Math.sin(a); out[1] = Math.cos(a); };
      while (y < 340) { extrude(T, jx, jz, 8, plan, [y, y + h], () => r, () => 0, gold); y += h; h = y === 180 ? 26 : h * 0.87; r *= 0.93; }
      cylinder(T, jx, jz, y, y + 35, 10, 5, 8, gold);
      cylinder(T, jx, jz, y + 35, 420, 4, 0.5, 6, metal([0.85, 0.8, 0.6]));
      this.beacons.push([jx, 420, jz]);
    }
    {
      const [sx, sz] = SHT;
      const blue = ledShow({ ...curtainWall([0.28, 0.34, 0.4], 4.5, 3.5, 0.45, [0.75, 0.85, 1]), emit: [0.09, 0.12, 0.18] }, [[0.6, 0.8, 1], [0.85, 0.95, 1], [0.45, 0.6, 1]], 632, 3, 4, L, 1);
      const plan = (k: number, out: number[]) => { const a = (TAU * k) / 18; const rr = 37 * (1 + 0.1 * Math.cos(3 * a)); out[0] = Math.sin(a) * rr; out[1] = Math.cos(a) * rr; };
      const ys: number[] = []; for (let k = 0; k <= 12; k++) ys.push((k / 12) * 610);
      extrude(T, sx, sz, 18, plan, ys, (y) => 1 - 0.45 * (y / 610), (y) => (y / 610) * (TAU / 3), blue);
      extrude(T, sx, sz, 18, plan, [610, 632], (y) => 0.55 - (y - 610) * 0.004, (y) => (y / 610) * (TAU / 3), blue);
      this.beacons.push([sx, 632, sz]);
    }
    {
      const [wx, wz] = SWFC;
      const H = 492, h0 = 41, ap0 = 418, ap1 = 470;
      const glass = curtainWall([0.22, 0.28, 0.34], 4.2, 3, 0.4, [0.8, 0.88, 1]);
      const m: Material = ledShow({ ...glass, twoSided: true, emit: [0.06, 0.08, 0.12], shade: (f, cv) => { if (f.y > ap0 && f.y < ap1 && Math.abs(f.z - wz) < 15 + 9 * (f.y - ap0) / (ap1 - ap0)) { f.discard = true; return; } glass.shade!(f, cv); } }, [[0.85, 0.9, 1], [0.6, 0.75, 1]], 492, 2, 3, L, 0.5);
      const ring = (y: number) => { const c = Math.max(2.5, h0 * (1 - Math.pow(y / H, 1.1))); return [[h0, 0], [h0 - c, c], [-(h0 - c), c], [-h0, 0], [-(h0 - c), -c], [h0 - c, -c]].map(([p, q]) => [wx + q, y, wz + p]); };
      for (let l = 0; l < 10; l++) {
        const A = ring((l / 10) * H), B = ring(((l + 1) / 10) * H);
        for (let k = 0; k < 6; k++) { const k1 = (k + 1) % 6; T.quad(A[k], A[k1], B[k1], B[k], m); }
      }
      this.beacons.push([wx, 492, wz + 30], [wx, 492, wz - 30]);
    }
    // filler towers of the Pudong skyline (lower, darker), kept clear of the four landmarks
    const r = rng(seed * 31 + 7);
    const sites: number[][] = [PEARL, JINMAO, SHT, SWFC];
    const walls = [curtainWall([0.1, 0.11, 0.14], 3.8, 3, 0.34, [0.95, 0.82, 0.6]), curtainWall([0.12, 0.12, 0.14], 3.6, 2.6, 0.3, [0.7, 0.8, 0.95])];
    const crown = ledShow(mat([0.25, 0.25, 0.3], RAMP.glass), [[0.4, 0.8, 1], [1, 0.4, 0.6], [0.6, 1, 0.6]], 40, 1, 2, L, 0.9);
    for (let k = 0; k < 500 && sites.length < 80; k++) {
      const x = -700 + r() * 2900, z = -BANK - 60 - Math.pow(r(), 0.85) * 2000;
      if (sites.some((q) => Math.hypot(q[0] - x, q[1] - z) < 90)) continue;
      if (Math.hypot(x - PEARL[0], z - PEARL[1]) < 170) continue;
      const near = z > -BANK - 300;
      const h = (near ? 22 : 55) + r() * (z < -1000 ? 170 : near ? 30 : 100);
      const w = 26 + r() * 30, d = 24 + r() * 30, m = walls[Math.floor(r() * 2)];
      T.box(x, 0, z, w, h, d, m, (r() - 0.5) * 0.5, m);
      if (r() < 0.45) T.box(x, h, z, w * 0.7, h * 0.1, d * 0.7, m, 0, crown);
      sites.push([x, z]);
    }
  }

  private boatAt(tt: number, k: number, out: number[]) {
    const ph = fract(tt / L + k * 0.29), a = TAU * ph;
    // river traffic cruising along the reach (at most about 20 m/s)
    out[0] = [500, 800, 350, 1000][k] + 300 * Math.sin(a) * (k & 1 ? -1 : 1);
    out[1] = -[190, 330, 270, 400][k] + 25 * Math.cos(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    // look north down the row, the aim wandering over the river and the facades
    const k = this.aimK;
    const pan = 0.5 + 0.5 * sway(tt, L, 1, 2, 2.2);
    // landscape: aim north down the row; portrait: aim at the landmark cluster (HSBC to Sassoon House), wandering
    let tx = (ex + 600) * k + (540 + 90 * sway(tt, L, 2, 3, 1.3)) * (1 - k);
    let tz = (ez - 25 - 50 * sway(tt, L, 2, 5, 0.4)) * k + (20 - 90 * pan) * (1 - k);
    let ty = (52 + 22 * sway(tt, L, 3, 5, 0.7)) * k + (40 + 8 * sway(tt, L, 2, 3, 0.7)) * (1 - k);
    let cx = ex, cy = ey, cz = ez;
    const w = this.riverK;
    if (w > 0) {
      this.river.at(tt / L, this.q);
      cx += (this.q[0] - ex) * w; cy += (this.q[1] - ey) * w; cz += (this.q[2] - ez) * w;
      // a slow pan once per loop: from the facades (west of north) out across the river to the Pearl (east)
      const pa = (-20 + 27 * (0.5 - 0.5 * Math.cos((TAU * tt) / L + 0.6))) * (Math.PI / 180);
      tx += (this.q[0] + 450 * Math.cos(pa) - tx) * w; ty += (34 + 8 * sway(tt, L, 3, 5, 0.7) - ty) * w; tz += (this.q[2] - 450 * Math.sin(pa) - tz) * w;
    }
    cam.lookAt(cx, cy, cz, tx, ty, tz);
    const n = s.lights;
    this.lights.clear();
    this.lights.add(PEARL[0], 20, PEARL[1] + 60, 1.4 * n, 0.4 * n, 1.2 * n, 160);
    this.rings.n = 0;
    const tmp = this.tmp;
    for (let b = 0; b < 4; b++) {
      this.boatAt(tt, b, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boatAt(tt + 0.4, b, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      if (b < 2) (b ? this.boat2 : this.boat).draw(cv, cam, s, tt, this.lights, bx, 0, bz, yaw, 3 + b, 1.1);
      else for (let q = 0; q < 3; q++) this.barge.draw(cv, cam, s, tt, undefined, bx - Math.sin(yaw) * q * 56, 0, bz - Math.cos(yaw) * q * 56, yaw, 9 + q + b * 3);
      wake(this.rings, (u, out) => this.boatAt(u, b, out), tt, 5, 2.5, 0.9);
    }
    this.ground.draw(cv, cam, s, tt);
    this.row.draw(cv, cam, s, tt, this.lights);
    this.pudong.draw(cv, cam, s, tt, this.lights, 0, 0, 0, 0, 0, 0.65);
    // promenade lamps (globes on posts) and walkers
    for (let i = 0; i < this.lamps.length; i++) {
      const x = this.lamps[i];
      if (!cam.project(x, PROM_Y + 4.5, -(PROM1 - 1.5)) || cam.sd > 900) continue;
      const fl = 0.9 + 0.1 * Math.sin((TAU * 7 * tt) / L + i);
      glowPoint(cv, cam, x, PROM_Y + 4.5, -(PROM1 - 1.5), GL.O, 1 * n * fl, 0.85 * n * fl, 0.55 * n * fl, 2.2, 0.35);
      for (let y = 0.5; y < 4.2; y += 0.6) { if (cam.project(x, PROM_Y + y, -(PROM1 - 1.5))) cv.putF(cam.sx, cam.sy, cam.sd, GL.pipe, 0.18, 0.16, 0.14); }
    }
    for (let w = 0; w < 46; w++) {
      const dir = w & 1 ? 1 : -1, sp = 1 + ihash(w, 2) * 0.6;
      // each walker strolls about 140 m at walking pace once per loop (out of sight at the turn of its clock)
      const u = fract(tt / L + ihash(w, 1));
      if (u < 0.02 || u > 0.98) continue;
      const x = -350 + ihash(w, 6) * 1300 + dir * (u - 0.5) * 140 * sp;
      const z = -(PROM0 + 3 + ihash(w, 3) * (PROM1 - PROM0 - 6));
      const pose = fract((tt * Math.round(L * 0.9 * sp)) / L + ihash(w, 4));
      const tone = 0.12 + 0.12 * ihash(w, 5);
      figure(cv, cam, s, x, PROM_Y, z, 1.7, [tone + 0.05, tone, tone * 0.9], pose);
    }
    lightTrail(cv, cam, tt, L, this.road, cv.cols > 300 ? 70 : 44, 3, [1, 0.95, 0.8], [1, 0.18, 0.1], 5);
    lightTrail(cv, cam, tt, L, this.road2, 30, 2, [1, 0.9, 0.75], [1, 0.2, 0.1], 7);
    const fog = { density: 0.6, height: 400, mist: 0.5, mistLo: 350, mistHi: 520, mistScale: 240, mistDrift: 1, drop: 0.86 };
    atmosphere(cv, cam, s, tt, L, fog, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    for (let b = 0; b < this.beacons.length; b++) { const q = this.beacons[b]; beacon(cv, cam, tt, L, q[0], q[1], q[2], 30 + (b % 3) * 5, ihash(b, 3)); }
    // the chime: pigeons lift off the clock tower, wheel over the row and settle back
    const ch = chime(tt);
    const lift = smooth(0.5, 0.56, tt / L) * (1 - smooth(0.74, 0.86, tt / L));
    if (lift > 0.01) {
      const a = TAU * clamp01((tt / L - 0.5) / 0.36);
      flock(cv, cam, tt, L, 18, CUSTOMS_X + 40 * Math.sin(a) * lift, CLOCK_Y + 18 + 22 * lift, 10 - 50 * (1 - Math.cos(a)) * lift, 10 + 22 * lift, [0.55 + 0.3 * ch, 0.5 + 0.25 * ch, 0.45 + 0.2 * ch], 4);
    }
    atmosphere(cv, cam, s, tt, L, fog);
    cv.outline([0.16, 0.13, 0.1], 1, 1.2, 4, [5, 6]);
    // stacked lamp glows on tiny grids: keep the wash in the display range
    const W = cv.wash;
    for (let i = 0; i < W.length; i++) if (W[i] > 1.4) W[i] = 1.4;
  }
}

/** The Customs House chime: 0..1, a bright pulse at mid-loop (the memorable moment), faint the rest of the loop. */
function chime(tt: number) {
  const p = tt / L;
  return smooth(0.48, 0.5, p) * (1 - smooth(0.52, 0.6, p));
}

export const scene: SceneDef = { id: 'china-the-bund', name: 'The Bund', create: (o: SceneOptions) => new Bund(o) };
