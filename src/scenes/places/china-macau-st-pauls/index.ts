// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Ruins of St Paul's, Macau; fetched: Wikipedia "Ruins of Saint Paul's" (26 m high,
// granite, 68 steps, Monte Fort overlooking, steel stair behind) and a travel write-up (four colonnaded tiers, carved
// by Japanese Christians 1620s); the tier details below are recalled from photographs and not fetched, and sources
// differ between four and five tiers):
// - The granite facade (carved in the 1620s; 26 m high, about 23 m wide by eye) stands alone on its hill: the church
//   behind it burned in 1835, so the sky shows through its doors and windows.
// - Five tiers counting the pediment: three rectangular doorways between ten columns at the bottom, three
//   windows and four niches with statues of Jesuit saints between ten columns above, then a narrower tier with
//   the Virgin's niche between reliefs, scrolls and obelisk finials, a fourth with the niche of the Child Jesus,
//   and a triangular pediment with the bronze dove under a cross.
// - The grand staircase of 68 granite steps in flights with landings climbs about 11 m from the square below,
//   between low stone parapets with iron lamps; Monte Fort's walls sit on the hill to the right behind.
// - The sheet's view from Senado Square cannot see the facade (it is 400 m away round corners): the view here is
//   from the foot of the staircase, on Portuguese calcada laid in the black-and-white wave pattern of Senado
//   Square, between pastel colonial shophouses (ochre, pink, cream, mint) with green shutters and iron lamps.
// - The Grand Lisboa and the casino skyline lie south-east, behind a viewer facing the facade, so they are not shown.
// - Light: warm sunset into the blue hour, when the floodlights wake the facade gold from the bottom up, then
//   night. Life: pigeons wheel up over the facade, tiny visitors climb and descend, lamps flicker.
// - Camera: a slow approach up the square and the steps, rising on the way back (a closed loop that never rests).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Frag, Lights, Material, Mesh, cylinder, mat, sphere, windowGrid } from '../kit/mesh.js';
import { Heightfield, drawTerrain, TERRAIN_MATS } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { figure, flock, glowPoint, lantern, stroke } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 90;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
// the staircase: flights of 17 steps (0.165 m rise, 0.34 m tread) with 3.2 m landings, from z = 0 up to the platform
const RISE = 0.165, TREAD = 0.34, FLIGHT = 17, LANDING = 3.2, NFL = 4;
const TOP = RISE * FLIGHT * NFL; // 11.2 m
const STAIR_D = TREAD * FLIGHT * NFL + LANDING * (NFL - 1);
const FZ = STAIR_D + 6; // the facade's front plane (a terrace 6 m deep in front of it)
const STAIR_W = 26;
const GRANITE = [0.62, 0.58, 0.51];

const SUNSET = { ...MOODS.sunset, horizon: [0.32, 0.2, 0.22], glow: [0.6, 0.34, 0.2], zenith: [0.04, 0.05, 0.14], key: [0.9, 0.62, 0.45] };
const DUSK = { ...MOODS.dusk, horizon: [0.26, 0.14, 0.2], lights: 0.7 };
const BLUE = { ...MOODS.blue, horizon: [0.1, 0.13, 0.26], zenith: [0.02, 0.035, 0.12], amb: [0.1, 0.12, 0.2], key: [0.35, 0.4, 0.6], exposure: 1.2 };
// the night sky over the old town keeps a glow at the horizon (the city's lights), so the facade's open doors and
// windows read as sky, not as dark rooms
const NIGHT = { ...MOODS.night, horizon: [0.1, 0.1, 0.18], zenith: [0.012, 0.016, 0.04], amb: [0.06, 0.06, 0.1], stars: 0.6 };

