// Original scene for this project (not derived from any other work). Tests for the heartbeat scene.
import test from 'node:test';
import { costRatio } from './cpu-ratio.js';
import assert from 'node:assert/strict';
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/original/heartbeat/index.ts';

const SIZES: [number, number][] = [[60, 40], [96, 106], [190, 106], [480, 106]];
const TIMES = [0, 7.3, 31.1];

test('valid output at every size and time', () => {
  for (const [cols, rows] of SIZES) {
    const inst = scene.create({ cols, rows, seed: 1, settings: {} });
    const g = makeGrid(cols, rows);
    for (const t of TIMES) {
      inst.render(t, g);
      let lit = 0;
      for (let i = 0; i < g.glyph.length; i++) {
        assert.ok(g.glyph[i] <= 94, `glyph ${g.glyph[i]} at ${cols}x${rows} t=${t}`);
        if (g.glyph[i]) lit++;
      }
      for (let i = 0; i < g.ink.length; i++) assert.ok(Number.isFinite(g.ink[i]) && g.ink[i] >= 0 && g.ink[i] <= 1, `ink ${g.ink[i]} at ${cols}x${rows} t=${t}`);
      const f = lit / (cols * rows);
      assert.ok(f > 0.03 && f < 0.9, `${cols}x${rows} t=${t}: ${(f * 100).toFixed(1)}% lit`);
    }
  }
});

test('render is a pure function of t and closes after one loop', () => {
  const cols = 190, rows = 106;
  const a = scene.create({ cols, rows, seed: 3, settings: {} });
  const b = scene.create({ cols, rows, seed: 3, settings: {} });
  const L = a.loopSeconds;
  assert.ok(L >= 30 && L <= 90);
  const ga = makeGrid(cols, rows), gb = makeGrid(cols, rows);
  for (const t of [0.4, 12.7, 29.95, 44.2]) {
    a.render(t, ga);
    for (const u of [3.1, 50.2, 0.05]) b.render(u, gb); // other history first
    b.render(t + L, gb);
    assert.deepEqual(gb.glyph, ga.glyph, `glyphs differ at t=${t} vs t+loop`);
    for (let i = 0; i < ga.ink.length; i++) assert.ok(Math.abs(ga.ink[i] - gb.ink[i]) < 1e-5, `ink differs at t=${t}`);
    b.render(t, gb);
    assert.deepEqual(gb.glyph, ga.glyph, `glyphs differ at t=${t} after other renders`);
  }
});

test('frame time at 190x106 stays within budget (CPU time next to the Lujiazui pilot)', () => {
  const r = costRatio(scene);
  console.log(`costs ${r.toFixed(2)}x the pilot at 190x106`);
  assert.ok(r <= 5.2, `cost ${r}x the pilot`);
});

test('no cell holds the same glyph for more than 20 s (burn-in)', () => {
  const cols = 190, rows = 106;
  const inst = scene.create({ cols, rows, seed: 1, settings: {} });
  const L = inst.loopSeconds;
  const g = makeGrid(cols, rows);
  const n = cols * rows, step = 0.5, frames = Math.round(L / step);
  const last = new Uint8Array(n), run = new Float64Array(n), first = new Float64Array(n), firstGl = new Uint8Array(n);
  let longest = 0, where = -1;
  for (let f = 0; f < frames; f++) {
    inst.render(f * step, g);
    for (let i = 0; i < n; i++) {
      const gl = g.glyph[i];
      if (gl !== 0 && gl === last[i]) run[i] += step; else run[i] = 0;
      if (f === 0) { firstGl[i] = gl; first[i] = 0; }
      if (gl !== 0 && gl === firstGl[i] && first[i] === f * step) first[i] += step; // run from the loop start, for the wrap
      last[i] = gl;
      if (run[i] > longest) { longest = run[i]; where = i; }
    }
  }
  // runs that wrap past the end of the loop continue into the start
  for (let i = 0; i < n; i++) if (last[i] !== 0 && last[i] === firstGl[i]) { const w = run[i] + first[i]; if (w > longest) { longest = w; where = i; } }
  console.log(`longest static run ${longest.toFixed(1)} s at row ${Math.floor(where / cols)}, col ${where % cols}`);
  assert.ok(longest <= 20, `cell (${Math.floor(where / cols)}, ${where % cols}) static for ${longest} s`);
});
