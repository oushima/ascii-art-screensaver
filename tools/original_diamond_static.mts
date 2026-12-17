// Original scene for this project (not derived from any other work).
// List the cells that keep the same glyph longest (helper for the anti burn-in check).
import { makeGrid } from '../src/scenes/scene.ts';
const id = process.argv[2] ?? 'diamond';
const { scene } = await import(`../src/scenes/original/${id}/index.ts`);
const cols = +(process.argv[3] ?? 190), rows = +(process.argv[4] ?? 106), seed = +(process.argv[5] ?? 1);
const inst = scene.create({ cols, rows, seed, settings: {} });
const t0 = performance.now();
const g = makeGrid(cols, rows);
const dt = 0.5, steps = Math.round(inst.loopSeconds / dt);
const frames: Uint8Array[] = [];
for (let s = 0; s < steps; s++) { inst.render(s * dt, g); frames.push(g.glyph.slice()); }
const msPer = (performance.now() - t0) / steps;
const runs: [number, number, string][] = [];
for (let i = 0; i < cols * rows; i++) {
  let run = 0, best = 0;
  for (let s = 1; s < steps * 2; s++) {
    const v = frames[s % steps][i];
    if (v !== 0 && v === frames[(s - 1) % steps][i]) { run++; best = Math.max(best, run); } else run = 0;
  }
  if (best * dt > 12) runs.push([best * dt, i, String.fromCharCode(32 + frames[0][i])]);
}
runs.sort((a, b) => b[0] - a[0]);
console.log(`${cols}x${rows} seed ${seed}: ${msPer.toFixed(2)} ms/frame; longest: ` + runs.slice(0, 15).map(([s, i, c]) => `${s}s @${i % cols},${Math.floor(i / cols)}`).join('  '));
