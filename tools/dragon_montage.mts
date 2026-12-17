// Original scene for this project (not derived from any other work).
// Tile capture PNGs into one sheet for review. Usage: node tools/dragon_montage.mts <out.png> <cols> <tileW> <in1> <in2> ...
import sharp from 'sharp';
const [out, colsS, tileWS, ...ins] = process.argv.slice(2);
const cols = +colsS, tileW = +tileWS;
const metas = await Promise.all(ins.map((f) => sharp(f).metadata()));
const tileH = Math.round((tileW * metas[0].height!) / metas[0].width!);
const tiles = await Promise.all(ins.map((f) => sharp(f).resize(tileW, tileH).png().toBuffer()));
const rows = Math.ceil(ins.length / cols);
await sharp({ create: { width: cols * tileW, height: rows * tileH, channels: 3, background: '#222' } })
  .composite(tiles.map((input, i) => ({ input, left: (i % cols) * tileW, top: Math.floor(i / cols) * tileH })))
  .png().toFile(out);
console.log(out);
