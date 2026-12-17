// Original scene for this project (not derived from any other work).
import test from "node:test";
import assert from "node:assert/strict";
import { heroHeightCheck, placeChecks } from "../src/scenes/places/kit/checks.js";
import { scene } from "../src/scenes/places/china-xian-city-wall/index.js";

placeChecks(scene, "china-xian-city-wall", "Xi'an City Wall", test, assert);

heroHeightCheck(scene, { name: 'Xi’an City Wall ramparts and towers', tag: 4, minimum: 0.35,
  lookAlikes: ['The Bund', 'Victoria Harbour', 'Forbidden City', 'Great Wall'] }, test, assert);
