// One report for every registered scene: speed, lit %, longest static run, loop-seam jump.
// Usage: node --import tsx tools/report-all.mts [id ...] > report.txt
import { makeGrid } from '../src/scenes/scene.ts';
import { SCENES } from '../src/scenes/all.ts';

const only = process.argv.slice(2);
const COLS = 190, ROWS = 106;
const STEP = 0.5;
const DRIFT = 4; // the host's default drift, in letters
const driftAt = (c: number) => ({ ix: Math.floor(DRIFT * Math.sin((c / 97) * Math.PI * 2)), iy: Math.floor(DRIFT * 0.62 * Math.sin((c / 71) * Math.PI * 2 + 1.1)) });
const fmt = (n: number, d = 1) => n.toFixed(d).padStart(6);
console.log('scene           ms@190  ms@480  lit%  staticMax(s)  static>20s%(bright cells)  |with drift: max  >20s%|  seamΔ  frameΔ  seam/frame');
for (const def of SCENES) {
  if (only.length && !only.includes(def.id)) continue;
  const inst = def.create({ cols: COLS, rows: ROWS, seed: 3, settings: {} as never });
  const L = inst.loopSeconds;
  const g = makeGrid(COLS, ROWS), prev = makeGrid(COLS, ROWS);
  const n = COLS * ROWS;
  const run = new Float32Array(n), best = new Float32Array(n);
  const runD = new Float32Array(n), bestD = new Float32Array(n);
  const lastGlyphD = new Uint8Array(n), lastInkD = new Float32Array(n * 3);
  const lastGlyph = new Uint8Array(n), lastInk = new Float32Array(n * 3);
  const ms: number[] = [];
  let lit = 0, samples = 0;
  const horizon = Math.max(60, L);
  for (let t = 0; t < horizon; t += STEP) {
    g.glyph.fill(0); g.ink.fill(0); g.wash?.fill(0);
    const a = performance.now(); inst.render(t, g); ms.push(performance.now() - a);
    let l = 0;
    for (let i = 0; i < n; i++) {
      const gl = g.glyph[i];
      if (gl) l++;
      const brightI = gl && Math.max(g.ink[i * 3], g.ink[i * 3 + 1], g.ink[i * 3 + 2]) > 0.3;
      const same = brightI && gl === lastGlyph[i] && Math.abs(g.ink[i * 3] - lastInk[i * 3]) + Math.abs(g.ink[i * 3 + 1] - lastInk[i * 3 + 1]) + Math.abs(g.ink[i * 3 + 2] - lastInk[i * 3 + 2]) < 0.15;
      run[i] = same ? run[i] + STEP : 0;
      if (run[i] > best[i]) best[i] = run[i];
      lastGlyph[i] = gl; lastInk[i * 3] = g.ink[i * 3]; lastInk[i * 3 + 1] = g.ink[i * 3 + 1]; lastInk[i * 3 + 2] = g.ink[i * 3 + 2];
    }
    // the same, as the host shows it: the picture drifted by whole letters
    const { ix, iy } = driftAt(t);
    for (let r = 0; r < ROWS; r++) for (let c2 = 0; c2 < COLS; c2++) {
      const j = r * COLS + c2, sr = r - iy, sc = c2 - ix;
      const gl = sr >= 0 && sr < ROWS && sc >= 0 && sc < COLS ? g.glyph[sr * COLS + sc] : 0;
      const si = sr * COLS + sc;
      const bright = gl && Math.max(g.ink[si * 3], g.ink[si * 3 + 1], g.ink[si * 3 + 2]) > 0.3;
      const same = bright && gl === lastGlyphD[j] && Math.abs(g.ink[si * 3] - lastInkD[j * 3]) + Math.abs(g.ink[si * 3 + 1] - lastInkD[j * 3 + 1]) + Math.abs(g.ink[si * 3 + 2] - lastInkD[j * 3 + 2]) < 0.15;
      runD[j] = same ? runD[j] + STEP : 0;
      if (runD[j] > bestD[j]) bestD[j] = runD[j];
      lastGlyphD[j] = gl;
      if (gl) { lastInkD[j * 3] = g.ink[si * 3]; lastInkD[j * 3 + 1] = g.ink[si * 3 + 1]; lastInkD[j * 3 + 2] = g.ink[si * 3 + 2]; }
    }
    lit += l / n; samples++;
  }
  let staticMax = 0, over20 = 0, staticMaxD = 0, over20D = 0;
  for (let i = 0; i < n; i++) { if (best[i] > staticMax) staticMax = best[i]; if (best[i] > 20) over20++; if (bestD[i] > staticMaxD) staticMaxD = bestD[i]; if (bestD[i] > 20) over20D++; }
  // seam: difference across the wrap versus between ordinary neighbouring frames (1/30 s)
  const diff = (t1: number, t2: number) => {
    g.glyph.fill(0); g.ink.fill(0); g.wash?.fill(0); inst.render(t1, g);
    prev.glyph.fill(0); prev.ink.fill(0); prev.wash?.fill(0); inst.render(t2, prev);
    let d = 0; for (let i = 0; i < n; i++) if (g.glyph[i] !== prev.glyph[i]) d++;
    return d / n;
  };
  const seamD = diff(L - 1 / 30, L + 0.0001);
  const frameD = (diff(L * 0.3, L * 0.3 + 1 / 30) + diff(L * 0.6, L * 0.6 + 1 / 30)) / 2;
  // speed at 480
  const wide = def.create({ cols: 480, rows: ROWS, seed: 3, settings: {} as never });
  const gw = makeGrid(480, ROWS); const mw: number[] = [];
  for (let i = 0; i < 12; i++) { gw.glyph.fill(0); gw.ink.fill(0); gw.wash?.fill(0); const a = performance.now(); wide.render(1 + i * 0.7, gw); mw.push(performance.now() - a); }
  ms.sort((a, b) => a - b); mw.sort((a, b) => a - b);
  console.log(`${def.id.padEnd(15)} ${fmt(ms[ms.length >> 1])} ${fmt(mw[mw.length >> 1])} ${fmt(100 * lit / samples, 0)} ${fmt(staticMax)}      ${fmt(100 * over20 / n, 1)}   ${fmt(staticMaxD)} ${fmt(100 * over20D / n, 1)}   ${fmt(100 * seamD, 1)}  ${fmt(100 * frameD, 1)}  ${fmt(seamD / Math.max(frameD, 1e-4), 1)}`);
}
