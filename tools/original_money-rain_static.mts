// Original scene for this project (not derived from any other work).
import { makeGrid } from '../src/scenes/scene.ts';
const which = process.argv[2];
const { scene } = await import(`../src/scenes/original/${which}/index.ts`);
const cols = 190, rows = 106;
const inst = scene.create({ cols, rows, seed: 1, settings: {} });
const L = inst.loopSeconds, dt = 0.5, n = Math.round(L / dt), N = cols * rows;
const g = makeGrid(cols, rows); const fr = new Uint8Array(n * N);
for (let k = 0; k < n; k++) { inst.render(k * dt, g); fr.set(g.glyph, k * N); }
const res: [number, number, string][] = [];
for (let i = 0; i < N; i++) { let run = 0, best = 0;
  for (let k = 1; k < 2 * n; k++) { const a = fr[((k - 1) % n) * N + i], b = fr[(k % n) * N + i]; if (a && a === b) { run++; best = Math.max(best, run); if (run >= n) break; } else run = 0; }
  if (best * dt > 10) res.push([best * dt, i, String.fromCharCode(32 + fr[i])]); }
res.sort((a, b) => b[0] - a[0]);
console.log(res.length, res.slice(0, 15).map(([s, i, c]) => `${s}s r${Math.floor(i / cols)} c${i % cols} '${c}'`).join('\n'));
