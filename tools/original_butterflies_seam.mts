// Original scene for this project (not derived from any other work).
// Loop seam check: glyph changes between the last and first frame vs between neighbouring frames (30 fps).
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/original/butterflies/index.ts';
const cols = 190, rows = 106, dt = 1 / 30;
const inst = scene.create({ cols, rows, seed: 1, settings: {} });
const a = makeGrid(cols, rows), b = makeGrid(cols, rows);
const diff = (t0: number, t1: number) => { inst.render(t0, a); inst.render(t1, b); let d = 0; for (let i = 0; i < a.glyph.length; i++) if (a.glyph[i] !== b.glyph[i]) d++; return d; };
const L = inst.loopSeconds;
const ds: number[] = [];
for (let k = 0; k < 40; k++) { const t = (k + 0.5) * (L / 40); ds.push(diff(t, t + dt)); }
ds.sort((x, y) => x - y);
console.log(`${scene.id}: seam (t=${(L - dt).toFixed(3)} -> 0) ${diff(L - dt, 0)} cells changed; neighbouring frames median ${ds[20]}, range ${ds[0]}..${ds[39]}`);
