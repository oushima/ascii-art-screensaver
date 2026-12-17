// Original scene for this project (not derived from any other work).
// Scan a loop for golden rim cells (helper for tuning the clover scene).
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/original/clover/index.ts';
const inst = scene.create({ cols: 190, rows: 106, seed: 1, settings: {} });
const g = makeGrid(190, 106);
const out: string[] = [];
for (let t = 0; t < inst.loopSeconds; t += 0.5) {
  inst.render(t, g);
  let n = 0;
  for (let i = 0; i < g.glyph.length; i++) if (g.ink[i * 3] > 0.8 && g.ink[i * 3 + 2] < 0.6 && g.ink[i * 3 + 1] > 0.6) n++;
  if (n) out.push(`${t}:${n}`);
}
console.log(out.join(' '));
