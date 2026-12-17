// Original scene for this project (not derived from any other work).
// Burn-in probe: lists the cells that keep one glyph lit longest over the loop (sampled every 0.5 s).
//   node --import tsx tools/zodiac_dragon_static.mts <cols> <rows> [top=10]
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/zodiac/zodiac-dragon/index.ts';
const [cS, rS, nS, sS] = process.argv.slice(2);
const cols = +cS, rows = +rS, top = +(nS ?? 10);
const inst = scene.create({ cols, rows, seed: sS ? +sS : 1, settings: {} });
const g = makeGrid(cols, rows);
const dt = 0.5, steps = Math.round(inst.loopSeconds / dt);
const frames: Uint8Array[] = [];
for (let k = 0; k < steps; k++) { inst.render(k * dt, g); frames.push(g.glyph.slice()); }
const best: [number, number, number, number][] = [];
for (let i = 0; i < cols * rows; i++) {
  let run = 0, prev = -1, worst = 0, end = 0;
  for (let k = 0; k < 2 * steps; k++) {
    const v = frames[k % steps][i];
    if (v !== 0 && v === prev) { run++; if (run > worst) { worst = run; end = k; } } else run = 0;
    prev = v;
    if (run >= steps) break;
  }
  best.push([worst * dt, i % cols, Math.floor(i / cols), end * dt]);
}
best.sort((a, b) => b[0] - a[0]);
for (const [s, c, r, e] of best.slice(0, top)) console.log(`${s.toFixed(1)} s at ${c},${r} ending t=${(e % inst.loopSeconds).toFixed(1)} glyph '${String.fromCharCode(32 + frames[0][r * cols + c])}'`);
