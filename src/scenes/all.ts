import type { SceneDef } from './scene.js';
import { PLACES } from '@places-registry';
import { nature } from './nature/index.js';

/** Every scene. The gallery and the rotation use the order of SCENE_LIST in shared/settings.ts. */
import { scene as butterflies } from './original/butterflies/index.js';
import { scene as goldfish } from './original/goldfish/index.js';
import { scene as clover } from './original/clover/index.js';
import { scene as rose } from './original/rose/index.js';
import { scene as snowman } from './original/snowman/index.js';
import { scene as blackHole } from './original/black-hole/index.js';
import { scene as diamond } from './original/diamond/index.js';
import { scene as moneyRain } from './original/money-rain/index.js';
import { scene as heartbeat } from './original/heartbeat/index.js';

import { zodiacScenes } from './zodiac/catalogue.js';

/** Mark a scene whose frames are pure functions of time and expensive: rendered in parallel by the simulation. */
const heavy = (def: SceneDef): SceneDef => ({ ...def, heavy: true });

export const SCENES: SceneDef[] = [
  ...PLACES, ...nature, butterflies, heavy(goldfish), clover, rose, snowman, blackHole,
  diamond, heavy(moneyRain), heartbeat, ...zodiacScenes,
];
