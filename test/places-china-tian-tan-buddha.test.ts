// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-tian-tan-buddha/index.js';

placeChecks(scene, 'china-tian-tan-buddha', 'Tian Tan Buddha', test, assert);

heroHeightCheck(scene, { name: 'Tian Tan Buddha on its hilltop pedestal', tag: 4, minimum: 0.35,
  lookAlikes: ['Leshan Giant Buddha'] }, test, assert);
