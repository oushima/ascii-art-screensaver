// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Lujiazui, Pudong, Shanghai, seen from the Bund across the Huangpu; facts from
// Wikipedia and CTBUH pages of each tower, positions from their coordinates relative to Chen Yi Square):
// - Oriental Pearl Tower, 468 m, about 0.9 km east of the Bund: three slanted legs and three vertical columns,
//   the lower sphere (50 m) at about 90 m, five small spheres along the columns, the upper sphere (45 m) at
//   about 270 m, the small space module (14 m) at 350 m and a spire; pink-magenta glass, lit magenta at night.
// - Jin Mao Tower, 420.5 m: a pagoda-like stack of tiers that shrink upwards, a stepped crown and spire, lit
//   warm silver-gold; Shanghai Tower, 632 m, just south of it: a rounded-triangle plan with a notch, tapering
//   and twisting 120 degrees to the top, cool white-blue; SWFC, 492 m, east of them: a square prism whose two
//   opposite corners are cut away until the roof is a single edge, with the trapezoid opening at the top.
// - The river is about 400 m wide; tourist boats with LED strips and trains of dark barges move on it, and the
//   facades run colour waves; red aircraft beacons blink on the tops; low cloud drifts across the tower tops.
// - Positions from the towers' Wikipedia coordinates relative to Chen Yi Square on the Bund (31.2394 N,
//   121.4904 E): Pearl 0.41 km east / 0.25 km north (bearing 32 deg left of due east, 0.48 km), Jin Mao 1.05 km
//   east / 0.24 km south (13 deg right), SWFC 1.18 / 0.30 (14 deg right, just behind Jin Mao), Shanghai Tower
//   1.01 / 0.43 (23 deg right, the rightmost). Sphere sizes, leg splay, filler towers and boats are by eye from
//   photos and recalled CTBUH figures (not fetched).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat, sphere, cylinder, extrude, tube, ledShow, windowGrid } from '../kit/mesh.js';
import { curtainWall, metal } from '../kit/arch.js';
import { Water, makeRings } from '../kit/water.js';
import { bargeMesh, beacon, cruiseMesh, lightTrail, wake } from '../kit/cast.js';
import { TAU, fract, ihash, loopTime, rng } from '../kit/core.js';

