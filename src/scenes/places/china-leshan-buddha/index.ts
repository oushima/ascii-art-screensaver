// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Leshan Giant Buddha, Sichuan; fetched: Wikipedia "Leshan Giant Buddha"; items
// marked "by eye" come from photos and memory, not from a fetched source):
// - A seated Maitreya 71 m tall carved (713-803) out of the Cretaceous red-sandstone cliff of Lingyun Hill
//   (Qifeng peak), in a deep niche: legs down, both hands resting on the knees, the feet on a terrace just above
//   the water (the instep 8.5 m wide, a hundred people stand on it), shoulders about 24-28 m, the hair 14.7 m
//   high with 1,021 spiral curls, ears 7 m with long lobes, fingers 8.3 m. He faces Mount Emei across the rivers
//   (fetched); that this is west, so the evening sun lights his face, is by eye from the map.
// - The Min, Qingyi and Dadu rivers meet at his feet (fetched); the two water colours side by side before they
//   mix are by eye; sightseeing boats on the river give the panoramic view (fetched).
// - Lichen, ferns and shrubs grow on the body and on the niche walls; rain-water stains run down the rock; a
//   steep, narrow plank stairway zigzags down the cliff beside him with tiny visitors (fetched: steep narrow
//   plank paths; the zigzag "Nine-Turn" form and its side by eye); the head is level with the cliff top; the
//   Lingbao pagoda (13 storeys) on the hill behind is by eye. The 13-storey wooden pavilion that once covered
//   him was destroyed at the end of the Yuan (fetched).
// - Light: misty morning, gold evening on the red stone, dusk and a moonlit night with uplights at the feet.
//   Camera: from a boat drifting on a closed loop past the Buddha, tilting up from the feet to the face.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { Mesh, Lights, mat, type Frag } from '../kit/mesh.js';
import { greyBrick, glazedTile, TILE_COLORS, pagoda, paving } from '../kit/arch.js';
import { cruiseMesh, figure, flock, lantern, smoke, wake, canopyBoatMesh } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, noise, rng, smooth } from '../kit/core.js';
import { BUDDHA_STYLES, seatedBuddha } from '../kit/c04-buddha.js';

