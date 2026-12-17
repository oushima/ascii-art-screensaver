// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Shanghai Disneyland, Pudong; facts from Wikipedia "Enchanted Storybook Castle",
// "Voyage to the Crystal Grotto", Walt Disney Imagineering and Disney Parks blog pages, and park photographs):
// - The Enchanted Storybook Castle, the tallest and largest castle of any Disney park: about 60 m to the tip of
//   its tallest spire, which carries a golden peony finial (the flower of Shanghai); a broad white-cream body in
//   two stepped tiers, a tall central keep and about fifteen round turrets of different heights, every turret
//   capped by a slender concave spire in deep blue with gold ribs, gold bands and gold finials, pennants on top.
// - It stands at the north end of the Gardens of Imagination, seen from the south across water: boats of the
//   Voyage to the Crystal Grotto glide on the water at its foot and into a chamber beneath it; a bridge leads to
//   the gate; the gardens hold the Fantasia Carousel.
// - At night the castle is the screen of the "Ignite the Dream" show: coloured projection waves over the white
//   walls, fountains dancing on the water in front, and fireworks bursting high above and behind the spires.
// - No characters, logos or text: only architecture, light, water and fireworks; the people are tiny silhouettes.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP, rampGlyph as rampGlyph_ } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat, cylinder, extrude, sphere, windowGrid } from '../kit/mesh.js';
import { archBridge, metal } from '../kit/arch.js';
import { Water, makeRings } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { figure, glowPoint, stroke, wake } from '../kit/cast.js';
import { flockLoop } from '../kit/china-gulangyu-birds.js';
import { TAU as TAU_, clamp01 as clamp01_, fract as fract_, ihash as ihash_, loopTime, rng, smooth as smooth_ } from '../kit/core.js';

