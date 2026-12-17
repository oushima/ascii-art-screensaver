// Original scene for this project (not derived from any other work).
import test from 'node:test';
import { costRatio } from './cpu-ratio.js';
import assert from 'node:assert/strict';
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/original/black-hole/index.ts';

const SIZES: [number, number][] = [[60, 40], [96, 106], [190, 106], [480, 106]];

test('black-hole: valid output at all sizes and times', () => {
  assert.equal(scene.id, 'black-hole');
  for (const [cols, rows] of SIZES) {
    const inst = scene.create({ cols, rows, seed: 1, settings: {} });
    assert.ok(inst.loopSeconds >= 30 && inst.loopSeconds <= 90);
    const g = makeGrid(cols, rows);
    for (const t of [0, 7.3, 31.1]) {
      inst.render(t, g);
      let lit = 0;
      for (let i = 0; i < cols * rows; i++) {
        assert.ok(g.glyph[i] <= 94, `glyph ${g.glyph[i]}`);
        if (g.glyph[i]) lit++;
        for (let k = 0; k < 3; k++) { const v = g.ink[i * 3 + k]; assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `ink ${v}`); }
      }
      const f = lit / (cols * rows);
      assert.ok(f > 0.03 && f < 0.9, `${cols}x${rows} t=${t} lit ${f}`);
    }
  }
});

test('black-hole: loops and is a pure function of t', () => {
  const cols = 190, rows = 106;
  const a = scene.create({ cols, rows, seed: 3, settings: {} });
  const b = scene.create({ cols, rows, seed: 3, settings: {} });
  const ga = makeGrid(cols, rows), gb = makeGrid(cols, rows);
  for (const t of [7.3, 31.1, 44.9]) {
    a.render(t, ga);
    for (const u of [2.2, 50.1, 13.7]) b.render(u, gb);
    b.render(t + a.loopSeconds, gb);
    assert.deepEqual(gb.glyph, ga.glyph, `loop at ${t}`);
    assert.deepEqual(gb.ink, ga.ink, `loop ink at ${t}`);
    b.render(t, gb);
    assert.deepEqual(gb.glyph, ga.glyph, `history at ${t}`);
    assert.deepEqual(gb.ink, ga.ink, `history ink at ${t}`);
  }
});

test('black-hole: frame time at 190x106 (CPU time next to the Lujiazui pilot)', () => {
  const r = costRatio(scene);
  console.log(`black-hole costs ${r.toFixed(2)}x the pilot at 190x106`);
  assert.ok(r <= 5.2, `cost ${r}x the pilot`);
});

test('black-hole: no cell keeps the same glyph and colour for 15 s', () => {
  const cols = 190, rows = 106, n = cols * rows;
  const inst = scene.create({ cols, rows, seed: 1, settings: {} });
  const g = makeGrid(cols, rows);
  const steps = Math.round(inst.loopSeconds / 0.5);
  const frames: Uint8Array[] = [];
  const inks: Float32Array[] = [];
  for (let s = 0; s < steps; s++) { inst.render(s * 0.5, g); frames.push(g.glyph.slice()); inks.push(g.ink.slice()); }
  const same = (a: number, b: number, i: number) => {
    if (frames[a][i] !== frames[b][i]) return false;
    for (let c = 0; c < 3; c++) if (Math.abs(inks[a][i * 3 + c] - inks[b][i * 3 + c]) > 0.04) return false;
    return true;
  };
  let worst = 0;
  for (let i = 0; i < n; i++) {
    if (frames[0][i] && frames.every((f, q) => same(q, 0, i))) worst = steps;
    for (let s0 = 0; s0 < steps; s0++) {
      const gl = frames[s0][i];
      if (!gl || same((s0 - 1 + steps) % steps, s0, i)) continue;
      let k = 1;
      while (k < steps && same((s0 + k) % steps, s0, i)) k++;
      if (k > worst) worst = k;
    }
  }
  assert.ok(worst * 0.5 < 15, `longest static run ${worst * 0.5} s`);
});

test('black-hole: no jump where the loop closes', () => {
  const cols = 190, rows = 106, n = cols * rows;
  const inst = scene.create({ cols, rows, seed: 1, settings: {} });
  const a = makeGrid(cols, rows), b = makeGrid(cols, rows), c = makeGrid(cols, rows);
  const d = 1 / 30, L = inst.loopSeconds;
  inst.render(L - d, a); inst.render(0, b); inst.render(d, c);
  let seam = 0, step = 0;
  for (let i = 0; i < n; i++) { if (a.glyph[i] !== b.glyph[i]) seam++; if (b.glyph[i] !== c.glyph[i]) step++; }
  assert.ok(seam <= step * 1.6 + 60, `seam ${seam} vs normal step ${step}`);
});
