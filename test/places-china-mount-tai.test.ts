// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-mount-tai/index.js';

placeChecks(scene, 'china-mount-tai', 'Mount Tai', test, assert);

heroHeightCheck(scene, { name: 'South Gate to Heaven', tag: 4, minimum: 0.35,
  lookAlikes: ['Mount Hua', 'Huangshan', 'Tianmen Mountain'] }, test, assert);
