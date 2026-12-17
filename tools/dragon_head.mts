// Original scene for this project (not derived from any other work).
// Close-up of the dragon's head: renders frames and crops each to the head's screen box, large.
// Usage: node --import tsx tools/dragon_head.mts <cols> <rows> <out.png> <t1,t2,...>
import sharp from 'sharp';
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/dragon/index.ts';

const [colsS, rowsS, out, timesS] = process.argv.slice(2);
const cols = +colsS, rows = +rowsS;
const times = timesS.split(',').map(Number);
const inst = scene.create({ cols, rows, seed: 1, settings: { 'dragon.variant': 'jade' } });
const g = makeGrid(cols, rows);
const CW = 12, CH = 18, BW = 100, BH = 56;
const per = times.length > 1 ? 2 : 1;
const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);
let body = '';
for (let k = 0; k < times.length; k++) {
  inst.render(times[k], g);
  const b = (inst as any).r.box;
  const cc = Math.round((b.c0 + b.c1) / 2), rc = Math.round((b.r0 + b.r1) / 2);
  const c0 = Math.max(0, Math.min(cols - BW, cc - BW / 2)), r0 = Math.max(0, Math.min(rows - BH, rc - BH / 2));
  const ox = (k % per) * BW * CW, oy = Math.floor(k / per) * BH * CH;
  let s = '';
  for (let r = r0; r < Math.min(rows, r0 + BH); r++) for (let c = c0; c < Math.min(cols, c0 + BW); c++) {
    const i = r * cols + c, gl = g.glyph[i];
    if (!gl) continue;
    const col = `rgb(${Math.round(g.ink[i * 3] * 255)},${Math.round(g.ink[i * 3 + 1] * 255)},${Math.round(g.ink[i * 3 + 2] * 255)})`;
    s += `<text x="${ox + (c - c0) * CW + CW / 2}" y="${oy + (r - r0) * CH + CH * 0.8}" fill="${col}">${esc(String.fromCharCode(32 + gl))}</text>`;
  }
  body += `<g filter="url(#b)" opacity="0.6">${s}</g><g>${s}</g><text x="${ox + 4}" y="${oy + 14}" fill="#888" font-size="13">t=${times[k]}</text><rect x="${ox}" y="${oy}" width="${BW * CW}" height="${BH * CH}" fill="none" stroke="#333"/>`;
}
const W = BW * CW * per, H = BH * CH * Math.ceil(times.length / per);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="b"><feGaussianBlur stdDeviation="4"/></filter></defs><rect width="100%" height="100%" fill="#000"/><g font-family="Menlo, monospace" font-size="19" text-anchor="middle">${body}</g></svg>`;
await sharp(Buffer.from(svg)).png().toFile(out);
console.log(`wrote ${out}`);
