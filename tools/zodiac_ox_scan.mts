// Original scene for this project (not derived from any other work).
// Largest frame-to-frame jumps of the hero's pose at 1/60 s, including across the loop seam:
//   node --import tsx tools/zodiac_ox_scan.mts <ox|goat>
import { makeGrid } from '../src/scenes/scene.ts';
const id = process.argv[2] ?? 'ox';
const { scene } = await import(`../src/scenes/zodiac/${id}/index.ts`);
const inst: any = scene.create({ cols: 60, rows: 40, seed: 1, settings: {} });
const g = makeGrid(60, 40);
const L = inst.loopSeconds, dt = 1 / 60, n = Math.round(L / dt);
const snap = () => { const p = inst.pose; return [p.x, p.y, p.pitch, p.headPitch, p.headYaw, ...p.feet]; };
const names = ['x', 'y', 'pitch', 'hPitch', 'hYaw', ...Array.from({ length: 12 }, (_, i) => `foot${i >> 2 ? '' : ''}${Math.floor(i / 3)}${'xyz'[i % 3]}`)];
const worst = names.map(() => [0, 0]);
inst.render(-dt, g); let prev = snap();
for (let k = 0; k <= n; k++) {
  inst.render(k * dt, g);
  const cur = snap();
  for (let i = 0; i < cur.length; i++) {
    let d = Math.abs(cur[i] - prev[i]);
    if (i === 0 || i === 5 || i === 8 || i === 11 || i === 14) { const D = inst.D ?? 0; if (D) d = Math.min(d, Math.abs(d - D)); }
    if (d > worst[i][0]) worst[i] = [d, k * dt];
  }
  prev = cur;
}
console.log(names.map((nm, i) => `${nm} ${worst[i][0].toFixed(3)}@${worst[i][1].toFixed(2)}`).join('  '));
// seam: glyph difference between render(L - dt) -> render(0) compared with a normal step
const G2 = makeGrid(190, 106), G3 = makeGrid(190, 106);
const inst2: any = scene.create({ cols: 190, rows: 106, seed: 1, settings: {} });
const diff = (a: number, b: number) => { inst2.render(a, G2); const x = G2.glyph.slice(); inst2.render(b, G3); let c = 0; for (let i = 0; i < x.length; i++) if (x[i] !== G3.glyph[i]) c++; return c; };
console.log(`seam diff ${diff(L - dt, 0)} vs normal ${diff(10, 10 + dt)} and ${diff(20, 20 + dt)}`);
