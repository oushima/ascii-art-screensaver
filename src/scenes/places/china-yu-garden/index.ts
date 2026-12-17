// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Yu Garden and the Huxinting Teahouse, old city of Shanghai; facts from
// Wikipedia "Yu Garden", "Huxinting" and Shanghai tourism write-ups):
// - The Mid-Lake Pavilion teahouse (Huxinting, 1784) stands on a stone base in the middle of a pond: two storeys
//   of dark timber and lattice under grey tile roofs whose many corners (about 28) sweep sharply upwards.
// - The Nine-Turn (Jiuqu) Bridge zigzags across the pond from the bazaar to the teahouse in nine legs with
//   low stone parapets; koi crowd the water under it.
// - Round the pond stand the two-storey shop halls of the Yuyuan bazaar with stacked upturned eaves; at night
//   every eave and ridge is traced in gold light, lattice windows glow and red lanterns hang everywhere
//   (strings of them at the Lantern Festival); the garden's famous whitewashed wall carries a long grey dragon
//   whose body undulates along its top and ends in a head.
// - What tells it from the Suzhou gardens: a lantern-lit night, the gold-outlined two-storey teahouse in the
//   middle of the water, the long zigzag bridge, the dense bazaar ring; no moon gate framing.
// - Sizes after photos: teahouse base about 18 x 13 m, ridge about 15 m above the water, bridge legs about 6 m,
//   pond about 100 m across (made a little rounder than the real one so the camera can circle the teahouse).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { Frag, Lights, Material, Mesh, cylinder, extrude, mat, sphere, tube } from '../kit/mesh.js';
import { curtainWall, glazedTile, hall, lattice, marble, timber, whitewash } from '../kit/arch.js';
import { beacon, blob, glowPoint, lantern, stroke } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, noise, rng, smooth } from '../kit/core.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.62, far: 0.55, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const POND_R = 50;
/** Pond edge radius by angle (a lobed round pond). */
const pondR = (a: number) => POND_R + 5 * Math.sin(3 * a + 0.7) + 3 * Math.sin(5 * a);
const GOLD = [1, 0.74, 0.32];
const DRAGON_A = (-80 * Math.PI) / 180; // the dragon wall runs north along the east side; its head is the north end
const JADE = [-25, -3]; // the Exquisite Jade Rock on its islet
const NIGHT = { ...MOODS.night, horizon: [0.07, 0.05, 0.08], glow: [0.1, 0.06, 0.06], key: [0.3, 0.32, 0.45], amb: [0.06, 0.06, 0.09], exposure: 1.4, fog: [0.06, 0.05, 0.07], fogDensity: 0.0006, stars: 0.4 };
// Lujiazui seen from the garden (x east, z north, metres from the teahouse): about 2 km to the north-east, the
// Pearl to the left of the three supertalls, which stand in the order Jin Mao, SWFC, Shanghai Tower to the right
const PEARL = [900, 1260], JINMAO = [1290, 1180], SWFC = [1460, 1230], SHT = [1420, 1050];

