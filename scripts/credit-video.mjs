// Add a persistent, legible credit below a local movie without covering the artwork.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { checkCredit, text as line, url as profile, project, terms } from './check-credit.mjs';

const even = n => 2 * Math.ceil(n / 2);

export async function creditStrip(width, height) {
  const size = Math.min(width, height);
  if (!Number.isInteger(size) || size < 96 || Math.max(width, height) > 16384) throw new Error('Unsupported frame dimensions');
  const band = even(size * 0.116);
  const font = Math.floor(Math.min(size * 0.059, width / 22));
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${band}">
    <rect width="100%" height="100%" fill="#09121d"/>
    <text x="50%" y="${Math.round(band / 2 + font * 0.34)}" text-anchor="middle" fill="#ffffff"
      font-family="Arial, Helvetica, sans-serif" font-weight="bold" font-size="${font}">${line}</text>
  </svg>`);
  const png = await sharp(svg).png().toBuffer();
  return { png, band };
}

async function creditVideo(args) {
  if (args.length !== 2 || extname(args[1]).toLowerCase() !== '.mp4') {
    throw new Error('Usage: npm run credit:video -- input.mp4 output.mp4');
  }
  checkCredit();
  const [input, output] = args.map(s => resolve(s));
  if (existsSync(output)) throw new Error('Choose a new output file. Existing files are never replaced.');
  const source = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm,gif,avi', '-i', input];
  const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height:stream_side_data=rotation', '-of', 'json', ...source],
    { encoding: 'utf8', windowsHide: true });
  const stream = JSON.parse(info).streams?.[0];
  if (!stream) throw new Error('No video stream found');
  let { width, height } = stream;
  const rotation = stream.side_data_list?.find(o => o.rotation !== undefined)?.rotation || 0;
  if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
  const { png, band } = await creditStrip(even(width), even(height));
  const scratch = mkdtempSync(join(tmpdir(), 'ascii-credit-'));
  try {
    const strip = join(scratch, 'credit.png');
    writeFileSync(strip, png);
    const filter = `[0:v]pad=${even(width)}:${even(height) + band}:0:0[art];[art][1:v]overlay=0:${even(height)}:repeatlast=1[v]`;
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-n', ...source, '-i', strip,
      '-filter_complex', filter, '-map', '[v]', '-map', '0:a?', '-c:a', 'aac', '-c:v', 'libx264', '-threads', '4',
      '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-map_metadata', '-1',
      '-metadata', 'artist=' + line, '-metadata', 'comment=' + line + ' ' + profile,
      '-metadata', 'description=' + project, '-metadata', 'copyright=' + terms, output],
      { stdio: 'inherit', windowsHide: true });
    console.log(`Saved ${output}\nBegin your caption with this line\n${line}\n${profile}`);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await creditVideo(process.argv.slice(2));
}
