// Original scene for this project (not derived from any other work).
// Quick look at the dragon without the Electron pipeline: renders frames at several times into one
// contact sheet. Usage: node --import tsx tools/dragon_still.mts <cols> <rows> <out.png> <t1,t2,...> [variant]
import sharp from 'sharp';
import { makeGrid } from '../src/scenes/scene.ts';
import { dragons } from '../src/scenes/dragon/index.ts';
import { FLYING_DRAGONS } from '../src/shared/dragons.ts';

const [colsS, rowsS, out, timesS, variant] = process.argv.slice(2);
const cols = +colsS, rows = +rowsS;
const times = (timesS ?? '10').split(',').map(Number);
const index = variant ? FLYING_DRAGONS.findIndex(d => d.element === variant || d.former === variant) : 0;
if (index < 0) throw new Error('Use wood, fire, water or metal');
const inst = dragons[index].create({ cols, rows, seed: 1, settings: {} });
const g = makeGrid(cols, rows);
const big = times.length === 1;
const CW = big ? 10 : 6, CH = big ? 15 : 9;
const per = Math.min(times.length, cols > 300 ? 1 : 2);
const sheetRows = Math.ceil(times.length / per);
const W = cols * CW * per, H = rows * CH * sheetRows;
const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);
let body = '';
for (let k = 0; k < times.length; k++) {
  const t = times[k];
  const a = performance.now();
  inst.render(t, g);
  const ms = performance.now() - a;
  const ox = (k % per) * cols * CW, oy = Math.floor(k / per) * rows * CH;
  const bx = (inst as any).r.box;
  console.log(`t=${t} head box rows ${bx.r0}..${bx.r1} (${(100 * (bx.r1 - bx.r0 + 1) / rows).toFixed(0)}% of height) cols ${bx.c0}..${bx.c1} off ${(100 * bx.off / Math.max(1, bx.off + bx.on)).toFixed(0)}%`);
  let s = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, gl = g.glyph[i];
    if (!gl) continue;
    const col = `rgb(${Math.round(g.ink[i * 3] * 255)},${Math.round(g.ink[i * 3 + 1] * 255)},${Math.round(g.ink[i * 3 + 2] * 255)})`;
    s += `<text x="${ox + c * CW + CW / 2}" y="${oy + r * CH + CH * 0.8}" fill="${col}">${esc(String.fromCharCode(32 + gl))}</text>`;
  }
  body += `<g filter="url(#b)" opacity="0.6">${s}</g><g>${s}</g><text x="${ox + 4}" y="${oy + 12}" fill="#888" font-size="11">t=${t} ${ms.toFixed(1)}ms</text><rect x="${ox}" y="${oy}" width="${cols * CW}" height="${rows * CH}" fill="none" stroke="#333"/>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="b"><feGaussianBlur stdDeviation="${big ? 5 : 3}"/></filter></defs><rect width="100%" height="100%" fill="#000"/><g font-family="Menlo, monospace" font-size="${big ? 16 : 9.5}" text-anchor="middle">${body}</g></svg>`;
await sharp(Buffer.from(svg)).png().toFile(out);
console.log(`wrote ${out}`);
