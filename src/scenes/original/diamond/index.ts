// Original scene for this project (not derived from any other work).
//
// Diamond: a large round brilliant turns and tumbles slowly in the dark. Its facets catch a studio of
// lights: white speculars, inner returns that flash on and off, rainbow fire where the colours split.
// The brightest glints throw lens-flare rays and now and then burst into sparkles. Small coloured gems
// orbit it, dust motes drift through the light, and on a wide canvas a procession of gems of other cuts
// drifts across the width behind it.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CW, CH } from '../../dragon/raster.js';
import { TAU, mulberry32 } from '../../kit/math.js';
import { brilliant, emerald, princess, hexagon, type GemModel } from './geom.js';
import { GemInst, GemPainter, Glints } from './gem.js';
import { Flare, LOOP, W } from './flare.js';

const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.14, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const VIEW_H = 4;
const CAM_D = 7;
const TILE = 6; // world units of the procession's wrap tile at depth 0

const DIAMOND_IOR = [2.33, 2.42, 2.53]; // dispersion exaggerated so the fire reads in letters
const STONES: { tint: number[]; ior: number[] }[] = [
  { tint: [0.3, 0.5, 1.0], ior: [1.74, 1.77, 1.8] }, // sapphire
  { tint: [1.0, 0.22, 0.32], ior: [1.74, 1.77, 1.8] }, // ruby
  { tint: [0.25, 1.0, 0.5], ior: [1.55, 1.58, 1.61] }, // emerald
  { tint: [0.78, 0.42, 1.0], ior: [1.52, 1.55, 1.58] }, // amethyst
  { tint: [1.0, 0.78, 0.3], ior: [1.52, 1.55, 1.58] }, // citrine
  { tint: [0.95, 0.98, 1.0], ior: DIAMOND_IOR }, // another diamond
];

interface Mover { gem: GemInst; a: Float64Array } // per-instance motion parameters

class DiamondScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster();
  private painter = new GemPainter();
  private glints = new Glints();
  private hero: GemInst;
  private orbit: Mover[] = [];
  private parade: Mover[] = [];
  private flare: Flare;
  private baseScale: number;
  private tiles: number;
  private narrow = 0;
  private pan: number;

  constructor(o: SceneOptions) {
    const aspect = (o.cols * CW) / (o.rows * CH);
    const viewW = VIEW_H * aspect;
    this.baseScale = (o.rows * CH) / VIEW_H;
    const cellWorld = VIEW_H / o.rows;
    this.pan = Math.max(0.12, 4 * cellWorld * (CW / CH));
    const rnd = mulberry32(o.seed ^ 0xd1a);
    const models: GemModel[] = [brilliant(), brilliant(1, 0.7, 'oval'), emerald(), princess(), hexagon()];
    // the hero: as large as the height allows, narrower canvases shrink it to fit
    // a narrow canvas shows the stone tipped further towards the viewer (taller on screen), and lets it
    // reach a little past the sides
    this.narrow = Math.max(0, Math.min(1, (3.6 - viewW) / 1.4));
    const R = Math.min(1.86, viewW * 0.66);
    this.hero = new GemInst(models[0], DIAMOND_IOR, [0.95, 0.98, 1.0]);
    this.hero.scale = R;
    // seen more from above on a narrow canvas, the table is large: fill its dark facets faintly
    this.hero.minTone = 0.14 * this.narrow;
    // orbiting stones
    const nOrb = viewW < 3.2 ? 3 : 4;
    for (let i = 0; i < nOrb; i++) {
      const st = STONES[i % 5];
      const gem = new GemInst(models[[0, 3, 1, 2][i]], st.ior, st.tint);
      for (let c = 0; c < 3; c++) gem.body[c] = 0.16 * st.tint[c];
      gem.minTone = 0.22;
      gem.scale = 0.15 + 0.05 * rnd();
      gem.detail = 1;
      const a = new Float64Array(8);
      a[0] = (i / nOrb) * TAU + rnd() * 0.4; // phase
      a[1] = i % 2 ? 1 : 1; // turns per loop
      a[2] = Math.max(R + 0.45, Math.min(viewW * 0.44, 2.15 + 0.25 * i)); // radius x: clear of the hero
      a[3] = R + 0.45 + 0.2 * i; // radius z: passes in front and behind, clear of the hero
      a[4] = (rnd() - 0.5) * 1.6; // height
      a[5] = (0.95 + 0.1 * rnd()) * (R * 0.85 + 0.3); // tilt of the ring: clears the hero above and below
      a[6] = 2 + Math.floor(rnd() * 3); // spin turns per loop
      a[7] = rnd() * TAU;
      this.orbit.push({ gem, a });
    }
    // the procession behind (a few far stones on any canvas, a whole field on a wide one)
    this.tiles = Math.max(1, Math.ceil((viewW * 1.9 + 2) / TILE));
    const nPar = Math.round(this.tiles * (viewW > 9 ? 5 : 3));
    for (let i = 0; i < nPar; i++) {
      const st = STONES[Math.floor(rnd() * STONES.length)];
      const gem = new GemInst(models[Math.floor(rnd() * models.length)], st.ior, st.tint);
      for (let c = 0; c < 3; c++) gem.body[c] = (st.ior !== DIAMOND_IOR ? 0.2 : 0.08) * st.tint[c];
      gem.minTone = 0.24;
      gem.scale = 0.3 + rnd() * 0.32;
      gem.detail = 1;
      gem.bright = 0.75 + rnd() * 0.25;
      const a = new Float64Array(9);
      a[0] = rnd(); // place in its tile
      a[1] = 2 + rnd() * 3.5; // depth
      a[2] = (rnd() - 0.5) * 3.2; // height
      a[3] = 1 + Math.floor(rnd() * 2); // spin turns per loop
      a[4] = rnd() * TAU; a[5] = 0.3 + rnd() * 0.9; a[6] = rnd() * TAU; a[7] = gem.scale; a[8] = gem.bright;
      this.parade.push({ gem, a });
    }
    this.flare = new Flare(o.rows, viewW, o.seed, this.hero, (t, gem) => this.heroPose(t, gem));
  }

  /** The hero's pose at time t: a slow turn, a tumble that shows the crown and now and then the pavilion. */
  heroPose(t: number, gem: GemInst) {
    const spin = (TAU * t) / LOOP + 0.25 * Math.sin(2 * W * t + 0.4);
    const tilt = 0.24 + 0.72 * this.narrow + (0.22 - 0.13 * this.narrow) * Math.sin(W * t + 0.5) + 0.08 * Math.sin(3 * W * t + 1.0);
    const roll = 0.13 * Math.sin(2 * W * t + 2.1) + 0.05 * Math.sin(5 * W * t);
    gem.orient(spin, tilt, roll);
    // it floats: a slow bob that never rests long, so its horizontal edges keep moving over the rows
    gem.px = 0; gem.py = 0.13 * Math.sin(2 * W * t + 1.3) + 0.06 * Math.sin(5 * W * t) + 0.03 * Math.sin(7 * W * t + 0.4); gem.pz = 0;
  }

  render(t: number, g: Grid) {
    clearGrid(g);
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const r = this.r;
    const zoom = 1 + 0.03 * Math.sin(2 * W * tt + 0.9);
    r.begin(g, this.baseScale * zoom, 0, 0, 0);
    const p = this.painter;
    p.camX = this.pan * (Math.sin(W * tt + 0.3) + 0.3 * Math.sin(3 * W * tt + 2.0));
    p.camY = this.pan * 0.5 * (Math.sin(3 * W * tt + 1.1) + 0.4 * Math.sin(W * tt));
    p.beginFrame(g.cols, g.rows);
    this.glints.clear();
    // hero first (nearest), then the orbiting stones, then the procession behind
    this.heroPose(tt, this.hero);
    p.draw(r, this.hero, 1, this.glints);
    for (let i = 0; i < this.orbit.length; i++) {
      const { gem, a } = this.orbit[i];
      const th = a[0] + (TAU * a[1] * tt) / LOOP;
      gem.px = a[2] * Math.cos(th);
      gem.pz = a[3] * Math.sin(th);
      // a tilted ring: below the hero while in front of it, above it while behind, so a passing stone
      // never covers the hero's face
      gem.py = a[4] * 0.25 + a[5] * Math.sin(th) + 0.08 * Math.sin(3 * W * tt + a[7]);
      gem.orient((TAU * a[6] * tt) / LOOP + a[7], 0.6 + 0.4 * Math.sin(W * tt + a[7]), 0.3 * Math.sin(2 * W * tt + a[0]));
      p.draw(r, gem, 2 + i, this.glints);
    }
    const tiles = this.tiles;
    for (let i = 0; i < this.parade.length; i++) {
      const { gem, a } = this.parade[i];
      const z = a[1], sc = (CAM_D + z) / CAM_D;
      // each stone crosses its own tile once a loop, so the speed is the same on every canvas; it
      // shrinks away where it wraps and grows back at the start of its tile
      let u = a[0] + tt / LOOP;
      u -= Math.floor(u);
      const f = Math.min(1, u / 0.07, (1 - u) / 0.07);
      if (f < 0.05) continue;
      const fe = f * f * (3 - 2 * f);
      gem.scale = a[7] * fe; gem.bright = a[8] * fe;
      gem.px = (((i % tiles) + u) / tiles - 0.5) * tiles * TILE * sc;
      gem.pz = z;
      gem.py = a[2] * sc * 0.55 + 0.1 * Math.sin(2 * W * tt + a[6]);
      gem.orient((TAU * a[3] * tt) / LOOP + a[4], a[5] + 0.3 * Math.sin(W * tt + a[6]), 0.2 * Math.sin(2 * W * tt + a[4]));
      p.draw(r, gem, 10 + i, this.glints);
    }
    this.flare.draw(r, tt, this.glints, p);
  }
}

export const scene: SceneDef = { id: 'diamond', name: 'Diamond', create: (o) => new DiamondScene(o) };
