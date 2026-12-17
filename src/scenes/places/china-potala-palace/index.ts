// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Potala Palace, Lhasa; facts from Wikipedia "Potala Palace", UNESCO WHC 707 and
// photographs of the south face):
// - The palace stands on Marpo Ri (Red Hill) at about 3,700 m, 400 m east-west and 350 m north-south, 13
//   storeys and about 117 m tall, rising from the foot of the hill to its top; inward-sloping (battered) stone
//   walls 3-5 m thick, flat roofs at many levels, straight rows of small dark windows in the upper walls.
// - The Red Palace (Potrang Marpo, 1690-94) is the crimson central block on top; the White Palace (Potrang
//   Karpo, 1649) spreads to the east and west below and beside it; a yellow block stands beside the Red Palace.
// - Every block is crowned by a dark maroon band (the penbe frieze of tamarisk twigs) set with gilt ornaments,
//   gilt roofs and victory banners (gyaltsen) stand on the Red Palace roof; long white zig-zag stairways climb
//   the south face; round bastions guard the two ends; prayer flags flutter in strings.
// - View: the sheet asked for the lake below; the Lukhang lake lies behind the palace (north) and shows the
//   plain back wall, so the view is the south face from Potala Square with its long reflecting pool in front.
// - Light: thin high-altitude light under a deep blue sky, fiery sunset on the white walls, a floodlit night
//   with pilgrims' butter lamps going round the kora path at the foot; clouds sweep fast over the Lhasa ridges.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Mood, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings } from '../kit/water.js';
import { Mesh, Lights, Material, Frag, mat, cylinder } from '../kit/mesh.js';
import { hipRoof, metal } from '../kit/arch.js';
import { flock, glowPoint, line, lightTrail } from '../kit/cast.js';
import { TAU, fract, ihash, loopTime, rng, clamp01 } from '../kit/core.js';
import { Flora } from '../kit/flora.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const FRONT = -70; // the south foot of the palace (z), x east, z north

const DAY: Mood = { ...MOODS.day, zenith: [0.02, 0.06, 0.2], horizon: [0.1, 0.18, 0.34], key: [1.25, 1.2, 1.1], amb: [0.16, 0.2, 0.3], fog: [0.2, 0.28, 0.42], fogDensity: 0.00022, exposure: 0.9 };
const GOLDEN: Mood = { ...MOODS.golden, zenith: [0.03, 0.05, 0.17], fogDensity: 0.00025 };
const SUNSET: Mood = { ...MOODS.sunset, key: [1.3, 0.55, 0.28], zenith: [0.03, 0.03, 0.12], fogDensity: 0.0003 };
const DUSK: Mood = { ...MOODS.dusk, fogDensity: 0.0003 };
const NIGHT: Mood = { ...MOODS.night, key: [0.3, 0.34, 0.48], exposure: 1.25, fogDensity: 0.00025 };
const BLUE: Mood = { ...MOODS.blue, fogDensity: 0.0003 };
const DAWN: Mood = { ...MOODS.dawn, fogDensity: 0.0003 };

const fr = (x: number) => x - Math.floor(x);
/** The square's paving: sparse marks over the wash (keeps the foreground dark and the lit share low). */
/** Gilt metal without letters (the kit's metal ramp has x and $, which repeat into letter rows on the roofs). */
const GOLD = Uint8Array.from([...".,:+*%#@"].map((c) => c.charCodeAt(0) - 32));
const SQUARE = Uint8Array.from([..."   ..,:;=+"].map((c) => c.charCodeAt(0) - 32));

/**
 * A Tibetan wall: battered plaster (white or red) with rows of small dark windows in black trapezoid frames,
 * crowned by the maroon penbe band with gilt discs. `top` is the block's top height (world y); `winFrom` the
 * height (world y) where window rows start; `big` widens the windows (the Red Palace's chapels).
 */
