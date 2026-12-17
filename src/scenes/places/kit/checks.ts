// Original scene for this project (not derived from any other work).
// Places kit: the brief's acceptance checks for a place scene, shared by every test/places-<id>.test.ts:
//   import test from 'node:test'; import assert from 'node:assert/strict';
//   import { placeChecks } from '../src/scenes/places/kit/checks.js';
//   import { scene } from '../src/scenes/places/<id>/index.js';
//   placeChecks(scene, '<id>', '<Name>', test, assert);
// Not imported by scenes (so not in the bundle).
import { makeGrid, type Grid, type SceneDef, type SceneInstance, type SceneOptions } from '../../scene.js';

type TestFn = (name: string, fn: () => void | Promise<void>) => unknown;
interface AssertLike { equal(a: unknown, b: unknown, m?: string): void; ok(v: unknown, m?: string): void; deepEqual(a: unknown, b: unknown, m?: string): void }

export interface CheckOptions {
  /** Median ms bound at 190x106 (generous so the test is stable; the brief's target is 15). Default 40. */
  maxMs?: number;
  /** CPU cost bound as a multiple of the Lujiazui pilot at 190x106. Default 3. */
  maxRatio?: number;
  /** Longest static bright run allowed (s). Default 15. */
  maxStatic?: number;
  /** Seed every output plane with invalid data to catch cells left over from the previous frame. */
  requireFullOverwrite?: boolean;
}

/** Count visible rows of the final, depth-tested subject. A lone glyph cannot extend the measurement. */
export function visibleHeroRows(grid: Grid, tags: ArrayLike<number>, tag: number) {
  const { cols, rows } = grid;
  let visibleRows = 0;
  for (let r = 0; r < rows; r++) {
    let cells = 0;
    for (let i = r * cols; i < (r + 1) * cols; i++) {
      if (tags[i] !== tag || !grid.glyph[i]) continue;
      const ink = i * 3;
      const visible = Math.max(grid.ink[ink], grid.ink[ink + 1], grid.ink[ink + 2]) * 255 >= 0.5;
      if (visible && ++cells === 2) {
        visibleRows++;
        break;
      }
    }
  }
  return visibleRows;
}

export function heroHeightCheck(
  scene: { create(o: SceneOptions): SceneInstance & { readonly cv: { readonly tag: ArrayLike<number> } } },
  hero: { name: string; tag: number; minimum: number; lookAlikes: readonly string[] },
  test: TestFn, assert: AssertLike,
) {
  test(`${hero.name}: covers at least ${hero.minimum * 100}% of frame height throughout the loop`, () => {
    // KEEP: measure the finished tags, ignoring lone glyphs and ink that packs to black.
    // Longmen's original Fengxian group occupied 11–19 rows and scored 0/6.
    // Default single-display grid for 1280x720 with the production 2:3 cell aspect.
    const cols = 256, rows = 96;
    const instance = scene.create({ cols, rows, seed: 1, settings: {} });
    const grid = makeGrid(cols, rows);
    let minimum = rows, at = 0;
    for (let t = 0; t < instance.loopSeconds; t += 0.5) {
      instance.render(t, grid);
      const visibleRows = visibleHeroRows(grid, instance.cv.tag, hero.tag);
      if (visibleRows < minimum) { minimum = visibleRows; at = t; }
    }
    console.log(`${hero.name} minimum height ${(minimum / rows * 100).toFixed(1)}% at ${at}s`);
    assert.ok(minimum / rows >= hero.minimum, `${hero.name}: ${minimum}/${rows} rows at ${at}s. Previous look-alikes: ${hero.lookAlikes.join(', ')}`);
  });
}

