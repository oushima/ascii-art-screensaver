import { NATURE, type NatureId } from '../../shared/nature.js';
import { type Grid, type SceneOptions, type SceneDef, clearGrid } from '../scene.js';
import { TAU } from '../kit/math.js';
import { Stage } from './stage.js';
import { jelly, plankton, reef } from './reef.js';
import { aurora, comet, plasma } from './sky.js';
import { seoul, fireworks, volcano } from './night.js';
import { fireflies, rain, sakura, spiderweb } from './garden.js';

const draw: Record<NatureId, (board: Stage) => void> = {
  clownfish: r => reef(r, false), anemone: r => reef(r, true),
  jellyfish: r => jelly(r, 0), 'jellyfish-1': r => jelly(r, 1),
  'jellyfish-2': r => jelly(r, 2), 'jellyfish-3': r => jelly(r, 3),
  plankton, aurora, comet, sakura,
  hanabi: r => fireworks(r, false), hanabi2: r => fireworks(r, true),
  'seoul-night': seoul, 'rainy-window': rain, fireflies,
  'dew-web': spiderweb, volcano, 'plasma-ball': plasma,
};
const paint = { near: 0.59, far: 0.48, rays: 0.05, nearRadius: 0.77, farRadius: 3.28, rayLength: 6 };
const period = 90;

export const nature = NATURE.map(({ id, label }) => ({
  id, name: label,
  create(o: SceneOptions) {
    const cv = new Stage(o), renderArt = draw[id];
    return {
      loopSeconds: period, paint, cv,
      render(t: number, grid: Grid) {
        clearGrid(grid);
        const time = Math.round(((t % period + period) % period) * 1e6) / 1e6;
        cv.start(grid, (time % period) * TAU / period);
        renderArt(cv);
        cv.finish();
      },
    };
  },
} satisfies SceneDef));
