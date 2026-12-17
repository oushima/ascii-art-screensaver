import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGrid } from '../src/scenes/scene.js';
import { ELEMENTS, ZODIAC } from '../src/shared/zodiac.js';
import { sanitize } from '../src/shared/settings.js';
import { zodiacScenes } from '../src/scenes/zodiac/catalogue.js';
import { ElementScene, actionTime } from '../src/scenes/zodiac/elements.js';
import { visibleHeroRows } from '../src/scenes/places/kit/checks.js';

test('each of the twelve zodiac animals has five distinct, selectable elements', () => {
  const animals = new Set(ZODIAC.map(d => d.animal));
  assert.equal(animals.size, 12);
  for (const animal of animals) {
    const group = ZODIAC.filter(d => d.animal === animal);
    assert.deepEqual(group.map(d => d.element), ELEMENTS);
    for (const d of group) {
      assert.equal(zodiacScenes.find(s => s.id === d.id)?.name, d.label);
      assert.equal(sanitize({ 'scene.single': d.id })['scene.single'], d.id);
    }
  }
});

test('disabled animals remain excluded and new selections persist', () => {
  const first = sanitize({ 'scene.zodiac-rat.enabled': false });
  for (const d of ZODIAC.filter(d => d.animal === 'Rat')) assert.equal(first[`scene.${d.id}.enabled`], false);
  assert.equal(sanitize({ ...first, 'scene.zodiac-rat-fire.enabled': true })['scene.zodiac-rat-fire.enabled'], true);
});

test('the goat lands on the display clock before the dust is released', () => {
  const goat = zodiacScenes.find(d => d.id === 'zodiac-goat')!.create({ cols: 256, rows: 96, seed: 1, settings: {} });
  // The ledge timeline lands at 41.15238 s and starts 2.7 s into the route.
  assert.ok(Math.abs(goat.impactTime! - 38.45238) < 0.001);
});

test('the Earth Pig keeps its pink muzzle visible while rooting', () => {
  const pig = zodiacScenes.find(d => d.id === 'zodiac-pig-earth')!.create({ cols: 256, rows: 96, seed: 1, settings: {} });
  const g = makeGrid(256, 96);
  for (const t of [10, 40]) {
    pig.render(t, g);
    let pink = 0;
    for (let i = 0; i < g.glyph.length; i++) {
      if (pig.cv.tag[i] !== 1 || !g.glyph[i]) continue;
      const j = 3 * i, r = g.ink[j];
      if (r > 0.5 && r > 2 * g.ink[j + 1] && r > 1.6 * g.ink[j + 2]) pink++;
    }
    // The pond clipped these poses to 23 and 0 pink cells. Both now show over 230.
    assert.ok(pink > 100, `Pig rooting at ${t}s lost the pink muzzle (${pink} cells)`);
  }
});

test('the horseshoe stays on the low post, clear of the rearing Water Horse', () => {
  const horse = zodiacScenes.find(d => d.id === 'zodiac-horse-water')!.create({ cols: 256, rows: 96, seed: 1, settings: {} });
  const g = makeGrid(256, 96);
  for (const t of [10, 24, 40, 56, 72, 88]) {
    horse.render(t, g);
    let silver = 0, cord = 0;
    for (let i = 0; i < g.glyph.length; i++) {
      if (horse.cv.tag[i] === 1 || !g.glyph[i]) continue;
      const x = i % g.cols, y = Math.floor(i / g.cols);
      const red = g.ink[i * 3], blue = g.ink[i * 3 + 2];
      if (x < 60 && y > 45 && red > 0.63 && blue > red && blue > 0.8) silver++;
      if (x > 190 && y < 16 && red > 0.6 && blue < red * 0.4) cord++;
    }
    // At 24s the old hanging iron had no silver in the post area and 65 cord cells above the horse.
    assert.ok(silver >= 200 && cord === 0, `Water Horse at ${t}s: ${silver} silver and ${cord} cord cells`);
  }
});

test('element clocks never reverse and close on the original timeline', () => {
  for (const e of ELEMENTS) {
    let last = -1;
    for (let frame = 0; frame < 3600; frame++) {
      const t = frame / 60, u = actionTime(t, 60, e);
      assert.ok(u > last && u < 60);
      assert.equal(actionTime(t + 60, 60, e), u);
      last = u;
    }
  }
});

const fast = { Rat: [-0.9, 0.1], Rabbit: [1.9, 3.1], Horse: [-1.6, 0.1],
  Snake: [-0.5, 0.5], Goat: [-1.4, 0.1], Monkey: [-0.2, 1.7] } as const;

for (const d of ZODIAC.filter(d => !d.native && !d.flying)) {
  test(`${d.label}: action stays visible through the effect`, () => {
    const scene = zodiacScenes.find(s => s.id === d.id)!;
    const a = scene.create({ cols: 256, rows: 96, seed: 1, settings: {} });
    assert.ok(a instanceof ElementScene);
    const g = makeGrid(256, 96);
    const [from, to] = d.animal in fast ? fast[d.animal as keyof typeof fast] : [0.3, 0.3];
    // Map the action interval back to the display clock, including the seeded gong hit.
    let samples = 0;
    for (let frame = 0; frame < a.loopSeconds * 60; frame++) {
      const t = frame / 60, age = actionTime(t, a.loopSeconds, d.element) - a.impactTime;
      if (age < from - 0.012 || age > to + 0.012) continue;
      a.render(t, g);
      samples++;
      const n = visibleHeroRows(g, a.cv.tag, 1);
      assert.ok(n >= 34, `${d.label}: only ${n} rows at ${t}s`);
    }
    assert.ok(samples > 0, 'sample the configured event');
  });
}
