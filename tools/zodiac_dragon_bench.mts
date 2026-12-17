// Original scene for this project (not derived from any other work).
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/zodiac/zodiac-dragon/index.ts';
const [c, r] = process.argv.slice(2).map(Number);
const inst = scene.create({ cols: c, rows: r, seed: 1, settings: {} });
const g = makeGrid(c, r);
for (let i = 0; i < 10; i++) inst.render(i * 0.5, g);
const ms: number[] = [];
for (let i = 0; i < 30; i++) { const s = performance.now(); inst.render(10 + i * 1.37, g); ms.push(performance.now() - s); }
ms.sort((a, b) => a - b);
console.log(`${c}x${r} median ${ms[15].toFixed(1)} ms, min ${ms[0].toFixed(1)}`);
