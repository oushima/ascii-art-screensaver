// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Hongcun, Yi County, Anhui; facts from Wikipedia en/zh "Hongcun" / "宏村", the
// UNESCO listing "Ancient Villages in Southern Anhui - Xidi and Hongcun" and Chinese travel write-ups):
// - South Lake (Nanhu), dug in 1607 out of about 100 mu (6.7 ha) of fields at the south edge of the village, is
//   "bow-shaped": a long curved lake (here 440 x 60-90 m) with stone-lined banks and a still, mirror surface.
// - A middle dike (rebuilt 1986) crosses the lake north-south; the Painting Bridge (Huaqiao, 3.5 m wide) arches
//   in it so boats can pass east-west. The upper dike path is about 4 m wide; willows line it.
// - The village (about 150 Ming and Qing houses) faces the lake from the north bank: Huizhou houses with tall
//   whitewashed walls, few small high windows, black-grey tile roofs and stepped "horse-head" fire gables, the
//   Nanhu Academy in the middle of the north bank; Leigang Hill (the "ox head") rises behind, a spur of Huangshan.
// - The ox-shaped canal (the 1 m wide water channel) and the Moon Pond lie inside the village, out of sight from
//   the lake: only the two old trees at the village entrance (the "horns") are shown, at the west end.
// - Light: the ink-painting morning mist, spring rapeseed fields, then dusk with kitchen smoke, a moonlit night
//   with lantern-lit doors mirrored in the lake, blue hour and dawn mist again.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { Lights, Material, Mesh, mat, windowGrid } from '../kit/mesh.js';
import { archBridge, glazedTile, TILE_COLORS } from '../kit/arch.js';
import { blob, figure, flock, lantern, precip, smoke, stroke, wake } from '../kit/cast.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.55, far: 0.48, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const LAKE_X = 230;
/** South and north shore lines of the bow-shaped lake (both curve the same way, so it reads as a bow). */
const shoreS = (x: number) => -24 + 0.00042 * x * x;
const shoreN = (x: number) => 96 + 0.0003 * x * x - 10 * Math.cos(x / 70) * Math.exp(-(x * x) / 30000);
const inLake = (x: number, z: number) => Math.abs(x) < LAKE_X && z > shoreS(x) && z < shoreN(x) - 0.5 * Math.max(0, Math.abs(x) - LAKE_X + 40);
const DIKE_X = (z: number) => -40 + 4 * Math.sin(z / 30);
/** The Moon Pond (Yuezhao) in the village centre: a half-moon, straight edge to the north, arc bulging south. */
const PX = -20, PZ = 222, PR = 27;
const inPond = (x: number, z: number) => z < PZ && (x - PX) * (x - PX) + (z - PZ) * (z - PZ) < PR * PR;
/** Distance outside the pond edge (m, negative inside). */
const pondOut = (x: number, z: number) => (z >= PZ ? Math.max(z - PZ, Math.abs(x - PX) - PR) : Math.hypot(x - PX, z - PZ) - PR);
/** The layered ranges: four ridge lines; returns the height and writes the nearest dominant layer into out[0]. */
const RL = [0];
function ridgeAt(x: number, z: number, out: number[]) {
  let ridge = 0; out[0] = -1;
  for (let i = 0; i < 4; i++) {
    const zc = [560, 840, 1180, 1620][i] + 60 * Math.sin(x / (210 + 60 * i) + i * 1.7), wz = [80, 110, 150, 200][i];
    const top = [150, 260, 390, 540][i] * (0.6 + 0.4 * fbm(x * (0.0045 - 0.0007 * i) + i * 5.3, i * 3.1));
    const dz = (z - zc) / wz;
    const hh = top * Math.exp(-dz * dz * (dz > 0 ? 0.6 : 1.4));
    if (hh > ridge) { ridge = hh; out[0] = i; }
  }
  return ridge;
}
/** Where the Painting Bridge stands on the dike (the middle of the lake there). */
const ZB = (shoreS(-40) + shoreN(-40)) / 2;

const fr = (x: number) => x - Math.floor(x);
/** Calm glyphs for whitewash: no round letters, so big walls read smooth and bright. */
const STONE_RAMP = Uint8Array.from([...'.,:;=+#%'].map((ch) => ch.charCodeAt(0) - 32));
const WHITE_RAMP = Uint8Array.from([...'.,:;-=+*#'].map((ch) => ch.charCodeAt(0) - 32));

