// Original scene for this project (not derived from any other work).
// Horse of Fire: a horse with a mane and tail of living flame gallops across a dark volcanic plain
// under a burning horizon. Hooves strike sparks and leave smouldering prints; ash and embers drift.
// Once a loop it rears, and a ring of fire erupts around it; later it leaps a wall of flame.
// Wide canvases let the horse sweep across the width and show a distant herd of fire horses.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { clamp, mulberry32 } from '../../kit/math.js';
import { Cam, LOOP, W, wrapT } from './common.js';
import { Timeline, rearW, leapW, leapU } from './timeline.js';
import { Horse } from './horse.js';
import { Fx } from './fx.js';
import { Land } from './land.js';

const PAINT: PaintStyle = { near: 0.64, far: 0.55, rays: 0.07, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const CAM_D = 7;

class HorseScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster(true);
  get cv() { return this.r; }
  private cam = new Cam();
  private tl = new Timeline();
  private hero: Horse;
  private herd: Horse[] = [];
  private fx: Fx;
  private land: Land;
  private V: number;
  private portrait: number;
  private aspect: number;
  private lights = new Float64Array(24);

  constructor(o: SceneOptions) {
    const cols = o.cols, rows = o.rows;
    this.aspect = (cols * CW) / (rows * CH);
    // height fit, unless the screen is narrow: then fit the horse's length to the width
    // narrow screens turn the horse a little more towards the viewer, so its length takes less width
    this.portrait = clamp((1.3 - this.aspect) / 0.7, 0, 1);
    this.V = Math.max(3.45, (3.15 - 0.45 * this.portrait) / (this.aspect * 0.97));
    const viewW = this.V * this.aspect;
    const cellWorld = this.V / rows;
    const wide = Math.max(0, this.aspect - 2.15);
    const amp = Math.max(0.12, (viewW - 3.6) / 2 - 0.2 - wide * 0.42);
    // turning points of the sweep sit on the rear (t = 23), so the horse does not slide while rearing
    this.hero = new Horse(this.tl, { xc: 0, amp, ph: Math.PI / 2 - 23 * W, z0: 0, events: true, dt: 0, dim: 1, cellWorld });
    if (cols >= 300) {
      const rnd = mulberry32((o.seed | 0) ^ 0x4e5e);
      const n = cols >= 420 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const z0 = 5.5 + i * 2.6 + rnd() * 0.8;
        const s = (CAM_D + z0) / CAM_D;
        this.herd.push(new Horse(this.tl, {
          xc: (i - (n - 1) / 2) * viewW * 0.35 * s, amp: viewW * 0.22 * s, ph: rnd() * 6.283, z0, events: false,
          dt: 5 + rnd() * 40, dim: 0.5 - 0.08 * i, cellWorld: cellWorld * s,
        }));
      }
    }
    this.fx = new Fx(this.tl, this.hero, cellWorld, viewW);
    this.land = new Land(cols, rows, o.seed | 0, this.tl.D);
  }

  render(t: number, g: Grid) {
    t = (Math.round(wrapT(t) * 1e6) / 1e6) % LOOP;
    clearGrid(g);
    const r = this.r, cam = this.cam;
    const wr = rearW(t), wl = leapW(t);
    const u = leapU(t);
    const zoom = 1 + 0.16 * wr + 0.1 * wl * Math.sin(Math.PI * u) + 0.03 * Math.sin(2 * W * t + 0.4);
    const V = this.V * zoom;
    // KEEP: the ultrawide rear hoof reached row 96.9 after display drift.
    // Reserve vertical space during the rear, as checked at the ultrawide capture.
    const rearRoom = 1 + 0.19 * wr * clamp((this.aspect - 2.15) / 3.18, 0, 1);
    const scale = (g.rows * CH) / (V * rearRoom);
    const sideView = Math.min(1, 2.15 / this.aspect);
    const yaw = sideView * (0.34 + 0.24 * this.portrait + 0.1 * Math.sin(W * t + 0.5)
      + 0.035 * Math.sin(3 * W * t + 1.2) + 0.12 * wr);
    const pitch = Math.atan((-0.14 * V) / CAM_D) + 0.012 * Math.sin(2 * W * t);
    const cp = Math.cos(pitch);
    // ground sits about 12% above the bottom edge
    const cy = Math.min(0.38 * V, 1.3 + 0.1 * V) / cp + 0.42 * wl * Math.sin(Math.PI * u);
    const cx = 0.28 + 0.1 * this.portrait + 0.15 * wr;
    r.camD = CAM_D;
    r.begin(g, scale, yaw, pitch, 0);
    cam.set(scale, CAM_D, yaw, pitch, cx, cy, 0, r.midX, r.midY);
    for (let i = 0; i < this.herd.length; i++) this.herd[i].draw(r, cam, t);
    r.curTag = 1;
    this.hero.draw(r, cam, t);
    r.curTag = 0;
    this.fx.draw(r, cam, t);
    this.land.particles(r, t);
    // lights on the ground: the hero's mane, the herd, the fire effects
    const L = this.lights;
    let n = 0;
    const hg = this.hero.glow;
    L[0] = hg[0]; L[1] = hg[1]; L[2] = 0.75 * hg[2]; L[3] = 1.4; n = 1;
    for (let i = 0; i < this.fx.nLights && n < 6; i++, n++) for (let k = 0; k < 4; k++) L[n * 4 + k] = this.fx.lights[i * 4 + k];
    this.land.draw(r, cam, t, this.tl.dist(t), L, n);
    void clamp;
  }
}

export const scene = { id: 'zodiac-horse', name: 'Horse of Fire', create: (o: SceneOptions) => new HorseScene(o) } satisfies SceneDef;
