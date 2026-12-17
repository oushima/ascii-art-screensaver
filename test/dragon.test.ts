// Original scene for this project (not derived from any other work).
import test from 'node:test';
import { costRatio } from './cpu-ratio.js';
import assert from 'node:assert/strict';
import { makeGrid } from '../src/scenes/scene.ts';
import { scene, dragons } from '../src/scenes/dragon/index.ts';
import { TagRaster, TAG_EYE, TAG_BODY, TAG_HEAD, TAG_PEARL } from '../src/scenes/dragon/tagraster.ts';
import { visibleHeroRows } from '../src/scenes/places/kit/checks.ts';
import { DRAGON_CYCLE, FLYING_DRAGONS } from '../src/shared/dragons.ts';
import { sanitize } from '../src/shared/settings.ts';
import { Director } from '../src/sim/director.ts';

const SIZES: [number, number][] = [[60, 40], [82, 96], [190, 106], [480, 106]];

test('dragon: valid output at four sizes', () => {
  for (const [cols, rows] of SIZES) {
    const inst = scene.create({ cols, rows, seed: 7, settings: {} });
    const g = makeGrid(cols, rows);
    for (const t of [0, 7.3, 31.1, 64.9]) {
      inst.render(t, g);
      let lit = 0;
      for (let i = 0; i < g.glyph.length; i++) { assert.ok(g.glyph[i] <= 94); if (g.glyph[i]) lit++; }
      for (let i = 0; i < g.ink.length; i++) assert.ok(Number.isFinite(g.ink[i]) && g.ink[i] >= 0 && g.ink[i] <= 1, `ink ${g.ink[i]} at ${i}`);
      const f = lit / g.glyph.length;
      assert.ok(f > 0.03 && f < 0.95, `${cols}x${rows} t=${t}: ${(100 * f).toFixed(1)}% lit`);
    }
  }
});

function same(a: ReturnType<typeof makeGrid>, b: ReturnType<typeof makeGrid>) {
  for (let i = 0; i < a.glyph.length; i++) if (a.glyph[i] !== b.glyph[i]) return `glyph differs at ${i}`;
  for (let i = 0; i < a.ink.length; i++) if (Math.abs(a.ink[i] - b.ink[i]) > 1e-5) return `ink differs at ${i}`;
  return '';
}

test('dragon: the loop closes, render(t) == render(t + 90)', () => {
  for (const [cols, rows] of [[190, 106], [82, 96]] as const) {
    const inst = scene.create({ cols, rows, seed: 3, settings: {} });
    assert.equal(inst.loopSeconds, 90);
    const a = makeGrid(cols, rows), b = makeGrid(cols, rows);
    for (const t of [0, 12.4, 47.7, 89.9]) {
      inst.render(t, a); inst.render(t + 90, b);
      assert.equal(same(a, b), '', `${cols}x${rows} t=${t}`);
    }
  }
  const inst = scene.create({ cols: 190, rows: 106, seed: 3, settings: {} });
  const a = makeGrid(190, 106), b = makeGrid(190, 106);
  inst.render(20, a); inst.render(110, b);
  for (let i = 0; i < a.glyph.length; i++) assert.equal(a.glyph[i], b.glyph[i]);
  inst.render(20 + 360, b);
  assert.equal(same(a, b), '');
});

test('dragon: render is a pure function of t', () => {
  const inst = scene.create({ cols: 190, rows: 106, seed: 5, settings: {} });
  const a = makeGrid(190, 106), b = makeGrid(190, 106);
  inst.render(33.3, a);
  for (const t of [80, 2, 51.7, 33.2]) inst.render(t, b);
  inst.render(33.3, b);
  assert.equal(same(a, b), '');
  const other = scene.create({ cols: 190, rows: 106, seed: 5, settings: {} });
  other.render(33.3, b);
  assert.equal(same(a, b), '');
});

test('dragon: settings switch off clouds and stars', () => {
  const inst = dragons[2].create({ cols: 190, rows: 106, seed: 5, settings: { 'dragon.clouds': false, 'dragon.stars': false } });
  const g = makeGrid(190, 106);
  inst.render(10, g);
  let lit = 0;
  for (let i = 0; i < g.glyph.length; i++) if (g.glyph[i]) lit++;
  assert.ok(lit > 500 && lit / g.glyph.length < 0.6);
});

