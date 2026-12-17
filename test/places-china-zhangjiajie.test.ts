// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-zhangjiajie/index.js';

placeChecks(scene, 'china-zhangjiajie', 'Zhangjiajie', test, assert);

heroHeightCheck(scene, { name: 'Zhangjiajie sandstone towers', tag: 4, minimum: 0.35,
  lookAlikes: ['Shilin Stone Forest'] }, test, assert);
