import { ZODIAC, type Animal } from '../../shared/zodiac.js';
import { dragons } from '../dragon/index.js';
import type { SceneDef, SceneInstance, SceneOptions } from '../scene.js';
import { scene as Rat } from './zodiac-rat/index.js';
import { scene as Ox, TS as stamp } from './ox/index.js';
import { scene as Tiger } from './zodiac-tiger/index.js';
import { scene as Rabbit } from './zodiac-rabbit/index.js';
import { scene as Dragon } from './zodiac-dragon/index.js';
import { scene as Snake, T_STRIKE } from './zodiac-snake/index.js';
import { scene as Horse } from './zodiac-horse/index.js';
import { scene as Goat } from './goat/index.js';
import { scene as Monkey } from './zodiac-monkey/index.js';
import { scene as Rooster } from './zodiac-rooster/index.js';
import { scene as Dog } from './zodiac-dog/index.js';
import { scene as Pig } from './zodiac-pig/index.js';
import { LEAP_T0, LEAP_D } from './zodiac-rat/rat.js';
import { T_SHOCK } from './zodiac-tiger/timeline.js';
import { T_BUMP } from './zodiac-rabbit/script.js';
import { LAND } from './zodiac-horse/timeline.js';
import { CROW_T } from './zodiac-rooster/timeline.js';
import { T_REVEAL } from './zodiac-dog/timeline.js';
import { SHAKE_T0 } from './zodiac-pig/pig.js';
import { ElementScene } from './elements.js';

export type Performance = SceneInstance & { readonly cv: { readonly tag: ArrayLike<number> }; readonly impactTime?: number };
const original = { Rat, Ox, Tiger, Rabbit, Dragon, Snake, Horse, Goat, Monkey, Rooster, Dog, Pig };
export interface AnimalScene extends SceneDef { create(o: SceneOptions): Performance }

// Event time and the point on the moving silhouette where the impulse begins.
// The monkey's route depends on the seed and aspect. Both it and the goat supply their own time.
export const events: Record<Exclude<Animal, 'Dragon'>, readonly [number | null, number, number]> = {
  Rat: [LEAP_T0 + LEAP_D, 0.73, 0.96], Ox: [stamp, 0.68, 0.98], Tiger: [T_SHOCK, 0.87, 0.29],
  Rabbit: [T_BUMP, 0.64, 0.03], Snake: [T_STRIKE, 0.62, 0.16], Horse: [LAND, 0.78, 0.95],
  Goat: [null, 0.65, 0.99], Monkey: [null, 0.52, 0.96], Rooster: [CROW_T, 0.8, 0.15],
  Dog: [T_REVEAL, 0.79, 0.92], Pig: [SHAKE_T0, 0.48, 0.37],
};

export const zodiacScenes: AnimalScene[] = ZODIAC.map(entry => {
  const { id, animal, label } = entry;
  if (entry.flying) return { ...dragons.find(d => d.id === id)!, name: label };
  const source = original[animal];
  const heavy = animal === 'Ox' || animal === 'Rat' || animal === 'Pig';
  if (entry.native || animal === 'Dragon') return { ...source, name: label, heavy };
  return {
    id, name: label, heavy,
    create: (o: SceneOptions) => new ElementScene(o, entry, source.create({
      ...o, settings: { ...o.settings, 'zodiac.element': entry.element },
    }), events[animal]),
  };
});
