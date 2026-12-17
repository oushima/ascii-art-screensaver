// Original scene for this project (not derived from any other work).
// Tests of the places kit: loop time, camera rays agreeing with projection (both projections), closed tracks,
// the time-of-day cycle, glyph thinning (no letters), mesh winding, and a typical kit scene (sky, terrain, water,
// 100 objects) that must be pure, periodic and fast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGrid, type Grid, type PaintStyle } from '../src/scenes/scene.js';
import { loopTime, rng } from '../src/scenes/places/kit/core.js';
import { Camera, LoopPath } from '../src/scenes/places/kit/camera.js';
import { Canvas, thinGlyph } from '../src/scenes/places/kit/canvas.js';
import { MOODS, Timeline } from '../src/scenes/places/kit/tod.js';
import { Sky, atmosphere } from '../src/scenes/places/kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../src/scenes/places/kit/terrain.js';
import { Water } from '../src/scenes/places/kit/water.js';
import { Mesh, mat } from '../src/scenes/places/kit/mesh.js';
import { Flora } from '../src/scenes/places/kit/flora.js';
import { glazedTile, hall, TILE_COLORS } from '../src/scenes/places/kit/arch.js';
import { flock } from '../src/scenes/places/kit/cast.js';
import { scene as pilot } from '../src/scenes/places/china-lujiazui/index.js';
import { staticRun } from '../src/scenes/places/kit/checks.js';

test('height bound follows an edited field, including a lowered summit', () => {
  const hf = new Heightfield(8, 1);
  assert.equal(hf.maxHeight, 0);
  hf.stamp(4, 4, 2, (q) => 5 - q);
  assert.equal(hf.maxHeight, 5);
  hf.each((_x, _z, height) => height - 8);
  assert.equal(hf.maxHeight, -3);
  hf.stamp(0, 0, 1, () => 2);
  assert.equal(hf.maxHeight, 2);
});

test('static runs join across the seam and cap at one loop', () => {
  const make = (states: number[]) => ({
    id: 'fixture', name: 'Fixture',
    create: () => ({
      loopSeconds: states.length * 0.5,
      paint: { near: 0, far: 0, rays: 0, nearRadius: 1, farRadius: 1, rayLength: 1 },
      render(t: number, g: Grid) {
        g.glyph.fill(states[t * 2]);
        g.ink.fill(0.5);
      },
    }),
  });
  assert.deepEqual(staticRun(make([7, 7, 0, 7]), 2, 1), { seconds: 1, col: 0, row: 0 });
  assert.deepEqual(staticRun(make([7, 7, 7, 7]), 1, 1), { seconds: 2, col: 0, row: 0 });
  assert.deepEqual(staticRun(make([0, 1, 0, 1]), 1, 1), { seconds: 0, col: -1, row: -1 });
});

test('loopTime: t and t + L give the same time, bit for bit', () => {
  const L = 97;
  for (let k = 0; k < 2000; k++) {
    const t = k * 0.0371 + 0.013;
    assert.equal(loopTime(t + L, L), loopTime(t, L));
    assert.equal(loopTime(t + 5 * L, L), loopTime(t, L));
    const v = loopTime(t, L);
    assert.ok(v >= 0 && v < L);
  }
});

test('camera: project(eye + s * ray(c, r)) lands in cell (c, r) at depth s, rectilinear and cylindrical', () => {
  for (const [cols, rows] of [[60, 40], [96, 106], [190, 106], [480, 106], [768, 96]]) {
    const cam = new Camera(cols, rows, { vfov: 40, minHFov: 50 });
    cam.set(12, 30, -40, 0.7, 0.2, 0.05);
    for (const [c, r] of [[0, 0], [cols - 1, rows - 1], [cols >> 1, rows >> 1], [3, rows - 2], [cols - 5, 7]]) {
      cam.ray(c, r);
      for (const s of [3, 50, 900]) {
        assert.ok(cam.project(cam.ex + cam.dx * s, cam.ey + cam.dy * s, cam.ez + cam.dz * s));
        assert.ok(Math.abs(cam.sx - (c + 0.5)) < 1e-4 && Math.abs(cam.sy - (r + 0.5)) < 1e-4, `${cols}x${rows} cell ${c},${r}: ${cam.sx},${cam.sy}`);
        assert.ok(Math.abs(cam.sd - s) < 1e-5 * s, `depth ${cam.sd} vs ${s}`);
      }
    }
    assert.equal(cam.cyl, (cols * 12) / (rows * 18) > 2.2);
    if (cam.cyl) assert.ok(cam.hfov <= (150 * Math.PI) / 180 + 1e-9, 'wide screens capped at 150 degrees');
  }
});

