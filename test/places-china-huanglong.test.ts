// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-huanglong/index.js';

placeChecks(scene, 'china-huanglong', 'Huanglong', test, assert);

heroHeightCheck(scene, { name: 'Scalloped travertine pools', tag: 9, minimum: 0.35,
  lookAlikes: ['Jiuzhaigou', 'Leshan Giant Buddha', 'Zhangye Danxia'] }, test, assert);
