// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Mogao Caves, Dunhuang; fetched: Wikipedia "Mogao Caves", Heritage Science 2021
// (cliff ~40 m high, 1.7 km long), Getty and China Discovery pages; recalled from photographs: colours, tier
// layout, the walkways, poplars and dunes):
// - A cliff of soft gravel conglomerate on the west bank of the Daquan river, about 1.7 km long and up to ~40 m
//   high, sand-ochre, facing east; nearly 500 decorated caves (735 with the northern ones) cut in up to four
//   tiers, most fronted since the 1960s by a reinforced face with walkways and plain doorways.
// - The Nine-storey building (Jiucenglou) fronting Cave 96: 45 m, red timber walls, grey tiled eaves stacked up
//   the cliff with upturned corners, its top hip-and-gable roof rising just above the cliff top; inside sits the
//   35.5 m Northern Great Buddha (not visible from outside).
// - The caves hold murals (46,000 m2) in red, ochre, malachite green and lapis turquoise: rows of small seated
//   Buddhas, flying apsaras with trailing scarves on ceilings, painted clay Buddhas. One large lamp-lit cave mouth
//   near the track shows that interior (a painted seated Buddha, mural walls) instead of cutting inside, so every
//   frame still shows the cliff (deviation from the sheet's "then inside a painted cave": the brief's rule that
//   every frame shows the recognisable silhouette wins).
// - In front: a row of poplars and the dry river bed; behind the cliff the Mingsha sand dunes rise.
// - Light: the cliff faces east, so dawn and morning are golden on it; dusk and night are blue with lamplight in
//   the doorways and the moon in the east. Life: flying apsaras gliding along the cliff with ribbons (the memorable
//   pass at dusk), blowing sand, dust in the sun, swifts, a few visitors, flickering lamps.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, type Mood } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat } from '../kit/mesh.js';
import { glazedTile, hipRoof, lattice, skirt, bracketBand, timber } from '../kit/arch.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { blob, figure, lantern, stroke } from '../kit/cast.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, noise, smooth } from '../kit/core.js';
import { Carving, CARVE_RAMP, birds, PART, apsara, nicheTex, seatedBuddha, standingFigure } from '../kit/c05-buddha.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.07, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const sym = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) - 32));
const glyphs = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) - 32));
/** Gravel conglomerate: speckled, symbols only. */
const GRAVEL = glyphs(".,:;'!*%&#@"); // no dashes: horizontal letters in rows read as brick courses
const TIERS = [1.2, 10.4, 19.6, 28.6]; // floor heights of the cave tiers (m)
const CAVE_X0 = -520, CAVE_X1 = 560; // the decorated southern section
const BIG = { x: 49, w: 22, h: 23, d: 9 }; // the open painted cave by the track
/** Cliff top height along the face (tabulated at create time for the shaders). */
const cliffH0 = (x: number) => 37 + 4 * (fbm(x / 60 + 3, 1.7) - 0.5) * 2 + 3.2 * (fbm(x / 9, 4.4) - 0.5) * 2 + (x > 650 ? -9 * smooth(650, 900, x) : 0) + 2 * Math.sin(x / 23);
let CH: Float32Array | null = null;
const cliffH = (x: number) => {
  if (!CH) { CH = new Float32Array(2201); for (let i = 0; i <= 2200; i++) CH[i] = cliffH0(i - 1100); }
  const f = Math.min(2199.999, Math.max(0, x + 1100)), i = Math.floor(f);
  return CH[i] + (CH[i + 1] - CH[i]) * (f - i);
};
/** Face plane (z, the face is at z(x) and faces -z). */
const faceZ = (x: number) => 1.6 * (fbm(x / 35, 4.1) - 0.5) * 2;

