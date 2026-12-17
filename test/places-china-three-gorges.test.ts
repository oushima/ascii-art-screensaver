// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-three-gorges/index.js';

placeChecks(scene, 'china-three-gorges', 'Three Gorges', test, assert);

heroHeightCheck(scene, { name: 'Three Gorges Dam spillway', tag: 10, minimum: 0.35,
  lookAlikes: ['Pingyao Ancient City', 'Tiger Leaping Gorge', 'Hongyadong', 'Wuzhen', 'Fenghuang', 'Hongcun'] }, test, assert);