/** Huizhou whitewash: mottled with age, a dark plinth, small high windows with tile hoods; lit at night. */
function huizhouWall(front: boolean, h: number): Material {
  return mat([0.84, 0.84, 0.8], WHITE_RAMP, {
    wash: 0.22, dither: 1.1,
    shade: (f) => {
      // weathering: grey streaks running down from the eaves, keyed to the wall (u), a damp dark plinth
      const st = fbm(f.u * 0.35 + f.seed + f.face * 0.37, f.v * 0.06);
      let k = 0.78 + 0.32 * st - (f.v > h - 1.6 ? 0.12 * (f.v - h + 1.6) / 1.6 : 0);
      if (f.v < 0.7) k *= 0.55;
      f.oR *= k; f.oG *= k; f.oB *= k * 0.98;
      // whitewash bounces the sky: even walls turned from the key stay pale (more so after dark, moonlit)
      const fill = 0.08 + 0.1 * f.night;
      f.oR += fill * k; f.oG += fill * k; f.oB += fill * k * 1.05;
      if (f.v < 0.7) { f.glyph = f.cpm > 2 ? (fr(f.u / 0.9) < 0.12 ? f.vGlyph : GL.eq) : GL.eq; return; }
      // the tile coping where the wall meets the eave
      if (f.v > h - 0.45) { f.glyph = f.uGlyph; f.oR *= 0.35; f.oG *= 0.36; f.oB *= 0.4; f.wash = 0.05; return; }
      // a door in the middle of the front wall (stone frame, dark wood), lantern-lit at night
      if (front) {
        const W = f.depth; void W;
      }
      // small windows: a few per wall, high up, each with a little tile hood
      const bay = 4.2;
      const iu = Math.floor(f.u / bay), au = f.u / bay - iu;
      const row = f.v > h * 0.62 ? 1 : f.v > h * 0.3 ? 0 : -1;
      if (row >= 0 && ihash(iu, row, f.face * 13 + f.seed) < (row ? 0.3 : 0.1)) {
        const v0 = row ? h * 0.66 : h * 0.36, v1 = v0 + 1.1;
        if (au > 0.38 && au < 0.62 && f.v > v0 && f.v < v1) {
          if (f.cpm * bay < 3) { f.glyph = GL.colon; f.oR *= 0.4; f.oG *= 0.4; f.oB *= 0.45; }
          else { f.glyph = au < 0.45 || au > 0.55 ? f.vGlyph : GL.hash; f.oR *= 0.22; f.oG *= 0.22; f.oB *= 0.25; }
          const on = f.lights * (ihash(iu, row, f.face * 7 + 3) < 0.3 ? 1 : 0) * (0.85 + 0.15 * Math.sin((f.tt * 6 * TAU) / f.L + iu));
          if (on > 0.15) { f.oR = Math.min(1, 1.0 * on); f.oG = Math.min(1, 0.66 * on); f.oB = Math.min(1, 0.3 * on); f.glyph = GL.hash; f.wash = 0.55; }
          return;
        }
        if (au > 0.33 && au < 0.67 && f.v >= v1 && f.v < v1 + 0.35) { f.glyph = f.uGlyph; f.oR *= 0.3; f.oG *= 0.3; f.oB *= 0.34; return; }
      }
      // plaster grain that re-settles every few seconds, staggered per cell of the wall (burn-in: big white walls)
      const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5);
      if ((Math.floor((f.tt * 16) / f.L + ihash(uc, vc, 31) * 16) & 1) === 1) f.glyph = f.glyph === GL.plus ? GL.eq : f.glyph === GL.eq ? GL.plus : f.glyph === GL.star ? GL.hash : f.glyph === GL.comma ? GL.dot : f.glyph === GL.dot ? GL.comma : f.glyph === GL.colon ? GL.semi : f.glyph === GL.semi ? GL.colon : f.glyph === GL.dash ? GL.eq : f.glyph;
    },
  });
}
/** Black-grey roof tile with channels down the slope; at a distance a slope hatch keyed to the roof. */
const roofTile = (): Material => {
  const base = glazedTile([0.2, 0.21, 0.23], 0.45);
  return { ...base, gloss: 0.25, wash: 0.1 };
};
const capTile = mat([0.16, 0.17, 0.19], RAMP.tile, { wash: 0.06, shade: (f) => { f.glyph = fr(f.u / 0.5) < 0.35 ? GL.eq : f.uGlyph; } });
const doorMat = mat([0.12, 0.08, 0.06], RAMP.timber, {
  wash: 0.05, shade: (f) => {
    if (f.v > 2.7 || f.u < 0.18 || f.u > 1.62) { f.glyph = f.v > 2.7 ? GL.under : GL.pipe; f.oR = 0.45 * f.oR + 0.12; f.oG = 0.45 * f.oG + 0.12; f.oB = 0.45 * f.oB + 0.12; return; }
    f.glyph = fr(f.u / 0.45) < 0.2 ? f.vGlyph : GL.colon;
    if (f.lights > 0.2) { const k = f.lights * 0.5; f.oR += 0.9 * k; f.oG += 0.45 * k; f.oB += 0.12 * k; f.glyph = GL.hash; f.wash = 0.4; }
  },
});

