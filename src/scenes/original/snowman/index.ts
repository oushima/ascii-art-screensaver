// Original scene for this project (not derived from any other work).
// Snowman in the snow: a snowman holding a lantern stands in a snowy night. Snow falls in depth layers,
// the wind gusts, the snowman sways and looks around, and a robin comes to sit on its arm until a gust
// blows its hat up and the bird away. Wide canvases continue the village, forest and more snowmen.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.ts';
import { glyphId } from '../../kit/math.ts';
import { Canvas } from './canvas.ts';
import { LOOP, wrapTime } from './tables.ts';
import { View } from './view.ts';
import { Figure, type FigStyle } from './figure.ts';
import { Land, Kind } from './land.ts';
import { SnowLayer } from './snow.ts';

const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };

const HERO: FigStyle = { scarf: [0.95, 0.16, 0.14], stripe: [0.98, 0.92, 0.8], hat: 0, lantern: true, bird: true, phase: 0, look: 1, light: [0, 0, 0, 0] };

class SnowmanScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private cv = new Canvas();
  private view: View;
  private land: Land;
  private hero = new Figure();
  private extra = new Figure();
  private far: SnowLayer; private mid: SnowLayer; private near: SnowLayer;
  private lp = new Float64Array(4);

  constructor(o: SceneOptions) {
    const { cols, rows } = o;
    this.view = new View(cols, rows);
    this.land = new Land(cols, rows, this.view, o.seed);
    const s = rows / 106;
    const dot = glyphId('.'), q = glyphId("'"), plus = glyphId('+'), star = glyphId('*'), x = glyphId('x'), comma = glyphId(','), o_ = glyphId('o');
    this.far = new SnowLayer({ density: 0.011, tileW: 139 * s, kx: 1, ny: 1, gain: 4 * s, depth: 5, glyphs: [dot, dot, comma, q, dot], col: [0.3, 0.36, 0.52], flutter: 1.2 * s, trail: false }, rows, o.seed * 31 + 1);
    this.mid = new SnowLayer({ density: 0.0065, tileW: 167 * s, kx: 2, ny: 2, gain: 9 * s, depth: 1.6, glyphs: [plus, dot, q, plus, star, dot], col: [0.55, 0.62, 0.8], flutter: 1.8 * s, trail: false }, rows, o.seed * 31 + 2);
    this.near = new SnowLayer({ density: 0.0022, tileW: 193 * s, kx: 3, ny: 3, gain: 17 * s, depth: 0.55, glyphs: [star, x, plus, star, o_, star], col: [0.82, 0.88, 1.0], flutter: 2.6 * s, trail: true }, rows, o.seed * 31 + 3);
  }

  render(t: number, g: Grid) {
    const tt = wrapTime(t);
    const cv = this.cv, v = this.view, land = this.land, hero = this.hero;
    cv.bind(g);
    v.frame(tt);
    hero.ts0 = tt; hero.cloudX = 0;
    hero.pose(tt, HERO);
    hero.lightPos(this.lp);
    const lp = this.lp;
    land.drawSky(cv, v, tt);
    land.drawMountains(cv, v, tt);
    const lc = v.col(lp[0], 1), lr = v.row(lp[1], 1);
    this.far.draw(cv, v, tt, lc, lr, v.rows * 0.06);
    land.collectLights(v, tt);
    land.drawGround(cv, v, tt, lp[0], 0.6, lp[1], lp[3], hero.sx[0]);
    for (const ob of land.objs) {
      if (ob.kind === Kind.Pine) land.drawPine(cv, v, ob, tt);
      else if (ob.kind === Kind.Cabin) land.drawCabin(cv, v, ob, tt);
      else {
        const ox = v.col(ob.X, ob.D);
        const half = (2.2 * v.pc) / ob.D;
        if (ox + half < 0 || ox - half > v.cols) continue;
        this.extra.ts0 = tt; this.extra.cloudX = ob.X;
        this.extra.pose(tt, ob.style!);
        this.extra.draw(cv, ob.style!, ox, v.row(0, ob.D), v.pr / ob.D, v.pc / ob.D, Math.exp(-(ob.D - 1) * 0.06));
      }
    }
    this.mid.draw(cv, v, tt, lc, lr, v.rows * 0.1);
    hero.draw(cv, HERO, v.col(0, 1), v.row(0, 1), v.pr, v.pc, 1);
    this.near.draw(cv, v, tt, lc, lr, v.rows * 0.16);
  }
}

export const scene: SceneDef = { id: 'snowman', name: 'Snowman in the snow', create: (o) => new SnowmanScene(o) };
