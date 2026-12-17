// Original scene for this project (not derived from any other work).
// Health check of a place scene: lit share over the loop at every test size, warm median ms per frame at
// 190x106, 480x106 and 768x96 (three monitors at the default detail), and the longest static bright cell
// (the brief's burn-in rule) with its position. Usage:
//   node --import tsx tools/places_check.mts <scene id> [--static] [--seed=N]
import { makeGrid, type SceneDef } from '../src/scenes/scene.ts';

const id = process.argv[2];
const doStatic = process.argv.includes('--static');
const seed = Number(process.argv.find((a) => a.startsWith('--seed='))?.slice(7) ?? 1);
const { scene } = (await import(`../src/scenes/places/${id}/index.ts`)) as { scene: SceneDef };

for (const [cols, rows] of [[60, 40], [96, 106], [190, 106], [480, 106], [768, 96]]) {
  const inst = scene.create({ cols, rows, seed, settings: {} });
  const g = makeGrid(cols, rows);
  const L = inst.loopSeconds;
  let lo = 1, hi = 0, loT = 0, hiT = 0;
  for (let k = 0; k < 24; k++) {
    const t = (k * L) / 24 + 0.31;
    inst.render(t, g);
    let lit = 0;
    for (let i = 0; i < g.glyph.length; i++) if (g.glyph[i]) lit++;
    const f = lit / g.glyph.length;
    if (f < lo) { lo = f; loT = t; } if (f > hi) { hi = f; hiT = t; }
  }
  let ms = '';
  if (cols >= 190) {
    for (let i = 0; i < 8; i++) inst.render(i * 1.1, g);
    const a: number[] = [];
    for (let i = 0; i < 40; i++) { const s = performance.now(); inst.render(3 + (i * L) / 40, g); a.push(performance.now() - s); }
    a.sort((x, y) => x - y);
    ms = `median ${a[20].toFixed(1)} ms, p90 ${a[36].toFixed(1)} ms`;
  }
  console.log(`${id} ${cols}x${rows}: lit ${(lo * 100).toFixed(1)}% (t=${loT.toFixed(1)}) .. ${(hi * 100).toFixed(1)}% (t=${hiT.toFixed(1)}) ${ms}`);
}

if (doStatic) {
  // longest run of a bright cell (max ink > 0.3) keeping the same glyph and a similar colour, 0.5 s steps, wrapped
  const cols = 190, rows = 106, N = cols * rows;
  const inst = scene.create({ cols, rows, seed, settings: {} });
  const g = makeGrid(cols, rows);
  const L = inst.loopSeconds, dt = 0.5, steps = Math.round(L / dt);
  const gl: Uint8Array[] = [], ink: Uint8Array[] = [];
  for (let k = 0; k < steps; k++) {
    inst.render(k * dt, g);
    gl.push(g.glyph.slice());
    const q = new Uint8Array(N * 3);
    for (let i = 0; i < N * 3; i++) q[i] = Math.round(g.ink[i] * 255);
    ink.push(q);
  }
  let worst = 0, at = -1, when = 0;
  for (let i = 0; i < N; i++) {
    let run = 0;
    for (let k = 1; k < 2 * steps; k++) {
      const a = (k - 1) % steps, b = k % steps;
      const bright = Math.max(ink[b][i * 3], ink[b][i * 3 + 1], ink[b][i * 3 + 2]) > 76;
      const same = gl[b][i] !== 0 && gl[b][i] === gl[a][i] && Math.abs(ink[b][i * 3] - ink[a][i * 3]) + Math.abs(ink[b][i * 3 + 1] - ink[a][i * 3 + 1]) + Math.abs(ink[b][i * 3 + 2] - ink[a][i * 3 + 2]) < 24;
      if (bright && same) { run++; if (run > worst) { worst = run; at = i; when = b * dt; } } else run = 0;
      if (run >= steps) break;
    }
  }
  console.log(`${id} longest static bright run ${(worst * dt).toFixed(1)} s at cell ${at % cols},${Math.floor(at / cols)} ending t=${when}`);
}
