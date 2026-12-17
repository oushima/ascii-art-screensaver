/** Stable scene IDs keep a saved rotation intact when the artwork changes. */
export const NATURE = [
  { id: 'clownfish', label: 'One clownfish over a teal reef', group: 'Under the sea' },
  { id: 'jellyfish', label: 'Two jellyfish in a pink heart', group: 'Under the sea' },
  { id: 'anemone', label: 'Two clownfish in purple anemones', group: 'Under the sea' },
  { id: 'jellyfish-1', label: 'Blue moon jellyfish', group: 'Under the sea' },
  { id: 'jellyfish-2', label: 'Golden compass jellyfish', group: 'Under the sea' },
  { id: 'jellyfish-3', label: 'Purple jellyfish bloom', group: 'Under the sea' },
  { id: 'plankton', label: 'Glowing plankton under a microscope', group: 'Under the sea' },
  { id: 'aurora', label: 'Northern lights', group: 'Sky and night' },
  { id: 'comet', label: 'Twin-tailed comet', group: 'Sky and night' },
  { id: 'sakura', label: 'Cherry blossoms', group: 'Gardens and seasons' },
  { id: 'hanabi', label: 'Rainbow fireworks over a lake', group: 'Fireworks' },
  { id: 'hanabi2', label: 'Golden willow fireworks over a city', group: 'Fireworks' },
  { id: 'seoul-night', label: 'Seoul Tower at night', group: 'Places and weather' },
  { id: 'rainy-window', label: 'Rain on a window', group: 'Places and weather' },
  { id: 'fireflies', label: 'Fireflies in the reeds', group: 'Gardens and seasons' },
  { id: 'dew-web', label: 'Dew on a spiderweb', group: 'Gardens and seasons' },
  { id: 'volcano', label: 'Volcanic eruption', group: 'Places and weather' },
  { id: 'plasma-ball', label: 'Plasma globe', group: 'Sky and night' },
] as const;
export type NatureId = typeof NATURE[number]['id'];
