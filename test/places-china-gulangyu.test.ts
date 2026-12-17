// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-gulangyu/index.js';
placeChecks(scene, 'china-gulangyu', 'Gulangyu', test, assert);

heroHeightCheck(scene, { name: 'Bagua Building', tag: 10, minimum: 0.35,
  lookAlikes: ['Victoria Harbour', 'Lijiang Old Town'] }, test, assert);
