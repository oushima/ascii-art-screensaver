import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkCredit } from '../scripts/check-credit.mjs';

const root = new URL('../', import.meta.url);
const require = createRequire(import.meta.url);
const forge = require('../forge.config.cjs');
const from = site => createRequire(new URL('node_modules/' + site, root));

test('installer metadata refers to the shipped executable, repository and release version', () => {
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('package-lock.json', root), 'utf8'));
  assert.equal(pkg.version, lock.version);
  assert.equal(pkg.version, lock.packages[''].version);
  assert.equal(pkg.homepage, 'https://github.com/oushima/ascii-art-screensaver');
  assert.ok(pkg.author.name);
  for (const kind of ['deb', 'rpm']) {
    const maker = forge.makers.find(m => m.name === '@electron-forge/maker-' + kind);
    assert.equal(maker.config.options.bin, forge.packagerConfig.executableName);
  }
});

test('credit and license survive the package filters and broken notices stop the build', () => {
  checkCredit();
  for (const file of ['LICENSE', 'CREDIT.txt']) {
    assert.equal(forge.packagerConfig.ignore('/' + file), false);
    assert.ok(forge.packagerConfig.extraResource.includes(file));
  }
  for (const file of ['LICENSE', 'CREDIT.txt', 'package.json', 'README.md', 'src/renderer/settings/index.html',
    'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', 'docs/attribution.md']) {
    assert.throws(() => checkCredit(name => {
      const body = readFileSync(new URL(name, root), 'utf8');
      if (name !== file) return body;
      return name === 'package.json' ? '{}' : body.replaceAll('@cameradesuyo', '@other');
    }), /Missing or altered attribution/);
  }
});

test('Settings confines the long gallery to the space above the credit and buttons', () => {
  const css = readFileSync(new URL('src/renderer/settings/settings.css', root), 'utf8');
  assert.match(css, /\.shell\s*\{[^}]*grid-template-rows:\s*minmax\(0, 1fr\)/);
  assert.match(css, /#content\s*\{[^}]*overflow:\s*auto/);
});

test('the repository check cannot certify a media file by mistake', () => {
  const result = spawnSync(process.execPath, ['scripts/check-credit.mjs', 'clip.mp4'], { encoding: 'utf8', windowsHide: true });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /repository files only/);
});

test('installer adapters keep callback APIs scoped to the callers that require them', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'screensaver-install-'));
  try {
    await writeFile(join(temp, 'one.deb'), 'fixture');
    const glob = from('electron-installer-common/src/installer.js')('glob');
    assert.deepEqual(await promisify(glob)('*.deb', { cwd: temp }), ['one.deb']);
    const readSize = from('appdmg/lib/appdmg.js')('image-size');
    const { width, height } = await promisify(readSize)('assets/icons/icon.png');
    assert.deepEqual([width, height], [1024, 1024]);
    const remove = from('temp/lib/temp.js')('rimraf');
    await promisify(remove)(join(temp, 'one.deb'), { maxBusyTries: 6 });
    assert.deepEqual(await promisify(glob)('*.deb', { cwd: temp }), []);
    await writeFile(join(temp, 'two.rpm'), 'fixture');
    remove.sync(join(temp, 'two.rpm'), { maxBusyTries: 6 });
    assert.deepEqual(await promisify(glob)('*.rpm', { cwd: temp }), []);
    assert.equal(typeof require('glob').glob, 'function');
    assert.equal(typeof require('image-size').imageSize, 'function');
    assert.equal(typeof require('rimraf').rimraf, 'function');
    assert.equal(typeof from('node-gyp/lib/install.js')('tar').extract, 'function');
    assert.equal(typeof from('electron-winstaller/lib/index.js')('@electron/asar').extractFile, 'function');
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('the credit strip stays legible at Reel, HD and gallery sizes', async () => {
  const { creditStrip } = await import('../scripts/credit-video.mjs');
  const sharp = (await import('sharp')).default;
  for (const [width, height] of [[1080, 1920], [1920, 1080], [864, 244], [1920, 540]]) {
    const { png, band } = await creditStrip(width, height);
    const pixels = await sharp(png).greyscale().raw().toBuffer();
    let left = width, right = 0, top = band, bottom = 0;
    for (let y = 0; y < band; y++) for (let x = 0; x < width; x++) {
      if (pixels[y * width + x] < 190) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    assert.ok(left > 0.05 * width && right < 0.95 * width && top > 0 && bottom < band - 1);
    assert.ok(bottom - top + 1 >= Math.ceil(Math.min(width, height + band) * 0.025));
    assert.ok(pixels[0] < 30 && pixels.includes(255));
  }
});
