// Generates the tray and application icons (a dragon character, 龍) with sharp.
import sharp from 'sharp';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { platform } from 'node:os';

const OUT = 'assets/icons';
await mkdir(OUT, { recursive: true });
const glyph = (size, fill, bg) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${bg ?? ''}<text x="50" y="${bg ? 71 : 80}" text-anchor="middle" font-family="Hiragino Sans, PingFang SC, Noto Sans CJK SC, Microsoft YaHei, sans-serif" font-weight="700" font-size="${bg ? 62 : 90}" fill="${fill}">龍</text></svg>`);
const tray = async (size, fill) => sharp(glyph(size, fill)).png().toBuffer();
await writeFile(`${OUT}/trayTemplate.png`, await tray(22, '#000'));
await writeFile(`${OUT}/trayTemplate@2x.png`, await tray(44, '#000'));
await writeFile(`${OUT}/tray-dark.png`, await tray(32, '#1e1e1e'));
await writeFile(`${OUT}/tray-light.png`, await tray(32, '#f0f0f0'));
const bg = '<rect x="6" y="6" width="88" height="88" rx="20" fill="#04060a"/><rect x="6" y="6" width="88" height="88" rx="20" fill="none" stroke="#0f3d33" stroke-width="1.5"/>';
const icon = (size) => sharp(glyph(size, '#2fe0a0', bg)).png().toBuffer();
await writeFile(`${OUT}/icon.png`, await icon(1024));
const sizes = [256, 64, 48, 32, 16];
const pngs = await Promise.all(sizes.map(icon));
const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = 6 + sizes.length * 16;
const dir = sizes.map((s, i) => { const e = Buffer.alloc(16); e[0] = s === 256 ? 0 : s; e[1] = s === 256 ? 0 : s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(pngs[i].length, 8); e.writeUInt32LE(offset, 12); offset += pngs[i].length; return e; });
await writeFile(`${OUT}/icon.ico`, Buffer.concat([head, ...dir, ...pngs]));
if (platform() === 'darwin') {
  const set = `${OUT}/icon.iconset`;
  await rm(set, { recursive: true, force: true });
  await mkdir(set, { recursive: true });
  for (const s of [16, 32, 128, 256, 512]) { await writeFile(`${set}/icon_${s}x${s}.png`, await icon(s)); await writeFile(`${set}/icon_${s}x${s}@2x.png`, await icon(s * 2)); }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', `${OUT}/icon.icns`]);
  await rm(set, { recursive: true, force: true });
}
console.log('icons done');
