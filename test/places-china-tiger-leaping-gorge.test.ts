// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGrid } from '../src/scenes/scene.js';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-tiger-leaping-gorge/index.js';

placeChecks(scene, 'china-tiger-leaping-gorge', 'Tiger Leaping Gorge', test, assert);

heroHeightCheck(scene, { name: 'Walls around the Jinsha River', tag: 2, minimum: 0.35,
  lookAlikes: ['Lujiazui', 'Three Gorges', 'Zhangjiajie', 'Jiuzhaigou'] }, test, assert);

test('the low pass shows water on both sides of the Tiger Leaping Stone', () => {
  const cols = 256, rows = 96;
  const instance = scene.create({ cols, rows, seed: 1, settings: {} });
  const grid = makeGrid(cols, rows);
  instance.render(56, grid);
  let splitRows = 0;
  for (let row = 0; row < rows; row++) {
    let waterLeft = cols, waterRight = -1, stoneLeft = cols, stoneRight = -1;
    for (let col = 0; col < cols; col++) {
      const cell = row * cols + col;
      if (instance.cv.tag[cell] === 3) { waterLeft = Math.min(waterLeft, col); waterRight = col; }
      if (instance.cv.tag[cell] === 11 && grid.glyph[cell]) { stoneLeft = Math.min(stoneLeft, col); stoneRight = col; }
    }
    if (stoneRight >= 0 && waterLeft < stoneLeft - 1 && waterRight > stoneRight + 1) splitRows++;
  }
  assert.ok(splitRows >= 6, `only ${splitRows} rows show water on both sides of the stone`);
});
