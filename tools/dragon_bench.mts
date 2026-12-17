// Original scene for this project (not derived from any other work).
// Median render time of the dragon at the sizes that matter. Usage: node --import tsx tools/dragon_bench.mts
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/dragon/index.ts';

for (const [cols, rows] of [[190, 106], [256, 96], [82, 96], [480, 106], [768, 96]] as const) {
  const inst = scene.create({ cols, rows, seed: 3, settings: {} });
  const g = makeGrid(cols, rows);
  for (let i = 0; i < 20; i++) inst.render(i * 4.4, g); // warm up the JIT
  const ms: number[] = [];
  for (let i = 0; i < 180; i++) { const a = performance.now(); inst.render(i * 0.5, g); ms.push(performance.now() - a); }
  ms.sort((a, b) => a - b);
  console.log(`${cols}x${rows}: median ${ms[90].toFixed(2)} ms, p90 ${ms[162].toFixed(2)} ms, max ${ms[179].toFixed(2)} ms`);
}
