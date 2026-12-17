// Four original flying dragons chase a flaming pearl through the same continuous sky.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../scene.js';
import { clearGrid } from '../scene.js';
import { FLYING_DRAGONS } from '../../shared/dragons.js';
import { Dragon } from './model.js';
import { Flight } from './flight.js';
import { LOOP, STYLES, type Element } from './common.js';
import { Sky } from './sky.js';
import { CH, CW } from './raster.js';
import { TagRaster } from './tagraster.js';

const PAINT: PaintStyle = { near: 0.58, far: 0.42, rays: 0.04, nearRadius: 0.76, farRadius: 3.1, rayLength: 6 };

class DragonScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  readonly r: TagRaster;
  get cv() { return this.r; }
  private readonly dragon: Dragon;
  private readonly sky: Sky;

  constructor(o: SceneOptions, element: Element) {
    const aspect = (o.cols * CW) / (o.rows * CH);
    const height = Math.max(100, 86 / aspect), width = height * aspect;
    this.r = new TagRaster(o.cols, o.rows, width, height);
    this.dragon = new Dragon(new Flight(width, height, STYLES[element]), o.cols * o.rows);
    this.sky = new Sky(o.cols, o.rows, o.seed, o.settings);
  }

  render(t: number, g: Grid) {
    const time = ((t % LOOP) + LOOP) % LOOP;
    clearGrid(g);
    this.r.begin(g);
    this.dragon.flight.at(time);
    this.sky.draw(this.r, this.dragon.flight, time);
    this.dragon.draw(this.r, time);
  }
}

export const dragons = FLYING_DRAGONS.map(({ id, label, element }) => ({
  id, name: label, create: (o: SceneOptions) => new DragonScene(o, element),
} satisfies SceneDef));
export const scene = dragons[0];
