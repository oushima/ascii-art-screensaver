import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exactReadback, hasColour } from '../src/main/capture.js';

test('a blank display repaints the whole group exactly once at the same clock', async () => {
  const black = { toBitmap: () => Uint8Array.of(0, 0, 0, 255) };
  const visible = { toBitmap: () => Uint8Array.of(0, 0, 0, 255, 0, 1, 0, 255) };
  assert.ok(!hasColour(black.toBitmap()));
  assert.ok(hasColour(visible.toBitmap()));
  let paints = 0;
  const paint = async () => { paints++; };
  const rejected: number[] = [];
  const frames = await exactReadback(paint, async () => [visible, paints === 1 ? black : visible],
    (_, i) => rejected.push(i));
  assert.equal(paints, 2);
  assert.deepEqual(frames, [visible, visible]);
  assert.deepEqual(rejected, [1]);
  await assert.rejects(exactReadback(paint, async () => [black], () => {}), /Empty exact capture/);
  assert.equal(paints, 4);
});
