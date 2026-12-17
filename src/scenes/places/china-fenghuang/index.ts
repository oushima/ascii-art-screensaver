// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Fenghuang Ancient Town, Xiangxi, Hunan; facts from Wikipedia "Fenghuang
// County" and "Tuojiang, Fenghuang", Lonely Planet "Hong Bridge", China Highlights and China Discovery guides,
// and photographs of the riverside at night):
// - The Tuo River runs through the old town, about 50-80 m wide (64 m here), shallow and slow; the stilted houses
//   (diaojiaolou) stand along it in groups that total about 240 m, densest on both sides of the Hong Bridge.
// - A diaojiaolou is a Tujia/Miao timber house of two or three storeys whose river front stands on tall thin
//   wooden posts over the water, with a projecting balcony, dark timber walls with many small windows and small
//   grey-tile roofs with turned-up eaves; the houses climb the slope behind in rows.
// - Hong Bridge (Rainbow Bridge, Wind and Rain Bridge), first built in the early Hongwu years of the Ming (1368)
//   and rebuilt in its present form: stone arches (three here) carrying a two-floor covered timber gallery with a
//   raised pavilion tower in the middle (count of arches, 76 m length and tower height are by eye, unconfirmed).
// - Opposite the stilt houses: the red sandstone city wall with the North Gate tower by the river, the stepping
//   stones (tiaoyan) across the water below it; downstream the white hexagonal Wanming Pagoda on the bank.
// - At night every eave, ridge, balcony and the bridge are outlined with warm gold lights that double in the
//   water; tourists set small candle lanterns afloat; wooden boats are poled past; mist lies on the river.
// - Fetched sources confirmed the two-floor bridge (1368), the 240 m of stilt houses and their flood purpose;
//   the river width, the pagoda, the city wall, the stepping stones and the gold outline lights are recalled.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Frag, Lights, Material, Mesh, mat } from '../kit/mesh.js';
import { glazedTile, hall, lattice, pagodaN, ridgeTile, timber, wall } from '../kit/arch.js';
import { Water, makeRings } from '../kit/water.js';
import { canopyBoatMesh, figure, glowPoint, lantern, wake } from '../kit/cast.js';
import { lightRoof } from '../kit/china-wuzhen-town.js';
import { TAU, clamp01, fract, ihash, loopTime, rng } from '../kit/core.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.62, far: 0.55, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const RW = 32; // half the river width
const ZB = 170; // the Hong Bridge
const GOLD = [1.0, 0.72, 0.3];
const fr = (x: number) => x - Math.floor(x);

/** Gold light strings along the eaves (and the whole ridge band) at night, softly breathing. */
function eaveLights(m: Material, band = 0.3, period = 0.55): Material {
  const sub = m.shade;
  return {
    ...m,
    shade: (f: Frag, cv) => {
      if (sub) sub(f, cv);
      if (f.lights < 0.08 || f.v > band) return;
      const k = f.lights * (0.8 + 0.2 * Math.sin((TAU * 6 * f.tt) / f.L + f.u * 0.7 + f.face));
      if (period * f.cpm >= 1.6 && fr(f.u / period) > 0.45) return;
      f.glyph = period * f.cpm >= 1.6 ? GL.o : GL.dot;
      f.oR = Math.min(1, GOLD[0] * k); f.oG = Math.min(1, GOLD[1] * k); f.oB = Math.min(1, GOLD[2] * k); f.wash = 0.55;
    },
  };
}
/** Unlit cells become empty (OLED black, negative space) except where something glows. */
function sparse(m: Material, thr: number): Material {
  const sub = m.shade;
  return { ...m, shade: (f, cv) => { if (sub) sub(f, cv); if (f.lum < thr && f.wash < 0.3 && ihash(Math.floor(f.u * 3), Math.floor(f.v * 3), 5) < 0.8) f.glyph = 0; } };
}
/** Dark timber with small windows that glow gold at night (u along the wall, v up). */
function stiltWall(seed: number): Material {
  return mat([0.3, 0.19, 0.11], RAMP.timber, {
    wash: 0.1,
    shade: (f) => {
      if (fr(f.u / 0.5) < 0.2) f.glyph = f.vGlyph;
      const st = Math.floor(f.v / 2.9), fv = fr(f.v / 2.9), bay = Math.floor(f.u / 1.6), fu = fr(f.u / 1.6);
      if (fv > 0.35 && fv < 0.8 && fu > 0.2 && fu < 0.8) {
        const on = ihash(bay, st, seed + f.face) < 0.7 ? f.lights * (0.85 + 0.15 * Math.sin((TAU * 5 * f.tt) / f.L + bay * 2.1 + st)) : 0;
        if (on > 0.05) { f.glyph = 1.4 * f.cpm > 2 && fr(f.u / 0.35) < 0.25 ? f.vGlyph : GL.hash; f.oR = Math.min(1, GOLD[0] * on * 0.95); f.oG = Math.min(1, GOLD[1] * on * 0.85); f.oB = Math.min(1, GOLD[2] * on * 0.7); f.wash = 0.5; }
        else { f.glyph = GL.colon; f.oR *= 0.4; f.oG *= 0.4; f.oB *= 0.4; }
      }
    },
  });
}