test('dragon: frame time under 40 ms at 190x106 (CPU time next to the Lujiazui pilot)', () => {
  const r = costRatio(scene);
  console.log(`costs ${r.toFixed(2)}x the pilot at 190x106`);
  assert.ok(r <= 3, `cost ${r}x the pilot`);
});

test('saved colours select their own flying dragon and exclusions survive migration', () => {
  for (const { id, former } of FLYING_DRAGONS) {
    for (const enabled of [true, false]) {
      const result = sanitize({ 'scene.single': 'dragon', 'dragon.variant': former, 'scene.dragon.enabled': enabled });
      assert.equal(result['scene.single'], id);
      for (const d of dragons) assert.equal(result[`scene.${d.id}.enabled`], enabled && id === d.id);
      assert.deepEqual(sanitize(result), result);
    }
  }
});

test('the saved colour cycle visits each flying dragon once before repeating', () => {
  const settings = sanitize({ 'scene.mode': 'single', 'scene.single': 'dragon', 'dragon.variant': 'cycle', 'scene.minutes': 1 });
  assert.equal(settings['scene.single'], DRAGON_CYCLE);
  const director = new Director(60, 40, 1, settings, dragons, () => 0);
  const ids: string[] = [];
  for (let i = 0; i < 1100; i++) {
    const id = director.frame(0.25, false).sceneId;
    if (ids.at(-1) !== id) ids.push(id);
  }
  assert.deepEqual(ids, [...dragons.map(d => d.id), scene.id]);
});

test('successive strokes with exactly the same non-integer depth can overpaint', () => {
  const r = new TagRaster(10, 10, 10, 10);
  r.begin(makeGrid(10, 10));
  r.depth = 0.1;
  r.dot(5.5, 5.5, 1, 0xff0000);
  r.dot(5.5, 5.5, 1, 0x00ff00);
  assert.equal(r.g.ink[55 * 3 + 1], 1);
});

for (const d of dragons) {
  test(`${d.name}: visible eye, pearl and antlers through the chase`, () => {
    for (const [cols, rows] of [[256, 96], [81, 96], [60, 40]]) {
      const a = d.create({ cols, rows, seed: 1, settings: {} });
      const grid = makeGrid(cols, rows);
      for (let t = 0; t < a.loopSeconds; t += 0.5) {
        a.render(t, grid);
        assert.equal(a.cv.box.off, 0, `cropped head at ${cols}x${rows} ${t}s`);
        assert.ok(a.cv.tag.includes(TAG_EYE) && a.cv.tag.includes(TAG_PEARL), `missing eye or pearl at ${cols}x${rows} ${t}s`);
      }
    }
  });
  test(`${d.name}: no one-frame changes in the depth order of the limbs and mane`, () => {
    const a = d.create({ cols: 256, rows: 96, seed: 1, settings: {} });
    const grid = makeGrid(256, 96);
    for (const t of [0.21, 0.37, 0.58, 0.83].map(q => q * a.loopSeconds)) {
      a.render(t, grid);
      const old = grid.glyph.slice();
      a.render(t + 0.0001, grid);
      let changed = 0;
      for (let i = 0; i < old.length; i++) {
        const tag = a.cv.tag[i];
        if ((tag === TAG_BODY || tag === TAG_HEAD) && old[i] !== grid.glyph[i]) changed++;
      }
      assert.ok(changed <= 40, `${changed} glyphs changed at ${t}s`);
    }
  });
  test(`${d.name}: the most compact poses hold at full speed`, () => {
    const a = d.create({ cols: 256, rows: 96, seed: 1, settings: {} });
    const grid = makeGrid(256, 96);
    const at = { dragon: 8.5, 'dragon-fire': 70, 'dragon-water': 67, 'dragon-metal': 15.5 }[d.id];
    for (let k = -30; k <= 30; k++) {
      a.render(at + k / 120, grid);
      assert.ok(visibleHeroRows(grid, a.cv.tag, TAG_BODY) >= 34);
    }
  });
}
