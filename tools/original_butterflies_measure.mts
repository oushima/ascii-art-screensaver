// Original scene for this project (not derived from any other work).
// Measure the hero over the loop: share of screen height it spans and its drawn area (cells), so
// edge-on slivers show up as dips. Usage: node --import tsx tools/original_butterflies_measure.mts <cols> <rows>
import { makeGrid, clearGrid } from '../src/scenes/scene.ts';
const [colsS, rowsS, which] = process.argv.slice(2);
const cols = +colsS, rows = +rowsS;
import * as modNs from '../src/scenes/original/butterflies/index.ts';
const mod: any = (modNs as any).scene ? modNs : (modNs as any).default;
const inst: any = mod.scene.create({ cols, rows, seed: 1, settings: {} });
const g = makeGrid(cols, rows);
const heroes = inst.flies;
const hero = heroes[0];
const L = inst.loopSeconds;
const hs: number[] = [], ws: number[] = [], areas: number[] = [];
let inFrame = 0, n = 0, eL = 0, eR = 0, eT = 0, eB = 0;
for (let t = 0; t < L; t += 0.25) {
  // full frame first so the camera is set, then the hero alone
  inst.render(t, g);
  clearGrid(g);
  inst.r.z.fill(1e9);
  hero.draw(inst.r, t);
  let r0 = rows, r1 = -1, c0 = cols, c1 = -1, a = 0, edge = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (g.glyph[r * cols + c]) { a++; if (r < r0) r0 = r; if (r > r1) r1 = r; if (c < c0) c0 = c; if (c > c1) c1 = c; if (c === 0 || c === cols - 1 || r === 0 || r === rows - 1) edge++; }
  if (c0 === 0) eL++; if (c1 === cols - 1) eR++; if (r0 === 0) eT++; if (r1 === rows - 1) eB++;
  hs.push(r1 >= r0 ? (r1 - r0 + 1) / rows : 0); ws.push(c1 >= c0 ? (c1 - c0 + 1) / cols : 0); areas.push(a);
  if (a > 0 && edge === 0) inFrame++;
  n++;
}
const med = (v: number[]) => [...v].sort((x, y) => x - y)[v.length >> 1];
const ma = med(areas);
const slim = areas.filter((a) => a < ma * 0.35).length;
console.log(`${cols}x${rows}: hero height median ${(med(hs) * 100).toFixed(0)}% (p10 ${([...hs].sort((x, y) => x - y)[Math.floor(n * 0.1)] * 100).toFixed(0)}%), width median ${(med(ws) * 100).toFixed(0)}%, area median ${ma} cells, frames under 35% of median area: ${slim}/${n} (${(slim * 0.25).toFixed(1)} s), fully in frame ${((inFrame / n) * 100).toFixed(0)}% (touching left ${eL}, right ${eR}, top ${eT}, bottom ${eB} of ${n})`);