const P3 = (cx: number, cz: number, yaw: number) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (x: number, y: number, z: number) => [cx + x * c + z * s, y, cz - x * s + z * c];
};

/**
 * A Huizhou house: whitewashed walls (front with a door), a two-slope roof of black tile with the ridge along x,
 * and at both gable ends stepped horse-head fire walls rising above the roof, each step capped with tile and
 * its outer end raised a little (the "horse head").
 */
function huizhou(m: Mesh, cx: number, cz: number, w: number, d: number, h: number, yaw: number, steps: number, mats: { front: Material; side: Material; slab: Material; tile: Material }, door: boolean) {
  const P = P3(cx, cz, yaw);
  const hw = w / 2, hd = d / 2;
  m.quad(P(-hw, 0, -hd), P(hw, 0, -hd), P(hw, h, -hd), P(-hw, h, -hd), mats.front);
  m.quad(P(hw, 0, -hd), P(hw, 0, hd), P(hw, h, hd), P(hw, h, -hd), mats.side);
  m.quad(P(hw, 0, hd), P(-hw, 0, hd), P(-hw, h, hd), P(hw, h, hd), mats.side);
  m.quad(P(-hw, 0, hd), P(-hw, 0, -hd), P(-hw, h, -hd), P(-hw, h, hd), mats.side);
  if (door) m.quad(P(-0.9, 0, -hd - 0.05), P(0.9, 0, -hd - 0.05), P(0.9, 3.0, -hd - 0.05), P(-0.9, 3.0, -hd - 0.05), doorMat);
  // the roof: two straight slopes (Huizhou roofs are nearly straight), eaves just past the front and back walls
  const rise = d * 0.3, ey = h - 0.2, ry = h + rise, ov = 0.5;
  const len = Math.hypot(hd + ov, rise);
  m.quad(P(hw, ey, -hd - ov), P(-hw, ey, -hd - ov), P(-hw, ry, 0), P(hw, ry, 0), mats.tile, 0, [0, 0, w, 0, w, len]);
  m.quad(P(-hw, ey, hd + ov), P(hw, ey, hd + ov), P(hw, ry, 0), P(-hw, ry, 0), mats.tile, 0, [0, 0, w, 0, w, len]);
  // the gable triangles and the stepped fire walls on both ends
  for (const sx of [-1, 1]) {
    const x = sx * hw;
    if (sx > 0) m.quad(P(x, h, -hd), P(x, h, hd), P(x, ry, 0), null, mats.side);
    else m.quad(P(x, h, hd), P(x, h, -hd), P(x, ry, 0), null, mats.side);
    // steps: symmetric about the ridge, the middle one highest; each a thin wall slab with a tile cap
    const n = steps, seg = d / n;
    for (let k = 0; k < n; k++) {
      const z0 = -hd + k * seg, z1 = z0 + seg;
      const zm = (z0 + z1) / 2;
      const top = h + rise * (1 - Math.abs(zm) / hd) * 1.1 + 1.7 + (k === (n - 1) / 2 ? 0.5 : 0);
      const c0 = P(x, 0, zm);
      m.quad(P(x, h - 0.3, z0 - 0.01), P(x, h - 0.3, z1 + 0.01), P(x, top, z1 + 0.01), P(x, top, z0 - 0.01), mats.slab);
      // tile cap: a small two-slope roof on the slab, overhanging both sides
      const a = P(x - 0.55, top, z0 - 0.15), b = P(x - 0.55, top, z1 + 0.15), c = P(x, top + 0.45, z1 + 0.15), e = P(x, top + 0.45, z0 - 0.15);
      const a2 = P(x + 0.55, top, z1 + 0.15), b2 = P(x + 0.55, top, z0 - 0.15), c2 = P(x, top + 0.45, z0 - 0.15), e2 = P(x, top + 0.45, z1 + 0.15);
      m.quad(a, b, c, e, capTile); m.quad(a2, b2, c2, e2, capTile);
      // the raised "horse head" at the outer end of the outer steps
      if (k === 0 || k === n - 1) {
        const zz = k === 0 ? z0 - 0.15 : z1 + 0.15, dz = k === 0 ? 0.9 : -0.9;
        const p0 = P(x, top + 0.45, zz + dz), p1 = P(x, top + 0.45, zz), p2 = P(x, top + 1.05, zz - dz * 0.25);
        m.quad(p0, p1, p2, null, capTile); m.quad(p1, p0, p2, null, capTile);
      }
    }
  }
}