const L = 90;
const PAINT: PaintStyle = { near: 0.6, far: 0.55, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
// tower sites (x: south is +, z: east is +; metres from Chen Yi Square on the Bund)
const PEARL = [-252, 470], JINMAO = [242, 1110], SHT = [432, 1060], SWFC = [303, 1240];
const BANK = 400; // the Pudong bank

const NIGHT = { ...MOODS.night, horizon: [0.08, 0.05, 0.09], glow: [0.1, 0.05, 0.08], stars: 0.3, fogDensity: 0.0005, fog: [0.07, 0.05, 0.09] };

class Lujiazui implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([{ at: 0, mood: MOODS.blue }, { at: 0.22, mood: NIGHT }, { at: 0.86, mood: MOODS.blue }], L, 270, 120, 40);
  private sky: Sky;
  private towers = new Mesh();
  private city = new Mesh();
  private water = new Water({ level: 0, body: [0.02, 0.04, 0.07], ripple: 0.8, scale: 9, streak: 1, reflect: 0.9 });
  private boat = cruiseMesh(42, 9, [0.25, 0.25, 0.28]);
  private barge = bargeMesh(55, 10);
  private rings = makeRings(32);
  private lights = new Lights(24);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private beacons: number[][] = [];
  private road: number[][];
  private swayX: number; private aimX: number; private back: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 54, minHFov: 58, minVFov: 36 });
    // portrait: step back onto the Bund promenade so all four towers fit the narrow view
    this.swayX = byAspect(this.cam.aspect, 15, 55); this.aimX = byAspect(this.cam.aspect, -40, -60); this.back = this.cam.cyl ? -420 : byAspect(this.cam.aspect, -230, -70);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 700, scale: 600, cover: 0.35, drift: 1, gain: 0.6 }] });
    const T = this.towers;
    T.tag = 4;
    T.loop = L;
    T.shimmer = 18;
    T.wave = [0.2, 5, 200, L];
    // ---- Oriental Pearl Tower
    const [px, pz] = PEARL;
    const pink = ledShow(mat([0.72, 0.2, 0.5], RAMP.glass, { gloss: 0.8, wash: 0.25, emit: [0.25, 0.04, 0.16], shade: (f) => { if (f.cpm * 3 > 2 && fract(f.y / 3) < 0.2) f.glyph = f.uGlyph; } }), [[1, 0.25, 0.7], [0.9, 0.2, 1], [1, 0.45, 0.8]], 50, 2, 3, L, 1.1);
    const legM = ledShow(mat([0.55, 0.55, 0.6], RAMP.stone, { wash: 0.1, shade: (f) => { if (fract(f.u / 2) < 0.3) f.glyph = f.vGlyph; } }), [[0.6, 0.4, 1], [1, 0.3, 0.8], [0.4, 0.7, 1]], 360, 4, 2, L, 0.6);
    for (let k = 0; k < 3; k++) {
      const a = (TAU * k) / 3 + 0.3;
      // slanted legs from the ground to the lower sphere, vertical columns up to the space module
      tube(T, [px + Math.sin(a) * 42, 0, pz + Math.cos(a) * 42], [px + Math.sin(a) * 9, 95, pz + Math.cos(a) * 9], 4, 3.5, 6, legM);
      tube(T, [px + Math.sin(a + 1.05) * 7, 0, pz + Math.cos(a + 1.05) * 7], [px + Math.sin(a + 1.05) * 6, 350, pz + Math.cos(a + 1.05) * 6], 4.5, 3.5, 6, legM);
    }
    sphere(T, px, 93, pz, 25, 20, pink);
    for (const [y, r] of [[140, 7], [165, 6], [190, 6], [215, 6], [240, 6]]) sphere(T, px, y, pz, r, 10, pink);
    sphere(T, px, 272, pz, 22.5, 18, pink);
    cylinder(T, px, pz, 294, 336, 6, 5, 8, legM);
    sphere(T, px, 350, pz, 7.5, 10, pink);
    cylinder(T, px, pz, 357, 468, 3, 0.4, 6, metal([0.7, 0.7, 0.75]));
    this.beacons.push([px, 468, pz], [px, 380, pz]);
    // ---- Jin Mao: tiers shrinking upwards on an octagonal plan, a stepped crown and spire
    {
      const [jx, jz] = JINMAO;
      const gold = ledShow({ ...curtainWall([0.55, 0.48, 0.36], 4, 3.2, 0.6, [1, 0.85, 0.55]), emit: [0.3, 0.22, 0.09] }, [[1, 0.8, 0.4], [1, 0.92, 0.65]], 420, 1, 1, L, 0.6);
      const plan = (k: number, out: number[]) => { const a = (TAU * k) / 16 + TAU / 32; const r = k & 1 ? 25 : 27; out[0] = Math.sin(a) * r; out[1] = Math.cos(a) * r; };
      const ys: number[] = [0, 180];
      let y = 180, h = 26;
      while (y < 340) { ys.push(y + h, y + h); y += h; h *= 0.87; }
      const scale = (yy: number) => (yy <= 180 ? 1 : Math.pow(0.93, ys.filter((q) => q <= yy + 1e-3 && q > 180).length / 2));
      // the duplicated heights make the steps: the second of each pair uses the next scale
      const yy: number[] = [];
      for (let k = 0; k < ys.length; k++) yy.push(ys[k] + (k > 1 && ys[k] === ys[k - 1] ? 0.01 : 0));
      extrude(T, jx, jz, 16, plan, yy, scale, () => 0, gold);
      cylinder(T, jx, jz, y, y + 35, 10, 5, 8, gold);
      cylinder(T, jx, jz, y + 35, 420, 4, 0.5, 6, metal([0.85, 0.8, 0.6]));
      this.beacons.push([jx, 420, jz]);
    }
    // ---- Shanghai Tower: rounded triangle with a notch, tapering, twisting 120 degrees
    {
      const [sx, sz] = SHT;
      const blue = ledShow({ ...curtainWall([0.3, 0.36, 0.42], 4.5, 3.5, 0.5, [0.75, 0.85, 1]), emit: [0.1, 0.14, 0.2] }, [[0.6, 0.8, 1], [0.85, 0.95, 1], [0.45, 0.6, 1]], 632, 3, 4, L, 1);
      const plan = (k: number, out: number[]) => {
        const a = (TAU * k) / 36;
        let r = 37 * (1 + 0.1 * Math.cos(3 * a));
        if (Math.abs(((a + TAU) % TAU) - 0) < 0.14 || Math.abs(((a + TAU) % TAU) - TAU) < 0.14) r *= 0.86; // the notch
        out[0] = Math.sin(a) * r; out[1] = Math.cos(a) * r;
      };
      const ys: number[] = [];
      for (let k = 0; k <= 24; k++) ys.push((k / 24) * 610);
      extrude(T, sx, sz, 36, plan, ys, (y) => 1 - 0.45 * (y / 610), (y) => (y / 610) * (TAU / 3), blue);
      // crown: the outer skin rises past the roof as a slanted ring
      extrude(T, sx, sz, 36, plan, [610, 632], (y) => 0.55 - (y - 610) * 0.004, (y) => (y / 610) * (TAU / 3), blue);
      this.beacons.push([sx, 632, sz]);
    }
    // ---- SWFC: corners cut away until the roof is an edge, with the trapezoid opening
    {
      const [wx, wz] = SWFC;
      const H = 492, h0 = 41;
      const ap0 = 418, ap1 = 470;
      const glass = curtainWall([0.24, 0.3, 0.36], 4.2, 3, 0.4, [0.8, 0.88, 1]);
      const swfcM: Material = ledShow({
        ...glass,
        twoSided: true, emit: [0.07, 0.09, 0.13],
        shade: (f, cv) => {
          // the opening: cells inside the trapezoid near the top are cut out (sky shows through)
          if (f.y > ap0 && f.y < ap1) {
            const q = (f.y - ap0) / (ap1 - ap0);
            const half = 15 + 9 * q;
            if (Math.abs(f.x - wx) < half) { f.discard = true; return; }
          }
          glass.shade!(f, cv);
        },
      }, [[0.85, 0.9, 1], [0.6, 0.75, 1]], 492, 2, 3, L, 0.5);
      const levels = 14;
      const ring = (y: number) => {
        const c = Math.max(2.5, h0 * (1 - Math.pow(y / H, 1.1)));
        // (p along x: north-south edge at the top, q along z) -> six points, cut corners at q = +-h0
        const pts = [[h0, 0], [h0 - c, c], [-(h0 - c), c], [-h0, 0], [-(h0 - c), -c], [h0 - c, -c]];
        return pts.map(([p, q]) => [wx + p, y, wz + q]);
      };
      for (let l = 0; l < levels; l++) {
        const y0 = (l / levels) * H, y1 = ((l + 1) / levels) * H;
        const A = ring(y0), B = ring(y1);
        for (let k = 0; k < 6; k++) {
          const k1 = (k + 1) % 6;
          T.quad(A[k1], A[k], B[k], B[k1], swfcM);
        }
      }
      this.beacons.push([wx + 30, 492, wz], [wx - 30, 492, wz]);
    }
    // ---- the rest of the skyline: glass towers with lit offices, mid-rises along the river
    const C = this.city;
    C.tag = 5;
    C.loop = L;
    C.shimmer = 18;
    C.wave = [0.25, 4, 300, L];
    const r = rng(o.seed * 13 + 5);
    const sites: number[][] = [PEARL, JINMAO, SHT, SWFC];
    const wallMats = [curtainWall([0.1, 0.12, 0.15], 3.8, 3, 0.22, [0.8, 0.72, 0.55]), curtainWall([0.13, 0.13, 0.15], 3.6, 2.6, 0.16, [0.65, 0.72, 0.85]), curtainWall([0.12, 0.1, 0.1], 3.4, 3.2, 0.25, [0.85, 0.65, 0.45])];
    const crown = ledShow(mat([0.3, 0.3, 0.35], RAMP.glass), [[0.4, 0.8, 1], [1, 0.4, 0.6], [0.6, 1, 0.6]], 40, 1, 2, L, 1);
    for (let k = 0; k < 400 && sites.length < 90; k++) {
      const x = -1300 + r() * 2900, z = BANK + 80 + Math.pow(r(), 0.9) * 2200;
      const w = 26 + r() * 34, d = 26 + r() * 30;
      if (sites.some((q) => Math.hypot(q[0] - x, q[1] - z) < 95)) continue;
      if (Math.hypot(x - PEARL[0], z - PEARL[1]) < 160) continue; // the Pearl stands in open parkland by the river
      const nearRiver = z < BANK + 350;
      // the three supertalls stand far above everything else (the rest are 60-250 m)
      const h = (nearRiver ? 25 : 60) + r() * (z > 1100 ? 170 : nearRiver ? 35 : 110);
      const m = wallMats[Math.floor(r() * 3)];
      const yaw = (r() - 0.5) * 0.6;
      C.box(x, 0, z, w, h, d, m, yaw, m);
      if (r() < 0.5) C.box(x, h, z, w * 0.7, h * 0.12, d * 0.7, m, yaw, crown);
      else if (r() < 0.4) this.beacons.push([x, h + 2, z]);
      sites.push([x, z]);
    }
    // the riverside avenue on the Pudong bank (cars at night) and the low bank buildings
    this.road = [[-1400, 1, BANK + 25], [1600, 1, BANK + 25], [1600, 1, BANK + 32], [-1400, 1, BANK + 32]];
    C.box(150, 0, BANK + 15, 3200, 4, 30, mat([0.18, 0.18, 0.2], RAMP.stone, { shade: (f) => { if (f.lights > 0.3 && fract(f.u / 23) < 0.04 && f.v > 2.5) { f.glyph = GL.dot; f.oR = 0.8; f.oG = 0.7; f.oB = 0.45; } } }));
    // the camera: a slow low loop over the river, looking up at the towers
    this.path = new LoopPath([[-120, 9, 40], [10, 14, 110], [110, 11, 80], [0, 7, 15]]);
  }

  private boatAt(tt: number, k: number, out: number[]) {
    const ph = fract(tt / L + k * 0.37), a = TAU * ph;
    out[0] = -100 + 1500 * Math.sin(a) * (k & 1 ? -1 : 1); out[1] = 210 + (k & 1 ? 70 : -60) + 30 * Math.cos(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    cam.lookAt(this.p[0], this.p[1] + (this.back < -50 ? 8 : 0), this.p[2] + this.back, this.aimX + this.swayX * sway(tt, L, 2, 3), 205 + 40 * sway(tt, L, 1, 3, 1), 950);
    this.lights.clear();
    // uplights at the foot of the Pearl
    const n = s.lights;
    this.lights.add(PEARL[0], 20, PEARL[1] - 60, 1.4 * n, 0.4 * n, 1.2 * n, 160);
    this.lights.add(JINMAO[0], 30, JINMAO[1] - 80, 1.0 * n, 0.8 * n, 0.5 * n, 200);
    this.rings.n = 0;
    // boats: two cruise boats with light strips and a barge train
    const tmp = this.tmp;
    for (let k = 0; k < 3; k++) {
      this.boatAt(tt, k, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boatAt(tt + 0.4, k, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      if (k < 2) this.boat.draw(cv, cam, s, tt, this.lights, bx, 0, bz, yaw, 3 + k, 1);
      else for (let b = 0; b < 3; b++) this.barge.draw(cv, cam, s, tt, null as never, bx - Math.sin(yaw) * b * 62, 0, bz - Math.cos(yaw) * b * 62, yaw, 9 + b);
      wake(this.rings, (u, out) => this.boatAt(u, k, out), tt, 4, 3, 0.9);
    }
    this.city.draw(cv, cam, s, tt, this.lights);
    this.towers.draw(cv, cam, s, tt, this.lights);
    lightTrail(cv, cam, tt, L, this.road, cv.cols > 300 ? 60 : 36, 3, [1, 0.95, 0.8], [1, 0.2, 0.1], 3);
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.75, mistLo: 400, mistHi: 560, mistScale: 260, mistDrift: 1, height: 600 }, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    for (let k = 0; k < this.beacons.length; k++) { const b = this.beacons[k]; beacon(cv, cam, tt, L, b[0], b[1], b[2], 30 + (k % 3) * 5, ihash(k, 3)); }
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.75, mistLo: 400, mistHi: 560, mistScale: 260, mistDrift: 1, height: 600 });
    cv.outline([0.12, 0.12, 0.2], 1, 1.2, 4, [5]);
  }
}

export const scene: SceneDef = { id: 'china-lujiazui', name: 'Lujiazui', create: (o: SceneOptions) => new Lujiazui(o) };
void windowGrid;
