// Read-only check of the actual PNG pixels. Run on a capture root or one view size.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const [root, ...extra] = process.argv.slice(2);
if (!root || extra.length) throw new Error('Provide the capture directory');
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && /-t\d+(?:\.\d+)?(?:-w\d+)?\.png$/i.test(entry.name))
  .map(entry => join(entry.parentPath, entry.name)).sort();
if (!files.length) throw new Error('No named frames in this directory');
const missing = [];
for (const file of files) {
  // KEEP: a valid 5760×1080 Metal Ox PNG was entirely black even after the
  // paint acknowledgement. Test colour channels alone, since alpha can be 255.
  const pixels = await sharp(file).removeAlpha().raw().toBuffer();
  if (!pixels.some(channel => channel > 0)) missing.push(file);
}
for (const file of missing) console.error('Blank frame', file);
console.log(`${files.length} frames checked, ${missing.length} blank`);
if (missing.length) process.exitCode = 1;
