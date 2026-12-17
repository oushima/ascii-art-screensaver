import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENES } from '../src/scenes/all.ts';
import { SCENE_LIST } from '../src/shared/settings.ts';
import { makeGrid } from '../src/scenes/scene.ts';

test('every scene in the settings list is registered, and ids are unique', () => {
  const ids = SCENES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of SCENE_LIST) assert.ok(ids.includes(s.id), `${s.id} is in the settings list but not registered`);
});

for (const def of SCENES) {
  test(`${def.id}: renders valid grids at several sizes and times`, () => {
    for (const [cols, rows] of [[60, 40], [96, 106], [200, 96]] as const) {
      const inst = def.create({ cols, rows, seed: 9, settings: {} as never });
      const g = makeGrid(cols, rows);
      for (const t of [0, 3.3, 47.1]) {
        g.glyph.fill(0); g.ink.fill(0);
        inst.render(t, g);
        let lit = 0;
        for (let i = 0; i < g.glyph.length; i++) { assert.ok(g.glyph[i] <= 94, `${def.id} glyph ${g.glyph[i]}`); if (g.glyph[i]) lit++; }
        for (let i = 0; i < g.ink.length; i++) assert.ok(Number.isFinite(g.ink[i]), `${def.id} ink NaN at ${i}`);
        assert.ok(lit > 0, `${def.id} drew nothing at ${cols}x${rows} t=${t}`);
      }
      assert.ok(inst.loopSeconds > 0);
    }
  });
}