function tibetanWall(albedo: number[], top: number, winFrom: number, floor = 3.6, bay = 4.6, big = 1, curtain: number[] | null = null): Material {
  const band = 5.5;
  return mat(albedo, RAMP.plaster, {
    wash: 0.18, dither: 1.6,
    shade: (f: Frag) => {
      const y = f.y;
      // seams between the wall's building campaigns: a vertical rhythm every 7.3 m along the face, so a long
      // white wall never holds one letter while the camera glides along it
      if (f.cpm * 7.3 > 3 && fr(f.u / 7.3) < 0.07 && y < top - 5.5) { f.glyph = f.vGlyph; f.oR *= 0.8; f.oG *= 0.8; f.oB *= 0.8; return; }
      if (y > top - band) {
        // the penbe frieze: dark maroon twigs (short vertical marks), a white cornice line above, gilt discs
        const k = f.night * 0.25;
        if (y > top - 0.9) { f.oR = Math.min(1, f.oR * 1.1); return; }
        f.oR = 0.16 + f.R * 0.12 + k * 0.25; f.oG = 0.05 + f.G * 0.03 + k * 0.08; f.oB = 0.04 + f.B * 0.02 + k * 0.04;
        if (f.cpm * 0.5 > 1) f.glyph = fr(f.u / 0.5) < 0.5 ? GL.pipe : GL.colon;
        else {
          // too fine to resolve: twig marks re-picked a few times a loop, staggered along the band
          const uc = Math.floor(f.u * f.cpm);
          f.glyph = (uc + Math.floor((f.tt * 10) / f.L + ihash(uc, 7))) & 1 ? GL.colon : GL.pipe;
        }
        if (f.cpm * 6 > 1.5 && fr(f.u / 6 + 0.5) < 0.12 && Math.abs(y - (top - band * 0.5)) < 1) { f.glyph = GL.o; f.oR = 0.95; f.oG = 0.7; f.oB = 0.25; }
        f.wash = 0.1;
        return;
      }
      if (curtain && Math.abs(f.x - curtain[0]) < curtain[1] && y > curtain[2] && y < curtain[3]) {
        // the great black yak-hair curtain hanging in the middle of the Red Palace front, folds swaying
        const fold = fr(f.x / 2.2 + 0.15 * Math.sin((TAU * 3 * f.tt) / f.L + f.x * 0.3));
        f.glyph = fold < 0.3 ? GL.pipe : GL.colon;
        const k = 0.12 + 0.1 * f.lights;
        f.oR = f.R * k + 0.03; f.oG = f.G * k * 0.8 + 0.02; f.oB = f.B * k * 0.7 + 0.02; f.wash = 0.03;
        return;
      }
      if (y < winFrom) return;
      // windows: rows by storey, columns by bay; at a distance a row reads as a line of dark marks
      const fu = fr(f.u / bay), fv = fr((y - winFrom) / floor);
      const ww = 0.17 * big, wh = 0.28 + 0.08 * big;
      const inWin = Math.abs(fu - 0.5) < ww && Math.abs(fv - 0.45) < wh;
      const frame = Math.abs(fu - 0.5) < ww + 0.08 + (0.45 - fv) * 0.12 && Math.abs(fv - 0.45) < wh + 0.07;
      if (f.cpm * bay < 1.6 || f.cpm * floor * 0.66 < 1.2) {
        // the window row merges to a dotted dark line
        if (fv > 0.3 && fv < 0.62) {
          const on = f.lights * (ihash(Math.floor(f.u / bay), Math.floor((y - winFrom) / floor), 7) < 0.3 ? 1 : 0);
          f.glyph = ihash(Math.floor(f.u * f.cpm), Math.floor(y / floor), 3) < 0.6 ? GL.colon : GL.dot;
          f.oR = f.oR * 0.35 + on * 0.55; f.oG = f.oG * 0.35 + on * 0.35; f.oB = f.oB * 0.35 + on * 0.12;
        }
        return;
      }
      if (inWin) {
        // dark glass; some glow with butter lamps at night
        const on = f.lights * (ihash(Math.floor(f.u / bay), Math.floor((y - winFrom) / floor), 7) < 0.16 ? 1 : 0);
        f.glyph = on > 0.2 ? GL.hash : GL.eq;
        f.oR = 0.05 + on * 0.85; f.oG = 0.04 + on * 0.55; f.oB = 0.04 + on * 0.2; f.wash = on * 0.3;
      } else if (frame) {
        f.glyph = GL.hash; f.oR *= 0.12; f.oG *= 0.12; f.oB *= 0.13; f.wash = 0.02;
      }
    },
  });
}

