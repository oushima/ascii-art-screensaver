import test from 'node:test';
import assert from 'node:assert/strict';
import { nature } from '../src/scenes/nature/index.js';
import { NATURE } from '../src/shared/nature.js';
import { makeGrid } from '../src/scenes/scene.js';
import { ASCII_QUALITY_SCENES } from './ascii-quality-scenes.js';
import { SUBJECT } from '../src/scenes/nature/stage.js';
import { visibleHeroRows } from '../src/scenes/places/kit/checks.js';

test('all 18 nature scenes have their own renderer and quality enrollment', () => {
  const entries = new Set(ASCII_QUALITY_SCENES.map(d => d.scene.create));
  assert.equal(new Set(nature.map(d => d.create)).size, 18);
  assert.deepEqual(nature.map(d => d.id), NATURE.map(d => d.id));
  for (const d of nature) assert.ok(entries.has(d.create), d.id);
});

test('the reef responds to every saved effect switch', () => {
  const options = { cols: 190, rows: 106, seed: 1 };
  const make = () => makeGrid(options.cols, options.rows);
  const a = nature[0].create({ ...options, settings: {} }), first = make(), second = make();
  for (const key of ['touch', 'plankton', 'shafts', 'glint', 'orbit', 'prey']) {
    const b = nature[0].create({ ...options, settings: { ['fx.' + key]: false } });
    let changes = false;
    for (const t of [0, 4, 7, 11]) {
      a.render(t, first); b.render(t, second);
      if (first.ink.some((v, i) => v !== second.ink[i])) { changes = true; break; }
    }
    assert.ok(changes, key);
  }
});

for (const d of nature.filter(x => ['hanabi', 'hanabi2', 'clownfish', 'jellyfish', 'seoul-night'].includes(x.id))) {
  test(`${d.name} remains visible through the most compact poses`, () => {
    const cv = d.create({ cols: 256, rows: 96, seed: 1, settings: {} });
    const grid = makeGrid(256, 96);
    let at = 0, least = 96;
    for (let sample = 0; sample < cv.loopSeconds * 2; sample++) {
      cv.render(sample / 2, grid);
      const n = visibleHeroRows(grid, cv.cv.tag, SUBJECT);
      if (n < least) { at = sample / 2; least = n; }
    }
    for (let sample = -30; sample <= 30; sample++) {
      const t = at + sample / 120;
      cv.render(t, grid);
      assert.ok(visibleHeroRows(grid, cv.cv.tag, SUBJECT) >= 34, `compact pose at ${t}s`);
    }
  });
}
