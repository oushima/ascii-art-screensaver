import type { SceneDef, SceneInstance, SceneOptions } from '../src/scenes/scene.js';
import { nature } from '../src/scenes/nature/index.js';
import { SUBJECT } from '../src/scenes/nature/stage.js';
import type { NatureId } from '../src/shared/nature.js';
import { dragons } from '../src/scenes/dragon/index.js';
import { zodiacScenes } from '../src/scenes/zodiac/catalogue.js';
import { ZODIAC } from '../src/shared/zodiac.js';
import { TAG_BODY } from '../src/scenes/dragon/tagraster.js';
import { scene as rat } from '../src/scenes/zodiac/zodiac-rat/index.js';
import { scene as ox } from '../src/scenes/zodiac/ox/index.js';
import { scene as tiger } from '../src/scenes/zodiac/zodiac-tiger/index.js';
import { scene as rabbit } from '../src/scenes/zodiac/zodiac-rabbit/index.js';
import { scene as earthDragon } from '../src/scenes/zodiac/zodiac-dragon/index.js';
import { scene as snake } from '../src/scenes/zodiac/zodiac-snake/index.js';
import { scene as horse } from '../src/scenes/zodiac/zodiac-horse/index.js';
import { scene as goat } from '../src/scenes/zodiac/goat/index.js';
import { scene as monkey } from '../src/scenes/zodiac/zodiac-monkey/index.js';
import { scene as rooster } from '../src/scenes/zodiac/zodiac-rooster/index.js';
import { scene as dog } from '../src/scenes/zodiac/zodiac-dog/index.js';
import { scene as pig } from '../src/scenes/zodiac/zodiac-pig/index.js';

interface MeasuredScene extends SceneDef {
  create(options: SceneOptions): SceneInstance & { readonly cv: { readonly tag: ArrayLike<number> } };
}

export interface AsciiQualityScene {
  scene: MeasuredScene;
  subject: string;
  subjectTag: number;
  /** Registered IDs for the plausible look-alikes to review at 320×180. */
  lookAlikes: readonly string[];
}

/** Add the exact scene definition registered by the app for each new scene or redesign. */
const originals: readonly AsciiQualityScene[] = [
  ...dragons.map(scene => ({
    scene, subject: `${scene.name} body and limbs`, subjectTag: TAG_BODY,
    lookAlikes: [...dragons.filter(d => d !== scene).map(d => d.id), 'zodiac-dragon', 'zodiac-snake', 'zodiac-horse'],
  })),
  { scene: rat, subject: 'Water Rat', subjectTag: 1, lookAlikes: ['zodiac-rabbit', 'zodiac-pig'] },
  { scene: ox, subject: 'Earth Ox', subjectTag: 1, lookAlikes: ['zodiac-goat', 'zodiac-dog'] },
  { scene: tiger, subject: 'Wood Tiger', subjectTag: 1, lookAlikes: ['zodiac-dog'] },
  { scene: rabbit, subject: 'Wood Rabbit', subjectTag: 1, lookAlikes: ['zodiac-rat'] },
  { scene: earthDragon, subject: 'Earth Dragon', subjectTag: 1, lookAlikes: ['dragon', 'zodiac-horse', 'zodiac-goat', 'china-hongyadong', 'china-shanghai-disneyland'] },
  { scene: snake, subject: 'Fire Snake', subjectTag: 1, lookAlikes: ['dragon', 'zodiac-horse', 'china-fenghuang'] },
  { scene: horse, subject: 'Fire Horse', subjectTag: 1, lookAlikes: ['zodiac-dog', 'zodiac-dragon'] },
  { scene: goat, subject: 'Earth Goat', subjectTag: 1, lookAlikes: ['zodiac-ox', 'zodiac-horse'] },
  { scene: monkey, subject: 'Metal Monkey', subjectTag: 1, lookAlikes: ['zodiac-rat', 'zodiac-rooster'] },
  { scene: rooster, subject: 'Metal Rooster', subjectTag: 1, lookAlikes: ['zodiac-monkey'] },
  { scene: dog, subject: 'Earth Dog', subjectTag: 1, lookAlikes: ['zodiac-ox', 'zodiac-tiger', 'china-crescent-lake'] },
  { scene: pig, subject: 'Water Pig', subjectTag: 1, lookAlikes: ['zodiac-rabbit', 'zodiac-rat', 'china-west-lake', 'china-li-river', 'china-fujian-tulou'] },
];

const similar: Record<NatureId, readonly string[]> = {
  clownfish: ['anemone', 'goldfish'],
  anemone: ['clownfish', 'jellyfish-3'],
  jellyfish: ['jellyfish-3', 'heartbeat'],
  'jellyfish-1': ['jellyfish-2', 'jellyfish-3'],
  'jellyfish-2': ['jellyfish-1', 'hanabi2'],
  'jellyfish-3': ['jellyfish', 'jellyfish-1'],
  plankton: ['dew-web', 'plasma-ball'],
  aurora: ['comet', 'seoul-night'],
  comet: ['aurora', 'black-hole'],
  sakura: ['rose', 'fireflies'],
  hanabi: ['hanabi2', 'plasma-ball'],
  hanabi2: ['hanabi', 'seoul-night'],
  'seoul-night': ['china-canton-tower', 'china-lujiazui', 'hanabi2'],
  'rainy-window': ['dew-web', 'fireflies'],
  fireflies: ['rainy-window', 'butterflies'],
  'dew-web': ['plankton', 'rainy-window'],
  volcano: ['hanabi2', 'china-mount-hua'],
  'plasma-ball': ['plankton', 'hanabi', 'black-hole'],
};

const families = new Map(originals.map(entry => [entry.scene.id, entry]));
export const ASCII_QUALITY_SCENES: readonly AsciiQualityScene[] = [
  ...originals,
  ...nature.map(scene => ({ scene, subject: scene.name, subjectTag: SUBJECT, lookAlikes: similar[scene.id] })),
  ...ZODIAC.filter(d => !d.native && !d.flying).map(d => {
    const scene = zodiacScenes.find(s => s.id === d.id)!;
    const siblings = ZODIAC.filter(other => other.animal === d.animal && other.id !== d.id);
    return {
      scene, subject: d.label, subjectTag: 1,
      lookAlikes: [...siblings.map(other => other.id), ...families.get(d.baseId)!.lookAlikes],
    };
  }),
];
