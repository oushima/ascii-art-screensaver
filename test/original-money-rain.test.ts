// Original scene for this project (not derived from any other work).
import test from 'node:test';
import { costRatio } from './cpu-ratio.js';
import assert from 'node:assert/strict';
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/original/money-rain/index.ts';

const SIZES: [number, number][] = [[60, 40], [96, 106], [190, 106], [480, 106]];
const TIMES = [0, 7.3, 31.1];

test('money-rain: valid output at every size and time', () => {
  for (const [cols, rows] of SIZES) {
    const inst = scene.create({ cols, rows, seed: 1, settings: {} });
    const g = makeGrid(cols, rows);
    for (const t of TIMES) {
      inst.render(t, g);
      let lit = 0;
      for (let i = 0; i < cols * rows; i++) {
        assert.ok(g.glyph[i] <= 94, `glyph ${g.glyph[i]}`);
        if (g.glyph[i]) lit++;
      }
      for (let i = 0; i < g.ink.length; i++) assert.ok(Number.isFinite(g.ink[i]) && g.ink[i] >= 0 && g.ink[i] <= 1, `ink ${g.ink[i]} at ${i}`);
      const f = lit / (cols * rows);
      assert.ok(f > 0.03 && f < 0.9, `${cols}x${rows} t=${t}: lit ${f}`);
    }
  }
});

const same = (a: ReturnType<typeof makeGrid>, b: ReturnType<typeof makeGrid>) => {
  for (let i = 0; i < a.glyph.length; i++) if (a.glyph[i] !== b.glyph[i]) return false;
  for (let i = 0; i < a.ink.length; i++) if (a.ink[i] !== b.ink[i]) return false;
  return true;
};

test('money-rain: pure and periodic', () => {
  const cols = 190, rows = 106;
  const a = scene.create({ cols, rows, seed: 3, settings: {} });
  const b = scene.create({ cols, rows, seed: 3, settings: {} });
  const L = a.loopSeconds;
  assert.ok(L >= 30 && L <= 90);
  for (const t of TIMES) {
    const g1 = makeGrid(cols, rows), g2 = makeGrid(cols, rows), g3 = makeGrid(cols, rows);
    a.render(t, g1);
    a.render(t + L, g2);
    for (const u of [50.2, 3.3, 12.9]) b.render(u, g3);
    b.render(t, g3);
    assert.ok(same(g1, g2), `t=${t}: render(t) != render(t + loop)`);
    assert.ok(same(g1, g3), `t=${t}: depends on history`);
  }
});

test('money-rain: frame time at 190x106 (CPU time next to the Lujiazui pilot)', () => {
  const r = costRatio(scene);
  console.log(`money-rain costs ${r.toFixed(2)}x the pilot at 190x106`);
  assert.ok(r <= 5.2, `cost ${r}x the pilot`);
});

test('money-rain: no cell keeps the same lit glyph for 15 s or more', () => {
  const cols = 190, rows = 106;
  const inst = scene.create({ cols, rows, seed: 1, settings: {} });
  const L = inst.loopSeconds, dt = 0.5, n = Math.round(L / dt);
  const g = makeGrid(cols, rows);
  const N = cols * rows;
  const frames = new Uint8Array(n * N);
  for (let k = 0; k < n; k++) { inst.render(k * dt, g); frames.set(g.glyph, k * N); }
  let longest = 0;
  for (let i = 0; i < N; i++) {
    // runs over a doubled loop so a run across the seam counts
    let run = 0;
    for (let k = 1; k < 2 * n; k++) {
      const a = frames[((k - 1) % n) * N + i], b = frames[(k % n) * N + i];
      if (a !== 0 && a === b) { run++; if (run > longest) longest = run; if (run >= n) break; } else run = 0;
    }
  }
  console.log(`money-rain longest static run ${(longest * dt).toFixed(1)} s`);
  assert.ok(longest * dt < 15, `static for ${longest * dt} s`);
});
