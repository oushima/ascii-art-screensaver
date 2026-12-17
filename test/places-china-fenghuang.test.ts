// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-fenghuang/index.js';

placeChecks(scene, 'china-fenghuang', 'Fenghuang', test, assert);

heroHeightCheck(scene, { name: 'Riverside timber stilt houses', tag: 4, minimum: 0.35,
  lookAlikes: ['Forbidden City', 'Hongyadong'] }, test, assert);
