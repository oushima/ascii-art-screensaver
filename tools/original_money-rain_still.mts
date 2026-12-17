// Original scene for this project (not derived from any other work).
// Render one frame of the money-rain scene to a PNG. Usage:
//   node --import tsx tools/original_money-rain_still.mts <t> <cols> <rows> <out.png> [scene=money-rain|rose]
import sharp from 'sharp';
import { makeGrid } from '../src/scenes/scene.ts';
import type { SceneDef } from '../src/scenes/scene.ts';

const [tS, colsS, rowsS, out, which = 'money-rain'] = process.argv.slice(2);
const cols = +colsS, rows = +rowsS, t = +tS;
const def: SceneDef = (await import(`../src/scenes/original/${which}/index.ts`)).scene;
const inst = def.create({ cols, rows, seed: 1, settings: {} as never });
const g = makeGrid(cols, rows);
const ms: number[] = [];
for (let i = 0; i < 9; i++) { const a = performance.now(); inst.render(t + i * 0.001, g); ms.push(performance.now() - a); }
inst.render(t, g);
const CW = 12, CH = 18;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * CW}" height="${rows * CH}"><rect width="100%" height="100%" fill="#000"/>`;
const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);
svg += `<g font-family="Menlo, DejaVu Sans Mono, monospace" font-size="19" text-anchor="middle">`;
const glow: string[] = [];
let lit = 0;
for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
  const i = r * cols + c, gl = g.glyph[i];
  if (!gl) continue;
  lit++;
  const col = `rgb(${Math.round(g.ink[i * 3] * 255)},${Math.round(g.ink[i * 3 + 1] * 255)},${Math.round(g.ink[i * 3 + 2] * 255)})`;
  glow.push(`<text x="${c * CW + CW / 2}" y="${r * CH + CH * 0.78}" fill="${col}">${esc(String.fromCharCode(32 + gl))}</text>`);
}
svg += `<g filter="url(#b)" opacity="0.7">${glow.join('')}</g><g>${glow.join('')}</g></g></svg>`;
svg = svg.replace('<rect', '<defs><filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="6"/></filter></defs><rect');
await sharp(Buffer.from(svg)).png().toFile(out);
console.log(`${which} t=${t} ${cols}x${rows}: median render ${ms.sort((a, b) => a - b)[4].toFixed(1)} ms, lit ${(100 * lit / (cols * rows)).toFixed(1)}% -> ${out}`);
