// Original scene for this project (not derived from any other work).
// Longest run of one cell keeping the same lit glyph, for several seeds and sizes.
// Usage: node --import tsx tools/zodiac_zodiac-rabbit_burnin.mts <scene index path> <cols> <rows> <seed>...
import { makeGrid, type SceneDef } from '../src/scenes/scene.ts';
const [path, cs, rs, ...seeds] = process.argv.slice(2);
const { scene } = (await import(path)) as { scene: SceneDef };
const cols = +cs, rows = +rs;
for (const seed of seeds.map(Number)) {
  const inst = scene.create({ cols, rows, seed, settings: {} });
  const g = makeGrid(cols, rows);
  const L = inst.loopSeconds, dt = 0.5, steps = Math.round(L / dt);
  const frames: Uint8Array[] = [];
  for (let k = 0; k < steps; k++) { inst.render(k * dt, g); frames.push(g.glyph.slice()); }
  let worst = 0, at = 0;
  for (let i = 0; i < cols * rows; i++) {
    let run = 0, prev = -1;
    for (let k = 0; k < 2 * steps; k++) {
      const v = frames[k % steps][i];
      if (v !== 0 && v === prev) { run++; if (run > worst) { worst = run; at = i; } } else run = 0;
      prev = v;
      if (run >= steps) break;
    }
  }
  console.log(`${cols}x${rows} seed ${seed}: longest static ${(worst * dt).toFixed(1)} s at ${at % cols},${Math.floor(at / cols)}`);
}
