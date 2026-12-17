import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetNames, versionFromTag } from '../scripts/release.mjs';
import { uninstallList } from '../scripts/windows-installer.mjs';
import forge from '../forge.config.cjs';

test('only numeric release versions are used in installer metadata', () => {
  for (const tag of ['1.0.0', 'v1.0.0']) assert.equal(versionFromTag(tag), '1.0.0');
  for (const tag of ['license-v1.0', 'v02.0.0', 'latest', 'v1.0.1;exit', '../1.0.0', 'v1.0']) {
    assert.throws(() => versionFromTag(tag));
  }
});

test('release assets have stable, unique file names on all five builders', () => {
  const targets = [['darwin', 'arm64'], ['darwin', 'x64'], ['win32', 'x64'], ['linux', 'arm64'], ['linux', 'x64']];
  const assets = targets.flatMap(([os, arch]) => assetNames(os, arch));
  assert.equal(assets.length, 7);
  assert.equal(new Set(assets).size, 7);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const name of [...assets, 'SHA256SUMS.txt']) {
    assert.ok(readme.includes('https://github.com/oushima/ascii-art-screensaver/releases/latest/download/' + name + ')'), name);
  }
  for (const name of assets) assert.match(name, /^ascii-art-screensaver-(?:linux|macos|windows)-(?:arm64|x64)\.(?:deb|rpm|dmg|exe)$/);
  assert.throws(() => assetNames('linux', 'ia32'));
});

test('minimal Linux installations receive the audio library Electron links at launch', () => {
  const options = kind => forge.makers.find(m => m.name === '@electron-forge/maker-' + kind).config.options;
  assert.ok(options('rpm').requires?.includes('alsa-lib'));
  assert.ok(options('deb').depends?.includes('libasound2t64 | libasound2'));
});

test('public runners cannot select a personal signing identity or ship source maps', () => {
  const pkg = forge.packagerConfig;
  assert.equal(pkg.osxSign.identity, '-');
  assert.equal(pkg.osxSign.continueOnError, false);
  assert.equal(pkg.osxSign.optionsForFile().hardenedRuntime, false);
  assert.equal(pkg.ignore('/dist/main/main.js.map'), true);
  assert.equal(pkg.ignore('/dist/main/main.js'), false);
  const workflow = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
  assert.match(workflow, /types: \[published\]/);
  assert.equal(workflow.match(/contents: write/g)?.length, 1);
});

test('Windows uninstall lists shipped files and removes only empty directories', () => {
  const list = uninstallList('assets').trim().split('\r\n');
  assert.ok(list.includes('Delete "$INSTDIR\\icons\\icon.ico"'));
  assert.equal(list.at(-1), 'RMDir "$INSTDIR\\icons"');
  const installer = readFileSync(new URL('../scripts/windows-installer.nsi', import.meta.url), 'utf8');
  assert.match(installer, /RequestExecutionLevel user/);
  assert.match(installer, /WriteUninstaller/);
  assert.match(installer, /!include "\$\{FILELIST\}"/);
  assert.doesNotMatch(installer, /RMDir\s+\/r\b/i);
});
