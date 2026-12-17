// Original scene for this project (not derived from any other work).
// Checks of the heartbeat scene across sizes: purity and loop closure, the longest static cell run
// (burn-in) and frame times over the whole loop. Usage:
//   node --import tsx tools/original_heartbeat_check.mts
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/original/heartbeat/index.ts';

const sizes: [number, number][] = [[60, 40], [90, 60], [96, 106], [190, 106], [480, 106]];
for (const [cols, rows] of sizes) {
  const a = scene.create({ cols, rows, seed: 9, settings: {} });
  const b = scene.create({ cols, rows, seed: 9, settings: {} });
  const L = a.loopSeconds;
  const ga = makeGrid(cols, rows), gb = makeGrid(cols, rows);
  let diffs = 0;
  for (const t of [0.4, 13.33, 29.95, 47.1]) {
    a.render(t, ga);
    b.render(t + 2 * L, gb); for (let i = 0; i < ga.glyph.length; i++) if (ga.glyph[i] !== gb.glyph[i]) diffs++;
    b.render(51.2, gb); b.render(t, gb); for (let i = 0; i < ga.glyph.length; i++) if (ga.glyph[i] !== gb.glyph[i]) diffs++;
  }
  // burn-in: longest run of the same lit glyph, sampled every 0.5 s over two loops (catches wraps)
  const n = cols * rows, last = new Uint8Array(n), run = new Float64Array(n);
  let longest = 0, where = 0, litMin = 1, litMax = 0;
  for (let f = 0; f < (2 * L) / 0.5; f++) {
    a.render(f * 0.5, ga);
    let lit = 0;
    for (let i = 0; i < n; i++) {
      const gl = ga.glyph[i];
      if (gl) lit++;
      run[i] = gl !== 0 && gl === last[i] ? run[i] + 0.5 : 0;
      last[i] = gl;
      if (run[i] > longest) { longest = run[i]; where = i; }
    }
    litMin = Math.min(litMin, lit / n); litMax = Math.max(litMax, lit / n);
  }
  // loop seam: the frame difference across the seam against the typical difference of neighbouring frames
  const dt = 1 / 30;
  const diff = (t0: number, t1: number) => { a.render(t0, ga); b.render(t1, gb); let d = 0; for (let i = 0; i < ga.glyph.length; i++) if (ga.glyph[i] !== gb.glyph[i]) d++; return d; };
  const seam = diff(L - dt, L);
  const nb: number[] = []; for (let k = 0; k < 24; k++) { const t0 = 1.3 + k * 2.41; nb.push(diff(t0, t0 + dt)); }
  nb.sort((x, y) => x - y);
  // hero height on screen over the loop (local height 2.23, with the beat swell), from its pose
  const A = a as unknown as { hero: { at(t: number): Float64Array; rh: { swell(t: number): number } } };
  const hs: number[] = [];
  for (let k = 0; k < 240; k++) { const t = k * L / 240; const p = A.hero.at(t); hs.push(p[6] * 2.23 * (1 + 0.055 * A.hero.rh.swell(t))); }
  hs.sort((x, y) => x - y);
  // timing over the loop
  const ms: number[] = [];
  for (let k = 0; k < 120; k++) { const t0 = performance.now(); a.render(k * (L / 120) + 0.013, ga); ms.push(performance.now() - t0); }
  ms.sort((x, y) => x - y);
  console.log(`${cols}x${rows}: purity/loop glyph diffs ${diffs}; seam diff ${seam} vs neighbour median ${nb[12]}; hero height min ${(hs[0] * 100).toFixed(0)}% median ${(hs[120] * 100).toFixed(0)}% max ${(hs[239] * 100).toFixed(0)}%; edge-on share ${((a as unknown as { edgeShare: number }).edgeShare * 100).toFixed(1)}%; longest static ${longest.toFixed(1)} s at (${Math.floor(where / cols)},${where % cols}) '${String.fromCharCode(32 + last[where])}'; lit ${(litMin * 100).toFixed(1)}..${(litMax * 100).toFixed(1)}%; ms median ${ms[60].toFixed(2)} p95 ${ms[113].toFixed(2)} max ${ms[119].toFixed(2)}`);
}
