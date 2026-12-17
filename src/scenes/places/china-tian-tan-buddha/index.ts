// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Tian Tan Buddha and Po Lin Monastery, Ngong Ping, Lantau Island, Hong Kong;
// fetched: Wikipedia "Tian Tan Buddha"; the rest is marked "by eye" (photos, maps and memory, not fetched)):
// - A seated bronze Buddha 34 m high (202 bronze pieces, over 250 t, finished 1993) on a lotus throne on top
//   of a three-level round altar modelled on the Temple of Heaven's altar (hence "Tian Tan"), with white
//   balustrades; visitors climb 268 steps from the piazza. His right hand is raised (removing affliction), the
//   left rests open on the lap (fetched); that he faces north, so the stair camera looks south, is by eye.
// - Six smaller bronze devas surround him, offering flowers, incense, a lamp, ointment, fruit and music
//   (fetched; kneeling on the first tier by eye). At the foot (by eye): the Ngong Ping piazza with its stone
//   archway on the axis, bronze incense burners, Po Lin Monastery's Grand Hall (yellow-orange glazed roof,
//   red columns) to the east; the gondola line is pulled into view from its real line further west.
// - Behind him the Lantau peaks (by eye): Lantau Peak (934 m) to the south-east and Nei Lak Shan (751 m) to
//   the south-west, often in drifting cloud; the Ngong Ping 360 gondola line crosses the hills to the west.
// - Light: soft cloud by day, gold evening with the low western sun raking across him, dusk, a floodlit night.
//   Camera: a slow closed rise from the piazza over the archway and up the stairs, easing back down beside it.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Mesh, Lights, mat, cylinder } from '../kit/mesh.js';
import { balustrade, columnRed, glazedTile, hall, hipRoof, marble, paving, ridgeTile, TILE_COLORS } from '../kit/arch.js';
import { Flora } from '../kit/flora.js';
import { Water } from '../kit/water.js';
import { figure, flock, smoke, stroke } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, noise, rng, smooth } from '../kit/core.js';
import { BUDDHA_STYLES, lotusThrone, seatedBuddha } from '../kit/c04-buddha.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.12, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const HILL = 40; // the altar stands on Muk Yue Shan, about 40 m above the piazza
const STAIR_Z0 = -118, STAIR_Z1 = -46; // the long flight: piazza level at z0, hill top at z1
const stairY = (z: number) => HILL * clamp01((z - STAIR_Z0) / (STAIR_Z1 - STAIR_Z0));

const DAY = { ...MOODS.mist, sunElev: 30, key: [1.0, 0.98, 0.9], amb: [0.32, 0.34, 0.36], fogDensity: 0.001, exposure: 1.1 };
const GOLD = { ...MOODS.golden, sunElev: 6, key: [1.3, 0.82, 0.42] };
const NIGHT = { ...MOODS.night, key: [0.3, 0.34, 0.5], amb: [0.07, 0.08, 0.13], exposure: 1.35 };

