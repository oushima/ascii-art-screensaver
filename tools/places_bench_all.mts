// Original scene for this project (not derived from any other work).
// Median CPU time per frame at 190x106, 480x106 and 768x96. Interleave each
// scene with Lujiazui at the same size and print both actual milliseconds and the ratio.
// Usage: node --import tsx tools/places_bench_all.mts [ids comma separated]
import { makeGrid, type SceneDef } from '../src/scenes/scene.js';
import { PLACES } from '@places-registry';
import { scene as pilot } from '../src/scenes/places/china-lujiazui/index.js';

const want = process.argv[2]?.split(',');
const sizes: [number, number][] = [[190, 106], [480, 106], [768, 96]];
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
function warm(def: SceneDef, cols: number, rows: number) {
  const scene = def.create({ cols, rows, seed: 1, settings: {} });
  const grid = makeGrid(cols, rows);
  for (let i = 0; i < 10; i++) scene.render(i * 4.7, grid);
  return (t: number) => {
    const start = cpu();
    scene.render(t, grid);
    return cpu() - start;
  };
}

const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
console.log('scene cells scene_ms pilot_ms ratio');
for (const [cols, rows] of sizes) {
  const reference = warm(pilot, cols, rows);
  for (const def of PLACES) {
    if (want && !want.includes(def.id)) continue;
    const render = def.id === pilot.id ? reference : warm(def, cols, rows);
    const sceneTimes: number[] = [], pilotTimes: number[] = [];
    for (let i = 0; i < 21; i++) {
      const t = 9 + i * 5.37;
      if (i & 1) {
        pilotTimes.push(reference(t));
        sceneTimes.push(render(t));
      } else {
        sceneTimes.push(render(t));
        pilotTimes.push(reference(t));
      }
    }
    const ms = median(sceneTimes), before = median(pilotTimes);
    console.log(def.id, `${cols}x${rows}`, ms.toFixed(2), before.toFixed(2), (ms / before).toFixed(2));
  }
}
