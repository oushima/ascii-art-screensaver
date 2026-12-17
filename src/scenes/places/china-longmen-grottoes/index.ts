// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Longmen Grottoes, Luoyang; fetched: Wikipedia "Longmen Grottoes", China Daily
// "Close encounter with the Losana Buddha", University of Chicago and Utah image records; recalled from
// photographs: the niche's height on the hill, the stair, the bridge and the colours):
// - The Yi River flows north between Longmenshan (west) and Xiangshan (east); the West Hill cliff of grey
//   limestone runs about 1 km along the water, honeycombed with 2,345 caves and niches holding up to 100,000
//   figures from 2.5 cm to 17 m, with larger caves (Binyang, Wanfo, Guyang, Lianhua) among swarms of small niches.
// - Fengxian Temple (672-676): the largest open cliff niche, high on the hill above a long stair, with nine colossal
//   figures: the seated Vairocana Buddha (17.14 m, head 4 m, ears about 2 m, serene full face, round halo and a
//   flame mandorla), the disciples Kasyapa and Ananda, two crowned bodhisattvas, and on the side walls a heavenly
//   king and a vajrapani guardian each.
// - Seen from the east bank across the river (the classic view): the river with the cliff's reflection in front;
//   a multi-arch bridge crosses the Yi just north of the caves (the sheet's "ancient bridge": the Longmen bridge
//   in view is a twentieth-century stone arch bridge, recalled, not verified).
// - The cliff faces east, so the golden light that warms the stone is the morning sun (the sheet's "golden
//   afternoon" would leave the face in shadow); at dusk and night warm floodlights light the Buddha and the caves,
//   floating lanterns drift downstream, visitors' lights move along the riverside walk, incense smoke rises.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, type Mood } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat } from '../kit/mesh.js';
import { archBridge, glazedTile, pagodaN } from '../kit/arch.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { canopyBoatMesh, glowPoint, lightTrail, smoke, wake } from '../kit/cast.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, smooth } from '../kit/core.js';
import { Carving, CARVE_RAMP, birds, nicheTex, seatedBuddha, standingFigure } from '../kit/c05-buddha.js';

const L = 110;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const F = 30; // the Fengxian niche floor above the river (m)
// the Fengxian niche: half width of the mouth, depth, height of the back wall, half width at the back (the side walls splay open)
const NW = 20, ND = 18, NH = 33, NB = 14.5;
const SPLAY = Math.atan2(NW - NB, ND);
const BANK_W = -26, BANK_E = -300; // river between these z
const sym = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) - 32));
// rock grain without horizontal letters (dashes in rows read as masonry courses): points and vertical strokes
const LIME = sym(".,'`:;!|*%&@");
/** Cliff top above the river along the face. */
const topH0 = (x: number) => 52 + 12 * fbm(x / 70 + 2, 0.4) + (Math.abs(x) < 40 ? 14 * (1 - Math.abs(x) / 40) : 0);
let TH: Float32Array | null = null; // tabulated on first use (shaders call it per cell)
const topH = (x: number) => {
  if (!TH) { TH = new Float32Array(2401); for (let i = 0; i <= 2400; i++) TH[i] = topH0(i - 1200); }
  const f = Math.min(2399.999, Math.max(0, x + 1200)), i = Math.floor(f);
  return TH[i] + (TH[i + 1] - TH[i]) * (f - i);
};
const faceZ = (x: number) => 2.2 * (fbm(x / 30, 7.3) - 0.5) * 2;
/** Big caves along the face: x centre, floor y, width, height. */
const CAVES = [[-250, 6, 8, 10], [-205, 7, 9, 11], [-170, 6, 8, 10], [-112, 9, 7, 9], [-74, 14, 5, 6], [62, 12, 6, 7], [118, 9, 9, 12], [172, 16, 6, 7], [228, 7, 7, 9], [300, 10, 8, 10]];

const GOLD: Mood = { ...MOODS.golden, sunElev: 8, key: [1.15, 0.95, 0.75], amb: [0.2, 0.22, 0.28], horizon: [0.42, 0.32, 0.24], fog: [0.44, 0.36, 0.3], fogDensity: 0.0012 };
const DUSK: Mood = { ...MOODS.dusk, key: [0.5, 0.5, 0.55], amb: [0.16, 0.17, 0.20], lights: 1, exposure: 1.2 };
const NIGHT: Mood = { ...MOODS.night, key: [0.42, 0.47, 0.68], amb: [0.08, 0.09, 0.15], horizon: [0.07, 0.08, 0.16], lights: 1, exposure: 1.35 };
const DAWN: Mood = { ...MOODS.dawn, key: [1.0, 0.66, 0.5], amb: [0.16, 0.15, 0.22], fog: [0.4, 0.36, 0.4], fogDensity: 0.0016 };

