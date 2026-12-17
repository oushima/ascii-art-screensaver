// Original scene for this project (not derived from any other work).
// Montage of real-pipeline captures sorted by capture time (the shared capture tool's montage mis-sorts ids
// that contain "-t", e.g. "china-longji-terraces"). Usage: node tools/places_china-huanglong_montage.mjs <dir> <id>
import { readdirSync } from 'node:fs';
import sharp from 'sharp';

const [dir, id] = process.argv.slice(2);
for (const sz of ['1280x720', '540x960', '2880x540']) {
  let files;
  try { files = readdirSync(`${dir}/${sz}`).filter((f) => f.startsWith(`${id}-t`) && f.endsWith('.png')); } catch { continue; }
  const tOf = (f) => parseFloat(f.slice(id.length + 2));
  files.sort((a, b) => tOf(a) - tOf(b));
  const [w, h] = sz.split('x').map(Number);
  const tw = sz === '2880x540' ? 1440 : w, th = sz === '2880x540' ? 270 : h;
  const colsN = w > h * 2 ? 1 : w > h ? 2 : files.length;
  const rowsN = Math.ceil(files.length / colsN);
  const tiles = await Promise.all(files.map((f) => sharp(`${dir}/${sz}/${f}`).resize(tw, th).png().toBuffer()));
  const comp = tiles.map((b, k) => ({ input: b, left: (k % colsN) * tw, top: Math.floor(k / colsN) * th }));
  await sharp({ create: { width: tw * colsN, height: th * rowsN, channels: 3, background: '#000' } }).composite(comp).png().toFile(`${dir}/${id}-${sz}-sorted.png`);
}
console.log('montage', dir);
