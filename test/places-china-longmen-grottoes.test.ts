// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-longmen-grottoes/index.js';
placeChecks(scene, 'china-longmen-grottoes', 'Longmen Grottoes', test, assert);

heroHeightCheck(scene, { name: 'Fengxian carvings', tag: 7, minimum: 0.35,
  lookAlikes: ['Xi’an City Wall', 'Gulangyu', 'Leshan Giant Buddha', 'Lijiang Old Town', 'Mogao Caves'] }, test, assert);
