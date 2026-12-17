// Is render(t) a pure function of t? Compare a fresh instance with one that rendered other times first.
import { makeGrid } from '../src/scenes/scene.ts';
import { SCENES } from '../src/scenes/all.ts';
const ids = process.argv.slice(2);
for (const id of ids) {
  const def = SCENES.find((s) => s.id === id)!;
  const cols = 120, rows = 60;
  const a = def.create({ cols, rows, seed: 5, settings: {} as never });
  const b = def.create({ cols, rows, seed: 5, settings: {} as never });
  const ga = makeGrid(cols, rows), gb = makeGrid(cols, rows);
  for (const t of [1.0, 2.0, 7.5]) { gb.glyph.fill(0); gb.ink.fill(0); b.render(t, gb); }
  a.render(9.25, ga);
  gb.glyph.fill(0); gb.ink.fill(0); b.render(9.25, gb);
  let dg = 0, di = 0;
  for (let i = 0; i < ga.glyph.length; i++) if (ga.glyph[i] !== gb.glyph[i]) dg++;
  for (let i = 0; i < ga.ink.length; i++) di = Math.max(di, Math.abs(ga.ink[i] - gb.ink[i]));
  // and going back in time
  const c = def.create({ cols, rows, seed: 5, settings: {} as never });
  const gc = makeGrid(cols, rows);
  c.render(15, gc); gc.glyph.fill(0); gc.ink.fill(0); c.render(9.25, gc);
  let dc = 0; for (let i = 0; i < ga.glyph.length; i++) if (ga.glyph[i] !== gc.glyph[i]) dc++;
  console.log(id.padEnd(14), `forward-history glyph diffs ${dg}, ink max ${di.toExponential(1)}; backwards ${dc}`);
}
