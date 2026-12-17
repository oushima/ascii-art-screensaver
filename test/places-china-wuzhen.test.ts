// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGrid } from '../src/scenes/scene.js';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-wuzhen/index.js';

placeChecks(scene, 'china-wuzhen', 'Wuzhen', test, assert);

heroHeightCheck(scene, { name: 'Canal pavilions on stilts', tag: 10, minimum: 0.35,
  lookAlikes: ['Hongyadong', 'Pingyao Ancient City', 'Fenghuang', 'Victoria Harbour'] }, test, assert);

test('Wuzhen shows the indigo rack on the approach to the second arch', () => {
  const cols = 256, rows = 96;
  const instance = scene.create({ cols, rows, seed: 1, settings: {} });
  const grid = makeGrid(cols, rows);
  instance.render(88, grid); // The 44-second capture at 200% playback.
  let visibleRows = 0;
  for (let row = 0; row < rows; row++) {
    for (let i = row * cols; i < (row + 1) * cols; i++) {
      if (instance.cv.tag[i] === 11 && grid.glyph[i]) {
        visibleRows++;
        break;
      }
    }
  }
  assert.ok(visibleRows >= 16, `indigo rack occupies only ${visibleRows} of ${rows} rows`);
});
