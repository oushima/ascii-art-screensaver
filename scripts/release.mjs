// The same asset names are used on every release so latest/download links keep working.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkCredit } from './check-credit.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const run = (file, args) => execFileSync(file, args, { encoding: 'utf8', windowsHide: true, timeout: 120_000 }).trim();

export function versionFromTag(tag) {
  const match = /^v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(tag);
  if (!match) throw new Error('Use a release tag like v1.0.0');
  return match[1];
}

export function assetNames(platform, arch) {
  const name = 'ascii-art-screensaver';
  if (!['x64', 'arm64'].includes(arch)) throw new Error('Unsupported architecture');
  if (platform === 'darwin') return [name + '-macos-' + arch + '.dmg'];
  if (platform === 'win32' && arch === 'x64') return [name + '-windows-x64.exe'];
  if (platform === 'linux') return ['deb', 'rpm'].map(ext => name + '-linux-' + arch + '.' + ext);
  throw new Error('Unsupported platform');
}

// Only change the runner checkout. A new release tag sets the version in all installers.
function prepare() {
  if (process.env.GITHUB_EVENT_NAME !== 'release') return;
  const version = versionFromTag(process.env.GITHUB_REF_NAME);
  const pkg = read('package.json'), lock = read('package-lock.json');
  assert.equal(pkg.version, lock.version);
  assert.equal(pkg.version, lock.packages[''].version);
  pkg.version = lock.version = lock.packages[''].version = version;
  for (const [file, value] of [['package.json', pkg], ['package-lock.json', lock]]) {
    writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
  }
}

function collect() {
  checkCredit();
  const { platform, arch } = process;
  const names = assetNames(platform, arch);
  const { version, productName } = read('package.json');
  const app = join('out', productName + '-' + platform + '-' + arch);
  const mac = join(app, productName + '.app');
  const resources = platform === 'darwin' ? join(mac, 'Contents', 'Resources') : join(app, 'resources');
  const asar = createRequire(import.meta.url)('@electron/asar');
  const archive = join(resources, 'app.asar');
  assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, version);
  for (const file of ['LICENSE', 'CREDIT.txt']) {
    const source = readFileSync(file);
    assert.deepEqual(readFileSync(join(resources, file)), source);
    assert.deepEqual(asar.extractFile(archive, file), source);
  }
  const made = readdirSync('out/make', { recursive: true, encoding: 'utf8' });
  const assets = names.map(name => {
    const ext = name.split('.').at(-1);
    const matches = made.filter(p => p.endsWith('.' + ext) && p.split(/[\\/]/).includes(arch));
    assert.equal(matches.length, 1, 'Expected one ' + ext + ' in out/make for ' + arch);
    const file = join('out/make', matches[0]);
    assert.ok(statSync(file).size > 0);
    if (ext === 'dmg') {
      run('codesign', ['--verify', '--deep', '--strict', mac]);
      run('hdiutil', ['verify', file]);
      assert.equal(run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(mac, 'Contents/Info.plist')]), version);
    } else if (ext === 'deb') {
      const field = key => run('dpkg-deb', ['-f', file, key]);
      assert.equal(field('Version').split('-')[0], version);
      assert.equal(field('Architecture'), arch === 'x64' ? 'amd64' : 'arm64');
      assert.match(field('Depends'), /libasound2t64 \| libasound2/);
    } else if (ext === 'rpm') {
      const info = run('rpm', ['-qp', '--qf', '%{VERSION} %{ARCH}', file]);
      assert.equal(info, version + ' ' + (arch === 'x64' ? 'x86_64' : 'aarch64'));
      assert.match(run('rpm', ['-qpR', file]), /^alsa-lib$/m);
    } else {
      assert.match(file, /Setup\.exe$/i);
      assert.ok(statSync(join(app, 'screensaver.exe')).isFile());
    }
    return { file, name };
  });
  const dir = join('out', 'release');
  mkdirSync(dir, { recursive: true });
  for (const { file, name } of assets) {
    copyFileSync(file, join(dir, name));
    console.log(name, version, statSync(file).size, 'bytes');
  }
}

function smoke() {
  const { productName } = read('package.json');
  const folder = join('out', productName + '-' + process.platform + '-' + process.arch);
  const executable = process.platform === 'win32' ? join(folder, 'screensaver.exe')
    : process.platform === 'linux' ? '/usr/bin/ascii-art-screensaver'
    : join(folder, productName + '.app', 'Contents', 'MacOS', 'screensaver');
  const shot = resolve('out', 'settings-' + process.pid + '.png');
  run(executable, ['--settings-shot=' + shot + '@5', '--exit-after=25']);
  const png = readFileSync(shot);
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.ok(png.readUInt32BE(16) >= 700 && png.readUInt32BE(20) >= 480);
  console.log('Settings opened in the packaged app.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] === 'prepare') prepare();
  else if (process.argv[2] === 'collect') collect();
  else if (process.argv[2] === 'smoke') smoke();
  else throw new Error('Expected prepare, collect or smoke');
}
