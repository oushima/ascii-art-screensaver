// Original scene for this project (not derived from any other work).
// Longest runs of a cell keeping the same lit glyph (anti burn-in helper): node --import tsx tools/zodiac_ox_static.mts <ox|goat> [cols rows seed]
import { makeGrid } from '../src/scenes/scene.ts';
const id = process.argv[2] ?? 'ox';
const { scene } = await import(`../src/scenes/zodiac/${id}/index.ts`);
const cols = +(process.argv[3] ?? 190), rows = +(process.argv[4] ?? 106), seed = +(process.argv[5] ?? 1);
const inst = scene.create({ cols, rows, seed, settings: {} });
const g = makeGrid(cols, rows);
const dt = 0.5, steps = Math.round(inst.loopSeconds / dt);
const frames: Uint8Array[] = [];
const t0 = performance.now();
for (let s = 0; s < steps; s++) { inst.render(s * dt, g); frames.push(g.glyph.slice()); }
const msPer = (performance.now() - t0) / steps;
const runs: [number, number, string][] = [];
for (let i = 0; i < cols * rows; i++) {
  let run = 0, best = 0, bs = 0;
  for (let s = 1; s < steps * 2; s++) {
    const v = frames[s % steps][i];
    if (v !== 0 && v === frames[(s - 1) % steps][i]) { run++; if (run > best) { best = run; bs = s; } } else run = 0;
  }
  if (best * dt > 8) runs.push([best * dt, i, String.fromCharCode(32 + frames[bs % steps][i]) + '@t' + ((bs % steps) * dt)]);
}
runs.sort((a, b) => b[0] - a[0]);
console.log(`${cols}x${rows} seed ${seed}: ${msPer.toFixed(1)} ms/frame; longest: ` + runs.slice(0, 12).map(([s, i, c]) => `${s}s @${i % cols},${Math.floor(i / cols)} '${c}'`).join('  '));
