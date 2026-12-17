// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Xi'an City Wall and Yongning Gate; facts from Wikipedia "Fortifications of
// Xi'an", the on-site plaque at the South Gate and travel-guide pages on the gate complex):
// - The Ming wall is 12 m high, 12-14 m wide on top and 15-18 m at the base, 13.7 km round; a flat paved top
//   wide enough for traffic (today: bicycles and tandems), an outer parapet with 5,984 crenels, a low inner one.
// - Ramparts (bastions) project from the outer face every 120 m; four corner towers; a moat 18 m wide (here a
//   little wider) and a park ring between the wall and the moat.
// - Yongning (South) Gate: the gate tower (zhenglou) 32 m high and 43 m long, two storeys under three eaves and
//   a hip-and-gable roof, red columns and grey tiles; in front the barbican (wengcheng) enclosure and on its outer
//   wall the arrow tower (jianlou) with 48 arrow windows in four rows of twelve on its front.
// - At dusk and night the gate towers' eaves and ridges are traced with warm lights, red lanterns line the
//   ramparts and the battlements stand out against the sky; cars run on the lane inside the wall and the
//   modern city glows beyond the moat. The view is the classic one from the moat's bank: the long battlemented
//   brick curtain with its bastions receding beside the water and its reflection, the South Gate far ahead.
// - Fetched: wall size, ramparts every 120 m, crenel count, moat size, the gate tower's 32 m and 43 m and its
//   three eaves, the arrow tower's 48 front windows. Recalled (not fetched): the barbican's and arrow tower's plan
//   sizes, the guard houses on the ramparts, the colours; the moat is set 120 m out with the park ring between.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat } from '../kit/mesh.js';
import { brackets, columnRed, curtainWall, glazedTile, hall, hipRoof, lattice, ridgeTile, skirt, TILE_COLORS, vermilion } from '../kit/arch.js';
import { Water, makeRings } from '../kit/water.js';
import { figure, lantern, lightTrail, stroke, glowPoint } from '../kit/cast.js';
import { grain, clampWash } from '../kit/china-great-wall-grain.js';
import { TAU, clamp01, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const TOP = 12; // walkway height
const HW = 7; // half width of the top
const MOAT0 = -45, MOAT1 = -33; // a narrow moat close under the bastions (the wall is the subject, not the water)
const CORNER = 640; // corner towers at x = +-CORNER (drawn closer than the real 1.4 km so one shows beyond the gate)

const NIGHT = { ...MOODS.night, key: [0.34, 0.38, 0.55], amb: [0.13, 0.12, 0.18], horizon: [0.09, 0.06, 0.1], glow: [0.12, 0.07, 0.08], exposure: 1.35, stars: 0.5 };

class XianWall implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.golden, amb: [0.26, 0.2, 0.22] } },
    { at: 0.12, mood: { ...MOODS.sunset, amb: [0.22, 0.15, 0.2] } },
    { at: 0.25, mood: { ...MOODS.dusk, amb: [0.18, 0.14, 0.22], exposure: 1.3 } },
    { at: 0.36, mood: { ...MOODS.blue, amb: [0.14, 0.15, 0.24], exposure: 1.35 } },
    { at: 0.48, mood: NIGHT },
    { at: 0.84, mood: { ...MOODS.blue, amb: [0.14, 0.15, 0.24], exposure: 1.35 } },
  ], L, 262, 120, 30);
  private sky: Sky;
  private mesh = new Mesh();
  private city = new Mesh();
  private water = new Water({ level: -1.6, body: [0.03, 0.05, 0.07], ripple: 0.5, scale: 6, streak: 0.9, reflect: 0.9, mask: (_x, z) => (z > MOAT0 && z < MOAT1 ? 1 : 0) });
  private rings = makeRings(4);
  private lights = new Lights(48);
  private path: LoopPath;
  private p = new Float64Array(6);
  private lanterns: number[][] = []; // x, y, z, size
  private roadB: number[][];
  private back: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 29, minHFov: 44, minVFov: 26 });
    this.back = byAspect(this.cam.aspect, 1, 0);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1300, scale: 800, cover: 0.36, drift: 1, glyphs: false }, { alt: 600, scale: 300, cover: 0.24, drift: 2, gain: 0.5 }] });
    const r = rng(o.seed * 29 + 11);
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 24; m.wave = [0.16, 3, 140, L];

    const brick = cityBrick([0.69, 0.67, 0.63]);
    const top = topPaving([0.55, 0.52, 0.48]);
    const outer = parapet([0.70, 0.67, 0.61], 2.0, true);
    const inner = parapet([0.6, 0.56, 0.5], 1.1, false);
    const ground = mat([0.07, 0.1, 0.07], RAMP.grass, { wash: 0.06 });
    const plaza = mat([0.28, 0.27, 0.26], RAMP.stone, { wash: 0.08, shade: (f) => { if (f.cpm * 2 >= 2 && fract(f.u / 4) < 0.1) f.glyph = f.vGlyph; } });

    // flat tops get their own tag: the outline pass skips them (grazing floors would read as edges everywhere)
    const flat = (cx: number, cz: number, w: number, d: number) => m.quad([cx - w / 2, TOP, cz - d / 2], [cx + w / 2, TOP, cz - d / 2], [cx + w / 2, TOP, cz + d / 2], [cx - w / 2, TOP, cz + d / 2], top, 8, [cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2]);
    // ---- the south wall (along x at z = 0), split in 30 m segments, with the gate block at x = 0
    const seg = (x0: number, x1: number) => {
      // top paving, outer and inner faces (with batter), outer crenellated parapet, low inner parapet
      m.quad([x0, TOP, -HW], [x1, TOP, -HW], [x1, TOP, HW], [x0, TOP, HW], top, 8, [x0, -HW, x1, -HW, x1, HW]);
      m.quad([x1, 0, -HW - 2], [x0, 0, -HW - 2], [x0, TOP + 2, -HW], [x1, TOP + 2, -HW], outer.face, 0, [-x1, -TOP, -x0, -TOP, -x0, 2]);
      m.quad([x0, TOP, -HW + 0.7], [x1, TOP, -HW + 0.7], [x1, TOP + 2, -HW + 0.7], [x0, TOP + 2, -HW + 0.7], outer.face, 0, [x0, 0, x1, 0, x1, 2]);
      m.quad([x0, TOP + 2, -HW], [x1, TOP + 2, -HW], [x1, TOP + 2, -HW + 0.7], [x0, TOP + 2, -HW + 0.7], outer.top, 0, [x0, 0, x1, 0, x1, 0.7]);
      m.quad([x0, 0, HW + 2], [x1, 0, HW + 2], [x1, TOP + 1.1, HW], [x0, TOP + 1.1, HW], inner.face, 0, [x0, -TOP, x1, -TOP, x1, 1.1]);
      m.quad([x1, TOP, HW - 0.7], [x0, TOP, HW - 0.7], [x0, TOP + 1.1, HW - 0.7], [x1, TOP + 1.1, HW - 0.7], inner.face, 0, [-x1, 0, -x0, 0, -x0, 1.1]);
      m.quad([x0, TOP + 1.1, HW - 0.7], [x1, TOP + 1.1, HW - 0.7], [x1, TOP + 1.1, HW], [x0, TOP + 1.1, HW], inner.top, 0, [x0, 0, x1, 0, x1, 0.7]);
    };
    for (const side of [-1, 1]) for (let x = 42; x < CORNER; x += 30) seg(side > 0 ? x : -Math.min(CORNER, x + 30), side > 0 ? Math.min(CORNER, x + 30) : -x);
    // the walls turning north at the corners (seen far off on wide screens)
    for (const sx of [-1, 1]) {
      const x = sx * CORNER;
      for (let z = 0; z < 1200; z += 100) { m.box(x, 0, z + 50, 16, TOP, 100, brick, 0, null); flat(x, z + 50, 16, 100); }
    }
    // ramparts every 120 m on the outer face, each with a small guard house (enemy tower) on some
    for (let k = -12; k <= 12; k++) {
      const x = k * 120;
      if (Math.abs(x) < 130 || Math.abs(x) > CORNER - 40) continue;
      m.box(x, 0, -HW - 8, 20, TOP, 16, brick, 0, null); flat(x, -HW - 8, 20, 16);
      // crenellated parapet round the three outer sides
      const y = TOP;
      m.quad([x + 10, y, -HW - 16], [x - 10, y, -HW - 16], [x - 10, y + 2, -HW - 16], [x + 10, y + 2, -HW - 16], outer.face, 0, [x - 10, 0, x + 10, 0, x + 10, 2]);
      m.quad([x - 10, y, -HW - 15.3], [x + 10, y, -HW - 15.3], [x + 10, y + 2, -HW - 15.3], [x - 10, y + 2, -HW - 15.3], outer.face, 0, [x - 10, 0, x + 10, 0, x + 10, 2]);
      // the bastion's side parapets, so its square battlemented outline reads against the sky
      m.quad([x + 10, y, -HW - 16], [x + 10, y, -HW], [x + 10, y + 2, -HW], [x + 10, y + 2, -HW - 16], outer.face, 0, [-HW - 16, 0, -HW, 0, -HW, 2]);
      m.quad([x - 10, y, -HW], [x - 10, y, -HW - 16], [x - 10, y + 2, -HW - 16], [x - 10, y + 2, -HW], outer.face, 0, [HW, 0, HW + 16, 0, HW + 16, 2]);
    }
    // corner towers: a square bastion with a two-storey tower
    for (const sx of [-1, 1]) {
      const x = sx * (CORNER + 4);
      m.box(x, 0, -6, 30, TOP, 30, brick, 0, null); flat(x, -6, 30, 30);
      hall(m, { cx: x, cz: -6, y0: TOP, bays: 5, bayW: 4.4, depth: 18, colH: 5.5, roof: 'hipGable', eaves: 2, roofH: 6, tile: nightTile(), ridgeMat: nightRidge(), chiwen: 1.4, upturn: 1, wall: vermilion(0.85) });
    }

    // ---- Yongning Gate: the gate block, the gate tower, the barbican and the arrow tower
    const dark = mat([0.02, 0.02, 0.025], RAMP.stone, { wash: 0, shade: (f) => { f.glyph = f.lights > 0.3 && ihash(Math.floor(f.u), Math.floor(f.v), 3) < 0.25 ? GL.colon : 0; f.oR = 0.5 * f.lights; f.oG = 0.3 * f.lights; f.oB = 0.12 * f.lights; } });
    m.box(0, 0, 1, 84, TOP, 26, brick, 0, null); flat(0, 1, 84, 26);
    for (const zf of [-11.95, 13.95]) {
      // the gate passage (arch) through the block, on both faces
      const n = zf < 0 ? -1 : 1;
      const P = (x: number, y: number) => [n < 0 ? x : -x, y, zf + n * 0.05];
      m.quad(P(-3.5, 0), P(3.5, 0), P(3.5, 6), P(-3.5, 6), dark);
      for (let k = 0; k < 6; k++) { const a0 = (Math.PI * k) / 6, a1 = (Math.PI * (k + 1)) / 6; m.quad(P(0, 6), P(Math.cos(a0) * 3.5, 6 + Math.sin(a0) * 3.5), P(Math.cos(a1) * 3.5, 6 + Math.sin(a1) * 3.5), null, dark); }
    }
    // parapets on the gate block
    m.quad([42, TOP, -12], [-42, TOP, -12], [-42, TOP + 2, -12], [42, TOP + 2, -12], outer.face, 0, [-42, 0, 42, 0, 42, 2]);
    // the gate tower: 7 bays (43 m), two storeys under three eaves (an outer veranda eave, then the double-eave hall)
    const tile = nightTile();
    const ridge = nightRidge();
    hall(m, { cx: 0, cz: 1, y0: TOP + 0.6, bays: 7, bayW: 5.2, depth: 14, colH: 8, roof: 'hipGable', eaves: 2, roofH: 7.5, overhang: 2.8, tile, ridgeMat: ridge, chiwen: 2.2, beasts: 5, upturn: 1.6, sweep: 1.7, wall: vermilion(0.9), column: columnRed(), door: lattice([0.42, 0.1, 0.06], [1, 0.7, 0.35]), bracket: brackets(), porch: 2.2 });
    m.box(0, TOP, 1, 48, 0.6, 22, mat([0.55, 0.53, 0.5], RAMP.marble, { wash: 0.12 }));
    skirt(m, 0, 1, 0, 48, 24, 38.5, 15.5, TOP + 4.2, TOP + 6.2, tile, ridge, 1.2, 1.5);
    for (let k = 0; k <= 10; k++) for (const zz of [-10.5, 12.5]) m.box(-22.5 + k * 4.5, TOP + 0.6, zz, 0.6, 3.8, 0.6, columnRed(), 0, null);
    // the barbican: east, west and south walls with crenellated tops
    for (const sx of [-1, 1]) {
      m.box(sx * 62, 0, -21, 14, TOP, 20, brick, 0, null); flat(sx * 62, -21, 14, 20);
      m.quad(sx > 0 ? [69, TOP, -33] : [-69, TOP, -11], sx > 0 ? [69, TOP, -11] : [-69, TOP, -33], sx > 0 ? [69, TOP + 2, -11] : [-69, TOP + 2, -33], sx > 0 ? [69, TOP + 2, -33] : [-69, TOP + 2, -11], outer.face, 0, [0, 0, 22, 0, 22, 2]);
    }
    m.box(0, 0, -27, 138, TOP, 12, brick, 0, null); flat(0, -27, 138, 12);
    m.quad([69, TOP, -33], [-69, TOP, -33], [-69, TOP + 2, -33], [69, TOP + 2, -33], outer.face, 0, [-69, 0, 69, 0, 69, 2]);
    // the arrow tower on the barbican's south wall: a tall brick box with 4 x 12 arrow windows, double eave
    const arrowM = arrowWall([0.5, 0.47, 0.43]);
    m.box(0, TOP, -27, 52, 15, 12, arrowM, 0, null);
    skirt(m, 0, -27, 0, 58, 18, 50, 11.5, TOP + 14.6, TOP + 17, tile, ridge, 1, 1.5);
    m.box(0, TOP + 16.4, -27, 46, 2.8, 9, vermilion(0.8), 0, null);
    hipRoof(m, { cx: 0, cz: -27, w: 52, d: 15, eaveY: TOP + 19, ridgeY: TOP + 26.5, ridge: 34, tile, ridgeMat: ridge, chiwen: 1.8, beasts: 4, upturn: 1.3, sweep: 1.6 }, 0.45);

    // ---- ground: the park ring and the barbican court, the moat's stone banks, the plain beyond
    // the ground in tiles (a long face that passes behind the eye gets loose screen bounds and loses rows)
    const tiles = (x0: number, x1: number, z0: number, z1: number, mt: Material, st: number) => {
      for (let x = x0; x < x1; x += st) for (let z = z0; z < z1; z += st) { const xb = Math.min(x1, x + st), zb = Math.min(z1, z + st); m.quad([x, 0, z], [xb, 0, z], [xb, 0, zb], [x, 0, zb], mt, 5, [x, z, xb, z, xb, zb]); }
    };
    tiles(-3000, 3000, MOAT1, -HW - 2, ground, 60);
    tiles(-3000, 3000, HW + 2, 400, plaza, 100);
    tiles(-3000, 3000, -1600, MOAT0, plaza, 150);
    tiles(-4000, 4000, -3400, -1600, plaza, 400);
    tiles(-4000, 4000, 400, 2400, plaza, 400);
    const bank = cityBrick([0.4, 0.38, 0.35]);
    for (let x = -3000; x < 3000; x += 100) {
      m.quad([x + 100, -2, MOAT1], [x, -2, MOAT1], [x, 0, MOAT1], [x + 100, 0, MOAT1], bank, 5, [-x - 100, -2, -x, -2, -x, 0]);
      m.quad([x, -2, MOAT0], [x + 100, -2, MOAT0], [x + 100, 0, MOAT0], [x, 0, MOAT0], bank, 5, [x, -2, x + 100, -2, x + 100, 0]);
    }

    // ---- the modern city: low blocks inside the wall (heights are restricted there), towers beyond the moat
    const C = this.city;
    C.tag = 7; C.loop = L; C.shimmer = 20; C.wave = [0.2, 4, 260, L];
    const walls = [curtainWall([0.1, 0.1, 0.12], 3.6, 3, 0.4, [1, 0.8, 0.55]), curtainWall([0.12, 0.12, 0.14], 3.4, 2.8, 0.3, [0.75, 0.82, 1]), curtainWall([0.13, 0.11, 0.1], 3.2, 3.2, 0.45, [1, 0.72, 0.45])];
    for (let k = 0; k < 140; k++) {
      const outside = k < 90;
      const x = -2600 + r() * 5200;
      const z = outside ? MOAT0 - 140 - Math.pow(r(), 0.8) * 2600 : HW + 300 + r() * 1300;
      if (!outside && Math.abs(x) > CORNER - 40) continue;
      const far = outside ? (MOAT0 - 140 - z) / 2600 : 0;
      const h = outside ? 25 + r() * (40 + far * 160) : 6 + r() * 10;
      const w = 22 + r() * 30, d = 18 + r() * 26;
      C.box(x, 0, z, w, h, d, walls[k % 3], (r() - 0.5) * 0.3, walls[k % 3]);
    }
    this.roadB = [[-CORNER + 20, 0.3, HW + 18], [CORNER - 20, 0.3, HW + 18], [CORNER - 20, 0.3, HW + 24], [-CORNER + 20, 0.3, HW + 24]];

    // ---- lanterns: on posts along the inner parapet, under the gate tower's eaves, along the barbican
    for (let k = 0; k < 8; k++) this.lanterns.push([-18.2 + k * 5.2, TOP + 7.4, -7.6, 1.0]);
    for (let k = 0; k < 10; k++) this.lanterns.push([-22 + k * 4.9, TOP + 3.2, -33.6, 0.9]);
    // red lanterns hung along the outer battlements and the bastion fronts: the lantern-lit rampart seen from the moat
    for (let x = -CORNER + 30; x < CORNER - 30; x += 20) if (Math.abs(x) > 72) {
      const b = Math.abs(x - Math.round(x / 120) * 120) < 10 && Math.abs(x) > 130;
      this.lanterns.push([x, TOP + 0.9, b ? -HW - 16.6 : -HW - 0.6, 0.75]);
    }

    // ---- the camera: glides low over the moat eastwards (the long battlemented curtain and its bastions
    // receding beside the water, the gate far ahead), then lifts over the moat and drifts back above the water
    const P: number[][] = [];
    const n = 64;
    for (let k = 0; k < n; k++) {
      const th = (TAU * k) / n;
      const q = Math.pow((1 - Math.sin(th)) / 2, 2);
      P.push([-290 - 150 * Math.cos(th), 4 + 7 * q, -46 - 4 * q]);
    }
    this.path = new LoopPath(P);
  }

  render(t: number, g: Grid) { this.draw(t, g); clampWash(g); }

  private draw(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    this.path.at(ph + 0.75, this.p);
    // portrait: a few metres higher, so the gate and the rampart ahead fill the narrow view rather than the paving
    const climb = smooth(0.18, 0.32, ph) * (1 - smooth(0.4, 0.56, ph));
    const ex = this.p[0], lowY = this.p[1] + 3 * this.back;
    const ey = lowY + (TOP + 4.5 - lowY) * climb;
    const ez = this.p[2] + (-1.5 - this.p[2]) * climb;
    // look along the wall: its face, battlements and bastions run off in perspective towards the gate
    const ahead = 152 - 88 * this.back; // portrait turns towards the wall so its face fills the narrow view
    cam.lookAt(ex, ey, ez, ex + ahead + 25 * sway(tt, L, 1, 2, 0.4),
      7 + climb * (TOP - 5) + 3 * sway(tt, L, 2, 3, 1) + 0.3 * (ey - 3.4),
      -6 + 5.5 * climb + 6 * sway(tt, L, 2, 5, 2));
    const on = s.lights;
    this.lights.clear();
    // floodlights on the gate tower and arrow tower (warm, from below)
    this.lights.add(-14, TOP + 2, -16, 2.4 * on, 1.5 * on, 0.7 * on, 30);
    this.lights.add(14, TOP + 2, -16, 2.4 * on, 1.5 * on, 0.7 * on, 30);
    this.lights.add(0, TOP + 12, -20, 1.6 * on, 1.0 * on, 0.5 * on, 30);
    // the gate tower's west and east ends (the faces seen along the rampart)
    this.lights.add(-34, TOP + 3, 1, 2.6 * on, 1.6 * on, 0.75 * on, 30);
    this.lights.add(34, TOP + 3, 1, 2.0 * on, 1.3 * on, 0.6 * on, 26);
    this.lights.add(0, TOP + 3, -44, 1.3 * on, 0.85 * on, 0.4 * on, 34);
    this.lights.add(-40, 4, -20, 0.9 * on, 0.6 * on, 0.3 * on, 30);
    this.lights.add(40, 4, -20, 0.9 * on, 0.6 * on, 0.3 * on, 30);
    // lanterns (the nearest ones also light the stone)
    for (let k = 0; k < this.lanterns.length; k++) {
      const q = this.lanterns[k];
      const near = Math.abs(q[0] - ex) < 70 && Math.abs(q[2] - ez) < 60;
      const sw = 0.06 * Math.sin((TAU * (5 + (k % 4)) * tt) / L + k * 1.3);
      // at dusk the lanterns come on in a wave running east along the rampart (the loop's moment)
      const wave = smooth(0.2 + (q[0] + CORNER) / (2 * CORNER) * 0.12, 0.23 + (q[0] + CORNER) / (2 * CORNER) * 0.12, ph) * (1 - smooth(0.9, 0.97, ph));
      lantern(cv, cam, s, near ? this.lights : null, q[0], q[1], q[2], q[3], on * wave, [1, 0.2, 0.08], sw, k);
    }
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.city.draw(cv, cam, s, tt, undefined, 0, 0, 0, 0, 0, 0.60);
    // cyclists on the rampart: each laps a stadium loop (east on the outer lane, back on the inner one)
    for (let k = 0; k < 9; k++) {
      const u = fract(ph * 1 + k / 9 + ihash(k, 2) * 0.05);
      const span = 260, x0 = -560 + (k % 3) * 70;
      const lane = u < 0.5 ? -3 : 3;
      const x = u < 0.5 ? x0 + span * smoothLin(u * 2) : x0 + span * (1 - smoothLin(u * 2 - 1));
      const dir = u < 0.5 ? 1 : -1;
      this.cyclist(x, lane + (u < 0.5 ? 0 : 0), dir, tt, k, s);
    }
    // a few walkers near the gate
    for (let k = 0; k < 6; k++) {
      const x = -60 - k * 18 + 8 * Math.sin((TAU * tt) / L + k);
      figure(cv, cam, s, x, TOP, -1 + (k % 3) * 2.2, 1.65, on > 0.5 ? [0.32, 0.26, 0.24] : [0.2, 0.17, 0.15], fract((tt * 30) / L + k * 0.3));
    }
    // cars on the ring road and the lane inside the wall
    lightTrail(cv, cam, tt, L, this.roadB, 26, 2, [1, 0.9, 0.7], [1, 0.2, 0.1], 7);
    atmosphere(cv, cam, s, tt, L, { density: 0.9, height: 300 }, false);
    this.rings.n = 0;
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    atmosphere(cv, cam, s, tt, L, { density: 0.9, height: 300 });
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.28 + 0.05, s.rim[2] * 0.3 + 0.07], 1, 1.25, 4, [6, 7, 8]);
    cv.shiftGrain(cam, tt, L, (1 << 1) | (1 << 3) | (1 << 4) | (1 << 5) | (1 << 7));
  }

  /** A cyclist: two wheels and a rider leaning forward, a small lamp at night. */
  private cyclist(x: number, z: number, dir: number, tt: number, k: number, s: { lights: number; key: number[]; amb: number[] }) {
    const cv = this.cv, cam = this.cam;
    const lk = 0.5 + 0.6 * (s.key[0] * 0.5 + s.amb[0] * 2);
    const R = 0.28 * lk, G = 0.25 * lk, B = 0.24 * lk;
    const y = TOP;
    for (const w of [-0.55, 0.55]) {
      if (cam.project(x + w * dir, y + 0.35, z) && cam.ppm > 1.5) {
        const rr = 0.35 * cam.ppm;
        for (let a = 0; a < 8; a++) { const q = (TAU * a) / 8 + (TAU * 40 * tt) / L; cv.putF(cam.sx + Math.cos(q) * rr * 1.5, cam.sy + Math.sin(q) * rr, cam.sd, GL.dot, R, G, B); }
      } else if (cam.project(x + w * dir, y + 0.35, z)) cv.putF(cam.sx, cam.sy, cam.sd, GL.o, R, G, B);
    }
    stroke(cv, cam, x - 0.55 * dir, y + 0.35, z, x + 0.1 * dir, y + 0.9, z, R, G, B);
    stroke(cv, cam, x + 0.1 * dir, y + 0.9, z, x + 0.55 * dir, y + 0.35, z, R, G, B);
    figure(cv, cam, s as never, x - 0.05 * dir, y + 0.55, z, 1.3, [0.3, 0.24, 0.22], fract((tt * 40) / L + k * 0.37));
    if (s.lights > 0.2) glowPoint(cv, cam, x + 0.6 * dir, y + 0.9, z, GL.dot, 1 * s.lights, 0.95 * s.lights, 0.8 * s.lights, 0.25, 0.3);
  }
}

