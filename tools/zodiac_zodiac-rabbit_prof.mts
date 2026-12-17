// Original scene for this project (not derived from any other work).
// Per-section timing of the rabbit scene. Usage: node --import tsx tools/zodiac_zodiac-rabbit_prof.mts <cols> <rows>
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/zodiac/zodiac-rabbit/index.ts';
const [cs, rs] = process.argv.slice(2);
const cols = +(cs ?? 190), rows = +(rs ?? 106);
const inst = scene.create({ cols, rows, seed: 1, settings: {} });
const g = makeGrid(cols, rows);
for (let i = 0; i < 10; i++) inst.render(i * 0.7, g);
const ms: number[] = [], cpu: number[] = [];
const N = 60;
for (let i = 0; i < N; i++) { const c0 = process.cpuUsage(); const a = performance.now(); inst.render(i * 0.79, g); ms.push(performance.now() - a); const c1 = process.cpuUsage(c0); cpu.push((c1.user + c1.system) / 1000); }
cpu.sort((a, b) => a - b);
ms.sort((a, b) => a - b);
console.log(`${cols}x${rows} median wall ${ms[N >> 1].toFixed(1)} ms, median cpu ${cpu[N >> 1].toFixed(1)} ms; max wall ${ms[N - 1].toFixed(1)}`);
