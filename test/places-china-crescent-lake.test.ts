// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-crescent-lake/index.js';
placeChecks(scene, 'china-crescent-lake', 'Crescent Lake and Mingsha Dunes', test, assert);

heroHeightCheck(scene, { name: 'Mingsha sand dunes around the oasis', tag: 2, minimum: 0.35,
  lookAlikes: ['Potala Palace'] }, test, assert);
