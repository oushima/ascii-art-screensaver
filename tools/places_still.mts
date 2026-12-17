// Original scene for this project (not derived from any other work).
// Quick preview of a place scene with the wash and an approximation of the bloom (NOT the real pipeline; use the
// real capture to judge, this is for fast iteration at an exact time). Usage:
//   node --import tsx tools/places_still.mts <scene id> <t[,t2,...]> <cols> <rows> <out.png> [cellPx=6]
// With several times the frames are stacked vertically into one PNG.
import sharp from 'sharp';
import { makeGrid, type SceneDef } from '../src/scenes/scene.ts';

const [idArg, tS, colsS, rowsS, out, cellS] = process.argv.slice(2);
const id = idArg.includes('/') ? (await import('node:path')).resolve(idArg) : idArg;
const cols = +colsS, rows = +rowsS, times = tS.split(',').map(Number);
const cw = +(cellS ?? 6), ch = Math.round(cw * 1.5);
// an id (src/scenes/places/<id>) or a path to any module exporting `scene` (kit galleries, experiments)
const mod = (await import(id.includes('/') ? id : `../src/scenes/places/${id}/index.ts`)) as { scene: SceneDef };
const inst = mod.scene.create({ cols, rows, seed: 1, settings: {} as never });
const g = makeGrid(cols, rows);

// glyph atlas: coverage per glyph, cw x ch each
const atlasW = 95 * cw;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${atlasW}" height="${ch}"><rect width="100%" height="100%" fill="#000"/><g font-family="Menlo, monospace" font-size="${ch * 0.92}" fill="#fff" text-anchor="middle">`;
const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c === '"' ? '&quot;' : c);
for (let k = 1; k < 95; k++) svg += `<text x="${k * cw + cw / 2}" y="${ch * 0.78}">${esc(String.fromCharCode(32 + k))}</text>`;
svg += '</g></svg>';
const atlas = await sharp(Buffer.from(svg)).greyscale().raw().toBuffer();

const W = cols * cw, H = rows * ch;
const frames: Buffer[] = [];
for (const t of times) {
  const t0 = performance.now();
  inst.render(t, g);
  const ms = performance.now() - t0;
  const base = new Float32Array(W * H * 3);
  const wash = g.wash;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(rows - 1, Math.max(0, (y + 0.5) / ch - 0.5)), y0 = Math.floor(fy), y1 = Math.min(rows - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(cols - 1, Math.max(0, (x + 0.5) / cw - 0.5)), x0 = Math.floor(fx), x1 = Math.min(cols - 1, x0 + 1), wx = fx - x0;
      const o = (y * W + x) * 3;
      if (wash) for (let c = 0; c < 3; c++) {
        const a = wash[(y0 * cols + x0) * 3 + c], b = wash[(y0 * cols + x1) * 3 + c], d = wash[(y1 * cols + x0) * 3 + c], e = wash[(y1 * cols + x1) * 3 + c];
        base[o + c] = (a * (1 - wx) + b * wx) * (1 - wy) + (d * (1 - wx) + e * wx) * wy;
      }
      const ci = Math.floor(y / ch) * cols + Math.floor(x / cw);
      const gl = g.glyph[ci];
      if (gl) {
        const cov = atlas[(y % ch) * atlasW + gl * cw + (x % cw)] / 255;
        for (let c = 0; c < 3; c++) base[o + c] += g.ink[ci * 3 + c] * cov;
      }
    }
  }
  const p = inst.paint;
  const to8 = (f: Float32Array) => { const b = Buffer.alloc(f.length); for (let i = 0; i < f.length; i++) b[i] = Math.max(0, Math.min(255, Math.round(f[i] * 255))); return b; };
  const b8 = to8(base);
  const blur = async (sigma: number) => new Uint8Array(await sharp(b8, { raw: { width: W, height: H, channels: 3 } }).blur(Math.max(0.3, sigma)).raw().toBuffer());
  const nb = await blur(p.nearRadius * cw), fb = await blur(p.farRadius * cw);
  const outB = Buffer.alloc(W * H * 3);
  for (let i = 0; i < outB.length; i++) outB[i] = Math.max(0, Math.min(255, Math.round(b8[i] + p.near * nb[i] + p.far * fb[i] + p.rays * fb[i] * 0.5)));
  frames.push(outB);
  let lit = 0; for (let i = 0; i < g.glyph.length; i++) if (g.glyph[i]) lit++;
  console.log(`${id} t=${t} ${cols}x${rows}: ${ms.toFixed(1)} ms, lit ${((100 * lit) / g.glyph.length).toFixed(1)}%`);
}
const all = Buffer.concat(frames);
await sharp(all, { raw: { width: W, height: H * frames.length, channels: 3 } }).png().toFile(out);
console.log(`-> ${out}`);