// moods: a warm desert morning, a short dim day, dusk, a moonlit night that still reads, dawn
const MORNING: Mood = { ...MOODS.golden, sunElev: 9, horizon: [0.42, 0.3, 0.2], zenith: [0.05, 0.07, 0.15], key: [1.3, 0.88, 0.5], amb: [0.2, 0.17, 0.18], fog: [0.45, 0.35, 0.26], fogDensity: 0.0009 };
const DAY: Mood = { ...MOODS.day, sunElev: 30, key: [1.15, 1.0, 0.8], amb: [0.22, 0.22, 0.26], horizon: [0.3, 0.3, 0.32], zenith: [0.05, 0.09, 0.2], fog: [0.38, 0.34, 0.3], exposure: 0.9 };
const DUSK: Mood = { ...MOODS.dusk, key: [0.62, 0.42, 0.42], amb: [0.14, 0.11, 0.17], horizon: [0.32, 0.16, 0.18], lights: 0.9, exposure: 1.15 };
const NIGHT: Mood = { ...MOODS.night, key: [0.55, 0.6, 0.82], amb: [0.1, 0.11, 0.17], rim: [0.4, 0.5, 0.75], horizon: [0.06, 0.07, 0.13], fog: [0.06, 0.07, 0.12], exposure: 1.35 };
const DAWN: Mood = { ...MOODS.dawn, key: [1.05, 0.62, 0.45], amb: [0.16, 0.14, 0.2], exposure: 1.05 };

