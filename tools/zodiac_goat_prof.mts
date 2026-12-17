// Original scene for this project (not derived from any other work).
// Time each drawing part of a zodiac scene: node --import tsx tools/zodiac_goat_prof.mts <ox|goat> <cols> <rows>
import { makeGrid } from '../src/scenes/scene.ts';
const which = process.argv[2] ?? 'ox';
const cols = +(process.argv[3] ?? 190), rows = +(process.argv[4] ?? 106);
const mod = await import(`../src/scenes/zodiac/${which}/index.ts`);
const inst: any = mod.scene.create({ cols, rows, seed: 1, settings: {} });
const g = makeGrid(cols, rows);
const acc: Record<string, number> = {};
function wrap(obj: any, name: string, label: string) {
  const f = obj[name].bind(obj);
  obj[name] = (...a: any[]) => { const s = performance.now(); const r = f(...a); acc[label] = (acc[label] ?? 0) + performance.now() - s; return r; };
}
for (const v of [inst.valley, inst.crag].filter(Boolean)) for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(v))) if (k.startsWith('draw') || k === 'shafts') wrap(v, k, k);
const hero = inst.ox ?? inst.goat;
for (const k of ['drawTorso', 'drawLegs', 'drawHead', 'drawTail']) wrap(hero, k, 'hero.' + k);
for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(inst))) if (k.startsWith('draw')) wrap(inst, k, 'scene.' + k);
const N = 20; const ms: number[] = [];
for (let i = 0; i < N; i++) { const s = performance.now(); inst.render(3 + i * 2.9, g); ms.push(performance.now() - s); }
ms.sort((a, b) => a - b);
console.log(`median ${ms[N >> 1].toFixed(1)} ms`);
for (const [k, t] of Object.entries(acc).sort((a, b) => b[1] - a[1])) console.log(k.padEnd(24), (t / N).toFixed(2));