// hot imports copied into locals (under tsx an imported binding is a getter on every use)
const TAU = TAU_, clamp01 = clamp01_, fract = fract_, ihash = ihash_, smooth = smooth_, rampGlyph = rampGlyph_;
const L = 100;
const PAINT: PaintStyle = { near: 0.62, far: 0.55, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SHORE = -150; // the near shore of the lake (the camera stands on the garden terrace behind it)
const FINALE = 0.64; // loop phase of the finale (fireworks barrage, fountains at full height, white-gold castle)

// the show palette: four hues used by the projection, the fountains and the fireworks
const SHOW = [[1, 0.32, 0.78], [0.55, 0.4, 1], [0.3, 0.8, 1], [1, 0.74, 0.34]];
const showCol = (h: number, out: number[]) => {
  const n = SHOW.length, x = ((h % n) + n) % n, i = Math.floor(x), f = x - i, a = SHOW[i], b = SHOW[(i + 1) % n];
  const e = f * f * (3 - 2 * f);
  out[0] = a[0] + (b[0] - a[0]) * e; out[1] = a[1] + (b[1] - a[1]) * e; out[2] = a[2] + (b[2] - a[2]) * e;
  return out;
};

const NIGHT = { ...MOODS.night, horizon: [0.05, 0.04, 0.1], glow: [0.08, 0.06, 0.14], key: [0.3, 0.32, 0.48], amb: [0.06, 0.06, 0.11], fog: [0.06, 0.05, 0.11], fogDensity: 0.0009 };
const DUSK = { ...MOODS.dusk, horizon: [0.24, 0.1, 0.17], glow: [0.7, 0.26, 0.2], key: [0.62, 0.42, 0.48], amb: [0.13, 0.11, 0.2], lights: 0.7 };

interface Shell { t0: number; x: number; y: number; z: number; R: number; type: number; c1: number; c2: number; n: number }

class ShanghaiDisneyland implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0, mood: DUSK }, { at: 0.13, mood: { ...MOODS.blue, exposure: 1.2 } }, { at: 0.3, mood: NIGHT },
    { at: 0.84, mood: NIGHT }, { at: 0.93, mood: { ...MOODS.blue, exposure: 1.2 } },
  ], L, 262, 38, 36);
  private sky: Sky;
  private castle = new Mesh();
  private ground = new Mesh();
  private bridge = new Mesh();
  private boat = new Mesh();
  private carousel = new Mesh();
  private flora = new Flora();
  private water = new Water({ level: 0, body: [0.02, 0.04, 0.08], ripple: 0.55, scale: 7, streak: 0.9, reflect: 0.92 });
  private rings = makeRings(40);
  private lights = new Lights(48);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private c3 = [0, 0, 0];
  private shells: Shell[] = [];
  private spires: number[][] = []; // finial tips (x, y, z, flag?)
  private lamps: number[][] = [];
  private people: number[][] = [];
  private wide: boolean;
  private near: number; // camera distance scale (portrait steps closer)

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 33, minHFov: 48, minVFov: 32 });
    this.wide = this.cam.cyl;
    this.near = byAspect(this.cam.aspect, 0.92, 1);
    this.sky = new Sky(L, { seed: o.seed, starDensity: 7, moonSize: 2.6, clouds: [{ alt: 900, scale: 700, cover: 0.3, drift: 1, gain: 0.55 }] });
    this.buildCastle();
    this.buildGrounds(o.seed);
    this.buildShells(o.seed, this.wide ? 2.2 : 1);
    const R = this.near;
    // the camera: a slow closed arc over the garden terrace in front of the lake, rising and sinking (crane)
    const P: number[][] = [];
    for (const [th, r, h] of [[-0.3, 185, 8], [-0.06, 170, 12], [0.22, 178, 19], [0.33, 198, 25], [0.06, 210, 22], [-0.26, 198, 14]]) {
      P.push([Math.sin(th) * r * R, h * (0.75 + 0.25 * R), 6 - Math.cos(th) * r * R]);
    }
    this.path = new LoopPath(P);
  }

  // ---- the castle ------------------------------------------------------------------------------------------------
  private buildCastle() {
    const m = this.castle;
    m.tag = 4; m.loop = L; m.shimmer = 14; m.wave = [0.14, 3, 60, L];
    const c3 = [0, 0, 0];
    // projection: colour waves over the white walls at night (object coordinates only), strongest on walls
    const project = (f: { x: number; y: number; z: number; tt: number; lights: number; oR: number; oG: number; oB: number; glyph: number; u: number; v: number; wash: number }, k: number) => {
      const on = f.lights;
      if (on < 0.05) return;
      const p = f.tt / L;
      // acts of the show: rising bands, rings from the keep, a sweep across, and the white-gold finale
      const a1 = 0.5 + 0.5 * Math.sin(TAU * (f.y / 18 - (7 * f.tt) / L));
      const dr = Math.hypot(f.x, f.y - 34);
      const a2 = 0.5 + 0.5 * Math.sin(TAU * (dr / 14 - (9 * f.tt) / L));
      const a3 = 0.5 + 0.5 * Math.sin(TAU * (f.x / 40 + (5 * f.tt) / L));
      const w = 0.5 + 0.5 * Math.sin(TAU * p * 3);
      const pat = a1 * w + a2 * (1 - w) * 0.8 + a3 * 0.25;
      const hue = f.y / 22 + f.x / 60 + (8 * f.tt) / L;
      showCol(hue, c3);
      const fin = smooth(0.03, 0, Math.abs(p - FINALE - 0.03));
      let e = on * k * (0.2 + 0.6 * pat * pat);
      let R = c3[0], G = c3[1], B = c3[2];
      if (fin > 0) { // the finale: white gold, strobing upwards
        const st = 0.5 + 0.5 * Math.sin(TAU * (f.y / 10 - (60 * f.tt) / L));
        R += (1 - R) * fin; G += (0.86 - G) * fin; B += (0.6 - B) * fin; e = e * (1 - fin) + on * k * fin * (0.3 + 0.45 * st);
      }
      f.oR = Math.min(1, f.oR * (1 - e * 0.4) + R * e); f.oG = Math.min(1, f.oG * (1 - e * 0.4) + G * e); f.oB = Math.min(1, f.oB * (1 - e * 0.4) + B * e);
      f.wash = Math.max(f.wash, 0.3 * e);
      const l = 0.3 * f.oR + 0.55 * f.oG + 0.15 * f.oB;
      const iu = Math.floor(f.u * 1.7), iv = Math.floor(f.v * 1.3);
      // keeps the mesh's grain shimmer (a texel re-picks its letter 16 times a loop) so bright walls never hold one letter
      const sh = Math.floor((f.tt * 16) / L + ihash(iu, iv, 13)) % 16;
      f.glyph = rampGlyph(RAMP.plaster, Math.min(0.9, l * 1.1), (ihash(iu, iv, 5 + sh * 31) - 0.5) * 1.6);
    };
    const wallM: Material = mat([0.86, 0.83, 0.76], RAMP.plaster, {
      wash: 0.2, dither: 0.5,
      shade: (f) => {
        // ashlar courses where they resolve, arched windows that glow warm at night
        if (f.cpm * 1.4 > 2.2 && fract(f.v / 1.4) < 0.12) f.glyph = f.uGlyph;
        if (windowGrid(f, 4.6, 6.5, 0.3, [1, 0.78, 0.45], 0.5, 0.9)) return;
        project(f, 0.95);
      },
    });
    const stoneM = mat([0.5, 0.46, 0.42], RAMP.stone, { wash: 0.12, shade: (f) => { if (fract(f.v / 1.1) < 0.14 && f.cpm > 1.6) f.glyph = f.uGlyph; project(f, 0.5); } });
    const roofM = mat([0.12, 0.2, 0.55], RAMP.tile, {
      gloss: 0.6, wash: 0.14,
      shade: (f) => {
        // gold ribs running up the spires, scale tiles between them
        const rib = fract(f.u / 1.5);
        if (rib < 0.16 && f.cpm * 1.5 > 1.4) { f.glyph = f.vGlyph; f.oR = Math.min(1, f.oR * 0.4 + 0.55 * (0.4 + f.lum)); f.oG = Math.min(1, f.oG * 0.4 + 0.42 * (0.4 + f.lum)); f.oB *= 0.4; return; }
        const on = f.lights;
        if (on > 0.05) { // a softer share of the projection, tinted blue
          showCol(f.y / 22 + (8 * f.tt) / L + 1, c3);
          const e = on * 0.18 * (0.5 + 0.5 * Math.sin(TAU * (f.y / 12 - (7 * f.tt) / L)));
          f.oR = Math.min(1, f.oR + c3[0] * e * 0.6); f.oG = Math.min(1, f.oG + c3[1] * e * 0.6); f.oB = Math.min(1, f.oB + c3[2] * e);
        }
      },
    });
    // the spires: deep blue, lit a little from within the show, with a gold rib on every third facet
    const spireM = mat([0.16, 0.27, 0.66], RAMP.tile, {
      gloss: 0.7, wash: 0.2, emit: [0.02, 0.04, 0.1],
      shade: (f) => {
        if (f.face % 3 === 0) { f.glyph = f.vGlyph; const k = 0.45 + 0.6 * f.lum + 0.25 * f.lights; f.oR = Math.min(1, 0.95 * k); f.oG = Math.min(1, 0.7 * k); f.oB = Math.min(1, 0.3 * k); f.wash = 0.3; return; }
        const on = f.lights;
        if (on > 0.05) {
          const e = on * (0.22 + 0.2 * Math.sin(TAU * (f.y / 9 - (7 * f.tt) / L)));
          f.oR = Math.min(1, f.oR + 0.12 * e); f.oG = Math.min(1, f.oG + 0.22 * e); f.oB = Math.min(1, f.oB + 0.55 * e);
          f.glyph = rampGlyph(RAMP.tile, Math.min(0.9, 0.3 * f.oR + 0.55 * f.oG + 0.15 * f.oB + 0.25), ihash(Math.floor(f.v * 1.3), f.face, 2 + (Math.floor((f.tt * 16) / L + ihash(Math.floor(f.v * 1.3), f.face, 9)) % 16) * 31) - 0.5);
        }
      },
    });
    const gold = { ...metal([0.95, 0.72, 0.3]), emit: [0.12, 0.08, 0.02], wash: 0.2 };
    const gateM = mat([0.06, 0.05, 0.08], RAMP.stone, { shade: (f) => { const g = f.lights * (0.5 + 0.5 * Math.sin(TAU * 4 * f.tt / L + f.y * 0.3)); f.oR = Math.min(1, 0.06 + 0.9 * g); f.oG = Math.min(1, 0.05 + 0.6 * g); f.oB = Math.min(1, 0.08 + 0.35 * g); f.glyph = g > 0.5 ? GL.colon : GL.dot; f.wash = 0.4; } });

    // the island plinth (rock and dressed stone) the castle stands on
    m.box(0, 0, 8, 104, 3.2, 66, stoneM);
    // lower body: broad, with the gate; upper body stepped back; side wings
    m.box(0, 3.2, 0, 56, 12.8, 30, wallM);
    m.box(0, 16, 4, 36, 10, 22, wallM);
    for (const sx of [-1, 1]) m.box(sx * 38, 3.2, 4, 18, 9, 20, wallM);
    // the gate in the front wall: an arched opening glowing at night
    for (let k = 0; k < 8; k++) {
      const a0 = (Math.PI * k) / 8, a1 = (Math.PI * (k + 1)) / 8;
      const yA = 9, r = 3.6;
      m.quad([Math.cos(a0) * r, yA + Math.sin(a0) * r, -15.15], [Math.cos(a1) * r, yA + Math.sin(a1) * r, -15.15], [Math.cos(a1) * r, 3.2, -15.15], [Math.cos(a0) * r, 3.2, -15.15], gateM);
    }
    // blue roofs over the bodies (gabled prisms), with gold cresting
    const prism = (cx: number, cz: number, w: number, d: number, y0: number, h: number) => {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, yr = y0 + h;
      m.quad([x0, y0, z0], [x1, y0, z0], [x1, yr, cz], [x0, yr, cz], roofM);
      m.quad([x1, y0, z1], [x0, y0, z1], [x0, yr, cz], [x1, yr, cz], roofM);
      m.quad([x0, y0, z1], [x0, y0, z0], [x0, yr, cz], null, roofM);
      m.quad([x1, y0, z0], [x1, y0, z1], [x1, yr, cz], null, roofM);
      m.quad([x0, yr, cz - 0.3], [x1, yr, cz - 0.3], [x1, yr + 0.6, cz], [x0, yr + 0.6, cz], gold);
    };
    prism(0, 0, 57, 31, 16, 7);
    prism(0, 4, 37, 23, 26, 8);
    for (const sx of [-1, 1]) prism(sx * 38, 4, 19, 21, 12.2, 6);
    // front gables (dormers) on the lower roof
    for (const gx of [-18, 0, 18]) {
      const y0 = 16, h = gx === 0 ? 11 : 7, w = gx === 0 ? 12 : 7, zf = -15.3;
      m.quad([gx - w / 2, y0, zf], [gx + w / 2, y0, zf], [gx, y0 + h, zf], null, wallM);
      m.quad([gx + w / 2 + 0.6, y0 - 0.4, zf - 0.4], [gx + w / 2 + 0.6, y0 - 0.4, zf + 6], [gx, y0 + h + 0.6, zf + 6], [gx, y0 + h + 0.6, zf - 0.4], roofM);
      m.quad([gx - w / 2 - 0.6, y0 - 0.4, zf + 6], [gx - w / 2 - 0.6, y0 - 0.4, zf - 0.4], [gx, y0 + h + 0.6, zf - 0.4], [gx, y0 + h + 0.6, zf + 6], roofM);
      this.spires.push([gx, y0 + h + 1.8, zf, 0]);
    }
    // a turret: round wall, gold band, concave blue spire, gold finial; corbelled when it hangs on a wall
    const ring = (k: number, out: number[]) => { const a = (TAU * k) / 12; out[0] = Math.sin(a); out[1] = Math.cos(a); };
    const turret = (x: number, z: number, y0: number, y1: number, r: number, spireH: number, corbel = false, flag = 0) => {
      if (corbel) cylinder(m, x, z, y0 - r * 1.4, y0, r * 0.25, r, 12, wallM);
      cylinder(m, x, z, y0, y1, r, r, 12, wallM);
      cylinder(m, x, z, y1 - 0.9, y1, r * 1.08, r * 1.08, 12, gold);
      const ys: number[] = [];
      for (let k = 0; k <= 7; k++) ys.push(y1 + (spireH * k) / 7);
      extrude(m, x, z, 12, ring, ys, (y) => { const q = (y - y1) / spireH; return Math.max(0.04, r * 1.2 * Math.pow(1 - q, 2.1)); }, () => 0, spireM);
      cylinder(m, x, z, y1 + spireH - 0.6, y1 + spireH + 1.6, 0.25, 0.08, 6, gold);
      sphere(m, x, y1 + spireH + 0.2, z, Math.max(0.35, r * 0.12), 8, gold);
      this.spires.push([x, y1 + spireH + 1.6, z, flag]);
    };
    // the central keep (octagonal), gold band and the tallest spire with the peony finial
    {
      const oct = (k: number, out: number[]) => { const a = (TAU * k) / 8 + TAU / 16; out[0] = Math.sin(a) * 7.5; out[1] = Math.cos(a) * 7.5; };
      extrude(m, 0, 6, 8, oct, [26, 34, 42.5], () => 1, () => 0, wallM);
      cylinder(m, 0, 6, 41.6, 42.6, 8.3, 8.3, 16, gold);
      const ys: number[] = [];
      for (let k = 0; k <= 12; k++) ys.push(42.6 + (16 * k) / 12);
      const ring16 = (k: number, out: number[]) => { const a = (TAU * k) / 16; out[0] = Math.sin(a); out[1] = Math.cos(a); };
      extrude(m, 0, 6, 16, ring16, ys, (y) => { const q = (y - 42.6) / 16; return Math.max(0.1, 8.8 * Math.pow(1 - q, 1.6)); }, () => 0, spireM);
      // gold collar and the peony: a fat gold bloom with a spike
      cylinder(m, 0, 6, 55.4, 56.3, 1.1, 1.1, 10, gold);
      sphere(m, 0, 58, 6, 1.6, 10, gold);
      cylinder(m, 0, 6, 59.3, 62.5, 0.35, 0.05, 6, gold);
      this.spires.push([0, 62.5, 6, 0]);
      // four small turrets clinging to the keep's corners
      for (const [dx, dz] of [[-6.2, -5], [6.2, -5], [-6.4, 7], [6.4, 7]]) turret(dx, 6 + dz, 36, 41, 1.5, 9, true, 0);
    }
    // front corner towers, rear towers, towers on the upper body, bartizans, wing towers
    for (const sx of [-1, 1]) {
      turret(sx * 29, -13, 3.2, 24, 5, 19, false, 1);
      turret(sx * 20, 14, 16, 30, 4.2, 17, false, 1);
      turret(sx * 17, -6.5, 26, 33, 3.4, 14, false, 1);
      turret(sx * 12.5, -15.5, 10, 18, 2, 9, true, 0);
      turret(sx * 41, 8, 3.2, 21, 3.6, 13, false, 1);
      turret(sx * 46, -4, 7, 14, 2, 7, true, 0);
      turret(sx * 8, 14, 26, 35, 2.4, 13, false, 0);
    }
    // the bridge to the gate (a separate mesh drawn turned onto the castle axis)
    this.bridge.tag = 4; this.bridge.loop = L; this.bridge.shimmer = 10;
    archBridge(this.bridge, -17, 17, 0, 0, 8, 3.4, 3, stoneM, mat([0.82, 0.78, 0.7], RAMP.marble, { wash: 0.15, twoSided: true, shade: (f) => { f.glyph = fract(f.u / 1.2) < 0.25 ? GL.pipe : GL.colon; } }));
  }

  // ---- gardens, banks, trees, lamps, carousel, boats ------------------------------------------------------------
  private buildGrounds(seed: number) {
    const g = this.ground;
    g.tag = 5; g.loop = L; g.shimmer = 10;
    const lawn = mat([0.09, 0.16, 0.09], RAMP.grass, { wash: 0.06 });
    const path = mat([0.42, 0.38, 0.33], RAMP.stone, { wash: 0.08, shade: (f) => { if (fract(f.u / 2.4) < 0.1 || fract(f.v / 2.4) < 0.1) f.glyph = GL.dot; } });
    const edge = mat([0.62, 0.58, 0.52], RAMP.marble, { wash: 0.1, shade: (f) => { f.glyph = fract(f.u / 1.6) < 0.2 ? GL.pipe : GL.eq; } });
    const y = 0.9;
    // the near garden terrace, tiled (each tile bounded on screen on its own)
    for (let x = -900; x < 900; x += 150) for (let z = -900; z < SHORE - 14; z += 150) g.quad([x, y, z], [x + 150, y, z], [x + 150, y, Math.min(SHORE - 14, z + 150)], [x, y, Math.min(SHORE - 14, z + 150)], lawn);
    // the promenade along the shore and its stone edge
    g.quad([-900, y + 0.02, SHORE - 14], [900, y + 0.02, SHORE - 14], [900, y + 0.02, SHORE], [-900, y + 0.02, SHORE], path);
    g.quad([-900, 0, SHORE], [900, 0, SHORE], [900, y, SHORE], [-900, y, SHORE], edge);
    // the side banks and the land behind the castle
    for (const sx of [-1, 1]) {
      const x0 = sx * 112, x1 = sx * 900;
      const a = Math.min(x0, x1), b = Math.max(x0, x1);
      g.quad([a, y, SHORE], [b, y, SHORE], [b, y, 900], [a, y, 900], lawn);
      g.quad(sx > 0 ? [x0, 0, SHORE] : [x0, 0, 900], sx > 0 ? [x0, 0, 900] : [x0, 0, SHORE], sx > 0 ? [x0, y, 900] : [x0, y, SHORE], sx > 0 ? [x0, y, SHORE] : [x0, y, 900], edge);
    }
    g.quad([-112, y, 48], [112, y, 48], [112, y, 900], [-112, y, 900], lawn);
    // trees: clumps along the banks, a dark grove behind the castle, a few in the near garden
    const r = rng(seed * 17 + 3);
    const fl = this.flora;
    fl.colors = { leaf: [0.1, 0.24, 0.13], leaf2: [0.16, 0.32, 0.16], trunk: [0.18, 0.13, 0.1], flower: [1, 0.6, 0.8] };
    for (let k = 0; k < 90; k++) {
      const sx = r() < 0.5 ? -1 : 1, x = sx * (122 + r() * 260), z = SHORE + 10 + r() * 240;
      fl.add(r() < 0.75 ? 'broadleaf' : 'cypress', x, y, z, 9 + r() * 9, 0, k);
    }
    for (let k = 0; k < 60; k++) fl.add(r() < 0.6 ? 'broadleaf' : 'pine', (r() - 0.5) * 520, y, 70 + r() * 260, 12 + r() * 12, 0, 200 + k);
    for (let k = 0; k < 26; k++) {
      const x = (r() - 0.5) * 900;
      if (Math.abs(x) < 70) continue;
      fl.add(r() < 0.5 ? 'cypress' : 'broadleaf', x, y, SHORE - 40 - r() * 140, 6 + r() * 6, 0, 400 + k);
    }
    // lamps along the promenade and around the island; people strolling on the promenade
    for (let x = -330; x <= 330; x += 22) this.lamps.push([x, y + 4.2, SHORE - 2]);
    for (let x = -48; x <= 48; x += 19.2) this.lamps.push([x, 6.4, -25]);
    for (let k = 0; k < 18; k++) this.people.push([(r() - 0.5) * 400, SHORE - 4 - r() * 8, r(), 0.4 + r() * 0.5]);
    // the Fantasia Carousel on the west bank: round platform, striped canopy, a finial
    const cz = this.carousel;
    cz.tag = 4; cz.loop = L; cz.shimmer = 10;
    const stripe = mat([0.85, 0.8, 0.7], RAMP.plaster, { wash: 0.2, shade: (f) => { const s = Math.floor(f.u / 1.6) & 1; if (s) { f.oR *= 0.95; f.oG *= 0.55; f.oB *= 0.85; } if (f.lights > 0.1) { f.oR = Math.min(1, f.oR + 0.35 * f.lights); f.oG = Math.min(1, f.oG + 0.25 * f.lights); f.oB = Math.min(1, f.oB + 0.15 * f.lights); } } });
    const base = mat([0.7, 0.55, 0.3], RAMP.marble, { emit: [0.08, 0.05, 0.02] });
    cylinder(cz, 0, 0, 0, 1.2, 9, 9, 16, base, base);
    cylinder(cz, 0, 0, 1.2, 5.6, 2, 2, 10, mat([0.75, 0.6, 0.35], RAMP.metal, { gloss: 0.5 }));
    cylinder(cz, 0, 0, 5.6, 6.4, 9.6, 9.6, 16, base);
    cylinder(cz, 0, 0, 6.4, 10.5, 9.8, 1, 16, stripe);
    cylinder(cz, 0, 0, 10.5, 12.5, 0.6, 0.1, 6, { ...metal([0.95, 0.72, 0.3]), emit: [0.15, 0.1, 0.02] });
    // the boats of the grotto voyage: small open boats with a gold rail and a lantern
    const b = this.boat;
    b.tag = 7; b.loop = L;
    const hull = mat([0.82, 0.8, 0.74], RAMP.plaster, { wash: 0.14 });
    const rail = mat([0.9, 0.7, 0.32], RAMP.metal, { gloss: 0.6, shade: (f) => { f.glyph = f.uGlyph; } });
    b.box(0, 0, 0, 2.4, 0.8, 6.5, hull);
    b.box(0, 0.8, 0, 2.5, 0.18, 6.6, rail, 0, null);
  }

  // ---- fireworks: a programme of shells over the loop and a barrage at the finale --------------------------------
  private buildShells(seed: number, spread: number) {
    const r = rng(seed * 101 + 9);
    const add = (t0: number, type: number) => {
      const c1 = Math.floor(r() * 4), c2 = r() < 0.5 ? c1 : Math.floor(r() * 4);
      this.shells.push({ t0, x: (r() - 0.5) * 150 * spread, y: 78 + r() * 40, z: 40 + r() * 60, R: type === 1 ? 26 + r() * 10 : 18 + r() * 14, type, c1, c2, n: type === 1 ? 46 : 54 });
    };
    // dusk and early night: sparse; night: regular; the finale: a dense barrage over ~7 s
    for (let k = 0; k < 26; k++) add(L * (0.06 + 0.56 * (k + r() * 0.7) / 26), Math.floor(r() * 3));
    for (let k = 0; k < 16; k++) add(L * (FINALE + 0.075 * (k + r()) / 16), k % 4 === 3 ? 1 : Math.floor(r() * 3));
    for (let k = 0; k < 12; k++) add(L * (0.75 + 0.3 * (k + r() * 0.6) / 12), Math.floor(r() * 3));
  }

  /** Spark position of a shell at time a after its burst (direction index k). */
  private spark(sh: Shell, k: number, a: number, out: number[]) {
    const th = ihash(k, sh.t0 * 100, 1) * TAU, ph = Math.acos(2 * ihash(k, sh.t0 * 100, 2) - 1);
    let dx = Math.sin(ph) * Math.cos(th), dy = Math.cos(ph), dz = Math.sin(ph) * Math.sin(th);
    if (sh.type === 2) { const q = (TAU * k) / sh.n; dx = Math.cos(q); dy = Math.sin(q) * 0.85; dz = Math.sin(q) * 0.35; } // a ring, tilted towards us
    const drag = sh.type === 1 ? 1.3 : 2;
    const reach = sh.R * (1 - Math.exp(-a * drag));
    const g = sh.type === 1 ? 3 : 1.6;
    out[0] = sh.x + dx * reach; out[1] = sh.y + dy * reach - (g * a * a) / (1 + 0.8 * a); out[2] = sh.z + dz * reach;
  }

  private fireworks(cv: Canvas, cam: Camera, tt: number, glowPass: boolean) {
    const P = [0, 0, 0], Q = [0, 0, 0], col = this.c3;
    for (const sh of this.shells) {
      let age = tt - sh.t0; if (age < 0) age += L;
      const rise = 1.3, dur = sh.type === 1 ? 6.2 : 4.6;
      if (age > rise + dur) continue;
      if (age < rise) { // the shell climbing with a spark trail
        if (glowPass) continue;
        const q = age / rise, yy = sh.y * (1 - (1 - q) * (1 - q));
        glowPoint(cv, cam, sh.x, yy, sh.z, GL.dot, 1, 0.8, 0.5, 0, 0);
        stroke(cv, cam, sh.x, Math.max(0, yy - 8), sh.z, sh.x, yy - 1, sh.z, 0.5, 0.35, 0.2);
        continue;
      }
      const a = age - rise;
      const fade = clamp01(1 - a / dur);
      const c1 = SHOW[sh.c1], c2 = SHOW[sh.c2];
      if (glowPass) {
        if (!cam.project(sh.x, sh.y, sh.z)) continue;
        const fl = Math.exp(-a * 2.2);
        cv.washGlow(cam.sx, cam.sy, sh.R * cam.ppm * 2.2, c1[0] * 0.2 * fl + 0.03 * fade, c1[1] * 0.2 * fl + 0.02 * fade, c1[2] * 0.2 * fl + 0.03 * fade);
      }
      const n = sh.n;
      for (let k = 0; k < n; k++) {
        const tw = ihash(k, Math.floor(age * 14) % 1000, sh.c1 + 7) < (a > 1.6 ? 0.55 : 0.9) ? 1 : 0.35;
        const mixk = k & 1 ? 1 : 0;
        col[0] = mixk ? c2[0] : c1[0]; col[1] = mixk ? c2[1] : c1[1]; col[2] = mixk ? c2[2] : c1[2];
        if (sh.type === 1) { col[0] = 1; col[1] = 0.72 + 0.1 * mixk; col[2] = 0.32; }
        const hot = Math.max(0, 1 - a * 1.5); // white-hot at the burst
        const kk = fade * tw * (sh.type === 1 ? 1.1 : 1.25);
        const R = (col[0] + (1 - col[0]) * hot) * kk, G = (col[1] + (1 - col[1]) * hot) * kk, B = (col[2] + (1 - col[2]) * hot) * kk;
        this.spark(sh, k, a, P);
        if (glowPass) {
          if (fade > 0.2 && cam.project(P[0], P[1], P[2])) cv.washGlow(cam.sx, cam.sy, 1.3, R * 0.12, G * 0.12, B * 0.12);
          continue;
        }
        glowPoint(cv, cam, P[0], P[1], P[2], a < 1 ? GL.star : a < 2.4 ? GL.plus : GL.dot, R, G, B, 0, 0);
        // the trail: where this spark was a moment ago (willows trail long and drip)
        const back = sh.type === 1 ? 0.55 : 0.4;
        if (a > 0.1 && a < dur - 0.5) {
          this.spark(sh, k, Math.max(0, a - back), Q);
          stroke(cv, cam, Q[0], Q[1], Q[2], P[0], P[1] + 0.3, P[2], R * 0.4, G * 0.4, B * 0.4);
        }
      }
    }
  }

  /** Fountains on the lake: a row of jets that rise and fall with the show, coloured by the underwater lights. */
  private fountains(cv: Canvas, cam: Camera, tt: number, on: number) {
    const p = tt / L, col = this.c3;
    const fin = smooth(0.05, 0, Math.abs(p - FINALE - 0.035));
    const nj = 11;
    for (let j = 0; j < nj; j++) {
      const q = (j - (nj - 1) / 2) / ((nj - 1) / 2);
      const x0 = q * 44, z0 = -64 - 8 * q * q;
      // jet height: a wave running along the row, all at full height at the finale
      const h = 4 + 10 * (0.5 + 0.5 * Math.sin(TAU * (6 * p - q * 0.8))) * (0.5 + 0.5 * Math.sin(TAU * 2 * p + j)) + 22 * fin;
      if (h < 2) continue;
      const lean = 0.25 * Math.sin(TAU * (3 * p) + q * 2) * h;
      showCol(j * 0.3 + 8 * p, col);
      const k = 0.35 + 0.65 * on;
      const R = (0.75 + (col[0] - 0.75) * on) * k, G = (0.82 + (col[1] - 0.82) * on) * k, B = (0.9 + (col[2] - 0.9) * on) * k;
      // the solid column: a parabola of strokes up and over (its letters follow the water's direction)
      const seg = 7;
      for (let i = 0; i < seg * 2; i++) {
        const u0 = i / (seg * 2), u1 = (i + 1) / (seg * 2);
        if (u0 > 0.62) break; // the falling side breaks into spray
        const w = 0.9 + 0.1 * Math.sin((TAU * 31 * tt) / L + i + j);
        stroke(cv, cam, x0 + lean * u0, h * 4 * u0 * (1 - u0) + 0.2, z0, x0 + lean * u1, h * 4 * u1 * (1 - u1) + 0.2, z0, R * w * 1.1, G * w * 1.1, B * w * 1.1);
      }
      const np = 30;
      for (let i = 0; i < np; i++) {
        const u = fract((17 * tt) / L + i / np + ihash(j, i) * 0.05);
        const y = h * 4 * u * (1 - u) * 1.02, x = x0 + lean * u + (ihash(i, j, 3) - 0.5) * (0.6 + u * 3);
        const g = u < 0.35 ? GL.pipe : u < 0.7 ? GL.colon : GL.quote;
        const b = u < 0.5 ? 1 : 1.4 - u * 0.8;
        glowPoint(cv, cam, x, y + 0.2, z0, g, R * b, G * b, B * b, 0, 0);
      }
      if (cam.project(x0, h * 0.5, z0)) cv.washGlow(cam.sx, cam.sy, Math.max(1.2, h * cam.ppm * 0.6), R * 0.1, G * 0.1, B * 0.1);
    }
  }

  private boatAt(tt: number, k: number, out: number[]) {
    const a = TAU * (tt / L + k / 3);
    out[0] = 86 * Math.sin(a); out[1] = -112 + 26 * Math.cos(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const nr = this.near;
    // aim: wanders across the facade and rises to the spires and back (crane look)
    cam.lookAt(this.p[0], this.p[1], this.p[2], 22 * nr * sway(tt, L, 1, 3, 0.4), 27 + 9 * sway(tt, L, 2, 3, 1.2), 8);
    const on = s.lights;
    const lights = this.lights;
    lights.clear();
    // floodlights at the water's edge wash the facade from below; fireworks flash colour onto it
    lights.add(-30, 3, -42, 0.9 * on, 0.75 * on, 0.85 * on, 90);
    lights.add(30, 3, -42, 0.85 * on, 0.75 * on, 0.9 * on, 90);
    lights.add(0, 2, -24, 0.7 * on, 0.55 * on, 0.4 * on, 50);
    for (const sh of this.shells) {
      let a = tt - sh.t0; if (a < 0) a += L;
      a -= 1.3;
      if (a < 0 || a > 1.6) continue;
      const fl = Math.exp(-a * 2.4) * 1.3, c = SHOW[sh.c1];
      lights.add(sh.x, sh.y, sh.z, c[0] * fl, c[1] * fl, c[2] * fl, 260);
    }
    this.castle.draw(cv, cam, s, tt, lights);
    this.bridge.draw(cv, cam, s, tt, lights, 0, 0, -38, Math.PI / 2);
    this.ground.draw(cv, cam, s, tt, lights);
    // the carousel turning: bulbs around its rim (the canopy itself drawn with lit stripes)
    const cx = -150, czz = -60;
    this.carousel.draw(cv, cam, s, tt, lights, cx, 0.9, czz, 0);
    for (let k = 0; k < 16; k++) {
      const a = (TAU * k) / 16 + (TAU * 5 * tt) / L;
      const bl = on * (0.6 + 0.4 * Math.sin((TAU * 23 * tt) / L + k * 1.3));
      glowPoint(cv, cam, cx + Math.sin(a) * 9.7, 7.3, czz + Math.cos(a) * 9.7, GL.dot, 1 * bl + 0.1, 0.8 * bl + 0.08, 0.5 * bl + 0.05, bl > 0.4 ? 1.2 : 0, 0.4);
    }
    // lamps (globes on posts), people on the promenade
    for (let k = 0; k < this.lamps.length; k++) {
      const q = this.lamps[k];
      stroke(cv, cam, q[0], q[1] - 0.6, q[2], q[0], q[1] - 4, q[2], 0.12, 0.12, 0.14);
      const b = 0.15 + 0.85 * on;
      glowPoint(cv, cam, q[0], q[1], q[2], b > 0.5 ? GL.o : GL.dot, b, 0.9 * b, 0.72 * b, b > 0.4 ? 2.2 : 0, 0.45);
    }
    for (let k = 0; k < this.people.length; k++) {
      const q = this.people[k];
      // strolling slowly along the promenade, a whole number of laps of a short beat per loop
      const x = q[0] + 14 * Math.sin((TAU * (1 + (k % 2)) * tt) / L + q[2] * 6);
      figure(cv, cam, s, x, 0.92, q[1], 1.65, [0.1 + 0.06 * q[3], 0.09, 0.12], fract((9 * tt) / L + q[2]));
    }
    // boats with lanterns and wakes
    this.rings.n = 0;
    const tmp = this.tmp;
    for (let k = 0; k < 3; k++) {
      this.boatAt(tt, k, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boatAt(tt + 0.3, k, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      this.boat.draw(cv, cam, s, tt, lights, bx, 0, bz, yaw, k);
      for (let p2 = 0; p2 < 3; p2++) figure(cv, cam, s, bx + Math.sin(yaw) * (p2 - 1) * 1.6, 0.6, bz + Math.cos(yaw) * (p2 - 1) * 1.6, 1.1, [0.12, 0.1, 0.12]);
      const lb = 0.2 + 0.8 * on;
      glowPoint(cv, cam, bx + Math.sin(yaw) * 3, 2.2, bz + Math.cos(yaw) * 3, GL.o, lb, 0.75 * lb, 0.4 * lb, 1.5, 0.5);
      wake(this.rings, (u, out) => this.boatAt(u, k, out), tt, 5, 2, 0.7);
    }
    this.flora.draw(cv, cam, s, tt, L, 1200, 0.9);
    this.fountains(cv, cam, tt, on);
    // fireworks first as letters, so the lake mirrors them; their glow goes on after the sky
    this.fireworks(cv, cam, tt, false);
    // pennants on the spires (wave in the wind)
    for (let k = 0; k < this.spires.length; k++) {
      const q = this.spires[k];
      if (!q[3]) continue;
      const w = Math.sin((TAU * 11 * tt) / L + k * 1.7);
      stroke(cv, cam, q[0], q[1], q[2], q[0], q[1] + 3, q[2], 0.6, 0.5, 0.3);
      stroke(cv, cam, q[0], q[1] + 3, q[2], q[0] + 2.6, q[1] + 2.5 + 0.4 * w, q[2] + 0.5 * w, 0.9, 0.85, 0.75);
      stroke(cv, cam, q[0], q[1] + 2.1, q[2], q[0] + 2.6, q[1] + 2.5 + 0.4 * w, q[2] + 0.5 * w, 0.7, 0.25, 0.4);
    }
    const fog = { density: 0.8, height: 160, mist: 0.35, mistLo: 0, mistHi: 6, mistScale: 60, mistDrift: 1 };
    atmosphere(cv, cam, s, tt, L, fog, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // gulls at dusk circle over the spires
    const dusk = clamp01(1 - (tt / L) / 0.25) + clamp01((tt / L - 0.9) / 0.1);
    if (dusk > 0.05) { const a = (TAU * 2 * tt) / L; flockLoop(cv, cam, tt, L, this.wide ? 12 : 8, 60 * Math.sin(a), 75 + 8 * Math.sin(a * 2), 20 + 40 * Math.cos(a), 22, [0.25 * dusk, 0.2 * dusk, 0.28 * dusk], 4); }
    this.fireworks(cv, cam, tt, true);
    atmosphere(cv, cam, s, tt, L, fog);
    cv.outline([0.1 + 0.18 * s.rim[0], 0.1 + 0.15 * s.rim[1], 0.16 + 0.2 * s.rim[2]], 1, 1.15, 4, [5, 6, 7]);
    // glows stack up where many small lights crowd a small grid: keep the wash in the display's range
    const w = cv.wash;
    for (let i = 0; i < w.length; i++) if (w[i] > 1.2) w[i] = 1.2;
  }
}

export const scene: SceneDef = { id: 'china-shanghai-disneyland', name: 'Shanghai Disneyland', create: (o: SceneOptions) => new ShanghaiDisneyland(o) };
