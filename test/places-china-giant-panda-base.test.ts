// Original scene for this project (not derived from any other work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-giant-panda-base/index.js';

placeChecks(scene, 'china-giant-panda-base', 'Giant Panda Base', test, assert);
