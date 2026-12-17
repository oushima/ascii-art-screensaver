// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-hongcun/index.js';
placeChecks(scene, 'china-hongcun', 'Hongcun', test, assert);

heroHeightCheck(scene, { name: 'Lakeside Huizhou village', tag: 4, minimum: 0.35,
  lookAlikes: ['Fenghuang', 'Wuzhen', 'Suzhou Gardens'] }, test, assert);
