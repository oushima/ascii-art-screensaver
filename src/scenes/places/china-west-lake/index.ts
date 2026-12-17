// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (West Lake, Hangzhou; facts from Wikipedia "West Lake" and "Leifeng Pagoda"):
// - The lake is about 3.2 x 2.8 km and only 2-5 m deep: a calm mirror; gentle green hills close it on the north,
//   west and south, the city lies on the east shore (left in this view, faint lit blocks on wide screens).
// - Leifeng Pagoda stands on Sunset Hill on the south shore: an octagon of five storeys on a wide base, 71.7 m
//   to the spire tip (podium, a ~45 m body, a 16 m spire), copper roofs and brackets, red columns; at night it
//   is floodlit gold with its eaves traced in light. The view is from a boat looking south across the lake.
// - The causeways (Su Causeway 1089, Bai Causeway) are willow-lined strips crossing the water with humped
//   single-arch stone bridges for boats (the Broken Bridge is one of them); here one causeway crosses the
//   middle distance with three such bridges.
// - Three Pools Mirroring the Moon: three small stone lanterns standing in the lake, each a ball with five round
//   holes under a little roof and gourd finial; candles are lit in them and on the water so the moon seems
//   multiplied. Lotus beds, hand-rowed canopy boats, egrets, evening mist; the moon rises behind the pagoda.
// - Distances are compressed (pagoda 480 m away instead of ~1.5 km) and the lanterns are 3 m tall instead of 2 m
//   so that they read at letter size; heights of the hill (48 m) and pagoda are kept in real proportion.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { Lights, Mesh, Material, cylinder, mat, sphere } from '../kit/mesh.js';
import { curtainWall, glazedTile, marble, polyRoofRing, archBridge, metal } from '../kit/arch.js';
import { canopyBoatMesh, figure, flock, glowPoint, lantern, wake } from '../kit/cast.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.58, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
// x: west (right in the view), z: south (forward), y up; metres from the lake centre
const PAG = [40, 480];
// the Su Causeway's centre line (it runs north-south on the west side, right in this view): from behind the boat
// past it on the right, then bending away to the south shore right of the hill, so it frames the view without
// standing between the pagoda and its reflection; bridges at shares of each stretch
const CW: [number[], number[], number[]][] = [[[95, -900], [75, 70], [0.5]], [[75, 70], [150, 420], [0.35, 0.75]]];
const shoreS = (x: number) => 390 + 35 * Math.sin(x / 170 + 1) + 20 * Math.sin(x / 61);

const NIGHT = { ...MOODS.night, key: [0.36, 0.42, 0.6], amb: [0.07, 0.08, 0.13], horizon: [0.05, 0.06, 0.11], exposure: 1.35, fog: [0.06, 0.07, 0.12] };
const INK = { ...MOODS.mist, fogDensity: 0.0022, zenith: [0.04, 0.045, 0.05], horizon: [0.14, 0.15, 0.15], lights: 0.25, exposure: 1.05 };

const fr = (x: number) => x - Math.floor(x);

