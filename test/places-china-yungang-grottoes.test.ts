// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-yungang-grottoes/index.js';
placeChecks(scene, 'china-yungang-grottoes', 'Yungang Grottoes', test, assert);

heroHeightCheck(scene, { name: 'Cave 20 Buddha and mandorla', tag: 7, minimum: 0.35,
  lookAlikes: ['Leshan Giant Buddha', 'Longmen Grottoes', 'Mogao Caves', 'Terracotta Army'] }, test, assert);
