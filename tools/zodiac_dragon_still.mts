// Original scene for this project (not derived from any other work).
// Render one frame of the Dragon of Earth scene to a PNG. Usage:
//   node --import tsx tools/zodiac_dragon_still.mts <t> <cols> <rows> <out.png> [seed]
// Grids wider than 200 columns are also written as three crops (<out>-1.png .. -3.png) so the letters stay readable.
import sharp from 'sharp';
import { makeGrid } from '../src/scenes/scene.ts';
import { scene } from '../src/scenes/zodiac/zodiac-dragon/index.ts';

const [tS, colsS, rowsS, out, seedS] = process.argv.slice(2);
const cols = +colsS, rows = +rowsS, t = +tS;
const inst = scene.create({ cols, rows, seed: seedS ? +seedS : 1, settings: {} });
const g = makeGrid(cols, rows);
for (let i = 0; i < 8; i++) inst.render(t + i * 0.37, g);
const ms: number[] = [];
for (let i = 0; i < 9; i++) { const a = performance.now(); inst.render(t, g); ms.push(performance.now() - a); }
const CW = 12, CH = 18;
const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);
function svgFor(c0: number, c1: number) {
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${(c1 - c0) * CW}" height="${rows * CH}"><defs><filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="6"/></filter></defs><rect width="100%" height="100%" fill="#000"/>`;
  svg += `<g font-family="Menlo, DejaVu Sans Mono, monospace" font-size="19" text-anchor="middle">`;
  const els: string[] = [];
  for (let r = 0; r < rows; r++) for (let c = c0; c < c1; c++) {
    const i = r * cols + c, gl = g.glyph[i];
    if (!gl) continue;
    const col = `rgb(${Math.round(g.ink[i * 3] * 255)},${Math.round(g.ink[i * 3 + 1] * 255)},${Math.round(g.ink[i * 3 + 2] * 255)})`;
    els.push(`<text x="${(c - c0) * CW + CW / 2}" y="${r * CH + CH * 0.78}" fill="${col}">${esc(String.fromCharCode(32 + gl))}</text>`);
  }
  return svg + `<g filter="url(#b)" opacity="0.7">${els.join('')}</g><g>${els.join('')}</g></g></svg>`;
}
await sharp(Buffer.from(svgFor(0, cols))).png().toFile(out);
if (cols > 200) for (let k = 0; k < 3; k++) {
  const a = Math.floor((cols * k) / 3), b = Math.floor((cols * (k + 1)) / 3);
  await sharp(Buffer.from(svgFor(a, b))).png().toFile(out.replace(/\.png$/, `-${k + 1}.png`));
}
console.log(`zodiac-dragon t=${t} ${cols}x${rows}: median render ${ms.sort((a, b) => a - b)[4].toFixed(1)} ms -> ${out}`);
