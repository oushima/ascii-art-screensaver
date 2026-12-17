// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-yalong-bay/index.js';
placeChecks(scene, 'china-yalong-bay', 'Yalong Bay', test, assert);
