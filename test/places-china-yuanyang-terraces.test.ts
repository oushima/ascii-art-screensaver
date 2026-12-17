// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-yuanyang-terraces/index.js';

placeChecks(scene, 'china-yuanyang-terraces', 'Yuanyang Terraces', test, assert);

heroHeightCheck(scene, { name: 'Duoyishu flooded rice terraces', tag: 10, minimum: 0.35,
  lookAlikes: ['Huanglong', 'Longji Rice Terraces'] }, test, assert);
