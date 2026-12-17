// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-tianmen-mountain/index.js';

placeChecks(scene, 'china-tianmen-mountain', 'Tianmen Mountain', test, assert);

heroHeightCheck(scene, { name: 'Heaven’s Gate tunnel', tag: 10, minimum: 0.35,
  lookAlikes: ['Great Wall', 'Mount Emei', 'Mount Tai'] }, test, assert);
