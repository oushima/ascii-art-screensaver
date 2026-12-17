// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-shaolin-temple/index.js';
placeChecks(scene, 'china-shaolin-temple', 'Shaolin Temple', test, assert);

heroHeightCheck(scene, { name: 'Stone pagoda forest and temple precinct', tag: 4, minimum: 0.35,
  lookAlikes: ['West Lake', 'Pingyao Ancient City', 'Shilin Stone Forest'] }, test, assert);
