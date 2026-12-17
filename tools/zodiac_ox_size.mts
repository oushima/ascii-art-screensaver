// Original scene for this project (not derived from any other work).
// Hero size over the whole loop: height share of the screen (min, median, max) and how often it is clipped.
//   node --import tsx tools/zodiac_ox_size.mts <ox|goat>
import { makeGrid } from '../src/scenes/scene.ts';
const id = process.argv[2] ?? 'ox';
const { scene } = await import(`../src/scenes/zodiac/${id}/index.ts`);
for (const [cols, rows] of [[60, 40], [96, 106], [190, 106], [480, 106]]) {
  const inst: any = scene.create({ cols, rows, seed: 1, settings: {} });
  const hero = inst.ox ?? inst.goat;
  const g = makeGrid(cols, rows);
  const hs: number[] = []; let clip = 0, n = 0, worstT = 0, worstH = 2;
  for (let t = 0; t < inst.loopSeconds; t += 0.5) {
    inst.render(t, g); n++;
    const b = hero.bbox;
    const h = (Math.min(rows - 1, b[3]) - Math.max(0, b[1])) / rows;
    hs.push(h); if (h < worstH) { worstH = h; worstT = t; }
    if (b[0] < -0.5 || b[2] > cols - 0.5 || b[1] < -0.5 || b[3] > rows - 0.5) clip++;
  }
  hs.sort((a, b) => a - b);
  console.log(`${id} ${cols}x${rows}: height min ${(hs[0] * 100).toFixed(0)}% @${worstT} median ${(hs[hs.length >> 1] * 100).toFixed(0)}% max ${(hs[hs.length - 1] * 100).toFixed(0)}%, clipped ${clip}/${n}`);
}
