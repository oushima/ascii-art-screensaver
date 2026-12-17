// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-longji-terraces/index.js';

placeChecks(scene, 'china-longji-terraces', 'Longji Rice Terraces', test, assert);

heroHeightCheck(scene, { name: 'Terraced Dragon’s Backbone rice slopes', tag: 10, minimum: 0.35,
  lookAlikes: ['Yuanyang Terraces'] }, test, assert);
