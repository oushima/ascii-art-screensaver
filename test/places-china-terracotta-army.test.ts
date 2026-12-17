// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-terracotta-army/index.js';
placeChecks(scene, 'china-terracotta-army', 'Terracotta Army', test, assert);

heroHeightCheck(scene, { name: 'Front ranks of terracotta warriors', tag: 9, minimum: 0.35,
  lookAlikes: ['Lujiazui'] }, test, assert);
