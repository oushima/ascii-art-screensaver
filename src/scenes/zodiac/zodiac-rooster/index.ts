// Original scene for this project (not derived from any other work).
// Rooster of Metal: a proud rooster of polished silver, white gold and steel-blue blades struts on a
// plain of steel plates under a cold dawn, the sun a polished disc throwing turning blades of light.
// Once a loop it stops, beats its wings and throws its head back to crow: a shock ring of light and a
// burst of metal feathers. Wide canvases show a few more birds at depth.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { clamp, mulberry32 } from '../../kit/math.js';
import { LOOP, W } from './common.js';
import { Cam } from './cam.js';
import { Timeline, crowW } from './timeline.js';
import { Rooster } from './rooster.js';
import { World } from './world.js';

const PAINT: PaintStyle = { near: 0.62, far: 0.52, rays: 0.12, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const CAM_D = 7;

class RoosterScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster(true);
  get cv() { return this.r; }
  private cam = new Cam();
  private hero: Rooster;
  private flock: Rooster[] = [];
  private world: World;
  private tl: Timeline;
  private V: number;
  private follow: number;

  constructor(o: SceneOptions) {
    const cols = o.cols, rows = o.rows;
    const aspect = (cols * CW) / (rows * CH);
    // narrow screens fit the bird's length (beak to tail) to the width
    this.V = Math.max(1.55, 1.42 / aspect);
    const viewW = this.V * aspect;
    const cellWorld = this.V / rows;
    this.tl = new Timeline(Math.max(1.25, viewW * 0.36));
    // the camera follows the bird closely on narrow screens, loosely on wide ones
    this.follow = clamp(1 - (viewW - 1.8) / 5, 0.15, 0.97);
    this.hero = new Rooster({ cellWorld, size: 1, dim: 1, dt: 0, events: true, z0: 0, xOff: 0, tl: this.tl });
    if (cols >= 300) {
      const rnd = mulberry32((o.seed | 0) ^ 0xc0c);
      const n = cols >= 420 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const z0 = 2.2 + i * 1.6 + rnd() * 0.6;
        this.flock.push(new Rooster({
          cellWorld: cellWorld * (CAM_D + z0) / CAM_D, size: 0.7 + 0.15 * rnd(), dim: 0.55 - 0.08 * i, dt: 9 + 13 * i + rnd() * 4,
          events: false, z0, xOff: (i - (n - 1) / 2) * viewW * 0.45, tl: this.tl,
        }));
      }
    }
    this.world = new World(cols, rows, o.seed | 0);
  }

  render(t: number, g: Grid) {
    clearGrid(g);
    const r = this.r, cam = this.cam;
    const cw = crowW(t);
    const zoom = 1 + 0.05 * cw + 0.025 * Math.sin(2 * W * t + 0.4);
    const V = this.V * zoom;
    const scale = (g.rows * CH) / V;
    const yaw = 0.06 * Math.sin(W * t + 0.5) + 0.02 * Math.sin(3 * W * t);
    // horizon about 40% from the bottom, ground 9% above the bottom edge
    const pitch = Math.atan((0.12 * V) / CAM_D);
    const cp = Math.cos(pitch);
    const cy = (0.41 * V) / cp + 0.04 * V * cw;
    // frame the middle of the bird (its tail reaches back), not just its feet
    const cx = this.follow * (this.tl.posX(t) - 0.08 * Math.cos(this.tl.heading(t))) + 0.02;
    r.camD = CAM_D;
    r.begin(g, scale, yaw, pitch, 0);
    cam.set(scale, CAM_D, yaw, pitch, cx, cy, 0, r.midX, r.midY);
    for (let i = 0; i < this.flock.length; i++) this.flock[i].draw(r, cam, t);
    r.curTag = 1;
    this.hero.draw(r, cam, t);
    r.curTag = 0;
    this.world.crow(r, cam, t, this.hero.head, this.hero.bodyW, 1);
    this.world.particles(r, t);
    this.world.draw(r, cam, t);
  }
}

export const scene = { id: 'zodiac-rooster', name: 'Rooster of Metal', create: (o: SceneOptions) => new RoosterScene(o) } satisfies SceneDef;
