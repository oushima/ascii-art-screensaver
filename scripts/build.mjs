// Bundles main, preload and the two renderer pages with esbuild, and copies the static files.
import { build, context } from 'esbuild';
import { checkCredit } from './check-credit.mjs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

checkCredit();
const watch = process.argv.includes('--watch');
// --out=DIR builds into DIR/dist (plus a package.json), so several people can build and run at once.
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
const D = out ? `${out}/dist` : 'dist';
if (out) mkdirSync(out, { recursive: true });
// --places=id1,id2: a private build registers only those place scenes (the shared registry stays untouched)
const only = process.argv.find((a) => a.startsWith('--places='))?.slice(9);
let alias;
if (out) {
  execFileSync(process.execPath, ['scripts/gen-places.mjs', ...(only ? [`--only=${only}`] : []), `--to=${resolve(out)}/registry.ts`], { stdio: 'inherit' });
  alias = { '@places-registry': `${resolve(out)}/registry.ts` };
} else execFileSync(process.execPath, ['scripts/gen-places.mjs'], { stdio: 'inherit' });
if (!watch) rmSync(D, { recursive: true, force: true });
mkdirSync(D, { recursive: true });
if (out) writeFileSync(`${out}/package.json`, JSON.stringify({ name: 'screensaver-build', version: '0.0.0', main: `${D}/main/main.js` }));

const common = { bundle: true, sourcemap: true, logLevel: 'info', target: 'chrome140', ...(alias ? { alias } : {}) };
const jobs = [
  { ...common, entryPoints: ['src/main/main.ts'], outfile: `${D}/main/main.js`, platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' },
  { ...common, entryPoints: ['src/sim/sim.ts'], outfile: `${D}/sim/sim.js`, platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' },
  { ...common, entryPoints: ['src/sim/render-worker.ts'], outfile: `${D}/sim/render-worker.js`, platform: 'node', format: 'cjs', target: 'node22' },
  { ...common, entryPoints: ['src/preload/preload.ts'], outfile: `${D}/preload/preload.js`, platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' },
  { ...common, entryPoints: ['src/renderer/saver/saver.ts'], outfile: `${D}/renderer/saver/saver.js`, platform: 'browser', format: 'iife' },
  { ...common, entryPoints: ['src/renderer/settings/preview-worker.ts'], outfile: `${D}/renderer/settings/preview-worker.js`, platform: 'browser', format: 'iife' },
  { ...common, entryPoints: ['src/renderer/settings/settings.ts'], outfile: `${D}/renderer/settings/settings.js`, platform: 'browser', format: 'iife' },
];
const copy = () => {
  for (const d of ['saver', 'settings']) {
    mkdirSync(`${D}/renderer/${d}`, { recursive: true });
    cpSync(`src/renderer/${d}`, `${D}/renderer/${d}`, { recursive: true, filter: (s) => !s.endsWith('.ts') });
  }
};
copy();
if (watch) {
  for (const j of jobs) (await context(j)).watch();
  console.log('watching…');
} else {
  await Promise.all(jobs.map((j) => build(j)));
}