class TianTanBuddha implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: DAY }, { at: 0.14, mood: GOLD }, { at: 0.32, mood: MOODS.sunset }, { at: 0.44, mood: MOODS.dusk },
    { at: 0.54, mood: MOODS.blue }, { at: 0.64, mood: NIGHT }, { at: 0.82, mood: MOODS.dawn }, { at: 0.9, mood: { ...MOODS.mist, fogDensity: 0.0018 } },
  ], L, 100, 330, 32, 0.6);
  private sky: Sky;
  private hf: Heightfield;
  private statue = new Mesh();
  private site = new Mesh();
  private gondola = new Mesh();
  private flora = new Flora();
  private sea = new Water({ level: -3, body: [0.04, 0.1, 0.14], ripple: 0.4, scale: 30, streak: 0.5, reflect: 0.7 });
  private lights = new Lights(24);
  private path: LoopPath;
  private p = new Float64Array(6);
  private cable: number[][] = [];
  private wide: boolean;
  private aimX: number;
  private top: number[];
  private censers: number[][] = [];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 18, minHFov: 16, minVFov: 17 });
    this.wide = this.cam.cyl;
    this.aimX = byAspect(this.cam.aspect, 0, 4);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 700, scale: 520, cover: 0.42, drift: 1, gain: 0.8 }, { alt: 300, scale: 260, cover: 0.25, drift: 2, gain: 0.5 }] });
    const r = rng(o.seed * 41 + 9);
    // ---- terrain: the piazza plain, the Buddha's hill, the Lantau peaks behind, ridges all round
    const hf = new Heightfield(512, 8, -2048, -1300);
    this.hf = hf;
    hf.each(() => -2);
    hf.hills(70, 600, o.seed);
    hf.ridges(130, 900, o.seed + 2);
    hf.ridges(45, 260, o.seed + 5);
    // the near ground stays low (the piazza sits in a saddle); the hills rise beyond 300 m
    hf.each((x, z, h) => h * smooth(220, 700, Math.hypot(x, z * 0.8 + 60)) - 2);
    // the South China Sea beyond the ridges: far ground falls under the water (the peaks stay islands)
    hf.each((x, z, h) => h - 70 * smooth(900, 1500, Math.hypot(x, z * 0.8 + 60)));
    // keep the piazza and the approach flat
    hf.flatten(-0.5, (x, z) => 1 - smooth(140, 260, Math.hypot(x * 0.8, z + 120)));
    // Muk Yue Shan under the altar
    hf.stamp(0, 0, 95, (q) => HILL - 1 - (q < 0.38 ? 0 : 70 * Math.pow((q - 0.38) / 0.62, 1.6)));
    // Nei Lak Shan (south-west, right) and Lantau Peak (south-east, left, the higher)
    const peak = (x: number, z: number, R: number, Hh: number, s: number) => hf.stamp(x, z, R * 1.3, (q, a) => {
      const w = 1 + 0.22 * Math.sin(3 * a + s) + 0.12 * Math.sin(5 * a + 2 * s);
      const qq = q / w;
      return qq >= 1 ? -1e9 : Hh * Math.pow(1 - Math.pow(qq, 1.3), 1.5);
    });
    peak(560, 780, 520, 290, 1);
    peak(-1050, 1150, 760, 470, 2);
    peak(-200, 1900, 900, 380, 3);
    // the stair cut into the hill
    hf.each((x, z, h) => (Math.abs(x) < 9 && z > STAIR_Z0 - 4 && z < STAIR_Z1 + 2 ? Math.min(h, stairY(z) - 1.2) : h));
    hf.paint([{ ...TERRAIN_MATS.forest, albedo: [0.12, 0.27, 0.15] }, { ...TERRAIN_MATS.grass, albedo: [0.3, 0.4, 0.2] }, { ...TERRAIN_MATS.rock, albedo: [0.38, 0.37, 0.34] }, { ...TERRAIN_MATS.earth, albedo: [0.34, 0.32, 0.28] }],
      (x, z, h, slope) => (h < 1 && Math.hypot(x * 0.8, z + 120) < 150 ? 3 : slope > 0.55 ? 2 : h > 120 && noise(x / 120, z / 120) > 0.5 ? 1 : 0), 0.4);
    // ---- the altar: three round tiers with white balustrades, the lotus, the Buddha
    const S = this.statue;
    S.tag = 4; S.loop = L; S.shimmer = 18; S.wave = [0.2, 4, 40, L];
    const stone = marble(0.7, 2.4, [0.8, 0.78, 0.72]);
    const rail = balustrade([0.95, 0.93, 0.88]);
    let y = HILL - 1;
    const tiers = [[25, 3.6], [20, 3.6], [15, 3.6]];
    for (const [R, h] of tiers) {
      cylinder(S, 0, 0, y, y + h, R, R, 40, stone, stone);
      // the balustrade round the tier's rim (open at the stair on the north side)
      for (let k = 0; k < 40; k++) {
        const a0 = (TAU * k) / 40, a1 = (TAU * (k + 1)) / 40;
        if (Math.abs(Math.sin((a0 + a1) / 2)) < 0.16 && Math.cos((a0 + a1) / 2) < 0) continue;
        const p0 = [Math.sin(a0) * (R - 0.4), y + h, Math.cos(a0) * (R - 0.4)], p1 = [Math.sin(a1) * (R - 0.4), y + h, Math.cos(a1) * (R - 0.4)];
        S.quad(p1, p0, [p0[0], p0[1] + 1.1, p0[2]], [p1[0], p1[1] + 1.1, p1[2]], rail);
      }
      y += h;
    }
    // short flights up the tiers on the north side
    const stepM = mat([0.78, 0.76, 0.7], RAMP.marble, { wash: 0.16, shade: (f) => { if (fract(f.v / 0.5) < 0.4) f.glyph = f.uGlyph; } });
    for (let k = 0; k < 3; k++) {
      const R0 = tiers[k][0], y0 = HILL - 1 + k * 3.6;
      S.quad([-3.5, y0, -R0 - 5], [3.5, y0, -R0 - 5], [3.5, y0 + 3.6, -R0 + 0.5], [-3.5, y0 + 3.6, -R0 + 0.5], stepM);
    }
    lotusThrone(S, 0, y, 0, 9, 4.6, 24, BUDDHA_STYLES.bronze);
    const bronze = { ...BUDDHA_STYLES.bronze, albedo: [0.35, 0.47, 0.42], hair: [0.53, 0.61, 0.58] };
    const b = seatedBuddha(S, { x: 0, y: y + 4.3, z: 0, H: 30, pose: 'lotus', mudra: 'abhaya', style: bronze });
    this.top = b.top;
    // the six devas kneeling on the first tier, three each side of the stair, turned towards him
    const y1 = HILL - 1 + 3.6;
    for (let k = 0; k < 6; k++) {
      const side = k < 3 ? -1 : 1, j = k % 3;
      const a = side * (0.55 + j * 0.42);
      const rr = 22.5;
      const x = Math.sin(Math.PI + a) * rr * -1, z = -Math.cos(a) * rr;
      seatedBuddha(S, { x, y: y1, z, yaw: Math.atan2(x, z), H: 3.8, pose: 'lotus', mudra: 'offer', hair: 'crown', style: { ...BUDDHA_STYLES.bronze, albedo: [0.46, 0.4, 0.3] }, detail: 0.3 });
    }
    // ---- the site: the stair, the piazza, the archway, Po Lin's Grand Hall, incense burners, trees
    const Sm = this.site;
    Sm.tag = 5; Sm.loop = L; Sm.shimmer = 14; Sm.wave = [0.22, 3, 50, L];
    const step = mat([0.62, 0.6, 0.56], RAMP.stone, { wash: 0.14, shade: (f) => { const q = fract(f.v / 0.55); f.glyph = q < 0.3 ? f.uGlyph : q < 0.55 ? GL.colon : f.glyph; } });
    const run = Math.hypot(STAIR_Z1 - STAIR_Z0, HILL);
    // the 268 steps, in three flights with two landings
    for (const [x0, x1] of [[-7, 7]]) Sm.quad([x0, 0, STAIR_Z0], [x1, 0, STAIR_Z0], [x1, HILL, STAIR_Z1], [x0, HILL, STAIR_Z1], step, 0, [x0, 0, x1, 0, x1, run]);
    for (const sx of [-1, 1]) {
      const x = sx * 7;
      const a = [x, 0, STAIR_Z0], bb = [x, HILL, STAIR_Z1], c = [x, HILL + 1.1, STAIR_Z1], d = [x, 1.1, STAIR_Z0];
      if (sx > 0) Sm.quad(a, bb, c, d, rail); else Sm.quad(bb, a, d, c, rail);
    }
    // piazza paving in tiles
    const pave = paving([0.4, 0.38, 0.35], 2.2);
    for (let x0 = -110; x0 < 110; x0 += 44) for (let z0 = -260; z0 < STAIR_Z0; z0 += 36.25) {
      Sm.quad([x0, 0.05, z0], [x0 + 44, 0.05, z0], [x0 + 44, 0.05, Math.min(STAIR_Z0, z0 + 36.25)], [x0, 0.05, Math.min(STAIR_Z0, z0 + 36.25)], pave, 0, [x0, z0, x0 + 44, z0, x0 + 44, Math.min(STAIR_Z0, z0 + 36.25)]);
    }
    // the stone archway on the axis: four columns, three openings, tiled roofs (the middle one highest)
    const gz = -300; // the archway stands behind the camera now (a stair to a gate read as Mount Tai)
    const pier = mat([0.72, 0.7, 0.64], RAMP.stone, { wash: 0.16, shade: (f) => { if (fract(f.v / 1.4) < 0.12) f.glyph = f.uGlyph; } });
    const gtile = glazedTile([0.86, 0.6, 0.18]);
    for (const x of [-15, -5.5, 5.5, 15]) Sm.box(x, 0, gz, 1.5, Math.abs(x) < 10 ? 11 : 8.5, 1.5, pier, 0, pier);
    Sm.box(0, 9.2, gz, 12.5, 1.6, 1.2, mat([0.6, 0.14, 0.08], RAMP.plaster, { wash: 0.2 }), 0, null);
    for (const sx of [-1, 1]) Sm.box(sx * 10.25, 7, gz, 9, 1.3, 1.1, mat([0.6, 0.14, 0.08], RAMP.plaster, { wash: 0.2 }), 0, null);
    hipRoof(Sm, { cx: 0, cz: gz, w: 15, d: 4.4, eaveY: 10.8, ridgeY: 13.4, ridge: 10, tile: gtile, ridgeMat: ridgeTile([0.9, 0.62, 0.2]), upturn: 0.9, chiwen: 0.9 }, 0.5);
    for (const sx of [-1, 1]) hipRoof(Sm, { cx: sx * 10.25, cz: gz, w: 10.5, d: 3.8, eaveY: 8.3, ridgeY: 10.3, ridge: 6.5, tile: gtile, ridgeMat: ridgeTile([0.9, 0.62, 0.2]), upturn: 0.7 }, 0.5);
    // Po Lin Monastery's Grand Hall of Ten Thousand Buddhas (east, on the left) and a side hall
    const tile = glazedTile(TILE_COLORS.yellow);
    Sm.box(-46, 0, -112, 50, 2.2, 30, marble(0.6, 2, [0.7, 0.68, 0.62]), 0.35);
    hall(Sm, { cx: -46, cz: -112, y0: 2.2, yaw: 0.35, bays: 7, bayW: 5.4, depth: 22, colH: 9, roof: 'hip', eaves: 2, roofH: 9, overhang: 3, tile, ridgeMat: ridgeTile([0.95, 0.66, 0.18]), chiwen: 2, beasts: 7, upturn: 2.2, column: columnRed(), porch: 3 });
    hall(Sm, { cx: 70, cz: -120, y0: 0, yaw: -Math.PI / 2 - 0.2, bays: 5, bayW: 5, depth: 16, colH: 7, roof: 'hipGable', eaves: 1, roofH: 6, tile, ridgeMat: ridgeTile([0.95, 0.66, 0.18]), upturn: 1.4 });
    // incense burners (large bronze tripods) on the piazza and at the foot of the stair
    const bz = mat([0.32, 0.26, 0.18], RAMP.metal, { gloss: 0.5, wash: 0.12 });
    for (const [x, z] of [[-14, -128], [14, -128], [-40, -122]]) {
      cylinder(Sm, x, z, 0, 1.4, 1.6, 2, 10, bz, bz);
      cylinder(Sm, x, z, 1.4, 2.6, 2, 1.6, 10, bz, null);
      this.censers.push([x, 2.6, z]);
    }
    // trees round the piazza and on the lower hill
    for (let k = 0; k < 60; k++) {
      const x = -180 + r() * 360, z = -260 + r() * 240;
      if (Math.abs(x) < 34) continue;
      if ((x < -14 && x > -80 && z > -140 && z < -80) || (x > 40 && x < 100 && z > -150 && z < -90)) continue;
      const h = hf.height(x, z);
      if (h > 30) continue;
      this.flora.add(r() < 0.6 ? 'broadleaf' : 'pine', x, Math.max(0, h), z, 6 + r() * 7, 0, k);
    }
    // shrubs and trees covering Muk Yue Shan around the stair
    for (let k = 0; k < 80; k++) {
      const a = r() * TAU, d = 30 + r() * 60;
      const x = Math.sin(a) * d, z = Math.cos(a) * d;
      if (Math.abs(x) < 34 && z < 0) continue; // keep the front of the hill (stair, altar) clear
      const h = hf.height(x, z);
      if (h < 2) continue;
      this.flora.add(r() < 0.7 ? 'broadleaf' : 'pine', x, h, z, 4 + r() * 5, 0, 200 + k);
    }
    this.flora.colors = { leaf: [0.12, 0.3, 0.16], leaf2: [0.26, 0.42, 0.2], trunk: [0.26, 0.2, 0.14], flower: [1, 0.6, 0.6] };
    // ---- the gondola line over the western hills down to the village (cable towers and cabins)
    const pyl = mat([0.5, 0.52, 0.55], RAMP.metal, { gloss: 0.3 });
    const pts = [[700, 900], [260, 380], [120, 150], [70, -60], [45, -300]];
    for (const [x, z] of pts) {
      const h = Math.max(0, hf.height(x, z));
      Sm.box(x, h, z, 2.2, 34, 2.2, pyl, 0, null);
      this.cable.push([x, h + 34, z]);
    }
    const cab = mat([0.78, 0.8, 0.84], RAMP.glass, { gloss: 0.6, wash: 0.2, shade: (f) => { if (f.v > 1 && f.v < 2.2 && f.lights > 0.2) { f.glyph = GL.hash; f.oR = 1; f.oG = 0.9; f.oB = 0.65; f.wash = 0.4; } } });
    this.gondola.box(0, -3.2, 0, 2.6, 2.8, 2.4, cab, 0, cab);
    this.gondola.tag = 8; this.gondola.loop = L;
    // ---- the camera: up from the piazza through the archway and the stair, back down beside it
    // the camera: a slow closed drift low over the piazza at the foot of the stair, always looking up the 268 steps
    // at the Buddha (he fills 35-60% of the height in every moment)
    this.path = new LoopPath([[-14, 14, -158], [0, 20, -170], [16, 15, -156], [10, 11, -138], [-8, 13, -142]]);
  }

  /** A point on the gondola cable at share q (0..1) of the whole line. */
  private cableAt(q: number, out: number[]) {
    const C = this.cable, n = C.length - 1;
    const s = Math.min(n - 1e-6, Math.max(0, q * n)), i = Math.floor(s), f = s - i;
    const a = C[i], b = C[i + 1];
    out[0] = a[0] + (b[0] - a[0]) * f; out[1] = a[1] + (b[1] - a[1]) * f - 9 * Math.sin(Math.PI * f); out[2] = a[2] + (b[2] - a[2]) * f;
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ty = 62 + 2.3 * sway(tt, L, 1, 3, 0.7);
    cam.lookAt(this.p[0], this.p[1], this.p[2], this.aimX + 4 * sway(tt, L, 2, 3, 0.2), ty, 0);
    const night = s.lights;
    this.lights.clear();
    if (night > 0.02) {
      // floodlights round the altar wash the bronze from the front; lamps on the piazza and the stair
      for (const [lx, ly, lz] of [[-23, 61, -26], [16, 53, -35], [0, 74, -30], [0, 50, -26]]) this.lights.add(lx, ly, lz, 1.36 * night, 1.21 * night, 0.95 * night, 60);
      this.lights.add(-40, 6, -126, 1.1 * night, 0.7 * night, 0.32 * night, 34);
      this.lights.add(0, 9, -156, 1.0 * night, 0.7 * night, 0.35 * night, 22);
    }
    this.statue.draw(cv, cam, s, tt, this.lights);
    this.site.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 900, 1);
    // pilgrims climbing and descending the stairs, wandering on the piazza
    const pc = [0.24 + 0.3 * night, 0.2 + 0.25 * night, 0.18 + 0.2 * night];
    for (let k = 0; k < 16; k++) {
      const up = k & 1;
      const q = fract((tt * (k % 3 === 0 ? 2 : 1)) / L + ihash(k, 5));
      const z = up ? STAIR_Z0 + (STAIR_Z1 - STAIR_Z0) * q : STAIR_Z1 - (STAIR_Z1 - STAIR_Z0) * q;
      const fade = smooth(0, 0.06, q) * (1 - smooth(0.94, 1, q));
      if (fade < 0.2) continue;
      figure(cv, cam, s, (ihash(k, 9) - 0.5) * 11, stairY(z) + 0.1, z, 1.7, pc, fract((tt * 40) / L + k * 0.31), false, 0);
    }
    for (let k = 0; k < 14; k++) {
      const a = TAU * fract((tt / L) * (k & 1 ? 1 : -1) + ihash(k, 7));
      figure(cv, cam, s, -30 + 50 * ihash(k, 2) + 8 * Math.sin(a), 0, -200 + 60 * ihash(k, 3) + 6 * Math.cos(a), 1.7, pc, fract((tt * 30) / L + k * 0.2), false, 0);
    }
    // incense smoke from the burners
    const inc = [0.55 + 0.3 * night, 0.52 + 0.25 * night, 0.48 + 0.2 * night];
    for (let k = 0; k < this.censers.length; k++) { const c = this.censers[k]; smoke(cv, cam, tt, L, c[0], c[1], c[2], 12, inc, 9, 11 + k); }
    // the gondolas: cabins every ~1/12 of the line, gliding (both directions), the cable as a thin line
    const C = this.cable;
    const cc = [0.3 + 0.2 * s.night, 0.3 + 0.2 * s.night, 0.32 + 0.2 * s.night];
    for (let i = 0; i + 1 < C.length; i++) {
      const a = C[i], bq = C[i + 1];
      for (let k = 0; k < 8; k++) {
        const f0 = k / 8, f1 = (k + 1) / 8;
        stroke(cv, cam, a[0] + (bq[0] - a[0]) * f0, a[1] + (bq[1] - a[1]) * f0 - 9 * Math.sin(Math.PI * f0), a[2] + (bq[2] - a[2]) * f0, a[0] + (bq[0] - a[0]) * f1, a[1] + (bq[1] - a[1]) * f1 - 9 * Math.sin(Math.PI * f1), a[2] + (bq[2] - a[2]) * f1, cc[0], cc[1], cc[2]);
      }
    }
    const tmp = [0, 0, 0];
    for (let k = 0; k < 10; k++) {
      const q = fract((tt * 2) / L + k / 10);
      this.cableAt(k & 1 ? 1 - q : q, tmp);
      this.gondola.draw(cv, cam, s, tt, this.lights, tmp[0] + (k & 1 ? 6 : 0), tmp[1], tmp[2], 0.6, k);
    }
    drawTerrain(cv, cam, this.hf, s, { near: 3, far: 2600, grow: 0.02, wave: [0.22, 3, 300, L], tt, tag: 2, waterLevel: -3 });
    const fog = { density: 1, mist: 0.75, mistLo: 120, mistHi: 300, mistScale: 160, mistDrift: 1, height: 400, thin: 1.2 };
    atmosphere(cv, cam, s, tt, L, fog, false);
    this.sea.draw(cv, cam, s, tt, L);
    this.sky.draw(cv, cam, s, tt);
    // sun shafts round the statue at golden hour (the sun sits low behind his right shoulder)
    if (this.sky.lightVis > 0.1 && s.night < 0.5) rays(cv, this.sky.lightX, this.sky.lightY, tt, L, 0.25 * this.sky.lightVis * (1 - s.night), s.glow, 70);
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.6] : [0.08, 0.08, 0.1];
    flock(cv, cam, tt, L, this.wide ? 12 : 7, 40 * Math.sin(fa), 95 + 12 * Math.sin(fa * 1.5), 30 * Math.cos(fa), 30, bc, 8);
    atmosphere(cv, cam, s, tt, L, fog);
    if (night > 0.05 && cam.project(this.top[0], this.top[1] - 12, this.top[2])) cv.washGlow(cam.sx, cam.sy, 22 * cam.ppm, 0.08 * night, 0.07 * night, 0.05 * night, true);
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.28 + 0.05, s.rim[2] * 0.25 + 0.05], 1, 1.15, 4, [6, 8]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 5));
    void noise;
  }
}

export const scene = { id: 'china-tian-tan-buddha', name: 'Tian Tan Buddha', create: (o: SceneOptions) => new TianTanBuddha(o) } satisfies SceneDef;
