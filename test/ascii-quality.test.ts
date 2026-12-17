import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { plan } from '../src/main/layout.js';
import { FrameSlice, packRGB } from '../src/sim/frame-packets.js';
import { SCENES } from '../src/scenes/all.js';
import { PLACES } from '../src/scenes/places/registry.js';
import { heroHeightCheck, placeChecks } from '../src/scenes/places/kit/checks.js';
import { makeGrid } from '../src/scenes/scene.js';
import { SCENE_LIST } from '../src/shared/settings.js';
import { ASCII_QUALITY_SCENES } from './ascii-quality-scenes.js';

// KEEP: compare with the frozen list. Deriving this from the live registry would let a new scene skip the checks.
const baseline: { id: string }[] = JSON.parse(readFileSync(new URL('../tools/blind/baseline-catalogue.json', import.meta.url), 'utf8'));
const legacy = new Set(baseline.map(({ id }) => id));
const registered = new Map(SCENES.map(scene => [scene.id, scene]));
const labels = new Map(SCENE_LIST.map(({ id, label }) => [id, label]));
const enrolled = new Set(ASCII_QUALITY_SCENES.map(({ scene }) => scene.id));
const monitors = [
  { id: 1, x: 0, y: 0, w: 641, h: 720, scale: 1 },
  { id: 2, x: 641, y: 0, w: 641, h: 720, scale: 2 },
];

test('every new ASCII scene is enrolled in the quality checks', () => {
  const placeDirectory = new URL('../src/scenes/places/', import.meta.url);
  const folders = readdirSync(placeDirectory, { withFileTypes: true }).filter(entry => entry.isDirectory()
    && entry.name !== 'kit' && existsSync(new URL(`${entry.name}/index.ts`, placeDirectory))).map(entry => entry.name).sort();
  assert.deepEqual(PLACES.map(scene => scene.id).sort(), folders, 'regenerate the places registry after adding a scene folder');
  assert.equal(registered.size, SCENES.length, 'duplicate runtime scene ID');
  assert.equal(labels.size, SCENE_LIST.length, 'duplicate scene picker ID');
  assert.equal(new Set(labels.values()).size, labels.size, 'duplicate display label prevents blind identification');
  assert.deepEqual([...registered.keys()].sort(), [...labels.keys()].sort(), 'runtime and picker scene IDs must agree');
  assert.equal(enrolled.size, ASCII_QUALITY_SCENES.length, 'duplicate quality enrollment');
  const missing = [...registered.keys()].filter(id => !legacy.has(id) && !enrolled.has(id));
  assert.deepEqual(missing, [], 'enroll each new scene in test/ascii-quality-scenes.ts');
});

for (const { scene, subject, subjectTag, lookAlikes } of ASCII_QUALITY_SCENES) {
  test(`${scene.id}: quality enrollment matches its runtime scene`, () => {
    assert.equal(registered.get(scene.id)?.create, scene.create, 'enroll the registered renderer');
    assert.ok(subject.trim(), 'name the subject');
    assert.ok(Number.isInteger(subjectTag) && subjectTag > 0 && subjectTag <= 255, 'use a dedicated canvas tag');
    assert.ok(lookAlikes.length > 0 && new Set(lookAlikes).size === lookAlikes.length, 'declare distinct look-alikes');
    for (const id of lookAlikes) assert.ok(id !== scene.id && labels.has(id), `invalid look-alike ${id}`);
  });
  placeChecks(scene, scene.id, scene.name, test, assert, { requireFullOverwrite: true });
  heroHeightCheck(scene, { name: subject, tag: subjectTag, minimum: 0.35,
    lookAlikes: lookAlikes.map(id => labels.get(id) ?? id) }, test, assert);
  test(`${scene.id}: adjoining displays receive the shared moving frame`, () => {
    const [canvas] = plan(monitors, 1, 'continuous', 96).canvases;
    const { cols, rows, windows } = canvas;
    const renderer = scene.create({ cols, rows, seed: 1, settings: {} });
    const grid = makeGrid(cols, rows);
    const ink = new Uint8Array(grid.ink.length), wash = new Uint8Array(grid.ink.length);
    const entire = new FrameSlice(cols, rows, { c0: 0, c1: cols, r0: 0, r1: rows });
    const slices = windows.map(window => ({ window, reader: new FrameSlice(cols, rows, window.slice) }));
    assert.ok(windows[0].slice.c1 > windows[1].slice.c0, 'include neighbouring cells for bloom');
    assert.ok(windows[1].phaseX % canvas.cellW > 0, 'exercise a fractional cell join');
    for (const [t, x, y] of [[5, -3, 2], [12, 0, 0], [28, 3, -2]]) {
      renderer.render(t, grid);
      packRGB(grid.ink, ink);
      if (grid.wash) packRGB(grid.wash, wash);
      const inputs = [grid.glyph, ink, grid.wash ? wash : undefined, x, y] as const;
      const full = entire.read(...inputs);
      for (const { window, reader } of slices) {
        const part = reader.read(...inputs);
        const { c0, c1, r0 } = window.slice;
        for (let row = 0; row < reader.rows; row++) {
          const first = (r0 + row) * cols + c0, end = first + c1 - c0;
          const offset = row * reader.cols, next = offset + reader.cols;
          assert.deepEqual(part.glyph.subarray(offset, next), full.glyph.subarray(first, end));
          assert.deepEqual(part.ink.subarray(offset * 3, next * 3), full.ink.subarray(first * 3, end * 3));
          assert.deepEqual(part.wash?.subarray(offset * 3, next * 3), full.wash?.subarray(first * 3, end * 3));
        }
      }
    }
  });
}
