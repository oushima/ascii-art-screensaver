// Original scene for this project (not derived from any other work).
// Crops a still around the gold face of the monkey. Usage: node tools/zodiac_zodiac-monkey_crop.mjs <in.png> <out.png>
import sharp from 'sharp';
const [src, out] = process.argv.slice(2);
const { data, info } = await sharp(src).raw().toBuffer({ resolveWithObject: true });
// find the gold face: pixels with r > 200, g > 150, b < 140
let sx = 0, sy = 0, n = 0;
for (let y = 0; y < info.height; y += 2) for (let x = 0; x < info.width; x += 2) {
  const i = (y * info.width + x) * info.channels;
  const r = data[i], g = data[i + 1], b = data[i + 2];
  if (r > 200 && g > 150 && b < 150 && r > b + 60) { sx += x; sy += y; n++; }
}
const cx = Math.round(sx / n), cy = Math.round(sy / n);
const w = 1400, h = 1000;
await sharp(src).extract({ left: Math.max(0, Math.min(info.width - w, cx - w / 2)), top: Math.max(0, Math.min(info.height - h, cy - h / 2)), width: w, height: h }).toFile(out);
console.log('face at', cx, cy, n);