/** Height of the stair (and square / platform) surface at z. */
function stairY(z: number): number {
  if (z <= 0) return 0;
  if (z >= STAIR_D) return TOP;
  const seg = TREAD * FLIGHT + LANDING;
  const k = Math.min(NFL - 1, Math.floor(z / seg)), q = z - k * seg;
  const steps = Math.min(FLIGHT, Math.floor(q / TREAD) + (q >= TREAD * FLIGHT ? 0 : 1));
  return (k * FLIGHT + (q >= TREAD * FLIGHT ? FLIGHT : steps)) * RISE;
}

class StPauls implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([{ at: 0, mood: SUNSET }, { at: 0.18, mood: DUSK }, { at: 0.34, mood: BLUE }, { at: 0.62, mood: NIGHT }, { at: 0.86, mood: BLUE }], L, 245, 10, 30);
  private sky: Sky;
  private hf: Heightfield;
  private facade = new Mesh();
  private stairs = new Mesh();
  private town = new Mesh();
  private flora = new Flora();
  private lights = new Lights(40);
  private path: LoopPath;
  private p = new Float64Array(6);
  private lamps: number[][] = [];
  private lanterns: number[][] = [];
  private floods: number[][] = [];
  private aimY: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 44, minHFov: 40, minVFov: 36 });
    this.aimY = byAspect(this.cam.aspect, 17, 19);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 600, scale: 500, cover: 0.38, drift: 1, gain: 0.6 }], moonSize: 2 });
    // the hill: the facade's own hill and Monte Fort's higher hill to the north-east, the town falling away
    const hf = new Heightfield(256, 4, -512, -400);
    hf.each((x, z) => {
      const fort = 52 * Math.exp(-(((x - 150) / 110) ** 2 + ((z - 150) / 120) ** 2));
      const own = TOP * smooth(STAIR_D - 10, STAIR_D + 4, z) * (1 - smooth(60, 120, Math.abs(x))) + 8 * smooth(FZ, FZ + 80, z);
      return Math.max(own, fort) + 2 * Math.sin(x / 17) * smooth(FZ, FZ + 40, z) - (z < STAIR_D - 10 ? 6 : 0);
    });
    hf.paint([{ ...TERRAIN_MATS.forest, albedo: [0.12, 0.22, 0.13] }, { ...TERRAIN_MATS.rock, albedo: [0.4, 0.36, 0.3] }], (_x, _z, h, sl) => (sl > 0.5 && h > 20 ? 1 : 0), 0.3);
    this.hf = hf;
    this.buildFacade();
    this.buildStairs();
    this.buildTown(o.seed);
    // trees: the hillside to the left of the steps, banyans behind the parapets, the fort's slope
    const r = rng(o.seed * 5 + 1);
    for (let k = 0; k < 28; k++) {
      const side = r() < 0.65 ? -1 : 1;
      const x = side * (STAIR_W / 2 + 8 + r() * 30), z = 8 + r() * 70;
      this.flora.add('broadleaf', x, hf.height(x, z), z, 7 + r() * 8, 0, k);
    }
    for (let k = 0; k < 16; k++) { const x = 70 + r() * 140, z = 80 + r() * 140; this.flora.add('broadleaf', x, hf.height(x, z), z, 6 + r() * 6, 0, 100 + k); }
    this.flora.colors = { leaf: [0.12, 0.26, 0.14], leaf2: [0.22, 0.36, 0.18], trunk: [0.2, 0.15, 0.1], flower: [0.8, 0.5, 0.3] };
    // the approach: up the square and the first flights, back down along the other side and higher
    this.path = new LoopPath([[0, 2.4, -58], [-9, 3.2, -34], [-7, 5.2, -8], [3, 8.5, 6], [11, 11, -16], [8, 7, -46]]);
  }

  /** Is the facade point (x across from its centre, y up from the platform) inside a door, window or niche? */
  private opening(x: number, y: number): number {
    const ax = Math.abs(x);
    // tier 1: three rectangular doorways (the middle one tallest), each under a plain carved panel
    if (ax < 1.8 && y < 6.6) return 1;
    if (ax > 5.3 && ax < 7.5 && y < 5.2) return 1;
    if ((ax < 1.5 && y > 6.9 && y < 7.9) || (ax > 5.6 && ax < 7.2 && y > 5.5 && y < 6.4)) return 3;
    // tier 2: three tall windows open to the sky; niches (not open: return 2) between the columns
    if (y > 10.2 && y < 14.2 && (ax < 1.3 || (ax > 5.5 && ax < 7.3))) return 1;
    if (y > 10.2 && y < 13.6 && ((ax > 3.4 && ax < 4.4) || (ax > 9.2 && ax < 10.2))) return 2;
    // tier 3: the Virgin's niche, two small side windows
    if (y > 17.6 && y < 20.6 && ax < 1.1) return 2;
    // the round windows (oculi) either side of the Virgin
    if ((ax - 4.3) ** 2 + ((y - 19) * 1) ** 2 < 0.95) return 1;
    // tier 4: the Child's niche
    if (y > 22 && y < 24 && ax < 0.8) return 2;
    return 0;
  }

  private buildFacade() {
    const M = this.facade;
    M.tag = 4; M.loop = L; M.shimmer = 10; M.wave = [0.18, 3, 30, L];
    const y0 = TOP;
    const self = this;
    // granite: ashlar courses and joints, darker deep in the openings' reveals, sky through the openings
    const stone = (k = 1, cut = true): Material => mat([GRANITE[0] * k, GRANITE[1] * k, GRANITE[2] * k], RAMP.stone, {
      wash: 0.16, twoSided: true,
      shade: (f: Frag) => {
        if (cut) {
          const op = self.opening(f.x, f.y - y0);
          if (op === 1) { f.discard = true; return; }
          if (op === 2) { f.oR *= 0.35; f.oG *= 0.33; f.oB *= 0.32; f.glyph = GL.colon; f.wash = 0.05; return; }
          if (op === 3) {
            // the plain carved panels over the doors: a moulded frame whose letter turns over slowly (no text)
            const d = Math.floor(f.x / 0.8 + 50), e = (Math.floor((f.tt * 9) / f.L + ihash(d, 3) * 9) + d) % 3;
            f.oR *= 0.8; f.oG *= 0.78; f.oB *= 0.75; f.glyph = e === 0 ? f.uGlyph : e === 1 ? GL.eq : GL.colon; return;
          }
        }
        if (f.cpm * 0.55 > 1.3) {
          const cv = fract(f.v / 0.55), cu = fract(f.u / 1.1 + (Math.floor(f.v / 0.55) & 1) * 0.5);
          if (cv < 0.14) {
            // course joints: each block's joint letter turns over slowly (staggered), so long joints never hold
            const blk = Math.floor(f.u / 1.1 + 200) * 7 + Math.floor(f.v / 0.55), e = (Math.floor((f.tt * 9) / f.L + ihash(blk, f.face, 6) * 9) + blk) % 3;
            f.glyph = e === 0 ? f.uGlyph : e === 1 ? GL.under : GL.dot;
          } else if (cu < 0.07) f.glyph = f.vGlyph;
        }
      },
    });
    const face = stone(0.92), dark = stone(0.7, false), trim = stone(1.12, false);
    // columns read as fluted shafts (vertical strokes), bands as horizontal mouldings
    const shaft: Material = { ...stone(1.2, false), shade: (f) => {
      // fluting: drums of 0.9 m whose letter turns over slowly (staggered), so no column cell holds one letter
      const d = Math.floor(f.y / 0.9), e = (Math.floor((f.tt * 9) / f.L + ihash(d, f.face, 2) * 9) + d) % 3;
      f.glyph = e === 0 ? GL.pipe : e === 1 ? GL.bang : GL.colon;
    } };
    const band: Material = { ...stone(1.15, false), shade: (f) => {
      // moulding blocks of 1.5 m whose letter turns over slowly (staggered), as the column drums do
      const d = Math.floor(f.x / 1.5 + 100), e = (Math.floor((f.tt * 9) / f.L + ihash(d, f.face, 4) * 9) + d) % 3;
      f.glyph = e === 0 ? GL.eq : e === 1 ? GL.dash : GL.under;
    } };
    // the slab: front and back planes, stepped in width per tier (front faces -z)
    const tiers = [[-11.5, 11.5, 0, 9.2], [-11.2, 11.2, 9.2, 16.6], [-7.4, 7.4, 16.6, 21.4], [-4, 4, 21.4, 24.6]];
    for (const [xa, xb, ya, yb] of tiers) {
      M.quad([xa, y0 + ya, FZ], [xb, y0 + ya, FZ], [xb, y0 + yb, FZ], [xa, y0 + yb, FZ], face);
      M.quad([xb, y0 + ya, FZ + 1.4], [xa, y0 + ya, FZ + 1.4], [xa, y0 + yb, FZ + 1.4], [xb, y0 + yb, FZ + 1.4], face);
      M.quad([xa, y0 + ya, FZ + 1.4], [xa, y0 + ya, FZ], [xa, y0 + yb, FZ], [xa, y0 + yb, FZ + 1.4], dark);
      M.quad([xb, y0 + ya, FZ], [xb, y0 + ya, FZ + 1.4], [xb, y0 + yb, FZ + 1.4], [xb, y0 + yb, FZ], dark);
    }
    // the pediment: a triangle with the cross on top
    M.quad([-4.4, y0 + 24.6, FZ - 0.3], [4.4, y0 + 24.6, FZ - 0.3], [0, y0 + 28, FZ - 0.3], null, trim);
    M.quad([4.4, y0 + 24.6, FZ + 1], [-4.4, y0 + 24.6, FZ + 1], [0, y0 + 28, FZ + 1], null, trim);
    // the bronze dove in the pediment (a small dark-gold disc) and the cross above
    sphere(M, 0, y0 + 25.9, FZ - 0.45, 0.42, 6, mat([0.5, 0.4, 0.22], RAMP.metal, { gloss: 0.6, emit: [0.05, 0.04, 0.02] }));
    M.box(0, y0 + 27.8, FZ - 0.1, 0.35, 2.4, 0.35, trim);
    M.box(0, y0 + 29.2, FZ - 0.1, 1.4, 0.3, 0.35, trim);
    // entablatures: projecting bands between the tiers
    for (const [w, y] of [[24, 8.6], [23.4, 16], [15.6, 20.8], [8.6, 24]]) M.box(0, y0 + y, FZ - 0.45, w, 0.75, 0.9, band);
    // columns: ten on each of the two lower tiers, six and four above, standing proud of the wall
    const colX = [[-11, -9.6, -8.3, -4.7, -2.4, 2.4, 4.7, 8.3, 9.6, 11], [-10.8, -9.4, -8.2, -4.9, -2.3, 2.3, 4.9, 8.2, 9.4, 10.8], [-6.8, -5.4, -2.4, 2.4, 5.4, 6.8], [-3.4, -1.6, 1.6, 3.4]];
    const colY = [[0, 8.6], [9.4, 16], [16.8, 20.8], [21.6, 24]];
    for (let t = 0; t < 4; t++) for (const x of colX[t]) {
      cylinder(M, x, FZ - 0.45, y0 + colY[t][0] + 0.3, y0 + colY[t][1], 0.32, 0.28, 6, shaft);
      M.box(x, y0 + colY[t][0], FZ - 0.45, 0.85, 0.35, 0.85, trim); // base
      M.box(x, y0 + colY[t][1] - 0.35, FZ - 0.45, 0.8, 0.35, 0.8, trim); // capital
    }
    // statues in the niches: a robed figure (a tapering block) with a round head
    const bronze = mat([0.75, 0.62, 0.42], RAMP.stone, { wash: 0.16, gloss: 0.3, emit: [0.03, 0.025, 0.015] });
    for (const [x, y, h] of [[-3.9, 10.3, 2.9], [3.9, 10.3, 2.9], [-9.7, 10.3, 2.9], [9.7, 10.3, 2.9], [0, 17.7, 2.6], [0, 22.1, 1.7]]) {
      cylinder(M, x, FZ + 0.1, y0 + y, y0 + y + h * 0.8, 0.42 * h / 2.9, 0.28 * h / 2.9, 6, bronze);
      sphere(M, x, y0 + y + h * 0.88, FZ + 0.1, 0.2 * h / 2.9, 6, bronze);
    }
    // obelisk finials at the corners of tiers 2 and 3, and the scrolls (volutes) leaning on the tier above
    for (const [x, y, h] of [[-10.6, 16.8, 4.6], [10.6, 16.8, 4.6], [-6.8, 21.2, 3.4], [6.8, 21.2, 3.4]]) {
      M.box(x, y0 + y, FZ - 0.2, 1, 0.6, 1, trim);
      cylinder(M, x, FZ - 0.2, y0 + y + 0.6, y0 + y + h, 0.42, 0.05, 4, trim);
      sphere(M, x, y0 + y + h + 0.2, FZ - 0.2, 0.22, 4, trim);
    }
    for (const s of [-1, 1]) {
      // a scroll: a quarter-round ramp of quads from the tier's edge up to the narrower tier above
      for (const [xa, xb, ya, yb] of [[11.2, 7.4, 16.6, 20.4], [7.4, 4, 21.4, 24]]) {
        const n = 5;
        for (let i = 0; i < n; i++) {
          const a0 = (Math.PI / 2) * (i / n), a1 = (Math.PI / 2) * ((i + 1) / n);
          const X0 = s * (xb + (xa - xb) * Math.cos(a0)), X1 = s * (xb + (xa - xb) * Math.cos(a1));
          const Y0 = ya + (yb - ya) * Math.sin(a0), Y1 = ya + (yb - ya) * Math.sin(a1);
          const pts = s > 0 ? [[X1, y0 + Y1, FZ - 0.1], [X0, y0 + Y0, FZ - 0.1], [X0, y0 + Y0, FZ + 1.2], [X1, y0 + Y1, FZ + 1.2]] : [[X0, y0 + Y0, FZ - 0.1], [X1, y0 + Y1, FZ - 0.1], [X1, y0 + Y1, FZ + 1.2], [X0, y0 + Y0, FZ + 1.2]];
          M.quad(pts[0], pts[1], pts[2], pts[3], trim);
          // only a narrow scroll band (sky shows between it, the finial and the tier above): a filled ramp
          // would read as a sloping roof
          const t = 0.9;
          M.quad([X0, y0 + Y0 - t, FZ - 0.1], [X1, y0 + Y1 - t, FZ - 0.1], [X1, y0 + Y1, FZ - 0.1], [X0, y0 + Y0, FZ - 0.1], trim);
        }
      }
    }
    // floodlight positions at the foot of the facade
    for (const x of [-10, -3.5, 3.5, 10]) this.floods.push([x, y0 + 1, FZ - 9]);
    // a second row on poles lights the upper tiers as evenly as the lower ones
    for (const x of [-6, 6]) this.floods.push([x, y0 + 16, FZ - 14]);
  }

  private buildStairs() {
    const M = this.stairs;
    M.tag = 5; M.loop = L; M.shimmer = 12;
    const tread = mat([0.55, 0.5, 0.42], RAMP.stone, { wash: 0.12, shade: (f) => { if (f.cpm * 1.2 > 1.5 && fract(f.u / 1.2 + f.v * 0.7) < 0.08) f.glyph = f.vGlyph; } });
    // risers: granite blocks 1.2 m long with joints; each block's letter turns over slowly (staggered, 9 times a
    // loop) so the long step edges never hold one letter in a cell while the camera glides up the axis
    const riser = mat([0.42, 0.38, 0.32], RAMP.stone, { wash: 0.1, shade: (f) => {
      const b = Math.floor(f.u / 1.2), yb = Math.floor(f.y / RISE);
      if (f.cpm * 1.2 > 2 && fract(f.u / 1.2) < 0.08) { f.glyph = GL.pipe; return; }
      const k = Math.floor((f.tt * 9) / L + ihash(b, yb, 3) * 9) % 9;
      const e = (k + b + yb) % 3;
      f.glyph = e === 0 ? GL.dash : e === 1 ? GL.under : GL.eq;
    } });
    const hw = STAIR_W / 2;
    let z = 0, y = 0;
    for (let k = 0; k < NFL; k++) {
      for (let s = 0; s < FLIGHT; s++) {
        M.quad([-hw, y, z], [hw, y, z], [hw, y + RISE, z], [-hw, y + RISE, z], riser);
        y += RISE;
        const d = s === FLIGHT - 1 && k < NFL - 1 ? TREAD + LANDING : TREAD;
        M.quad([-hw, y, z], [hw, y, z], [hw, y, z + d], [-hw, y, z + d], tread);
        z += d;
      }
    }
    // the terrace in front of the facade and the ground behind it
    M.quad([-hw - 4, TOP, STAIR_D], [hw + 4, TOP, STAIR_D], [hw + 4, TOP, FZ + 14], [-hw - 4, TOP, FZ + 14], tread);
    // parapets along both sides of the stairs (low granite walls following the slope), with lamps at the landings
    const wallM = mat([0.5, 0.45, 0.37], RAMP.stone, { wash: 0.12, shade: (f) => { if (f.cpm * 0.5 > 1.4 && fract(f.v / 0.5) < 0.15) f.glyph = f.uGlyph; } });
    for (const sx of [-1, 1]) {
      const x = sx * (hw + 0.4), n = 24;
      for (let i = 0; i < n; i++) {
        const za = (STAIR_D * i) / n, zb = (STAIR_D * (i + 1)) / n;
        const ya = stairY(za) , yb = stairY(zb);
        const A = [x, ya - 0.2, za], B = [x, yb - 0.2, zb], C = [x, yb + 1.1, zb], D = [x, ya + 1.1, za];
        if (sx < 0) M.quad(B, A, D, C, wallM); else M.quad(A, B, C, D, wallM);
        const xo = x + sx * 0.8;
        M.quad(sx < 0 ? [xo, ya + 1.1, za] : [x, ya + 1.1, za], sx < 0 ? [x, ya + 1.1, za] : [xo, ya + 1.1, za], sx < 0 ? [x, yb + 1.1, zb] : [xo, yb + 1.1, zb], sx < 0 ? [xo, yb + 1.1, zb] : [x, yb + 1.1, zb], wallM);
      }
      for (let k = 0; k <= NFL; k++) {
        const zz = k * (TREAD * FLIGHT + LANDING) - (k ? LANDING / 2 : -0.5);
        const yy = stairY(Math.min(STAIR_D, zz));
        M.box(sx * (hw + 0.8), yy, zz, 0.18, 3.6, 0.18, mat([0.08, 0.08, 0.09], RAMP.metal), 0, null);
        this.lamps.push([sx * (hw + 0.8), yy + 3.8, zz]);
      }
    }
  }

  private buildTown(seed: number) {
    const M = this.town;
    M.tag = 7; M.loop = L; M.shimmer = 12; M.wave = [0.15, 2, 40, L];
    // the square: Portuguese calcada in black-and-white waves
    const calcada: Material = mat([0.62, 0.6, 0.55], RAMP.marble, { wash: 0.1, shade: (f) => {
      const q = fract((f.z + 2.4 * Math.sin(f.x / 3.2)) / 3.2);
      const black = q < 0.42;
      if (f.cpm * 0.9 < 1.1) { f.oR *= 0.72; f.oG *= 0.72; f.oB *= 0.72; return; }
      if (black) { f.oR *= 0.22; f.oG *= 0.22; f.oB *= 0.24; f.glyph = f.lum > 0.35 ? GL.colon : GL.dot; f.wash = 0.03; }
      else f.glyph = Math.abs(q - 0.71) < 0.12 ? GL.tilde : f.lum > 0.5 ? GL.eq : GL.dash;
    } });
    M.quad([-24, 0, -90], [24, 0, -90], [24, 0, 0], [-24, 0, 0], calcada);
    // pastel shophouses down both sides of the square: arcades, green shutters, lit upper windows
    const pastels = [[0.86, 0.68, 0.32], [0.86, 0.54, 0.52], [0.86, 0.8, 0.62], [0.58, 0.76, 0.62], [0.88, 0.62, 0.4]];
    const r = rng(seed * 3 + 9);
    const houseMat = (c: number[]): Material => mat(c, RAMP.plaster, { wash: 0.22, emit: [c[0] * 0.07, c[1] * 0.07, c[2] * 0.07], shade: (f) => {
      const fl = Math.floor(f.v / 3.6), fv = f.v / 3.6 - fl, bay = Math.floor(f.u / 3), fu = f.u / 3 - bay;
      if (fl === 0) { if (fu > 0.18 && fu < 0.82 && fv < 0.78) { const on = f.lights; f.glyph = on > 0.2 ? GL.hash : GL.colon; f.oR = 0.12 + 0.36 * on; f.oG = 0.1 + 0.27 * on; f.oB = 0.07 + 0.13 * on; f.wash = 0.2 * on + 0.04; if (fu > 0.45 && fu < 0.55) f.glyph = GL.pipe; } return; }
      if (fu > 0.3 && fu < 0.7 && fv > 0.25 && fv < 0.85) {
        if (fu > 0.38 && fu < 0.62 && windowGrid(f, 3, 3.6, 0.55, [0.75, 0.56, 0.32], 0.25)) return;
        f.oR = 0.06; f.oG = 0.22; f.oB = 0.14; f.glyph = f.vGlyph; // green shutters
      } else if (fv < 0.08) f.glyph = f.uGlyph; // the white trim band at each floor
    } });
    for (const sx of [-1, 1]) {
      let z = -88;
      while (z < 0) {
        const w = 6 + r() * 5, h = 11 + r() * 4;
        const c = pastels[Math.floor(r() * pastels.length)];
        M.box(sx * 22, 0, z + w / 2, w, h, 4, houseMat(c), sx > 0 ? Math.PI / 2 : -Math.PI / 2, mat([0.3, 0.26, 0.24], RAMP.tile));
        // the facade is the face towards the square: boxes are rotated so their front (-z) faces inwards
        z += w + 0.2;
      }
    }
    // Monte Fort's wall on the hill (a low battered wall with a parapet)
    const fortM = mat([0.5, 0.47, 0.4], RAMP.stone, { wash: 0.18, shade: (f) => {
      // floodlit at night like the facade, crenellated at the top
      const k = 0.3 * f.lights * (0.6 + 0.4 * f.v / 11);
      f.oR = Math.min(1, f.oR + k); f.oG = Math.min(1, f.oG + k * 0.88); f.oB = Math.min(1, f.oB + k * 0.68);
      if (f.v > 9.5) { if (fract(f.u / 2.4) < 0.45) { f.discard = true; return; } f.glyph = GL.hash; }
    } });
    for (let k = 0; k < 8; k++) {
      const a0 = (TAU * k) / 8, a1 = (TAU * (k + 1)) / 8, R = 70;
      const P = (a: number, y: number) => [150 + Math.sin(a) * R, y, 150 + Math.cos(a) * R];
      const ya = this.hf.height(P(a0, 0)[0], P(a0, 0)[2]) - 4, yb = this.hf.height(P(a1, 0)[0], P(a1, 0)[2]) - 4;
      M.quad(P(a1, yb), P(a0, ya), P(a0, ya + 11), P(a1, yb + 11), fortM);
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L), u = tt / L;
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(u, this.p);
    cam.lookAt(this.p[0], this.p[1], this.p[2], 5 * sway(tt, L, 1, 2, 0.5), this.aimY + 2.5 * sway(tt, L, 2, 3, 1), FZ);
    const n = s.lights;
    this.lights.clear();
    // floodlights wake the facade from the bottom up as the blue hour comes (the memorable moment)
    const wakeUp = smooth(0.16, 0.3, u) * (1 - smooth(0.93, 0.99, u));
    for (let k = 0; k < this.floods.length; k++) {
      const f = this.floods[k], on = wakeUp * smooth(0, 1, wakeUp * 4 - k * 0.6) * (0.92 + 0.08 * Math.sin((TAU * 5 * tt) / L + k));
      this.lights.add(f[0], f[1], f[2], 0.66 * on, 0.56 * on, 0.42 * on, 46);
    }
    // lamps on the parapets and lanterns
    for (let k = 0; k < this.lamps.length; k++) {
      const q = this.lamps[k];
      const on = n * (0.9 + 0.1 * Math.sin((TAU * 7 * tt) / L + k));
      glowPoint(cv, cam, q[0], q[1], q[2], GL.o, 1 * on + 0.1, 0.88 * on + 0.08, 0.6 * on + 0.06, 2.5, 0.5);
      this.lights.add(q[0], q[1], q[2], 0.6 * on, 0.5 * on, 0.32 * on, 6);
    }
    for (let k = 0; k < this.lanterns.length; k++) {
      const q = this.lanterns[k];
      const sw = 0.12 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k * 1.3);
      lantern(cv, cam, s, k % 3 === 0 ? this.lights : null, q[0], q[1], q[2], 0.55, 0.3 + 0.7 * n, [1, 0.2, 0.08], sw, k);
    }
    this.facade.draw(cv, cam, s, tt, this.lights);
    this.stairs.draw(cv, cam, s, tt);
    this.town.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 400, 1);
    drawTerrain(cv, cam, this.hf, s, { near: 2, far: 900, tag: 2, gain: 0.9, wave: [0.15, 2, 80, L], tt });
    // visitors on the steps and the square: tiny silhouettes going up and down
    for (let k = 0; k < 14; k++) {
      const dir = k & 1 ? 1 : -1;
      const ph = fract((dir * (1 + (k % 3)) * tt) / L + ihash(k, 4));
      const z = -30 + ph * (STAIR_D + 34);
      const x = (ihash(k, 9) - 0.5) * (STAIR_W - 4);
      figure(cv, cam, s, x, stairY(z), z, 1.65, [0.16 + 0.1 * ihash(k, 2), 0.14, 0.14 + 0.08 * ihash(k, 3)], fract((tt * (14 + (k % 4))) / L * 2));
    }
    atmosphere(cv, cam, s, tt, L, { density: 1.2, height: 60 }, false);
    this.sky.draw(cv, cam, s, tt);
    // pigeons: a flock that lifts off the square and wheels over the facade, settling again
    const lift = Math.sin(Math.PI * clamp01((u - 0.08) / 0.3));
    const a = (TAU * 2 * tt) / L;
    flock(cv, cam, tt, L, 16, 6 * Math.sin(a), 4 + 22 * lift + 2 * Math.cos(a * 1.3), FZ * (0.2 + 0.6 * lift) - 6 + 6 * Math.cos(a), 6 + 8 * lift, [0.32 + 0.4 * (1 - s.night), 0.32 + 0.4 * (1 - s.night), 0.36 + 0.4 * (1 - s.night)], 4);
    atmosphere(cv, cam, s, tt, L, { density: 1.2, height: 60 });
    cv.outline([0.08 + 0.25 * s.rim[0], 0.07 + 0.2 * s.rim[1], 0.08 + 0.2 * s.rim[2]], 1, 1.2, 4, [6]);
    void stroke;
  }
}

export const scene: SceneDef = { id: 'china-macau-st-pauls', name: "St Paul's, Macau", create: (o: SceneOptions) => new StPauls(o) };
