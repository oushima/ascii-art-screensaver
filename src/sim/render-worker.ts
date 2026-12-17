// A worker thread that renders frames of one heavy scene on request. The scene is a pure function of
// time, so any worker can render any frame; the simulation presents them in order.
import { parentPort } from 'node:worker_threads';
import { SCENES } from '../scenes/all.js';
import { makeGrid } from '../scenes/scene.js';
import { packRGB } from './frame-packets.js';
import { mixInto } from './mix.js';
import type { Grid, SceneInstance } from '../scenes/scene.js';

let inst: SceneInstance | null = null;
let grid: Grid | null = null;
let grid2: Grid | null = null;
let key = '';
const port = parentPort!;

type In =
  | { type: 'init'; key: string; scene: string; cols: number; rows: number; seed: number; settings: Record<string, number | boolean | string> }
  | { type: 'render'; key: string; seq: number; t: number; t2: number; mix: number };

port.on('message', (m: In) => {
  if (m.type === 'init') {
    const def = SCENES.find((s) => s.id === m.scene);
    if (!def) return;
    inst = def.create({ cols: m.cols, rows: m.rows, seed: m.seed, settings: m.settings });
    grid = makeGrid(m.cols, m.rows);
    grid2 = makeGrid(m.cols, m.rows);
    key = m.key;
    port.postMessage({ type: 'ready', key, paint: inst.paint });
  } else if (m.type === 'render') {
    if (!inst || !grid || m.key !== key) { port.postMessage({ type: 'skip', seq: m.seq, key: m.key }); return; }
    grid.glyph.fill(0); grid.ink.fill(0); grid.wash?.fill(0);
    inst.render(m.t, grid);
    if (m.mix > 0 && grid2) {
      grid2.glyph.fill(0); grid2.ink.fill(0); grid2.wash?.fill(0);
      inst.render(m.t2, grid2);
      mixInto(grid, grid, grid2, m.mix);
    }
    const glyph = grid.glyph.slice();
    const ink = new Uint8Array(grid.ink.length);
    packRGB(grid.ink, ink);
    const wash = grid.wash ? new Uint8Array(grid.wash.length) : undefined;
    if (grid.wash && wash) packRGB(grid.wash, wash);
    port.postMessage({ type: 'frame', key, seq: m.seq, glyph, ink, wash, paint: inst.paint }, wash ? [glyph.buffer, ink.buffer, wash.buffer] as ArrayBuffer[] : [glyph.buffer, ink.buffer] as ArrayBuffer[]);
  }
});
