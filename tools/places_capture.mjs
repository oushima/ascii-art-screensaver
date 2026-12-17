// Original scene for this project (not derived from any other work).
// Real-pipeline captures of scenes at the requested sizes, in parallel, plus one montage per
// scene and size (frames side by side, downscaled) to look at. Usage:
//   node tools/places_capture.mjs <id1,id2> <outDir> [times=4,12,24,36,48,58] [name=me] [sizes=1280x720,540x960,2880x540]
// Render at exact t = 2x the supplied seconds, matching the live clock at 200%.
// Set PLACES_CAPTURE_MONTAGES=0 when only the individual frames are needed.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';
import sharp from 'sharp';

const [ids, out, timesArg, nameArg, sizesArg, comparisonsArg] = process.argv.slice(2);
const times = timesArg ?? '4,12,24,36,48,58';
const name = nameArg ?? 'places';
const sizes = (sizesArg ?? '1280x720,540x960,2880x540').split(',');
const sceneIds = ids?.split(',') ?? [];
const comparisonIds = comparisonsArg?.split(',') ?? [];
const buildIds = [...new Set([...sceneIds, ...comparisonIds])];
if (!ids || !out || process.argv.length > 8 || !buildIds.every((id) => /^[a-z0-9][a-z0-9-]*$/.test(id))
  || sceneIds.length !== new Set(sceneIds).size || comparisonIds.length !== new Set(comparisonIds).size
  || (comparisonIds.length && sizes.includes('320x180'))
  || !sizes.every((size) => /^[1-9]\d*x[1-9]\d*$/.test(size))
  || !times.split(',').every((time) => /^\d+(?:\.\d+)?$/.test(time))
  || !/^[a-zA-Z0-9_-]+$/.test(name)) {
  throw new Error('Usage: places_capture.mjs <ids> <outDir> [times] [build-name] [sizes] [320x180 comparison ids]');
}
const registered = new Set(JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '-e',
  "process.stdout.write(JSON.stringify(require('./src/shared/settings.ts').SCENE_LIST.map(({id}) => id)))"], { encoding: 'utf8' })));
const unknown = buildIds.filter(id => !registered.has(id));
if (unknown.length) throw new Error(`Unknown registered scenes: ${unknown.join(', ')}`);
const build = join(process.platform === 'win32' ? tmpdir() : '/tmp', `build-${name}`);
const captureTimes = times.split(',').map(Number);
const makeMontages = process.env.PLACES_CAPTURE_MONTAGES !== '0';
mkdirSync(out, { recursive: true });
const placeFilter = buildIds.every(id => id.startsWith('china-')) ? [`--places=${buildIds.join(',')}`] : [];
execFileSync(process.execPath, ['scripts/build.mjs', `--out=${build}`, ...placeFilter], { stdio: 'inherit' });
const identity = createHash('sha256');
for (const file of ['dist/main/main.js', 'dist/sim/sim.js', 'dist/renderer/saver/saver.js', 'dist/preload/preload.js']) {
  identity.update(file).update(readFileSync(`${build}/${file}`));
}
const batches = sizes.map(size => ({ size, subjects: sceneIds }));
if (comparisonIds.length) batches.push({ size: '320x180', subjects: buildIds });
await Promise.all(batches.map(({ size, subjects }) => new Promise((res, reject) => {
  const p = spawn(electron, [build, `--dev-window=${size}`, `--capture=${subjects.join(',')}`, '--capture-exact', `--capture-times=${times}`, `--capture-dir=${out}/${size}`, '--set=timeScale=200,scene.fadeSeconds=0.5'], { env: { ...process.env, SS_OFFSCREEN: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
  p.on('error', reject);
  p.on('exit', (code, signal) => code === 0 ? res() : reject(new Error(`Electron capture ${size} exited with ${signal ?? code}`)));
})));
for (const { size: sz, subjects } of batches) {
  const dir = `${out}/${sz}`;
  const captures = new Set(readdirSync(dir));
  for (const id of subjects) {
    const files = captureTimes.map((t) => `${id}-t${t}.png`);
    for (const file of files) if (!captures.has(file)) throw new Error(`Missing capture ${sz}/${file}`);
    if (!makeMontages) continue;
    const [w, h] = sz.split('x').map(Number);
    // montage: two columns for landscape, a row for portrait; each frame at the window's own size (half the 2x capture)
    const tw = sz === '2880x540' ? 1440 : w, th = sz === '2880x540' ? 270 : h;
    const colsN = w > h * 2 ? 1 : w > h ? 2 : files.length;
    const rowsN = Math.ceil(files.length / colsN);
    const tiles = await Promise.all(files.map((f) => sharp(`${dir}/${f}`).resize(tw, th).png().toBuffer()));
    const comp = tiles.map((b, k) => ({ input: b, left: (k % colsN) * tw, top: Math.floor(k / colsN) * th }));
    await sharp({ create: { width: tw * colsN, height: th * rowsN, channels: 3, background: '#000' } }).composite(comp).png().toFile(`${out}/${id}-${sz}-montage.png`);
  }
}
writeFileSync(`${out}/capture.json`, JSON.stringify({
  pipeline: 'Electron WebGL2', buildSha256: identity.digest('hex'), sceneIds, captureTimes, sizes,
  ...(comparisonIds.length ? { comparisonIds } : {}),
}, null, 2));
console.log('done', out);
