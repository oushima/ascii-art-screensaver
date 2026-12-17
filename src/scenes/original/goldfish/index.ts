// Original scene for this project (not derived from any other work).
// Goldfish: a dark pond seen from above and a little to the side. A few big fantail goldfish circle
// and cross lazily under drifting lily pads and a lotus; bubbles rise and break into ripple rings,
// light shafts slant through the water and a caustic web wanders over the bottom. Wide canvases get
// more fish and pads, and some fish swim the whole width.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { clamp, mulberry32 } from '../../kit/math.js';
import { LOOP, W, TILT, cam, causticTime } from './common.js';
import { Fish, PALETTES } from './fish.js';
import { Pond } from './pond.js';

const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const VIEW_H = 4.2;
const CAM_D = 7;
const PAN = 0.35;

class GoldfishScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster();
  private fish: Fish[] = [];
  private pond: Pond;
  private scale: number;

  constructor(o: SceneOptions) {
    const cols = o.cols, rows = o.rows;
    const aspect = (cols * CW) / (rows * CH);
    const viewW = VIEW_H * aspect;
    this.scale = (rows * CH) / VIEW_H;
    const cellWorld = VIEW_H / rows;
    const rnd = mulberry32((o.seed | 0) ^ 0x901df);
    // the hero: big, close, and always whole on the screen. Its length (snout to tail tip) is
    // about 2.2 x size; it must fit the visible width at its depth with a margin.
    const HERO_Z = 0.1;
    const hwz = (viewW / 2) * (CAM_D + HERO_Z) / CAM_D;
    const drift = Math.min(0.32, 0.09 * viewW);
    const hero = Math.min(2.3, (2 * hwz - 0.3 - 2 * drift) / 2.75);
    const nF = Math.max(3, Math.round(viewW / 2.2));
    for (let i = 0; i < nF; i++) {
      const lane = -viewW / 2 + (viewW * (i + 0.5)) / nF;
      if (i === 0) {
        this.fish.push(new Fish({
          size: hero, palette: PALETTES[0], xc: 0, zc: HERO_Z, rx: drift, rz: 0.25, y0: 0,
          laps: 1, dir: 1, fig8: false, ph: 0.2, beats: 40, hover: true, seed: (o.seed | 0) * 7,
        }, cellWorld));
        continue;
      }
      // a second fish always swims deep near the bottom; the rest cross the pond and may leave it
      const deep = i === 2;
      const wideSwimmer = i === 1 || i % 3 === 0;
      const size = hero * (deep ? 0.5 : 0.42 + 0.14 * rnd());
      const body = 1.45 * size;
      this.fish.push(new Fish({
        size, palette: PALETTES[i % PALETTES.length],
        xc: wideSwimmer || deep ? 0 : lane, zc: deep ? -1.6 : 0.3 + 1.6 * rnd(),
        rx: deep ? Math.max(0.35, 0.42 * viewW - 0.5 * body) : wideSwimmer ? viewW / 2 + 0.3 * body : Math.max(1.2 * body, viewW / nF), rz: 0.45 + 0.25 * rnd(),
        y0: deep ? -1.55 : -0.55 - 0.15 * i - 0.08 * rnd(),
        laps: 1, dir: i % 2 ? -1 : 1, fig8: false, ph: rnd() * 6.283,
        beats: 36 + 6 * i, seed: i + (o.seed | 0) * 7,
      }, cellWorld));
    }
    this.pond = new Pond({ viewW, zNear: -2.2, zFar: 5.5, cellWorld, seed: o.seed | 0, pan: PAN });
  }

  render(t: number, g: Grid) {
    clearGrid(g);
    causticTime(t);
    cam.x = PAN * Math.sin(W * t + 0.7) + 0.08 * Math.sin(3 * W * t);
    cam.y = 0.05 * Math.sin(2 * W * t + 0.2);
    cam.z = 0.18 * Math.sin(W * t + 2.1) + 0.05 * Math.sin(4 * W * t);
    const r = this.r;
    r.camD = CAM_D;
    const yaw = 0.035 * Math.sin(W * t + 1.3) + 0.01 * Math.sin(5 * W * t);
    const pitch = -TILT + 0.03 * Math.sin(2 * W * t + 0.4);
    r.begin(g, this.scale, yaw, pitch, 0);
    for (let i = 0; i < this.fish.length; i++) this.fish[i].draw(r, t);
    this.pond.draw(r, t);
    this.pond.background(r, t, pitch, yaw);
  }
}

export const scene: SceneDef = { id: 'goldfish', name: 'Goldfish', create: (o) => new GoldfishScene(o) };
