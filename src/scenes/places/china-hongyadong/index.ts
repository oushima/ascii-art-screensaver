// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Hongyadong / Hongya Cave, Yuzhong, Chongqing; facts from Wikipedia
// "Hongyadong", travelchinaguide, trip.com, the Chongqing government's pages and TY Lin's Qiansimen Bridge papers):
// - An 11-storey complex about 75 m tall built against the steep cliff on the south bank of the Jialing River, in
//   the bayu diaojiaolou style (stilted wooden houses that once lined the bank): storeys stacked and stepped back
//   up the rock, each with its own dark tiled eave and upturned corners, a few pavilion towers with double eaves on
//   top; at night every eave, balcony and window is outlined in golden light with red lanterns, and the whole
//   cliff glows gold in the river.
// - Above the cliff the towers of the Jiefangbei district rise (lit offices, LED crowns); just east of the complex
//   the Qiansimen Bridge crosses the Jialing: a double-deck steel truss (road above, Rail Transit Line 6 below,
//   312 m main span) hung from a single shuttle-shaped tower about 100 m above the deck.
// - The sheet asks for a cable car: the Jialing River cableway near here was dismantled (about 2011, recalled, not
//   fetched) and the Yangtze cableway is on the other side of the peninsula, so the crossing train is a Line 6 train on the bridge's lower
//   deck instead. Unit sizes, the number of segments and the tower heights are by eye from photographs.
// - View: from across the Jialing (the river in front, Jiangbei behind the camera) at night, a slow lateral track
//   with a slight rise; river mist, cruise boats, the lights breathing and once per loop a wave of light runs up
//   the eleven storeys.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP, rampGlyph } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat, cylinder, ledShow } from '../kit/mesh.js';
import { curtainWall, hipRoof } from '../kit/arch.js';
import { Water, makeRings } from '../kit/water.js';
import { beacon, cruiseMesh, glowPoint, lightTrail, line, wake } from '../kit/cast.js';
import { TAU, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';
import { floodFacade } from '../kit/china-the-bund-solids.js';

const L = 90;
const PAINT: PaintStyle = { near: 0.62, far: 0.55, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
// world: x east along the bank, z north (towards the river and the camera), y up; the cliff foot at z = 0
// a narrow tall stack: the lowest storey on stilts BASE m above the water, eleven storeys stepping back STEP m each
const STOREY = 7.2, TIERS = 11, BASE = 9, STEP = 1.6, HALF0 = 31, X0 = -50, X1 = 50, RIVER0 = 7, RIVER1 = 470, TOP = 96, BRIDGE_X = 120;
const GOLD = [1.0, 0.72, 0.3];

const NIGHT = { ...MOODS.night, horizon: [0.06, 0.05, 0.08], glow: [0.08, 0.06, 0.08], fog: [0.09, 0.07, 0.08], fogDensity: 0.0011, exposure: 1.2 };
const BLUE = { ...MOODS.blue, horizon: [0.1, 0.1, 0.2], fog: [0.12, 0.12, 0.18], lights: 1 };
const DUSK = { ...MOODS.dusk, lights: 0.95 };

/** The wave of light that runs up the storeys once per loop (0..1 at height y and loop time). */
function surge(tt: number, y: number) {
  const p = tt / L;
  const on = smooth(0.6, 0.62, p) * (1 - smooth(0.7, 0.76, p));
  if (on <= 0) return 0;
  const front = ((p - 0.6) / 0.1) * (TOP + 20);
  return on * Math.exp(-Math.pow((y - front) / 9, 2));
}

/** A wall that leaves its dim cells blank (wash only), so the golden eaves and lit windows carry the picture. */
function quiet(m: Material): Material {
  const sub = m.shade!;
  return { ...m, shade: (f, cv) => { sub(f, cv); if (f.lum < 0.2 && f.glyph !== GL.hash && f.glyph !== GL.eq) f.glyph = f.lum < 0.1 ? 0 : GL.dot; } };
}

/** Dark glazed eave tiles whose eave edge is a strip of golden lights (with a rhythm along it). */
function eaveTile(): Material {
  return mat([0.12, 0.11, 0.11], RAMP.tile, {
    wash: 0.08, gloss: 0.3,
    shade: (f, cv) => {
      const lt = f.lights;
      const edge = f.v < 0.95;
      if (edge && lt > 0.05) {
        const s = surge(f.tt, f.y);
        const k = lt * (0.8 + 0.2 * Math.sin((TAU * 6 * f.tt) / f.L + f.x * 0.05)) + s * 1.2;
        const a = fract(f.u / 1.6);
        cv.tone(GOLD[0] * 1.6 * k + s, GOLD[1] * 1.6 * k + s, GOLD[2] * 1.6 * k + s * 0.8, 1);
        f.oR = cv.tr; f.oG = cv.tg; f.oB = cv.tb;
        f.glyph = a < 0.22 ? GL.o : f.uGlyph === GL.pipe ? GL.pipe : GL.eq;
        f.wash = 0.45;
        return;
      }
      // the slope: tile channels catching the glow from below
      const k = lt * 0.18 * Math.exp(-f.v / 2);
      cv.tone(f.R + GOLD[0] * k, f.G + GOLD[1] * k, f.B + GOLD[2] * k, 1.1);
      f.oR = cv.tr; f.oG = cv.tg; f.oB = cv.tb;
      f.glyph = f.cpm * 0.5 >= 1.2 && fract(f.u / 0.5) < 0.35 ? f.vGlyph : rampGlyph(RAMP.tile, cv.tl, ihash(Math.floor(f.u * 2), Math.floor(f.v * 2), 3) - 0.5);
    },
  });
}

class Hongyadong implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([{ at: 0, mood: DUSK }, { at: 0.12, mood: BLUE }, { at: 0.34, mood: NIGHT }, { at: 0.86, mood: BLUE }], L, 280, 220, 34);
  private sky: Sky;
  private hy = new Mesh();
  private city = new Mesh();
  private ground = new Mesh();
  private bridge = new Mesh();
  private water = new Water({ level: 0, body: [0.03, 0.03, 0.035], ripple: 0.6, scale: 8, streak: 1, reflect: 0.95, reflectDown: 0.06, mask: (_x, z) => (z > RIVER0 && z < RIVER1 ? 1 : 0) });
  private boat = cruiseMesh(50, 11, [0.3, 0.28, 0.26], [0.85, 0.55, 0.2]);
  private boat2 = cruiseMesh(38, 9, [0.28, 0.26, 0.26], [0.8, 0.2, 0.15]);
  private rings = makeRings(36);
  private lights = new Lights(20);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private lanterns: number[] = [];
  private roads: number[][][] = [];
  private beacons: number[][] = [];
  private back: number; private lift: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 30, minHFov: 32, minVFov: 34 });
    this.back = this.cam.cyl ? 260 : byAspect(this.cam.aspect, -60, 0);
    this.lift = this.cam.cyl ? 18 : 0;
    this.sky = new Sky(L, { seed: o.seed, starDensity: 5, clouds: [{ alt: 500, scale: 420, cover: 0.45, drift: 1, gain: 0.5 }] });
    const r = rng(o.seed * 17 + 11);
    // ---- the complex: eleven storeys stepping back up the cliff, a unit of wall + eave per segment and storey
    const M = this.hy;
    M.tag = 4; M.loop = L; M.shimmer = 18; M.wave = [0.18, 4, 90, L];
    const tile = eaveTile();
    // slopes and corner flicks are seen from below on the upper storeys: draw both sides
    const tile2: Material = { ...eaveTile(), twoSided: true };
    const flick: Material = { ...tile, twoSided: true };
    const gableM = mat([0.1, 0.07, 0.05], RAMP.timber, { wash: 0.06, twoSided: true, shade: (f) => { if (f.lum < 0.2) f.glyph = 0; } });
    const cliff = mat([0.1, 0.08, 0.07], RAMP.rock, { wash: 0.05 });
    const stiltM = mat([0.32, 0.16, 0.09], RAMP.timber, { wash: 0.1, shade: (f) => { const k = f.lights * 0.35; f.oR = Math.min(1, f.oR + 0.9 * k); f.oG = Math.min(1, f.oG + 0.55 * k); f.oB = Math.min(1, f.oB + 0.2 * k); f.glyph = f.vGlyph; } });
    const railM = mat([0.3, 0.18, 0.1], RAMP.timber, { twoSided: true, wash: 0.1, shade: (f) => { f.glyph = fract(f.u / 1.5) < 0.25 ? GL.pipe : GL.colon; } });
    const shaftM = quiet(floodFacade({ albedo: [0.2, 0.12, 0.07], storey: 3.4, bay: 1.8, base: 0, H: 60, cornices: [], flood: [0.5, 0.3, 0.1], on: 0.7, win: [1, 0.78, 0.4], ramp: RAMP.timber, shimmer: 18, crown: 0, winLo: 0.25, winHi: 0.8, winW: 0.5 }));
    for (let k = 0; k < TIERS; k++) {
      const y0 = BASE + k * STOREY;
      const wall = quiet(floodFacade({ albedo: [0.22, 0.13, 0.08], storey: STOREY, bay: 2.6, base: 0, H: STOREY, y0, cornices: [], flood: [0.55, 0.32, 0.12], on: 0.5, win: [1, 0.74, 0.34], ramp: RAMP.timber, shimmer: 18, crown: 0.3, winLo: 0.22, winHi: 0.78, winW: 0.6 }));
      // a narrow stack hugging the cliff: each storey steps back a little and narrows towards the top, its left
      // and right edges wandering so the outline is a ragged tower, not a slab
      const half = HALF0 - k * 1.4;
      const xa = -half + (r() - 0.5) * 6, xb = half + (r() - 0.5) * 6;
      let x = xa;
      while (x < xb - 4) {
        const w = Math.min(xb - x, 7 + r() * 9);
        const zf = -k * STEP + (r() - 0.5) * 3.5;
        const d = 8 + r() * 3;
        const tall = r() < 0.16 && k < TIERS - 2 ? 2 : 1;
        const h = STOREY * tall - 0.4;
        const cx = x + w / 2, cz = zf - d / 2;
        M.box(cx, y0, cz, w, h, d, wall, 0, null);
        // the eave: a sloped front skirt, lit along its edge, curling up at both ends
        const ov = 2.2, ey = y0 + h - 0.3, ry = ey + 2.2;
        M.quad([cx + w / 2 + ov, ey, zf + ov], [cx - w / 2 - ov, ey, zf + ov], [cx - w / 2, ry, zf - 1.2], [cx + w / 2, ry, zf - 1.2], tile2);
        {
          const xa2 = cx + w / 2 + ov, xb2 = cx - w / 2 - ov, zz = zf + ov + 0.05;
          const lift = (a: number) => (a <= 0 || a >= 1 ? 2.2 : 0);
          const cut = [0, 0.2, 0.8, 1];
          for (let q = 0; q < 3; q++) {
            const a0 = cut[q], a1 = cut[q + 1];
            const x0 = xa2 + (xb2 - xa2) * a0, x1 = xa2 + (xb2 - xa2) * a1;
            M.quad([x0, ey - 0.55 + lift(a0), zz], [x1, ey - 0.55 + lift(a1), zz], [x1, ey + 0.35 + lift(a1), zz], [x0, ey + 0.35 + lift(a0), zz], tile);
          }
        }
        // gables turned to the river, outlined in gold
        if (r() < 0.4) {
          const gy = ey + 0.3, gh = w * 0.32 + 1.5, zz = zf + ov * 0.5;
          M.quad([cx + w / 2 + 1, gy, zz], [cx - w / 2 - 1, gy, zz], [cx, gy + gh, zz], null, gableM);
          const xl = cx + w / 2 + 2.2, xr = cx - w / 2 - 2.2;
          this.gold.push(xl, gy - 0.4, zz + 0.1, cx, gy + gh + 0.4, zz + 0.1, xr, gy - 0.4, zz + 0.1, cx, gy + gh + 0.4, zz + 0.1);
          this.gold.push(xl, gy - 0.4, zz + 0.1, xl + 1.6, gy + 0.9, zz + 0.1, xr, gy - 0.4, zz + 0.1, xr - 1.6, gy + 0.9, zz + 0.1);
        }
        // stilts: the lowest storey stands on tall timber legs down to the rocks at the waterline
        if (k === 0) for (let q = cx - w / 2 + 1.5; q < cx + w / 2; q += 4) M.box(q, 0, zf + 1, 0.7, BASE, 0.7, stiltM, 0, null);
        if (r() < 0.6) this.lanterns.push(cx, ey - 1.2, zf + 1.6);
        x += w + (r() < 0.3 ? 2 + r() * 4 : 0.4);
      }
      // a terrace walkway along some storeys (a lit railing) and, now and then, a footbridge across to the cliff
      if (k % 2 === 0) this.gold.push(xa - 1, y0 + 0.6, -k * STEP + 3.8, xb + 1, y0 + 0.6, -k * STEP + 3.8);
      if (k % 3 === 1) {
        const side = k % 2 ? 1 : -1, x0 = side > 0 ? xb : xa, x1 = x0 + side * 16;
        M.quad(side > 0 ? [x1, y0, -k * STEP + 2] : [x0, y0, -k * STEP + 2], side > 0 ? [x0, y0, -k * STEP + 2] : [x1, y0, -k * STEP + 2], side > 0 ? [x0, y0 + 1.2, -k * STEP + 2] : [x1, y0 + 1.2, -k * STEP + 2], side > 0 ? [x1, y0 + 1.2, -k * STEP + 2] : [x0, y0 + 1.2, -k * STEP + 2], railM);
        this.gold.push(x0, y0 + 1.3, -k * STEP + 2.1, x1, y0 + 1.3, -k * STEP + 2.1);
      }
      // the rock behind each storey (fills the gaps between units)
      M.box(0, y0, -k * STEP - 16, 2 * half + 14, STOREY + 0.5, 12, cliff, 0, null);
    }
    // stair towers: tall narrow shafts rising through several storeys give the stack its vertical rhythm
    for (const [sx, k0, k1] of [[-24, 1, 6], [21, 3, 9], [-6, 6, 10]]) {
      const y0 = BASE + k0 * STOREY, h = (k1 - k0) * STOREY, zf = -k0 * STEP + 3;
      M.box(sx, y0, zf - 3, 5, h, 6, shaftM, 0, null);
    }
    // pavilion towers with double eaves on the top storeys
    const topTile = eaveTile();
    for (const [px, w, h] of [[-12, 13, 13], [11, 15, 17]]) {
      const y0 = BASE + TIERS * STOREY - 2, zc = -TIERS * STEP - 4;
      const wall = quiet(floodFacade({ albedo: [0.22, 0.13, 0.08], storey: h / 2, bay: 2.6, base: 0, H: h, y0, cornices: [], flood: [0.55, 0.32, 0.12], on: 0.45, win: [1, 0.74, 0.34], ramp: RAMP.timber, shimmer: 18, crown: 0.4 }));
      M.box(px, y0, zc, w, h, w * 0.8, wall, 0, null);
      hipRoof(M, { cx: px, cz: zc, w: w + 5, d: w * 0.8 + 5, eaveY: y0 + h * 0.5, ridgeY: y0 + h * 0.5 + 2.5, ridge: w * 0.5, tile: topTile, upturn: 1.2, nu: 4, nv: 2 });
      hipRoof(M, { cx: px, cz: zc, w: w + 4, d: w * 0.8 + 4, eaveY: y0 + h, ridgeY: y0 + h + w * 0.35, ridge: w * 0.3, tile: topTile, upturn: 1.6, nu: 4, nv: 3 });
    }
    // ---- the plateau above the cliff and the Jiefangbei towers
    const C = this.city;
    C.tag = 5; C.loop = L; C.shimmer = 16; C.wave = [0.2, 3, 240, L];
    const walls = [curtainWall([0.08, 0.09, 0.11], 3.8, 3, 0.26, [0.75, 0.66, 0.5]), curtainWall([0.09, 0.09, 0.11], 3.6, 2.6, 0.22, [0.55, 0.65, 0.8])];
    const crown = ledShow(mat([0.25, 0.25, 0.3], RAMP.glass), [[1, 0.75, 0.3], [1, 0.3, 0.3], [0.4, 0.8, 1]], 30, 1, 2, L, 0.9);
    const sites: number[][] = [];
    for (let k = 0; k < 900 && sites.length < 90; k++) {
      const x = (r() - 0.5) * 2600, z = -220 - Math.pow(r(), 0.7) * 1100;
      if (sites.some((s) => Math.hypot(s[0] - x, s[1] - z) < 60)) continue;
      const h = 50 + r() * (Math.abs(x) < 600 ? 200 : 110);
      const w = 22 + r() * 24, d = 22 + r() * 22, m = walls[Math.floor(r() * 2)];
      C.box(x, TOP - 4, z, w, h, d, m, (r() - 0.5) * 0.5, m);
      if (r() < 0.4) { C.box(x, TOP - 4 + h, z, w * 0.6, h * 0.08, d * 0.6, m, 0, crown); this.beacons.push([x, TOP - 4 + h * 1.08 + 2, z]); }
      sites.push([x, z]);
    }
    // the bank: the cliff west and east of the complex, the riverside road at its foot, the north bank
    const G = this.ground;
    G.tag = 6; G.loop = L;
    void RAMP;
    const groundM = mat([0.06, 0.06, 0.065], RAMP.stone, { wash: 0.03, shade: (f) => { if (f.lum < 0.2) f.glyph = 0; } });
    // the cliff beyond the complex is built over too: dark walls with scattered lit windows
    // bare rock: horizontal strata and fissures, warmed by the complex's glow near it, blank where dark
    const rockFace = mat([0.12, 0.1, 0.09], RAMP.rock, {
      wash: 0.06,
      shade: (f, cv) => {
        const near = f.lights * 0.55 * Math.exp(-Math.max(0, Math.abs(f.x) - 40) / 35);
        cv.tone(f.R + 0.9 * near * 0.3, f.G + 0.6 * near * 0.3, f.B + 0.3 * near * 0.3, 1.15);
        f.oR = cv.tr; f.oG = cv.tg; f.oB = cv.tb; f.lum = cv.tl;
        const st = fract(f.y / 4.3 + 0.25 * Math.sin(f.u * 0.07));
        if (cv.tl < 0.07) { f.glyph = 0; return; }
        if (st < 0.12) f.glyph = f.uGlyph;
        else if (fract(f.u / 9 + 0.3 * Math.sin(f.y * 0.11)) < 0.06) f.glyph = f.vGlyph;
        else f.glyph = rampGlyph(RAMP.rock, cv.tl, ihash(Math.floor(f.u * 0.8), Math.floor(f.y * 0.6), 9) - 0.5);
        f.wash = 0.08 + near * 0.15;
      },
    });
    const cliffTown = mat([0.08, 0.07, 0.065], RAMP.rock, { wash: 0.04, shade: (f, cv) => { void cv; const iu = Math.floor(f.u / 4), iv = Math.floor(f.v / 3.4); if (f.lights > 0.2 && ihash(iu, iv, 41) < 0.16 && fract(f.u / 4) > 0.3 && fract(f.v / 3.4) > 0.35) { const k = f.lights * (0.4 + 0.4 * ihash(iv, iu, 2)); f.glyph = GL.eq; f.oR = 0.95 * k; f.oG = 0.7 * k; f.oB = 0.4 * k; f.wash = 0.3; } else if (f.lum < 0.2) f.glyph = 0; } });
    for (let x = -2400; x < 2400; x += 150) {
      G.box(x + 75, 0, RIVER0 / 2, 150, 1.5, RIVER0, rockFace, 0, rockFace);
      G.box(x + 75, TOP - 4, -500, 150, 1, 860, groundM, 0, groundM);
      G.box(x + 75, 0, RIVER1 + 300, 150, 3, 600, groundM, 0, groundM);
    }
    // north bank (behind the camera; seen on wide screens): mid-rises
    for (let k = 0; k < 40; k++) {
      const x = (r() - 0.5) * 3600, z = RIVER1 + 80 + r() * 500;
      if (Math.abs(x) < 500) continue;
      const m = walls[k & 1];
      C.box(x, 3, z, 26 + r() * 20, 40 + r() * 120, 24, m, 0, m);
    }
    // the built-over cliff west and east of the complex (pieces of at most 150 m: big faces under the eye)
    // the bare rock cliff right beside the stack, then the built-over cliff further along
    for (const [a0, a1] of [[-2400, X0 - 2], [X1 + 2, 2400]]) for (let x = a0; x < a1;) {
      const near = Math.min(Math.abs(x), Math.abs(a1)) < 260 && Math.abs(x) < 260;
      const step = near ? 14 + 12 * r() : 100;
      const x2 = Math.min(a1, x + step);
      // near the stack the rock breaks into buttresses of different heights and depths (a ragged cliff top)
      const h = near ? TOP - 4 - 30 * r() * Math.min(1, Math.abs(x) / 120) : TOP - 4, dz = near ? 10 * r() : 0;
      G.box((x + x2) / 2, 0, -60 - dz, x2 - x, h, 120, near ? rockFace : cliffTown, 0, groundM);
      x = x2;
    }
    // the cliff face behind the stack's upper storeys (between the storeys and the plateau)
    for (let q = 0; q < 6; q++) { const x = X0 + 2 + q * 16 + 8; G.box(x, 0, -TIERS * STEP - 30 - 6 * r(), 17, TOP - 34 + 30 * r(), 20, rockFace, 0, groundM); }
    this.roads.push([[-2400, TOP - 3, -20], [2400, TOP - 3, -20], [2400, TOP - 3, -28], [-2400, TOP - 3, -28]]);
    // ---- the Qiansimen Bridge: a double-deck truss, a single shuttle-shaped tower, fan cables
    const B = this.bridge;
    B.tag = 7; B.loop = L;
    const truss = mat([0.45, 0.48, 0.52], RAMP.metal, { twoSided: true, emit: [0.08, 0.09, 0.11], shade: (f) => { const a = fract(f.u / 8); const lt = f.lights; const k = lt * (0.75 + 0.25 * Math.sin((TAU * 4 * f.tt) / f.L - f.z * 0.02)); if (f.v > 6.2 || f.v < 0.6) { f.glyph = f.v > 6.2 ? GL.eq : f.uGlyph; f.oR = Math.min(1, f.oR + 0.75 * k); f.oG = Math.min(1, f.oG + 0.8 * k); f.oB = Math.min(1, f.oB + 0.95 * k); f.wash = 0.35; } else if (a < 0.08) { f.glyph = f.vGlyph; f.oR = Math.min(1, f.oR + 0.3 * k); f.oG = Math.min(1, f.oG + 0.32 * k); f.oB = Math.min(1, f.oB + 0.4 * k); } else if (Math.abs(a - f.v / 7) < 0.1 || Math.abs(1 - a - f.v / 7) < 0.1) { f.glyph = a < 0.5 ? GL.back : GL.slash; f.oR = Math.min(1, f.oR + 0.3 * k); f.oG = Math.min(1, f.oG + 0.32 * k); f.oB = Math.min(1, f.oB + 0.4 * k); } else f.discard = true; } });
    const DECK = 34;
    for (let z = -40; z < RIVER1 + 120; z += 40) for (const sx of [-1, 1]) B.quad([BRIDGE_X + sx * 10, DECK - 7, z + (sx > 0 ? 40 : 0)], [BRIDGE_X + sx * 10, DECK - 7, z + (sx > 0 ? 0 : 40)], [BRIDGE_X + sx * 10, DECK, z + (sx > 0 ? 0 : 40)], [BRIDGE_X + sx * 10, DECK, z + (sx > 0 ? 40 : 0)], truss);
    const deck = mat([0.18, 0.18, 0.2], RAMP.stone, { wash: 0.05 });
    for (let z = -40; z < RIVER1 + 120; z += 40) B.quad([BRIDGE_X - 10, DECK, z], [BRIDGE_X + 10, DECK, z], [BRIDGE_X + 10, DECK, z + 40], [BRIDGE_X - 10, DECK, z + 40], deck);
    const towerM = mat([0.4, 0.4, 0.43], RAMP.stone, { wash: 0.14, shade: (f) => { const k = f.lights * 0.4; f.oR = Math.min(1, f.oR + 0.55 * k); f.oG = Math.min(1, f.oG + 0.6 * k); f.oB = Math.min(1, f.oB + 0.75 * k); } });
    const TZ = 150;
    for (const [y0, y1, r0, r1] of [[0, DECK, 3, 4.5], [DECK, DECK + 55, 4.5, 3.6], [DECK + 55, DECK + 100, 3.6, 0.8]]) cylinder(B, BRIDGE_X, TZ, y0, y1, r0, r1, 8, towerM);
    this.beacons.push([BRIDGE_X, DECK + 100, TZ]);
    this.cables = [];
    for (let c = 1; c <= 9; c++) for (const side of [-1, 1]) this.cables.push([BRIDGE_X, DECK + 55 + c * 4.5, TZ, BRIDGE_X, DECK, TZ + side * (20 + c * 15)]);
    this.roads.push([[BRIDGE_X - 4, DECK + 0.5, -40], [BRIDGE_X - 4, DECK + 0.5, RIVER1 + 120], [BRIDGE_X + 4, DECK + 0.5, RIVER1 + 120], [BRIDGE_X + 4, DECK + 0.5, -40]]);
    // the camera: a slow lateral track over the river with a slight rise, closed
    this.path = new LoopPath([[-70, 14, 300], [20, 20, 285], [85, 30, 300], [30, 40, 325], [-50, 30, 322]]);
  }
  private cables: number[][];
  /** Golden light lines (gable outlines): pairs of world points. */
  private gold: number[] = [];

  private boatAt(tt: number, k: number, out: number[]) {
    const a = TAU * fract(tt / L + k * 0.37);
    out[0] = [-120, 60, -30][k] + 220 * Math.sin(a) * (k & 1 ? -1 : 1);
    out[1] = [90, 170, 400][k] + 15 * Math.cos(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1] + this.lift, ez = this.p[2] + this.back;
    cam.lookAt(ex, ey, ez, ex * 0.35 + 14 * sway(tt, L, 2, 3, 0.6), 54 + 10 * sway(tt, L, 3, 5, 1.2) + this.lift * 0.5, -12);
    const lit = s.lights;
    this.lights.clear();
    this.lights.add(0, 30, 25, 1.4 * lit, 0.9 * lit, 0.4 * lit, 150);
    this.lights.add(0, 80, 20, 1.2 * lit, 0.8 * lit, 0.35 * lit, 120);
    this.rings.n = 0;
    const tmp = this.tmp;
    for (let b = 0; b < 3; b++) {
      this.boatAt(tt, b, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boatAt(tt + 0.4, b, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      (b === 1 ? this.boat2 : this.boat).draw(cv, cam, s, tt, this.lights, bx, 0, bz, yaw, 3 + b, 1.2);
      wake(this.rings, (u, out) => this.boatAt(u, b, out), tt, 5, 2.5, 0.9);
    }
    this.hy.draw(cv, cam, s, tt, this.lights);
    this.city.draw(cv, cam, s, tt);
    this.ground.draw(cv, cam, s, tt, this.lights);
    this.bridge.draw(cv, cam, s, tt);
    // cables: fine lines from the tower
    const ck = 0.4 + 0.6 * lit;
    for (let c = 0; c < this.cables.length; c++) { const q = this.cables[c]; if (cam.project(q[0], q[1], q[2])) { const ax = cam.sx, ay = cam.sy, ad = cam.sd; if (cam.project(q[3], q[4], q[5])) { const n = Math.max(1, Math.ceil(Math.hypot(cam.sx - ax, cam.sy - ay) * 1.3)); for (let i = 0; i <= n; i++) { const f = i / n; if ((i + c) % 2) cv.putF(ax + (cam.sx - ax) * f, ay + (cam.sy - ay) * f, ad + (cam.sd - ad) * f, GL.dot, 0.7 * ck, 0.75 * ck, 0.85 * ck); } } } }
    // gable outlines: golden light strings
    const G = this.gold;
    for (let i = 0; i < G.length; i += 6) {
      if (!cam.project(G[i], G[i + 1], G[i + 2])) continue;
      const ax = cam.sx, ay = cam.sy, ad = cam.sd;
      if (!cam.project(G[i + 3], G[i + 4], G[i + 5])) continue;
      const k = lit * 1.5 + surge(tt, G[i + 1]) * 1.2;
      cv.tone(GOLD[0] * k, GOLD[1] * k, GOLD[2] * k, 1);
      line(cv, ax, ay, ad - 0.3, cam.sx, cam.sy, cam.sd - 0.3, cv.tr, cv.tg, cv.tb);
    }
    // lanterns: red with a soft glow, breathing
    const la = this.lanterns;
    for (let i = 0; i < la.length; i += 3) {
      if (!cam.project(la[i], la[i + 1], la[i + 2])) continue;
      const k = lit * (0.75 + 0.25 * Math.sin((TAU * 5 * tt) / L + i * 0.7)) + surge(tt, la[i + 1]) * 0.8;
      cv.putF(cam.sx, cam.sy, cam.sd - 0.5, cam.ppm > 0.8 ? GL.O : GL.o, 1 * k + 0.08, 0.22 * k + 0.02, 0.1 * k + 0.02);
      if ((i / 3) % 3 === 0) cv.washGlow(cam.sx, cam.sy, 1.4, 0.18 * k, 0.04 * k, 0.02 * k);
    }
    for (let k = 0; k < this.roads.length; k++) lightTrail(cv, cam, tt, L, this.roads[k], k < 1 ? (cv.cols > 300 ? 50 : 30) : 12, k < 1 ? 3 : 2, [1, 0.95, 0.8], [1, 0.2, 0.1], 3 + k);
    // a Line 6 train crossing on the lower deck, twice per loop
    {
      const u = fract((tt * 2) / L);
      const z0 = -300 + u * (RIVER1 + 900);
      for (let c = 0; c < 6; c++) { const z = z0 - c * 20; if (z < -40 || z > RIVER1 + 120) continue; glowPoint(cv, cam, BRIDGE_X, 31.5, z, GL.eq, 0.75 * lit + 0.1, 0.85 * lit + 0.1, 0.95 * lit + 0.1, 3, 0.25); }
    }
    const fog = { density: 1, height: 160, mist: 0.4, mistLo: 0, mistHi: 22, mistScale: 140, mistDrift: 1, drop: 0.86 };
    atmosphere(cv, cam, s, tt, L, fog, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    for (let b = 0; b < this.beacons.length; b++) { const q = this.beacons[b]; beacon(cv, cam, tt, L, q[0], q[1], q[2], 30 + (b % 3) * 5, ihash(b, 7)); }
    atmosphere(cv, cam, s, tt, L, fog);
    cv.outline([0.18, 0.12, 0.06], 1, 1.2, 4, [5, 6, 7]);
    const W = cv.wash;
    for (let i = 0; i < W.length; i++) if (W[i] > 1.4) W[i] = 1.4;
  }
}

export const scene: SceneDef = { id: 'china-hongyadong', name: 'Hongyadong', create: (o: SceneOptions) => new Hongyadong(o) };
