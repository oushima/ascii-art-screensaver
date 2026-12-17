import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameSlice, packRGB } from '../src/sim/frame-packets.js';

test('RGB packing retains saturating nearest-byte conversion', () => {
  const target = new Uint8Array(7);
  packRGB(Float32Array.from([-0.1, 0, 0.25, 0.5, 0.75, 1, 1.5]), target);
  assert.deepEqual([...target], [0, 0, 64, 128, 191, 255, 255]);
});

test('display packets reuse storage and clear areas exposed by integer drift', () => {
  const cols = 5, rows = 4;
  const glyph = Uint8Array.from({ length: cols * rows }, (_, i) => i + 1);
  const ink = Uint8Array.from({ length: cols * rows * 3 }, (_, i) => i + 1);
  const wash = Uint8Array.from(ink, (i) => 255 - i);
  const slice = new FrameSlice(cols, rows, { c0: 1, c1: 5, r0: 0, r1: 3 });
  const scratch = slice.read(glyph, ink, wash, 0, 0);
  for (const [x, y] of [[0, 0], [2, 1], [-2, -1], [5, 0], [0, -4], [1, -2], [0, 0]]) {
    const planes = slice.read(glyph, ink, wash, x, y);
    assert.equal(planes.glyph, scratch.glyph);
    assert.equal(planes.ink, scratch.ink);
    assert.equal(planes.wash, scratch.wash);
    for (let r = 0; r < slice.rows; r++) {
      for (let c = 0; c < slice.cols; c++) {
        const u = c + 1 - x, v = r - y;
        const inside = u >= 0 && u < cols && v >= 0 && v < rows;
        const from = v * cols + u, to = r * slice.cols + c;
        assert.equal(planes.glyph[to], inside ? glyph[from] : 0);
        for (let ch = 0; ch < 3; ch++) {
          assert.equal(planes.ink[to * 3 + ch], inside ? ink[from * 3 + ch] : 0);
          assert.equal(planes.wash![to * 3 + ch], inside ? wash[from * 3 + ch] : 0);
        }
      }
    }
  }
  assert.equal(slice.read(glyph, ink, undefined, 1, 2).wash, undefined);
  assert.equal(slice.read(glyph, ink, wash, 1, 2).wash, scratch.wash);
  const full = new FrameSlice(cols, rows, { c0: 0, c1: cols, r0: 0, r1: rows });
  const direct = full.read(glyph, ink, wash, 0, 0);
  assert.equal(direct.glyph, glyph);
  assert.equal(direct.ink, ink);
  assert.equal(direct.wash, wash);
});
