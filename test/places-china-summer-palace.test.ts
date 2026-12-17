// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-summer-palace/index.js';

placeChecks(scene, 'china-summer-palace', 'Summer Palace', test, assert);

heroHeightCheck(scene, { name: 'Tower of Buddhist Incense and stone base', tag: 10, minimum: 0.35,
  lookAlikes: ['West Lake'] }, test, assert);
