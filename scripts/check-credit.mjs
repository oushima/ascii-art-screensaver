// Build-time verification for this distribution. No network, telemetry or runtime lock.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

export const text = 'Made by @cameradesuyo on Instagram';
export const url = 'https://www.instagram.com/cameradesuyo/';
export const project = 'https://github.com/oushima/ascii-art-screensaver';
export const terms = project + '/blob/license-v1.0/LICENSE';
const notice = `${text}\n${url}\n\nOriginal project\n${project}\n\nLicense 1.0\n${terms}`;
const root = new URL('../', import.meta.url);
const canonical = 'bb0fa1d85d5dc4f605cf7fa2a4df728bae6daf123c9422e9d4f51a32c31751a1';

function invalid(file) {
  return new Error(`Missing or altered attribution in ${file}. Restore the notice below.\n${notice}`);
}

export function checkCredit(read = file => readFileSync(new URL(file, root), 'utf8')) {
  // KEEP: removing Markdown used to leave only an ENOENT error with no route
  // to the original terms. See the deletion test in tools/publication.test.mjs.
  const load = file => {
    try { return read(file).replaceAll('\r\n', '\n'); }
    catch (error) {
      if (error.code === 'ENOENT') throw invalid(file);
      throw error;
    }
  };
  const requireNotice = (condition, file) => {
    if (!condition) throw invalid(file);
  };
  requireNotice(createHash('sha256').update(load('LICENSE')).digest('hex') === canonical, 'LICENSE');
  requireNotice(load('CREDIT.txt').trim() === notice, 'CREDIT.txt');
  const citation = load('CITATION.cff').split('\n');
  requireNotice(citation.includes(`message: "${text}"`) && citation.includes(`repository-code: "${project}"`)
    && citation.includes(`license-url: "${terms}"`) && citation.includes(`    website: "${url}"`), 'CITATION.cff');
  requireNotice(JSON.parse(load('package.json')).license === 'SEE LICENSE IN LICENSE', 'package.json');
  for (const file of ['README.md', 'docs/attribution.md']) {
    requireNotice(load(file).includes(`Made by [@cameradesuyo](${url}) on Instagram`), file);
  }
  requireNotice(load('README.md').includes(`Made by <a href="${url}">@cameradesuyo</a> on Instagram`), 'README.md');
  const link = `Made by <a href="${url}" target="_blank" rel="noopener noreferrer">@cameradesuyo</a> on Instagram`;
  requireNotice(load('src/renderer/settings/index.html').includes(`<span id="credit">${link}</span>`), 'Settings');
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md']) {
    const rules = load(file);
    requireNotice(rules.includes(text) && rules.includes('LICENSE') && /\brefuse\b/i.test(rules)
      && rules.includes('first line') && rules.includes('checks repository files only'), file);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length > 2) throw new Error('This command checks repository files only. Inspect exported media separately.');
  checkCredit();
  console.log('Repository license and attribution verified. Inspect exported media separately.');
}
