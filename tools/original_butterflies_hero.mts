// Original scene for this project (not derived from any other work).
// Debug: render only one butterfly of the meadow at several times into one PNG strip.
import sharp from 'sharp';
import { makeGrid, clearGrid } from '../src/scenes/scene.ts';
import { Raster } from '../src/scenes/dragon/raster.ts';
import { Butterfly, SPECIES } from '../src/scenes/original/butterflies/butterfly.ts';
const [sp, out, ...ts] = process.argv.slice(2);
const cols = 90, rows = 70;
const g = makeGrid(cols, rows);
const r = new Raster();
const cw = 4.2 / 106;
const b = new Butterfly({ species: (SPECIES as any)[sp], scale: 1.3, xc: 0, ax: 1.2, yc: 0, ay: 0.3, zc: -0.7, az: 0.35, kx: 1, ky: 2, kz: 2, ph: 0.3, flaps: 50, facing: 0.8, zNear: -1.1, trail: 0, seed: 1 }, cw, 7);
const tiles: string[] = [];
let k = 0;
for (const tS of ts) {
  const t = +tS;
  clearGrid(g); r.begin(g, 106 * 18 / 4.2, 0, 0, 0);
  b.pathAt(t, r.out as any); const ox = (b as any).o; ox.xc = -0;
  // keep it centred: shift the path so the body is at the origin
  const p = new Float64Array(3); b.pathAt(t, p); ox.xc -= p[0]; ox.yc -= p[1];
  b.draw(r, t);
  ox.xc += p[0]; ox.yc += p[1];
  let svg = '';
  for (let rr = 0; rr < rows; rr++) for (let c = 0; c < cols; c++) {
    const i = rr * cols + c, gl = g.glyph[i]; if (!gl) continue;
    const ch = String.fromCharCode(32 + gl);
    const e = ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : ch;
    svg += `<text x="${(k % 3) * cols * 12 + c * 12 + 6}" y="${Math.floor(k / 3) * rows * 18 + rr * 18 + 14}" fill="rgb(${Math.round(g.ink[i*3]*255)},${Math.round(g.ink[i*3+1]*255)},${Math.round(g.ink[i*3+2]*255)})">${e}</text>`;
  }
  svg += `<text x="${(k % 3) * cols * 12 + 10}" y="${Math.floor(k / 3) * rows * 18 + 30}" fill="#888">t=${t}</text>`;
  tiles.push(svg); k++;
}
const W = 3 * cols * 12, H = Math.ceil(k / 3) * rows * 18;
const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/><g font-family="Menlo, monospace" font-size="19" text-anchor="middle">${tiles.join('')}</g></svg>`;
await sharp(Buffer.from(doc)).png().toFile(out);
