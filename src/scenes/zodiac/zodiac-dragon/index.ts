// Original scene for this project (not derived from any other work).
// Dragon of Earth: a stocky golden-brown earth dragon with stone-plate scales, crystal spines,
// branching antlers and a mane of grass and roots walks a winding path between boulders and
// crystal clusters, under layered mountains and slanting amber light full of dust. Once per loop it
// rears up and slams the ground: a ring of earth heaves up and runs outwards, rock shards fly and
// fall back, and dust rolls out. Wide canvases widen its circuit and add smaller dragons far behind.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { clamp } from '../../kit/math.js';
import { LOOP, W, fold } from './common.js';
import { EarthDragon } from './dragon.js';
import { World, type CamState } from './world.js';

const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const CAM_D = 7;
const GY = -1.25;
const T_SLAM = 44;

class EarthDragonScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster(true);
  get cv() { return this.r; }
  private hero: EarthDragon;
  private extras: EarthDragon[] = [];
  private world: World;
  private cam: CamState = { yaw: 0, pitch: 0, scale: 1, camD: CAM_D, x: 0, y: 0, z: 0 };

  constructor(o: SceneOptions) {
    const aspect = (o.cols * CW) / (o.rows * CH);
    const viewH = Math.max(4.15, 3.05 / aspect);
    const viewW = viewH * aspect;
    const cellWorld = viewH / o.rows;
    this.cam.scale = (o.rows * CH) / viewH;
    const S = 1.45;
    const hw = clamp(viewW * 0.34, 1.0, 60);
    const dz = 1.05;
    const len = 3.7 * S;
    this.hero = new EarthDragon({ hero: true, scale: S, cx: 0, cz: 0.1, hw, dz, gy: GY, len, laps: 1, tSlam: T_SLAM, phase: 0, cellWorld, seed: o.seed | 0 });
    if (o.cols >= 300) {
      const n = o.cols >= 420 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const sc = 0.5 - 0.08 * i;
        this.extras.push(new EarthDragon({ hero: false, scale: sc, cx: (i ? -1 : 1) * viewW * 0.15, cz: 4.6 + 2.2 * i, hw: -viewW * (0.4 + 0.08 * i), dz: 0.6, gy: GY, len: 3.7 * sc, laps: 1, tSlam: -1, phase: (((o.seed | 0) * 0.37 + i * 0.5) % 1 + 1) % 1, cellWorld, seed: (o.seed | 0) + 31 * (i + 1) }));
      }
    }
    // keep boulders and crystals off every walking path
    const paths = [this.hero, ...this.extras];
    const tmp = new Float64Array(2);
    const avoid = (x: number, z: number) => {
      let best = 1e9;
      for (const d of paths) for (let i = 0; i < 400; i++) { d.pathAt((i / 400) * d.P, tmp, 0); best = Math.min(best, Math.hypot(tmp[0] - x, tmp[1] - z)); }
      return best;
    };
    this.world = new World(o.cols, o.rows, viewW, GY, o.seed | 0, avoid, cellWorld);
    this.world.setSlam(this.hero.slamX, this.hero.slamZ, T_SLAM, S, (o.seed | 0) + 5);
  }

  render(t: number, g: Grid) {
    const tt = fold(t);
    clearGrid(g);
    const cam = this.cam;
    // a short shake after the slam
    const tau = tt - T_SLAM;
    const shake = tau > 0 && tau < 1.5 ? 0.05 * Math.exp(-tau * 3.5) * Math.sin(tau * 47) : 0;
    cam.yaw = 0.05 * Math.sin(W * tt + 0.8) + 0.018 * Math.sin(3 * W * tt + 0.2);
    cam.pitch = -0.2 + 0.012 * Math.sin(2 * W * tt + 1.0);
    cam.x = 0.3 * Math.sin(W * tt + 2.4) + 0.14 * Math.sin(2 * W * tt + 0.3) + 0.07 * Math.sin(5 * W * tt + 1.0);
    cam.y = -0.3 + 0.04 * Math.sin(2 * W * tt) + shake;
    cam.z = 0.25 * Math.sin(2 * W * tt + 1.9) + 0.12 * Math.sin(3 * W * tt + 0.4);
    const r = this.r;
    r.camD = CAM_D;
    r.begin(g, cam.scale, cam.yaw, cam.pitch, 0);
    this.world.shafts(tt);
    const h = this.hero;
    h.camX = cam.x; h.camY = cam.y; h.camZ = cam.z;
    r.curTag = 1;
    h.draw(r, tt, 1);
    r.curTag = 0;
    for (const d of this.extras) { d.camX = cam.x; d.camY = cam.y; d.camZ = cam.z; d.draw(r, tt, 0.75); }
    this.world.objects(r, tt, cam);
    this.world.fill(r, tt, cam, h.env.hx, h.env.hy);
  }
}

export const scene = { id: 'zodiac-dragon', name: 'Dragon of Earth', create: (o: SceneOptions) => new EarthDragonScene(o) } satisfies SceneDef;
