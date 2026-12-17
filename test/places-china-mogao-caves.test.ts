// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-mogao-caves/index.js';
placeChecks(scene, 'china-mogao-caves', 'Mogao Caves', test, assert);

heroHeightCheck(scene, { name: 'Painted Mogao chamber', tag: 8, minimum: 0.35,
  lookAlikes: ['Potala Palace', 'Pingyao Ancient City', 'Xi’an City Wall', 'Hongyadong', 'Yungang Grottoes'] }, test, assert);
