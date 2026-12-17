// Original scene for this project (not derived from any other work).
// Load-robust frame timing: interleaves a scene with a reference pilot and reports the min and the 25th
// percentile per size (the machine is shared; medians swing with other jobs). Usage:
//   node --import tsx tools/places_china-shanghai-disneyland_bench.mts <scene id> [ref=china-lujiazui]
import { makeGrid, type SceneDef } from '../src/scenes/scene.ts';
const id = process.argv[2], ref = process.argv[3] ?? 'china-lujiazui';
const load = async (x: string) => ((await import(`../src/scenes/places/${x}/index.ts`)) as { scene: SceneDef }).scene;
const A = await load(id), B = await load(ref);
for (const [cols, rows] of [[190, 106], [480, 106], [768, 96]]) {
  const ia = A.create({ cols, rows, seed: 1, settings: {} }), ib = B.create({ cols, rows, seed: 1, settings: {} });
  const g = makeGrid(cols, rows);
  const ta: number[] = [], tb: number[] = [];
  for (let i = 0; i < 6; i++) { ia.render(i, g); ib.render(i, g); }
  for (let i = 0; i < 60; i++) {
    let s = performance.now(); ia.render(3 + (i * ia.loopSeconds) / 60, g); ta.push(performance.now() - s);
    s = performance.now(); ib.render(3 + (i * ib.loopSeconds) / 60, g); tb.push(performance.now() - s);
  }
  ta.sort((a, b) => a - b); tb.sort((a, b) => a - b);
  console.log(`${cols}x${rows}: ${id} min ${ta[0].toFixed(1)} p25 ${ta[15].toFixed(1)} p50 ${ta[30].toFixed(1)} | ${ref} min ${tb[0].toFixed(1)} p25 ${tb[15].toFixed(1)} p50 ${tb[30].toFixed(1)}`);
}
