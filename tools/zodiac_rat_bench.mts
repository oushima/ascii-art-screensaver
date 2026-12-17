// Original scene for this project (not derived from any other work).
// Warmed frame-time bench: median and worst of frames spread over the loop.
//   node --import tsx tools/zodiac_rat_bench.mts <zodiac-rat|zodiac-pig>
import { makeGrid } from '../src/scenes/scene.ts';
const id = process.argv[2] ?? 'zodiac-rat';
const mod = id === 'zodiac-rat' ? await import('../src/scenes/zodiac/zodiac-rat/index.ts') : await import('../src/scenes/zodiac/zodiac-pig/index.ts');
for (const [cols, rows] of [[96, 106], [190, 106], [480, 106]]) {
  const inst = mod.scene.create({ cols, rows, seed: 1, settings: {} });
  const g = makeGrid(cols, rows);
  for (let i = 0; i < 20; i++) inst.render(i * 0.77, g);
  const ms: number[] = [], cpu: number[] = [];
  const L = inst.loopSeconds;
  for (let i = 0; i < 96; i++) { const t = (i * L) / 96 + 0.013; const a = performance.now(); const c0 = process.cpuUsage(); inst.render(t, g); const c1 = process.cpuUsage(c0); ms.push(performance.now() - a); cpu.push((c1.user + c1.system) / 1000); }
  cpu.sort((a, b) => a - b);
  ms.sort((a, b) => a - b);
  console.log(`${id} ${cols}x${rows}: median ${ms[48].toFixed(1)} ms, p90 ${ms[86].toFixed(1)} ms, max ${ms[95].toFixed(1)} ms | cpu median ${cpu[48].toFixed(1)} p90 ${cpu[86].toFixed(1)} ms`);
}