/** Roof terraces: packed arga earth, grey-brown, with a parapet rhythm. */
const roofMat = mat([0.34, 0.3, 0.26], RAMP.stone, { wash: 0.1, shade: (f) => { if (fr(f.u / 3) < 0.1) f.glyph = f.uGlyph; } });
const gold = mat([1.0, 0.7, 0.22], GOLD, { gloss: 0.9, wash: 0.25, emit: [0.06, 0.04, 0.01] });
const goldTile = mat([1.0, 0.68, 0.2], RAMP.tile, { gloss: 0.8, wash: 0.25, emit: [0.05, 0.035, 0.01], shade: (f) => { if (fr(f.u / 0.6) < 0.35) f.glyph = f.vGlyph; } });

/** A battered block: front at zf, back at zb, x0..x1, y0..y1, walls leaning in by `b` metres over the height. */
function block(m: Mesh, x0: number, x1: number, zf: number, zb: number, y0: number, y1: number, b: number, wall: Material, side: Material = wall) {
  const A = [x0 + b, y1, zf + b], B = [x1 - b, y1, zf + b], C = [x1 - b, y1, zb - b], D = [x0 + b, y1, zb - b];
  m.quad([x0, y0, zf], [x1, y0, zf], B, A, wall);
  m.quad([x1, y0, zf], [x1, y0, zb], C, B, side);
  m.quad([x0, y0, zb], [x0, y0, zf], A, D, side);
  m.quad(A, B, C, D, roofMat);
}

