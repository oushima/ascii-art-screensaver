// Original scene for this project (not derived from any other work).
// Hero size probe: projected row span of the hero's spine (plus head) over the loop, as a fraction of the rows.
//   node --import tsx tools/zodiac_snake_height.mts <snake|dragon> <cols> <rows>
import { makeGrid } from '../src/scenes/scene.ts';
import { scene as snake } from '../src/scenes/zodiac/zodiac-snake/index.ts';
import { scene as dragon } from '../src/scenes/zodiac/zodiac-dragon/index.ts';
const [which, cS, rS] = process.argv.slice(2);
const cols = +cS, rows = +rS;
const inst = (which === 'dragon' ? dragon : snake).create({ cols, rows, seed: 1, settings: {} }) as any;
const g = makeGrid(cols, rows);
const fr: number[] = [];
for (let t = 0; t < inst.loopSeconds; t += 2) {
  inst.render(t, g);
  const h = inst.hero, r = inst.r;
  let lo = 1e9, hi = -1e9;
  for (let k = 0; k < h.pos.length / 3; k++) {
    const rad = h.rad[k];
    for (const dy of [-rad, rad]) {
      if (!r.project(h.pos[k * 3], h.pos[k * 3 + 1] + dy, h.pos[k * 3 + 2], h.camX, h.camY, h.camZ)) continue;
      const row = r.out[1] / 18; lo = Math.min(lo, row); hi = Math.max(hi, row);
    }
  }
  fr.push((Math.min(hi, rows) - Math.max(lo, 0)) / rows);
}
fr.sort((a, b) => a - b);
console.log(`${which} ${cols}x${rows}: spine span min ${(fr[0] * 100).toFixed(0)}% median ${(fr[fr.length >> 1] * 100).toFixed(0)}% max ${(fr[fr.length - 1] * 100).toFixed(0)}%`);
