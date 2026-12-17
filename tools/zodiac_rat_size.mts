// Original scene for this project (not derived from any other work).
// Measure the hero's on-screen extent over the loop: rows and columns covered by cells drawn at
// creature depth (not the background, not the mirror image).
//   node --import tsx tools/zodiac_rat_size.mts <zodiac-rat|zodiac-pig> <cols> <rows> [step]
import { makeGrid } from '../src/scenes/scene.ts';
const [id, cS, rS, stS] = process.argv.slice(2);
const cols = +cS, rows = +rS, st = +(stS ?? 2);
const mod = id === 'zodiac-rat' ? await import('../src/scenes/zodiac/zodiac-rat/index.ts') : await import('../src/scenes/zodiac/zodiac-pig/index.ts');
const inst = mod.scene.create({ cols, rows, seed: 1, settings: {} });
const g = makeGrid(cols, rows);
const hs: number[] = [], x0s: number[] = [], x1s: number[] = [];
for (let t = 0; t < inst.loopSeconds; t += st) {
  inst.render(t, g);
  const z = (inst as unknown as { r: { z: Float32Array } }).r.z;
  let r0 = 1e9, r1 = -1, c0 = 1e9, c1 = -1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const d = z[r * cols + c];
    if (d < 20 && g.glyph[r * cols + c] !== 14 && g.glyph[r * cols + c] !== 7) { // skip '.' and "'" droplets
      if (r < r0) r0 = r; if (r > r1) r1 = r; if (c < c0) c0 = c; if (c > c1) c1 = c;
    }
  }
  const h = (r1 - r0 + 1) / rows;
  hs.push(h); x0s.push(c0 / cols); x1s.push(c1 / cols);
  console.log(`t=${t.toFixed(0).padStart(2)} height ${(h * 100).toFixed(0)}% rows ${r0}-${r1} cols ${c0}-${c1}`);
}
hs.sort((a, b) => a - b);
console.log(`${id} ${cols}x${rows}: height min ${(hs[0] * 100).toFixed(0)}% median ${(hs[hs.length >> 1] * 100).toFixed(0)}% max ${(hs[hs.length - 1] * 100).toFixed(0)}%; left edge reaches ${(Math.min(...x0s) * 100).toFixed(0)}%, right edge reaches ${(Math.max(...x1s) * 100).toFixed(0)}%`);
