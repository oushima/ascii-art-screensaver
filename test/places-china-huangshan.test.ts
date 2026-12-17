// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-huangshan/index.js';

placeChecks(scene, 'china-huangshan', 'Huangshan', test, assert);

heroHeightCheck(scene, { name: 'Guest-Greeting Pine', tag: 10, minimum: 0.35,
  lookAlikes: ['Li River'] }, test, assert);
