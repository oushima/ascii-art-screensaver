// Original scene for this project (not derived from any other work).
// Render frames of the zodiac-tiger scene to one PNG (stacked), scaled down for viewing. Usage:
//   node --import tsx tools/zodiac_tiger_still.mts <t1,t2,...> <cols> <rows> <out.png> [width] [crop x0,y0,x1,y1 in cells]
import sharp from 'sharp';
import { makeGrid, type SceneDef } from '../src/scenes/scene.ts';
import { scene as SC } from '../src/scenes/zodiac/zodiac-tiger/index.ts';

export async function stills(def: SceneDef, argv: string[]) {
  const [tS, colsS, rowsS, out, widthS, cropS] = argv;
  const cols = +colsS, rows = +rowsS;
  const times = tS.split(',').map(Number);
  const inst = def.create({ cols, rows, seed: 1, settings: {} as never });
  const g = makeGrid(cols, rows);
  const CW = 12, CH = 18;
  const crop = cropS ? cropS.split(',').map(Number) : [0, 0, cols, rows];
  const pngs: Buffer[] = [];
  const outW = +(widthS || 1400);
  for (const t of times) {
    const ms: number[] = [];
    for (let i = 0; i < 3; i++) { const a = performance.now(); inst.render(t, g); ms.push(performance.now() - a); }
    const [c0, r0, c1, r1] = crop;
    const w = (c1 - c0) * CW, h = (r1 - r0) * CH;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="6"/></filter></defs><rect width="100%" height="100%" fill="#000"/>`;
    const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);
    svg += `<g font-family="Menlo, DejaVu Sans Mono, monospace" font-size="19" text-anchor="middle">`;
    const els: string[] = [];
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
      const i = r * cols + c, gl = g.glyph[i];
      if (!gl) continue;
      const col = `rgb(${Math.round(g.ink[i * 3] * 255)},${Math.round(g.ink[i * 3 + 1] * 255)},${Math.round(g.ink[i * 3 + 2] * 255)})`;
      els.push(`<text x="${(c - c0) * CW + CW / 2}" y="${(r - r0) * CH + CH * 0.78}" fill="${col}">${esc(String.fromCharCode(32 + gl))}</text>`);
    }
    svg += `<g filter="url(#b)" opacity="0.7">${els.join('')}</g><g>${els.join('')}</g></g>`;
    svg += `<text x="6" y="${h - 8}" fill="#f0f" font-size="22" font-family="Menlo">t=${t}</text></svg>`;
    const png = await sharp(Buffer.from(svg)).resize({ width: Math.min(outW, w) }).png().toBuffer();
    pngs.push(png);
    console.log(`t=${t} ${cols}x${rows}: ${Math.min(...ms).toFixed(1)} ms`);
  }
  const metas = await Promise.all(pngs.map((p) => sharp(p).metadata()));
  const W = Math.max(...metas.map((m) => m.width!)), H = metas.reduce((a, m) => a + m.height! + 4, 0);
  let y = 0;
  const comp = pngs.map((p, i) => { const o = { input: p, top: y, left: 0 }; y += metas[i].height! + 4; return o; });
  await sharp({ create: { width: W, height: H, channels: 3, background: '#303' } }).composite(comp).png().toFile(out);
}

if (import.meta.url === `file://${process.argv[1]}`) await stills(SC, process.argv.slice(2));
