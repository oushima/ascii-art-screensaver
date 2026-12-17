import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), 'utf8');

test('npm and its lockfile identify the same project', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.name, 'ascii-art-screensaver');
  assert.equal(lock.name, pkg.name);
  assert.equal(lock.packages[''].name, pkg.name);
  assert.equal(pkg.private, true);
});

test('developer tools can run after moving the checkout', () => {
  for (const file of readdirSync(new URL('tools/', root), { recursive: true, encoding: 'utf8' })) {
    if (!/\.(?:m?[jt]s|py|sh)$/.test(file)) continue;
    assert.doesNotMatch(read('tools/' + file), /(?:\/Users\/|\/home\/|[A-Za-z]:[\\/]Users[\\/])[^/\\\s]+[\\/]/, file);
  }
});
