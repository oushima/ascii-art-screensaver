// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-lijiang/index.js';

placeChecks(scene, 'china-lijiang', 'Lijiang Old Town', test, assert);
