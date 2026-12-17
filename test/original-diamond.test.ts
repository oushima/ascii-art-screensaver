// Original scene for this project (not derived from any other work).
import test from 'node:test';
import { costRatio } from './cpu-ratio.js';
import assert from 'node:assert/strict';
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/original/diamond/index.ts';

const SIZES: [number, number][] = [[60, 40], [96, 106], [190, 106], [480, 106]];

test('diamond: valid output at every size', () => {
  for (const [cols, rows] of SIZES) {
    const inst = scene.create({ cols, rows, seed: 1, settings: {} });
    const g = makeGrid(cols, rows);
    for (const t of [0, 7.3, 31.1]) {
      inst.render(t, g);
      let lit = 0;
      for (let i = 0; i < g.glyph.length; i++) {
        assert.ok(g.glyph[i] <= 94);
        if (g.glyph[i]) lit++;
      }
      for (let i = 0; i < g.ink.length; i++) assert.ok(Number.isFinite(g.ink[i]) && g.ink[i] >= 0 && g.ink[i] <= 1, `ink ${g.ink[i]}`);
      const f = lit / g.glyph.length;
      assert.ok(f > 0.03 && f < 0.9, `${cols}x${rows} t=${t}: ${(f * 100).toFixed(1)}% lit`);
    }
  }
});

test('diamond: pure in t and loops', () => {
  const cols = 190, rows = 106;
  const a = scene.create({ cols, rows, seed: 3, settings: {} });
  const b = scene.create({ cols, rows, seed: 3, settings: {} });
  const ga = makeGrid(cols, rows), gb = makeGrid(cols, rows), gc = makeGrid(cols, rows);
  for (const t of [4.2, 13.37, 47.9]) {
    a.render(t, ga);
    for (const u of [1, 30.5, 59.9]) b.render(u, gb);
    b.render(t, gb);
    a.render(t + a.loopSeconds, gc);
    assert.deepEqual(gb.glyph, ga.glyph);
    assert.deepEqual(gb.ink, ga.ink);
    assert.deepEqual(gc.glyph, ga.glyph);
    let d = 0;
    for (let i = 0; i < ga.ink.length; i++) d = Math.max(d, Math.abs(ga.ink[i] - gc.ink[i]));
    assert.ok(d < 1e-4, `loop ink diff ${d}`);
  }
});

test('diamond: frame time at 190x106 (CPU time next to the Lujiazui pilot)', () => {
  const r = costRatio(scene);
  console.log(`diamond costs ${r.toFixed(2)}x the pilot at 190x106`);
  assert.ok(r <= 5.2, `cost ${r}x the pilot`);
});

test('diamond: no cell keeps the same lit glyph for more than 20 s', () => {
  const cols = 190, rows = 106;
  const inst = scene.create({ cols, rows, seed: 1, settings: {} });
  const g = makeGrid(cols, rows);
  const n = cols * rows, dt = 0.5, steps = Math.round(inst.loopSeconds / dt);
  const frames: Uint8Array[] = [];
  for (let s = 0; s < steps; s++) { inst.render(s * dt, g); frames.push(g.glyph.slice()); }
  let worst = 0, where = -1;
  for (let i = 0; i < n; i++) {
    // runs over two laps so a run across the loop seam counts whole
    let run = 0;
    for (let s = 1; s < steps * 2; s++) {
      const v = frames[s % steps][i];
      if (v !== 0 && v === frames[(s - 1) % steps][i]) { run++; if (run > worst) { worst = run; where = i; } } else run = 0;
    }
  }
  console.log(`diamond longest static run ${(worst * dt).toFixed(1)} s at cell ${where % cols},${Math.floor(where / cols)}`);
  assert.ok(worst * dt < 15);
});

test('diamond: the loop seam does not jump', () => {
  for (const [cols, rows] of [[190, 106], [480, 106]] as [number, number][]) {
    const inst = scene.create({ cols, rows, seed: 2, settings: {} });
    const a = makeGrid(cols, rows), b = makeGrid(cols, rows);
    inst.render(inst.loopSeconds - 1e-4, a);
    inst.render(0, b);
    let d = 0;
    for (let i = 0; i < a.glyph.length; i++) if (a.glyph[i] !== b.glyph[i]) d++;
    console.log(`diamond seam ${cols}x${rows}: ${(d / a.glyph.length * 100).toFixed(3)}% glyphs differ`);
    assert.ok(d / a.glyph.length < 0.01);
  }
});
