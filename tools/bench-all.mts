// Median render time of every registered scene at a few grid sizes. Usage: node --import tsx tools/bench-all.mts
import { makeGrid } from '../src/scenes/scene.ts';
import { SCENES } from '../src/scenes/all.ts';
const sizes: [number, number][] = [[96, 106], [190, 106], [480, 106]];
for (const def of SCENES) {
  const row: string[] = [];
  for (const [cols, rows] of sizes) {
    const t0 = performance.now();
    const inst = def.create({ cols, rows, seed: 3, settings: {} as never });
    const create = performance.now() - t0;
    const g = makeGrid(cols, rows);
    const ms: number[] = [];
    for (let i = 0; i < 40; i++) { g.glyph.fill(0); g.ink.fill(0); const a = performance.now(); inst.render(1 + i / 30, g); ms.push(performance.now() - a); }
    ms.sort((a, b) => a - b);
    let lit = 0; for (let i = 0; i < g.glyph.length; i++) if (g.glyph[i]) lit++;
    row.push(`${cols}x${rows}: ${ms[20].toFixed(1)} ms (create ${create.toFixed(0)}, lit ${(100 * lit / g.glyph.length).toFixed(0)}%)`);
  }
  console.log(def.id.padEnd(14), row.join(' | '));
}