class Mogao implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: DAWN }, { at: 0.08, mood: MORNING }, { at: 0.3, mood: MORNING }, { at: 0.4, mood: DAY },
    { at: 0.5, mood: MOODS.sunset }, { at: 0.58, mood: DUSK }, { at: 0.68, mood: NIGHT }, { at: 0.9, mood: NIGHT },
  ], L, 155, 120, 32, 0.6);
  private sky: Sky;
  private cliff = new Mesh();
  private tower = new Mesh();
  private cave = new Mesh();
  private hf: Heightfield;
  private poplars: number[][] = [];
  private buddha = new Carving();
  private lights = new Lights(40);
  private path: LoopPath;
  private p = new Float64Array(6);
  private lamps: number[][] = [];
  private aim: number; private back: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 34, minHFov: 40, minVFov: 35 });
    this.aim = byAspect(this.cam.aspect, 0.94, 0.92);
    this.back = byAspect(this.cam.aspect, 8, this.cam.cyl ? 9 : 0);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1400, scale: 700, cover: 0.22, drift: 1, gain: 0.5 }], moonSize: 2.6 });
    // ---- the cliff face: 16 m segments with a ragged top, strata, cave tiers with doorways
    const C = this.cliff;
    C.tag = 4; C.loop = L; C.shimmer = 28; C.wave = [0.29, 7, 74, L];
    const big = BIG;
    const face: Material = mat([0.74, 0.56, 0.37], GRAVEL, {
      wash: 0.16, dither: 1.2,
      shade: (f) => {
        const x = f.x, y = f.y;
        // the big painted cave's mouth is open
        const caveX = (x - big.x) / (big.w / 2);
        if (Math.abs(caveX) < 1 && y < big.h * (0.7 + 0.3 * Math.sqrt(1 - caveX * caveX))) {
          f.discard = true;
          return;
        }
        // pitted conglomerate: pores that come and go slowly (object-anchored, staggered); shadow eats the grain
        {
          const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5);
          if (ihash(uc, vc, 91 + (Math.floor((f.tt * 10) / f.L + ihash(uc, vc, 93)) % 10)) < 0.27 + Math.max(0, 0.25 - f.lum) * 3) f.glyph = 0;
        }
        // erosion gullies: darker vertical runnels down the face, wavering
        const gq = fract(x / 13 + 0.3 * Math.sin(y / 9 + x / 40));
        if (gq < 0.06 && 13 * f.cpm > 3) { f.glyph = Math.floor((f.tt * 16) / f.L + x) & 1 ? f.vGlyph : GL.bang; f.oR *= 0.7; f.oG *= 0.68; f.oB *= 0.66; }
        // weathered conglomerate: darker blotches where the face is eroded (keeps the cliff from reading as masonry)
        if (noise(x / 9, y / 7) > 0.66) { f.oR *= 0.78; f.oG *= 0.76; f.oB *= 0.74; }
        if (x < CAVE_X0 || x > CAVE_X1) { // the northern section: raw holes, irregular
          const cx = Math.floor(x / 7), cy = Math.floor(y / 6);
          const fx = x / 7 - cx, fy = y / 6 - cy;
          if (ihash(cx, cy, 5) < 0.45 && fx > 0.3 && fx < 0.75 && fy > 0.25 && fy < 0.7 && y < cliffH(x) - 4) { f.oR *= 0.2; f.oG *= 0.18; f.oB *= 0.16; f.glyph = 0; f.wash = 0.02; }
          return;
        }
        // a few large arched cave mouths with lamp-lit painted interiors: a gilded seated Buddha against murals of
        // red, turquoise and ochre rows of small Buddhas
        {
          const mk = Math.round((x - 31) / 52), mx = 31 + mk * 52 + 8 * (ihash(mk, 17) - 0.5);
          const mw = 3.2 + 1.0 * ihash(mk, 18), mb = ihash(mk, 19) < 0.5 ? TIERS[0] : TIERS[1], mh = 6.5 + 1.5 * ihash(mk, 20);
          const ax = (x - mx) / mw;
          if (Math.abs(x - mx) < 40 && Math.abs(x) > 20 && Math.abs(x - big.x) > 12 && mb + mh + 3 < cliffH(x)) {
            const topY = mb + mh - (1 - Math.sqrt(Math.max(0, 1 - ax * ax))) * 1.6;
            if (Math.abs(ax) < 1 && y > mb && y < topY) {
              const glow = 0.6 + 0.6 * f.lights, fl = 0.85 + 0.15 * Math.sin((TAU * (11 + (mk & 3)) * f.tt) / f.L + mk);
              const q = (y - mb) / mh, fig = Math.abs(ax) < 0.32 - 0.15 * Math.max(0, q - 0.55) && q < 0.78;
              let r = 0.9, g = 0.62, b = 0.3, gl = (Math.floor((f.tt * 10) / f.L + ihash(Math.floor(y * 2), Math.floor(x * 2), 33)) & 1) ? GL.at : GL.pct;
              if (!fig) {
                const row = Math.floor(y / 0.9), col = Math.floor(x / 0.8 + (row & 1) * 0.5), hu = ihash(row, col, 23);
                if (hu < 0.4) { r = 0.85; g = 0.22; b = 0.12; } else if (hu < 0.7) { r = 0.2; g = 0.7; b = 0.66; } else { r = 0.8; g = 0.55; b = 0.25; }
                gl = ihash(row, col, 29 + (Math.floor((f.tt * 12) / f.L + ihash(row, col, 31)) % 12)) < 0.5 ? GL.hash : GL.plus; // lamplight flickers over the paint
              }
              const k = glow * fl * (fig ? 1.1 : 0.6) * (1 - 0.35 * Math.abs(ax));
              f.oR = r * k; f.oG = g * k; f.oB = b * k; f.glyph = gl; f.wash = 0.35 * glow;
              return;
            }
            if (Math.abs(ax) < 1.25 && y > mb - 0.3 && y < topY + 0.8) { f.oR *= 0.55; f.oG *= 0.52; f.oB *= 0.5; f.glyph = f.vGlyph; return; }
          }
        }
        // the honeycomb: cave mouths in four tiers, irregular in size and spacing, black holes with rounded tops;
        // at dusk and night some glow dimly with lamplight
        for (let k = 0; k < TIERS.length; k++) {
          const y0 = TIERS[k] + 2.4 * (noise(x / 37 + k * 5, k) - 0.5) * 2; // tiers wander up and down
          if (y < y0 - 0.8 || y > y0 + 6.8) continue;
          if (y0 + 6 > cliffH(x) - 2) break;
          const pitch = 4.6 + 1.6 * ihash(Math.floor(x / 50), k, 5);
          const cx = Math.floor((x + k * 2.9) / pitch), fx = (x + k * 2.9) / pitch - cx;
          if (ihash(cx, k, 11) < 0.12) break; // a stretch without a cave
          const hw = (0.7 + 1.1 * ihash(cx, k, 3)) / pitch, dh = 2.2 + ihash(cx, k, 2) * 2.6, yb = y0 - 0.6 + 2.2 * ihash(cx, k, 4);
          const ax = (fx - 0.5) / hw;
          const top = yb + dh - (1 - Math.sqrt(Math.max(0, 1 - ax * ax))) * 0.9;
          if (Math.abs(ax) < 1 && y > yb && y < top) {
            const on = f.lights * (0.75 + 0.25 * Math.sin((TAU * (9 + (cx % 4)) * f.tt) / f.L + cx));
            const lit = ihash(cx, k, 7) < 0.12 ? on * 0.6 : 0;
            const b = lit * (0.4 + 0.3 * ihash(Math.floor(x * 2), Math.floor(y * 2), 3));
            f.oR = 0.03 + b * 0.95; f.oG = 0.025 + b * 0.55; f.oB = 0.02 + b * 0.25;
            f.glyph = lit > 0.3 ? (ihash(Math.floor(y * 1.3), cx, k) < 0.5 ? GL.colon : GL.plus) : 0;
            f.wash = 0.02 + lit * 0.4;
          } else if (Math.abs(ax) < 1.35 && y > yb - 0.3 && y < top + 0.5) { f.oR *= 0.6; f.oG *= 0.58; f.oB *= 0.56; } // shadowed rim
          break;
        }
      },
    });
    const top = mat([0.66, 0.5, 0.33], GRAVEL, { wash: 0.1, dither: 1.2 });
    for (let x = -1000; x < 1000; x += 6) {
      const x1 = x + 6, h0 = cliffH(x), h1 = cliffH(x1), z0 = faceZ(x), z1 = faceZ(x1);
      C.quad([x, 0, z0], [x1, 0, z1], [x1, h1, z1], [x, h0, z0], face);
      // the plateau edge, a few metres back, then the heightfield takes over
      C.quad([x, h0, z0], [x1, h1, z1], [x1, h1 + 0.6, z1 + 12], [x, h0 + 0.6, z0 + 12], top);
    }
    // walkways along the tiers (the 1960s facing): ledges with a railing rhythm
    const ledge = mat([0.42, 0.27, 0.15], sym('.:;!|1]#'), { wash: 0.12, shade: (f) => { if (fract(f.u / 2.2) < 0.18 && 2.2 * f.cpm > 1.5) f.glyph = f.vGlyph; else if (f.ny > 0.5) f.glyph = GL.dash; } });
    for (let k = 1; k < TIERS.length; k++) {
      for (let x = CAVE_X0; x < CAVE_X1; x += 40) {
        if (ihash(x, k, 3) < 0.15) continue;
        const xc = x + 20, len = 34 + 6 * ihash(x, k, 1);
        if (TIERS[k] + 8 > cliffH(xc)) continue;
        if (Math.abs(xc) < 30 || Math.abs(xc - big.x) < 25) continue;
        C.box(xc, TIERS[k] - 0.5, faceZ(xc) - 1.1, len, 0.5, 2.2, ledge);
        C.box(xc, TIERS[k], faceZ(xc) - 2.1, len, 1.1, 0.12, ledge, 0, null);
      }
    }
    // wooden stairs zigzag up between the walkways
    for (let x = CAVE_X0 + 25; x < CAVE_X1; x += 95) {
      if (Math.abs(x) < 40 || Math.abs(x - big.x) < 30) continue;
      for (let k = 0; k + 1 < TIERS.length; k++) {
        if (TIERS[k + 1] + 8 > cliffH(x)) break;
        const dir = k & 1 ? -1 : 1, z = faceZ(x) - 1.6, xa = x - dir * 5, xb = x + dir * 5;
        const p0 = [Math.min(xa, xb), dir > 0 ? TIERS[k] : TIERS[k + 1], z - 1], p1 = [Math.max(xa, xb), dir > 0 ? TIERS[k + 1] : TIERS[k], z - 1];
        C.quad([p0[0], p0[1], z - 1.2], [p1[0], p1[1], z - 1.2], [p1[0], p1[1] + 1.1, z - 1.2], [p0[0], p0[1] + 1.1, z - 1.2], ledge);
      }
    }
    // ---- the Nine-storey building at x = 0
    const T = this.tower;
    T.tag = 5; T.loop = L; T.shimmer = 20; T.wave = [0.15, 4, 40, L];
    const tile = { ...glazedTile([0.35, 0.34, 0.32]), emit: [0.028, 0.023, 0.021] };
    const red = mat([0.78, 0.12, 0.055], RAMP.timber, { wash: 0.22, emit: [0.07, 0.014, 0.007], shade: (f) => { if (fract(f.u / 2.8) < 0.14) f.glyph = f.vGlyph; } });
    const win = lattice([0.5, 0.14, 0.08], [1, 0.66, 0.3], 0.4);
    // painted bracket band: blue-green and red blocks in a dense rhythm (symbols only)
    const br = mat([0.16, 0.42, 0.38], RAMP.metal, { wash: 0.14, shade: (f) => { const q = fract(f.u / 1.1); f.glyph = q < 0.2 ? GL.pipe : q < 0.6 ? GL.hash : GL.eq; if (Math.floor(f.u / 1.1) % 3 === 1) { f.oR *= 2.2; f.oG *= 0.7; f.oB *= 0.6; } } });
    const zf = faceZ(0);
    let y = 0;
    for (let k = 0; k < 8; k++) {
      const sh = k / 8;
      const w = 30 - 9 * sh, d = (k === 0 ? 16 : 12 - 3 * sh), h = k === 0 ? 6 : 2.2;
      const cz = zf - d / 2 + 1;
      T.box(0, y, cz, w, h, d, k % 2 === 0 ? red : red, 0, null);
      // the front: lattice windows in the middle bays
      T.quad([-w * 0.3, y + h * 0.2, cz - d / 2 - 0.05], [w * 0.3, y + h * 0.2, cz - d / 2 - 0.05], [w * 0.3, y + h * 0.82, cz - d / 2 - 0.05], [-w * 0.3, y + h * 0.82, cz - d / 2 - 0.05], win);
      bracketBand(T, 0, cz, w + 0.4, d + 0.4, y + h, y + h + 0.6, br);
      // the eave: a skirt from beyond the body back to its line, corners lifted
      const ov = 4.2 - 1 * sh;
      skirt(T, 0, cz, 0, w + ov * 2, d + ov * 2, w * 0.9, d * 0.9, y + h + 0.2, y + h + 2.8, tile, tile, 2.4, 1.7);
      y += h + 2.2;
    }
    // top storey and the hip-and-gable roof that rises above the cliff top
    T.box(0, y, zf - 5, 19, 2.4, 10, red, 0, null);
    bracketBand(T, 0, zf - 5, 19.4, 10.4, y + 2.4, y + 3, br);
    hipRoof(T, { cx: 0, cz: zf - 5, w: 28, d: 17, eaveY: y + 2.9, ridgeY: y + 10, ridge: 10, tile, ridgeMat: tile, chiwen: 1.8, beasts: 3, sweep: 1.7, upturn: 2.8 }, 0.45);
    this.lamps.push([-12, 2.6, zf - 17.5], [12, 2.6, zf - 17.5]);
    // ---- the big painted cave: mouth, mural walls and ceiling lit by lamps, a painted seated Buddha inside
    const K = this.cave;
    K.tag = 8; K.loop = L; K.shimmer = 20;
    const mural: Material = mat([0.68, 0.34, 0.19], RAMP.plaster, {
      wash: 0.28, emit: [0.14, 0.057, 0.03],
      shade: (f) => {
        const border = Math.abs(f.x - big.x) > 5.3 + 1.25 * Math.sin(f.y / 3) || f.y > 15 + 1.7 * Math.cos((f.x - big.x) / 4);
        if (border) {
          f.oR *= 0.48;
          f.oG = f.oG * 1.45 + 0.13;
          f.oB = f.oB * 1.68 + 0.17;
        }
        const scroll = Math.sin(f.x * 0.63 + 0.55 * Math.sin(f.y * 0.7));
        if (f.y > 12.5 && Math.abs(f.y - 16.8 - 1.5 * scroll) < 0.48) {
          // Ochre bands from the painted canopy continue into the blue mural field.
          f.glyph = scroll > 0 ? GL.slash : GL.back;
          f.oR = 0.74; f.oG = 0.42; f.oB = 0.16;
        }
        // rows of small painted seated Buddhas (thousand-Buddha motif) in mineral colours
        if (nicheTex(f, 0.9, 1.1, 0.4, 20, 0.6, 1.6, 3)) {
          const hu = ihash(Math.floor(f.u / 0.9), Math.floor(f.v / 1.1), 8);
          if (hu < 0.35) { f.oR *= 0.45; f.oG *= 1.5; f.oB *= 1.6; } else if (hu < 0.55) { f.oG *= 1.15; f.oB *= 0.7; }
        }
      },
    });
    const ceil = mat([0.42, 0.22, 0.14], RAMP.plaster, { wash: 0.2, shade: (f) => { const a = fract(f.u / 2), b = fract(f.v / 2); if (a < 0.12 || b < 0.12) { f.glyph = a < 0.12 ? f.vGlyph : f.uGlyph; f.oR *= 0.5; f.oG *= 1.3; f.oB *= 1.4; } } });
    const zb = faceZ(big.x), x0 = big.x - big.w / 2, x1 = big.x + big.w / 2, W2 = big.w * 0.75;
    // inner chamber wider than the mouth: back wall, side walls, ceiling, floor
    K.quad([big.x - W2, 0, zb + big.d], [big.x + W2, 0, zb + big.d], [big.x + W2, big.h, zb + big.d], [big.x - W2, big.h, zb + big.d], mural);
    K.quad([x0, 0, zb], [big.x - W2, 0, zb + big.d], [big.x - W2, big.h, zb + big.d], [x0, big.h, zb], mural);
    K.quad([big.x + W2, 0, zb + big.d], [x1, 0, zb], [x1, big.h, zb], [big.x + W2, big.h, zb + big.d], mural);
    K.quad([x1, big.h, zb], [x0, big.h, zb], [big.x - W2, big.h + 2.5, zb + big.d], [big.x + W2, big.h + 2.5, zb + big.d], ceil);
    K.quad([x0, 0.02, zb], [x1, 0.02, zb], [big.x + W2, 0.02, zb + big.d], [big.x - W2, 0.02, zb + big.d], mat([0.3, 0.22, 0.16], GRAVEL));
    const B = this.buddha;
    B.tag = 9; B.shimmer = 20;
    B.mats[0] = { albedo: [0.95, 0.68, 0.32], ramp: CARVE_RAMP, wash: 0.2 }; // gilded skin
    const robe = B.addMat({ albedo: [0.78, 0.2, 0.1], ramp: CARVE_RAMP, wash: 0.2 });
    const halo = B.addMat({ albedo: [0.2, 0.62, 0.58], ramp: CARVE_RAMP, wash: 0.25 });
    const thr = B.addMat({ albedo: [0.5, 0.38, 0.22], ramp: CARVE_RAMP });
    seatedBuddha(B, { h: 10.6, y: 0, z: 0.4, shoulders: 0.26, head: 0.13, throne: 2.8, halo: 0.22, mandorla: 0.62, hands: 'abhaya', robe, haloMat: halo, throneMat: thr });
    standingFigure(B, { h: 8.2, x: -6.7, z: 1.4, kind: 'bodhisattva', robe: halo, haloMat: robe });
    standingFigure(B, { h: 8.2, x: 6.7, z: 1.4, kind: 'disciple', robe });
    B.place(big.x, 0.02, zb + big.d - 0.05, Math.PI);
    void PART;
    // ---- ground: the dry river bed and gravel plain in front, the plateau and the Mingsha dunes behind
    const hf = new Heightfield(512, 8, -2048, -1400);
    this.hf = hf;
    hf.each((x, z) => {
      if (z < 12) {
        const bed = Math.exp(-Math.pow((z + 120) / 30, 2)); // the river bed runs along the foot of the cliff
        return 0.6 * fbm(x / 40, z / 40) - 1.4 * bed - 0.3;
      }
      const base = cliffH(x) - 1 + 0.02 * Math.max(0, z - 10);
      // the dunes: ridges rising behind the plateau
      const dz = Math.max(0, z - 70);
      const w = x / 520 + 0.7 * fbm(z / 400, x / 900);
      const fr2 = w - Math.floor(w), prof = fr2 < 0.7 ? fr2 / 0.7 : (1 - fr2) / 0.3;
      return base + Math.min(1, dz / 260) * (35 + 85 * (0.5 - 0.5 * Math.cos(Math.PI * prof)) * (0.65 + 0.35 * fbm(z / 300, x / 300)));
    });
    hf.paint([{ ...TERRAIN_MATS.sand, albedo: [0.62, 0.46, 0.3] }, { ...TERRAIN_MATS.sand, albedo: [0.8, 0.58, 0.34], hatch: 0.25 }, { ...TERRAIN_MATS.earth, albedo: [0.32, 0.26, 0.19] }], (x, z) => (z < 12 ? 2 : z > 80 ? 1 : 0), 0.2);
    // poplars in front of the cliff, and small stupas on the far bank
    for (let k = 0; k < 150; k++) {
      const x = -900 + k * 12 + ihash(k, 1) * 7;
      if (ihash(k, 4) < 0.3 || (x > -24 && x < 95)) continue;
      this.poplars.push([x, -26 - ihash(k, 2) * 10, 12 + 8 * ihash(k, 3), k]);
    }
    // the camera: a closed lateral loop along the cliff, near lane going north, farther and higher lane back
    this.path = new LoopPath([[47, 10, -53], [52, 12, -48], [60, 13, -45], [66, 16, -53], [57, 18, -60], [46, 14, -59]]);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    // the path is phased so its close pass by the painted cave falls at dusk
    this.path.at(tt / L - 0.314, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2] - this.back;
    // The painted chamber fills the view. The nine eaves appear at its left as the camera moves across the cliff.
    const tx = BIG.x - byAspect(cam.aspect, 1, 5) + ex * (1 - this.aim) * 0.3
      + 5 * sway(tt, L, 2, 3, 0.4) + 5 * s.night;
    cam.lookAt(ex, ey, ez, tx, 14.5 + 2.6 * sway(tt, L, 1, 3, 1.3), 0);
    const night = s.lights;
    this.lights.clear();
    // butter lamps in the painted cave (always a little lit), lanterns at the foot of the building
    const fl = 0.85 + 0.15 * Math.sin((TAU * 23 * tt) / L) * Math.sin((TAU * 7 * tt) / L + 1);
    const cl = (0.95 + 0.55 * night) * fl;
    this.lights.add(BIG.x - 3, 1.2, faceZ(BIG.x) + BIG.d - 4, 2.2 * cl, 1.3 * cl, 0.6 * cl, 16);
    this.lights.add(BIG.x + 3, 1.2, faceZ(BIG.x) + BIG.d - 4, 2.2 * cl, 1.3 * cl, 0.6 * cl, 16);
    this.lights.add(BIG.x - 1, 10, faceZ(BIG.x) - 5, 1.55 * cl, 1.12 * cl, 0.76 * cl, 24);
    for (let k = 0; k < this.lamps.length; k++) { const q = this.lamps[k]; lantern(cv, cam, s, this.lights, q[0], q[1], q[2], 0.9, night, [1, 0.3, 0.12], 0.06 * Math.sin((TAU * (4 + k) * tt) / L + k), k); }
    // floodlights at night wash the tower from below
    this.lights.add(0, 1, faceZ(0) - 30, 1.7 * night, 1.15 * night, 0.7 * night, 95);
    // warm uplights at the foot of the cliff paint pools on the honeycomb at night
    for (let k = -5; k <= 6; k++) { const ux = k * 48 + 20; if (Math.abs(ux) < 20) continue; this.lights.add(ux, 2, faceZ(ux) - 7, 1.7 * (0.35 + night), 1.15 * (0.35 + night), 0.66 * (0.35 + night), 42); }
    // path lamps along the foot of the cliff
    for (let k = 0; k < 14; k++) {
      const x = -260 + k * 40 + (k > 6 ? 20 : 0);
      if (Math.abs(x) < 20) continue;
      lantern(cv, cam, s, k % 3 === 0 ? this.lights : null, x, 2.2, faceZ(x) - 8, 0.6, night, [1, 0.62, 0.25], 0, k + 7);
    }
    this.cliff.draw(cv, cam, s, tt, this.lights);
    this.tower.draw(cv, cam, s, tt, this.lights);
    this.cave.draw(cv, cam, s, tt, this.lights);
    this.buddha.draw(cv, cam, s, tt, L, this.lights);
    // poplars: slender columns of foliage on a short trunk, swaying in the wind
    cv.curTag = 6;
    for (let k = 0; k < this.poplars.length; k++) {
      const q = this.poplars[k], x = q[0], z = q[1], h = q[2];
      if (Math.abs(x - cam.ex) > 700) continue;
      const w = 0.25 * Math.sin((TAU * (3 + (k % 3)) * tt) / L + k) + 0.15 * Math.sin((TAU * 7 * tt) / L + k * 1.7);
      stroke(cv, cam, x, 0, z, x, h * 0.3, z, 0.22, 0.17, 0.12);
      for (let b = 0; b < 3; b++) {
        const yy = h * (0.42 + b * 0.2), lean = w * (0.4 + b * 0.4);
        blob(cv, cam, s, x + lean, yy, z, h * (0.13 - b * 0.02), b === 2 ? [0.42, 0.46, 0.16] : [0.3, 0.4, 0.14], RAMP.foliage, k * 3 + b, 2.6, 0.4, 0.9, 0.08);
      }
    }
    drawTerrain(cv, cam, this.hf, s, { near: 3, far: 1800, grow: 0.03, tag: 2, wave: [0.32, 7, 140, L], tt });
    // visitors on the walkways by day
    const day = 1 - s.night;
    if (day > 0.2) for (let k = 0; k < 10; k++) {
      // each visitor strolls back and forth along a walkway (a closed, continuous walk)
      const tier = 1 + (k % 2), x = -10 + 190 * Math.sin(TAU * (tt / L + ihash(k, 9)));
      if (Math.abs(x) < 30 || Math.abs(x - BIG.x) < 25) continue;
      figure(cv, cam, s, x, TIERS[tier], faceZ(x) - 1.5, 1.65, [0.2 + 0.4 * ihash(k, 2), 0.16, 0.14], fract((tt * 40) / L + ihash(k, 3)));
    }
    atmosphere(cv, cam, s, tt, L, { density: 0.9, height: 260, mist: 0.35, mistLo: 0, mistHi: 14, mistScale: 120, mistDrift: 2 }, false);
    this.sky.draw(cv, cam, s, tt);
    // swifts over the cliff by day
    if (day > 0.3) birds(cv, cam, tt, L, 14, 60 * Math.sin((TAU * 2 * tt) / L), 48 + 4 * Math.sin((TAU * 3 * tt) / L), -20, 40, [0.12, 0.1, 0.09], 5);
    // apsaras: five gliding along the cliff on closed loops; at dusk a group sweeps close past the building
    const glow = clamp01(0.6 + night * 0.8);
    const ua = tt / L, wA = smooth(0.5, 0.57, ua) * (1 - smooth(0.66, 0.73, ua));
    for (let k = 0; k < 5; k++) {
      const ph = TAU * (tt / L + k / 5) * (k < 3 ? 1 : -1);
      let ax = 230 * Math.sin(ph) + (k - 2) * 25, az = -16 - 22 * (1 + Math.cos(ph)) - k * 3;
      let ay = 24 + 9 * Math.sin(ph * 2 + k) + k * 2;
      let dirx = Math.cos(ph) * (k < 3 ? 1 : -1), dirz = Math.sin(ph) * (k < 3 ? 1 : -1) * 0.15;
      // the memorable moment: at dusk the five come close, flying with the camera between it and the cliff
      if (wA > 0) {
        const sx = ex + 4 + (k - 2) * 8 + 5 * Math.sin((TAU * 7 * tt) / L + k), sz = ez + 34 + (k % 3) * 3, sy = ey + 6 + 3 * k + 1.5 * Math.sin((TAU * 5 * tt) / L + k * 2);
        ax += (sx - ax) * wA; ay += (sy - ay) * wA; az += (sz - az) * wA; dirx += (1 - dirx) * wA; dirz *= 1 - wA;
      }
      const dl = Math.hypot(dirx, dirz) || 1;
      const rib = k % 2 ? [0.3, 0.85, 0.8] : [1, 0.42, 0.3];
      apsara(cv, cam, tt, L, ax, ay, az, dirx / dl, dirz / dl, 5, [0.95, 0.78, 0.55], rib, [0.95, 0.85, 0.6], glow, k);
    }
    // blowing sand near the ground, and dust motes catching the sun
    this.sand(tt, s.key, day);
    atmosphere(cv, cam, s, tt, L, { density: 0.9, height: 260, mist: 0.35, mistLo: 0, mistHi: 14, mistScale: 120, mistDrift: 2 });
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.24 + 0.05, s.rim[2] * 0.2 + 0.05], 1, 1.15, 4, [6, 2]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 5) | (1 << 8) | (1 << 9));
  }

  /** Sand streaks blown along the ground (world-anchored, periodic): n grains around the camera. */
  private sand(tt: number, key: number[], day: number) {
    const cv = this.cv, cam = this.cam;
    const n = Math.round((cv.cols * cv.rows) / 90);
    const box = 160;
    for (let i = 0; i < n; i++) {
      const a = ihash(i, 31), b = ihash(i, 32), c = ihash(i, 33);
      const q = fract((tt * (2 + (i % 3))) / L + a);
      let x = (b - 0.5) * box * 2 + q * box * 2, z = -30 - c * 120;
      x += Math.round((cam.ex - x) / (box * 2)) * box * 2;
      const y = 0.4 + 2.5 * ihash(i, 34) + 1.2 * Math.sin(TAU * q * 3 + i);
      if (!cam.project(x, y, z)) continue;
      const near = clamp01(1.3 - cam.sd / 150) * Math.sin(Math.PI * q);
      if (near < 0.05) continue;
      const k = (0.18 + 0.4 * day) * near;
      cv.putF(cam.sx, cam.sy, cam.sd, ihash(i, 35) < 0.5 ? GL.dash : GL.tilde, (key[0] * 0.5 + 0.3) * k, (key[1] * 0.4 + 0.24) * k, (key[2] * 0.3 + 0.16) * k);
    }
  }
}

export const scene = { id: 'china-mogao-caves', name: 'Mogao Caves', create: (o: SceneOptions) => new Mogao(o) } satisfies SceneDef;
void timber;
