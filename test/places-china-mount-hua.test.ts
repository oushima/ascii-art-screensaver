// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-mount-hua/index.js';

placeChecks(scene, 'china-mount-hua', 'Mount Hua', test, assert);

heroHeightCheck(scene, { name: 'Huashan plank walk and iron ladder', tag: 5, minimum: 0.35,
  lookAlikes: ['Tianmen Mountain'] }, test, assert);
