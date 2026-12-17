// Original scene for this project (not derived from any other work).
//
// Four-leaf clover: a lucky clover sways on its stalk in a dark meadow at night. Grass and three-leaf
// clovers bend in travelling wind waves, seeds and pollen drift by, fireflies blink, dew twinkles on the
// leaves and now and then a golden glint runs along the rims of the four leaflets. On a wide canvas the
// meadow goes on, with rare lucky clovers further out.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CW, CH } from '../../dragon/raster.js';
import { mulberry32, clamp } from '../../kit/math.js';
import { Clover } from './hero.js';
import { Meadow } from './meadow.js';
import { Sky } from './sky.js';
import { LOOP, W } from './wind.js';

const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.04, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const VIEW_H = 4;
const GROUND = -2.1;

class CloverScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster();
  private hero: Clover;
  private meadow: Meadow;
  private sky: Sky;
  private cellWorld: number;
  private baseScale: number;
  private pan: number; // camera pan amplitude: at least a few columns on any grid
  private panY: number;
  private heroX: number; private heroTop: number;

  constructor(o: SceneOptions) {
    const aspect = (o.cols * CW) / (o.rows * CH);
    const viewW = VIEW_H * aspect;
    this.cellWorld = VIEW_H / o.rows;
    this.baseScale = (o.rows * CH) / VIEW_H;
    this.pan = Math.max(0.15, 5 * this.cellWorld * (CW / CH));
    this.panY = Math.max(0.05, 2 * this.cellWorld);
    const rnd = mulberry32(o.seed ^ 0xc10e4);
    // the hero keeps its size relative to the height, but shrinks to fit a narrow canvas
    const fit = clamp((viewW * 0.95) / 4.1, 0.42, 1);
    const heroX = (rnd() - 0.5) * Math.min(0.2, viewW * 0.04);
    const height = 2.35 * (0.8 + 0.2 * fit);
    this.heroX = heroX; this.heroTop = GROUND + height;
    this.hero = new Clover({ x: heroX, z: 0, ground: GROUND, height, leaf: 1.55 * fit, leaves: 4, seed: o.seed * 7 + 3, hero: true, detail: 2 });
    this.sky = new Sky(viewW, o.seed);
    // rare lucky cousins further out on wide canvases
    const lucky: number[] = [];
    if (viewW > 9) {
      const n = Math.floor((viewW - 3) / 4.5);
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1;
        const k = Math.floor(i / 2) + 1;
        lucky.push(side * (k * viewW / (n + 1.5)) * (0.9 + 0.2 * rnd()));
      }
    }
    this.meadow = new Meadow({ viewW, viewH: VIEW_H, ground: GROUND, seed: o.seed, heroX, luckyXs: lucky });
  }

  render(t: number, g: Grid) {
    clearGrid(g);
    const tt = ((t % LOOP) + LOOP) % LOOP;
    // slow camera drift: pan, a little parallax yaw, breathing zoom
    const zoom = 1 + 0.025 * Math.sin(2 * W * tt + 0.7);
    const yaw = 0.03 * Math.sin(W * tt + 0.4) + 0.01 * Math.sin(3 * W * tt + 1.1);
    const pitch = 0.05 + 0.015 * Math.sin(2 * W * tt + 2.0);
    const camX = this.pan * (Math.sin(W * tt + 2.2) + 0.33 * Math.sin(3 * W * tt + 0.5) + 0.2 * Math.sin(5 * W * tt));
    const camY = this.panY * (Math.sin(2 * W * tt + 0.3) + 0.3 * Math.sin(5 * W * tt + 1.3));
    const r = this.r;
    r.begin(g, this.baseScale * zoom, yaw, pitch, 0);
    const m = this.meadow;
    // where the crown is (roughly) this frame, so a firefly near it can light the leaves
    r.project(this.heroX, this.heroTop, 0, camX, camY, 0);
    m.drawFlies(r, tt, camX, camY, r.out[0], r.out[1]);
    this.hero.warmX = m.glowX; this.hero.warmY = m.glowY; this.hero.warmK = m.glowK;
    this.hero.draw(r, tt, camX, camY, this.cellWorld);
    this.sky.draw(r, tt, camX, camY);
    m.draw(r, tt, camX, camY, this.cellWorld);
  }
}

export const scene: SceneDef = { id: 'clover', name: 'Four-leaf clover', create: (o) => new CloverScene(o) };
