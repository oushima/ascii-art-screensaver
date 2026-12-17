// Original scene for this project (not derived from any other work).
// Butterflies: a moonlit meadow at night. One or two large patterned butterflies flap and glide close
// to the camera while a loose flock of smaller ones drifts at every depth among glowing flowers,
// fireflies and swaying grass. Wide canvases get a wider meadow, more of everything, and heroes
// that sweep the whole width.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { clamp, mulberry32 } from '../../kit/math.js';
import { LOOP, W, cam } from './common.js';
import { Butterfly, SPECIES, type FlightOpts } from './butterfly.js';
import { Meadow } from './meadow.js';
import { Sky } from './sky.js';

const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.04, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const VIEW_H = 4.2;
const CAM_D = 7;
const Y_GROUND = -2.05;
const PAN = 0.38;
const PITCH = 0.13; // looking a little down: the horizon sits low and leaves the sky to the butterflies // world units of the slow camera truck

class ButterfliesScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster();
  private flies: Butterfly[] = [];
  private meadow: Meadow;
  private sky: Sky;
  private scale: number;
  private cellWorld: number;

  constructor(private o: SceneOptions) {
    const cols = o.cols, rows = o.rows;
    const aspect = (cols * CW) / (rows * CH);
    const viewW = VIEW_H * aspect;
    this.scale = (rows * CH) / VIEW_H;
    this.cellWorld = VIEW_H / rows;
    const rnd = mulberry32((o.seed | 0) ^ 0xb17e);
    const cw = this.cellWorld;
    const hs = 1.5 * clamp(viewW / 4.4, 0.62, 1);
    const sp = [SPECIES.morpho, SPECIES.monarch, SPECIES.pale];
    let seedN = 1;
    const add = (f: Omit<FlightOpts, 'seed'>) => this.flies.push(new Butterfly({ ...f, seed: seedN++ }, cw, CAM_D));
    // heroes: sweep the whole width, spread in phase
    const nA = Math.max(1, Math.round(viewW / 6.5));
    for (let i = 0; i < nA; i++) {
      const zc = -0.7 - 0.15 * i;
      add({
        species: i % 2 ? SPECIES.pale : SPECIES.morpho, scale: hs * (i % 2 ? 0.9 : 1),
        xc: 0, ax: Math.max(0.25, viewW / 2 - hs * 0.95), yc: 0.12, ay: 0.28, zc, az: 0.35,
        kx: 1, ky: 2, kz: 2, ph: (i / nA) * Math.PI * 2 + 0.3, flaps: 50 + 4 * i, facing: 0.8,
        zNear: zc - 0.4, trail: 64,
      });
    }
    // second rank: medium butterflies a little further back
    const nB = Math.max(1, Math.round(viewW / 4.5));
    for (let i = 0; i < nB; i++) {
      const zc = 2.2 + 1.2 * rnd();
      const hw = (viewW / 2) * (CAM_D + zc) / CAM_D;
      add({
        species: i % 2 ? SPECIES.pale : SPECIES.monarch, scale: hs * 0.62,
        xc: -hw + (2 * hw * (i + 0.5)) / nB, ax: Math.min(hw * 0.8, 0.6 + 1.6 * rnd()), yc: 0.4 + 0.5 * rnd() + 0.14 * zc, ay: 0.4, zc, az: 0.6,
        kx: 1 + (i % 2), ky: 2 + (i % 2), kz: 1, ph: rnd() * 6.283, flaps: 70 + 6 * i, facing: 0.6,
        zNear: zc - 0.6, trail: 30,
      });
    }
    // the flock: small ones at every depth
    const nF = Math.round(viewW * 2.0) + 4;
    for (let i = 0; i < nF; i++) {
      const zc = 0.5 + 15 * rnd() * rnd();
      const hw = (viewW / 2 + PAN) * (CAM_D + zc) / CAM_D;
      const pick = rnd();
      const zk = (CAM_D + zc) / CAM_D;
      add({
        species: sp[pick < 0.45 ? 0 : pick < 0.8 ? 1 : 2], scale: 0.22 + 0.22 * rnd(),
        xc: -hw + 2 * hw * ((i + rnd()) / nF), ax: 0.3 + 0.8 * rnd() * zk, yc: (-0.5 + 1.9 * rnd()) * zk * 0.8 + 0.14 * zc, ay: 0.25 + 0.3 * rnd(), zc, az: 0.5,
        kx: 1 + Math.floor(rnd() * 2), ky: 1 + Math.floor(rnd() * 3), kz: 1, ph: rnd() * 6.283, flaps: 90 + Math.floor(rnd() * 60), facing: 0.25 + 0.5 * rnd(),
        zNear: zc - 0.5, trail: 10,
      });
    }
    this.meadow = new Meadow({ pitch: PITCH, viewW, viewH: VIEW_H, rows, cols, camD: CAM_D, yG: Y_GROUND, pan: PAN, seed: o.seed | 0 });
    this.sky = new Sky(cols, rows, o.seed | 0);
  }

  render(t: number, g: Grid) {
    clearGrid(g);
    cam.x = PAN * Math.sin(W * t + 0.4) + 0.1 * Math.sin(3 * W * t + 1.1);
    cam.y = 0.06 * Math.sin(2 * W * t + 0.3);
    cam.z = 0.18 * Math.sin(2 * W * t + 2.0);
    const r = this.r;
    r.camD = CAM_D;
    r.begin(g, this.scale, 0.03 * Math.sin(W * t + 2.2) + 0.01 * Math.sin(4 * W * t + 0.5), PITCH + 0.008 * Math.sin(3 * W * t), 0.012 * Math.sin(2 * W * t));
    for (let i = 0; i < this.flies.length; i++) this.flies[i].draw(r, t);
    this.meadow.draw(r, t);
    r.project(0, Y_GROUND, 400, cam.x, cam.y, cam.z);
    const horizon = r.out[1] / CH;
    const panCols = (-cam.x / this.cellWorld) * (CH / CW);
    this.sky.draw(r, t, horizon, panCols);
  }
}

export const scene: SceneDef = { id: 'butterflies', name: 'Butterflies', create: (o) => new ButterfliesScene(o) };
