// Original scene for this project (not derived from any other work).
// Anonymise captured frames for a blind recognition check.
// Usage: node tools/blind/prep_judge.mjs <capture root containing p0,p1,p2 or a,b> <out dir>
// Writes <out>/judge/fNNN.png (random order, no ids in names) and <out>/key.json (id, t, mean luminance).
import sharp from 'sharp';
import { randomInt } from 'node:crypto';
import { readdirSync, mkdirSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
const [root, out] = process.argv.slice(2);
if (!root || !out) throw new Error('Give a capture root and a new judging directory.');
if (existsSync(`${out}/key.json`) || existsSync(`${out}/votes.jsonl`)) {
  throw new Error(`Judging directory already contains a frame key or votes: ${out}`);
}
const dirs = existsSync(`${root}/1280x720`) ? [root]
  : readdirSync(root).map((d) => `${root}/${d}`).filter((d) => existsSync(`${d}/1280x720`));
const all = [];
for (const d of dirs) {
  for (const f of readdirSync(`${d}/1280x720`)) {
    const match = /^([a-z0-9][a-z0-9-]*)-t(\d+(?:\.\d+)?)\.png$/.exec(f);
    if (match) all.push([`${d}/1280x720/${f}`, match[1], Number(match[2])]);
  }
}
if (!all.length) throw new Error(`No capture frames in ${root}`);
for (let i = all.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [all[i], all[j]] = [all[j], all[i]];
}
mkdirSync(`${out}/judge`, { recursive: true });
const key = {}; let n = 0;
const seen = new Set();
for (const [p, id, t] of all) {
  if (seen.has(`${id}:${t}`)) throw new Error(`Duplicate capture ${id} at ${t}`);
  seen.add(`${id}:${t}`);
  const name = `f${String(++n).padStart(3, '0')}.png`;
  const anonymised = `${out}/judge/${name}`;
  await sharp(p).resize(1280, 720).png().toFile(anonymised);
  const s = await sharp(anonymised).stats();
  const lum = s.channels.slice(0, 3).reduce((a, c) => a + c.mean, 0) / 3;
  key[name] = { id, t, lum: +lum.toFixed(1) };
}
if (dirs.length === 1 && existsSync(`${dirs[0]}/capture.json`)) {
  copyFileSync(`${dirs[0]}/capture.json`, `${out}/capture.json`);
}
writeFileSync(`${out}/key.json`, JSON.stringify(key, null, 1)); console.log(n, 'frames');