/** Valid output, purity, loop closure, seam, frame time and burn-in checks. */
export function placeChecks(def: SceneDef, id: string, name: string, test: TestFn, assert: AssertLike, o: CheckOptions = {}) {
  test(`${id}: id and name`, () => { assert.equal(def.id, id); assert.equal(def.name, name); });

  for (const [cols, rows] of [[60, 40], [96, 106], [190, 106], [480, 106]]) {
    test(`${id}: valid output at ${cols}x${rows}`, () => {
      const inst = def.create({ cols, rows, seed: 1, settings: {} });
      assert.ok(inst.loopSeconds >= 60 && inst.loopSeconds <= 120, `loop ${inst.loopSeconds}`);
      const g = makeGrid(cols, rows);
      for (const t of [0, 7.3, 31.1, inst.loopSeconds * 0.62]) {
        g.glyph.fill(o.requireFullOverwrite ? 255 : 7);
        g.ink.fill(o.requireFullOverwrite ? NaN : 0.5);
        if (o.requireFullOverwrite) (g.wash ??= new Float32Array(g.ink.length)).fill(NaN);
        inst.render(t, g);
        let lit = 0;
        for (let i = 0; i < g.glyph.length; i++) { assert.ok(g.glyph[i] <= 94); if (g.glyph[i]) lit++; }
        for (let i = 0; i < g.ink.length; i++) assert.ok(Number.isFinite(g.ink[i]) && g.ink[i] >= 0 && g.ink[i] <= 1, `ink ${g.ink[i]}`);
        if (g.wash) for (let i = 0; i < g.wash.length; i++) assert.ok(Number.isFinite(g.wash[i]) && g.wash[i] >= 0 && g.wash[i] <= 1.5, `wash ${g.wash[i]}`);
        const f = lit / g.glyph.length;
        assert.ok(f > 0.08 && f < 0.9, `lit fraction ${f} at t=${t}`);
      }
    });
  }

  test(`${id}: pure and periodic`, () => {
    const cols = 190, rows = 106;
    const a = def.create({ cols, rows, seed: 3, settings: {} });
    const b = def.create({ cols, rows, seed: 3, settings: {} });
    const ga = makeGrid(cols, rows), gb = makeGrid(cols, rows);
    for (const t of [4.2, 13.37, 47.9]) {
      a.render(t, ga);
      for (const u of [50, 1.1, 22]) b.render(u, gb);
      b.render(t, gb);
      assert.deepEqual(gb.glyph, ga.glyph, 'history independent glyphs');
      assert.deepEqual(gb.ink, ga.ink, 'history independent ink');
      assert.deepEqual(gb.wash, ga.wash, 'history independent wash');
      b.render(t + a.loopSeconds, gb);
      let dg = 0, di = 0;
      for (let i = 0; i < ga.glyph.length; i++) if (ga.glyph[i] !== gb.glyph[i]) dg++;
      for (let i = 0; i < ga.ink.length; i++) di = Math.max(di, Math.abs(ga.ink[i] - gb.ink[i]));
      assert.ok(dg === 0 && di < 1e-3, `loop closes: ${dg} glyph diffs, ink ${di}`);
    }
  });

  test(`${id}: no jump at the loop seam`, () => {
    const cols = 190, rows = 106;
    const inst = def.create({ cols, rows, seed: 1, settings: {} });
    const a = makeGrid(cols, rows), b = makeGrid(cols, rows);
    const L = inst.loopSeconds, dt = 1 / 30;
    // glyph changes and the summed colour change (ink and wash) between two frames 1/30 s apart
    const step = (t: number) => {
      inst.render(t - dt, a); const x = a.glyph.slice(), ia = a.ink.slice(), wa = a.wash ? a.wash.slice() : null;
      inst.render(t, b);
      let c = 0, ci = 0, cw = 0;
      for (let i = 0; i < x.length; i++) if (x[i] !== b.glyph[i]) c++;
      for (let i = 0; i < ia.length; i++) ci += Math.abs(ia[i] - b.ink[i]);
      if (wa && b.wash) for (let i = 0; i < wa.length; i++) cw += Math.abs(wa[i] - b.wash[i]);
      return [c, ci, cw];
    };
    const worst = [0, 0, 0];
    for (let k = 1; k <= 24; k++) { const s = step((k * L) / 25 + 0.004); for (let j = 0; j < 3; j++) worst[j] = Math.max(worst[j], s[j]); }
    const seam = step(L);
    console.log(`${id} seam step ${seam.map((v) => v.toFixed(0)).join('/')} (glyphs/ink/wash), largest ordinary step ${worst.map((v) => v.toFixed(0)).join('/')}`);
    assert.ok(seam[0] <= worst[0] * 1.5, `seam glyphs ${seam[0]} vs ${worst[0]}`);
    assert.ok(seam[1] <= worst[1] * 1.5 + 1, `seam ink ${seam[1]} vs ${worst[1]}`);
    assert.ok(seam[2] <= worst[2] * 1.5 + 1, `seam wash ${seam[2]} vs ${worst[2]}`);
  });

  test(`${id}: continuous across the seam (1e-4 s apart, like any other moment)`, () => {
    // catches anything that jumps at the loop end: counters without a modulo, ages that run backwards, noise
    // drifting along a non-periodic axis
    const cols = 190, rows = 106;
    const inst = def.create({ cols, rows, seed: 1, settings: {} });
    const a = makeGrid(cols, rows), b = makeGrid(cols, rows);
    const L = inst.loopSeconds;
    const diff = (t: number) => { inst.render(t - 1e-4, a); inst.render(t, b); let g = 0; for (let i = 0; i < a.glyph.length; i++) if (a.glyph[i] !== b.glyph[i]) g++; return g; };
    let mid = 0;
    for (const f of [0.21, 0.37, 0.58, 0.83]) mid = Math.max(mid, diff(L * f));
    const seam = diff(L);
    console.log(`${id} glyphs changing in 1e-4 s: seam ${seam}, mid-loop up to ${mid}`);
    assert.ok(seam <= Math.max(40, mid * 3), `seam ${seam} vs mid ${mid}`);
  });

  test(`${id}: frame time at 190x106 (CPU time next to the Lujiazui pilot, so machine load cancels out)`, async () => {
    // KEEP: measured as a ratio to the pilot in the same process (its quiet-machine cost is 7.5-8 ms at 190x106),
    // because wall-clock medians swung 10x under load and failed correct scenes. Bound: 3x the pilot (about 24 ms).
    const { scene: pilot } = await import('../china-lujiazui/index.js');
    const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
    const med = (d: SceneDef) => {
      const inst = d.create({ cols: 190, rows: 106, seed: 1, settings: {} });
      const g = makeGrid(190, 106);
      for (let i = 0; i < 6; i++) inst.render(i * 0.7, g);
      const v: number[] = [];
      for (let i = 0; i < 15; i++) { const a = cpu(); inst.render(10 + i * 2.37, g); v.push(cpu() - a); }
      v.sort((x, y) => x - y); return v[7];
    };
    let ratio = Infinity;
    for (let attempt = 0; attempt < 3 && ratio > (o.maxRatio ?? 3); attempt++) ratio = Math.min(ratio, med(def) / med(pilot));
    console.log(`${id} costs ${ratio.toFixed(2)}x the pilot at 190x106 (about ${(ratio * 7.75).toFixed(1)} ms on a quiet machine)`);
    assert.ok(ratio <= (o.maxRatio ?? 3), `cost ${ratio}x the pilot`);
  });

  const maxStatic = o.maxStatic ?? 15;
  test(`${id}: no bright cell stays the same for ${maxStatic} s`, () => {
    const r = staticRun(def, 190, 106);
    console.log(`${id} longest static bright run ${r.seconds.toFixed(1)} s at cell ${r.col},${r.row}`);
    assert.ok(r.seconds < maxStatic, `static ${r.seconds}s`);
  });
}

