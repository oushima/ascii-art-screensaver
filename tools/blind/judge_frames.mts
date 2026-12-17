// Usage: node --import tsx tools/blind/judge_frames.mts <prep output directory> [parallel requests]
// PLACES_JUDGE_MODEL sets the same model alias for the whole round.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SCENE_LIST } from '../../src/shared/settings.js';

const [dir, concurrency = '4'] = process.argv.slice(2);
if (!dir || !Number.isSafeInteger(Number(concurrency)) || Number(concurrency) < 1) {
  throw new Error('Give a prepared batch directory and a positive concurrency.');
}
type Choice = { id: string; label: string };
const choicesFile = path.join(dir, 'choices.json');
const scoped = existsSync(choicesFile);
const rawChoices = scoped ? readFileSync(choicesFile, 'utf8') : undefined;
const catalogue: Choice[] = rawChoices === undefined
  ? JSON.parse(readFileSync(new URL('./baseline-catalogue.json', import.meta.url), 'utf8')).filter(({ id }: Choice) => id.startsWith('china-'))
  : JSON.parse(rawChoices);
if (scoped) {
  const current = new Map(SCENE_LIST.map(({ id, label }) => [id, label]));
  if (catalogue.length !== current.size || new Set(catalogue.map(({ id }) => id)).size !== catalogue.length
    || catalogue.some(({ id, label }) => current.get(id) !== label)) throw new Error('Blind choices must cover the full scene picker');
}
const names = catalogue.map(({ label }) => label).sort();
const choices = new Set(names);
const prompt = scoped
  ? `Which scene does this procedural ASCII-art image depict? Describe the most distinctive visible features in a short phrase and select the matching scene from the list. Reply on one line in the format "visible features | exact scene name".\n${names.join('\n')}`
  : `Which real place does this procedural ASCII-art image depict? Look closely at the image, describe the most distinctive things you actually see in a short phrase, then select the matching place from the list. Reply on one line in the format "visible features | exact place name".\n${names.join('\n')}`;
const provenance = rawChoices === undefined ? {} : {
  choicesSha256: createHash('sha256').update(rawChoices).digest('hex'),
  buildSha256: JSON.parse(readFileSync(path.join(dir, 'capture.json'), 'utf8')).buildSha256 as string,
};
const output = path.join(dir, 'votes.jsonl');
const expectedFrames = Object.keys(JSON.parse(readFileSync(path.join(dir, 'key.json'), 'utf8'))).sort();
const frames = readdirSync(path.join(dir, 'judge')).filter((name) => /^f\d+\.png$/.test(name)).sort();
if (JSON.stringify(frames) !== JSON.stringify(expectedFrames)) throw new Error('Prepared frames and capture key differ');

interface Read { pick: string | null; evidence: string; rawResponse: string; imageSha256: string; messageId: string; model: string }
interface Vote extends Read { frame: string; read: number }
const completed = new Set<string>();
try {
  for (const line of readFileSync(output, 'utf8').trim().split('\n').filter(Boolean)) {
    const vote = JSON.parse(line) as Vote;
    completed.add(`${vote.frame}:${vote.read}`);
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}
const jobs = [1, 2, 3].flatMap((read) => frames.map((frame) => ({ frame, read })))
  .filter(({ frame, read }) => !completed.has(`${frame}:${read}`));
const cwd = mkdtempSync(path.join(os.tmpdir(), 'screensaver-blind-'));
const model = scoped ? 'claude-opus-5-5' : process.env.PLACES_JUDGE_MODEL ?? 'sonnet';
const args = [
  '-p', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
  '--model', model, '--no-session-persistence', '--setting-sources', '', '--tools', '',
  '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
  '--system-prompt', scoped ? 'Identify the scene depicted in the image from the supplied names.' : 'Identify the place depicted in the image from the supplied names.',
  '--exclude-dynamic-system-prompt-sections',
];

function judge(frame: string): Promise<Read> {
  const bytes = readFileSync(path.join(dir, 'judge', frame));
  const imageSha256 = createHash('sha256').update(bytes).digest('hex');
  const data = bytes.toString('base64');
  const message = { type: 'user', message: { role: 'user', content: [
    { type: 'text', text: prompt },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data } },
  ] } };
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd, timeout: 60_000 });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', (s) => { stdout += s; });
    child.stderr.setEncoding('utf8').on('data', (s) => { stderr += s; });
    child.stdin.on('error', reject);
    child.once('error', reject);
    child.once('close', (code) => {
      try {
        const lines = stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
        const result = lines.find((line) => line.type === 'result');
        if (code !== 0 || !result || result.is_error) {
          throw new Error((result?.result || stderr || `judge process exited ${code}`).trim());
        }
        const answer = String(result.result).trim();
        const separator = answer.lastIndexOf('|');
        const label = answer.slice(separator + 1).trim();
        const evidence = answer.slice(0, separator).trim();
        const reply = lines.find((line) => line.type === 'assistant' && line.message?.id)?.message;
        if (!reply?.model) throw new Error('Missing model response identity');
        // A completed response with no valid choice is a wrong read, so it cannot be retried.
        const pick = separator >= 1 && choices.has(label) ? label : null;
        resolve({ pick, evidence, rawResponse: answer, imageSha256, messageId: reply.id, model: reply.model });
      } catch (error) { reject(error); }
    });
    child.stdin.end(`${JSON.stringify(message)}\n`);
  });
}

let next = 0, succeeded = 0, failed = 0;
async function worker() {
  while (next < jobs.length) {
    const { frame, read } = jobs[next++];
    try {
      const answer = await judge(frame);
      appendFileSync(output, `${JSON.stringify({ frame, read, ...answer, ...provenance } satisfies Vote)}\n`);
      if (++succeeded % 18 === 0) console.log(`${completed.size + succeeded}/${frames.length * 3} votes`);
    } catch (error) {
      failed++;
      console.error(frame, read, error instanceof Error ? error.message : error);
    }
  }
}

await Promise.all(Array.from({ length: Math.min(Number(concurrency), jobs.length) }, worker));
rmdirSync(cwd);
console.log(`${completed.size + succeeded}/${frames.length * 3} votes, ${failed} failed reads`);
if (failed) process.exitCode = 1;