class WestLake implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: MOODS.golden },
    { at: 0.13, mood: MOODS.sunset },
    { at: 0.26, mood: MOODS.dusk },
    { at: 0.38, mood: { ...MOODS.blue, key: [0.34, 0.4, 0.6], exposure: 1.25 } },
    { at: 0.5, mood: NIGHT },
    { at: 0.74, mood: NIGHT },
    { at: 0.82, mood: { ...MOODS.dawn, fogDensity: 0.0018 } },
    { at: 0.9, mood: INK },
  ], L, 62, 346, 15);
  private sky: Sky;
  private hf: Heightfield;
  private water = new Water({ level: 0, body: [0.05, 0.09, 0.09], ripple: 0.35, scale: 8, streak: 0.45, reflect: 0.92, glitter: 0.35 });
  private flora = new Flora();
  private lotus = new Flora();
  private pagoda = new Mesh();
  private bridges = new Mesh();
  private pools = new Mesh();
  private city = new Mesh();
  private boat = canopyBoatMesh(7);
  private rings = makeRings(48);
  private lights = new Lights(40);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private poolPos = [[-14, 122], [6, 140], [24, 124]];
  private shoreLamps: number[][] = [];
  private aimX: number; private fwd: number;
  private wide: boolean;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 26, minHFov: 44, minVFov: 24 });
    this.wide = this.cam.cyl;
    this.aimX = byAspect(this.cam.aspect, 0, 10);
    // portrait: glide much closer so the pagoda fills the narrow width
    this.fwd = byAspect(this.cam.aspect, 200, 0);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 700, cover: 0.4, drift: 1, gain: 0.7 }, { alt: 420, scale: 260, cover: 0.25, drift: 2, gain: 0.45 }], moonSize: 1.9 });
    const r = rng(o.seed * 17 + 3);

    // ---- terrain: the lake, Sunset Hill, the southern and western hills, the causeway, the flat city shore
    const hf = new Heightfield(512, 6, -1536, -900);
    this.hf = hf;
    hf.each((x, z) => {
      let h = -4;
      // south shore and the hills behind it
      const s = z - shoreS(x);
      if (s > 0) {
        const ramp = smooth(260, 700, s);
        h = 1.5 + Math.min(6, s * 0.03) + ramp * (30 + 160 * fbm(x / 420 + 3, z / 420)) * (0.55 + 0.45 * smooth(-400, 900, x));
      }
      // the western hills (right), the low city shore (left), the north shore behind
      const w = x - (640 + 70 * Math.sin(z / 230));
      if (w > 0) h = Math.max(h, 1.5 + smooth(0, 300, w) * (60 + 170 * fbm(x / 380, z / 380 + 7)));
      const e = -(x + 620 + 60 * Math.sin(z / 190));
      if (e > 0) h = Math.max(h, 2 + Math.min(3, e * 0.02));
      if (z < -380) h = Math.max(h, 1.5 + smooth(-380, -700, z) * 60 * fbm(x / 300, z / 300 + 2));
      // the causeway: a low strip 18 m wide with gaps under the bridges
      for (const [A, Bp, bridgesAt] of CW) {
        const cdx = Bp[0] - A[0], cdz = Bp[1] - A[1], cl = Math.hypot(cdx, cdz);
        const q = ((x - A[0]) * cdx + (z - A[1]) * cdz) / (cl * cl);
        if (q < -12 / cl || q > 1 + 12 / cl) continue;
        const d = Math.abs((x - A[0]) * cdz - (z - A[1]) * cdx) / cl;
        let gap = false;
        for (const b of bridgesAt) if (Math.abs(q - b) * cl < 9) gap = true;
        if (d < 10 && !gap) h = Math.max(h, 1.4 - Math.max(0, d - 7) * 0.8);
      }
      return h;
    });
    // Sunset Hill under the pagoda: a wooded dome
    hf.stamp(PAG[0], PAG[1] + 25, 165, (qq) => 2 + 40 * Math.pow(Math.max(0, 1 - qq * qq), 1.5));
    hf.paint([
      { ...TERRAIN_MATS.forest, albedo: [0.1, 0.22, 0.14] },
      { ...TERRAIN_MATS.grass, albedo: [0.2, 0.32, 0.16] },
      { ...TERRAIN_MATS.forest, albedo: [0.14, 0.26, 0.15] },
      { ...TERRAIN_MATS.earth, albedo: [0.32, 0.3, 0.26] },
    ], (x, z, h, slope) => (h < 2.2 ? (Math.abs(z - 200) < 120 ? 3 : 1) : ihash(Math.floor(x / 50), Math.floor(z / 50)) < 0.45 ? 2 : 0), 0.3);
    void ((x: number) => x)(r());

    // ---- willows (and some broadleaf) along both edges of the causeway; trees along the south shore
    for (const [A, Bp, bridgesAt] of CW) for (let d = 0, cdx = Bp[0] - A[0], cdz = Bp[1] - A[1], cl = Math.hypot(cdx, cdz); d < cl; d += 15) {
      const q = d / cl;
      let gap = false;
      for (const b of bridgesAt) if (Math.abs(q - b) * cl < 16) gap = true;
      if (gap) continue;
      for (const side of [-1, 1]) {
        const off = side * (6 + r() * 2);
        const x = A[0] + cdx * q - (cdz / cl) * off, z = A[1] + cdz * q + (cdx / cl) * off;
        const kind = r() < 0.6 ? 'willow' : 'broadleaf';
        this.flora.add(kind, x, 1.3, z, kind === 'willow' ? 8 + r() * 3 : 6 + r() * 3, kind === 'willow' ? -side * 0.6 : 0, Math.floor(r() * 1000));
      }
    }
    for (let x = -600; x < 640; x += 14 + r() * 10) {
      const z = shoreS(x) + 6 + r() * 10;
      if (Math.hypot(x - PAG[0], z - PAG[1]) < 150) continue;
      this.flora.add(r() < 0.5 ? 'willow' : 'broadleaf', x, hf.height(x, z), z, 9 + r() * 5, 0, Math.floor(r() * 1000));
      if (r() < 0.6) this.shoreLamps.push([x + 5, 3.2, z - 4]);
    }
    // lamps along the switchback path up Sunset Hill to the pagoda (they trace the hill at night)
    for (let k = 0; k < 26; k++) {
      const q = k / 25;
      const z = shoreS(PAG[0]) + 8 + (PAG[1] - 30 - shoreS(PAG[0]) - 8) * q;
      const x = PAG[0] + 70 * (1 - q * 0.6) * Math.sin(q * TAU * 2.2);
      this.shoreLamps.push([x, hf.height(x, z) + 1.6, z]);
    }
    this.flora.colors = { leaf: [0.2, 0.4, 0.2], leaf2: [0.26, 0.38, 0.2], trunk: [0.26, 0.22, 0.16], flower: [1, 0.55, 0.65] };
    // lotus beds near the boat (pads on the water, some pink flowers)
    for (const [cx, cz, rx, rz, n] of [[-85, 115, 35, 22, 80], [-40, 90, 22, 14, 45], [40, 320, 60, 25, 60]]) {
      for (let k = 0; k < n; k++) {
        const a = r() * TAU, rr = Math.sqrt(r());
        this.lotus.add('lotus', cx + Math.cos(a) * rx * rr, 0, cz + Math.sin(a) * rz * rr, 1.5 + r() * 1.1, 0, Math.floor(r() * 3000));
      }
    }
    this.lotus.colors = { leaf: [0.16, 0.36, 0.2], leaf2: [0.3, 0.48, 0.24], trunk: [0.2, 0.2, 0.1], flower: [1, 0.5, 0.62] };
    this.lotus.windK = 0.4;

    // ---- Leifeng Pagoda
    this.buildPagoda(hf.height(PAG[0], PAG[1]));
    // ---- the causeway bridges: humped single-arch stone bridges
    const B = this.bridges;
    B.tag = 5; B.loop = L; B.shimmer = 14;
    const stone = mat([0.6, 0.58, 0.52], RAMP.stone, { wash: 0.12, dither: 1, shade: (f) => { if (fr(f.v / 0.5) < 0.14 && f.cpm * 0.5 > 1) f.glyph = GL.under; } });
    const rail = mat([0.66, 0.64, 0.58], RAMP.marble, { twoSided: true, wash: 0.1, shade: (f) => { f.glyph = fr(f.u / 1.6) < 0.2 ? GL.pipe : f.v > 0.7 ? GL.dash : GL.dot; } });
    for (const [A, Bp, bridgesAt] of CW) for (const b of bridgesAt) {
      const cdx = Bp[0] - A[0], cdz = Bp[1] - A[1];
      const main = b === 0.35;
      const span = main ? 30 : 18;
      const cx = A[0] + cdx * b, cz = A[1] + cdz * b;
      // the kit bridge runs along x: build at the origin and rotate copies into the causeway's direction
      const m = new Mesh(); m.tag = 5; m.loop = L; m.shimmer = 14;
      archBridge(m, -span / 2 - 6, span / 2 + 6, 0, 0.6, 7, main ? 8 : 4.5, 1, stone, rail);
      this.bridgeCopies.push([m, cx, cz, -Math.atan2(cdz, cdx), span + 12, main ? 8 : 4.5]);
    }
    void B;
    // ---- Three Pools Mirroring the Moon: three stone lanterns with five round windows each
    this.buildPools();
    // ---- the city on the east shore (wide screens): low dark blocks with lit windows
    const C = this.city;
    C.tag = 7; C.loop = L; C.shimmer = 12; C.wave = [0.25, 3, 260, L];
    const cwall = curtainWall([0.12, 0.13, 0.15], 3.4, 3, 0.35, [1, 0.8, 0.55]);
    for (let k = 0; k < 70; k++) {
      const x = -720 - r() * 700, z = -300 + r() * 1300;
      const h = 8 + Math.pow(r(), 2) * 70;
      C.box(x, 0, z, 18 + r() * 30, h, 18 + r() * 30, cwall, r() * 0.5, cwall);
    }
    // the camera: a slow elliptic glide on the water, rising and sinking a little, always facing the pagoda
    const P: number[][] = [];
    for (let k = 0; k < 8; k++) {
      const a = (TAU * k) / 8;
      P.push([-10 + 45 * Math.sin(a), 8 + 3 * Math.sin(2 * a + 0.6), 60 + 26 * Math.cos(a)]);
    }
    this.path = new LoopPath(P);
  }
  private bridgeCopies: [Mesh, number, number, number, number, number][] = [];

  private buildPagoda(y0: number) {
    const m = this.pagoda;
    m.tag = 4; m.loop = L; m.shimmer = 20; m.wave = [0.18, 4, 40, L];
    const [cx, cz] = PAG;
    // floodlit gold at night: emissive warmth that follows the lights share
    const gold = [1, 0.72, 0.3];
    const flood = (f: { lights: number; oR: number; oG: number; oB: number; wash: number }, k: number) => {
      const e = f.lights * k;
      if (e <= 0.01) return;
      f.oR = Math.min(1, f.oR + gold[0] * e); f.oG = Math.min(1, f.oG + gold[1] * e); f.oB = Math.min(1, f.oB + gold[2] * e);
      f.wash = Math.max(f.wash, 0.25 * e);
    };
    const roofBase = glazedTile([0.5, 0.33, 0.2], 0.6);
    const roof: Material = {
      ...roofBase, gloss: 0.6, twoSided: true, // seen from the boat, the eaves show their undersides
      shade: (f, cv) => {
        roofBase.shade!(f, cv);
        flood(f, 0.32);
        // the eave edge traced with lights at night: a bright line that sparkles along the edge
        if (f.v < 2.4 && f.lights > 0.15) {
          const tw = 0.75 + 0.25 * Math.sin((TAU * 9 * f.tt) / L + f.u * 1.7 + f.y);
          const k = f.lights * tw;
          f.glyph = fr(f.u / 1.2) < 0.5 ? GL.eq : GL.dash;
          f.oR = Math.min(1, 0.4 + 0.7 * k); f.oG = Math.min(1, 0.28 + 0.55 * k); f.oB = Math.min(1, 0.1 + 0.22 * k); f.wash = 0.5 * k;
        }
      },
    };
    const body: Material = mat([0.55, 0.16, 0.08], RAMP.timber, {
      wash: 0.16,
      shade: (f) => {
        // red columns at the corners and bay posts, lattice between; at night the lattice glows warm
        const a = fr(f.u / 2.4);
        if (a < 0.18) f.glyph = f.vGlyph;
        else if (f.cpm * 0.6 > 1.4 && (fr(f.u / 0.6) < 0.2 || fr(f.v / 0.6) < 0.2)) f.glyph = GL.plus;
        else if (f.lights > 0.2 && f.v > 1 && f.v < 5.5) { f.glyph = GL.hash; f.oR = Math.min(1, f.oR + 0.9 * f.lights); f.oG = Math.min(1, f.oG + 0.55 * f.lights); f.oB = Math.min(1, f.oB + 0.18 * f.lights); f.wash = 0.45; return; }
        flood(f, 0.3);
      },
    });
    const podium = marble(0.8, 2.4, [0.62, 0.6, 0.55]);
    // the stepped stone podium (the protective cover over the ruins)
    cylinder(m, cx, cz, y0 - 4, y0 + 3.5, 24, 23, 8, podium, podium);
    cylinder(m, cx, cz, y0 + 3.5, y0 + 6, 19, 18.5, 8, podium, podium);
    let y = y0 + 6, rr = 14;
    const storeyH = [9.5, 8, 7.6, 7.2, 6.8];
    for (let i = 0; i < 5; i++) {
      const h = storeyH[i];
      cylinder(m, cx, cz, y, y + h, rr, rr * 0.98, 8, body, null);
      // a balcony band of brackets, then the wide copper eave ring
      polyRoofRing(m, cx, cz, rr * 1.85, rr * 0.95, y + h * 0.8, y + h * 1.04, 8, roof, rr * 0.22, 1.5);
      y += h * 1.1; rr *= 0.93;
    }
    // the top roof and the 16 m spire with its rings
    polyRoofRing(m, cx, cz, rr * 1.7, 0.02, y, y + rr * 1.1, 8, roof, rr * 0.2, 1.6);
    const fin = metal([0.85, 0.66, 0.3]);
    const finial: Material = { ...fin, emit: [0.05, 0.04, 0.01], shade: (f) => flood(f, 0.5) };
    const ty = y + rr * 0.9;
    cylinder(m, cx, cz, ty, ty + 16, 0.9, 0.15, 6, finial, null);
    for (let k = 0; k < 5; k++) cylinder(m, cx, cz, ty + 3 + k * 1.8, ty + 3.5 + k * 1.8, 1.6 - k * 0.15, 1.6 - k * 0.15, 6, finial, finial);
    this.pagTop = ty + 16;
    this.pagY0 = y0;
  }
  private pagTop = 0; private pagY0 = 0;

  private buildPools() {
    const m = this.pools;
    m.tag = 8; m.loop = L; m.shimmer = 16;
    const stone = mat([0.58, 0.57, 0.53], RAMP.stone, { wash: 0.1, dither: 1 });
    for (const [x, z] of this.poolPos) {
      const cy = 2.9, R = 1.3;
      const ball: Material = mat([0.6, 0.59, 0.55], RAMP.marble, {
        wash: 0.12, dither: 1.2,
        shade: (f) => {
          // five round windows around the ball: dark by day, candle-lit at night
          const a = Math.atan2(f.x - x, f.z - z), dy = (f.y - cy) / R;
          const sec = fr((a / TAU) * 5 + 0.5) - 0.5;
          const q = Math.hypot(sec * 3.2, dy * 1.8);
          if (q < 0.62) {
            const on = f.lights * (0.8 + 0.2 * Math.sin((TAU * 17 * f.tt) / L + x));
            if (on > 0.1) { f.glyph = q < 0.35 ? GL.O : GL.o; f.oR = Math.min(1, 0.3 + 1.1 * on); f.oG = Math.min(1, 0.18 + 0.75 * on); f.oB = Math.min(1, 0.05 + 0.3 * on); f.wash = 0.6; }
            else { f.glyph = q < 0.4 ? GL.O : GL.o; f.oR *= 0.35; f.oG *= 0.35; f.oB *= 0.35; }
          }
        },
      });
      cylinder(m, x, z, -0.5, 1.6, 0.45, 0.4, 6, stone, null);
      cylinder(m, x, z, 1.5, 1.75, 0.9, 0.9, 6, stone, stone);
      sphere(m, x, cy, z, R, 10, ball);
      // the little roof and the gourd finial
      cylinder(m, x, z, cy + R * 0.85, cy + R * 0.85 + 0.22, 1.1, 1.1, 6, stone, null);
      cylinder(m, x, z, cy + R * 1.0, cy + R * 1.0 + 0.7, 1.25, 0.15, 6, stone, null);
      sphere(m, x, cy + R + 0.95, z, 0.3, 6, stone);
      sphere(m, x, cy + R + 1.4, z, 0.2, 6, stone);
    }
  }

  /** A canopy boat on its own slow ellipse on the lake. */
  private boatAt(tt: number, k: number, out: number[]) {
    const a = TAU * (tt / L) * (k === 1 ? -1 : 1) + k * 2.1;
    const cxz = [[-30, 250], [-60, 190], [-80, 330]][k], R = [[85, 45], [60, 30], [120, 40]][k];
    out[0] = cxz[0] + R[0] * Math.cos(a); out[1] = cxz[1] + R[1] * Math.sin(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ph = tt / L;
    cam.lookAt(this.p[0] * (1 - this.fwd / 400), this.p[1], this.p[2] + this.fwd, PAG[0] + this.aimX + 70 * (1 - this.fwd / 300) * sway(tt, L, 1, 3), 30 + 6 * sway(tt, L, 2, 3, 1), PAG[1]);
    const night = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    // floodlights at the foot of the pagoda
    for (let k = 0; k < 4; k++) {
      const a = (TAU * k) / 4 + 0.4;
      this.lights.add(PAG[0] + Math.sin(a) * 30, this.pagY0 + 2, PAG[1] + Math.cos(a) * 30 - 6, 1.6 * night, 1.1 * night, 0.45 * night, 70);
    }
    // the candles in the Three Pools lanterns light their own stone
    for (const [x, z] of this.poolPos) this.lights.add(x, 2.9, z, 0.9 * night, 0.55 * night, 0.2 * night, 4);
    const tmp = this.tmp;
    // boats with a rower at the stern and a lantern at the bow
    for (let k = 0; k < 3; k++) {
      this.boatAt(tt, k, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boatAt(tt + 0.6, k, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      const bob = 0.05 * Math.sin((TAU * 19 * tt) / L + k);
      this.boat.draw(cv, cam, s, tt, this.lights, bx, bob, bz, yaw, 3 + k);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      figure(cv, cam, s, bx - sy * 3, 0.5 + bob, bz - cy * 3, 1.6, [0.3, 0.27, 0.24], fract((tt * 23) / L + k * 0.3), true, 3.2);
      lantern(cv, cam, s, this.lights, bx + sy * 3.2, 1.6 + bob, bz + cy * 3.2, 0.42, night, [1, 0.32, 0.12], 0.04 * Math.sin((TAU * 7 * tt) / L + k), 20 + k);
      wake(this.rings, (u, out) => this.boatAt(u, k, out), tt, 6, 2, 0.6);
    }
    // floating candle lanterns drifting out from the Three Pools at night (the memorable moment: the moon
    // multiplied on the water), each on a slow closed drift
    if (night > 0.05) {
      const on = night * clamp01((ph - 0.3) * 6) * clamp01((0.97 - ph) * 12); // fades out before the seam
      for (let k = 0; k < 18; k++) {
        const a = TAU * ph + ihash(k, 5) * TAU, rr = 14 + 40 * ihash(k, 6);
        const x = 6 + Math.cos(a) * rr * 1.4, z = 134 + Math.sin(a) * rr * 0.5;
        const fl = 0.75 + 0.25 * Math.sin((TAU * (11 + (k % 5)) * tt) / L + k);
        glowPoint(cv, cam, x, 0.25, z, GL.o, on * fl, 0.6 * on * fl, 0.22 * on * fl, 0.6, 0.6);
        if (k % 4 === 0) addRing(this.rings, x, z, fract(tt / 3 + ihash(k, 2)) * 3, 0.25 * on);
      }
    }
    // shore lamps along the south shore
    for (let k = 0; k < this.shoreLamps.length; k++) {
      const q = this.shoreLamps[k];
      const on = night * (0.75 + 0.25 * Math.sin((TAU * (5 + (k % 4)) * tt) / L + k));
      if (on > 0.05) glowPoint(cv, cam, q[0], q[1], q[2], GL.o, on, 0.75 * on, 0.4 * on, 2.2, 0.5);
    }
    this.pagoda.draw(cv, cam, s, tt, this.lights);
    for (const [m, bx, bz, yaw, span, rise] of this.bridgeCopies) {
      m.draw(cv, cam, s, tt, this.lights, bx, 0, bz, yaw);
      // at night the arch is traced with small lamps on both faces (with the reflection it closes into a ring)
      if (night > 0.05) {
        const c = Math.cos(yaw), sn = Math.sin(yaw);
        for (let k = 1; k < 18; k++) {
          const f = k / 18, lx = -span / 2 + span * f, ly = 0.5 + rise * 0.83 * Math.sin(Math.PI * f);
          for (let side = -1; side <= 1; side += 2) {
            const lz = 3.7 * side;
            const on = night * (0.7 + 0.3 * Math.sin((TAU * 6 * tt) / L - k * 0.7));
            glowPoint(cv, cam, bx + lx * c + lz * sn, ly, bz - lx * sn + lz * c, GL.dot, on, 0.82 * on, 0.55 * on, 0.4, 0.4);
          }
        }
      }
    }
    this.pools.draw(cv, cam, s, tt, this.lights);
    if (this.wide) this.city.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 1400, 1);
    this.lotus.draw(cv, cam, s, tt, L, 260, 0.9);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 3200, grow: 0.016, wave: [0.22, 3, 300, L], tt, tag: 2 });
    const fogO = { density: 0.62, mist: 0.85, mistLo: 2, mistHi: 30, mistScale: 120, mistDrift: 1, height: 260, thin: 1.3 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // egrets crossing the lake at golden hour and dusk; bats-like silhouettes stay off
    const fa = TAU * 2 * ph;
    // (the kit flock's bob is not periodic, so the egrets fly only from golden hour into the dusk and fade in
    // and out, away from the seam)
    const fk = clamp01((ph - 0.02) * 20) * clamp01((0.55 - ph) * 20);
    if (fk > 0.05) {
      const bc = [0.85 * fk, 0.82 * fk, 0.75 * fk];
      flock(cv, cam, tt, L, this.wide ? 12 : 7, 60 + 220 * Math.sin(fa * 0.5), 42 + 10 * Math.sin(fa), 260 + 80 * Math.cos(fa * 0.5), 20, bc, 4);
    }
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.25 + 0.05, s.rim[1] * 0.22 + 0.05, s.rim[2] * 0.2 + 0.06], 1, 1.3, 4, [6, 3, 2]);
    void this.pagTop;
  }
}

export const scene: SceneDef = { id: 'china-west-lake', name: 'West Lake', create: (o: SceneOptions) => new WestLake(o) };