class Potala implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: DAY }, { at: 0.14, mood: GOLDEN }, { at: 0.26, mood: SUNSET }, { at: 0.36, mood: DUSK },
    { at: 0.46, mood: NIGHT }, { at: 0.76, mood: BLUE }, { at: 0.86, mood: DAWN },
  ], L, 228, 140, 40, 0.6);
  private sky: Sky;
  private mesh = new Mesh();
  private hf: Heightfield;
  private hills: Heightfield;
  private water: Water;
  private rings = makeRings(4);
  private lights = new Lights(24);
  private flora = new Flora();
  private path: LoopPath;
  private p = new Float64Array(6);
  private kora: number[][];
  private flags: number[][] = []; // string end points: x0 y0 z0 x1 y1 z1 sag
  private back: number;
  private wide: boolean;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 34, minHFov: 32, minVFov: 26 });
    this.wide = this.cam.cyl;
    this.back = byAspect(this.cam.aspect, 40, 0);
    this.sky = new Sky(L, { seed: o.seed, starDensity: 14, clouds: [{ alt: 1400, scale: 700, cover: 0.42, drift: 3, gain: 0.9 }, { alt: 2400, scale: 1400, cover: 0.3, drift: 2, gain: 0.6 }] });
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 40; m.wave = [0.18, 3, 160, L];
    const white = (top: number, from: number, big = 1) => tibetanWall([0.8, 0.78, 0.72], top, from, 3.6, 4.6, big);
    const red = (top: number, from: number) => tibetanWall([0.58, 0.11, 0.08], top, from, 4.4, 7, 1.3, [-6, 9, 92, 113]);
    // ---- the white foundation walls along the foot of Marpo Ri (the stairs climb them), bastions at the ends
    block(m, -170, 160, FRONT, FRONT + 30, 0, 30, 4, white(30, 40));
    for (const x of [-182, 172]) cylinder(m, x, FRONT + 14, 0, 26, 14, 11.5, 18, white(26, 40), roofMat);
    // ---- the west quarters (white), stepping up towards the centre; the rock of the hill shows between
    block(m, -165, -66, FRONT + 24, FRONT + 110, 24, 56, 5, white(56, 34));
    block(m, -128, -62, FRONT + 36, FRONT + 110, 40, 76, 4, white(76, 50));
    // ---- the White Palace (east): the big white block, three quarters of the Red Palace's height
    block(m, 150, 178, FRONT + 26, FRONT + 100, 20, 54, 4, white(54, 32));
    block(m, 30, 152, FRONT + 20, FRONT + 120, 22, 88, 6, white(88, 36));
    block(m, 52, 140, FRONT + 34, FRONT + 120, 80, 98, 3, white(98, 82));
    // the white walls under the Red Palace
    block(m, -66, 34, FRONT + 20, FRONT + 70, 22, 66, 4, white(66, 36));
    // ---- the Red Palace on top, and the yellow block to its west
    block(m, -58, 44, FRONT + 32, FRONT + 140, 50, 120, 4, red(120, 68), red(120, 68));
    block(m, -84, -58, FRONT + 40, FRONT + 120, 46, 100, 2, tibetanWall([0.86, 0.68, 0.24], 100, 64));
    // gilt roofs and victory banners on the Red Palace
    for (const [x, w] of [[-40, 16], [-12, 22], [16, 18], [36, 12]]) {
      const zc = FRONT + 52 + (ihash(x | 0, 3) - 0.5) * 8;
      m.box(x, 116, zc, w * 0.8, 7, w * 0.8, mat([0.5, 0.12, 0.08], RAMP.plaster), 0, null);
      hipRoof(m, { cx: x, cz: zc, w: w * 1.2, d: w * 1.2, eaveY: 123, ridgeY: 123 + w * 0.45, ridge: w * 0.3, sweep: 1.5, upturn: w * 0.07, tile: goldTile, ridgeMat: gold, chiwen: w * 0.08 });
    }
    for (const [x, z, y] of [[-54, FRONT + 38, 120], [40, FRONT + 38, 120], [-80, FRONT + 44, 100], [-62, FRONT + 44, 100], [136, FRONT + 39, 98], [56, FRONT + 39, 98], [-124, FRONT + 42, 76], [-66, FRONT + 42, 76]]) {
      cylinder(m, x, z, y, y + 4.5, 1.2, 1.0, 8, gold, gold);
      cylinder(m, x, z, y + 4.5, y + 5.8, 0.7, 0.1, 6, gold);
    }
    // ---- the zig-zag stairways on the white base and wings: long ramps with white parapets
    // a flight: a white parapet on top, the dark slot of the stair under it (reads as a zig-zag line); the
    // parapet's rhythm creeps up the flight at walking pace (pilgrims climbing), which also keeps a flight that
    // lies along the camera's glide from holding one letter (burn-in: 28 s before, measured with places_check)
    const stair = mat([0.95, 0.93, 0.88], RAMP.marble, { wash: 0.2, emit: [0.05, 0.05, 0.05], shade: (f) => { if (f.v < 2.4) { f.glyph = f.uGlyph; f.oR *= 0.16; f.oG *= 0.15; f.oB *= 0.17; f.wash = 0.02; } else { const a = fr(f.u / 1.7 - (f.tt * 40) / f.L); f.glyph = f.v > 3.6 ? (a < 0.5 ? f.uGlyph : GL.colon) : a < 0.34 ? GL.hash : a < 0.67 ? GL.eq : GL.pipe; } } });
    const ramp = (xa: number, ya: number, xb: number, yb: number, z: number) => m.quad([xa, ya, z], [xb, yb, z], [xb, yb + 4.6, z], [xa, ya + 4.6, z], stair);
    // the zig-zag flights: from both ends of the foundation up towards the middle, then on up the wings
    ramp(-166, 0.5, -96, 10, FRONT - 0.6); ramp(-96, 10, -158, 19, FRONT - 0.6 + 1.2); ramp(-158, 19, -90, 27, FRONT - 0.6 + 2.4);
    ramp(156, 0.5, 86, 10, FRONT - 0.6); ramp(86, 10, 148, 19, FRONT - 0.6 + 1.2); ramp(148, 19, 80, 27, FRONT - 0.6 + 2.4);
    ramp(142, 24, 50, 40, FRONT + 20 - 0.6); ramp(50, 40, 128, 54, FRONT + 20 - 0.6 + 1.6); ramp(128, 54, 52, 68, FRONT + 20 - 0.6 + 3.2);
    ramp(-158, 26, -90, 38, FRONT + 24 - 0.6); ramp(-90, 38, -150, 50, FRONT + 24 - 0.6 + 1.6);
    ramp(-60, 24, -10, 36, FRONT + 20 - 0.6); ramp(-10, 36, -56, 48, FRONT + 20 - 0.6 + 1.6);
    // ---- the ground: the square, the reflecting pool, and Marpo Ri under the palace
    const hf = new Heightfield(256, 4, -512, -700);
    this.hf = hf;
    hf.each((x, z) => {
      const ridge = 112 * Math.exp(-Math.pow(Math.abs(x) / 270, 3.2) - Math.pow(Math.max(0, z - FRONT - 70) / 95, 2) - Math.pow(Math.max(0, FRONT + 60 - z) / 28, 2));
      const pool = Math.abs(x + 10) < 150 && z > -330 && z < -190 ? -1.2 : 0;
      return Math.max(ridge, 0) + pool;
    });
    hf.paint([
      { ...TERRAIN_MATS.rock, albedo: [0.44, 0.36, 0.28], hatch: 0.18 },
      { ...TERRAIN_MATS.earth, albedo: [0.26, 0.25, 0.23], ramp: SQUARE, hatch: 0 },
      { ...TERRAIN_MATS.grass, albedo: [0.2, 0.28, 0.14] },
    ], (x, z, h) => (h > 2 ? (ihash(Math.floor(x / 16), Math.floor(z / 16)) < 0.25 ? 2 : 0) : 1), 0.25);
    // the mountains round Lhasa: bare ridges to the north, east and west, far off
    const hl = new Heightfield(256, 40, -5120, -3000);
    this.hills = hl;
    hl.ridges(700, 1400, o.seed);
    hl.each((x, z, h) => (z < 900 && Math.abs(x) < 1800 ? -50 : h * Math.min(1, (Math.max(Math.abs(x) - 1200, z - 900) / 1200)) + 30));
    hl.paint([{ ...TERRAIN_MATS.rock, albedo: [0.4, 0.33, 0.26] }, { ...TERRAIN_MATS.snow }], (x, z, h) => (h > 620 ? 1 : 0), 0.3);
    this.water = new Water({ level: -0.3, body: [0.02, 0.05, 0.1], reflect: 0.95, ripple: 0.35, scale: 10, streak: 0.7, mask: (x, z) => (Math.abs(x + 10) < 148 && z > -328 && z < -192 ? 1 : 0) });
    // willows along the square
    for (let k = 0; k < 16; k++) for (const sx of [-1, 1]) this.flora.add('willow', -10 + sx * (168 + (k % 2) * 6), 0, -380 + k * 14, 9 + (k % 3), 0, k * 2 + (sx > 0 ? 1 : 0));
    this.flora.colors = { leaf: [0.24, 0.34, 0.14], leaf2: [0.36, 0.44, 0.18], trunk: [0.28, 0.22, 0.16], flower: [1, 1, 1] };
    // the kora: pilgrims' lamps going round the foot of the palace, clockwise
    this.kora = [[-240, 1.2, FRONT - 18], [230, 1.2, FRONT - 18], [260, 1.2, FRONT + 120], [-270, 1.2, FRONT + 120]];
    // prayer-flag strings: from a mast by the pool across the foreground, and from the roofs
    const r = rng(o.seed * 5 + 9);
    for (const [px, pz] of [[-120, -372], [110, -372]]) for (let k = 0; k < 5; k++) {
      const a = (k / 4 - 0.5) * 2.2 + (px < 0 ? 0.4 : Math.PI - 0.4);
      const len = 30 + r() * 14;
      this.flags.push([px, 18, pz, px + Math.cos(a) * len, 0.5, pz + Math.sin(a) * len * 0.5, 2.5]);
    }
    for (const [xa, xb, y, z] of [[-54, 40, 117, FRONT + 48], [70, 150, 97, FRONT + 42], [-150, -84, 81, FRONT + 36]]) this.flags.push([xa, y, z, xb, y, z, 3.5]);
    // the camera: a slow crane up from the edge of the pool, moving across the face, and back down
    this.path = new LoopPath([[-70, 14, -350], [10, 32, -340], [80, 70, -352], [20, 56, -385], [-60, 26, -378]]);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const tx = 0.4 * this.p[0] + 26 * sway(tt, L, 2, 3), ty = 52 + 0.35 * this.p[1] + 6 * sway(tt, L, 1, 3, 1);
    cam.lookAt(this.p[0], this.p[1], this.p[2] + this.back, tx, ty, FRONT + 60);
    const night = s.lights;
    this.lights.clear();
    // floodlights at the foot and on the terraces (the palace is lit at night)
    if (night > 0.02) {
      for (const x of [-150, -60, 30, 120]) this.lights.add(x, 4, FRONT - 40, 0.8 * night, 0.62 * night, 0.4 * night, 130);
      for (const x of [-40, 30]) this.lights.add(x, 70, FRONT + 5, 1.2 * night, 0.9 * night, 0.6 * night, 90);
      for (const x of [-130, 105]) this.lights.add(x, 45, FRONT + 0, 1.1 * night, 0.85 * night, 0.55 * night, 80);
    }
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 900, 0.9);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: -0.3, near: 3, far: 1100, grow: 0.012, tt, L, shimmer: 16, wave: [0.25, 4, 120, L] });
    drawTerrain(cv, cam, this.hills, s, { near: 900, far: 9000, grow: 0.01, tag: 5, tt, wave: [0.3, 2, 900, L] });
    this.prayerFlags(tt);
    atmosphere(cv, cam, s, tt, L, { density: 1, height: 900 }, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // pilgrims' butter lamps on the kora (dusk and night), birds (day)
    if (night > 0.05) lightTrail(cv, cam, tt, L, this.kora, this.wide ? 60 : 36, 1, [1.0 * night, 0.7 * night, 0.3 * night], [0.9 * night, 0.6 * night, 0.25 * night], 7);
    const fa = (TAU * 2 * tt) / L;
    const day = 1 - s.night;
    if (day > 0.1) flock(cv, cam, tt, L, this.wide ? 14 : 9, 60 * Math.sin(fa), 150 + 20 * Math.sin(fa * 1.5), FRONT + 20 + 40 * Math.cos(fa), 35, [0.05, 0.05, 0.08], 4);
    atmosphere(cv, cam, s, tt, L, { density: 1, height: 900 });
    cv.outline([s.rim[0] * 0.2 + 0.04, s.rim[1] * 0.18 + 0.04, s.rim[2] * 0.15 + 0.06], 1, 1.12, 4, [6, 3]);
  }

  /** Strings of five-coloured flags (blue, white, red, green, yellow), sagging, fluttering in the wind. */
  private prayerFlags(tt: number) {
    const cv = this.cv, cam = this.cam;
    const cols = [[0.2, 0.35, 0.95], [0.9, 0.9, 0.88], [0.9, 0.15, 0.1], [0.15, 0.7, 0.3], [0.95, 0.8, 0.15]];
    const s = this.tod.s;
    const lk = 0.25 + 0.75 * clamp01(s.key[1] + s.amb[1] * 2) + 0.4 * s.lights;
    cv.curTag = 6;
    for (let i = 0; i < this.flags.length; i++) {
      const [x0, y0, z0, x1, y1, z1, sag] = this.flags[i];
      const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
      const n = Math.max(6, Math.round(len / 1.4));
      let px = 0, py = 0, pd = 0, ok = false;
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        const wv = Math.sin((TAU * 7 * tt) / L + u * 9 + i) * 0.35;
        const x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u - sag * 4 * u * (1 - u) + wv * 0.3, z = z0 + (z1 - z0) * u + wv;
        if (!cam.project(x, y, z)) { ok = false; continue; }
        const sx = cam.sx, sy = cam.sy, sd = cam.sd;
        if (ok) line(cv, px, py, pd, sx, sy, sd, 0.3 * lk, 0.28 * lk, 0.25 * lk);
        if (k > 0 && k < n) {
          const c = cols[(k + i) % 5];
          const flap = Math.sin((TAU * 11 * tt) / L + k * 1.7 + i * 3);
          const g = flap > 0.4 ? GL.hash : flap < -0.4 ? GL.pct : GL.amp;
          const sz = cam.ppm * 0.7;
          cv.putF(sx, sy + 0.6, sd - 0.1, g, c[0] * lk, c[1] * lk, c[2] * lk);
          if (sz > 1.4) cv.putF(sx + (flap > 0 ? 1 : -1), sy + 0.6, sd - 0.1, GL.pct, c[0] * lk * 0.8, c[1] * lk * 0.8, c[2] * lk * 0.8);
        }
        px = sx; py = sy; pd = sd; ok = true;
      }
    }
  }
}

export const scene: SceneDef = { id: 'china-potala-palace', name: 'Potala Palace', create: (o: SceneOptions) => new Potala(o) };
void fract; void metal; void glowPoint;
