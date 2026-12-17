// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Gulangyu, Xiamen; facts from Wikipedia "Gulangyu", the UNESCO listing
// "Kulangsu, a Historic International Settlement" and Xiamen tourism descriptions):
// - A small hilly island of about 1.9 km2 (some 1.8 km by 1 km) across the 600 m Lujiang strait from Xiamen;
//   cars are banned, ferries cross all day. Its highest point is Sunlight Rock (Riguangyan), a crown of bare
//   granite boulders about 93 m above the sea on the island's south-east, with a lookout on top.
// - The slopes are covered with some thousand villas of the old international settlement (1900-1930s): two and
//   three storeys, white, cream, ochre and red-brick walls, arcaded verandas, red tile hip roofs, half hidden in
//   big banyan trees; the Bagua Building (the organ museum) on the east hill carries a large red dome on an
//   octagonal drum. "Piano island": a hundred pianos and a piano museum (too small to show at this distance).
// - The view: from the sea south of the island at golden hour, the sun low in the west behind the camera
//   lighting the red roofs, the Xiamen high-rises rising beyond the strait to the north-east; dusk brings lamps
//   along the shore, lit windows, the floodlit dome and the city across the water; ferries and gulls move.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Mesh, Lights, Material, mat, cylinder, sphere, extrude, windowGrid, ledShow } from '../kit/mesh.js';
import { curtainWall } from '../kit/arch.js';
import { Water, makeRings } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { cruiseMesh, canopyBoatMesh, glowPoint, beacon, wake, blob } from '../kit/cast.js';
import { flockLoop } from '../kit/china-gulangyu-birds.js';
import { TAU as TAU_, fract as fract_, ihash as ihash_, fbm, loopTime, rng, clamp01 as clamp01_ } from '../kit/core.js';

