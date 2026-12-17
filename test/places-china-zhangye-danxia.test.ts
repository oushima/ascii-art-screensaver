// Original scene for this project (not derived from any other work).
import test from 'node:test'; import assert from 'node:assert/strict';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { scene } from '../src/scenes/places/china-zhangye-danxia/index.js';
placeChecks(scene, 'china-zhangye-danxia', 'Zhangye Danxia', test, assert);

heroHeightCheck(scene, { name: 'Tilted multicolour sandstone beds', tag: 10, minimum: 0.35,
  lookAlikes: ['Victoria Harbour', 'Yuanyang Terraces', 'Great Wall'] }, test, assert);
