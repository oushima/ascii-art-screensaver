// Original scene for this project (not derived from any other work).
// Snake of Fire: a great ember-red and gold serpent slithers in S-curves over black volcanic rock
// split by glowing lava, its head raised, its tongue flicking, flames licking along its spine. Once
// per loop it rears up, flares its hood towards the viewer and strikes, leaving a trail of flame.
// Wide canvases stretch its circuit across the whole width and add smaller snakes far behind.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { clamp } from '../../kit/math.js';
import { LOOP, W, fold } from './common.js';
import { Snake } from './snake.js';
import { World, type CamState, type Lights } from './world.js';

const PAINT: PaintStyle = { near: 0.62, far: 0.55, rays: 0.07, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const VIEW_H = 4.4;
const CAM_D = 7;
const GY = -1.25;
export const T_STRIKE = 36;

class SnakeScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster(true);
  get cv() { return this.r; }
  private hero: Snake;
  private extras: Snake[] = [];
  private world: World;
  private baseScale: number;
  private cam: CamState = { yaw: 0, pitch: 0, scale: 1, camD: CAM_D, x: 0, y: 0, z: 0 };
  private lights: Lights = { hx: 0, hy: 0, rear: 0, fire: 0, fx: 0, fy: 0 };

  constructor(o: SceneOptions) {
    const aspect = (o.cols * CW) / (o.rows * CH);
    const viewH = Math.max(VIEW_H, 3.55 / aspect);
    const viewW = viewH * aspect;
    const cellWorld = viewH / o.rows;
    this.baseScale = (o.rows * CH) / viewH;
    const hw = clamp(viewW * 0.36, 1.1, 60);
    const dz = 1.62;
    // body length from the route size: about two thirds of the circuit, never longer than it reads
    const perim = Math.PI * (3 * (hw + dz) - Math.sqrt((3 * hw + dz) * (hw + 3 * dz)));
    const S = 1.75;
    const len = clamp(perim * 0.62, 4.4 * S, 6.2 * S);
    this.hero = new Snake({ hero: true, cold: !!o.settings['zodiac.element'], scale: S, cx: 0, cz: 0, hw, dz, gy: GY, len, laps: 1, tStrike: T_STRIKE, phase: 0, cellWorld, seed: o.seed | 0 });
    if (o.cols >= 300) {
      // smaller snakes far behind, travelling the other way
      const n = o.cols >= 420 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const sc = 0.5 - 0.08 * i;
        this.extras.push(new Snake({ hero: false, scale: sc, cx: (i ? -1 : 1) * viewW * 0.12, cz: 4.2 + 2.6 * i, hw: -viewW * (0.42 + 0.1 * i), dz: 0.7, gy: GY, len: 2.6 * sc / 0.5, laps: 1, tStrike: 0, phase: (((o.seed | 0) * 0.37 + i * 0.5) % 1 + 1) % 1, cellWorld, seed: (o.seed | 0) + 17 * (i + 1) }));
      }
    }
    this.world = new World(o.cols, o.rows, viewW, GY, o.seed | 0);
  }

  render(t: number, g: Grid) {
    const tt = fold(t);
    clearGrid(g);
    const cam = this.cam;
    cam.scale = this.baseScale;
    this.hero.pose(tt);
    const front = this.hero.frontView();
    cam.yaw = 0.14 * front + 0.045 * Math.sin(W * tt + 0.8) + 0.015 * Math.sin(3 * W * tt + 0.2);
    cam.pitch = -0.47 - 0.15 * front + 0.012 * Math.sin(2 * W * tt + 1.0);
    cam.x = 0.3 * Math.sin(W * tt + 2.4) + 0.12 * Math.sin(3 * W * tt + 0.7);
    cam.y = 0.37 + 0.04 * Math.sin(2 * W * tt);
    cam.z = 0.25 * Math.sin(2 * W * tt + 1.9);
    const r = this.r;
    r.camD = CAM_D;
    r.begin(g, cam.scale, cam.yaw, cam.pitch, 0);
    this.hero.frame(r, cam, front);
    const lava = 0.8 + 0.2 * Math.sin(4 * W * tt) * Math.sin(7 * W * tt + 1);
    this.hero.camX = cam.x; this.hero.camY = cam.y; this.hero.camZ = cam.z;
    for (const s of this.extras) { s.camX = cam.x; s.camY = cam.y; s.camZ = cam.z; }
    r.curTag = 1;
    this.hero.draw(r, tt, lava);
    r.curTag = 0;
    for (const s of this.extras) {
      s.pose(tt);
      s.draw(r, tt, lava * 0.8);
    }
    this.world.particles(r, tt, cam);
    const L = this.lights, hi = this.hero.info;
    L.hx = hi.hx; L.hy = hi.hy; L.rear = hi.rear; L.fire = hi.fire; L.fx = hi.fx; L.fy = hi.fy;
    this.world.fill(r, tt, cam, L);
  }
}

export const scene = { id: 'zodiac-snake', name: 'Snake of Fire', create: (o: SceneOptions) => new SnakeScene(o) } satisfies SceneDef;
