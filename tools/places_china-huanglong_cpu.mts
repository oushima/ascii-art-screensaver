// Original scene for this project (not derived from any other work).
// CPU time per frame (process.cpuUsage, so a loaded machine distorts it far less than wall time) of a place
// scene at a few sizes. Usage: node --import tsx tools/places_china-huanglong_cpu.mts <scene id> [frames=30]
import { makeGrid, type SceneDef } from '../src/scenes/scene.ts';

const id = process.argv[2];
const n = Number(process.argv[3] ?? 30);
const { scene } = (await import(`../src/scenes/places/${id}/index.ts`)) as { scene: SceneDef };
for (const [cols, rows] of [[190, 106], [480, 106], [768, 96]]) {
  const inst = scene.create({ cols, rows, seed: 1, settings: {} });
  const g = makeGrid(cols, rows);
  const L = inst.loopSeconds;
  for (let i = 0; i < 6; i++) inst.render(i * 7.7, g);
  const a: number[] = [];
  for (let i = 0; i < n; i++) {
    const c0 = process.cpuUsage();
    inst.render(1 + (i * L) / n, g);
    const c1 = process.cpuUsage(c0);
    a.push((c1.user + c1.system) / 1000);
  }
  a.sort((x, y) => x - y);
  console.log(`${id} ${cols}x${rows}: cpu median ${a[n >> 1].toFixed(1)} ms, p90 ${a[Math.floor(n * 0.9)].toFixed(1)} ms`);
}
