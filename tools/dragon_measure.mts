// Original scene for this project (not derived from any other work).
// Numbers for the dragon: head size and cropping over the loop, longest static run, loop seam, timing.
// Usage: node --import tsx tools/dragon_measure.mts [cols rows]
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/dragon/index.ts';

const sizes: [number, number][] = process.argv[2] ? [[+process.argv[2], +process.argv[3]]] : [[256, 96], [82, 96], [768, 96], [190, 106]];
for (const [cols, rows] of sizes) {
  const inst: any = scene.create({ cols, rows, seed: 1, settings: { 'dragon.variant': 'jade' } });
  const g = makeGrid(cols, rows);
  const hs: number[] = [], hero: number[] = []; let cropped = 0, n = 0, run = 0, maxRun = 0;
  for (let t = 0; t < 90; t += 0.5) {
    inst.render(t, g);
    const b = inst.r.box;
    hs.push((b.r1 - b.r0 + 1) / rows);
    // hero: rows that hold any part of the dragon or pearl (cells with depth)
    let top = rows, bot = -1;
    for (let i = 0; i < cols * rows; i++) if (inst.r.z[i] < 1e8 && g.glyph[i]) { const rr = Math.floor(i / cols); if (rr < top) top = rr; if (rr > bot) bot = rr; }
    hero.push((bot - top + 1) / rows);
    if (b.off / Math.max(1, b.off + b.on) > 0.08) { cropped++; run += 0.5; maxRun = Math.max(maxRun, run); } else run = 0;
    n++;
  }
  hs.sort((a, b) => a - b); hero.sort((a, b) => a - b);
  console.log(`${cols}x${rows}: head height median ${(100 * hs[n >> 1]).toFixed(0)}% (p10 ${(100 * hs[Math.floor(n * 0.1)]).toFixed(0)}%, p90 ${(100 * hs[Math.floor(n * 0.9)]).toFixed(0)}%) of rows; head >8% off-screen ${(100 * cropped / n).toFixed(0)}% of the loop, longest ${maxRun}s; hero height median ${(100 * hero[n >> 1]).toFixed(0)}% (p10 ${(100 * hero[Math.floor(n * 0.1)]).toFixed(0)}%)`);
}
// longest static run at 190x106, sampled every 0.5 s over the loop (same glyph, similar colour)
{
  const cols = 190, rows = 106;
  const inst = scene.create({ cols, rows, seed: 1, settings: { 'dragon.variant': 'jade' } });
  const g = makeGrid(cols, rows);
  const lastG = new Uint8Array(cols * rows), lastC = new Float32Array(cols * rows * 3), runs = new Float32Array(cols * rows);
  let worst = 0, worstI = 0, worstG = 0, worstT = 0;
  for (let k = 0; k < 2 * 180; k++) { // two laps so runs across the seam count
    inst.render(k * 0.5, g);
    for (let i = 0; i < cols * rows; i++) {
      const same = g.glyph[i] !== 0 && g.glyph[i] === lastG[i] && Math.abs(g.ink[i * 3] - lastC[i * 3]) + Math.abs(g.ink[i * 3 + 1] - lastC[i * 3 + 1]) + Math.abs(g.ink[i * 3 + 2] - lastC[i * 3 + 2]) < 0.06;
      runs[i] = same ? runs[i] + 0.5 : 0;
      if (runs[i] > worst) { worst = runs[i]; worstI = i; worstG = g.glyph[i]; worstT = k * 0.5; }
      lastG[i] = g.glyph[i]; lastC[i * 3] = g.ink[i * 3]; lastC[i * 3 + 1] = g.ink[i * 3 + 1]; lastC[i * 3 + 2] = g.ink[i * 3 + 2];
    }
  }
  console.log(`190x106: longest static run ${worst}s (cell ${worstI % cols},${Math.floor(worstI / cols)} '${String.fromCharCode(32 + worstG)}' ending at t=${worstT})`);
  // loop seam vs neighbouring frames (1/30 s apart)
  const a = makeGrid(cols, rows), b = makeGrid(cols, rows);
  const diff = (t0: number, t1: number) => { inst.render(t0, a); inst.render(t1, b); let d = 0; for (let i = 0; i < cols * rows; i++) if (a.glyph[i] !== b.glyph[i]) d++; return d / (cols * rows); };
  const seam = diff(90 - 1 / 30, 90);
  const typ: number[] = []; for (let t = 3; t < 90; t += 7.1) typ.push(diff(t, t + 1 / 30));
  typ.sort((x, y) => x - y);
  console.log(`seam diff ${(100 * seam).toFixed(2)}% of cells vs neighbouring frames median ${(100 * typ[typ.length >> 1]).toFixed(2)}% (max ${(100 * typ[typ.length - 1]).toFixed(2)}%)`);
}
