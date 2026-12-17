// Original scene for this project (not derived from any other work).
// Draw the rat alone on black in a few poses and print its bounding box as a fraction of the grid.
//   node --import tsx tools/zodiac_rat_hero.mts <cols> <rows> <yaw> <pose: run|rear|leap> <out.png>
import { makeGrid } from '../src/scenes/scene.ts';
import { Raster, CH } from '../src/scenes/dragon/raster.ts';
import { Beast, Pose } from '../src/scenes/zodiac/zodiac-rat/beast.ts';
import { RAT } from '../src/scenes/zodiac/zodiac-rat/ratspec.ts';
import { PIG } from '../src/scenes/zodiac/zodiac-pig/pigspec.ts';
import { Cam } from '../src/scenes/zodiac/zodiac-rat/common.ts';
import { Painter } from '../src/scenes/zodiac/zodiac-rat/paint.ts';
import { gridPng } from './zodiac_rat_png.mts';

const [colsS, rowsS, yawS, pose, out] = process.argv.slice(2);
const cols = +colsS, rows = +rowsS;
const VIEW_H = +(process.env.VH ?? 2.3);
const g = makeGrid(cols, rows);
const r = new Raster();
const cam = new Cam();
cam.scale = (rows * CH) / VIEW_H; cam.camD = 6; cam.yaw = +yawS; cam.pitch = +(process.env.PITCH ?? -0.22);
cam.cx = +(process.env.CX ?? 0.4); cam.cy = +(process.env.CY ?? 0.6); cam.cz = 0;
cam.begin(r, g);
const pt = new Painter(r);
pt.setup(cam, cols, rows, 0);
const b = new Beast(process.env.SPEC === 'pig' ? PIG : RAT, 1, VIEW_H / rows);
const P = new Pose();
P.y = 0.42; P.stride = 0.7; P.gait = 0.3; P.bound = 1; P.tailLift = 0.25; P.whisker = 0.2; P.earL = 0.3; P.earR = 0.3;
if (process.env.SPEC === 'pig') { P.y = 0.34; P.ground = -0.38; P.bound = 0; P.tailLift = 0; P.earL = 0.1; P.earR = 0.1; P.headYaw = +(process.env.HY ?? 0); P.neckPitch = -0.22; P.headPitch = 0.04; }
if (pose === 'rear') { P.pitch = 1.15; P.y = 0.36; P.tuck = 1; P.headPitch = -0.9; P.neckPitch = -0.2; P.headYaw = 0.5; P.sit = 1; P.bound = 0; P.gait = 0; }
if (pose === 'leap') { P.y = 0.95; P.air = 1; P.pitch = 0.15; P.tailLift = 0.5; }
b.layout(P);
b.draw(pt, P);
let c0 = 1e9, c1 = -1, r0 = 1e9, r1 = -1, lit = 0;
for (let rr = 0; rr < rows; rr++) for (let c = 0; c < cols; c++) if (g.glyph[rr * cols + c]) { lit++; c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, rr); r1 = Math.max(r1, rr); }
console.log(`bbox cols ${c0}-${c1} (${((c1 - c0 + 1) / cols * 100).toFixed(0)}%) rows ${r0}-${r1} (${((r1 - r0 + 1) / rows * 100).toFixed(0)}%) lit ${lit}`);
await gridPng(g, out);
