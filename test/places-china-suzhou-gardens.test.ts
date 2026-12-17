// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-suzhou-gardens/index.js';
placeChecks(scene, 'china-suzhou-gardens', 'Suzhou Gardens', test, assert);

heroHeightCheck(scene, { name: 'Whitewashed moon gate', tag: 10, minimum: 0.35,
  lookAlikes: ['West Lake', 'Hongcun'] }, test, assert);
