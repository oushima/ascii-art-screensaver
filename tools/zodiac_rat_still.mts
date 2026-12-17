// Original scene for this project (not derived from any other work).
// Render stills of the zodiac water scenes. Usage:
//   node --import tsx tools/zodiac_rat_still.mts <zodiac-rat|zodiac-pig> <t[,t2,...]> <cols> <rows> <out-prefix>
import { makeGrid } from '../src/scenes/scene.ts';
import { scene as RAT } from '../src/scenes/zodiac/zodiac-rat/index.ts';
import { gridPng } from './zodiac_rat_png.mts';
const SCENES = [RAT];
try { SCENES.push((await import('../src/scenes/zodiac/zodiac-pig/index.ts')).scene); } catch { /* not yet */ }

const [id, tS, colsS, rowsS, out] = process.argv.slice(2);
const cols = +colsS, rows = +rowsS;
const def = SCENES.find((s) => s.id === id);
if (!def) throw new Error(`unknown scene ${id}`);
const a0 = performance.now();
const inst = def.create({ cols, rows, seed: 1, settings: {} as never });
console.log(`create ${(performance.now() - a0).toFixed(0)} ms`);
const g = makeGrid(cols, rows);
for (const ts of tS.split(',')) {
  const t = +ts;
  const ms: number[] = [];
  for (let i = 0; i < 5; i++) { const a = performance.now(); inst.render(t, g); ms.push(performance.now() - a); }
  let lit = 0; for (let i = 0; i < g.glyph.length; i++) if (g.glyph[i]) lit++;
  const file = `${out}-${ts}.png`;
  await gridPng(g, file);
  console.log(`${id} t=${t} ${cols}x${rows}: ${ms.sort((a, b) => a - b)[2].toFixed(1)} ms lit ${(lit / g.glyph.length * 100).toFixed(0)}% -> ${file}`);
}
