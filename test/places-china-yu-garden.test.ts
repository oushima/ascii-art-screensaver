// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-yu-garden/index.js';
placeChecks(scene, 'china-yu-garden', 'Yu Garden', test, assert);

heroHeightCheck(scene, { name: 'Huxinting teahouse at Yu Garden', tag: 4, minimum: 0.35,
  lookAlikes: ['Hongyadong'] }, test, assert);
