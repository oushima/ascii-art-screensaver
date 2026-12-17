import { execFileSync, type ExecFileSyncOptions } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { SCENE_LIST } from '../../src/shared/settings.js';
import { ASCII_QUALITY_SCENES } from '../../test/ascii-quality-scenes.js';

const [action, scope, directory, ...rest] = process.argv.slice(2);
const ids = scope?.split(',') ?? [];
const enrolled = new Map(ASCII_QUALITY_SCENES.map(entry => [entry.scene.id, entry]));
if (!['capture', 'judge', 'verify'].includes(action) || !directory || rest.length || !ids.length
  || new Set(ids).size !== ids.length || ids.some(id => !enrolled.has(id))) {
  throw new Error('Usage: npm run ascii:quality -- <capture|judge|verify> <enrolled scene IDs, comma separated> <evidence directory>');
}
const out = resolve(directory);
const captures = join(out, 'captures');
const judging = join(out, 'judging');
const times = [5, 12, 20, 28, 36, 44];
const sizes = ['1280x720', '540x960', '2880x540'];
const comparisons = [...new Set(ids.flatMap(id => enrolled.get(id)!.lookAlikes))];
const batches = [...sizes.map(size => [size, ids] as const), ['320x180', [...new Set([...ids, ...comparisons])]] as const];
const picker = JSON.stringify(SCENE_LIST.map(({ id, label }) => ({ id, label })).sort((a, b) => a.id.localeCompare(b.id)), null, 2) + '\n';
const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const pickerDigest = sha256(picker);
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const sameList = (a: unknown, b: readonly string[]) => Array.isArray(a) && JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const node = (...args: string[]) => execFileSync(process.execPath, args, { stdio: 'inherit' });
const python = process.platform === 'win32' ? 'python' : 'python3';
const score = () => execFileSync(python, ['tools/blind/score_round.py', '--require-perfect', '--scenes', scope,
  '--picker-sha256', pickerDigest, judging], { stdio: 'inherit' });

function sourceDigest() {
  const hash = createHash('sha256');
  const visit = (file: string) => {
    hash.update(file).update('\0').update(createHash('sha256').update(readFileSync(file)).digest());
  };
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory() && entry.name !== '__pycache__') walk(path);
      else if (entry.isFile() && !entry.name.endsWith('.md') && entry.name !== '.DS_Store') visit(path);
    }
  };
  walk('src');
  walk('assets');
  walk('test');
  walk('tools/blind');
  for (const file of ['package.json', 'package-lock.json', 'tsconfig.json', 'scripts/build.mjs', 'scripts/gen-places.mjs',
    'tools/places_capture.mjs']) visit(file);
  return hash.digest('hex');
}

function captureHashes() {
  const files = batches.flatMap(([size, subjects]) => subjects.flatMap(id => times.map(t => `${size}/${id}-t${t}.png`))).sort();
  return Object.fromEntries(files.map(file => [file, sha256(readFileSync(join(captures, file)))]));
}

if (action === 'capture') {
  mkdirSync(out); // Require a fresh evidence directory for each frozen round.
  const sourceSha256 = sourceDigest();
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Launch the quality audit with npm run ascii:quality');
  const log = openSync(join(out, 'checks.log'), 'wx');
  try {
    const options: ExecFileSyncOptions = { stdio: ['ignore', log, log] };
    execFileSync(process.execPath, [npm, 'run', 'typecheck'], options);
    execFileSync(process.execPath, [npm, 'test'], options);
    execFileSync(python, ['tools/blind/test_score_round.py'], options);
  } catch (error) {
    throw new Error(`Automated checks failed. See ${join(out, 'checks.log')}`, { cause: error });
  } finally {
    closeSync(log);
  }
  const buildName = `ascii-audit-${randomUUID()}`;
  node('tools/places_capture.mjs', scope, captures, times.join(','), buildName, sizes.join(','), comparisons.join(','));
  if (sourceDigest() !== sourceSha256) throw new Error('Scene sources changed during the audit. Start with a fresh evidence directory.');
  node('tools/blind/prep_judge.mjs', captures, judging);
  writeFileSync(join(judging, 'choices.json'), picker, { flag: 'wx' });
  const { buildSha256 } = read(join(judging, 'capture.json'));
  const images = captureHashes();
  write(join(out, 'checks.json'), { buildSha256, sourceSha256, scenes: ids, images });
  write(join(out, 'review.template.json'), { buildSha256, captureSha256: sha256(JSON.stringify(images)), scenes: Object.fromEntries(ids.map(id => [id, {
    passed: false, lookAlikes: enrolled.get(id)!.lookAlikes, notes: '',
  }])) });
  console.log(`Inspect captures, then record the visual review in ${join(out, 'review.json')}.`);
} else {
  const manifest = read(join(judging, 'capture.json'));
  const checks = read(join(out, 'checks.json'));
  if (!sameList(manifest.sceneIds, ids) || !sameList(manifest.sizes, sizes) || !sameList(manifest.comparisonIds, comparisons)
    || !sameList(checks.scenes, ids) || checks.buildSha256 !== manifest.buildSha256 || checks.sourceSha256 !== sourceDigest()
    || !readFileSync(join(captures, 'capture.json')).equals(readFileSync(join(judging, 'capture.json')))) {
    throw new Error('Audit scope, captures and automated checks must come from the same build');
  }
  const images = captureHashes();
  if (JSON.stringify(images) !== JSON.stringify(checks.images)) throw new Error('Captured images differ from the frozen round');
  if (action === 'judge') {
    node('--import', 'tsx', 'tools/blind/judge_frames.mts', judging);
    score();
  } else {
    const review = read(join(out, 'review.json'));
    if (review.buildSha256 !== manifest.buildSha256 || review.captureSha256 !== sha256(JSON.stringify(images))
      || !sameList(Object.keys(review.scenes), ids)) {
      throw new Error('Visual review must cover the selected scenes from this build');
    }
    for (const id of ids) {
      const { passed, lookAlikes, notes } = review.scenes[id];
      if (passed !== true || typeof notes !== 'string' || !notes.trim() || !sameList(lookAlikes, enrolled.get(id)!.lookAlikes)) {
        throw new Error(`Record a passing portrait, ultrawide and look-alike review for ${id}`);
      }
    }
    for (const [size, subjects] of batches) {
      const [w, h] = size.split('x').map(Number);
      for (const id of subjects) for (const t of times) {
        const file = join(captures, size, `${id}-t${t}.png`);
        const { width, height, format } = await sharp(file).metadata();
        if (format !== 'png' || !width || !height || width < w || height < h || Math.abs(width - height * w / h) > 1) throw new Error(`Invalid ${size} capture ${file}`);
      }
    }
    const key = read(join(judging, 'key.json')) as Record<string, { id: string; t: number }>;
    for (const [frame, { id, t }] of Object.entries(key)) {
      if (!/^f\d+\.png$/.test(frame) || !ids.includes(id) || !times.includes(t)) throw new Error(`Invalid capture key for ${frame}`);
      const expected = await sharp(join(captures, '1280x720', `${id}-t${t}.png`)).resize(1280, 720).png().toBuffer();
      if (!expected.equals(readFileSync(join(judging, 'judge', frame)))) throw new Error(`Judge image differs from named capture for ${frame}`);
    }
    score();
    console.log('ASCII quality gate passed.');
  }
}