class YuGarden implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.dusk, fogDensity: 0.0007 } },
    { at: 0.12, mood: { ...MOODS.blue, fogDensity: 0.0007, exposure: 1.3 } },
    { at: 0.26, mood: NIGHT },
    { at: 0.84, mood: NIGHT },
    { at: 0.93, mood: { ...MOODS.blue, fogDensity: 0.0007, exposure: 1.3 } },
  ], L, 250, 40, 34);
  private sky: Sky;
  private water = new Water({ level: 0, body: [0.03, 0.05, 0.05], ripple: 0.4, scale: 4, streak: 0.9, reflect: 0.92, glitter: 0.5 });
  private flora = new Flora();
  private tea = new Mesh();
  private sky2 = new Mesh();
  private beacons: number[][] = [];
  private ring = new Mesh();
  private bridge = new Mesh();
  private rings = makeRings(48);
  private lights = new Lights(40);
  private bridgePts: number[][] = [];
  private posts: number[][] = [];
  private strings: number[][] = [];
  private koi: number[][] = [];
  private dragon: number[][] = [];
  private radius: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 38, minHFov: 56, minVFov: 30 });
    this.radius = byAspect(this.cam.aspect, 30, 44);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 600, scale: 400, cover: 0.35, drift: 1, gain: 0.4 }], moonSize: 2.2, starDensity: 4 });
    const r = rng(o.seed * 37 + 5);
    const tile = (k: number) => this.glowTile(glazedTile([0.24, 0.24, 0.26], 0.32), k);
    const ridge = this.glowTile(mat([0.2, 0.2, 0.22], RAMP.tile, { wash: 0.1, shade: (f) => { f.glyph = fract(f.u / 0.6) < 0.4 ? GL.eq : f.uGlyph; } }), 2);
    const wood = timber([0.32, 0.14, 0.08]);
    const red = mat([0.55, 0.12, 0.07], RAMP.timber, { wash: 0.15, shade: (f) => { if (fract(f.u / 0.5) < 0.3) f.glyph = f.vGlyph; } });
    // teahouse walls: dark timber with rows of lattice windows, each lit warm from inside at night
    const win: Material = mat([0.3, 0.12, 0.06], RAMP.timber, {
      wash: 0.12,
      shade: (f) => {
        const a = fract(f.u / 1.5), b = fract((f.v - 0.9) / 2.6), row = (f.v - 0.9) / 2.6;
        if (row < 0 || row > 2 || b > 0.78 || a < 0.14 || a > 0.86) { if (a < 0.08) f.glyph = f.vGlyph; return; }
        const on = f.lights * (0.8 + 0.2 * Math.sin((TAU * 7 * f.tt) / L + Math.floor(f.u / 1.5) * 1.3 + f.x));
        const fine = f.cpm * 0.3 > 1.6;
        const bar = fine && (fract(f.u / 0.3) < 0.25 || fract(f.v / 0.3) < 0.25);
        f.glyph = bar ? GL.plus : fine ? GL.hash : (Math.floor(f.u * f.cpm) & 1 ? GL.eq : GL.colon);
        const k = on * (bar ? 0.45 : 0.85);
        f.oR = Math.min(1, f.oR * 0.5 + 1 * k); f.oG = Math.min(1, f.oG * 0.5 + 0.62 * k); f.oB = Math.min(1, f.oB * 0.5 + 0.24 * k); f.wash = 0.4 * on;
      },
    });
    const stone = marble(0.5, 1.4, [0.5, 0.49, 0.46]);

    // ---- the teahouse: a stone base in the water, a two-storey main block with a double eave, two lower wings
    // with their own hip-and-gable roofs and a little corner pavilion, so many roof corners sweep up
    const T = this.tea;
    T.tag = 4; T.loop = L; T.shimmer = 20; T.wave = [0.12, 4, 20, L];
    T.box(0, -0.6, 0, 22, 1.8, 15, stone);
    const tr = tile(1);
    hall(T, { cx: 0, cz: 0, y0: 1.2, bays: 4, bayW: 3, depth: 9, colH: 4.4, roof: 'hipGable', eaves: 2, roofH: 5.2, overhang: 1.6, tile: tr, ridgeMat: ridge, wall: win, door: win, column: red, bracket: wood, doors: 5, upturn: 2.8, sweep: 2.1, chiwen: 0.8, porch: 0.9 });
    // little corner pavilions with flying eaves crowd round the main block (dozens of upturned corners)
    for (const [px0, pz0] of [[-8.5, -5.8], [8.5, -5.8], [-8.5, 5.8], [8.5, 5.8]]) hall(T, { cx: px0, cz: pz0, y0: 1.2, bays: 1, bayW: 3, depth: 3, colH: 3.4, roof: 'pyramid', roofH: 3, overhang: 1.1, tile: tr, ridgeMat: ridge, wall: win, door: win, column: red, bracket: wood, doors: 1, upturn: 1.6, sweep: 2 });
    for (const sx of [-1, 1]) {
      hall(T, { cx: sx * 8.2, cz: 0, y0: 1.2, yaw: sx * Math.PI / 2, bays: 3, bayW: 2.6, depth: 5, colH: 3.2, roof: 'hipGable', roofH: 2.6, overhang: 1.1, tile: tr, ridgeMat: ridge, wall: win, door: win, column: red, bracket: wood, doors: 3, upturn: 1.5, sweep: 1.9, porch: 0.6 });
    }
        // ---- the Nine-Turn Bridge: nine legs from the south shore to the teahouse
    const B = this.bridge;
    B.tag = 5; B.loop = L; B.shimmer = 16;
    const slab = mat([0.5, 0.49, 0.45], RAMP.stone, { wash: 0.14, emit: [0.045, 0.048, 0.039], shade: (f) => { if (fract(f.u / 1.5) < 0.08) f.glyph = f.vGlyph; } });
    const rail = mat([0.58, 0.57, 0.53], RAMP.marble, {
      twoSided: true, wash: 0.12,
      // stone parapet with panels; at night a line of small gold lights along its top
      shade: (f) => {
        const on = this.onAt(f.tt, f.x, f.z);
        if (f.v > 0.72 && on > 0.05) { f.glyph = fract(f.u / 0.8) < 0.5 ? GL.dot : GL.colon; f.oR = Math.min(1, f.oR + GOLD[0] * on); f.oG = Math.min(1, f.oG + GOLD[1] * on); f.oB = Math.min(1, f.oB + GOLD[2] * on * 0.8); f.wash = 0.45; return; }
        if (fract(f.u / 1.6) < 0.12) f.glyph = f.vGlyph; else if (f.v > 0.7) f.glyph = GL.dash;
      },
    });
    let px = -26, pz = -50;
    const end = [-2, -8];
    this.bridgePts.push([px, pz]);
    for (let k = 1; k <= 9; k++) {
      // alternate legs turning left and right of the general direction towards the teahouse
      const q = k / 9;
      const bx = -26 + (end[0] + 26) * q + (k < 9 ? (k & 1 ? 7 : -5) : 0), bz = -50 + (end[1] + 50) * q;
      this.bridgePts.push([bx, bz]);
      const l = Math.hypot(bx - px, bz - pz), yaw = Math.atan2(-(bz - pz), bx - px);
      B.box((px + bx) / 2, 0.3, (pz + bz) / 2, l + 2.2, 0.35, 2.2, slab, yaw);
      for (const side of [-1, 1]) {
        const nx = -(bz - pz) / l * side * 1.05, nz = (bx - px) / l * side * 1.05;
        const a = [px + nx, 0.65, pz + nz], b = [bx + nx, 0.65, bz + nz];
        B.quad(a, b, [b[0], 1.5, b[2]], [a[0], 1.5, a[2]], rail);
      }
      this.posts.push([bx + 1.4, bz]);
      px = bx; pz = bz;
    }
    // ---- the bazaar ring: shop halls with stacked eaves round the pond (a gap where the bridge lands), and
    // the dragon wall on the west side
    const R = this.ring;
    R.tag = 6; R.loop = L; R.shimmer = 18; R.wave = [0.12, 3, 40, L];
    const shopWall = lattice([0.36, 0.16, 0.08], [1, 0.68, 0.3], 0.3);
    const rt = tile(0.8);
    for (let k = 0; k < 20; k++) {
      const a = (TAU * k) / 20 + 0.12;
      const deg = ((a * 180) / Math.PI) % 360;
      if (deg > 190 && deg < 215) continue; // the bridge's shore
      if (deg > 58 && deg < 122) continue; // the dragon wall
      const rr = pondR(a) + 14 + r() * 8;
      const x = Math.sin(a) * rr, z = Math.cos(a) * rr;
      const two = r() < 0.6;
      hall(R, { cx: x, cz: z, y0: 0.8, yaw: a, bays: 2 + Math.floor(r() * 2), bayW: 3.6, depth: 8, colH: 3.6 + r() * 2.4, roof: 'hipGable', eaves: two ? 2 : 1, roofH: 3.6, overhang: 1.6, tile: rt, ridgeMat: ridge, wall: shopWall, door: shopWall, column: red, bracket: wood, doors: 9, upturn: 1.9, sweep: 1.9, chiwen: 0.8, porch: 1.2 });
      R.box(x, 0, z, 16, 0.8, 11, stone, a);
      // a taller tower now and then (two storeys of shops under a pyramid roof)
      if (r() < 0.55) hall(R, { cx: x + Math.cos(a) * 9, cz: z - Math.sin(a) * 9 - 2, y0: 0.8, yaw: a, bays: 1, bayW: 3.4, depth: 3.4, colH: 3.6, roof: 'pyramid', roofH: 3, overhang: 1.2, tile: rt, ridgeMat: ridge, wall: shopWall, door: shopWall, column: red, bracket: wood, doors: 2, upturn: 1.6, sweep: 1.9 });
      // lantern strings sagging along the shop fronts
      const yawC = Math.cos(a), yawS = Math.sin(a);
      for (let j = -4; j <= 4; j++) {
        const lx = j * 1.6, sag = 0.8 * (1 - (j / 4) ** 2);
        this.strings.push([x + lx * yawC - Math.sin(a) * 5.2, 5 - sag, z - lx * yawS - Math.cos(a) * 5.2]);
      }
    }
    // the dragon wall: whitewash with a dark tile coping; the dragon's body undulates along the top
    const wa = DRAGON_A, wr = POND_R + 14;
    const wx = 47 + 0 * wr, wz = 14;
    const ww = { ...whitewash([0.78, 0.78, 0.74]), wash: 0.35, emit: [0.03, 0.03, 0.035] };
    // the wall's top rises and falls with the dragon lying along it (a strip of panels 2 m wide)
    const wallTop = (s: number) => 6.5 + 1.6 * Math.sin(s / 3.1) + 0.4 * Math.sin(s / 1.3);
    for (let s0 = -24; s0 < 24; s0 += 2) {
      const s1 = s0 + 2;
      const P = (s: number, y: number, side: number) => [wx + Math.cos(wa) * s + Math.sin(wa) * side, y, wz - Math.sin(wa) * s + Math.cos(wa) * side];
      R.quad(P(s1, 0, -0.4), P(s0, 0, -0.4), P(s0, wallTop(s0), -0.4), P(s1, wallTop(s1), -0.4), ww);
      R.quad(P(s0, 0, 0.4), P(s1, 0, 0.4), P(s1, wallTop(s1), 0.4), P(s0, wallTop(s0), 0.4), ww);
    }
    for (let k = 0; k <= 60; k++) {
      const s = -24 + (48 * k) / 60;
      const y = wallTop(s) + 0.5;
      // along the wall (perpendicular to the radius)
      this.dragon.push([wx + Math.cos(wa) * s, y, wz - Math.sin(wa) * s]);
    }
    const scales = mat([0.26, 0.27, 0.3], RAMP.tile, { wash: 0.08, shade: (f) => {
      f.glyph = fract(f.u / 0.5 + f.v * 0.3) < 0.5 ? GL.caret : GL.v;
      // the dragon's spine is traced in gold light at night, so its undulating body reads from across the pond
      const on = this.onAt(f.tt, f.x, f.z);
      if (f.ny > 0.55 && on > 0.05) { const e = on * (0.75 + 0.25 * Math.sin((TAU * 9 * f.tt) / L + f.z * 0.7)); f.glyph = GL.caret; f.oR = Math.min(1, f.oR * 0.4 + GOLD[0] * e); f.oG = Math.min(1, f.oG * 0.4 + GOLD[1] * e); f.oB = Math.min(1, f.oB * 0.4 + GOLD[2] * e); f.wash = 0.45 * e; }
    } });
    for (let k = 0; k + 1 < this.dragon.length; k++) {
      const q = k / (this.dragon.length - 1);
      const rad = 1.3 * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, 0.15 + q * 0.95)));
      tube(R, this.dragon[k], this.dragon[k + 1], rad, rad, 6, scales);
    }
    // ---- the Exquisite Jade Rock (Yuling Long): a tall porous stone on a plinth, on an islet in the pond
    const jadeM: Material = mat([0.5, 0.52, 0.48], RAMP.rock, {
      wash: 0.12, dither: 1,
      shade: (f) => {
        const n = noise(f.u * 1.6 + 7, f.v * 1.3 + f.x * 0.2);
        if (n > 0.6) { f.glyph = n > 0.78 ? GL.O : GL.o; f.oR *= 0.15; f.oG *= 0.15; f.oB *= 0.17; }
        else if (n > 0.62) f.glyph = GL.lpar;
      },
    });
    {
      const [jx, jz] = JADE, H = 7.5;
      T.box(jx, -0.5, jz, 7, 1.3, 6, stone);
      T.box(jx, 0.8, jz, 2.6, 0.7, 1.8, stone);
      const plan = (k: number, out: number[]) => { const a = (TAU * k) / 10; const rr = 1.3 * (0.7 + 0.6 * ihash(k, 77)); out[0] = Math.sin(a) * rr; out[1] = Math.cos(a) * rr * 0.6; };
      const ys = [1.5, 1.5 + H * 0.2, 1.5 + H * 0.45, 1.5 + H * 0.7, 1.5 + H * 0.88, 1.5 + H];
      // top-heavy and waisted, leaning a little, as the famous rock is
      extrude(T, jx, jz, 10, plan, ys, (y) => { const q = (y - 1.5) / H; return 0.55 + 0.25 * q + 0.45 * Math.sin(Math.PI * q) * q - 0.2 * Math.sin(Math.PI * q * 2.2); }, (y) => (y - 1.5) * 0.12, jadeM);
    }
    // ---- the Lujiazui skyline about 2 km away, rising straight behind the garden roofs
    const K = this.sky2;
    K.tag = 7; K.loop = L; K.shimmer = 16; K.wave = [0.15, 3, 300, L];
    {
      const [px0, pz0] = PEARL;
      const pink = mat([0.75, 0.22, 0.52], RAMP.glass, { gloss: 0.6, wash: 0.3, emit: [0.32, 0.05, 0.2], shade: (f) => { const on = f.lights; if (on > 0.1 && fract(f.y / 9 - (f.tt * 3) / L) < 0.25) { f.glyph = GL.hash; f.oR = Math.min(1, f.oR + 0.7 * on); f.oG = Math.min(1, f.oG + 0.2 * on); f.oB = Math.min(1, f.oB + 0.6 * on); } } });
      const legM = mat([0.55, 0.5, 0.7], RAMP.stone, { wash: 0.15, emit: [0.12, 0.08, 0.2], shade: (f) => { if (fract(f.u / 2) < 0.3) f.glyph = f.vGlyph; } });
      for (let k = 0; k < 3; k++) {
        const a = (TAU * k) / 3 + 0.3;
        tube(K, [px0 + Math.sin(a) * 42, 0, pz0 + Math.cos(a) * 42], [px0 + Math.sin(a) * 9, 95, pz0 + Math.cos(a) * 9], 4, 3.5, 5, legM);
        tube(K, [px0 + Math.sin(a + 1.05) * 7, 0, pz0 + Math.cos(a + 1.05) * 7], [px0 + Math.sin(a + 1.05) * 6, 350, pz0 + Math.cos(a + 1.05) * 6], 4.5, 3.5, 5, legM);
      }
      sphere(K, px0, 93, pz0, 25, 14, pink);
      for (const y of [150, 185, 220]) sphere(K, px0, y, pz0, 7, 8, pink);
      sphere(K, px0, 272, pz0, 22.5, 14, pink);
      sphere(K, px0, 350, pz0, 8, 8, pink);
      cylinder(K, px0, pz0, 358, 468, 3, 0.4, 5, legM);
      this.beacons.push([px0, 468, pz0]);
    }
    {
      const [jx, jz] = JINMAO;
      const gold = { ...curtainWall([0.5, 0.42, 0.3], 4, 3.2, 0.6, [1, 0.85, 0.55]), emit: [0.3, 0.2, 0.08] };
      const plan = (k: number, out: number[]) => { const a = (TAU * k) / 8 + TAU / 16; out[0] = Math.sin(a) * 27; out[1] = Math.cos(a) * 27; };
      const ys: number[] = [0, 180]; let y = 180, h = 26;
      while (y < 340) { ys.push(y + h); y += h; h *= 0.87; }
      extrude(K, jx, jz, 8, plan, ys, (yy) => (yy <= 180 ? 1 : Math.pow(0.9, (yy - 180) / 22)), () => 0, gold);
      cylinder(K, jx, jz, y, y + 35, 10, 4, 8, gold);
      cylinder(K, jx, jz, y + 35, 420, 3, 0.4, 5, gold);
      this.beacons.push([jx, 420, jz]);
    }
    {
      const [sx0, sz0] = SHT;
      const blue = { ...curtainWall([0.3, 0.36, 0.44], 4.5, 3.5, 0.5, [0.75, 0.85, 1]), emit: [0.12, 0.16, 0.24] };
      const plan = (k: number, out: number[]) => { const a = (TAU * k) / 24; const rr = 37 * (1 + 0.1 * Math.cos(3 * a)); out[0] = Math.sin(a) * rr; out[1] = Math.cos(a) * rr; };
      const ys: number[] = []; for (let k = 0; k <= 14; k++) ys.push((k / 14) * 632);
      extrude(K, sx0, sz0, 24, plan, ys, (yy) => 1 - 0.5 * (yy / 632), (yy) => (yy / 632) * (TAU / 3), blue);
      this.beacons.push([sx0, 632, sz0]);
    }
    {
      const [wx0, wz0] = SWFC;
      const glass = { ...curtainWall([0.24, 0.3, 0.36], 4.2, 3, 0.4, [0.8, 0.88, 1]), emit: [0.08, 0.1, 0.15], twoSided: true };
      const sw: Material = { ...glass, shade: (f, cv) => { if (f.y > 418 && f.y < 470 && Math.abs(f.x - wx0) < 15 + 9 * (f.y - 418) / 52) { f.discard = true; return; } glass.shade!(f, cv); } };
      const H = 492, h0 = 41;
      const ring = (yy: number) => { const c = Math.max(2.5, h0 * (1 - Math.pow(yy / H, 1.1))); return [[h0, 0], [h0 - c, c], [-(h0 - c), c], [-h0, 0], [-(h0 - c), -c], [h0 - c, -c]].map(([pp, qq]) => [wx0 + pp, yy, wz0 + qq]); };
      for (let l = 0; l < 10; l++) { const A = ring((l / 10) * H), Bq = ring(((l + 1) / 10) * H); for (let k = 0; k < 6; k++) { const k1 = (k + 1) % 6; K.quad(A[k1], A[k], Bq[k], Bq[k1], sw); } }
      this.beacons.push([wx0 + 30, 492, wz0], [wx0 - 30, 492, wz0]);
    }
    // lower city blocks between the garden and the towers (dark, with some lit floors)
    const cityM = curtainWall([0.1, 0.1, 0.12], 3.6, 3, 0.25, [0.9, 0.75, 0.55]);
    for (let k = 0; k < 40; k++) {
      const a = (15 + r() * 70) * Math.PI / 180, d = 900 + r() * 1300;
      const x = Math.sin(a) * d, z = Math.cos(a) * d;
      K.box(x, 0, z, 30 + r() * 30, 15 + Math.pow(r(), 2) * 70, 30 + r() * 30, cityM, r(), cityM);
    }
    // ---- plants: a few willows and pines at the pond edge, rockery shrubs
    for (let k = 0; k < 16; k++) {
      const a = r() * TAU, rr = pondR(a) + 3 + r() * 5;
      const deg = ((a * 180) / Math.PI) % 360;
      if (deg > 185 && deg < 220) continue;
      this.flora.add(r() < 0.5 ? 'willow' : 'pine', Math.sin(a) * rr, 0.6, Math.cos(a) * rr, 6 + r() * 4, 0, Math.floor(r() * 99));
    }
    this.flora.colors = { leaf: [0.12, 0.26, 0.14], leaf2: [0.22, 0.36, 0.18], trunk: [0.2, 0.15, 0.12], flower: [1, 0.5, 0.5] };
    for (let k = 0; k < 18; k++) this.koi.push([(r() - 0.5) * 40, -10 - r() * 30, 2 + r() * 5, 1.5 + r() * 3, (1 + Math.floor(r() * 3)) * (r() < 0.5 ? -1 : 1), r() * TAU, r() < 0.65 ? 0 : 1]);
  }

  /** Gold outline lights: on everywhere at night, switching on in a wave from the teahouse outwards at dusk. */
  private onAt(tt: number, x: number, z: number) {
    const ph = tt / L, d = Math.hypot(x, z);
    return smooth(0.06 + d * 0.0009, 0.1 + d * 0.0009, ph) * (1 - smooth(0.95, 0.99, ph));
  }

  /** A roof material whose eave edges (and ridges, k > 1) are traced with gold lights at night. */
  private glowTile(base: Material, k: number): Material {
    const sub = base.shade;
    return {
      ...base,
      shade: (f: Frag, cv) => {
        if (sub) sub(f, cv);
        const on = this.onAt(f.tt, f.x, f.z);
        if (on < 0.03) return;
        // (ridge material also fills the vertical gable triangles: only its lowest band is lit)
        if (f.v < 0.5 || (k > 1 && f.v < 0.7)) {
          const tw = 0.8 + 0.2 * Math.sin((TAU * 13 * f.tt) / L + f.u * 2.1 + f.x);
          const e = on * tw;
          f.glyph = k > 1 ? (fract(f.u / 0.7) < 0.5 ? GL.eq : GL.dash) : fract(f.u / 0.9) < 0.6 ? GL.eq : GL.dot;
          f.oR = Math.min(1, f.oR * 0.4 + GOLD[0] * e); f.oG = Math.min(1, f.oG * 0.4 + GOLD[1] * e); f.oB = Math.min(1, f.oB * 0.4 + GOLD[2] * e);
          f.wash = 0.5 * e;
        } else {
          // the tile field under the lit edge picks up a warm glow
          const e = on * 0.12 * k;
          f.oR = Math.min(1, f.oR + GOLD[0] * e); f.oG = Math.min(1, f.oG + GOLD[1] * e); f.oB = Math.min(1, f.oB + GOLD[2] * e);
        }
      },
    };
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    // a slow closed glide on the south-west side of the pond, circling round the teahouse between bearings of
    // about 200 and 245 degrees (never resting), so the bridge leads in and Lujiazui rises behind the roofs
    const th = TAU * ph;
    const b = ((222 + 24 * Math.sin(th)) * Math.PI) / 180;
    const rad = this.radius + 7 * Math.cos(th);
    const ex = Math.sin(b) * rad, ez = Math.cos(b) * rad, ey = 10 + 2.5 * Math.sin(2 * th + 0.5);
    cam.lookAt(ex, ey, ez, 6 * sway(tt, L, 2, 3), 9 + 2 * sway(tt, L, 3, 5, 1), 6 * sway(tt, L, 1, 4, 2));
    const night = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    // warm light from inside the teahouse and from the bridge lanterns
    this.lights.add(0, 4, -6, 1.2 * night, 0.7 * night, 0.3 * night, 14);
    this.lights.add(0, 4, 6, 1.2 * night, 0.7 * night, 0.3 * night, 14);
    // a pale spotlight on the Jade Rock so its holes read at night
    this.lights.add(JADE[0] - 4, 3, JADE[1] - 5, 0.9 * night + 0.15, 0.85 * night + 0.15, 0.75 * night + 0.15, 14);
    for (let k = 0; k < this.posts.length; k++) {
      const q = this.posts[k];
      const sw = 0.06 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k);
      lantern(cv, cam, s, this.lights, q[0], 3.4, q[1], 0.75, night, [1, 0.2, 0.08], sw, 60 + k);
    }
    // red lanterns hanging from the teahouse eaves
    for (let k = 0; k < 8; k++) {
      const x = (k & 1 ? 1 : -1) * (k < 4 ? 9.5 : 6.5), z = (k & 2 ? 1 : -1) * (k < 4 ? 4.2 : 7.2);
      lantern(cv, cam, s, null, x, 5.2, z, 0.6, night, [1, 0.22, 0.1], 0.05 * Math.sin((TAU * 5 * tt) / L + k), 80 + k);
    }
    // lantern strings along the bazaar
    for (let k = 0; k < this.strings.length; k++) {
      const q = this.strings[k];
      const sw = 0.08 * Math.sin((TAU * (3 + (k % 4)) * tt) / L + k * 0.7);
      lantern(cv, cam, s, null, q[0], q[1], q[2], 0.75, night, k % 7 === 3 ? [1, 0.7, 0.2] : [1, 0.16, 0.08], sw, 100 + k);
    }
    this.tea.draw(cv, cam, s, tt, this.lights);
    this.sky2.draw(cv, cam, s, tt, undefined, 0, 0, 0, 0, 0, 0.39);
    this.bridge.draw(cv, cam, s, tt, this.lights);
    this.ring.draw(cv, cam, s, tt, this.lights);
    // the dragon's head at the end of the wall: a dark head with a pale whisker and a glowing pearl before it
    const hd = this.dragon[this.dragon.length - 1];
    if (cam.project(hd[0], hd[1] + 0.3, hd[2])) {
      // the head: a heavy grey head raised at the wall's end, horns swept back, a lit eye
      const k2 = 0.25 + 0.3 * s.key[0] + 0.25 * night;
      blob(cv, cam, s, hd[0] + Math.cos(DRAGON_A) * 0.6, hd[1] + 0.9, hd[2] - Math.sin(DRAGON_A) * 0.6, 1.3, [0.5 + 0.3 * night, 0.5 + 0.25 * night, 0.52 + 0.15 * night], RAMP.tile, 91, 0.8, 0.3, 1.4);
      for (const hz of [-0.4, 0.4]) stroke(cv, cam, hd[0], hd[1] + 1.8, hd[2] + hz, hd[0] - Math.cos(DRAGON_A) * 2.2, hd[1] + 3, hd[2] + Math.sin(DRAGON_A) * 2.2 + hz, k2, k2, k2);
      stroke(cv, cam, hd[0] + Math.cos(DRAGON_A) * 1.8, hd[1] + 0.6, hd[2] - Math.sin(DRAGON_A) * 1.8, hd[0] + Math.cos(DRAGON_A) * 3, hd[1] - 0.3, hd[2] - Math.sin(DRAGON_A) * 3, k2 * 0.8, k2 * 0.8, k2 * 0.8);
      glowPoint(cv, cam, hd[0] + Math.cos(DRAGON_A) * 1, hd[1] + 1.2, hd[2] - Math.sin(DRAGON_A) * 1 - 0.9, GL.dot, 1 * night + 0.2, 0.5 * night + 0.1, 0.2 * night, 0);
      // two lanterns light the dragon wall
      for (const sgn of [-1, 1]) lantern(cv, cam, s, this.lights, hd[0] - Math.cos(DRAGON_A) * (21 + sgn * 9) - Math.sin(DRAGON_A) * 1.5, 3.6, hd[2] + Math.sin(DRAGON_A) * (21 + sgn * 9) - Math.cos(DRAGON_A) * 1.5, 0.8, night, [1, 0.25, 0.1], 0, 140 + sgn);
      glowPoint(cv, cam, hd[0] + Math.cos(DRAGON_A) * 1.6, hd[1] + 0.9, hd[2] - Math.sin(DRAGON_A) * 1.6, GL.o, 1 * night, 0.8 * night, 0.4 * night, 0.8, 0.6);
    }
    this.flora.draw(cv, cam, s, tt, L, 200, 0.8);
    // koi crowding under the bridge, a ring where one breaks the surface
    for (let k = 0; k < this.koi.length; k++) {
      const q = this.koi[k];
      const ka = q[5] + (TAU * q[4] * tt) / L;
      const x = q[0] + Math.cos(ka) * q[2], z = q[1] + Math.sin(ka) * q[3];
      if (k % 3 === 0) addRing(this.rings, x, z, fract((tt * 10) / L + k * 0.37) * (L / 10), 0.35);
    }
    // floating lotus lanterns drifting slowly round the pond (each on its own closed drift)
    const fl = night * smooth(0.2, 0.3, ph) * (1 - smooth(0.88, 0.96, ph));
    if (fl > 0.02) for (let k = 0; k < 26; k++) {
      const la = TAU * (ph * (k & 1 ? 1 : -1) + ihash(k, 3)), lr = 16 + 28 * ihash(k, 4);
      const x = Math.sin(la) * lr, z = Math.cos(la) * lr * 0.9;
      const f2 = fl * (0.75 + 0.25 * Math.sin((TAU * (9 + (k % 5)) * tt) / L + k));
      glowPoint(cv, cam, x, 0.2, z, GL.O, f2, 0.62 * f2, 0.25 * f2, 1.4, 0.7);
      if (k % 5 === 0) addRing(this.rings, x, z, fract(tt / 4 + ihash(k, 9)) * 4, 0.2 * fl);
    }
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.35, mistLo: 0, mistHi: 4, mistScale: 25, mistDrift: 1, height: 60 }, false);
    // the pond: water inside the lobed edge, the paved ground outside it
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.drawGround();
    // koi under the surface
    for (let k = 0; k < this.koi.length; k++) {
      const q = this.koi[k];
      const ka = q[5] + (TAU * q[4] * tt) / L;
      const x = q[0] + Math.cos(ka) * q[2], z = q[1] + Math.sin(ka) * q[3];
      const vx = -Math.sin(ka) * q[2] * Math.sign(q[4]), vz = Math.cos(ka) * q[3] * Math.sign(q[4]);
      if (!cam.project(x, -0.15, z)) continue;
      const hx = cam.sx, hy = cam.sy, d = cam.sd;
      if (hy < 0 || hy >= cv.rows || hx < 0 || hx >= cv.cols || cv.tag[Math.floor(hy) * cv.cols + Math.floor(hx)] !== 3) continue;
      if (!cam.project(x - vx * 0.25, -0.15, z - vz * 0.25)) continue;
      const kk = 0.35 + 0.5 * night;
      const col = q[6] ? [0.85 * kk, 0.82 * kk, 0.76 * kk] : [1 * kk, 0.38 * kk, 0.08 * kk];
      cv.putF(hx, hy, d - 1, hx > cam.sx ? GL.gt : GL.lt, col[0], col[1], col[2]);
      cv.putF((hx + cam.sx) / 2, (hy + cam.sy) / 2, d - 1, GL.tilde, col[0] * 0.6, col[1] * 0.6, col[2] * 0.6);
    }
    this.sky.draw(cv, cam, s, tt);
    for (let k = 0; k < this.beacons.length; k++) { const q = this.beacons[k]; beacon(cv, cam, tt, L, q[0], q[1], q[2], 30 + (k % 3) * 5, ihash(k, 3)); }
    // a warm city glow over the rooftops (old Shanghai all round)
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.35, mistLo: 0, mistHi: 4, mistScale: 25, mistDrift: 1, height: 60 });
    cv.outline([0.06, 0.05, 0.06], 1, 1.2, 4, [6, 3, 2]);
    void clamp01;
  }

  /** The paving round the pond: a flat field of grey stone where the ray hits ground outside the pond edge. */
  private drawGround() {
    const cv = this.cv, cam = this.cam;
    const { cols, rows } = cv;
    const Z = cv.z;
    for (let c = 0; c < cols; c++) {
      const ca = cam.colA[c], cb = cam.colB[c];
      for (let r = rows - 1; r >= 0; r--) {
        const Y = cam.rowY[r];
        const dy = cam.ry * ca + cam.uy * Y + cam.fy * cb;
        if (dy >= -1e-4) break;
        const sd = (0.6 - cam.ey) / dy;
        const i = r * cols + c;
        if (sd <= 0 || sd >= Z[i]) continue;
        const x = cam.ex + (cam.rx * ca + cam.ux * Y + cam.fx * cb) * sd, z = cam.ez + (cam.rz * ca + cam.uz * Y + cam.fz * cb) * sd;
        const a = Math.atan2(x, z), d = Math.hypot(x, z);
        if (d < pondR(a)) continue;
        const k = Math.max(0, 1 - sd / 160) * (0.06 + 0.06 * this.tod.s.lights);
        const h = ihash(Math.floor(x * 1.2), Math.floor(z * 1.2), 7);
        Z[i] = sd; cv.tag[i] = 2;
        cv.set(i, h < 0.25 ? GL.dot : h < 0.4 ? GL.comma : 0, 0.8 * k, 0.65 * k, 0.5 * k);
        cv.washSet(i, 0.22 * k, 0.17 * k, 0.14 * k); cv.fogged[i] = 1;
      }
    }
  }
}

export const scene = { id: 'china-yu-garden', name: 'Yu Garden', create: (o: SceneOptions) => new YuGarden(o) } satisfies SceneDef;
