// Runs scenes for the gallery previews off the main thread. One instance per channel (a tile or the
// full viewer); each frame request returns the finished glyph grid for that channel.
import { SCENES } from '../../scenes/all.js';
import { makeGrid } from '../../scenes/scene.js';
import type { Grid, SceneInstance, PaintStyle } from '../../scenes/scene.js';

interface Chan { inst: SceneInstance; grid: Grid; sceneId: string }
const chans = new Map<string, Chan>();
const ctx = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null };

type In =
  | { type: 'open'; chan: string; scene: string; cols: number; rows: number; seed: number; settings: Record<string, number | boolean | string> }
  | { type: 'frame'; chan: string; t: number }
  | { type: 'close'; chan: string };

ctx.onmessage = (e) => {
  const m = e.data as In;
  if (m.type === 'open') {
    const def = SCENES.find((s) => s.id === m.scene);
    if (!def) { ctx.postMessage({ type: 'error', chan: m.chan, message: `unknown scene ${m.scene}` }); return; }
    try {
      chans.set(m.chan, { inst: def.create({ cols: m.cols, rows: m.rows, seed: m.seed, settings: m.settings }), grid: makeGrid(m.cols, m.rows), sceneId: m.scene });
      ctx.postMessage({ type: 'opened', chan: m.chan });
    } catch (err) { ctx.postMessage({ type: 'error', chan: m.chan, message: String(err) }); }
  } else if (m.type === 'frame') {
    const c = chans.get(m.chan);
    if (!c) return;
    c.grid.glyph.fill(0); c.grid.ink.fill(0); c.grid.wash?.fill(0);
    try { c.inst.render(m.t, c.grid); } catch (err) { ctx.postMessage({ type: 'error', chan: m.chan, message: String(err) }); return; }
    const ink = new Uint8Array(c.grid.ink.length);
    for (let i = 0; i < ink.length; i++) { const v = c.grid.ink[i] * 255; ink[i] = v < 0 ? 0 : v > 255 ? 255 : v; }
    const glyph = c.grid.glyph.slice();
    const paint: PaintStyle = c.inst.paint;
    let wash: Uint8Array | undefined;
    if (c.grid.wash) { wash = new Uint8Array(c.grid.wash.length); for (let i = 0; i < wash.length; i++) { const v = c.grid.wash[i] * 255; wash[i] = v < 0 ? 0 : v > 255 ? 255 : v; } }
    ctx.postMessage({ type: 'frame', chan: m.chan, cols: c.grid.cols, rows: c.grid.rows, glyph, ink, wash, paint }, wash ? [glyph.buffer, ink.buffer, wash.buffer] : [glyph.buffer, ink.buffer]);
  } else if (m.type === 'close') chans.delete(m.chan);
};
