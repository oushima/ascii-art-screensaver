// Original scene for this project (not derived from any other work).
// Monkey of Metal: in a cold silver-blue hall of polished poles, a monkey swings from bronze chain to
// bronze chain, lets go at the top of each swing and flies to the next. Once per loop it lands on the
// rim of a gong, kicks off it (the gong rings out in pulses, sparks and coins fly) and makes a tucked
// somersault to the next chain. Coins tumble through the air and blades of light cross the dark. The
// camera follows through a world that repeats every D units, so the loop closes on any canvas width.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { ease } from '../../kit/math.js';
import { Sculpt } from '../zodiac-rabbit/sculpt.js';
import { Route, LOOP, Seg, newMPose } from './route.js';
import { Monkey } from './monkey.js';
import { Hall } from './hall.js';

const PAINT: PaintStyle = { near: 0.62, far: 0.52, rays: 0.08, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const CAM_D = 7;
const PITCH = -0.06;
const HZ = 30;
const NT = LOOP * HZ;

class MonkeyScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster(true);
  get cv() { return this.r; }
  private sc = new Sculpt();
  private route: Route;
  get impactTime() { return this.route.gong.hit; }
  private monkey: Monkey;
  private hall: Hall;
  private viewH: number;
  private scale: number;
  private D: number;
  private camX = new Float64Array(NT);
  private camY = new Float64Array(NT);
  private zoom = new Float64Array(NT);

  constructor(o: SceneOptions) {
    const aspect = (o.cols * CW) / (o.rows * CH);
    this.viewH = Math.max(2.9, 1.85 / aspect);
    const viewW = this.viewH * aspect;
    this.scale = (o.rows * CH) / this.viewH;
    this.D = Math.max(12.5, 2.55 * viewW);
    this.route = new Route(this.D, o.seed);
    this.monkey = new Monkey(this.route, 0.40);
    this.hall = new Hall(this.D, this.route, o.seed, o.cols, o.rows);
    this.sc.keyWorld = [0.3, 0.7, -0.65];
    this.sc.backWorld = [-0.5, 0.35, 0.8];
    this.sc.fillWorld = [0.6, -0.4, -0.4];
    this.sc.fillCol = [0.55, 0.7, 1.0];
    this.sc.fillGain = 0.2;
    this.sc.ambient = 0.17;
    this.buildCamera(viewW / 2);
  }

  private buildCamera(hw: number) {
    const p = newMPose();
    const dev = new Float64Array(NT), ys = new Float64Array(NT);
    for (let i = 0; i < NT; i++) {
      this.route.pose(i / HZ, p);
      dev[i] = p.cx - (this.D * i) / NT;
      ys[i] = p.cy;
      const tilt = Math.sin(p.ang);
      // KEEP: the vault dropped to 32 of 96 rows between the ordinary samples.
      // Follow that compact turn closer, guarded by the full-speed vault test.
      const close = p.seg === Seg.VAULT ? 0.91 : 0.60;
      this.zoom[i] = 1 + close * tilt * tilt * p.tuck;
    }
    const allowed = Math.max(0.12, hw - 1.24);
    const sm = new Float64Array(NT);
    const blur = (src: Float64Array, sigma: number, out: Float64Array) => {
      const R = Math.ceil(sigma * 3 * HZ);
      for (let i = 0; i < NT; i++) {
        let s = 0, w = 0;
        for (let k = -R; k <= R; k += 2) { const ww = Math.exp(-0.5 * (k / (sigma * HZ)) ** 2); s += src[(((i + k) % NT) + NT) % NT] * ww; w += ww; }
        out[i] = s / w;
      }
    };
    for (const sigma of [8, 6, 4.5, 3.5, 2.6, 1.9, 1.4, 1.0, 0.7, 0.45]) {
      blur(dev, sigma, sm);
      let worst = 0;
      for (let i = 0; i < NT; i++) worst = Math.max(worst, Math.abs(dev[i] - sm[i]));
      if (worst <= allowed) break;
    }
    for (let i = 0; i < NT; i++) this.camX[i] = sm[i] + (this.D * i) / NT;
    // height: follow the body partly, and zoom out a little when it flies high
    const yb = new Float64Array(NT);
    blur(ys, 0.5, yb);
    for (let i = 0; i < NT; i++) {
      const hi = Math.max(0, yb[i] - 1.9);
      this.zoom[i] /= 1 + 0.12 * hi;
      this.camY[i] = yb[i] + 0.52 * ease((ys[i] - 2.35) / 0.65);
    }
  }

  render(t0: number, g: Grid) {
    clearGrid(g);
    const t = ((t0 % LOOP) + LOOP) % LOOP;
    const f = t * HZ, i = Math.floor(f) % NT, j = (i + 1) % NT, q = f - Math.floor(f);
    const camX = this.camX[i] * (1 - q) + (this.camX[j] + (j === 0 ? this.D : 0)) * q;
    const zoom = this.zoom[i] * (1 - q) + this.zoom[j] * q;
    const vh = this.viewH / zoom;
    // the floor sits near the bottom; the view centre follows the body upwards
    const camY = 0.78 * (this.camY[i] * (1 - q) + this.camY[j] * q) + 0.26;
    const r = this.r, sc = this.sc;
    r.camD = CAM_D;
    r.begin(g, this.scale * zoom, 0, PITCH, 0);
    sc.setCamera(r, camX, camY, 0, 0, PITCH, 0, this.scale * zoom, CAM_D, vh);
    r.curTag = 1;
    this.monkey.draw(sc, t, 0);
    r.curTag = 0;
    this.hall.drawChains(sc, t, camX);
    this.hall.drawGong(sc, t, camX);
    this.hall.drawAir(sc, t, camX);
    // floor row: where y = 0 meets the screen at the hero's depth
    const fr = Math.floor((sc.midY + (camY * Math.cos(PITCH)) * sc.scale) / CH);
    this.hall.drawPoles(sc, t, camX, Math.max(0, fr));
    this.hall.drawFloor(sc, t, camX, camY, PITCH);
    this.hall.drawStars(sc, t);
  }
}

export const scene = { id: 'zodiac-monkey', name: 'Monkey of Metal', create: (o: SceneOptions) => new MonkeyScene(o) } satisfies SceneDef;