class Longmen implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: DAWN }, { at: 0.1, mood: GOLD }, { at: 0.36, mood: GOLD }, { at: 0.46, mood: MOODS.sunset },
    { at: 0.54, mood: DUSK }, { at: 0.64, mood: NIGHT }, { at: 0.9, mood: NIGHT },
  ], L, 215, 135, 34, 0.6);
  private sky: Sky;
  private cliff = new Mesh();
  private bridge = new Mesh();
  private hill = new Mesh();
  private hf: Heightfield;
  private flora = new Flora();
  private center = new Carving();
  private left = new Carving();
  private right = new Carving();
  private water: Water;
  private boat = canopyBoatMesh(8);
  private rings = makeRings(40);
  private lights = new Lights(40);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private walk: number[][];
  private back: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 42, minHFov: 45, minVFov: 35 });
    this.back = byAspect(this.cam.aspect, 16, 0);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1000, scale: 600, cover: 0.3, drift: 1, gain: 0.6 }], moonSize: 2.4 });
    this.water = new Water({ level: 0, body: [0.14, 0.19, 0.22], ripple: 0.5, scale: 8, streak: 0.8, reflect: 0.95, reflectDown: 0.45, mask: (_x, z) => (z < BANK_W - 1 && z > BANK_E + 1 ? 1 : 0) });
    // ---- the cliff: grey limestone, small niches everywhere, big caves, the Fengxian niche's mouth cut out
    const C = this.cliff;
    C.tag = 4; C.loop = L; C.shimmer = 36; C.wave = [0.3, 7, 45, L];
    const face: Material = mat([0.44, 0.47, 0.48], LIME, {
      wash: 0.15, dither: 1.1,
      shade: (f) => {
        const x = f.x, y = f.y;
        // KEEP: the Fengxian group is on an open terrace. An unbroken front
        // arch hid its outdoor setting in the night capture and read as Mogao.
        if (Math.abs(x) < NW && y > F - 0.2) { f.discard = true; return; }
        // weathering: darker vertical streaks of water stain and lichen
        // vertical irregular fractures in the limestone
        if (fract(x / 7.3 + 0.35 * Math.sin(y / 6 + x / 31)) < 0.05 && 7 * f.cpm > 3) { f.glyph = GL.pipe; f.oR *= 0.55; f.oG *= 0.56; f.oB *= 0.58; }
        // the big caves: dark mouths with an arched top, lamp-lit at night with figures inside
        if (y < 16 + 12) for (let k = 0; k < CAVES.length; k++) {
          const q = CAVES[k], hw = q[2] / 2;
          const dx = x - q[0];
          if (dx < -hw - 1) break; // sorted by x
          if (dx < -hw - 0.6 || dx > hw + 0.6 || y < q[1] - 0.5 || y > q[1] + q[3] + 0.8) continue;
          const archTop = q[1] + q[3] * 0.75 + q[3] * 0.25 * Math.sqrt(Math.max(0, 1 - (dx / hw) * (dx / hw)));
          if (Math.abs(dx) < hw && y > q[1] && y < archTop) {
            const lit = f.lights * (0.8 + 0.2 * Math.sin((TAU * (5 + k) * f.tt) / f.L + k));
            const fig = Math.abs(dx) < hw * 0.35 && y < q[1] + q[3] * 0.6;
            const b = 0.05 + lit * (fig ? 0.75 : 0.35);
            f.oR = 0.06 + b * 1.0; f.oG = 0.05 + b * 0.72; f.oB = 0.05 + b * 0.42;
            f.glyph = fig ? (lit > 0.3 ? GL.at : GL.dot) : lit > 0.3 ? GL.colon : 0;
            f.wash = 0.15 + lit * 0.45;
            return;
          }
          if (Math.abs(dx) < hw + 0.6 && y < archTop + 0.8) { f.glyph = f.vGlyph; f.oR *= 0.7; f.oG *= 0.7; f.oB *= 0.7; return; }
        }
        // rows of small niches at two scales (the honeycomb), fewer up high
        if (f.lum > 0.08 && y < topH(x) - 6 && ihash(Math.floor(x / 23), Math.floor(y / 9), 3) < 0.8) nicheTex(f, 1.4 + 0.6 * ihash(Math.floor(y / 9), 4), 2.0, 1.5, topH(x) - 8, 0.28, 1.15, 1 + Math.floor(y / 9));
        // pitted limestone: pores that come and go slowly (object-anchored, staggered), and darkness eats the grain
        const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5);
        const ph = Math.floor((f.tt * 10) / f.L + ihash(uc, vc, 93)) % 10;
        if (ihash(uc, vc, 91 + ph) < 0.2) f.glyph = 0;
        if (f.lum < 0.3 && ihash(uc, vc, 77) < (0.3 - f.lum) * 6) f.glyph = 0;
      },
    });
    const top = mat([0.42, 0.42, 0.38], LIME, { wash: 0.1, shade: (f) => {
      f.discard = Math.abs(f.x) < NW - Math.max(0, f.z) * (NW - NB) / ND;
    } });
    for (let x = -1000; x < 1000; x += 12) {
      const x1 = x + 12, h0 = topH(x), h1 = topH(x1), z0 = faceZ(x), z1 = faceZ(x1);
      C.quad([x, 0, z0], [x1, 0, z1], [x1, h1, z1], [x, h0, z0], face);
      C.quad([x, h0, z0], [x1, h1, z1], [x1, h1 + 2, z1 + 12], [x, h0 + 2, z0 + 12], top);
    }
    // the Fengxian niche: floor, back wall and the two side walls (open to the sky)
    const backM: Material = mat([0.31, 0.325, 0.32], LIME, { wash: 0.14, dither: 1.1, emit: [0.025, 0.027, 0.026], shade: (f) => { nicheTex(f, 1.3, 1.6, 22, 32, 0.5, 1.15, 5); const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5); if (ihash(uc, vc, 191 + (Math.floor((f.tt * 12) / f.L + ihash(uc, vc, 93)) % 12)) < 0.3) f.glyph = 0; } });
    const wallM: Material = mat([0.46, 0.46, 0.45], LIME, { wash: 0.11, dither: 2.1, emit: [0.03, 0.03, 0.028], shade: (f) => { nicheTex(f, 1.3, 1.6, 22, 32, 0.5, 1.15, 5, Math.floor((f.tt * 16) / f.L + f.y) & 1 ? GL.dot : GL.colon); } });
    const floorM = mat([0.39, 0.39, 0.36], LIME, { wash: 0.12, emit: [0.033, 0.035, 0.033], shade: (f) => { if (fract(f.u / 1.5) < 0.12) f.glyph = f.uGlyph; } });
    C.quad([-NW, F, -1], [NW, F, -1], [NB, F, ND], [-NB, F, ND], floorM);
    C.quad([-NB, F, ND], [NB, F, ND], [NB, F + NH, ND], [-NB, F + NH, ND], backM);
    C.quad([-NW, F, 0], [-NB, F, ND], [-NB, F + NH, ND], [-NW, F + NH, 0], wallM);
    C.quad([NB, F, ND], [NW, F, 0], [NW, F + NH, 0], [NB, F + NH, ND], wallM);
    // the stair from the riverside walk up to the niche: a slanted band of steps on the face, with a parapet
    const steps = mat([0.6, 0.58, 0.54], LIME, { wash: 0.14, shade: (f) => { if (fract(f.v / 0.9) < 0.3) f.glyph = f.uGlyph; } });
    const sx0 = -78, sx1 = -NW;
    C.quad([sx0, 2.5, -7], [sx1, F, -7], [sx1, F, -1], [sx0, 2.5, -1], steps);
    C.quad([sx0, 1, -7], [sx1, F - 1.5, -7], [sx1, F + 1.1, -7], [sx0, 3.6, -7], mat([0.5, 0.49, 0.46], LIME, { wash: 0.12, dither: 1.5, shade: (f) => { if (fract(f.u / 1.8) < 0.15) f.glyph = f.vGlyph; else if (ihash(Math.floor(f.u * f.cpm), Math.floor(f.v * f.cpm * 1.5), Math.floor((f.tt * 14) / f.L + ihash(Math.floor(f.u), 9)) % 14) < 0.3) f.glyph = 0; } }));
    // riverside walk along the foot of the cliff
    C.box(0, 0, -14, 2000, 2.5, 22, mat([0.4, 0.39, 0.37], LIME, { wash: 0.1, dither: 1.4, shade: (f) => { if (fract(f.u / 2.2 + (Math.floor(f.v / 0.8) & 1) * 0.5) < 0.12) f.glyph = f.vGlyph; } }), 0, mat([0.48, 0.46, 0.43], LIME, { wash: 0.1, shade: (f) => { if (fract(f.u / 2.4) < 0.1) f.glyph = f.vGlyph; } }));
    // ---- the nine figures
    const stone = { albedo: [0.78, 0.78, 0.74], ramp: CARVE_RAMP, wash: 0.21, emit: [0.09, 0.09, 0.082] };
    for (const c of [this.center, this.left, this.right]) { c.mats[0] = stone; c.tag = 7; c.shimmer = 22; }
    const ce = this.center;
    const halo = ce.addMat({ albedo: [0.21, 0.22, 0.22], ramp: CARVE_RAMP, wash: 0.1 });
    seatedBuddha(ce, { h: 14.2, y: 0, z: 0.8, shoulders: 0.26, head: 0.15, ears: 1.15, throne: 4.4, halo: 0.22, mandorla: 0.88, haloMat: halo });
    standingFigure(ce, { h: 10.5, x: -7.8, z: 1.2, kind: 'disciple', haloMat: halo, lean: 0.3 });
    standingFigure(ce, { h: 10.5, x: 7.8, z: 1.2, kind: 'disciple', haloMat: halo, lean: -0.3 });
    standingFigure(ce, { h: 13, x: -12.4, z: 1.0, kind: 'bodhisattva', haloMat: halo, lean: 0.5 });
    standingFigure(ce, { h: 13, x: 12.4, z: 1.0, kind: 'bodhisattva', haloMat: halo, lean: -0.5 });
    ce.place(0, F, ND - 1.3, Math.PI);
    // side walls: a heavenly king (inner) and a vajrapani guardian (outer) on each
    standingFigure(this.left, { h: 10.5, x: 4.5, z: 0.6, kind: 'king', lean: 0.4 });
    standingFigure(this.left, { h: 9.8, x: -4.5, z: 0.6, kind: 'guardian', lean: 0.5 });
    this.left.gain = 0.92; this.right.gain = 0.92;
    this.left.place(-(NW + NB) / 2 + 1.0, F, ND / 2, Math.PI / 2 + SPLAY);
    standingFigure(this.right, { h: 10.5, x: -4.5, z: 0.6, kind: 'king', lean: -0.4 });
    standingFigure(this.right, { h: 9.8, x: 4.5, z: 0.6, kind: 'guardian', lean: -0.5 });
    this.right.place((NW + NB) / 2 - 1.0, F, ND / 2, -Math.PI / 2 - SPLAY);
    // ---- the bridge across the Yi north of the caves (span along z, drawn turned)
    const bstone = mat([0.5, 0.48, 0.45], LIME, { wash: 0.12, shade: (f) => { if (fract(f.u / 1.2) < 0.1 && 1.2 * f.cpm > 2) f.glyph = f.vGlyph; } });
    archBridge(this.bridge, -150, 150, 0, 0, 12, 11, 7, bstone, mat([0.6, 0.58, 0.54], LIME, { wash: 0.12, shade: (f) => { if (fract(f.u / 2) < 0.2) f.glyph = GL.pipe; } }));
    this.bridge.tag = 5; this.bridge.loop = L; this.bridge.shimmer = 18;
    // ---- hills: West Hill above the cliff (wooded), the river bed, East Hill behind the camera
    const hf = new Heightfield(512, 8, -2048, -1500);
    this.hf = hf;
    hf.each((x, z) => {
      if (z > (Math.abs(x) < NW + 8 ? ND + 14 : 10)) return topH(x) + 1 + Math.min(80, (z - 10) * 0.35) + 14 * fbm(x / 180, z / 180);
      if (z > BANK_W) return 2.4;
      if (z > BANK_E) return -3;
      return 3 + Math.min(120, (BANK_E - z) * 0.4) * fbm(x / 200 + 5, z / 200);
    });
    hf.paint([{ ...TERRAIN_MATS.forest, albedo: [0.13, 0.24, 0.13] }, { ...TERRAIN_MATS.rock, albedo: [0.42, 0.41, 0.38] }], (_x, z, _h, sl) => (sl > 0.92 ? 1 : 0), 0.25);
    const fr = new Flora();
    fr.tag = 6;
    for (let k = 0; k < 90; k++) {
      const x = -700 + ihash(k, 1) * 1400, z = 16 + ihash(k, 2) * 140;
      fr.add(ihash(k, 3) < 0.6 ? 'pine' : 'broadleaf', x, hf.height(x, z), z, 7 + 6 * ihash(k, 4), 0, k);
    }
    for (let k = 0; k < 40; k++) { const x = -600 + k * 30 + ihash(k, 5) * 10; if (Math.abs(x) < 45) continue; fr.add('willow', x, 2.4, BANK_W + 2, 8 + 3 * ihash(k, 6), -1.5, k + 400); }
    this.flora = fr;
    // a brick pagoda on the east hill across the river (Xiangshan side), lit at night
    {
      const px = 95, pz = 75, py = hf.height(px, pz) - 0.5; // on the hill above the cliff
      const brick = mat([0.5, 0.44, 0.38], LIME, { wash: 0.12, emit: [0.02, 0.015, 0.01], shade: (f) => { if (f.lights > 0.3 && fract(f.v / 3.4) > 0.55 && fract(f.v / 3.4) < 0.8 && fract(f.u / 2.2) < 0.4) { f.glyph = GL.colon; f.oR = 0.9 * f.lights; f.oG = 0.62 * f.lights; f.oB = 0.3 * f.lights; f.wash = 0.4; } } });
      pagodaN(this.hill, px, pz, py, 5, 4.2, 7, 0.9, 8, brick, glazedTile([0.3, 0.3, 0.3]));
      this.hill.tag = 5; this.hill.loop = L; this.hill.shimmer = 18;
    }
    this.walk = [[-700, 3.4, -12], [700, 3.4, -12], [700, 3.4, -10], [-700, 3.4, -10]];
    // The camera arcs below Fengxian so the central Buddha and the standing attendants stay in view.
    this.path = new LoopPath([[-16, 32, -58], [0, 35, -53], [19, 36, -56], [17, 35, -66], [-6, 35, -62], [-18, 36, -59]]);
  }

  /** Floating lantern k at loop time: drifting downstream (+x), periodic; returns its visibility. */
  private lanternAt(tt: number, k: number, out: number[]) {
    const q = fract(tt / L * 2 + ihash(k, 71));
    out[0] = -260 + 520 * q + 8 * Math.sin(TAU * q * 3 + k);
    out[1] = BANK_W - 18 - 60 * ihash(k, 72) - 10 * Math.sin(TAU * q * 2 + k);
    return Math.sin(Math.PI * q);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2] - this.back;
    cam.lookAt(ex, ey, ez, 5.5 * sway(tt, L, 2, 3, 0.7), F + 10.5 + 2.4 * sway(tt, L, 3, 2, 2.1), ND);
    const night = s.lights;
    this.lights.clear();
    // floodlights on the nine figures and the stair; lamps in the big caves
    const fl = 0.92 + 0.08 * Math.sin((TAU * 13 * tt) / L);
    // floodlights picked out on the Buddha himself (the attendants stay in half light)
    this.lights.add(0, F + 2, 6, 1.56 * night * fl, 1.44 * night * fl, 1.3 * night * fl, 24);
    this.lights.add(-12, F + 18, -6, 1.6 * (0.55 + night) * fl, 1.5 * (0.55 + night) * fl, 1.3 * (0.55 + night) * fl, 42);
    this.lights.add(0, F + 19, -3, 1.4 * night * fl, 1.0 * night * fl, 0.55 * night * fl, 26);
    this.lights.add(-50, 12, -9, 1.0 * night, 0.7 * night, 0.4 * night, 30);
    // uplights along the riverside walk paint warm pools on the honeycomb at night
    for (let k = -8; k <= 8; k++) { if (k === 0) continue; const ux = k * 40 + (k > 0 ? 6 : -6); this.lights.add(ux, 3, -6, 1.8 * night, 1.2 * night, 0.65 * night, 42); }
    // floating lanterns (dusk and night) with rings on the water, a few boats
    this.rings.n = 0;
    const tmp = this.tmp;
    if (night > 0.1) for (let k = 0; k < 16; k++) {
      const v = this.lanternAt(tt, k, tmp) * night;
      if (v < 0.05) continue;
      const fk = 0.85 + 0.15 * Math.sin((TAU * (11 + (k % 4)) * tt) / L + k);
      glowPoint(cv, cam, tmp[0], 0.35, tmp[1], GL.o, 1.0 * v * fk, 0.55 * v * fk, 0.2 * v * fk, 2.2, 0.55);
      if (k % 4 === 0) addRing(this.rings, tmp[0], tmp[1], fract(tt / 3 + k * 0.3) * 3, 0.4 * v);
    }
    for (let k = 0; k < 2; k++) {
      const pos = (u: number, out: number[]) => { const q = fract(u / L + k * 0.5); out[0] = -400 + 800 * q; out[1] = -120 - 70 * k + 12 * Math.sin(TAU * q * 2); };
      pos(tt, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boat.draw(cv, cam, s, tt, this.lights, bx, 0, bz, Math.PI / 2 + 0.1 * Math.cos(TAU * fract(tt / L + k * 0.5) * 2), k + 1);
      if (night > 0.2) glowPoint(cv, cam, bx, 1.6, bz, GL.o, 1 * night, 0.6 * night, 0.25 * night, 1.5, 0.5);
      wake(this.rings, pos, tt, 5, 2.2, 0.6);
    }
    this.cliff.draw(cv, cam, s, tt, this.lights);
    this.center.draw(cv, cam, s, tt, L, this.lights);
    this.left.draw(cv, cam, s, tt, L, this.lights);
    this.right.draw(cv, cam, s, tt, L, this.lights);
    this.hill.draw(cv, cam, s, tt, this.lights);
    this.bridge.draw(cv, cam, s, tt, null as never, -230, 0, (BANK_W + BANK_E) / 2, Math.PI / 2);
    this.flora.draw(cv, cam, s, tt, L, 1400, 0.85);
    drawTerrain(cv, cam, this.hf, s, { near: 3, far: 2200, grow: 0.03, tag: 2, waterLevel: -1, wave: [0.22, 5, 237, L], tt, L, shimmer: 30 });
    // bridge lamps and visitors' lights on the walk at night
    if (night > 0.1) {
      for (let k = 0; k < 9; k++) glowPoint(cv, cam, -230, 12.5, BANK_E + 10 + k * 32, GL.o, 1 * night, 0.78 * night, 0.42 * night, 1.6, 0.45);
      lightTrail(cv, cam, tt, L, this.walk, cv.cols > 300 ? 40 : 24, 2, [1, 0.8, 0.45], [1, 0.7, 0.4], 3);
    }
    // incense rising in front of the Buddha
    smoke(cv, cam, tt, L, -3, F + 0.5, 6, 14, [0.55 + 0.3 * night, 0.5 + 0.2 * night, 0.45], 12, 3);
    smoke(cv, cam, tt, L, 3, F + 0.5, 6, 12, [0.55 + 0.3 * night, 0.5 + 0.2 * night, 0.45], 10, 7);
    atmosphere(cv, cam, s, tt, L, { density: 0.9, height: 160, mist: 0.45, mistLo: -2, mistHi: 12, mistScale: 140, mistDrift: 2 }, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    // thin the reflection's letters a little (it stays mostly light in the wash): flickering like broken water
    {
      const gl = cv.g.glyph, TG = cv.tag, cols = cv.cols;
      for (let i = 0; i < gl.length; i++) if (TG[i] === 3 && gl[i]) {
        // keyed to the water surface under the cell (world metres), not to the screen cell
        const c = i % cols, r = (i - c) / cols;
        cam.ray(c, r);
        const d = cv.z[i], wx = Math.floor((cam.ex + cam.dx * d) * 0.7), wz = Math.floor((cam.ez + cam.dz * d) * 0.7);
        if (ihash(wx, wz, 300 + (Math.floor((tt * 24) / L + ihash(wx, wz, 5) * 24) % 24)) < 0.3) gl[i] = 0;
      }
    }
    this.sky.draw(cv, cam, s, tt);
    // egrets over the river by day
    const day = 1 - s.night;
    if (day > 0.3) birds(cv, cam, tt, L, 7, 120 * Math.sin((TAU * tt) / L), 24 + 6 * Math.sin((TAU * 2 * tt) / L), -90, 30, [0.75 * day, 0.75 * day, 0.72 * day], 9);
    atmosphere(cv, cam, s, tt, L, { density: 0.9, height: 160, mist: 0.45, mistLo: -2, mistHi: 12, mistScale: 140, mistDrift: 2 });
    cv.outline([s.rim[0] * 0.25 + 0.06, s.rim[1] * 0.25 + 0.06, s.rim[2] * 0.25 + 0.07], 1, 1.12, 4, [6, 3, 2]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 7));
    void clamp01; void RAMP;
  }
}

export const scene = { id: 'china-longmen-grottoes', name: 'Longmen Grottoes', create: (o: SceneOptions) => new Longmen(o) } satisfies SceneDef;