const TAU = TAU_, fract = fract_, ihash = ihash_, clamp01 = clamp01_;
const L = 96;
const PAINT: PaintStyle = { near: 0.6, far: 0.52, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const ROCK = [250, -150]; // Sunlight Rock (summit 93 m)
const BAGUA = [560, -190]; // the Bagua Building on the east hill
const XM_SHORE = 1500; // Xiamen's waterfront across the strait (x)

/** Island ground height (m) at x, z: the coast, the hills and the granite crown of Sunlight Rock. */
function islandH(x: number, z: number): number {
  const ex = x / 900, ez = z / 520;
  const coast = 1 - Math.sqrt(ex * ex + ez * ez) + 0.16 * (fbm(x * 0.004 + 3, z * 0.004) - 0.5) * 2;
  if (coast < -0.05) return -6;
  let h = coast < 0.04 ? -6 + (coast + 0.05) / 0.09 * 9 : 3 + coast * 30;
  const hill = (cx: number, cz: number, R: number, H: number, p = 2) => { const q = Math.hypot(x - cx, z - cz) / R; return q < 1 ? H * Math.pow(1 - q * q, p) : 0; };
  h += hill(ROCK[0], ROCK[1], 330, 52, 1.6) + hill(-420, -80, 380, 42) + hill(-80, 230, 360, 46) + hill(BAGUA[0], BAGUA[1], 230, 30);
  // the granite crown: a knot of boulders rising steeply above the wooded slope
  const q = Math.hypot(x - ROCK[0], z - ROCK[1]) / 95;
  if (q < 1) h = Math.max(h, 52 + 41 * Math.pow(1 - q, 0.7) + 6 * (fbm(x * 0.05, z * 0.05) - 0.5));
  return h + 4 * (fbm(x * 0.02, z * 0.02) - 0.5) * Math.min(1, Math.max(0, coast * 4));
}

class Gulangyu implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0, mood: { ...MOODS.golden, zenith: [0.05, 0.08, 0.2], horizon: [0.3, 0.24, 0.3], glow: [0.5, 0.3, 0.2], key: [1.45, 0.92, 0.5], fog: [0.3, 0.26, 0.32], clouds: [1, 0.62, 0.5], fogDensity: 0.00035, exposure: 1.3 } },
    { at: 0.2, mood: { ...MOODS.sunset, horizon: [0.34, 0.18, 0.24], fog: [0.3, 0.2, 0.26], key: [1.3, 0.6, 0.32], fogDensity: 0.0004, exposure: 1.25 } },
    { at: 0.36, mood: { ...MOODS.dusk, horizon: [0.24, 0.13, 0.2], fogDensity: 0.0004 } },
    { at: 0.52, mood: { ...MOODS.blue, exposure: 1.25, fogDensity: 0.0005 } },
    { at: 0.68, mood: { ...MOODS.night, key: [0.4, 0.44, 0.6], amb: [0.08, 0.09, 0.15], horizon: [0.06, 0.06, 0.12], exposure: 1.6, fogDensity: 0.0005 } },
    { at: 0.88, mood: { ...MOODS.dawn, fogDensity: 0.0005 } },
  ], L, 245, 70, 30);
  private sky: Sky;
  private hf: Heightfield;
  private villas = new Mesh();
  private city = new Mesh();
  private ferry = cruiseMesh(32, 8, [0.86, 0.86, 0.84], [0.12, 0.3, 0.62]);
  private sampan = canopyBoatMesh(7);
  private flora = new Flora();
  private water = new Water({ level: 0, body: [0.03, 0.06, 0.08], ripple: 1.3, scale: 10, speed: 3, streak: 0.8, reflect: 0.55 });
  private rings = makeRings(40);
  private lights = new Lights(32);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private lamps: number[][] = [];
  private beacons: number[][] = [];
  private wide: boolean;
  private boulders: number[][] = [];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 24, minHFov: 26, minVFov: 24 });
    this.wide = this.cam.cyl;
    this.sky = new Sky(L, { seed: o.seed, starDensity: 6, clouds: [{ alt: 1400, scale: 900, cover: 0.38, drift: 1, gain: 0.7 }, { alt: 700, scale: 400, cover: 0.22, drift: 2, gain: 0.5 }] });
    // ---- the island
    const hf = new Heightfield(256, 10, -1300, -1300);
    this.hf = hf;
    hf.each((x, z) => islandH(x, z));
    const granite = { albedo: [0.62, 0.55, 0.47], ramp: RAMP.rock, hatch: 0.5, wash: 0.14 };
    const banyan = { ...TERRAIN_MATS.forest, albedo: [0.15, 0.33, 0.15] };
    const garden = { ...TERRAIN_MATS.grass, albedo: [0.2, 0.32, 0.14] };
    const sand = { ...TERRAIN_MATS.sand, albedo: [0.78, 0.66, 0.48], ramp: RAMP.tile };
    const shoreRock = { ...TERRAIN_MATS.rock, albedo: [0.4, 0.36, 0.32] };
    hf.paint([banyan, granite, garden, sand, shoreRock], (x, z, h, slope) => {
      if (Math.hypot(x - ROCK[0], z - ROCK[1]) < 100 && h > 50) return 1;
      if (h < 4) return z < -300 && x > -200 && x < 450 ? 3 : 4;
      if (slope > 0.55) return 1;
      return ihash(Math.floor(x / 30), Math.floor(z / 30)) < 0.3 ? 2 : 0;
    }, 0.3);
    const r = rng(o.seed * 41 + 5);
    // ---- the villas: boxes with arcaded verandas and red hip roofs, scattered over the slopes
    const V = this.villas;
    V.tag = 4; V.loop = L; V.shimmer = 20; V.wave = [0.12, 3, 160, L];
    const walls = [[0.92, 0.86, 0.74], [0.88, 0.62, 0.42], [0.7, 0.32, 0.22], [0.95, 0.93, 0.9], [0.86, 0.72, 0.5]];
    const wallMats: Material[] = walls.map((al, k) => mat(al, k === 2 ? RAMP.brick : RAMP.plaster, {
      wash: 0.16,
      shade: (f) => {
        // arcaded verandas on the upper floor: dark arches, warm lamps inside at dusk
        const bay = 3.2, a = fract(f.u / bay), fl = Math.floor(f.v / 3.6), b = f.v / 3.6 - fl;
        const archTop = 0.78 - 0.25 * Math.pow(Math.abs(a - 0.5) * 2, 2);
        if (f.cpm * bay > 2.2 && fl >= 1 && b > 0.1 && b < archTop && a > 0.14 && a < 0.86 && ihash(f.face, fl, 3) < 0.6) {
          const lit = f.lights * (ihash(Math.floor(f.u / bay), fl, f.face) < 0.55 ? 1 : 0);
          f.glyph = lit > 0.3 ? GL.hash : GL.colon;
          f.oR = 0.06 + 0.95 * lit; f.oG = 0.05 + 0.68 * lit; f.oB = 0.05 + 0.32 * lit; f.wash = 0.4;
          return;
        }
        if (windowGrid(f, 2.6, 3.6, 0.6, [1, 0.76, 0.42], 0.4, 1.2)) {
          // lamplight inside moves (curtains, people): each window alternates its letter every 6 s, staggered,
          // so lit floors seen from afar never hold one letter while the camera slides along them
          const q = Math.floor((f.tt * 16) / L + ihash(Math.floor(f.u / 2.6), Math.floor(f.v / 3.6), f.face) * 16) % 16;
          f.glyph = q & 1 ? GL.eq : f.glyph === GL.eq ? GL.dash : f.glyph;
          return;
        }
        if (f.cpm * 3.6 > 2 && fract(f.v / 3.6) < 0.07) f.glyph = f.uGlyph; // string course between floors
      },
    }));
    const roof = mat([0.88, 0.24, 0.12], RAMP.tile, { gloss: 0.2, wash: 0.15, shade: (f) => { if (f.cpm * 1.2 > 1.6 && fract(f.u / 1.2) < 0.22) f.glyph = f.vGlyph; } });
    const hip = (cx: number, cz: number, w: number, d: number, y0: number, h: number, yaw: number, m: Material) => {
      const c = Math.cos(yaw), s = Math.sin(yaw), o = 0.7;
      const P = (x: number, y: number, z: number) => [cx + x * c + z * s, y, cz - x * s + z * c];
      const hw = w / 2 + o, hd = d / 2 + o, rr = Math.max(0, hw - hd);
      const a = P(-hw, y0, -hd), b = P(hw, y0, -hd), cc = P(hw, y0, hd), dd = P(-hw, y0, hd), r0 = P(-rr, y0 + h, 0), r1 = P(rr, y0 + h, 0);
      V.quad(a, b, r1, r0, m); V.quad(cc, dd, r0, r1, m); V.quad(b, cc, r1, null, m); V.quad(dd, a, r0, null, m);
    };
    const placed: number[][] = [];
    for (let k = 0; k < 5000 && placed.length < 330; k++) {
      const x = -880 + r() * 1760, z = -500 + r() * 1000;
      const h = islandH(x, z);
      if (h < 5 || h > 62) continue;
      if (Math.hypot(x - ROCK[0], z - ROCK[1]) < 115) continue;
      if (Math.hypot(x - BAGUA[0], z - BAGUA[1]) < 45) continue;
      // villas crowd the south and east faces that look at the sea and the city
      const pref = 0.35 + 0.65 * clamp01((-z + 200) / 600) * 0.6 + 0.4 * clamp01((x + 200) / 900);
      if (r() > pref) continue;
      const w = 11 + r() * 10, d = 9 + r() * 8;
      if (placed.some((q) => Math.hypot(q[0] - x, q[1] - z) < (q[2] + Math.max(w, d)) * 0.6)) continue;
      const fl = 2 + (r() < 0.35 ? 1 : 0), hh = fl * 3.6 + 0.6;
      const yaw = (r() - 0.5) * 0.7;
      const y0 = Math.min(islandH(x - w / 2, z - d / 2), islandH(x + w / 2, z - d / 2), islandH(x, z + d / 2), h) - 1;
      const top = h + hh;
      V.box(x, y0, z, w, top - y0, d, wallMats[Math.floor(r() * walls.length)], yaw, null);
      hip(x, z, w, d, top, 3.6 + r() * 2, yaw, roof);
      placed.push([x, z, Math.max(w, d)]);
    }
    // ---- the Bagua Building: square hall with a colonnade, an octagonal drum and the great red dome
    {
      const firstFace = V.nFaces;
      const bx = BAGUA[0], bz = BAGUA[1], by = islandH(bx, bz) - 1;
      const cream = mat([0.84, 0.78, 0.66], RAMP.plaster, { wash: 0.25, emit: [0.11, 0.085, 0.055], shade: (f) => { const a = fract(f.u / 3); if (f.cpm * 3 > 2 && a < 0.2) f.glyph = f.vGlyph; else if (f.cpm * 3 > 2 && f.v > 1 && f.v < 11) { f.oR *= 0.35; f.oG *= 0.32; f.oB *= 0.32; f.glyph = GL.colon; if (f.lights > 0.2) { f.oR = 0.9 * f.lights; f.oG = 0.6 * f.lights; f.oB = 0.3 * f.lights; f.glyph = GL.eq; } } } });
      V.box(bx, by, bz, 34, 15, 34, cream, 0.2, mat([0.5, 0.42, 0.34], RAMP.stone));
      const oct = (k: number, out: number[]) => { const a = (TAU * k) / 8 + TAU / 16; out[0] = Math.sin(a) * 10; out[1] = Math.cos(a) * 10; };
      extrude(V, bx, bz, 8, oct, [by + 15, by + 22], () => 1, () => 0.2, cream);
      const dome = mat([0.7, 0.2, 0.12], RAMP.tile, { gloss: 0.5, wash: 0.25, emit: [0.18, 0.031, 0.018], shade: (f) => { if (f.face % 4 === 0) f.glyph = f.vGlyph; if (f.lights > 0.1) { f.oR = Math.min(1, f.oR + 0.45 * f.lights); f.oG = Math.min(1, f.oG + 0.14 * f.lights); f.oB = Math.min(1, f.oB + 0.06 * f.lights); } } });
      sphere(V, bx, by + 22, bz, 13, 18, dome);
      cylinder(V, bx, bz, by + 34.5, by + 38, 1.2, 0.2, 6, mat([0.85, 0.75, 0.5], RAMP.metal, { gloss: 0.8 }));
      V.tagFacesFrom(firstFace, 10);
    }
    // the granite crown: a heap of great rounded boulders (drawn as lit impostors) on the summit
    for (let k = 0; k < 10; k++) {
      const a = TAU * r(), q = Math.sqrt(r()) * 60;
      const x = ROCK[0] + Math.cos(a) * q, z = ROCK[1] + Math.sin(a) * q * 0.8;
      const R = 6 + r() * 8 * (1 - q / 90);
      this.boulders.push([x, islandH(x, z) + R * 0.35, z, R]);
    }
    // the summit stack: boulders piled on boulders up to the lookout
    // a bare dome of a few huge rounded granite boulders, the lookout on the highest
    for (const [dx, y, dz, R] of [[0, 70, 0, 26], [-28, 64, 10, 20], [26, 62, -6, 19], [-6, 82, -4, 18], [12, 88, 6, 12], [-18, 80, 14, 14], [30, 72, 14, 14], [-9, 95, 2, 9]]) this.boulders.push([ROCK[0] + dx, y, ROCK[1] + dz, R]);
    // a small lookout pavilion on Sunlight Rock
    cylinder(V, ROCK[0] - 10, ROCK[1] + 2, 101, 104.5, 3, 3, 8, mat([0.75, 0.7, 0.62], RAMP.stone));
    cylinder(V, ROCK[0] - 10, ROCK[1] + 2, 104.5, 107, 4, 0.3, 8, mat([0.6, 0.2, 0.12], RAMP.tile));
    // ---- banyans and palms over the island, lamps along the shore road
    this.flora.colors = { leaf: [0.16, 0.36, 0.16], leaf2: [0.26, 0.44, 0.18], trunk: [0.25, 0.2, 0.15], flower: [0.95, 0.5, 0.4] };
    for (let k = 0; k < 4000 && this.flora.count < 300; k++) {
      const x = -880 + r() * 1760, z = -500 + r() * 1000;
      const h = islandH(x, z);
      if (h < 4 || h > 70 || Math.hypot(x - ROCK[0], z - ROCK[1]) < 110) continue;
      if (placed.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2] * 0.55)) continue;
      this.flora.add(r() < 0.88 ? 'broadleaf' : 'palm', x, h - 0.5, z, 12 + r() * 10, 0, k);
    }
    for (let a = 0; a < 1; a += 1 / 90) {
      const th = TAU * a;
      let x = Math.cos(th) * 900, z = Math.sin(th) * 520;
      for (let s = 0; s < 30 && islandH(x, z) < 3; s++) { x *= 0.98; z *= 0.98; }
      if (z < 200) this.lamps.push([x, islandH(x, z) + 4, z]);
    }
    // ---- Xiamen across the strait: a waterfront of mid-rises, towers behind, the twin towers by the sea
    const C = this.city;
    C.tag = 5; C.loop = L; C.shimmer = 12; C.wave = [0.2, 4, 300, L];
    const glass = [curtainWall([0.12, 0.14, 0.17], 3.6, 3, 0.35, [1, 0.85, 0.6]), curtainWall([0.16, 0.16, 0.18], 3.4, 2.8, 0.28, [0.8, 0.88, 1]), curtainWall([0.2, 0.17, 0.15], 3.6, 3.2, 0.4, [1, 0.75, 0.5])];
    const crown = ledShow(mat([0.3, 0.3, 0.34], RAMP.glass), [[0.4, 0.8, 1], [1, 0.5, 0.3], [0.7, 0.5, 1]], 30, 1, 2, L, 1);
    const sites: number[][] = [];
    for (let k = 0; k < 900 && sites.length < 140; k++) {
      const x = XM_SHORE + 40 + Math.pow(r(), 0.8) * 2600, z = -900 + r() * 3600;
      if (sites.some((q) => Math.hypot(q[0] - x, q[1] - z) < 70)) continue;
      const near = x < XM_SHORE + 300;
      const h = near ? 15 + r() * 30 : 40 + r() * (z > 600 ? 170 : 90);
      const m = glass[Math.floor(r() * 3)];
      C.box(x, 0, z, 30 + r() * 30, h, 26 + r() * 30, m, (r() - 0.5) * 0.4, m);
      if (h > 120 && r() < 0.6) { C.box(x, h, z, 18, 10, 18, crown, 0, crown); this.beacons.push([x, h + 11, z]); }
      sites.push([x, z]);
    }
    // the twin towers on the Xiamen shore (about 300 m), curved sail tops, lit outlines at night
    const twin = ledShow({ ...curtainWall([0.2, 0.26, 0.32], 4, 3.2, 0.3, [0.85, 0.9, 1]), emit: [0.03, 0.04, 0.06] }, [[0.5, 0.8, 1], [0.9, 0.95, 1]], 300, 2, 2, L, 0.8);
    for (const [tx, tz, ph] of [[XM_SHORE + 60, 700, 0], [XM_SHORE + 140, 790, 1]]) {
      const plan = (k: number, out: number[]) => { const a = (TAU * k) / 16; out[0] = Math.sin(a) * 26 * (1 + 0.25 * Math.cos(2 * a)); out[1] = Math.cos(a) * 18; };
      const ys = [0, 60, 120, 180, 230, 265, 290, 302];
      extrude(C, tx, tz, 16, plan, ys, (y) => (y < 220 ? 1 : 1 - (y - 220) / 110), () => 0.6 + ph * 0.3, twin);
      this.beacons.push([tx, 304, tz]);
    }
    // the far shore of the bay beyond the island (Xiamen's northern districts): a low band of lit towers
    for (let k = 0; k < 1200 && sites.length < 260; k++) {
      const x = 500 + r() * 2200, z = 1350 + r() * 1300;
      if (sites.some((q) => Math.hypot(q[0] - x, q[1] - z) < 80)) continue;
      const h = 25 + Math.pow(r(), 2) * 140;
      const m = glass[Math.floor(r() * 3)];
      C.box(x, 0, z, 30 + r() * 30, h, 26 + r() * 30, m, (r() - 0.5) * 0.4, m);
      if (h > 110 && r() < 0.5) this.beacons.push([x, h + 1, z]);
      sites.push([x, z]);
    }
    C.box(1600, -1, 2000, 2400, 3, 1400, mat([0.1, 0.1, 0.11], RAMP.stone), 0, mat([0.12, 0.12, 0.13], RAMP.stone));
    C.box(XM_SHORE + 600, -1, 400, 1300, 4, 3200, mat([0.12, 0.12, 0.13], RAMP.stone), 0, mat([0.14, 0.14, 0.15], RAMP.stone, { shade: (f) => { if (f.lights > 0.3 && fract(f.u / 40) < 0.05) { f.glyph = GL.dot; f.oR = 0.9; f.oG = 0.7; f.oB = 0.4; f.wash = 0.4; } } }));
    // the camera: a slow closed glide on the sea south of the island, nearer and farther (approach by sea)
    const k = byAspect(this.cam.aspect, 1.11, 1);
    const P: number[][] = [];
    for (const [x, y, z] of [[646, 68, -369], [620, 71, -376], [589, 75, -368], [571, 78, -352], [598, 80, -340], [630, 72, -346]]) {
      P.push([BAGUA[0] + (x - BAGUA[0]) * k, y, BAGUA[1] + (z - BAGUA[1]) * k]);
    }
    this.path = new LoopPath(P);
  }

  /** A tour ferry circling the south of the island (closed loop). */
  private ferryAt(tt: number, k: number, out: number[]) {
    const a = TAU * (tt / L + k * 0.5);
    out[0] = (k ? -150 : 380) + 260 * Math.sin(a); out[1] = -610 + 40 * Math.cos(a) + (k ? -30 : 0);
  }
  /** Ferries across the strait (Gulangyu pier to Xiamen and back). */
  private strait(tt: number, k: number, out: number[]) {
    // a long closed loop across and back (no turning on the spot): out on one line, back on another
    const a = TAU * (2 * tt / L + k * 0.33);
    out[0] = 1170 + 300 * Math.sin(a); out[1] = -40 + k * 120 + 45 * Math.cos(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    // the loop starts in the night part of the day (the seam falls where the picture changes least)
    const s = this.tod.at(loopTime(tt + L * 0.6, L));
    this.path.at(tt / L, this.p);
    const sw = this.wide ? 60 : byAspect(cam.aspect, 30, 35);
    cam.lookAt(this.p[0], this.p[1], this.p[2], BAGUA[0] - 8 + sw * 0.15 * sway(tt, L, 1, 3, 0.6), islandH(BAGUA[0], BAGUA[1]) + 22 + 4 * sway(tt, L, 2, 3, 1), BAGUA[1]);
    const on = s.lights;
    const lights = this.lights;
    lights.clear();
    // floodlights on the dome and the rock at night
    lights.add(BAGUA[0] - 30, islandH(BAGUA[0], BAGUA[1]) + 10, BAGUA[1] - 40, 1.6 * on, 0.9 * on, 0.5 * on, 70);
    lights.add(ROCK[0], 70, ROCK[1] - 120, 0.5 * on, 0.45 * on, 0.4 * on, 150);
    // the rock is floodlit at night in plain white light: a pale granite dome above the dark trees
    for (const q of this.boulders) blob(cv, cam, s, q[0], q[1], q[2], q[3], [0.74, 0.69, 0.62], RAMP.rock, Math.round(q[0] * 7 + q[2]), 0.85, 0.22, 1 + 3.5 * on, 0.18);
    this.villas.draw(cv, cam, s, tt, lights);
    this.city.draw(cv, cam, s, tt, lights, 0, 0, 0, 0, 0, 0.35);
    // boats
    this.rings.n = 0;
    const tmp = this.tmp;
    for (let k = 0; k < 2; k++) {
      this.ferryAt(tt, k, tmp); const bx = tmp[0], bz = tmp[1];
      this.ferryAt(tt + 0.4, k, tmp);
      this.ferry.draw(cv, cam, s, tt, lights, bx, 0, bz, Math.atan2(tmp[0] - bx, tmp[1] - bz), k);
      wake(this.rings, (u, out) => this.ferryAt(u, k, out), tt, 6, 2, 1);
    }
    for (let k = 0; k < 3; k++) {
      this.strait(tt, k, tmp); const bx = tmp[0], bz = tmp[1];
      this.strait(tt + 0.4, k, tmp);
      this.ferry.draw(cv, cam, s, tt, lights, bx, 0, bz, Math.atan2(tmp[0] - bx, tmp[1] - bz), 5 + k);
    }
    for (let k = 0; k < 4; k++) {
      // small fishing boats drifting off the south shore, bobbing
      const x = -500 + k * 260 + 30 * Math.sin(TAU * (tt / L + k * 0.3)), z = -620 - (k % 2) * 90 + 15 * Math.cos(TAU * (2 * tt / L + k));
      this.sampan.draw(cv, cam, s, tt, lights, x, 0.1 * Math.sin(TAU * 13 * tt / L + k), z, 0.8 + k, 10 + k);
      glowPoint(cv, cam, x, 2, z, GL.dot, 0.2 + 0.8 * on, 0.15 + 0.55 * on, 0.1 + 0.25 * on, on > 0.3 ? 1.5 : 0, 0.5);
    }
    // shore lamps, flickering a little
    for (let k = 0; k < this.lamps.length; k++) {
      const q = this.lamps[k];
      const b = on * (0.85 + 0.15 * Math.sin(TAU * (7 + (k % 5)) * tt / L + k));
      if (b > 0.05) glowPoint(cv, cam, q[0], q[1], q[2], b > 0.5 ? GL.O : GL.dot, b, 0.78 * b, 0.45 * b, 6, 0.6);
    }
    this.flora.draw(cv, cam, s, tt, L, 2500, 1);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 2400, grow: 0.016, wave: [0.3, 4, 220, L], tt, L, shimmer: 24 });
    const fog = { density: 1, height: 260, mist: 0.4, mistLo: 0, mistHi: 30, mistScale: 240, mistDrift: 1 };
    atmosphere(cv, cam, s, tt, L, fog, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    for (let k = 0; k < this.beacons.length; k++) { const b = this.beacons[k]; beacon(cv, cam, tt, L, b[0], b[1], b[2], 32 + (k % 3) * 4, ihash(k, 5)); }
    // gulls: one flock wheeling near the camera, one over the island
    const a = (TAU * 2 * tt) / L;
    const gc = s.night > 0.5 ? [0.45, 0.48, 0.55] : [0.85 * s.key[0] * 0.6 + 0.1, 0.8 * s.key[1] * 0.6 + 0.1, 0.75 * s.key[2] * 0.6 + 0.12];
    flockLoop(cv, cam, tt, L, this.wide ? 16 : 10, this.p[0] - 40 + 90 * Math.sin(a), 30 + 8 * Math.sin(2 * a), this.p[2] + 260 + 70 * Math.cos(a), 40, gc, 3);
    flockLoop(cv, cam, tt, L, 8, ROCK[0] - 150 + 200 * Math.cos(a / 2), 120, ROCK[1] - 50 + 100 * Math.sin(a / 2), 50, gc, 8);
    atmosphere(cv, cam, s, tt, L, fog);
    cv.outline([0.08 + 0.25 * s.rim[0], 0.07 + 0.2 * s.rim[1], 0.08 + 0.2 * s.rim[2]], 1, 1.2, 4, [6, 3]);
    cv.shiftGrain(cam, tt, L, (1 << 4) | (1 << 6) | (1 << 10));
    const w = cv.wash;
    for (let i = 0; i < w.length; i++) if (w[i] > 1.2) w[i] = 1.2;
  }
}

export const scene = { id: 'china-gulangyu', name: 'Gulangyu', create: (o: SceneOptions) => new Gulangyu(o) } satisfies SceneDef;
