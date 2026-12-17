// Original scene for this project (not derived from any other work).
import test from "node:test";
import assert from "node:assert/strict";
import { heroHeightCheck, placeChecks } from "../src/scenes/places/kit/checks.js";
import { scene } from "../src/scenes/places/china-pingyao/index.js";

placeChecks(scene, "china-pingyao", "Pingyao Ancient City", test, assert);

heroHeightCheck(scene, { name: 'Pingyao City Tower', tag: 10, minimum: 0.35,
  lookAlikes: ['Lijiang Old Town', 'Xi’an City Wall', 'Temple of Heaven'] }, test, assert);