class Hongcun implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.mist, zenith: [0.05, 0.06, 0.09], horizon: [0.2, 0.23, 0.27], fog: [0.3, 0.34, 0.4], fogDensity: 0.0013, key: [0.8, 0.8, 0.76], amb: [0.3, 0.33, 0.36], exposure: 1.1 } },
    { at: 0.18, mood: { ...MOODS.dawn, horizon: [0.34, 0.26, 0.28], fog: [0.36, 0.33, 0.38], fogDensity: 0.0012, amb: [0.22, 0.21, 0.27], exposure: 1.2 } },
    { at: 0.32, mood: { ...MOODS.morning, fog: [0.3, 0.34, 0.4], fogDensity: 0.0012 } },
    { at: 0.45, mood: { ...MOODS.golden, fogDensity: 0.0011 } },
    { at: 0.55, mood: { ...MOODS.dusk, fog: [0.2, 0.17, 0.25], fogDensity: 0.0011, exposure: 1.2 } },
    { at: 0.64, mood: { ...MOODS.night, key: [0.55, 0.6, 0.78], amb: [0.1, 0.11, 0.16], fog: [0.09, 0.1, 0.15], fogDensity: 0.0011, exposure: 1.45 } },
    { at: 0.82, mood: { ...MOODS.blue, fog: [0.14, 0.16, 0.24], fogDensity: 0.0012, exposure: 1.25 } },
    { at: 0.92, mood: { ...MOODS.dawn, fog: [0.32, 0.3, 0.36], fogDensity: 0.0013, exposure: 1.2 } },
  ], L, 150, 200, 34);
  private sky: Sky;
  private hf: Heightfield;
  private water = new Water({ level: 0, body: [0.04, 0.1, 0.1], ripple: 0.08, scale: 8, streak: 0.55, reflect: 0.92, reflectDown: 0.4, glitter: 0.35 });
  private village = new Mesh();
  private bridge = new Mesh();
  private flora = new Flora();
  private path: LoopPath;
  private rings = makeRings(40);
  private lights = new Lights(40);
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private doors: number[][] = [];
  private teaLanterns: number[][] = [];
  private chimneys: number[][] = [];
  private aimK: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 28, minHFov: 36 });
    this.aimK = byAspect(this.cam.aspect, 0, 1);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 800, scale: 520, cover: 0.4, drift: 1, gain: 0.7 }], moonSize: 2.4 });
    const r = rng(o.seed * 17 + 3);
    // ---- terrain: lake bed, flat fields, Leigang Hill behind the village, the Huangshan foothills beyond
    const hf = new Heightfield(512, 6, -1536, -900);
    this.hf = hf;
    hf.each((x, z) => {
      if (inLake(x, z) || inPond(x, z)) return -2.5;
      let h = 0.9;
      // Leigang Hill right behind the village, then ranges stepping back into the haze
      const lx = x + 20, lz = z - 360;
      h += 50 * smooth(275, 330, z) * Math.exp(-(lx * lx) / (2 * 320 * 320) - (lz * lz) / (2 * 130 * 130));
      // the layered ink-wash ranges behind (Huangshan foothills): four separate ridge lines, each higher and
      // farther, so the haze turns them into pale blue-grey tiers
      const back = smooth(450, 700, z);
      h += back * ridgeAt(x, z, RL);
      // low hills to the sides and behind the eye (wide screens)
      const side = smooth(450, 1000, Math.abs(x)) * (1 - back);
      h += side * (20 + 60 * fbm(x * 0.004, z * 0.004 + 9));
      const south = smooth(-260, -700, z);
      h += south * (60 + 120 * fbm(x * 0.003 + 5, z * 0.003));
      return h;
    });
    const rape = { albedo: [0.82, 0.66, 0.1], ramp: RAMP.grass, hatch: 0.04, wash: 0.16 };
    const field = { ...TERRAIN_MATS.grass, albedo: [0.22, 0.38, 0.16] };
    const stone = { albedo: [0.45, 0.44, 0.41], ramp: STONE_RAMP, hatch: 0.05, wash: 0.1 };
    hf.paint([{ ...TERRAIN_MATS.forest, ramp: Uint8Array.from([...'   .,:;"*%&'].map((ch) => ch.charCodeAt(0) - 32)) }, rape, field, stone, { ...TERRAIN_MATS.forest, albedo: [0.1, 0.22, 0.14], ramp: Uint8Array.from([...'     .,:;*'].map((ch) => ch.charCodeAt(0) - 32)) }, { ...stone, albedo: [0.28, 0.27, 0.25] },
      ...[[0.14, 0.22, 0.18], [0.24, 0.3, 0.33], [0.34, 0.4, 0.46], [0.44, 0.5, 0.58]].map((al, i) => ({ albedo: al, ramp: Uint8Array.from([...(i < 2 ? '  .,:;=+*' : '   .,:-~=')].map((ch) => ch.charCodeAt(0) - 32)), hatch: 0.05 * (3 - i), wash: 0.3 + 0.05 * i }))],
      (x, z, h, slope) => {
        if (h < 3 && pondOut(x, z) < 5) return ihash(Math.floor(x / 1.6), Math.floor(z / 1.6), 9) < 0.5 ? 3 : 5; // the stone-slab pond edge
        if (h < 3 && Math.abs(x) < LAKE_X + 6 && z > shoreS(x) - 5 && z < shoreN(x) + 5) return ihash(Math.floor(x / 3), Math.floor(z / 3), 7) < 0.5 ? 3 : 5; // stone banks
        if (z > 450 && h > 6) { ridgeAt(x, z, RL); if (RL[0] >= 0) return 6 + RL[0]; }
        if (h > 6 || slope > 0.2) return ihash(Math.floor(x / 9), Math.floor(z / 9), 2) < 0.45 ? 4 : 0;
        // fields: strips of rapeseed and green, the village area is paved
        if (z > shoreN(x) && z < 300 && Math.abs(x) < 230) return ihash(Math.floor(x / 4), Math.floor(z / 4), 7) < 0.5 ? 3 : 5;
        return ihash(Math.floor(x / 34), Math.floor(z / 14), 3) < 0.6 ? 1 : 2;
      }, 0.22);
    // ---- the village on the north bank
    const V = this.village;
    V.tag = 4; V.loop = L; V.shimmer = 34; V.wave = [0.32, 7, 65, L];
    const tile = roofTile();
    const mats = [0, 1, 2].map((k) => ({ front: huizhouWall(true, 0), side: huizhouWall(false, 0), tile, k }));
    void mats;
    const lots: number[][] = [];
    for (let row = 0; row < 2; row++) {
      let x = -228 + r() * 6;
      while (x < 228) {
        const w = 8 + r() * 7;
        const zf = (row === 0 ? shoreN(x + w / 2) : 0) + 1.5;
        const d = 10 + r() * 5;
        const z = row === 0 ? Math.max(zf, shoreN(x) + 1.5, shoreN(x + w) + 1.5) + d / 2 : 0;
        lots.push([x + w / 2, z, w, d, row]);
        x += w + (r() < 0.25 ? 2.5 + r() * 3 : 0.4);
      }
    }
    // rows behind the front: offset back by street and lot depth, following the shore curve
    for (const l of lots) if (l[4] > 0) l[1] = shoreN(l[0]) + 10 + l[4] * 15.5 + (r() - 0.5) * 3 + l[3] / 2;
    let doorK = 0;
    for (const [x, z, w, d, row] of lots) {
      if (row === 0 && (Math.abs(x - DIKE_X(z)) < 6 || Math.abs(x - 10) < 24)) continue; // the dike lands at a little square
      if (row > 0 && r() < 0.12) continue;
      const tall = r();
      const h = 6.2 + tall * 2.8 + (row > 0 ? 1.2 : 0);
      // a share of the houses turn their gable to the lake: the stepped walls then face the viewer
      const turn = r() < 0.5;
      const yaw = (turn ? Math.PI / 2 : 0) + (r() - 0.5) * 0.08;
      const ww = turn ? d : w, dd = turn ? w : d;
      const front = huizhouWall(true, h), side = huizhouWall(false, h);
      huizhou(V, x, z, ww, dd, h, yaw, dd > 11.5 ? 5 : 3, { front, side, slab: { ...side, twoSided: true }, tile }, row === 0 && !turn);
      if (row === 0 && !turn && doorK++ % 4 === 0) this.doors.push([x, 3.4, z - d / 2 - 0.6]);
      if (r() < 0.06 && this.chimneys.length < 6) this.chimneys.push([x, h + d * 0.3, z]);
    }
    // the Nanhu Academy: a long two-storey front on the north bank with a taller lake-viewing tower
    {
      const ax = 10, az = shoreN(10) + 9;
      huizhou(V, ax, az, 34, 14, 9, 0, 5, { front: huizhouWall(true, 9), side: huizhouWall(false, 9), slab: { ...huizhouWall(false, 9), twoSided: true }, tile }, true);
      huizhou(V, ax + 22, az + 2, 9, 9, 13.5, Math.PI / 2, 3, { front: huizhouWall(true, 13.5), side: huizhouWall(false, 13.5), slab: { ...huizhouWall(false, 13.5), twoSided: true }, tile }, false);
      this.doors.push([ax - 6, 3.4, az - 7.6], [ax + 6, 3.4, az - 7.6]);
    }
    // ---- the middle dike and the Painting Bridge (boats pass east-west under its arch)
    const B = this.bridge;
    B.tag = 5; B.loop = L; B.shimmer = 10;
    const granite = mat([0.86, 0.84, 0.78], STONE_RAMP, { wash: 0.24, emit: [0.09, 0.085, 0.08], dither: 0.6, shade: (f) => { if (f.cpm > 1.4 && fr(f.v / 0.45) < 0.16) f.glyph = f.uGlyph; else if (f.cpm > 2 && fr(f.u / 1.2 + Math.floor(f.v / 0.45) * 0.5) < 0.08) f.glyph = f.vGlyph; } });
    archBridge(B, -11, 11, 0, 0.6, 4, 4.6, 1, granite, mat([0.62, 0.6, 0.55], RAMP.marble, { twoSided: true, shade: (f) => { f.glyph = fr(f.u / 1.1) < 0.2 ? GL.pipe : f.v > 0.75 ? GL.eq : GL.colon; } }));
    // dike segments either side of the bridge (low stone causeway, about 0.7 m above the water)
    const dike = mat([0.42, 0.41, 0.37], STONE_RAMP, { wash: 0.1, shade: (f) => { if (f.ny < 0.5 && f.cpm > 1.2 && fr(f.u / 1.4) < 0.12) f.glyph = f.vGlyph; } });
    const zb = ZB;
    const z0d = shoreS(DIKE_X(0)) - 3, z1d = shoreN(DIKE_X(80)) + 2;
    for (const [za0, zc0] of [[z0d, zb - 11], [zb + 11, z1d]]) {
      const n = 12;
      for (let k = 0; k < n; k++) {
        const za = za0 + (k / n) * (zc0 - za0), zc = za0 + ((k + 1) / n) * (zc0 - za0), zm = (za + zc) / 2;
        V.box(DIKE_X(zm), -1, zm, 4, 1.7, zc - za + 0.05, dike, 0);
      }
    }
    // ---- trees: willows along the dike and the south bank, the two great trees ("ox horns") at the west end
    for (let k = 0; k < 24; k++) {
      const z = shoreS(-40) + 4 + k * 5 + r() * 2;
      if (Math.abs(z - zb) < 16 || (k & 3) !== 1) continue;
      const side = k & 1 ? 1 : -1;
      this.flora.add('willow', DIKE_X(z) + side * 2.6, 0.8, z, 6 + r() * 3, side * 0.6, k);
    }
    for (let k = 0; k < 26; k++) {
      const x = -LAKE_X + r() * 2 * LAKE_X;
      if (Math.abs(x - DIKE_X(0)) < 10 || x < 40) continue;
      this.flora.add(r() < 0.7 ? 'willow' : 'broadleaf', x, 0.9, shoreS(x) - 3 - r() * 6, 7 + r() * 4, 0, 40 + k);
    }
    this.flora.add('broadleaf', PX + 10, 0.9, PZ + 4, 24, 1, 92);
    this.flora.add('broadleaf', -238, 0.9, shoreN(-238) + 8, 24, 0, 90);
    this.flora.add('broadleaf', -222, 0.9, shoreN(-222) + 16, 21, 0, 91);
    for (let k = 0; k < 60; k++) {
      // groves on the hill slopes behind the village and among the fields
      const x = -500 + r() * 1000, z = 300 + r() * 300;
      const h = hf.height(x, z);
      if (h < 4 && Math.abs(x) < 230) continue;
      this.flora.add(r() < 0.5 ? 'pine' : 'broadleaf', x, h, z, 8 + r() * 6, 0, 100 + k);
    }
    this.flora.windK = 2.2;
    this.flora.colors = { leaf: [0.24, 0.44, 0.24], leaf2: [0.5, 0.62, 0.3], trunk: [0.28, 0.24, 0.18], flower: [1, 0.7, 0.75] };
    // ---- the camera: a gentle closed track along the south-west bank and out onto the dike's south end
    this.path = new LoopPath([[-115, 3.6, 29], [-100, 4.8, 26], [-80, 4.5, 24], [-65, 3.8, 31], [-79, 3.2, 38], [-105, 3.1, 35]]);
    // willows on the west bank framing the left side of the view
    for (let k = 0; k < 6; k++) this.flora.add('willow', -182 + (k % 3) * 9 + r() * 4, 0.9, -18 + k * 7 + r() * 3, 8 + r() * 4, 1.4, 200 + k);
  }

  /** A duck on its own closed figure on the lake: position at time u into out (x, z). */
  private duckAt(u: number, k: number, out: number[]) {
    const a = (TAU * (k % 2 ? 1 : -1) * u) / L + k * 1.7;
    const cx = -120 + k * 32, cz = 22 + (k % 3) * 9;
    out[0] = cx + (14 + 4 * k) * Math.sin(a); out[1] = cz + 7 * Math.sin(2 * a + k);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    // a low glide (2.5-3.5 m) along the south-west bank, looking across the still lake at the Painting Bridge, the
    // row of white houses and the layered ranges behind; the target wanders
    this.path.at(tt / L, this.p);
    const ex = this.p[0] + 20 * (1 - this.aimK), ey = this.p[1], ez = this.p[2] + 8 * (1 - this.aimK);
    const ptx = -26 + 12 * this.aimK + (12 + 14 * this.aimK) * sway(tt, L, 1, 3, 0.4), pty = 7.5 + 2.5 * sway(tt, L, 2, 5, 1.3), ptz = 110 + 14 * sway(tt, L, 1, 2, 2);
    cam.lookAt(ex, ey, ez, ptx, pty, ptz);
    const night = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    // the teahouse's red lanterns on the pond's north bank
    for (let k = 0; k < this.teaLanterns.length; k++) {
      const q = this.teaLanterns[k];
      lantern(cv, cam, s, this.lights, q[0], q[1], q[2], 0.55, Math.max(0.35, night), [1, 0.2, 0.08], 0.04 * Math.sin((TAU * (5 + k)) * tt / L + k), 60 + k);
    }
    // lanterns at the doors along the lake front (and their light on the walls)
    for (let k = 0; k < this.doors.length; k++) {
      const q = this.doors[k];
      const sw = 0.05 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k);
      lantern(cv, cam, s, this.lights, q[0], q[1], q[2], 0.55, night, [1, 0.24, 0.1], sw, k);
    }
    this.village.draw(cv, cam, s, tt, this.lights);
    this.bridge.draw(cv, cam, s, tt, this.lights, DIKE_X(ZB), 0, ZB, Math.PI / 2);
    // lanterns on the bridge's crown
    lantern(cv, cam, s, this.lights, DIKE_X(ZB) - 2.2, 6.4, ZB, 0.5, night, [1, 0.3, 0.12], 0.04 * Math.sin((TAU * 5 * tt) / L), 40);
    lantern(cv, cam, s, this.lights, DIKE_X(ZB) + 2.2, 6.4, ZB, 0.5, night, [1, 0.3, 0.12], 0.04 * Math.sin((TAU * 6 * tt) / L + 1), 41);
    // a walker crossing the dike with a lantern, one way per loop (fades in and out at the banks)
    {
      const q = fract(tt / L + 0.35);
      if (q > 0.03 && q < 0.97) {
        const z = shoreS(-40) + q * (shoreN(-40) - shoreS(-40));
        const x = DIKE_X(z);
        const onB = Math.abs(z - ZB) < 11 ? 0.6 + 4.6 * Math.sin((Math.PI * (z - ZB + 11)) / 22) : 0.7;
        figure(cv, cam, s, x - 0.6, onB, z, 1.65, [0.14, 0.13, 0.13], fract((tt * 40) / L));
        lantern(cv, cam, s, this.lights, x - 0.2, onB + 1.1, z + 0.3, 0.3, Math.max(night, 0.25), [1, 0.5, 0.18], 0.06 * Math.sin((TAU * 40 * tt) / L), 77);
      }
    }
    // ducks paddling with wakes
    const tmp = this.tmp;
    for (let k = 0; k < 6; k++) {
      this.duckAt(tt, k, tmp);
      const x = tmp[0], z = tmp[1];
      this.duckAt(tt + 0.4, k, tmp);
      const dx = tmp[0] - x;
      const bob = 0.03 * Math.sin((TAU * 31 * tt) / L + k);
      const kk = 0.6 + 0.6 * (s.amb[1] + s.key[1] * 0.4);
      const white = k % 3 === 0;
      const col = white ? [0.85 * kk, 0.84 * kk, 0.8 * kk] : [0.42 * kk, 0.32 * kk, 0.22 * kk];
      blob(cv, cam, s, x, 0.15 + bob, z, 0.32, col, RAMP.marble, 300 + k, 0.55, 0.1, 1.2, 0.1);
      const hx = x + (dx > 0 ? 0.32 : -0.32);
      blob(cv, cam, s, hx, 0.45 + bob, z, 0.13, white ? col : [0.12 * kk, 0.3 * kk, 0.18 * kk], RAMP.marble, 310 + k, 1, 0.05, 1.2, 0);
      stroke(cv, cam, hx + (dx > 0 ? 0.12 : -0.12), 0.45 + bob, z, hx + (dx > 0 ? 0.28 : -0.28), 0.42 + bob, z, 0.9, 0.6, 0.15);
      wake(this.rings, (u, out) => this.duckAt(u, k, out), tt, 5, 1, 0.35);
    }

    this.flora.draw(cv, cam, s, tt, L, 1300, 1);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 3200, grow: 0.016, wave: [0.32, 8, 200, L], tt });
    const fogO = { density: 0.6, mist: 0.3, mistLo: 0, mistHi: 9, mistScale: 70, mistDrift: 1, height: 2000, thin: 0.6, drop: 0.92 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // kitchen smoke rising from a few chimneys at morning and dusk
    const kitchen = clamp01(1 - Math.abs(tt / L - 0.08) * 7) + clamp01(1 - Math.abs(tt / L - 0.45) * 6);
    if (kitchen > 0.02) for (let k = 0; k < this.chimneys.length; k++) {
      const c = this.chimneys[k], a = 0.5 * kitchen;
      smoke(cv, cam, tt, L, c[0], c[1], c[2], 22, [0.6 * a + 0.1, 0.62 * a + 0.1, 0.66 * a + 0.12], 9, k + 1);
    }
    // egrets circling over the lake; pale on the dark sky
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.55, 0.58, 0.66] : [0.82, 0.82, 0.78];
    flock(cv, cam, tt, L, this.cam.cyl ? 11 : 7, 10 + 120 * Math.sin(fa), 34 + 8 * Math.sin(fa * 1.5), 80 + 40 * Math.cos(fa), 18, bc, 5);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.22 + 0.05, s.rim[1] * 0.22 + 0.05, s.rim[2] * 0.22 + 0.06], 1, 1.25, 4, [6, 3]);
    // blossom petals drifting down in the morning and the evening
    const pet = 0.4 + 0.6 * clamp01(1 - Math.abs(tt / L - 0.3) * 3);
    precip(cv, cam, tt, L, 'petals', Math.round(70 * pet * (cv.cols * cv.rows) / 20000), 30, [0.95 * pet, 0.72 * pet, 0.78 * pet], 4, 11, 0.6);
    void windowGrid; void GL;
  }
}

export const scene = { id: 'china-hongcun', name: 'Hongcun', create: (o: SceneOptions) => new Hongcun(o) } satisfies SceneDef;
