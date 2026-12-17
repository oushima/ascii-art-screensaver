// Original scene for this project (not derived from any other work).
// Loop seam check: glyph changes between the last frame and the first, against neighbouring frames. Usage: <scene>
import { makeGrid } from '../src/scenes/scene.ts';
const which = process.argv[2] ?? 'money-rain';
const { scene } = await import(`../src/scenes/original/${which}/index.ts`);
const inst = scene.create({ cols: 190, rows: 106, seed: 1, settings: {} });
const L = inst.loopSeconds, dt = 1 / 30;
const a = makeGrid(190, 106), b = makeGrid(190, 106);
const diff = (t0: number, t1: number) => { inst.render(t0, a); inst.render(t1, b); let n = 0; for (let i = 0; i < a.glyph.length; i++) if (a.glyph[i] !== b.glyph[i]) n++; return n; };
const seam = diff(L - dt, L);
const ds: number[] = []; for (let k = 0; k < 20; k++) { const t = 3 + k * 2.9; ds.push(diff(t, t + dt)); }
ds.sort((x, y) => x - y);
console.log(which, 'seam', seam, 'neighbour median', ds[10], 'max', ds[19]);
