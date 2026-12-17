// Original scene for this project (not derived from any other work).
// Rabbit of Wood: a pale rabbit hops through a night orchard of cherry and plum blossom under a
// moon. It pauses, sniffs, twitches its ears, sits up tall under a hanging bough, bumps it with its
// ears so the blossoms shower down, then crouches and makes a high twisting jump. The camera
// follows it through a world that repeats every D units, so the loop closes; wide canvases let it
// wander further across the screen and show more of the orchard.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { Sculpt } from './sculpt.js';
import { Script, LOOP, newPose } from './script.js';
import { Rabbit } from './rabbit.js';
import { Orchard } from './orchard.js';

const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.04, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const CAM_D = 7;
const PITCH = -0.1;
const HZ = 30;
const NT = LOOP * HZ;
const W = (2 * Math.PI) / LOOP;

class RabbitScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster(true);
  get cv() { return this.r; }
  private sc = new Sculpt();
  private script: Script;
  private rabbit: Rabbit;
  private orchard: Orchard;
  private viewH: number;
  private halfView: number;
  private scale: number;
  private D: number;
  private camTab = new Float64Array(NT);
  private liftTab = new Float64Array(NT);
  private zoomTab = new Float64Array(NT);
  private pose = newPose();

  constructor(o: SceneOptions) {
    const aspect = (o.cols * CW) / (o.rows * CH);
    this.viewH = Math.max(2.3, 2.3 / aspect);
    const viewW = this.viewH * aspect;
    this.halfView = viewW * 0.5;
    this.scale = (o.rows * CH) / this.viewH;
    this.D = Math.max(12, 2.2 * viewW);
    this.script = new Script(this.D, o.seed);
    this.rabbit = new Rabbit(this.script, o.seed, 0.46);
    this.orchard = new Orchard(this.D, this.script, o.seed, o.cols, o.rows, viewW);
    this.buildCamera(viewW / 2);
  }

  /** Camera x follows a smoothed rabbit path: as smooth as the canvas width allows. */
  private buildCamera(hw: number) {
    const X = new Float64Array(NT), dev = new Float64Array(NT);
    const p = this.pose;
    for (let i = 0; i < NT; i++) {
      this.script.pose(i / HZ, p);
      X[i] = p.X; dev[i] = p.X - (this.D * i) / NT;
      this.liftTab[i] = p.lift * 0.35 + p.upright * 0.1 + p.stretch * 0.05;
      this.zoomTab[i] = 0.24 * p.upright + 0.06 * p.stretch + 0.12 * p.lift; // zoom-out amount, turned into a factor below
    }
    const allowed = Math.max(0.12, hw - 1.0);
    const sm = new Float64Array(NT);
    for (const sigma of [9, 7, 5, 4, 3, 2.2, 1.6, 1.1, 0.7, 0.4, 0.2]) {
      const R = Math.ceil(sigma * 3 * HZ);
      let worst = 0;
      for (let i = 0; i < NT; i++) {
        let s = 0, w = 0;
        for (let k = -R; k <= R; k += 2) { const ww = Math.exp(-0.5 * (k / (sigma * HZ)) ** 2); s += dev[(((i + k) % NT) + NT) % NT] * ww; w += ww; }
        sm[i] = s / w;
        worst = Math.max(worst, Math.abs(dev[i] - sm[i]));
      }
      if (worst <= allowed) break;
    }
    for (let i = 0; i < NT; i++) this.camTab[i] = sm[i] + (this.D * i) / NT;
    // a lift table smoothed lightly so the camera eases up with the jump
    // hold the zoom-out for two seconds around its peaks, so the blossom shower stays in view while it falls
    {
      const raw = Float64Array.from(this.zoomTab);
      for (let i = 0; i < NT; i++) {
        let m = 0;
        for (let k = -60; k <= 60; k += 3) { const v = raw[(((i + k) % NT) + NT) % NT]; if (v > m) m = v; }
        this.zoomTab[i] = 1 / (1 + m);
      }
    }
    for (const a of [this.liftTab, this.zoomTab]) {
      const lt = Float64Array.from(a);
      for (let i = 0; i < NT; i++) {
        let s = 0, w = 0;
        for (let k = -15; k <= 15; k++) { const ww = Math.exp(-0.5 * (k / 7) ** 2); s += lt[(((i + k) % NT) + NT) % NT] * ww; w += ww; }
        a[i] = s / w;
      }
    }
  }

  private tab(a: Float64Array, t: number) {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const f = tt * HZ, i = Math.floor(f) % NT, j = (i + 1) % NT, q = f - Math.floor(f);
    return a[i] * (1 - q) + a[j] * q;
  }

  render(t0: number, g: Grid) {
    clearGrid(g);
    // everything is periodic in the loop: work in loop time so render(t) and render(t + loop) match exactly
    const t = ((t0 % LOOP) + LOOP) % LOOP;
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const lap = Math.round((t - tt) / LOOP);
    // the table is linear in D across the loop; its wrap point jumps by D, handled by interpolating with the offset
    const f = tt * HZ, i = Math.floor(f) % NT, j = (i + 1) % NT, q = f - Math.floor(f);
    const cj = this.camTab[j] + (j === 0 ? this.D : 0);
    // plus a slow periodic drift, so that nothing sits in one cell while the rabbit sits still
    this.script.pose(t, this.pose);
    const X = this.pose.X;
    const trackedX = this.camTab[i] * (1 - q) + cj * q + lap * this.D;
    // Follow the aerial roll in closer when the rabbit turns its narrow side to the camera.
    const roll = Math.sin(this.pose.roll);
    const baseZoom = this.tab(this.zoomTab, t);
    const zoom = baseZoom * (1 + 0.66 * roll * roll);
    const allowance = Math.max(0.10, this.halfView / zoom - 1.05);
    const camX = X + allowance * Math.tanh((trackedX - X) / allowance)
      + 0.05 * Math.sin(3 * W * t + 0.7) + 0.03 * Math.sin(7 * W * t + 2.1);
    const vh = this.viewH / zoom;
    // keep the ground line where it was while zooming out: the view centre rises with the view height
    const camY = 0.34 * this.viewH / baseZoom + this.tab(this.liftTab, t);
    const r = this.r, sc = this.sc;
    r.camD = CAM_D;
    r.begin(g, this.scale * zoom, 0, PITCH, 0);
    sc.setCamera(r, camX, camY, 0, 0, PITCH, 0, this.scale * zoom, CAM_D, vh);
    r.curTag = 1;
    this.rabbit.draw(sc, t, X, 0);
    r.curTag = 0;
    this.orchard.drawParticles(sc, t, camX);
    this.orchard.drawMushrooms(sc, t, camX);
    this.orchard.drawTrees(sc, t, camX);
    this.orchard.drawGround(sc, t, camX, camY, PITCH, X);
    this.orchard.drawSky(sc, t);
  }
}

export const scene = { id: 'zodiac-rabbit', name: 'Rabbit of Wood', create: (o: SceneOptions) => new RabbitScene(o) } satisfies SceneDef;