test('LoopPath and Timeline close over the loop', () => {
  const p = new LoopPath([[0, 0, 0], [10, 2, 5], [3, 1, 20], [-8, 0, 9]]);
  const a = new Float64Array(6), b = new Float64Array(6);
  p.at(0, a); p.at(1, b);
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-9);
  // constant speed: equal steps in phase are equal steps in distance
  const q = new Float64Array(6);
  let lo = 1e9, hi = 0;
  for (let k = 0; k < 100; k++) { p.at(k / 100, a); p.at((k + 1) / 100, q); const d = Math.hypot(q[0] - a[0], q[1] - a[1], q[2] - a[2]); lo = Math.min(lo, d); hi = Math.max(hi, d); }
  assert.ok(hi / lo < 1.05, `speed ratio ${hi / lo}`);
  const tl = new Timeline([{ at: 0, mood: MOODS.dusk }, { at: 0.5, mood: MOODS.night }], 80);
  const s0 = JSON.stringify(tl.at(0)), s1 = JSON.stringify(tl.at(loopTime(80, 80)));
  assert.equal(s0, s1);
});

test('thinGlyph never turns a symbol into a letter', () => {
  for (let g = 1; g < 95; g++) for (let a = 0; a <= 1; a += 0.1) {
    const ch = String.fromCharCode(thinGlyph(g, a) + 32);
    const src = String.fromCharCode(g + 32);
    if (thinGlyph(g, a) !== g) assert.ok(!/[A-Za-z]/.test(ch) || 'xo'.includes(ch), `${src} -> ${ch}`);
  }
});

test('mesh: a box seen from the front draws its front face (winding is outward)', () => {
  const P: PaintStyle = { near: 0.5, far: 0.5, rays: 0, nearRadius: 0.7, farRadius: 3, rayLength: 6 };
  const cv = new Canvas(P), g = makeGrid(80, 50);
  const cam = new Camera(80, 50, { vfov: 40 });
  cam.set(0, 2, -20, 0, 0);
  const m = new Mesh();
  let front = 0;
  m.box(0, 0, 0, 6, 4, 6, mat([0.8, 0.8, 0.8], undefined, { shade: (f) => { if (Math.abs(f.z + 3) < 1e-3) front++; } }));
  cv.begin(g);
  new Timeline([{ at: 0, mood: MOODS.day }], 60).at(0);
  m.draw(cv, cam, new Timeline([{ at: 0, mood: MOODS.day }], 60).at(0), 0);
  assert.ok(front > 20, `front cells ${front}`);
});

