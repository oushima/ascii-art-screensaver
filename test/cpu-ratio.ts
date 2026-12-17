// Original scene for this project (not derived from any other work).
// Frame-time checks as CPU time next to the Lujiazui pilot, so machine load cancels out.
import { makeGrid, type SceneDef } from '../src/scenes/scene.js';
import { scene as pilot } from '../src/scenes/places/china-lujiazui/index.js';

const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
function med(d: SceneDef, cols = 190): number {
  const inst = d.create({ cols, rows: 106, seed: 1, settings: {} });
  const g = makeGrid(cols, 106);
  for (let i = 0; i < 6; i++) inst.render(i * 0.7, g);
  const v: number[] = [];
  for (let i = 0; i < 15; i++) { const a = cpu(); inst.render(10 + i * 2.37, g); v.push(cpu() - a); }
  v.sort((x, y) => x - y); return v[7];
}
/** Cost of a scene at 190x106 as a multiple of the pilot (7.5-8 ms on a quiet machine); best of three. */
export function costRatio(def: SceneDef, cols = 190): number {
  let r = Infinity;
  for (let k = 0; k < 3 && r > 3; k++) r = Math.min(r, med(def, cols) / med(pilot, cols));
  return r;
}
