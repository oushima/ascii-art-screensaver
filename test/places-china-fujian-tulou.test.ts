// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-fujian-tulou/index.js';
placeChecks(scene, 'china-fujian-tulou', 'Fujian Tulou', test, assert);

heroHeightCheck(scene, { name: 'Tianluokeng ring buildings', tag: 10, minimum: 0.35,
  lookAlikes: ['Hongcun', 'Lijiang Old Town', 'Great Wall'] }, test, assert);
