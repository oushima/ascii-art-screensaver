// Original scene for this project (not derived from any other work).
// Close-up renders of the quadruped rig (ANIMAL=dog for the dog) for checking the model: several head yaws, pitches and jaw values.
import sharp from 'sharp';
import { makeGrid, type Grid } from '../src/scenes/scene.ts';
import { Quad, restPose } from '../src/scenes/zodiac/zodiac-tiger/quad.ts';
import { TIGER, TigerCoat } from '../src/scenes/zodiac/zodiac-tiger/tiger.ts';
import { DOG, DogCoat } from '../src/scenes/zodiac/zodiac-dog/dog.ts';
const who = process.env.ANIMAL === 'dog' ? { S: DOG, C: DogCoat } : { S: TIGER, C: TigerCoat };

export async function toPng(g: Grid, out: string, width = 1000) {
  const CW = 12, CH = 18, cols = g.cols, rows = g.rows;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * CW}" height="${rows * CH}"><rect width="100%" height="100%" fill="#000"/><g font-family="Menlo" font-size="19" text-anchor="middle">`;
  const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, gl = g.glyph[i];
    if (!gl) continue;
    svg += `<text x="${c * CW + 6}" y="${r * CH + 14}" fill="rgb(${Math.round(g.ink[i * 3] * 255)},${Math.round(g.ink[i * 3 + 1] * 255)},${Math.round(g.ink[i * 3 + 2] * 255)})">${esc(String.fromCharCode(32 + gl))}</text>`;
  }
  svg += '</g></svg>';
  await sharp(Buffer.from(svg)).resize({ width }).png().toFile(out);
}

const [mode, out, a1, a2, a3] = process.argv.slice(2);
const cols = 200, rows = 80;
const g = makeGrid(cols, rows);
const panels = 4;
const pw = cols / panels;
const LIGHT = { key: [-0.35 / 1.0, 0.6, -0.72], keyCol: [1, 0.97, 0.9], amb: [0.05, 0.07, 0.06], rimCol: [0.3, 0.85, 0.6], rimDir: [0.8, 0.6], edgeCol: [0.2, 0.5, 0.35], fill: 0.3 };
const l = Math.hypot(...(LIGHT.key as [number, number, number])); LIGHT.key = LIGHT.key.map((v) => v / l);
for (let k = 0; k < panels; k++) {
  const q = new Quad(who.S, cols, rows, 0.01);
  const p = restPose();
  p.speedK = 0; p.stride = 0.9;
  const yawV = +(a3 ?? 0.4);
  if (mode === 'head') { p.headYaw = (Math.PI / 2 - yawV) * k / 3; p.jaw = +(a1 ?? 0) ; p.headPitch = +(a2 ?? 0); p.earBack = p.jaw * 0.5; p.tongue = p.jaw > 0 ? 1 : 0; }
  else { p.phase = k * 0.25; p.speedK = 1; p.gait = +(a1 ?? 0); }
  q.build(p);
  const ppu = mode === 'head' ? 900 : 380;
  const sub = makeGrid(cols, rows);
  const view = { ax: (k + 0.5) * pw * 12 - (mode === 'head' ? ppu * 1.05 : ppu * 0.2), ay: mode === 'head' ? 40 * 18 + ppu * 0.25 : 60 * 18, ppu, yaw: yawV, pitch: 0.13, camD: 6, pivotY: 0.6 };
  q.render(sub, view, new who.C(), LIGHT as never);
  const tx = (k + 0.5) * pw * 12, ty = rows * 18 * 0.5;
  if (mode === 'head') { view.ax += tx - q.headScreen[0]; view.ay += ty - q.headScreen[1]; sub.glyph.fill(0); sub.ink.fill(0); q.render(sub, view, new who.C(), LIGHT as never); }
  q.features(sub, [0.75, 1, 0.35], 1, [0.85, 0.9, 0.8]);
  for (let r = 0; r < rows; r++) for (let c = Math.floor(k * pw); c < Math.floor((k + 1) * pw); c++) {
    const i = r * cols + c; g.glyph[i] = sub.glyph[i]; g.ink.set(sub.ink.subarray(i * 3, i * 3 + 3), i * 3);
  }
}
await toPng(g, out, 1600);
