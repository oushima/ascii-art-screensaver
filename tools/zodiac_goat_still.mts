// Original scene for this project (not derived from any other work).
// Render one frame of a scene to a PNG for eyeballing. Usage:
//   node --import tsx tools/still.ts <scene> <t> <cols> <rows> <out.png>
import sharp from 'sharp';
import { makeGrid } from '../src/scenes/scene.ts';
import { scene as OXS } from '../src/scenes/zodiac/ox/index.ts';
import { scene as GOATS } from '../src/scenes/zodiac/goat/index.ts';
const SCENES = [OXS, GOATS];

const [id, tS, colsS, rowsS, out] = process.argv.slice(2);
const cols = +colsS, rows = +rowsS, t = +tS;
const def = SCENES.find((s) => s.id === id);
if (!def) throw new Error(`unknown scene ${id}`);
const inst = def.create({ cols, rows, seed: 1, settings: JSON.parse(process.env.ZSET ?? '{}') as never });
const g = makeGrid(cols, rows);
const ms: number[] = [];
for (let i = 0; i < 4; i++) { const a = performance.now(); inst.render(t + i * 0.001, g); ms.push(performance.now() - a); }
const CW = 12, CH = 18;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * CW}" height="${rows * CH}"><rect width="100%" height="100%" fill="#000"/>`;
const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);
svg += `<g font-family="Menlo, DejaVu Sans Mono, monospace" font-size="19" text-anchor="middle">`;
const glow: string[] = [];
for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
  const i = r * cols + c, gl = g.glyph[i];
  if (!gl) continue;
  const col = `rgb(${Math.round(g.ink[i * 3] * 255)},${Math.round(g.ink[i * 3 + 1] * 255)},${Math.round(g.ink[i * 3 + 2] * 255)})`;
  const el = `<text x="${c * CW + CW / 2}" y="${r * CH + CH * 0.78}" fill="${col}">${esc(String.fromCharCode(32 + gl))}</text>`;
  glow.push(el);
}
svg += `<g filter="url(#b)" opacity="0.7">${glow.join('')}</g><g>${glow.join('')}</g></g></svg>`;
svg = svg.replace('<rect', '<defs><filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="6"/></filter></defs><rect');
await sharp(Buffer.from(svg)).png().toFile(out);
console.log(`${id} t=${t} ${cols}x${rows}: median render ${ms.sort((a, b) => a - b)[2].toFixed(1)} ms -> ${out}`);
const hero = (inst as any).ox ?? (inst as any).goat;
if (hero) { const b = hero.bbox; console.log(`hero bbox cols ${b[0].toFixed(0)}..${b[2].toFixed(0)} (${((b[2]-b[0])/cols*100).toFixed(0)}%), rows ${b[1].toFixed(0)}..${b[3].toFixed(0)} (${((b[3]-b[1])/rows*100).toFixed(0)}%)`); }