/** A typical kit scene: sky with clouds, a heightfield, water, a hall, 60 trees and a flock (100+ objects). */
function typicalScene(cols: number, rows: number) {
  const L = 90;
  const P: PaintStyle = { near: 0.55, far: 0.5, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
  const cv = new Canvas(P), cam = new Camera(cols, rows, { vfov: 38, minHFov: 50 });
  const tod = new Timeline([{ at: 0, mood: MOODS.golden }, { at: 0.4, mood: MOODS.dusk }, { at: 0.7, mood: MOODS.night }], L);
  const sky = new Sky(L, { clouds: [{ alt: 800, scale: 500, cover: 0.4, drift: 1 }] });
  const hf = new Heightfield(256, 8, -1024, -200);
  hf.each((x, z) => (Math.abs(x) < 60 ? -2 : 2));
  const r = rng(5);
  for (let k = 0; k < 40; k++) hf.karst((r() - 0.5) * 1800, 200 + r() * 1400, 60 + r() * 60, 90 + r() * 80, k);
  hf.paint([TERRAIN_MATS.forest, TERRAIN_MATS.limestone], (_x, _z, _h, sl) => (sl > 0.8 ? 1 : 0));
  const water = new Water({ level: 0, body: [0.04, 0.12, 0.1] });
  const mesh = new Mesh();
  hall(mesh, { cx: 30, cz: 160, y0: 2, bays: 7, bayW: 4, depth: 14, colH: 5, tile: glazedTile(TILE_COLORS.green), eaves: 2 });
  const flora = new Flora();
  for (let k = 0; k < 60; k++) flora.add(k & 1 ? 'bamboo' : 'broadleaf', (r() < 0.5 ? -1 : 1) * (64 + r() * 30), 2, r() * 600, 8 + r() * 4, 0, k);
  const path = new LoopPath([[0, 5, -40], [20, 7, 20], [0, 6, 60], [-20, 5, 10]]);
  const p = new Float64Array(6);
  return {
    L,
    render(t: number, g: Grid) {
      const tt = loopTime(t, L);
      cv.begin(g);
      const s = tod.at(tt);
      path.at(tt / L, p);
      cam.set(p[0], p[1], p[2], 0.1 * Math.sin((2 * Math.PI * tt) / L), 0.04);
      mesh.draw(cv, cam, s, tt);
      flora.draw(cv, cam, s, tt, L, 900);
      drawTerrain(cv, cam, hf, s, { waterLevel: 0, far: 2500 });
      atmosphere(cv, cam, s, tt, L, { mist: 0.5 }, false);
      water.draw(cv, cam, s, tt, L);
      sky.draw(cv, cam, s, tt);
      flock(cv, cam, tt, L, 20, 0, 60, 200, 30, [0.1, 0.1, 0.1]);
      atmosphere(cv, cam, s, tt, L, { mist: 0.5 });
      cv.outline([0.2, 0.2, 0.2], 1, 1.3, 2);
    },
  };
}

test('a typical kit scene is pure, periodic and fast at 190x106', () => {
  const a = typicalScene(190, 106), b = typicalScene(190, 106);
  const ga = makeGrid(190, 106), gb = makeGrid(190, 106);
  for (const t of [3.3, 41.7]) {
    a.render(t, ga);
    b.render(11, gb); b.render(t + a.L, gb);
    assert.deepEqual(gb.glyph, ga.glyph);
    assert.deepEqual(gb.ink, ga.ink);
    assert.deepEqual(gb.wash, ga.wash);
  }
  // CPU time next to the Lujiazui pilot, so machine load cancels out (quiet machine: 6.6 ms)
  const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
  const med = (f: (t: number) => void) => { for (let i = 0; i < 6; i++) f(i); const v: number[] = []; for (let i = 0; i < 15; i++) { const s0 = cpu(); f(5 + i * 3.1); v.push(cpu() - s0); } v.sort((x, y) => x - y); return v[7]; };
  const pg = makeGrid(190, 106), pi = pilot.create({ cols: 190, rows: 106, seed: 1, settings: {} });
  let ratio = Infinity;
  for (let k = 0; k < 3 && ratio > 3; k++) ratio = Math.min(ratio, med((t) => a.render(t, ga)) / med((t) => pi.render(t, pg)));
  console.log(`typical kit scene: ${ratio.toFixed(2)}x the pilot at 190x106`);
  assert.ok(ratio <= 3, `cost ${ratio}x the pilot`);
});

test('flock closes the loop: birds at t and t + L are drawn identically (guard for the old sin(1.3 * phase) bob)', () => {
  const L = 90, cols = 120, rows = 70;
  const P: PaintStyle = { near: 0.55, far: 0.5, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
  const cv = new Canvas(P), cam = new Camera(cols, rows, { vfov: 38, minHFov: 50 });
  cam.set(0, 2, 0, 0, 0);
  const a = makeGrid(cols, rows), b = makeGrid(cols, rows);
  for (const t of [0, 3.7, 29.1, 61.3]) {
    cv.begin(a); flock(cv, cam, t, L, 24, 0, 4, 18, 6, [0.9, 0.9, 0.9], 3);
    cv.begin(b); flock(cv, cam, t + L, L, 24, 0, 4, 18, 6, [0.9, 0.9, 0.9], 3);
    let lit = 0; for (let i = 0; i < a.glyph.length; i++) if (a.glyph[i]) lit++;
    assert.ok(lit > 0, 'the test flock is in view');
    assert.deepEqual(b.glyph, a.glyph, `flock differs at t=${t} vs t+L`);
  }
});