/**
 * The longest run (seconds, 0.5 s steps, wrapped over the loop) of a cell whose ink is bright (max channel > 0.3)
 * and keeps the same glyph and a similar colour. The brief wants < 15 s at 190x106.
 */
export function staticRun(def: SceneDef, cols: number, rows: number, seed = 1) {
  const N = cols * rows;
  const inst = def.create({ cols, rows, seed, settings: {} });
  const g: Grid = makeGrid(cols, rows);
  const L = inst.loopSeconds, dt = 0.5, steps = Math.round(L / dt);
  if (steps < 1 || !N) return { seconds: 0, col: -1, row: -1 };
  // KEEP: retain only the first and previous samples plus run lengths. A 120 s
  // loop at 190×106 needs 302,100 bytes here instead of 19,334,400 in saved frames.
  const prefix = new Uint16Array(N), run = new Uint16Array(N);
  const firstInk = new Uint8Array(N * 3);
  let prevInk = new Uint8Array(N * 3), nextInk = new Uint8Array(N * 3);
  inst.render(0, g);
  const firstGlyph = g.glyph.slice(), prevGlyph = g.glyph.slice();
  for (let j = 0; j < firstInk.length; j++) firstInk[j] = Math.round(g.ink[j] * 255);
  prevInk.set(firstInk);
  let worst = 0, at = -1;
  const same = (i: number, glyph: Uint8Array, ink: Uint8Array) => {
    if (glyph[i] === 0 || glyph[i] !== prevGlyph[i]) return false;
    const j = i * 3, r = ink[j], g = ink[j + 1], b = ink[j + 2];
    return Math.max(r, g, b) > 76
      && Math.abs(r - prevInk[j]) + Math.abs(g - prevInk[j + 1]) + Math.abs(b - prevInk[j + 2]) < 24;
  };
  for (let k = 1; k < steps; k++) {
    inst.render(k * dt, g);
    for (let j = 0; j < nextInk.length; j++) nextInk[j] = Math.round(g.ink[j] * 255);
    for (let i = 0; i < N; i++) {
      if (!same(i, g.glyph, nextInk)) { run[i] = 0; continue; }
      const n = ++run[i];
      if (prefix[i] === k - 1) prefix[i] = k;
      if (n > worst || (n === worst && i < at)) { worst = n; at = i; }
    }
    const packed = prevInk;
    prevInk = nextInk;
    nextInk = packed;
    prevGlyph.set(g.glyph);
  }
  // The last-to-first transition joins the suffix of the first pass to its prefix.
  // Cap runs that stay static for the entire loop at one loop.
  for (let i = 0; i < N; i++) {
    if (!same(i, firstGlyph, firstInk)) continue;
    const n = Math.min(steps, run[i] + 1 + prefix[i]);
    if (n > worst || (n === worst && i < at)) { worst = n; at = i; }
  }
  return at < 0 ? { seconds: 0, col: -1, row: -1 }
    : { seconds: worst * dt, col: at % cols, row: Math.floor(at / cols) };
}
