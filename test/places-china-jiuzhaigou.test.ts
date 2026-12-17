// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-jiuzhaigou/index.js';

placeChecks(scene, 'china-jiuzhaigou', 'Jiuzhaigou', test, assert);

heroHeightCheck(scene, { name: 'Turquoise lake below the waterfall', tag: 3, minimum: 0.35,
  lookAlikes: ['Potala Palace', 'Fenghuang', 'Hongyadong'] }, test, assert);
