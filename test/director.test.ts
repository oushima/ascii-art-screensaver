import test from 'node:test';
import assert from 'node:assert/strict';
import { Director } from '../src/sim/director.ts';
import { defaults, sanitize } from '../src/shared/settings.ts';
import type { SceneDef } from '../src/scenes/scene.ts';
import { mulberry32 } from '../src/scenes/kit/math.ts';

const fake = (id: string): SceneDef => ({ id, name: id, create: () => ({ loopSeconds: 1, paint: { near: 0, far: 0, rays: 0, nearRadius: 1, farRadius: 1, rayLength: 1 }, render: (t, g) => { g.glyph[0] = 1; g.ink[0] = t; } }) });
const defs = [fake('clownfish'), fake('jellyfish'), fake('dragon')];
const mk = (patch: Record<string, unknown> = {}) => new Director(10, 10, 1, sanitize({ ...defaults(), 'scene.minutes': 1, 'scene.fadeSeconds': 2, ...patch }), defs, mulberry32(5));

test('shuffle never repeats a scene back to back and fades through black', () => {
  const d = mk();
  const seen: string[] = [];
  let minFade = 1;
  let last = '';
  for (let t = 0; t < 600; t += 0.25) {
    const f = d.frame(0.25);
    if (f.sceneId !== last) { seen.push(f.sceneId); last = f.sceneId; }
    minFade = Math.min(minFade, f.fade);
  }
  assert.ok(seen.length >= 8, `only ${seen.length} scenes in 10 minutes`);
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1]);
  assert.ok(minFade < 0.05, 'never faded out');
});

test('single mode stays on one scene', () => {
  const d = mk({ 'scene.mode': 'single', 'scene.single': 'dragon' });
  for (let t = 0; t < 300; t += 0.25) assert.equal(d.frame(0.25).sceneId, 'dragon');
});

test('sequence mode cycles in order and disabled scenes are skipped', () => {
  const d = mk({ 'scene.mode': 'sequence', 'scene.jellyfish.enabled': false });
  const seen: string[] = [];
  let last = '';
  for (let t = 0; t < 400; t += 0.25) { const f = d.frame(0.25); if (f.sceneId !== last) { seen.push(f.sceneId); last = f.sceneId; } }
  assert.ok(!seen.includes('jellyfish'));
  assert.deepEqual(seen.slice(0, 4), ['clownfish', 'dragon', 'clownfish', 'dragon']);
});

test('time scale speeds up the scene clock', () => {
  const d = mk({ timeScale: 200, 'scene.mode': 'single', 'scene.single': 'dragon' });
  d.frame(0.1);
  assert.ok(Math.abs(d.grid.ink[0] - 0.2) < 1e-6);
});

test('heavy scenes are not rendered by the director; it only advances their clock', () => {
  const heavy: SceneDef = { ...fake('dragon'), heavy: true, create: () => { throw new Error('must not be created in the director process'); } };
  const d = new Director(10, 10, 1, sanitize({ ...defaults(), 'scene.mode': 'single', 'scene.single': 'dragon' }), [heavy], mulberry32(1));
  const a = d.frame(0.1), b = d.frame(0.1);
  assert.equal(a.heavy, true);
  assert.ok(b.t > a.t && Math.abs(b.t - 0.2) < 1e-9);
  assert.equal(a.generation, b.generation);
});

import { loopPlan, mixInto } from '../src/sim/mix.ts';
import { makeGrid } from '../src/scenes/scene.ts';

test('loop restart: the dissolve ends exactly where the next cycle begins', () => {
  const L = 20, ov = 2, P = L - ov;
  // just before the wrap the picture is (almost) entirely the second frame, which is the next cycle's first frame
  const before = loopPlan(P - 1e-6, L, ov), after = loopPlan(P + 1e-6, L, ov);
  assert.ok(before.w > 0.999999);
  assert.ok(Math.abs(before.t2 - after.t) < 1e-4, `${before.t2} vs ${after.t}`);
  // the first cycle starts at 0, later ones at the overlap time
  assert.equal(loopPlan(0, L, ov).t, 0);
  assert.ok(Math.abs(loopPlan(P + 0.5, L, ov).t - (0.5 + ov)) < 1e-9);
  // no dissolve outside the last `ov` seconds of a cycle
  assert.equal(loopPlan(5, L, ov).w, 0);
  // off
  assert.deepEqual(loopPlan(7, L, 0), { t: 7, t2: 0, w: 0 });
});

test('dissolve is monotone and exact at the ends', () => {
  const a = makeGrid(30, 20), b = makeGrid(30, 20), d = makeGrid(30, 20);
  a.glyph.fill(1); b.glyph.fill(2);
  mixInto(d, a, b, 0); assert.ok(d.glyph.every((g) => g === 1));
  mixInto(d, a, b, 1); assert.ok(d.glyph.every((g) => g === 2));
  let prev = 0;
  for (const w of [0.1, 0.3, 0.5, 0.7, 0.9]) { mixInto(d, a, b, w); const n = d.glyph.filter((g) => g === 2).length; assert.ok(n >= prev); prev = n; }
});