const smoothLin = (u: number) => u; // constant speed along the lane

// ---- materials ----------------------------------------------------------------------------------------------
const fr = (x: number) => x - Math.floor(x);
/** Big grey wall bricks in courses (Ming city wall). */
function cityBrick(al: number[]): Material {
  return mat(al, RAMP.brick, {
    wash: 0.14, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      if (f.lights > 0.05 && f.ny < 0.5) {
        // floodlights at the foot of the wall wash the face warm, strongest low down
        const k = f.lights * 0.6 * Math.pow(clamp01(1 - f.v / TOP), 1.5);
        f.oR = Math.min(1, f.oR + 1.0 * k); f.oG = Math.min(1, f.oG + 0.62 * k); f.oB = Math.min(1, f.oB + 0.28 * k); f.wash = 0.3;
      }
      if (f.cpm * 0.5 * 1.5 < 1.1) { if ((Math.floor(f.v * f.cpm * 1.5) & 3) === 0) f.glyph = f.uGlyph; return; }
      const row = Math.floor(f.v / 0.5);
      if (fr(f.v / 0.5) < 0.2) f.glyph = GL.under; else if (fr(f.u / 1.2 + (row & 1) * 0.5) < 0.1) f.glyph = f.vGlyph;
    },
  });
}
/** The paved top: large square bricks with joints along the wall, worn lighter in the middle (the bike lanes). */
function topPaving(al: number[]): Material {
  return mat(al, RAMP.marble, {
    wash: 0.12, dither: 1,
    shade: (f) => {
      grain(f, RAMP.marble);
      if (f.cpm * 1.2 < 1.4) return;
      if (fr(f.v / 1.2) < 0.12) f.glyph = f.uGlyph; else if (fr(f.u / 1.2 + (Math.floor(f.v / 1.2) & 1) * 0.5) < 0.1) f.glyph = f.vGlyph;
    },
  });
}
/** A parapet face (crenels cut out of the top when `crenel`) and its coping. */
function parapet(al: number[], h: number, crenel: boolean): { face: Material; top: Material } {
  const per = 2.6, gap = 0.7, cut = h - 0.8;
  const isGap = (u: number) => fr(u / per) > 1 - gap / per;
  const face = mat(al, RAMP.brick, {
    wash: 0.14, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      if (crenel && f.v > cut) {
        if (per * f.cpm >= 1.8) { if (isGap(f.u)) { f.discard = true; return; } }
        else if ((Math.floor(f.u * f.cpm) & 1) === 0) f.glyph = GL.pipe;
      }
      if (f.v < 0 && f.lights > 0.05) {
        // floodlights at the foot of the wall wash the face warm, strongest low down
        const k = f.lights * 0.6 * Math.pow(clamp01(-f.v / TOP), 1.5);
        f.oR = Math.min(1, f.oR + 1.0 * k); f.oG = Math.min(1, f.oG + 0.62 * k); f.oB = Math.min(1, f.oB + 0.28 * k); f.wash = 0.3;
      }
      if (f.v < 0 && f.cpm * 0.5 * 1.5 >= 1.1) { const row = Math.floor(f.v / 0.5); if (fr(f.v / 0.5) < 0.2) f.glyph = GL.under; else if (fr(f.u / 1.2 + (row & 1) * 0.5) < 0.1) f.glyph = f.vGlyph; }
    },
  });
  const top = mat([al[0] * 1.1, al[1] * 1.1, al[2] * 1.1], RAMP.stone, {
    wash: 0.16,
    shade: (f) => { if (crenel && per * f.cpm >= 1.8 && isGap(f.u)) { f.discard = true; return; } f.glyph = fr(f.u / 0.9) < 0.5 ? GL.eq : f.uGlyph; },
  });
  return { face, top };
}
/** Grey roof tile whose eave row is traced with warm lights after dark (the gate towers' night outline). */
function nightTile(): Material {
  const base = glazedTile(TILE_COLORS.grey, 0.45);
  const sub = base.shade!;
  return { ...base, shade: (f, cv) => {
    sub(f, cv);
    if (f.lights > 0.05 && f.v < 0.55) {
      const k = f.lights * (0.85 + 0.15 * Math.sin((TAU * 11 * f.tt) / f.L + f.u * 0.7));
      f.glyph = fr(f.u / 0.8) < 0.5 ? GL.o : GL.dash; f.oR = Math.min(1, f.oR * 0.4 + 1.0 * k); f.oG = Math.min(1, f.oG * 0.4 + 0.72 * k); f.oB = Math.min(1, f.oB * 0.4 + 0.3 * k); f.wash = 0.6;
    }
  } };
}
/** Ridge tiles lit along their length after dark. */
function nightRidge(): Material {
  const base = ridgeTile([0.4, 0.4, 0.42]);
  const sub = base.shade!;
  return { ...base, shade: (f, cv) => {
    sub(f, cv);
    if (f.lights > 0.05 && f.v < 0.7) { const k = f.lights * 0.9; f.oR = Math.min(1, f.oR * 0.4 + 1.0 * k); f.oG = Math.min(1, f.oG * 0.4 + 0.7 * k); f.oB = Math.min(1, f.oB * 0.4 + 0.28 * k); f.wash = 0.6; }
  } };
}
/** The arrow tower's front: grey brick with 4 rows of 12 square arrow windows (dark, a faint warm glow at night). */
function arrowWall(al: number[]): Material {
  return mat(al, RAMP.brick, {
    wash: 0.14, dither: 1,
    shade: (f) => {
      grain(f, RAMP.brick);
      // faces are 52 m (front/back) or 18 m (sides) wide; windows in 12 (or 4) columns, 4 rows from 2.5 m up
      const W = f.u > 20 || Math.abs(f.ny) > 0.5 ? 52 : 52;
      void W;
      const cols = 12, cw = 52 / cols;
      const cu = fr(f.u / cw), row = (f.v - 2.2) / 3.1;
      const rf = fr(row);
      // night: the brick is floodlit warm from below; the arrow windows stay dark openings (as on the real tower)
      if (f.lights > 0.05) { const k = f.lights * 0.4 * (1 - Math.min(1, f.v / 16) * 0.5); f.oR = Math.min(1, f.oR + 0.95 * k); f.oG = Math.min(1, f.oG + 0.62 * k); f.oB = Math.min(1, f.oB + 0.28 * k); f.wash = 0.3; }
      if (row >= 0 && row < 4 && Math.abs(cu - 0.5) < 0.16 && Math.abs(rf - 0.5) < 0.2) {
        f.glyph = cw * f.cpm < 1.5 ? GL.dot : GL.colon; f.oR = 0.05; f.oG = 0.04; f.oB = 0.04; f.wash = 0.02;
        return;
      }
      // white-painted frames around each window (as on the real tower)
      if (row >= -0.1 && row < 4.1 && cw * f.cpm >= 3 && Math.abs(cu - 0.5) < 0.26 && Math.abs(rf - 0.5) < 0.3) { f.glyph = GL.eq; f.oR = Math.min(1, f.oR * 1.5); f.oG = Math.min(1, f.oG * 1.5); f.oB = Math.min(1, f.oB * 1.5); }
    },
  });
}


export const scene = { id: 'china-xian-city-wall', name: "Xi'an City Wall", create: (o: SceneOptions) => new XianWall(o) } satisfies SceneDef;
