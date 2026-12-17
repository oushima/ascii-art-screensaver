// Original scene for this project (not derived from any other work).
// Profiles one place scene at a grid size: node --cpu-prof --import tsx tools/places_china-zhangjiajie_prof.mts <id> <cols> <rows>
import { makeGrid, type SceneDef } from '../src/scenes/scene.ts';
const [id, c, r] = process.argv.slice(2);
const { scene } = (await import(`../src/scenes/places/${id}/index.ts`)) as { scene: SceneDef };
const inst = scene.create({ cols: +c, rows: +r, seed: 1, settings: {} });
const g = makeGrid(+c, +r);
const L = inst.loopSeconds;
let worst = 0, wt = 0;
for (let i = 0; i < 60; i++) { const t = (i * L) / 60; const s = performance.now(); inst.render(t, g); const ms = performance.now() - s; if (ms > worst && i > 3) { worst = ms; wt = t; } }
console.log('worst', worst.toFixed(1), 'at', wt);
