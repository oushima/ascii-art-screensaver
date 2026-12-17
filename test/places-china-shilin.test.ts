// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-shilin/index.js';

placeChecks(scene, 'china-shilin', 'Shilin Stone Forest', test, assert);

heroHeightCheck(scene, { name: 'Limestone blade forest', tag: 4, minimum: 0.35,
  lookAlikes: ['Pingyao Ancient City', 'West Lake', 'Zhangjiajie', 'Mount Hua'] }, test, assert);

heroHeightCheck(scene, { name: 'Ashima limestone pillar', tag: 12, minimum: 0.35,
  lookAlikes: ['Zhangjiajie', 'Mount Hua'] }, test, assert);
