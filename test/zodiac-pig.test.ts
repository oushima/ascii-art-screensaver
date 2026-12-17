// Original scene for this project (not derived from any other work).
import test from 'node:test';
import { costRatio } from './cpu-ratio.js';
import assert from 'node:assert/strict';
import { makeGrid, type SceneDef } from '../src/scenes/scene.js';
import { scene } from '../src/scenes/zodiac/zodiac-pig/index.js';
import { Raster } from '../src/scenes/dragon/raster.js';
import { Cam } from '../src/scenes/zodiac/zodiac-rat/common.js';
import { Painter, type Mat } from '../src/scenes/zodiac/zodiac-rat/paint.js';

test('skip lighting samples hidden by the same surface, but keep a closer point', () => {
  const r = new Raster(true), cam = new Cam(), grid = makeGrid(9, 9);
  const painter = new Painter(r);
  const coat: Mat = { dark: [0, 0, 0], mid: [0.6, 0.3, 0.1], light: [1, 1, 1], rim: [1, 1, 1], gain: 1, hatch: 0 };
  cam.begin(r, grid);
  painter.setup(cam, grid.cols, grid.rows, 0);
  let shaded = 0;
  painter.shade = () => { shaded++; return 1; };
  const sample = (z: number) => painter.surf(0, 0, z, 0, 0, -1, coat, 0, 0, 0, 1);
  r.curTag = 1;
  sample(0);
  r.curTag = 2;
  sample(0); sample(1);
  assert.equal(shaded, 1);
  assert.equal(r.tag[40], 1);
  sample(-1);
  assert.equal(shaded, 2);
  assert.equal(r.tag[40], 2);
});

function sceneChecks(def: SceneDef, id: string, name: string) {
  test(`${id}: id and name`, () => { assert.equal(def.id, id); assert.equal(def.name, name); });

  for (const [cols, rows] of [[60, 40], [96, 106], [190, 106], [480, 106]]) {
    test(`${id}: valid output at ${cols}x${rows}`, () => {
      const inst = def.create({ cols, rows, seed: 1, settings: {} });
      assert.ok(inst.loopSeconds >= 30 && inst.loopSeconds <= 90);
      const g = makeGrid(cols, rows);
      for (const t of [0, 7.3, 31.1]) {
        g.glyph.fill(7); g.ink.fill(0.5);
        inst.render(t, g);
        let lit = 0;
        for (let i = 0; i < g.glyph.length; i++) { assert.ok(g.glyph[i] <= 94); if (g.glyph[i]) lit++; }
        for (let i = 0; i < g.ink.length; i++) assert.ok(Number.isFinite(g.ink[i]) && g.ink[i] >= 0 && g.ink[i] <= 1, `ink ${g.ink[i]}`);
        const f = lit / g.glyph.length;
        assert.ok(f > 0.03 && f < 0.9, `lit fraction ${f} at t=${t}`);
      }
    });
  }

  test(`${id}: pure and periodic`, () => {
    const cols = 190, rows = 106;
    const a = def.create({ cols, rows, seed: 3, settings: {} });
    const b = def.create({ cols, rows, seed: 3, settings: {} });
    const ga = makeGrid(cols, rows), gb = makeGrid(cols, rows);
    for (const t of [4.2, 13.37]) {
      a.render(t, ga);
      for (const u of [50, 1.1, 22]) b.render(u, gb);
      b.render(t, gb);
      assert.deepEqual(gb.glyph, ga.glyph, 'history independent glyphs');
      assert.deepEqual(gb.ink, ga.ink, 'history independent ink');
      b.render(t + a.loopSeconds, gb);
      let dg = 0, di = 0;
      for (let i = 0; i < ga.glyph.length; i++) if (ga.glyph[i] !== gb.glyph[i]) dg++;
      for (let i = 0; i < ga.ink.length; i++) di = Math.max(di, Math.abs(ga.ink[i] - gb.ink[i]));
      assert.ok(dg === 0 && di < 1e-3, `loop closes: ${dg} glyph diffs, ink ${di}`);
    }
  });

  test(`${id}: the loop seam is smooth`, () => {
    const cols = 190, rows = 106, N = cols * rows;
    const inst = def.create({ cols, rows, seed: 1, settings: {} });
    const g = makeGrid(cols, rows);
    const diff = (t0: number, t1: number) => {
      inst.render(t0, g); const a = g.glyph.slice();
      inst.render(t1, g);
      let d = 0; for (let i = 0; i < N; i++) if (a[i] !== g.glyph[i]) d++;
      return d / N;
    };
    const L = inst.loopSeconds;
    const seam = diff(L - 0.001, 0);
    const normal = Math.max(diff(10, 10.001), diff(20, 20.001), diff(30, 30.001));
    console.log(`${id} seam change ${(seam * 100).toFixed(1)}% vs normal ${(normal * 100).toFixed(1)}%`);
    // the seam may differ a little more than a normal millisecond step (depth ties between coincident
    // surface points, the moon halo's third-of-a-second flicker), but nothing may jump
    assert.ok(seam < normal + 0.04, `seam ${seam} normal ${normal}`);
  });

  test(`${id}: frame time at 190x106 (CPU time next to the Lujiazui pilot)`, () => {
    const r = costRatio(def);
    console.log(`${id} costs ${r.toFixed(2)}x the pilot at 190x106 (about ${(r * 7.75).toFixed(1)} ms on a quiet machine)`);
    assert.ok(r <= 5.2, `cost ${r}x the pilot`);
  });

  test(`${id}: no cell keeps the same glyph lit for 20 s`, () => {
    const cols = 190, rows = 106, N = cols * rows;
    const inst = def.create({ cols, rows, seed: 1, settings: {} });
    const g = makeGrid(cols, rows);
    const L = inst.loopSeconds, dt = 0.5, steps = Math.round(L / dt);
    const frames: Uint8Array[] = [];
    for (let k = 0; k < steps; k++) { inst.render(k * dt, g); frames.push(g.glyph.slice()); }
    let worst = 0, at = -1;
    for (let i = 0; i < N; i++) {
      // runs over the loop twice so a run across the wrap counts whole
      let run = 0, prev = -1;
      for (let k = 0; k < 2 * steps; k++) {
        const v = frames[k % steps][i];
        if (v !== 0 && v === prev) { run++; if (run > worst) { worst = run; at = i; } } else run = 0;
        prev = v;
        if (run >= steps) break;
      }
    }
    const sec = worst * dt;
    console.log(`${id} longest static run ${sec.toFixed(1)} s at cell ${at % cols},${Math.floor(at / cols)}`);
    assert.ok(sec <= 20, `static ${sec}s`);
  });
}

sceneChecks(scene, 'zodiac-pig', 'Pig of Water');
