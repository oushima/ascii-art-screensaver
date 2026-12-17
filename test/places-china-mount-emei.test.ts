// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-mount-emei/index.js';

placeChecks(scene, 'china-mount-emei', 'Mount Emei', test, assert);

heroHeightCheck(scene, { name: 'Golden Summit Samantabhadra statue', tag: 4, minimum: 0.35,
  lookAlikes: ['Canton Tower', 'Leshan Giant Buddha', 'Shanghai Disneyland', 'Tian Tan Buddha'] }, test, assert);
