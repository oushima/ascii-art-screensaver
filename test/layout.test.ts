import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, Disp, MARGIN } from '../src/main/layout.ts';

const A: Disp = { id: 1, x: 0, y: 0, w: 1920, h: 1080, scale: 1 };
const B: Disp = { id: 2, x: 1920, y: -200, w: 2560, h: 1440, scale: 2 };

test('continuous: slices tile the grid and cells line up across the seam', () => {
  const { canvases } = plan([A, B], 1, 'continuous', 96);
  assert.equal(canvases.length, 1);
  const c = canvases[0];
  const [wa, wb] = c.windows;
  // the seam is at x = 1920 DIP; the same global cell column covers it in both slices
  const seamCell = 1920 / c.cellW;
  assert.ok(wa.slice.c1 >= Math.floor(seamCell) + 1 - 1);
  assert.ok(wb.slice.c0 <= Math.floor(seamCell));
  // global pixel of a cell edge is identical computed from either window
  const colA = wa.slice.c1 - 1, colB = colA;
  const xFromA = wa.display.x - wa.phaseX + (colA - wa.slice.c0) * c.cellW;
  const xFromB = wb.display.x - wb.phaseX + (colB - wb.slice.c0) * c.cellW;
  assert.ok(Math.abs(xFromA - xFromB) < 1e-6, `${xFromA} vs ${xFromB}`);
  // each slice carries a margin of cells beyond its window; the phase is the window's offset inside the slice
  assert.ok(wa.phaseX >= 0 && wb.phaseX >= 0 && wb.phaseX < (MARGIN + 1) * c.cellW && wb.phaseY < (MARGIN + 1) * c.cellH);
  assert.ok(wb.slice.c0 <= Math.floor(seamCell) - MARGIN + 1);
});

test('primary and independent modes', () => {
  assert.equal(plan([A, B], 1, 'primary', 96).blank.length, 1);
  assert.equal(plan([A, B], 1, 'independent', 96).canvases.length, 2);
});