class Fenghuang implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.blue, key: [0.45, 0.5, 0.72], amb: [0.15, 0.17, 0.28], horizon: [0.12, 0.13, 0.24], fog: [0.13, 0.14, 0.22], fogDensity: 0.003, exposure: 1.45 } },
    { at: 0.14, mood: { ...MOODS.night, key: [0.58, 0.63, 0.86], amb: [0.14, 0.16, 0.26], zenith: [0.015, 0.022, 0.06], horizon: [0.09, 0.1, 0.18], fog: [0.12, 0.13, 0.21], fogDensity: 0.0035, exposure: 1.7 } },
    { at: 0.62, mood: { ...MOODS.night, key: [0.5, 0.55, 0.78], amb: [0.13, 0.14, 0.24], horizon: [0.085, 0.09, 0.17], fog: [0.12, 0.12, 0.2], fogDensity: 0.005, exposure: 1.7 } },
    { at: 0.84, mood: { ...MOODS.dusk, amb: [0.13, 0.12, 0.2], fogDensity: 0.003, exposure: 1.3 } },
  ], L, 250, 150, 38);
  private sky: Sky;
  private mesh = new Mesh();
  private bridge = new Mesh();
  private water = new Water({ level: 0, body: [0.11, 0.20, 0.20], ripple: 0.49, scale: 7, streak: 1, reflect: 0.95, glitter: 0.35 });
  private lights = new Lights(40);
  private rings = makeRings(48);
  private boat = canopyBoatMesh(9);
  private path: LoopPath;
  private p = new Float64Array(6);
  private floods: number[][] = [];
  private stones: number[] = [];
  private aimX: number; private back: number; private aimY: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 34, minHFov: 44 });
    this.aimX = byAspect(this.cam.aspect, -2, -9);
    this.aimY = byAspect(this.cam.aspect, -10, 0);
    this.back = byAspect(this.cam.aspect, 30, 0); // portrait: float nearer the bridge so it fills the narrow view
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 800, scale: 500, cover: 0.35, drift: 1, gain: 0.4 }], moonSize: 2.6 });
    const r = rng(o.seed * 59 + 11);
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 12; m.wave = [0.18, 3, 70, L];
    const tile = sparse(eaveLights(glazedTile([0.26, 0.26, 0.28], 0.36)), 0.12);
    const ridgeGold = eaveLights(ridgeTile([0.3, 0.3, 0.32]), 99, 0.45);
    // posts lit warm from below at night (floodlights at the waterline)
    const post = mat([0.3, 0.19, 0.1], RAMP.timber, { twoSided: true, wash: 0.06, shade: (f) => {
      f.glyph = f.vGlyph;
      const k = f.lights * 0.75 * clamp01(1 - f.y / 7);
      if (k > 0.05) { f.oR = Math.min(1, f.oR + GOLD[0] * k); f.oG = Math.min(1, f.oG + GOLD[1] * k * 0.9); f.oB = Math.min(1, f.oB + GOLD[2] * k * 0.7); f.wash = 0.3; }
    } });
    const rail = mat([0.3, 0.2, 0.12], RAMP.timber, { twoSided: true, shade: (f) => {
      f.glyph = fr(f.u / 0.6) < 0.25 ? f.vGlyph : f.v > 0.75 ? f.uGlyph : 0;
      if (f.lights > 0.08 && f.v > 0.8) { const k = f.lights * (0.8 + 0.2 * Math.sin((TAU * 7 * f.tt) / f.L + f.u)); f.glyph = fr(f.u / 0.4) < 0.5 ? GL.dot : GL.o; f.oR = GOLD[0] * k; f.oG = GOLD[1] * k; f.oB = GOLD[2] * k; f.wash = 0.5; }
    } });
    const deck = mat([0.22, 0.14, 0.08], RAMP.timber, { twoSided: true, wash: 0.04, shade: (f) => { f.glyph = f.uGlyph; } });
    const earth = sparse(mat([0.16, 0.17, 0.12], RAMP.rock, { wash: 0.05 }), 0.12);
    // red sandstone, floodlit warm from below at night, a string of lights along the wall top
    const sandstone = sparse(mat([0.5, 0.28, 0.2], RAMP.brick, { wash: 0.1, shade: (f) => {
      if (0.5 * f.cpm >= 1.2 && fr(f.v / 0.5) < 0.15) f.glyph = GL.under; else if (0.5 * f.cpm >= 1.2 && fr(f.u / 1.1 + (Math.floor(f.v / 0.5) & 1) * 0.5) < 0.08) f.glyph = GL.pipe;
      if (f.lights < 0.08) return;
      const up = f.lights * 0.4 * clamp01(1 - (f.y - 3.2) / 8);
      f.oR = Math.min(1, f.oR + 0.9 * up); f.oG = Math.min(1, f.oG + 0.45 * up); f.oB = Math.min(1, f.oB + 0.2 * up); f.wash = Math.max(f.wash, 0.25 * up + 0.1);
      if (Math.abs(f.y - 9.25) < 0.22 && f.ny < 0.5) { const k = f.lights * (0.85 + 0.15 * Math.sin((TAU * 6 * f.tt) / f.L + f.z * 0.5)); f.glyph = GL.dot; f.oR = GOLD[0] * k; f.oG = GOLD[1] * k; f.oB = GOLD[2] * k; f.wash = 0.5; }
    } }), 0.08);
    const walls = [stiltWall(1), stiltWall(2), stiltWall(3)];

    // ---- the west bank: diaojiaolou on stilts over the water, rows climbing the hill behind
    for (let z = -70; z < 400;) {
      const w = 4.5 + r() * 3.5;
      if (Math.abs(z + w / 2 - ZB) < 9) { z += 4; continue; } // the bridge abutment
      const zc = z + w / 2;
      const xf = -RW + 5 + r() * 2.5; // the river front stands out over the water
      const d = 7 + r() * 3;
      const y0 = 3.6 + r() * 2.6;
      const st = r() < 0.35 ? 3 : 2;
      const h = st * 2.9;
      const wm = walls[Math.floor(r() * 3)];
      const xc = xf - d / 2;
      const yaw = -Math.PI / 2; // front faces +x (the river)
      m.box(xc, y0, zc, w, h, d, wm, yaw, null);
      // the posts: two rows under the river front, braced
      const np = Math.max(2, Math.round(w / 1.6));
      for (let k = 0; k <= np; k++) {
        const zz = z + (k * w) / np;
        for (const xx of [xf - 0.2, xf - 2.4]) m.quad([xx, -0.6, zz - 0.22], [xx, -0.6, zz + 0.22], [xx, y0, zz + 0.22], [xx, y0, zz - 0.22], post);
        if (k < np && (k & 1) === 0) m.quad([xf - 0.15, 0.4, zz], [xf - 0.15, 0.4, zz + 0.2], [xf - 0.15, y0 - 0.3, zz + w / np + 0.2], [xf - 0.15, y0 - 0.3, zz + w / np], post);
      }
      // the floor's dark underside and a balcony on the upper floor with its railing
      m.quad([xf, y0, z], [xf, y0, z + w], [xf - d, y0, z + w], [xf - d, y0, z], deck);
      if (r() < 0.75) {
        const yb = y0 + 2.9;
        m.quad([xf + 1.1, yb, z + 0.3], [xf + 1.1, yb, z + w - 0.3], [xf, yb, z + w - 0.3], [xf, yb, z + 0.3], deck);
        m.quad([xf + 1.1, yb, z + 0.3], [xf + 1.1, yb, z + w - 0.3], [xf + 1.1, yb + 1.0, z + w - 0.3], [xf + 1.1, yb + 1.0, z + 0.3], rail);
        if (r() < 0.6) this.floods.push([xf + 1.6, yb + 1.9, zc]);
      }
      // the roof: ridge along the river, turned-up ends, gold lights on the eaves and ridge
      lightRoof(m, xc, zc, yaw, w + 1.4, d + 2, y0 + h, y0 + h + d * 0.3, tile, ridgeGold, 1.4, 0.45, 2);
      // a second (and third) row behind, higher up the slope
      for (let row = 1; row <= 2; row++) {
        if (r() < (row === 1 ? 0.25 : 0.6)) continue;
        const d2 = 7 + r() * 3, w2 = w * (0.8 + r() * 0.5), h2 = (2 + Math.floor(r() * 2)) * 2.9;
        const x2 = xf - d - 2 - (row - 1) * 11 - d2 / 2 - r() * 2;
        const y2 = y0 + 2 + row * 3.5 + r() * 2;
        m.box(x2, y2 - 4, zc + (r() - 0.5) * 3, w2, h2 + 4, d2, walls[Math.floor(r() * 3)], yaw, null);
        lightRoof(m, x2, zc, yaw, w2 + 1.2, d2 + 1.8, y2 + h2, y2 + h2 + d2 * 0.3, tile, ridgeGold, 1.4, 0.4, 2);
      }
      z += w + 0.3;
    }
    // the hillside behind the west bank
    for (let z = -100; z < 480; z += 20) {
      const h0 = 30 + 18 * Math.sin(z / 70) + 10 * Math.sin(z / 23);
      const h1 = 30 + 18 * Math.sin((z + 20) / 70) + 10 * Math.sin((z + 20) / 23);
      m.quad([-RW - 4, 0, z], [-RW - 4, 0, z + 20], [-RW - 80, h1, z + 20], [-RW - 80, h0, z], earth);
    }
    // ---- the east bank: stone embankment, the red sandstone city wall with the North Gate tower, houses
    m.quad([RW, -0.6, 500], [RW, -0.6, -200], [RW, 3.2, -200], [RW, 3.2, 500], sandstone, 0, [0, 0, 700, 0, 700, 3.8]);
    for (let z = -100; z < 480; z += 40) m.quad([RW, 3.2, z], [RW + 30, 3.2, z], [RW + 30, 3.2, z + 40], [RW, 3.2, z + 40], earth);
    wall(m, RW + 6, -60, RW + 6, 124, 3.2, 6.2, 2.4, sandstone, null, 2.4);
    m.box(RW + 8, 3.2, 40, 10, 8.5, 14, sandstone, -Math.PI / 2);
    // the arched gate passage, dark
    m.quad([RW + 0.95, 3.2, 42.5], [RW + 0.95, 3.2, 37.5], [RW + 0.95, 8.2, 37.5], [RW + 0.95, 8.2, 42.5], mat([0.02, 0.02, 0.02], RAMP.stone, { shade: (f) => { if (f.v > 4 && Math.hypot(f.u - 2.5, f.v - 4) > 2.5) f.discard = true; else f.glyph = 0; } }));
    hall(m, { cx: RW + 8, cz: 40, y0: 11.7, yaw: Math.PI / 2, bays: 5, bayW: 2.6, depth: 7, colH: 3.6, roof: 'hipGable', eaves: 2, roofH: 3.6, tile, ridgeMat: ridgeGold, upturn: 1.0, wall: sandstone, column: mat([0.4, 0.12, 0.08], RAMP.timber), door: lattice([0.3, 0.1, 0.05], GOLD), sweep: 1.6 });
    for (let z = 128; z < 400;) {
      const w = 6 + r() * 4, d = 8 + r() * 3, h = (2 + Math.floor(r() * 2)) * 2.9;
      const x = RW + 2.5 + d / 2;
      m.box(x, 3.2, z + w / 2, w, h, d, walls[Math.floor(r() * 3)], Math.PI / 2, null);
      lightRoof(m, x, z + w / 2, Math.PI / 2, w + 1.2, d + 1.8, 3.2 + h, 3.2 + h + d * 0.3, tile, ridgeGold, 1.4, 0.4, 2);
      z += w + 0.4;
    }
    for (let z = -60; z < 124; z += 9) {
      // roofs behind the city wall
      const w = 7 + r() * 2, d = 9, h = 6 + r() * 4, x = RW + 16 + r() * 8;
      m.box(x, 3.2, z + w / 2, w, h, d, walls[Math.floor(r() * 3)], Math.PI / 2, null);
      lightRoof(m, x, z + w / 2, Math.PI / 2, w + 1.2, d + 1.8, 3.2 + h, 3.2 + h + d * 0.3, tile, ridgeGold, 1.4, 0.4, 2);
    }
    // stepping stones across the river below the North Gate
    for (let x = -RW + 4; x < RW; x += 1.7) this.stones.push(x);
    const stoneM = sparse(mat([0.3, 0.29, 0.27], RAMP.stone, { wash: 0.04 }), 0.1);
    for (const x of this.stones) m.box(x, -0.6, 46, 0.8, 0.9, 0.8, stoneM, 0.1 * Math.sin(x));
    // ---- the Wanming Pagoda downstream on the east bank: white, hexagonal, seven storeys, lit
    const pagodaWhite = mat([0.86, 0.84, 0.8], RAMP.plaster, { wash: 0.2, emit: [0.03, 0.025, 0.02], shade: (f) => { if (f.lights > 0.1 && fr(f.v / 3.6) < 0.12) { f.oR = Math.min(1, f.oR + GOLD[0] * f.lights * 0.6); f.oG = Math.min(1, f.oG + GOLD[1] * f.lights * 0.55); f.oB = Math.min(1, f.oB + GOLD[2] * f.lights * 0.4); f.glyph = GL.dot; f.wash = 0.45; } } });
    pagodaN(m, RW + 14, 360, 3.2, 3.4, 3.6, 7, 0.9, 6, pagodaWhite, tile);
    // the hills all round, dark against the sky (village lights here and there)
    const hillM = sparse(mat([0.14, 0.18, 0.15], RAMP.foliage, { wash: 0.06, shade: (f) => {
      if (f.lights > 0.2 && f.v < 18 && ihash(Math.floor(f.u / 9), Math.floor(f.v / 6), 3) < 0.06) { const k = f.lights * 0.5; f.glyph = GL.dot; f.oR = GOLD[0] * k; f.oG = GOLD[1] * k; f.oB = GOLD[2] * k; f.wash = 0.4; }
    } }), 0.06);
    const n = 40, cz = 150;
    for (let i = 0; i < n; i++) {
      const a0 = (TAU * i) / n, a1 = (TAU * (i + 1)) / n;
      const R0 = 460 + 70 * Math.sin(a0 * 3), R1 = 460 + 70 * Math.sin(a1 * 3);
      const H = (a: number) => 70 + 38 * Math.sin(a * 5 + 1) + 20 * Math.sin(a * 11);
      const p0 = [Math.sin(a0) * R0, 0, cz + Math.cos(a0) * R0], p1 = [Math.sin(a1) * R1, 0, cz + Math.cos(a1) * R1];
      m.quad(p0, p1, [p1[0], H(a1), p1[2]], [p0[0], H(a0), p0[2]], hillM, 2);
    }

    // ---- Hong Bridge: three stone arches, a two-floor covered gallery, the raised pavilion in the middle
    const B = this.bridge;
    const deckY = 6.4;
    B.tag = 7; B.loop = L; B.shimmer = 12; B.wave = [0.12, 2, 40, L];
    // the arches and the deck edge are outlined with gold lights at night; the soffits glow
    const bStone = sparse(mat([0.46, 0.36, 0.28], RAMP.stone, { wash: 0.17, emit: [0.062, 0.081, 0.08], shade: (f) => {
      if (0.6 * f.cpm >= 1.2 && fr(f.v / 0.6) < 0.15) f.glyph = GL.under;
      if (f.lights < 0.08) return;
      const k = f.lights * (0.88 + 0.12 * Math.sin((TAU * 6 * f.tt) / f.L + f.x * 0.3));
      if (f.ny < -0.3) { f.oR = Math.min(1, f.oR + GOLD[0] * k * 0.35); f.oG = Math.min(1, f.oG + GOLD[1] * k * 0.3); f.oB = Math.min(1, f.oB + GOLD[2] * k * 0.2); f.wash = 0.35; return; }
      if ((f.v < 0.45 && f.y > -0.3) || f.y > deckY - 0.45) { f.glyph = f.cpm * 0.5 > 1.5 && fr(f.u / 0.5) > 0.5 ? GL.dash : GL.o; f.oR = GOLD[0] * k; f.oG = GOLD[1] * k; f.oB = GOLD[2] * k; f.wash = 0.55; }
    } }), 0.07);
    const piers = [-40, -13.3, 13.3, 40], half = 4.6;
    for (let x = -42; x < 42; x += 1) {
      const yi = (xx: number) => {
        // intrados: water at the piers (1.6 m wide), a round arch between
        for (let k = 0; k < 3; k++) {
          const a = piers[k] + 1.6, b = piers[k + 1] - 1.6;
          if (xx > a && xx < b) { const q = (xx - a) / (b - a); return -0.6 + 5.4 * Math.pow(Math.sin(Math.PI * q), 0.55); }
        }
        return -0.6;
      };
      const y0 = yi(x), y1 = yi(x + 1);
      B.quad([x, y0, ZB - half], [x + 1, y1, ZB - half], [x + 1, deckY, ZB - half], [x, deckY, ZB - half], bStone);
      B.quad([x + 1, y1, ZB + half], [x, y0, ZB + half], [x, deckY, ZB + half], [x + 1, deckY, ZB + half], bStone);
      if (y0 > -0.5 || y1 > -0.5) B.quad([x + 1, y1, ZB - half], [x, y0, ZB - half], [x, y0, ZB + half], [x + 1, y1, ZB + half], bStone);
    }
    const bTile = tile;
    const bWall = stiltWall(7);
    const darkBr = mat([0.2, 0.13, 0.08], RAMP.timber, { wash: 0.05, shade: (f) => { f.glyph = fr(f.u / 0.9) < 0.3 ? GL.pipe : GL.eq; } });
    hall(B, { cx: 0, cz: ZB, y0: deckY, bays: 19, bayW: 4, depth: 8.4, colH: 3.3, roof: 'hipGable', eaves: 2, roofH: 3.4, tile: bTile, ridgeMat: ridgeGold, upturn: 0.9, wall: bWall, column: mat([0.36, 0.12, 0.07], RAMP.timber), door: lattice([0.3, 0.12, 0.06], GOLD), porch: 1.2, overhang: 1.3, sweep: 1.5, bracket: darkBr });
    hall(B, { cx: 0, cz: ZB, y0: deckY, bays: 3, bayW: 4.4, depth: 10, colH: 10.5, roof: 'pyramid', eaves: 2, roofH: 4.6, tile: bTile, ridgeMat: ridgeGold, upturn: 1.3, wall: bWall, column: mat([0.36, 0.12, 0.07], RAMP.timber), door: bWall, bracket: darkBr, porch: 0.6, overhang: 1.6, sweep: 1.6 });
    for (const sx of [-1, 1]) hall(B, { cx: sx * 35, cz: ZB, y0: deckY, bays: 2, bayW: 3.6, depth: 9, colH: 6.4, roof: 'pyramid', roofH: 3.4, tile: bTile, ridgeMat: ridgeGold, upturn: 1, wall: bWall, door: lattice([0.3, 0.12, 0.06], GOLD), porch: 0.6 });
    for (const x of [-26.6, 0, 26.6]) this.floods.push([x, 1.2, ZB - 7]);

    // the camera: a slow oval float on the river, facing downstream to the bridge
    this.path = new LoopPath([[-8, 6.5, 20], [8, 8.5, 42], [14, 11, 85], [4, 10, 96], [-12, 8, 84], [-16, 6.5, 50]]);
  }

  private boatAt(tt: number, k: number, out: number[]) {
    const a = TAU * fract(tt / L + k * 0.37);
    const z = 70 + 130 * Math.cos(a) * (k & 1 ? 1 : -1);
    out[0] = (k & 1 ? 9 : -12) + 6 * Math.sin(a); out[1] = z;
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    cam.lookAt(this.p[0], this.p[1], this.p[2] + this.back + 12, this.aimX + 9 * sway(tt, L, 2, 3), 7 + this.aimY + 2.6 * sway(tt, L, 1, 4, 1), ZB + 10);
    const on = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    for (const q of this.floods) if (Math.abs(q[2] - cam.ez) < 140) this.lights.add(q[0], q[1], q[2], GOLD[0] * on * 1.4, GOLD[1] * on * 1.3, GOLD[2] * on * 1.1, q[1] < 2 ? 16 : 7);
    // boats poled along the river, a lantern at each bow
    const tmp = [0, 0];
    for (let k = 0; k < 3; k++) {
      this.boatAt(tt, k, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boatAt(tt + 0.5, k, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      const bob = 0.05 * Math.sin((TAU * (13 + k) * tt) / L + k);
      this.boat.draw(cv, cam, s, tt, this.lights, bx, bob, bz, yaw, k);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      figure(cv, cam, s, bx - sy * 3.8, 0.6 + bob, bz - cy * 3.8, 1.65, [0.32, 0.28, 0.24], fract((6 * tt) / L + k * 0.3), true, 4.4);
      lantern(cv, cam, s, this.lights, bx + sy * 4.3, 1.5 + bob, bz + cy * 4.3, 0.42, on, [1, 0.42, 0.12], 0.05 * Math.sin((TAU * 9 * tt) / L + k), 30 + k);
      const kk = k;
      wake(this.rings, (u, out) => this.boatAt(u, kk, out), tt, 5, 2, 0.6);
    }
    // people crossing the stepping stones (each enters at one bank and leaves at the other, once a loop)
    for (let k = 0; k < 3; k++) {
      const q = fract(tt / L + k * 0.33);
      if (q > 0.6) continue;
      const dir = k & 1 ? -1 : 1;
      const x = dir * (-RW + 4 + (q / 0.6) * (2 * RW - 8));
      const hop = Math.abs(Math.sin((x / 1.7) * Math.PI)) * 0.15;
      figure(cv, cam, s, x, 0.5 + hop, 46, 1.6, [0.5, 0.42, 0.36], fract(x / 3.4), false, 0);
    }
    // floating candle lanterns drifting down from the bridge towards the eye
    const nl = cv.cols > 300 ? 48 : 34;
    for (let i = 0; i < nl; i++) {
      const h = ihash(i, 17), h2 = ihash(i, 18);
      const k = 1 + (i % 2);
      const q = fract((k * tt) / L + h);
      const z = ZB - 8 - q * 230;
      const x = -24 + 46 * h2 + 3 * Math.sin((TAU * 3 * tt) / L + i);
      const fade = clamp01(q * 12) * clamp01((1 - q) * 8) * (0.4 + 0.6 * on);
      const fl = 0.8 + 0.2 * Math.sin((TAU * 31 * tt) / L + i * 1.7);
      glowPoint(cv, cam, x, 0.15, z, fl > 0.9 ? GL.star : GL.o, 1.0 * fade * fl, 0.6 * fade * fl, 0.25 * fade * fl, 1.3, 0.9);
    }
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.bridge.draw(cv, cam, s, tt, this.lights);
    const fogO = { density: 1, mist: 0.95, mistLo: 0, mistHi: 9, mistScale: 60, mistDrift: 1, height: 70, drop: 0.86 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.08, s.rim[1] * 0.25 + 0.06, s.rim[2] * 0.25 + 0.06], 1, 1.2, 4, [2, 3]);
    cv.shiftGrain(cam, tt, L, (1 << 4) | (1 << 7));
  }
}

export const scene = { id: 'china-fenghuang', name: 'Fenghuang', create: (o: SceneOptions) => new Fenghuang(o) } satisfies SceneDef;
