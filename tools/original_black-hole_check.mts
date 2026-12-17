// Original scene for this project (not derived from any other work).
// Warm benchmark and burn-in check for an original scene. Usage:
//   node --import tsx tools/original_black-hole_check.mts <path to index.ts> [cols rows]
import { makeGrid } from '../src/scenes/scene.ts';
const mod = await import(new URL('../' + process.argv[2], import.meta.url).href);
const scene = mod.scene;
const sizes = process.argv[3] ? [[+process.argv[3], +process.argv[4]]] : [[190, 106], [480, 106]];
for (const [cols, rows] of sizes) {
  const inst = scene.create({ cols, rows, seed: 1, settings: {} });
  const g = makeGrid(cols, rows);
  for (let i = 0; i < 30; i++) inst.render(i * 0.37, g);
  const ms: number[] = [];
  for (let i = 0; i < 120; i++) { const a = performance.now(); inst.render(i * 0.413, g); ms.push(performance.now() - a); }
  ms.sort((a, b) => a - b);
  console.log(`${cols}x${rows}: median ${ms[60].toFixed(2)} ms, p90 ${ms[108].toFixed(2)} ms`);
}
{
  const cols = 190, rows = 106;
  const inst = scene.create({ cols, rows, seed: +(process.env.SEED ?? 1), settings: {} });
  const g = makeGrid(cols, rows);
  const L = inst.loopSeconds, n = cols * rows;
  const steps = Math.round(L / 0.5);
  const frames: Uint8Array[] = [];
  const inks: Float32Array[] = [];
  let lit = 0;
  for (let s = 0; s < steps; s++) { inst.render(s * 0.5, g); frames.push(g.glyph.slice()); inks.push(g.ink.slice()); for (let i = 0; i < n; i++) if (g.glyph[i]) lit++; }
  const bad = new Uint8Array(n);
  let worst = 0, wi = -1, hist = new Array(8).fill(0);
  for (let i = 0; i < n; i++) {
    // longest run of the same non-blank glyph, cyclic
    let best = frames[0][i] && frames.every((f, q) => same(frames, inks, q, 0, i)) ? steps : 0;
    for (let s0 = 0; s0 < steps; s0++) {
      const gl = frames[s0][i];
      if (!gl) continue;
      if (same(frames, inks, (s0 - 1 + steps) % steps, s0, i)) continue; // only start runs
      let k = 1;
      while (k < steps && same(frames, inks, (s0 + k) % steps, s0, i)) k++;
      if (k > best) best = k;
    }
    if (best >= steps) best = steps;
    const sec = best * 0.5;
    hist[Math.min(7, Math.floor(sec / 5))]++;
    if (sec > worst) { worst = sec; wi = i; }
    bad[i] = sec > 20 ? 1 : 0;
    if (sec >= 15 && process.env.LIST) console.log(`  r${Math.floor(i / cols)} c${i % cols} ${sec}s`);
  }
  console.log(`lit ${(100 * lit / (n * steps)).toFixed(1)}%  longest static run ${worst} s at row ${Math.floor(wi / cols)} col ${wi % cols} glyph '${String.fromCharCode(32 + frames[0][wi])}'`);
  console.log('runs histogram (5 s bins):', hist.join(' '));
  if (process.env.MAP) for (let r = 0; r < 106; r += 2) { let line = ''; for (let c = 0; c < 190; c += 2) { const k = bad[r * 190 + c] + bad[r * 190 + c + 1] + bad[(r + 1) * 190 + c] + bad[(r + 1) * 190 + c + 1]; line += k ? String(k) : '.'; } console.log(line); }
}

function same(f: Uint8Array[], k: Float32Array[], a: number, b: number, i: number) {
  if (f[a][i] !== f[b][i]) return false;
  for (let c = 0; c < 3; c++) if (Math.abs(k[a][i * 3 + c] - k[b][i * 3 + c]) > 0.04) return false;
  return true;
}
