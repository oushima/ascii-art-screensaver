// Original scene for this project (not derived from any other work).
// Debug: render one goldfish alone (pond camera) at several times into one PNG strip.
import sharp from 'sharp';
import { makeGrid, clearGrid } from '../src/scenes/scene.ts';
import { Raster } from '../src/scenes/dragon/raster.ts';
import { Fish, PALETTES } from '../src/scenes/original/goldfish/fish.ts';
import { TILT } from '../src/scenes/original/goldfish/common.ts';
const [pi, out, ...ts] = process.argv.slice(2);
const cols = 110, rows = 70;
const g = makeGrid(cols, rows);
const r = new Raster(); r.camD = 7;
const cw = 4.2 / 106;
const tiles: string[] = [];
let k = 0;
for (const tS of ts) {
  const t = +tS;
  const f = new Fish({ size: 1.75, palette: PALETTES[+pi], xc: 0, zc: 0, rx: 1.5, rz: 1.0, y0: -0.45, laps: 1, dir: 1, fig8: false, ph: 0.5, beats: 38, seed: 1 }, cw);
  const p = new Float64Array(3); f.pathAt(t - 1.2, p); (f as any).o.xc -= p[0]; (f as any).o.zc -= p[2];
  const f2 = new Fish({ ...(f as any).o }, cw);
  clearGrid(g); r.begin(g, 106 * 18 / 4.2, 0, -TILT, 0);
  f2.draw(r, t);
  let svg = '';
  for (let rr = 0; rr < rows; rr++) for (let c = 0; c < cols; c++) {
    const i = rr * cols + c, gl = g.glyph[i]; if (!gl) continue;
    const ch = String.fromCharCode(32 + gl);
    const e = ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : ch;
    svg += `<text x="${(k % 3) * cols * 12 + c * 12 + 6}" y="${Math.floor(k / 3) * rows * 18 + rr * 18 + 14}" fill="rgb(${Math.round(g.ink[i*3]*255)},${Math.round(g.ink[i*3+1]*255)},${Math.round(g.ink[i*3+2]*255)})">${e}</text>`;
  }
  svg += `<text x="${(k % 3) * cols * 12 + 40}" y="${Math.floor(k / 3) * rows * 18 + 30}" fill="#888">t=${t}</text>`;
  tiles.push(svg); k++;
}
const W = 3 * cols * 12, H = Math.ceil(k / 3) * rows * 18;
const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/><g font-family="Menlo, monospace" font-size="19" text-anchor="middle">${tiles.join('')}</g></svg>`;
await sharp(Buffer.from(doc)).png().toFile(out);
