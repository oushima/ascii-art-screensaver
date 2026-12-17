// Run from the repository root with node --test tools/publication.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { checkCredit } from '../scripts/check-credit.mjs';
import forge from '../forge.config.cjs';

const project = 'https://github.com/oushima/ascii-art-screensaver';
const terms = project + '/blob/license-v1.0/LICENSE';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('local files are covered by the checked-in ignore rules', () => {
  const local = [
    '.env', '.env.local', '.npmrc', '.netrc', '.git-credentials', 'keys/signing.pfx', '.ssh/id_ed25519',
    'pre-rename-main.bundle', 'reports/private/notes.txt', '.claude/settings.local.json',
    '.claude/worktrees/demo/index.ts', '.codex/config.toml', 'HANDOFF.md',
    'node_modules/pkg/index.js', 'dist/index.js', 'out/app', 'tmp/shots/t6-w1.png',
    'tools/blind/__pycache__/score_round.cpython-315.pyc', 'coverage/index.html',
    'scene-audit/captures/1280x720/dragon-t5.png', 'evidence/judging/votes.jsonl',
    'audit/review.json', 'render/capture.json', 'render/dragon-t5.png.blank',
    'profile.cpuprofile', 'app.heapsnapshot', 'out.png', 'credited.mp4', 'docs/zodiac.mp4_original',
  ];
  const git = (...args) => execFileSync('git', args, { input: local.join('\0') + '\0', encoding: 'utf8', windowsHide: true });
  const result = git('check-ignore', '--no-index', '--verbose', '--non-matching', '-z', '--stdin').split('\0');
  const missed = local.filter((file, i) => result[i * 4] !== '.gitignore' || result[i * 4 + 2].startsWith('!') || result[i * 4 + 3] !== file);
  assert.deepEqual(missed, []);
  assert.equal(git('ls-files', '--cached', '--ignored', '--exclude-per-directory=.gitignore'), '');
});

test('missing Markdown or stripped credit reports the original versioned terms', () => {
  const inspect = error => error.message.includes(terms) && error.message.includes('Made by @cameradesuyo on Instagram');
  for (const file of ['*.md', 'CREDIT.txt', 'LICENSE', 'CITATION.cff']) {
    assert.throws(() => checkCredit(name => {
      if (name === file || (file === '*.md' && name.endsWith('.md'))) {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      }
      return read(name);
    }), inspect);
  }
  for (const file of ['CREDIT.txt', 'LICENSE', 'CITATION.cff']) {
    assert.ok(read(file).includes(terms), file);
    assert.throws(() => checkCredit(name => name === file ? read(name).replaceAll(project, 'https://example.org') : read(name)), inspect);
  }
});

test('direct package and installer builds verify the same notices', async () => {
  for (const stage of ['prePackage', 'preMake']) {
    assert.equal(typeof forge.hooks?.[stage], 'function');
    await forge.hooks[stage]();
  }
});

test('recordings and previews retain the original credit and license URL', () => {
  for (const name of ['four-dragons', 'ocean-and-sky', 'wood-dragon', 'zodiac']) {
    for (const file of [name + '.mp4', name + '.webp', 'stills/' + name + '.webp']) {
      const data = readFileSync(new URL('../docs/' + file, import.meta.url));
      assert.ok(data.includes('Made by @cameradesuyo on Instagram'), file);
      assert.ok(data.includes(terms), file);
    }
  }
});