const L = 110;
const PAINT: PaintStyle = { near: 0.58, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const H = 71;
const NICHE = 22; // half width of the niche
const NICHE_BACK = 17;
const TEX_U = 2120, TEX_V = 200;

/** The cliff foot line z(x): straight past the Buddha, turning back north on the west into the confluence. */
const CLIFF: number[][] = [[-520, 300], [-330, 120], [-210, 22], [-130, 2], [-60, -2], [60, 2], [160, -4], [300, 6], [520, 40], [760, 70], [980, 260]];
function cliffZ(x: number): number {
  for (let k = 0; k + 1 < CLIFF.length; k++) {
    const a = CLIFF[k], b = CLIFF[k + 1];
    if (x <= b[0]) { const f = clamp01((x - a[0]) / (b[0] - a[0])); return a[1] + (b[1] - a[1]) * f + 5 * Math.sin(x / 19) + 2.5 * Math.sin(x / 7.3); }
  }
  return CLIFF[CLIFF.length - 1][1];
}
/** Height of the cliff top above the water at x (the head sits level with it; lower towards the confluence). */
const cliffTop = (x: number) => 72 + 9 * noise(x / 60 + 3, 1.7) - 38 * smooth(-150, -330, x) - 10 * smooth(250, 420, x) + 20 * smooth(500, 900, x);

const MORNING = { ...MOODS.mist, fogDensity: 0.0022, key: [0.85, 0.85, 0.78], amb: [0.34, 0.37, 0.36], fog: [0.36, 0.39, 0.38] };
const EVENING = { ...MOODS.golden, sunElev: 9, key: [1.35, 0.86, 0.46] };
const NIGHT = { ...MOODS.night, key: [0.5, 0.55, 0.78], amb: [0.11, 0.12, 0.19], exposure: 1.55 };

class LeshanBuddha implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: MORNING }, { at: 0.14, mood: { ...MOODS.morning, fogDensity: 0.0016 } }, { at: 0.28, mood: EVENING },
    { at: 0.42, mood: MOODS.sunset }, { at: 0.52, mood: MOODS.dusk }, { at: 0.62, mood: MOODS.blue }, { at: 0.72, mood: NIGHT },
    { at: 0.86, mood: MOODS.dawn },
  ], L, 205, 160, 30, 0.6);
  private sky: Sky;
  private hf: Heightfield;
  private rock = new Mesh();
  private buddha = new Mesh();
  private flora = new Flora();
  private min = new Water({ level: 0, body: [0.05, 0.14, 0.12], ripple: 0.5, scale: 8, streak: 0.6, mask: (x, z) => (this.dadu(x, z) ? 0 : 1) });
  private dadu: (x: number, z: number) => boolean;
  private dWater = new Water({ level: 0, body: [0.16, 0.13, 0.07], ripple: 0.55, scale: 7, streak: 0.5, reflect: 0.8, mask: (x, z) => (this.dadu(x, z) ? 1 : 0) });
  private rings = makeRings(40);
  private lights = new Lights(20);
  private boat = cruiseMesh(30, 7, [0.82, 0.8, 0.74], [0.75, 0.55, 0.12]);
  private sampan = canopyBoatMesh(7);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private stair: number[][] = [];
  private falls: number[][] = [];
  private aimX: number; private swayX: number;
  private wide: boolean;
  private face: number[];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 46, minHFov: 34, minVFov: 42 });
    this.wide = this.cam.cyl;
    this.aimX = 0;
    this.swayX = byAspect(this.cam.aspect, 7, 11);
    this.dadu = (x, z) => x + 0.55 * z + 9 * Math.sin(z / 37) < -175;
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 700, cover: 0.4, drift: 1, gain: 0.7 }] });
    const r = rng(o.seed * 29 + 1);
    // ---- Lingyun hill behind the cliff top and the low far hills beyond the confluence (terrain)
    const hf = new Heightfield(512, 4, -1024, -560);
    this.hf = hf;
    hf.each((x, z) => {
      // the niche is open down to the terrace: the hill starts behind its back wall
      const cz = Math.abs(x) < NICHE + 0.5 ? Math.max(cliffZ(x) + 3, NICHE_BACK + 1) : cliffZ(x) + 3 + 12 * (1 - smooth(40, 90, Math.abs(x)));
      if (z < cz) {
        // the far banks: the city shore across the Min behind the camera and the land beyond the Dadu on the west
        const far = Math.max(smooth(-430, -500, z), smooth(-430, -560, x - 0.4 * z));
        return far > 0 ? -8 + far * (16 + 34 * noise(x / 90, z / 90) + 10 * noise(x / 23, z / 23)) : -8;
      }
      const top = cliffTop(x);
      const back = z - cz;
      return top + Math.min(40, back * 0.25) * (0.6 + 0.6 * noise(x / 80, z / 80)) + 6 * noise(x / 25 + 9, z / 25);
    });
    // the Lingbao peak behind and to the south of the Buddha
    hf.stamp(70, 150, 110, (q) => 70 + 48 * Math.pow(1 - q * q, 1.2));
    hf.paint([{ ...TERRAIN_MATS.forest, albedo: [0.1, 0.25, 0.12] }, { ...TERRAIN_MATS.redstone, albedo: [0.48, 0.24, 0.16] }, { ...TERRAIN_MATS.forest, albedo: [0.16, 0.3, 0.14] }],
      (x, z, h, slope) => (slope > 0.8 ? 1 : ihash(Math.floor(x / 14), Math.floor(z / 14)) < 0.4 ? 2 : 0), 0.25);
    // the rock texture, baked: [vegetation noise, strata offset, vine strip] per half metre (u from -530, v from -4)
    this.tex = new Float32Array(TEX_U * TEX_V * 3);
    for (let i = 0; i < TEX_U; i++) for (let j = 0; j < TEX_V; j++) {
      const u = i / 2 - 530, v = (j - 8) / 2, q = (i * TEX_V + j) * 3;
      this.tex[q] = 0.6 * noise(u / 7 + 7, v / 5) + 0.4 * noise(u / 23, v / 17 + 3);
      this.tex[q + 1] = 0.35 * noise(u / 25, 4.2);
      this.tex[q + 2] = fract(u / 17 + 0.3 * noise(v / 20, 2)) < 0.06 ? 1 : 0;
    }
    // ---- the cliff face (a mesh, so it can carry strata, cracks, greenery, stains) and the niche
    const R = this.rock;
    R.tag = 5; R.loop = L; R.shimmer = 14; R.wave = [0.2, 3, 90, L];
    // buff sandstone (less red): the blind check read the red version as Danxia rock
    const cliffM = mat([0.44, 0.34, 0.25], RAMP.stone, { wash: 0.14, shade: (f) => this.sandstone(f) });
    const seg = 7;
    for (let xs = -520; xs < 980; xs += xs > 300 ? 14 : seg) {
      // segments are clipped to the niche edges (a segment straddling an edge left a hole the hill showed through)
      let x = xs, x1 = xs + (xs > 300 ? 14 : seg);
      if (x >= -NICHE && x1 <= NICHE) continue;
      if (x < -NICHE && x1 > -NICHE) x1 = -NICHE;
      else if (x < NICHE && x1 > NICHE) x = NICHE;
      const z0 = cliffZ(x), z1 = cliffZ(x1);
      R.quad([x, -2, z0], [x1, -2, z1], [x1, cliffTop(x1) + 2, z1], [x, cliffTop(x) + 2, z0], cliffM, 0, [x, -2, x1, -2, x1, cliffTop(x1) + 2]);
    }
    // the niche: two side walls stepping back to the back wall behind the Buddha's shoulders
    const tN = cliffTop(-NICHE), tP = cliffTop(NICHE);
    // two-sided: from outside the niche the wall's back hides the hill's raw step (a hatch that held still)
    const sideM = { ...cliffM, twoSided: true };
    R.quad([-NICHE, -2, cliffZ(-NICHE)], [-NICHE, -2, NICHE_BACK], [-NICHE, tN, NICHE_BACK], [-NICHE, tN, cliffZ(-NICHE)], sideM, 0, [0, -2, 20, -2, 20, tN]);
    R.quad([NICHE, -2, NICHE_BACK], [NICHE, -2, cliffZ(NICHE)], [NICHE, tP, cliffZ(NICHE)], [NICHE, tP, NICHE_BACK], sideM, 0, [0, -2, 20, -2, 20, tP]);
    R.quad([-NICHE, -2, NICHE_BACK], [NICHE, -2, NICHE_BACK], [NICHE, 78, NICHE_BACK], [-NICHE, 78, NICHE_BACK], cliffM);
    // the feet terrace and the stone quay along the cliff foot
    const quay = paving([0.28, 0.25, 0.22], 1.4);
    R.quad([-NICHE, 2, -32], [NICHE, 2, -32], [NICHE, 2, NICHE_BACK], [-NICHE, 2, NICHE_BACK], quay, 0, [-NICHE, -32, NICHE, -32, NICHE, NICHE_BACK]);
    R.quad([-NICHE, -2, -32], [NICHE, -2, -32], [NICHE, 2, -32], [-NICHE, 2, -32], cliffM);
    R.quad([-130, 2.5, -9], [-NICHE, 2.5, -9], [-NICHE, 2.5, 0], [-130, 2.5, 0], quay);
    R.quad([-130, -2, -9], [-NICHE, -2, -9], [-NICHE, 2.5, -9], [-130, 2.5, -9], cliffM);
    // the Nine-Turn Plank Road: a zigzag of narrow stair flights down the cliff on the Buddha's right (viewer's left)
    const stone = mat([0.78, 0.66, 0.52], RAMP.stone, { wash: 0.14, twoSided: true, shade: (f) => { if (fract(f.u / 0.6) < 0.35) f.glyph = f.vGlyph === GL.pipe ? GL.dash : GL.under; } });
    const rail = mat([0.55, 0.4, 0.26], RAMP.timber, { twoSided: true, shade: (f) => { f.glyph = fract(f.u / 1.2) < 0.25 ? GL.pipe : f.v > 0.8 ? f.uGlyph : 0; if (!f.glyph) f.discard = true; } });
    const stringer = mat([0.6, 0.5, 0.4], RAMP.stone, { wash: 0.14, twoSided: true, emit: [0.03, 0.02, 0.015], shade: (f) => { f.glyph = fract(f.u / 0.8) < 0.3 ? GL.pipe : f.uGlyph; } });
    const turns = 9, xA = -27, xB = -60;
    let y = tN - 4;
    for (let k = 0; k < turns; k++) {
      const ya = y, yb = Math.max(2.5, y - (tN - 6) / turns);
      const [xs, xe] = k & 1 ? [xB, xA] : [xA, xB];
      let zmin = 1e9;
      for (let xx = Math.min(xs, xe) - 7; xx <= Math.max(xs, xe) + 7; xx += 0.5) zmin = Math.min(zmin, cliffZ(xx));
      const za = zmin - 0.4 - k * 0.0, ze = za;
      // the flight protrudes 1.8 m from the rock
      const a = [xs, ya, za - 1.8], b = [xe, yb, ze - 1.8], c = [xe, yb, ze], d = [xs, ya, za];
      if (xe < xs) R.quad(d, c, b, a, stone); else R.quad(a, b, c, d, stone);
      // the flight's outer face: a light diagonal band on the dark rock (what reads from the river below)
      R.quad([xs, ya - 1.3, za - 1.8], [xe, yb - 1.3, ze - 1.8], [xe, yb, ze - 1.8], [xs, ya, za - 1.8], stringer);
      R.quad([xs, ya, za - 1.8], [xe, yb, ze - 1.8], [xe, yb + 1.1, ze - 1.8], [xs, ya + 1.1, za - 1.8], rail);
      this.stair.push([xs, ya, za - 0.9], [xe, yb, ze - 0.9]);
      y = yb;
    }
    // the cliff-top viewing terrace beside the head (south side)
    R.box(36, tP - 1, cliffZ(36) + 7, 26, 1.2, 12, quay);
    // Lingbao pagoda on the hill behind: 13 storeys of grey brick
    pagoda(R, 70, 150, hf.height(70, 150) - 1, 7, 2.8, 13, 0.94, greyBrick([0.45, 0.42, 0.38]), glazedTile(TILE_COLORS.grey));
    // ---- the Buddha
    const B = this.buddha;
    B.tag = 4; B.loop = L; B.shimmer = 30; B.wave = [0.3, 5, 40, L];
    const a = seatedBuddha(B, { x: 0, y: 2, z: 5, H, detail: 1.5, pose: 'pendant', mudra: 'knees', folds: 0.7, pleats: false, head: 1.2, style: { ...BUDDHA_STYLES.sandstone, albedo: [0.86, 0.66, 0.5], moss: 0, stain: 0.22, hair: [0.26, 0.24, 0.25], wash: 0.22 }, shoulder: 0.2 });
    this.face = a.head;
    // the bench he sits on, carved from the same rock
    B.box(0, 2, 13, 30, 0.33 * H, 14, mat([0.36, 0.29, 0.22], RAMP.stone, { wash: 0.12, shade: (f) => this.sandstone(f) }), 0, null);
    // ---- greenery: trees along the cliff top, shrubs on ledges of the face and the niche walls
    for (let k = 0; k < 220; k++) {
      const x = -470 + r() * 900;
      if (Math.abs(x) < NICHE + 3) continue;
      const z = cliffZ(x) + 4 + r() * 30;
      const h = hf.height(x, z);
      this.flora.add(r() < 0.75 ? 'broadleaf' : 'bamboo', x, h, z, 7 + r() * 8, 0, k);
    }
    for (let k = 0; k < 70; k++) {
      const x = -300 + r() * 560;
      if (Math.abs(x) < NICHE) continue;
      this.flora.add('broadleaf', x, 8 + r() * (cliffTop(x) - 16), cliffZ(x) - 1.2, 2 + r() * 3, 0, 300 + k);
    }
    for (let k = 0; k < 16; k++) this.flora.add('broadleaf', (k & 1 ? -1 : 1) * (NICHE - 1.5), 10 + r() * 56, 2 + r() * 12, 2 + r() * 2.5, 0, 500 + k);
    this.flora.colors = { leaf: [0.14, 0.34, 0.14], leaf2: [0.3, 0.46, 0.18], trunk: [0.3, 0.2, 0.14], flower: [1, 0.6, 0.5] };
    // thin falls of rain water down the rock face (a few seeps)
    for (const x of [-96, -74, 48, 118, 190]) this.falls.push([x, cliffTop(x) - 3, cliffZ(x) - 0.6]);
    // ---- the camera: drifting on a sightseeing boat in a slow closed loop on the river in front of him
    this.path = new LoopPath([[-30, 9, -120], [0, 17, -136], [30, 10, -120], [16, 8, -104], [-18, 15, -106]]);
  }

  /** Red sandstone: bedding strata, vertical joints, green growth and rain stains, all keyed to the rock face. */
  private tex: Float32Array;
  private sandstone(f: Frag) {
    const u = f.u, v = f.v;
    // the light falls off away from the niche, so the figure is the brightest thing on the cliff
    const foc = 0.45 + 0.55 * Math.exp(-Math.abs(f.x) / 70);
    f.oR *= foc; f.oG *= foc; f.oB *= foc;
    const res = f.cpm > 0.25;
    // baked once: vegetation noise and the strata offset per half metre of the face (three noise calls per cell
    // were a third of the frame)
    const iu = Math.floor((u + 530) * 2), iv = Math.floor(v * 2 + 8);
    const k = (iu < 0 ? 0 : iu >= TEX_U ? TEX_U - 1 : iu) * TEX_V + (iv < 0 ? 0 : iv >= TEX_V ? TEX_V - 1 : iv);
    const tex = this.tex;
    const bed = fract(v / 3.1 + tex[k * 3 + 1]);
    const n = tex[k * 3];
    if (n > 0.64 - 0.006 * Math.max(0, v - 40) || (v > 8 && tex[k * 3 + 2] > 0)) {
      // ferns, moss and shrubs (more on the upper rock)
      const g = 0.5 + 0.6 * (n - 0.6);
      f.oR = f.oR * 0.35 + 0.03; f.oG = Math.min(1, f.oG * 0.5 + f.lum * 0.36 * g + 0.03); f.oB = f.oB * 0.4 + 0.02;
      if (res) f.glyph = n > 0.75 ? GL.amp : n > 0.7 ? GL.star : GL.dquote;
      return;
    }
    const st = ihash(Math.floor(u / 2.2), 3, 7);
    // grey-green moss and rain streaks running down the face
    if (st < 0.34) { const k = 0.55 + 0.3 * fract(v / 11 + st * 4); f.oR = f.oR * k * 0.8; f.oG = f.oG * k + 0.035 * f.lum; f.oB = f.oB * k * 0.9; }
    // open texture: dark rock and a share of the plain face keep only the wash (the cliff must not be a wall of text)
    if (f.lum < 0.16 || ihash(Math.floor(u * f.cpm), Math.floor(v * f.cpm * 1.5), 23) < 0.7 + 0.2 * (1 - Math.min(1, f.cpm / 1.5))) { f.glyph = 0; f.wash = 0.3; return; }
    if (!res) return;
    // strata lines: the joint letter alternates slowly (staggered per texel) so a face seen edge-on, where the
    // line glyph stands still on screen, does not hold one letter (burn-in)
    if (bed < 0.11) {
      const flip = (Math.floor((f.tt * 10) / f.L + ihash(Math.floor(u * 1.7), Math.floor(v * 1.3), 41) * 10) & 1) === 1;
      f.glyph = flip ? (f.uGlyph === GL.dash ? GL.eq : f.uGlyph) : GL.dash === f.uGlyph ? GL.under : GL.colon;
      f.oR *= 0.8; f.oG *= 0.8; f.oB *= 0.8;
    }
    else if (ihash(Math.floor(u / 3.3), Math.floor(v / 6), 2) < 0.12 && fract(u / 3.3) < 0.2 && fract(v / 6) < 0.7) { f.glyph = f.vGlyph; f.oR *= 0.75; f.oG *= 0.75; f.oB *= 0.75; }
  }

  private boatAt(tt: number, k: number, out: number[]) {
    const a = TAU * fract(tt / L + k * 0.5);
    // the tour boat passes right in front of his feet (scale), slowing there
    out[0] = -10 + 120 * Math.sin(a + 0.25 * Math.sin(a)); out[1] = -50 - 30 * k + 9 * Math.cos(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const bob = 0.25 * Math.sin((TAU * 17 * tt) / L) + 0.12 * Math.sin((TAU * 29 * tt) / L + 1);
    // the tilt: from the feet up to the face and back, twice per loop
    const tilt = 0.5 - 0.5 * Math.cos((TAU * 2 * tt) / L);
    cam.lookAt(this.p[0], this.p[1] + bob, this.p[2], this.aimX + this.swayX * sway(tt, L, 2, 5, 0.3), 31 + 9 * tilt, 0, 0.01 * Math.sin((TAU * 11 * tt) / L));
    const night = s.lights;
    this.lights.clear();
    if (night > 0.02) {
      // warm uplights on the feet terrace and lamps along the plank road
      for (const lx of [-12, 12]) this.lights.add(lx, 3, -26, 1.6 * night, 1.0 * night, 0.55 * night, 62);
      this.lights.add(0, 30, -40, 0.7 * night, 0.5 * night, 0.3 * night, 60);
      // a soft lamp for the face and chest from the river side (the head must read at night)
      this.lights.add(0, 58, -30, 0.9 * night, 0.62 * night, 0.4 * night, 48);
    }
    this.rings.n = 0;
    // boats: a sightseeing boat circuit and a small canopy boat
    const tmp = this.tmp;
    this.boatAt(tt, 0, tmp);
    const bx = tmp[0], bz = tmp[1];
    this.boatAt(tt + 0.5, 0, tmp);
    this.boat.draw(cv, cam, s, tt, this.lights, bx, 0, bz, Math.atan2(tmp[0] - bx, tmp[1] - bz), 1);
    wake(this.rings, (u, out) => this.boatAt(u, 0, out), tt, 5, 2.2, 0.8);
    const sx = -150 + 60 * Math.sin((TAU * tt) / L), sz = -60 + 14 * Math.sin((TAU * 2 * tt) / L);
    this.sampan.draw(cv, cam, s, tt, this.lights, sx, 0, sz, Math.PI / 2 + 0.4 * Math.cos((TAU * tt) / L), 2);
    figure(cv, cam, s, sx, 0.6, sz, 1.7, [0.25, 0.22, 0.2], fract((tt * 8) / L), true, 3.5);
    lantern(cv, cam, s, null, sx + 3, 1.8, sz, 0.5, night, [1, 0.5, 0.2], 0.05 * Math.sin((TAU * 7 * tt) / L), 4);
    this.buddha.draw(cv, cam, s, tt, this.lights);
    this.rock.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 700, 0.95);
    // visitors on the plank road: they file down the zigzag and up the other way (closed loop of the path)
    const segs = this.stair.length / 2;
    const vc = [0.2 + 0.4 * night, 0.18 + 0.32 * night, 0.2 + 0.2 * night];
    for (let k = 0; k < 14; k++) {
      const q = fract(tt / L * 2 + k / 14) * segs * 2;
      const down = q < segs;
      const qs = down ? q : 2 * segs - q;
      const si = Math.min(segs - 1, Math.floor(qs)), f = qs - si;
      const A = this.stair[si * 2], Bq = this.stair[si * 2 + 1];
      const x = A[0] + (Bq[0] - A[0]) * f, y = A[1] + (Bq[1] - A[1]) * f, z = A[2] + (Bq[2] - A[2]) * f - (down ? 0.4 : -0.3);
      figure(cv, cam, s, x, y, z, 1.7, vc, fract((tt * 40) / L + k * 0.3), false, 0);
      if (night > 0.3 && k % 3 === 0) lantern(cv, cam, s, null, x, y + 1.4, z - 0.4, 0.25, night, [1, 0.7, 0.35], 0, 20 + k);
    }
    // people at the feet and on the head-level terrace (tiny: they give the scale)
    for (let k = 0; k < 12; k++) {
      const a = TAU * fract(tt / L * (k & 1 ? 1 : -1) + ihash(k, 3));
      figure(cv, cam, s, (k < 7 ? -10 : 26) + 9 * Math.sin(a) + (k < 7 ? 0 : 10), k < 7 ? 2 : cliffTop(NICHE) + 0.2, k < 7 ? -26 + 3 * Math.cos(a) : cliffZ(36) + 5 + 2 * Math.cos(a), 1.7, vc, fract((tt * 30) / L + k * 0.17), false, 0);
    }
    // incense at the censer on the feet terrace
    smoke(cv, cam, tt, L, -4, 3, -30, 16, [0.6 + 0.3 * night, 0.55 + 0.25 * night, 0.5 + 0.15 * night], 10, 5);
    // rain-water seeps falling down the rock: bright beads running down a thin line
    for (const [x, y0, z] of this.falls) {
      for (let yy = 2; yy < y0; yy += 1.2) {
        if (!cam.project(x + 0.4 * Math.sin(yy / 7), yy, z)) continue;
        const ph = fract(yy / 9 + (tt * 22) / L);
        if (ph < 0.45) continue;
        const k = (0.2 + 0.4 * ph * ph) * (0.6 + 0.6 * (1 - s.night * 0.5));
        cv.putF(cam.sx, cam.sy, cam.sd - 0.2, ph > 0.75 ? GL.colon : GL.pipe, 0.55 * k + 0.1, 0.65 * k + 0.1, 0.7 * k + 0.12);
      }
    }
    drawTerrain(cv, cam, this.hf, s, { near: 4, far: 620, grow: 0.02, waterLevel: 0, wave: [0.2, 3, 200, L], tt, tag: 2 });
    const fog = { density: 1.1, mist: 0.85 * (1 - 0.6 * smooth(0.2, 0.3, tt / L) + 0.6 * smooth(0.82, 0.95, tt / L)), mistLo: 0, mistHi: 30, mistScale: 70, mistDrift: 1, height: 220, thin: 1.2 };
    atmosphere(cv, cam, s, tt, L, fog, false);
    this.dWater.draw(cv, cam, s, tt, L, this.rings);
    this.min.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // egrets and swallows over the river
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.5, 0.52, 0.6] : [0.75, 0.75, 0.72];
    flock(cv, cam, tt, L, this.wide ? 10 : 6, 30 * Math.sin(fa), 40 + 12 * Math.sin(fa * 1.5), -60 + 30 * Math.cos(fa), 26, bc, 6);
    atmosphere(cv, cam, s, tt, L, fog);
    if (night > 0.05 && cam.project(this.face[0], this.face[1] - 30, this.face[2] - 10)) cv.washGlow(cam.sx, cam.sy, 40 * cam.ppm, 0.12 * night, 0.07 * night, 0.035 * night);
    cv.outline([s.rim[0] * 0.28 + 0.05, s.rim[1] * 0.2 + 0.03, s.rim[2] * 0.16 + 0.03], 1, 1.12, 4, [6, 3]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5));
  }
}

export const scene: SceneDef = { id: 'china-leshan-buddha', name: 'Leshan Giant Buddha', create: (o: SceneOptions) => new LeshanBuddha(o) };
