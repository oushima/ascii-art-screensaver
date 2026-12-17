import { FLYING_DRAGONS } from './dragons.js';

export const ELEMENTS = ['Wood', 'Fire', 'Earth', 'Metal', 'Water'] as const;
export type Element = typeof ELEMENTS[number];

// Keep the original twelve IDs for saved selections and the four flying dragon IDs.
const ANIMALS = {
  Rat: 'Water', Ox: 'Earth', Tiger: 'Wood', Rabbit: 'Wood', Dragon: 'Earth', Snake: 'Fire',
  Horse: 'Fire', Goat: 'Earth', Monkey: 'Metal', Rooster: 'Metal', Dog: 'Earth', Pig: 'Water',
} as const;
export type Animal = keyof typeof ANIMALS;

// Use the visible habitat in the gallery so the five performances are easy to tell apart.
const settings: Record<Element, string> = {
  Earth: 'stacked rocks', Wood: 'bamboo', Fire: 'flames', Metal: 'gold rings', Water: 'waves',
};
const details: Partial<Record<Animal, string>> = {
  Rat: 'cheese', Ox: 'cart', Monkey: 'bananas', Rabbit: 'carrot', Rooster: 'eggs',
  Pig: 'pink piglets', Dog: 'striped red ball', Snake: 'cobra basket', Goat: 'brass bell', Horse: 'silver horseshoe',
};

const habitats: Record<Animal, string> = {
  Rat: 'moonlit stream', Ox: 'dusty valley', Tiger: 'bamboo grove', Rabbit: 'cherry blossoms',
  Dragon: 'rocky valley', Snake: 'lava', Horse: 'volcano', Goat: 'cliffs', Monkey: 'gong',
  Rooster: 'sunrise', Dog: 'sunset', Pig: 'lotus pond',
};

export const ZODIAC = (Object.keys(ANIMALS) as Animal[]).flatMap(animal => ELEMENTS.map(element => {
  const baseId = `zodiac-${animal.toLowerCase()}`;
  const native = ANIMALS[animal] === element;
  const flying = animal === 'Dragon' && !native;
  const id = native ? baseId : flying ? FLYING_DRAGONS.find(d => d.element === element.toLowerCase())!.id
    : `${baseId}-${element.toLowerCase()}`;
  const name = `${animal} of ${element}`;
  const setting = details[animal] ? `${details[animal]} and ${settings[element]}` : settings[element];
  const label = `${name} · ${native ? habitats[animal] : flying ? 'flying with a pearl' : setting}`;
  return { animal, element, native, flying, id, baseId, label };
}));
export type ZodiacEntry = typeof ZODIAC[number];
