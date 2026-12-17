// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Wuzhen, Tongxiang, Zhejiang; facts from Wikipedia en/zh "Wuzhen", the Xizha
// guides of Trip.com, China Highlights and Travel China Guide, and photographs):
// - Xizha is twelve islets joined by about 60 bridges along canals 10-20 m wide (17 m here); the canal bends
//   gently so every reach ends in a new wall of houses.
// - Houses line the water directly: two storeys (about 7 m to the eaves), dark timber fronts with lattice windows
//   upstairs and plank doors below, white plastered gable and side walls, black (grey-black) tile gable roofs with
//   the ridge along the canal, a small pent roof over the ground floor, and stepped white fire gables
//   (matouqiang) rising above the roofs; many front rooms are water pavilions (shuige) built out over the canal
//   on stone and timber posts, the rest stand on a stone embankment with steps down to the water.
// - Single-arch stone bridges: Tongji Bridge is 28.4 m long and 3.5 m wide with an 11.8 m span (bridges here:
//   24 m, 3.6 m, 5.2 m rise, two per reach).
// - Wooden boats with arched black canopies (wupeng) poled from the stern; the blue-print (lan yin hua bu)
//   dye works hang long indigo cloths with white patterns from tall racks to dry; red lanterns under the eaves are
//   reflected in the water at dusk; rain and low mist are typical of Jiangnan evenings.
// - Light: sunset gold behind the far bend, then a lantern-blue dusk and a rainy night, then dawn blue.
// - Fetched sources confirmed the bridges, the 60-bridge count and the blue-print fabric craft; the canal width,
//   the water pavilions on posts, the canopy boats and the tall drying racks are recalled from photographs.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Frag, Lights, Material, Mesh, mat } from '../kit/mesh.js';
import { glazedTile, marble, paving, ridgeTile, whitewash, TILE_COLORS } from '../kit/arch.js';
import { archBridge } from '../kit/arch.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { figure, flock, lantern, precip, stroke, wake } from '../kit/cast.js';
import { ChunkedMesh, drapeBand, horseHeadWall, lightRoof, wupengMesh } from '../kit/china-wuzhen-town.js';
import { TAU, clamp01, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 120;
const D = 240; // one reach of the canal; the town repeats every D metres and the camera glides one reach per loop
const HW = 8.5; // half the canal width
const BANK = 1.3; // embankment top above the water
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const BRIDGES = [D * 0.27, D * 0.77];
const DYE = [D * 0.1, D * 0.1 + 22]; // the dye works on the west bank
const DYE2 = [D * 0.57, D * 0.57 + 22]; // and on the east bank
/** Canal centre line x(z), periodic in D. */
const cxAt = (z: number) => 5 * Math.sin((TAU * z) / D) + 2.2 * Math.sin((2 * TAU * z) / D + 1);
const slopeAt = (z: number) => 5 * (TAU / D) * Math.cos((TAU * z) / D) + 2.2 * ((2 * TAU) / D) * Math.cos((2 * TAU * z) / D + 1);
/** A slower approach holds the profile of the second bridge before passing underneath. */
function travelAt(t: number) {
  const z = D * t / L;
  const approach = BRIDGES[1] - (z - D * Math.floor(z / D));
  return z - 9 * smooth(-22, 5, approach) * (1 - smooth(12, 39, approach));
}

const fr = (x: number) => x - Math.floor(x);
/** cxAt from a table (the water mask asks for it once per water cell). */
const CX_N = 2048, CX_TAB = new Float32Array(CX_N + 1);
let cxReady = false;
const cxFast = (z: number) => {
  if (!cxReady) { for (let i = 0; i <= CX_N; i++) CX_TAB[i] = cxAt((i * D) / CX_N); cxReady = true; }
  let f = (z / D) * CX_N; f -= CX_N * Math.floor(f / CX_N);
  const i = f | 0, w = f - i;
  return CX_TAB[i] + (CX_TAB[i + 1] - CX_TAB[i]) * w;
};
const WARM = [1.0, 0.62, 0.3];

/** Unlit cells of a material become empty (OLED black and negative space), except where something glows. */
function sparse(m: Material, thr: number): Material {
  const sub = m.shade;
  return { ...m, shade: (f, cv) => { if (sub) sub(f, cv); if (f.wash >= 0.3) return; const h = ihash(Math.floor(f.u * f.cpm), Math.floor(f.v * f.cpm * 1.5), 5); if ((f.lum < thr && h < 0.75) || (f.lum < thr * 2.4 && h < 0.42)) f.glyph = 0; } };
}

/** Facade of a canal house (local u along the front, v up from the floor): plank doors, beam, lattice windows. */
function facade(kind: 'timber' | 'white', seed: number): Material {
  const base = kind === 'timber' ? [0.34, 0.2, 0.12] : [0.84, 0.84, 0.8];
  return mat(base, kind === 'timber' ? RAMP.timber : RAMP.plaster, {
    wash: 0.14, dither: 0.6, emit: kind === 'white' ? [0.025, 0.027, 0.035] : undefined,
    shade: (f: Frag) => {
      const v = f.v, u = f.u;
      const near = 0.32 * f.cpm >= 1.5;
      const bay = Math.floor(u / 1.1), bu = fr(u / 1.1);
      const lit = ihash(bay, Math.floor(v / 3), seed + f.seed) < 0.72;
      const on = f.lights * (0.8 + 0.2 * Math.sin((TAU * 7 * f.tt) / f.L + bay)) * (lit ? 1 : 0);
      const winLo = kind === 'timber' ? 3.4 : 3.7, winHi = kind === 'timber' ? 5.3 : 5.0;
      const inWin = v > winLo && v < winHi && (kind === 'timber' ? bu > 0.08 && bu < 0.92 : bu > 0.25 && bu < 0.75 && (bay & 1) === 0);
      if (inWin) {
        // lattice window: bars, warm light through the paper at night
        const a = fr(u / 0.3), b = fr(v / 0.3);
        if (near && (a < 0.22 || b < 0.22)) f.glyph = a < 0.22 && b < 0.22 ? GL.plus : a < 0.22 ? f.vGlyph : f.uGlyph;
        else f.glyph = on > 0.25 ? GL.hash : GL.colon;
        if (on > 0.05) {
          const k = on * 0.85;
          f.oR = Math.min(1, f.oR * 0.4 + WARM[0] * k); f.oG = Math.min(1, f.oG * 0.4 + WARM[1] * k); f.oB = Math.min(1, f.oB * 0.4 + WARM[2] * k); f.wash = 0.5;
        } else { f.oR *= 0.45; f.oG *= 0.45; f.oB *= 0.48; }
        return;
      }
      if (v > 2.75 && v < 3.15) { f.glyph = f.uGlyph; f.oR *= 0.6; f.oG *= 0.6; f.oB *= 0.6; return; } // floor beam
      if (kind === 'timber') {
        // plank doors downstairs (vertical boards), boards upstairs between the windows
        if (fr(u / 0.45) < 0.18) f.glyph = f.vGlyph;
        if (v < 2.75 && bu < 0.06) { f.glyph = GL.pipe; f.oR *= 0.6; f.oG *= 0.6; f.oB *= 0.6; }
        // a lit doorway now and then
        if (v < 2.4 && (bay % 4) === 1 && f.lights > 0.3 && bu > 0.15 && bu < 0.85) { const k = f.lights * 0.6; f.oR = Math.min(1, f.oR + WARM[0] * k); f.oG = Math.min(1, f.oG + WARM[1] * k); f.oB = Math.min(1, f.oB + WARM[2] * k); f.glyph = GL.colon; f.wash = 0.4; }
      } else {
        // white plaster: a dark doorway, damp streaks rising from the water
        if (v < 2.3 && (bay % 3) === 1 && bu > 0.2 && bu < 0.8) { f.glyph = GL.colon; f.oR *= 0.25; f.oG *= 0.25; f.oB *= 0.28; return; }
        if (v < 1.2 + 0.8 * ihash(Math.floor(u / 0.6), seed) && ihash(Math.floor(u / 0.6), 7, seed) < 0.5) { f.oR *= 0.7; f.oG *= 0.72; f.oB *= 0.7; f.glyph = f.vGlyph; }
      }
    },
  });
}

class Wuzhen implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.golden, amb: [0.26, 0.24, 0.3], fogDensity: 0.004 } },
    { at: 0.14, mood: { ...MOODS.sunset, amb: [0.22, 0.18, 0.26], fogDensity: 0.004 } },
    { at: 0.27, mood: { ...MOODS.dusk, amb: [0.18, 0.17, 0.28], fogDensity: 0.005, exposure: 1.25 } },
    { at: 0.4, mood: { ...MOODS.blue, amb: [0.15, 0.18, 0.3], fogDensity: 0.005, exposure: 1.45 } },
    { at: 0.52, mood: { ...MOODS.night, key: [0.42, 0.51, 0.64], amb: [0.19, 0.23, 0.29], fog: [0.09, 0.1, 0.16], fogDensity: 0.006, exposure: 2.05 } },
    { at: 0.8, mood: { ...MOODS.blue, amb: [0.15, 0.18, 0.3], fogDensity: 0.006, exposure: 1.45 } },
    { at: 0.91, mood: { ...MOODS.dawn, amb: [0.22, 0.2, 0.3], fogDensity: 0.005 } },
  ], L, 345, 20, 34);
  private sky: Sky;
  private town: ChunkedMesh;
  private water = new Water({ level: 0, body: [0.075, 0.15, 0.15], ripple: 0.52, scale: 5, streak: 0.9, reflect: 0.9, glitter: 0.12, mask: (x, z) => HW + 0.2 - Math.abs(x - cxFast(z + this.zc)) });
  private zc = 0;
  private aimY = 0;
  private lights = new Lights(40);
  private rings = makeRings(64);
  private boat = wupengMesh(9, 1.8, {
    wood: mat([0.36, 0.22, 0.12], RAMP.timber, { wash: 0.1, shade: (f) => { if (fract(f.v / 0.22) < 0.25) f.glyph = f.uGlyph; } }),
    mat: mat([0.2, 0.19, 0.19], RAMP.tile, { wash: 0.06, gloss: 0.5, shade: (f) => { f.glyph = fract(f.u / 0.35) < 0.35 ? f.vGlyph : GL.colon; } }),
    glow: mat([0.05, 0.04, 0.03], RAMP.timber, { twoSided: true, shade: (f) => { if (f.lights > 0.13) { const k = f.lights * 0.7; f.oR = Math.min(1, 1.0 * k); f.oG = Math.min(1, 0.62 * k); f.oB = Math.min(1, 0.28 * k); f.glyph = GL.hash; f.wash = 0.5; } else f.glyph = GL.colon; } }),
  });
  private lanterns: number[][] = [];
  private bands: number[][] = [];
  private tmp = [0, 0];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 42, minHFov: 46 });
    // portrait: look down into the canal so the houses and their reflections fill the tall view, not the sky
    this.aimY = byAspect(this.cam.aspect, -7, 0);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 700, scale: 420, cover: 0.45, drift: 1, gain: 0.5 }] });
    const r = rng(o.seed * 41 + 3);
    this.town = new ChunkedMesh(D, 8, (m) => { m.tag = 4; m.loop = L; m.shimmer = 28; m.wave = [0.16, 3, 60, L]; });
    const tile = sparse(glazedTile([0.2, 0.21, 0.24], 0.36), 0.16);
    const ridge = ridgeTile([0.24, 0.25, 0.28]);
    const white = sparse({ ...whitewash([0.92, 0.92, 0.9]), emit: [0.025, 0.027, 0.035], dither: 1.4 }, 0.12);
    const stone = marble(0.42, 1.2, [0.42, 0.41, 0.38]);
    const post = mat([0.24, 0.22, 0.2], RAMP.stone, { wash: 0.05 });
    const under = mat([0.04, 0.04, 0.05], RAMP.stone, { twoSided: true, wash: 0.02 });
    const ground = sparse(paving([0.3, 0.29, 0.27], 0.9), 0.2);
    const frames = [sparse(facade('timber', 1), 0.14), sparse(facade('timber', 2), 0.14), sparse(facade('white', 3), 0.12)];
    // a point on the canal frame: s along the canal, n across (+ east bank), y up
    const at = (s: number, n: number) => [cxAt(s) + n, s];
    const yawFor = (s: number, side: number) => { const th = Math.atan(slopeAt(s)); return side > 0 ? Math.PI / 2 - th : -Math.PI / 2 - th; };

    // embankments and the land behind them, in segments that follow the bend
    for (let s = 0; s < D; s += 6) {
      const m = this.town.at(s + 3);
      for (const side of [-1, 1]) {
        const a = at(s, side * HW), b = at(s + 6, side * HW), a2 = at(s, side * 34), b2 = at(s + 6, side * 34);
        // the stone wall facing the canal (counter-clockwise seen from the water)
        if (side > 0) m.quad([b[0], -0.8, b[1]], [a[0], -0.8, a[1]], [a[0], BANK, a[1]], [b[0], BANK, b[1]], stone, 0, [0, 0, 6, 0, 6, BANK + 0.8]);
        else m.quad([a[0], -0.8, a[1]], [b[0], -0.8, b[1]], [b[0], BANK, b[1]], [a[0], BANK, a[1]], stone, 0, [0, 0, 6, 0, 6, BANK + 0.8]);
        // land behind the bank, facing up
        if (side > 0) m.quad([b[0], BANK, b[1]], [a[0], BANK, a[1]], [a2[0], BANK, a2[1]], [b2[0], BANK, b2[1]], ground);
        else m.quad([a[0], BANK, a[1]], [b[0], BANK, b[1]], [b2[0], BANK, b2[1]], [a2[0], BANK, a2[1]], ground);
      }
    }
    // bridges: single stone arches across the canal
    for (const zb of BRIDGES) {
      const m = this.town.at(zb), c = cxAt(zb);
      const span = marble(0.3, 0.9, [0.5, 0.49, 0.46]);
      if (zb === BRIDGES[1]) span.emit = [0.048, 0.053, 0.064];
      archBridge(m, c - 12.5, c + 12.5, zb, BANK - 0.2, 3.6, 5.2, 1, sparse(span, 0.14), mat([0.55, 0.54, 0.5], RAMP.marble, { twoSided: true, shade: (f) => { f.glyph = fr(f.u / 1.4) < 0.2 ? GL.pipe : f.v > 0.7 ? GL.eq : GL.colon; } }));
      for (const sx of [-1, 1]) this.lanterns.push([c + sx * 11.8, BANK + 1.6, zb - 2.2, 1]);
    }
    // houses along both banks
    for (const side of [-1, 1]) {
      let s = 2 + r() * 3;
      let prevGable = true;
      while (s < D - 4) {
        const w = 5.5 + r() * 3.5;
        const sc = s + w / 2;
        const nearBridge = BRIDGES.some((zb) => Math.abs(sc - zb) < w / 2 + 3.5);
        const dy = side < 0 ? DYE : DYE2;
        const inDye = sc + w / 2 > dy[0] - 2 && sc - w / 2 < dy[1] + 2;
        if (nearBridge || inDye) { s += inDye ? 2 : w * 0.5; prevGable = true; continue; }
        const m = this.town.at(sc);
        const firstFace = m.nFaces;
        const pav = r() < 0.78;
        const one = r() < 0.2;
        const nf = pav ? HW - 1.0 - r() * 1.3 : HW + 0.9; // the front: out over the water (pavilions) or on the bank
        const d = 8 + r() * 2;
        const y0 = pav ? 1.8 : BANK;
        const h = one ? 3.6 : 6.4 + r() * 0.8;
        const [hx, hz] = at(sc, side * (nf + d / 2));
        const yaw = yawFor(sc, side);
        const f = frames[pav ? (r() < 0.65 ? 0 : 2) : r() < 0.8 ? 2 : 1];
        const c = Math.cos(yaw), sn = Math.sin(yaw);
        const P = (x: number, y: number, z: number) => [hx + x * c + z * sn, y, hz - x * sn + z * c];
        const hw = w / 2, hd = d / 2;
        // front (facade), sides and back (white plaster)
        m.quad(P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y0 + h, -hd), P(-hw, y0 + h, -hd), f);
        m.quad(P(hw, y0, -hd), P(hw, y0, hd), P(hw, y0 + h, hd), P(hw, y0 + h, -hd), white);
        m.quad(P(-hw, y0, hd), P(-hw, y0, -hd), P(-hw, y0 + h, -hd), P(-hw, y0 + h, hd), white);
        m.quad(P(hw, y0, hd), P(-hw, y0, hd), P(-hw, y0 + h, hd), P(hw, y0 + h, hd), white);
        if (pav) {
          // the pavilion floor out over the water, on posts; a dark void below
          m.quad(P(-hw, y0, hd), P(hw, y0, hd), P(hw, y0, -hd), P(-hw, y0, -hd), under);
          m.quad(P(-hw, y0 - 0.35, -hd), P(hw, y0 - 0.35, -hd), P(hw, y0, -hd), P(-hw, y0, -hd), mat([0.2, 0.13, 0.08], RAMP.timber, { shade: (q) => { q.glyph = q.uGlyph; } }));
          for (let k = 0; k <= Math.round(w / 2.4); k++) {
            const px = -hw + 0.25 + (k * (w - 0.5)) / Math.round(w / 2.4);
            for (const pz of [-hd + 0.25, -hd + (HW - nf) * 0.6]) { const q = P(px, 0, pz); m.box(q[0], -0.6, q[2], 0.38, y0 + 0.6, 0.38, post, yaw, null); }
          }
        }
        // pent roof over the ground floor
        if (!one) {
          const yp = y0 + 3.05;
          const a = P(-hw - 0.2, yp - 0.45, -hd - 1.0), b = P(hw + 0.2, yp - 0.45, -hd - 1.0), cc = P(hw + 0.2, yp, -hd), dd = P(-hw - 0.2, yp, -hd);
          m.quad(a, b, cc, dd, tile, 0, [0, 0, w + 0.4, 0, w + 0.4, 1.1]);
        }
        // main roof, ridge along the canal; stepped white fire gables now and then
        const ridgeY = y0 + h + d * 0.33;
        lightRoof(m, hx, hz, yaw, w + 0.7, d + 1.5, y0 + h, ridgeY, tile, ridge, 1.35, 0);
        const gable: boolean = !prevGable && r() < 0.55;
        if (gable) horseHeadWall(m, hx, hz, yaw, -hw, d + 0.6, y0, y0 + h, ridgeY, white, tile, one ? 1 : 2);
        prevGable = gable;
        if (pav) m.tagFacesFrom(firstFace, 10);
        // a red lantern under the eaves (most pavilions, some others)
        if (r() < (pav ? 0.75 : 0.35)) { const q = P(-hw * 0.4 + r() * hw * 0.8, y0 + h - 0.55, -hd - 0.7); this.lanterns.push([q[0], q[1], q[2], 0]); }
        // a second row of roofs behind (taller, plainer)
        if (r() < 0.55) {
          const d2 = 7 + r() * 3, w2 = w * (0.8 + r() * 0.4), h2 = 5 + r() * 4;
          const [bx, bz] = at(sc + (r() - 0.5) * 3, side * (nf + d + 1.5 + d2 / 2));
          m.box(bx, BANK, bz, w2, h2, d2, white, yaw, null);
          lightRoof(m, bx, bz, yaw, w2 + 0.6, d2 + 1.2, BANK + h2, BANK + h2 + d2 * 0.33, tile, ridge, 1.3, 0);
          if (r() < 0.35) horseHeadWall(m, bx, bz, yaw, w2 / 2, d2 + 0.4, BANK, BANK + h2, BANK + h2 + d2 * 0.33, white, tile, 2);
        }
        s += w;
      }
    }
    // the dye works: lines strung between bamboo poles along the bank, two rows (the back one higher), with wide
    // bands of blue-print cloth hung over them to dry (one works on each bank per reach)
    {
      const pole = mat([0.42, 0.32, 0.18], RAMP.timber, { shade: (f) => { f.glyph = f.vGlyph; } });
      for (const [s0, side] of [[DYE[0], -1], [DYE2[0], 1]] as const) {
        for (const [n, top, drop] of [[HW + 0.7, BANK + 5.4, 3.0], [HW + 3.4, BANK + 7.2, 3.5]]) {
          for (let b = 0; b < 4; b++) {
            const sa = s0 + 0.5 + b * 5.4, sb = sa + 5.4;
            const pa = at(sa, side * n), pb = at(sb, side * n);
            const m = this.town.at(sa);
            m.box(pa[0], BANK, pa[1], 0.2, top - BANK + 0.4, 0.2, pole, 0, null);
            if (b === 3) this.town.at(sb).box(pb[0], BANK, pb[1], 0.2, top - BANK + 0.4, 0.2, pole, 0, null);
            const id = this.bands.length;
            this.bands.push([pa[0], pa[1], pb[0], pb[1], top, drop - 0.3 * (b & 1), id, id % 3 === 1 ? 1 : 0]);
          }
        }
        const q = at(s0 + 11, side * (HW + 0.7));
        this.lanterns.push([q[0], BANK + 5.9, q[1], 1]);
      }
      // KEEP: this bank rack is visible through the low approach to the second
      // arch. The original dye yards are both out of sight on that approach.
      const s0 = BRIDGES[1] + 6.2, n = -(HW - 0.3), top = BANK + 4;
      const a = at(s0, n), middle = at(s0 + 3.55, n), b = at(s0 + 7.35, n);
      for (const p of [a, middle, b]) this.town.at(p[1]).box(p[0], -0.6, p[1], 0.21, top + 0.85, 0.21, pole, 0, null);
      this.bands.push([a[0], a[1], middle[0], middle[1], top, 3.15, this.bands.length, 0, 11]);
      const outer = at(s0 + 3.73, n);
      this.bands.push([outer[0], outer[1], b[0], b[1], top, 2.8, this.bands.length, 0, 11]);
    }
  }

  /** Boats on the canal: k 0 leads the camera, 1-2 come the other way, 3-5 lie moored. Out: x, z, yaw. */
  private boatAt(tt: number, k: number, out: number[]) {
    const a = (TAU * tt) / L;
    let s: number, n: number;
    if (k === 0) { s = travelAt(tt) + 24 + 6 * Math.sin(2 * a + 0.4); n = -1.2 + 1.3 * Math.sin(3 * a); }
    else if (k < 3) { s = k * D * 0.5 + 60 - (D * tt) / L; n = 4.7; }
    else { s = D * (0.21 + (k - 3) * 0.31); n = (k & 1 ? 1 : -1) * (HW - 1.4); }
    out[0] = cxAt(s) + n; out[1] = s; out[2] = Math.atan(slopeAt(s)) + (k > 0 && k < 3 ? Math.PI : 0);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const zc = travelAt(tt);
    // the boat drifts from one half of the canal to the other and looks across at the far bank's fronts
    const side = Math.sin((TAU * tt) / L + 0.6);
    const ex = cxAt(zc) - 0.3 - 1.4 * side + 0.4 * sway(tt, L, 3, 5);
    // crane: low (a boat's eye) under each bridge, up over the water between them to see the roofs
    const ey = 3.3 - 1.0 * Math.cos(TAU * 2 * (zc / D - BRIDGES[0] / D)) + 0.3 * Math.sin((TAU * 3 * tt) / L);
    const ahead = 48;
    // the eye stays at z = 0 and the town glides past (everything below is drawn at z - zc)
    this.zc = zc;
    cam.lookAt(ex, ey, 0, cxAt(zc + ahead) + 2.8 * side + 1.5 * sway(tt, L, 2, 5, 1.3), 2.25 + this.aimY + 0.9 * sway(tt, L, 3, 4, 2), ahead);
    const on = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    // lanterns (and the light they cast) within reach of the eye, in every copy of the reach
    const k0 = Math.floor((zc - 30) / D);
    for (let k = k0; k <= k0 + 2; k++) for (let lid = 0; lid < this.lanterns.length; lid++) {
      const q = this.lanterns[lid];
      const z = q[2] + k * D;
      if (z < zc - 30 || z > zc + 170) continue;
      const swg = 0.06 * Math.sin((TAU * (6 + (lid % 3)) * tt) / L + lid);
      lantern(cv, cam, s, z < zc + 70 ? this.lights : null, q[0], q[1], z - zc, q[3] ? 0.5 : 0.6, on, [1, 0.2, 0.08], swg, lid);
    }
    // boats with their boatmen; the lead boat carries a lantern at the bow
    const tmp = this.tmp as number[];
    const bp = [0, 0, 0];
    for (let k = 0; k < 6; k++) {
      this.boatAt(tt, k, bp);
      let bz = bp[1];
      bz -= D * Math.floor((bz - (zc - 40)) / D); // the copy in view
      const bx = bp[0], yaw = bp[2];
      const bob = 0.05 * Math.sin((TAU * (11 + k) * tt) / L + k);
      bz -= zc;
      this.boat.draw(cv, cam, s, tt, undefined, bx, bob, bz, yaw, k); // the black canopies stay dark; their ends glow
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      if (k < 3) {
        const pose = fract((5 * tt) / L + k * 0.3);
        figure(cv, cam, s, bx - sy * 3.9, 0.65 + bob, bz - cy * 3.9, 1.7, [0.42 + 0.5 * on, 0.36 + 0.3 * on, 0.3 + 0.12 * on], pose, true, 4.6);
        const lx = bx + sy * 4.3, lz = bz + cy * 4.3;
        lantern(cv, cam, s, this.lights, lx, 1.9 + bob, lz, 0.5, on, [1, 0.35, 0.12], 0.05 * Math.sin((TAU * 9 * tt) / L + k), 40 + k);
        const kk = k;
        wake(this.rings, (u, out) => { this.boatAt(u, kk, bp); let z = bp[1]; z -= D * Math.floor((z - (zc - 40)) / D); out[0] = bp[0]; out[1] = z - zc; }, tt, 3, 1.5, 0.6, tmp);
      }
    }
    this.town.draw(cv, cam, s, tt, this.lights, 25, 215, 25, zc);
    // blue-print cloth on the drying lines: wide bands that sag and flap; lamplight at dusk and night
    const kk0 = Math.floor((zc - 20) / D);
    const townTag = cv.curTag;
    for (let k = kk0; k <= kk0 + 1; k++) for (const q of this.bands) {
      const za = q[1] + k * D - zc, zb = q[3] + k * D - zc;
      if (zb < -15 || za > 170) continue;
      cv.curTag = q[8] ?? townTag;
      drapeBand(cv, cam, s, tt, L, q[0], za, q[2], zb, q[4], q[5], q[6], q[7] === 1, on * 0.63);
      // the line itself, in short lengths keyed to the world (a solid line along the glide would hold its cells)
      for (let k2 = 0; k2 < 9; k2 += 2) { const u0 = k2 / 9, u1 = (k2 + 1) / 9; stroke(cv, cam, q[0] + (q[2] - q[0]) * u0, q[4] + 0.05, za + (zb - za) * u0, q[0] + (q[2] - q[0]) * u1, q[4] + 0.05, za + (zb - za) * u1, 0.35, 0.28, 0.2); }
    }
    cv.curTag = townTag;
    // rain through the night: drops ring the water around the boat
    const rain = smooth(0.5, 0.56, tt / L) * (1 - smooth(0.76, 0.84, tt / L));
    if (rain > 0.02) {
      const R = 60, nr = Math.round(14 * rain);
      for (let i = 0; i < nr; i++) {
        const h = ihash(i, 77);
        const q = (tt * R) / L / 2 + h;
        const cyc = Math.floor(q), age = fract(q) * 2 * L / R;
        const zb = travelAt((cyc - h) * 2 * L / R); // the eye's z when this drop fell
        const z = zb + 6 + 70 * ihash(i, cyc % 30, 5), x = cxAt(z) + (ihash(i, cyc % 30, 6) - 0.5) * HW * 1.8;
        addRing(this.rings, x, z - zc, age, 0.5 * rain);
      }
    }
    const fogO = { density: 1, mist: 0.6, mistLo: 0, mistHi: 5, mistScale: 40, mistDrift: 1, height: 40 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // swallows over the water at dusk
    const dusk = clamp01(1 - Math.abs(tt / L - 0.22) * 6);
    if (dusk > 0) { const fa = (TAU * 2 * tt) / L; flock(cv, cam, tt, L, 8, cxAt(zc + 70) + 10 * Math.sin(fa), 14 + 3 * Math.sin(fa * 1.5), 70, 12, [0.06, 0.06, 0.08], 4); }
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.3 + 0.07, s.rim[2] * 0.3 + 0.1], 1, 1.2, 4, [3, 6]);
    cv.shiftGrain(cam, tt, L, (1 << 4) | (1 << 10));
    if (rain > 0.02) precip(cv, cam, tt, L, 'rain', Math.round(110 * rain * (cv.cols * cv.rows) / 20000), 26, [0.35 * rain + 0.05, 0.4 * rain + 0.06, 0.5 * rain + 0.08], 6, 5, 0.3);
  }
}

export const scene = { id: 'china-wuzhen', name: 'Wuzhen', create: (o: SceneOptions) => new Wuzhen(o) } satisfies SceneDef;
