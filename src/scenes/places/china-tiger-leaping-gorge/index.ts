// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Tiger Leaping Gorge, Yunnan; facts from Wikipedia "Tiger Leaping Gorge",
// "Jade Dragon Snow Mountain", "Haba Snow Mountain" and trekking write-ups):
// - One of the deepest river canyons: about 3,790 m from the Jinsha (upper Yangtze) to the summits, 15 km long,
//   with walls about 2,000 m high; the river narrows to about 25 m at the Tiger Leaping Stone, a boulder in mid
//   stream where the tiger of the legend leapt across, wrapped in roaring white water.
// - Jade Dragon Snow Mountain (5,596 m) on the right bank, a serrated crest of 13 peaks with snow and glaciers;
//   Haba Snow Mountain (5,396 m) on the left bank. The high trail (22 km) runs along the Haba side on a shoulder
//   hundreds of metres above the river, past terraced fields and a few guesthouses.
// - The river is turbid, sandy olive-brown (Jinsha means "golden sands"), white in the rapids; the gorge floor
//   lies in deep shadow while the snow is lit; eagles circle below the trail; cloud caps the summits.
// - View: from the high trail looking upstream, so Jade Dragon stands across the gorge on the left and Haba above
//   on the right (as in photos from the trail). Camera: a slow descent from the trail towards the Tiger Leaping
//   Stone and back up, on a closed path. Light: crisp day, sunset alpenglow on the snow while the shadow climbs
//   the walls, a moonlit night (snow and white water stay readable), then dawn.
// - Scale is compressed horizontally (summits about 3 km from the river instead of 5-8 km) so both massifs fit.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water } from '../kit/water.js';
import { Mesh, Lights, mat } from '../kit/mesh.js';
import { blob, figure, flock } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, noiseP, smooth } from '../kit/core.js';
import { terrainTexture } from '../kit/china-three-gorges-texture.js';
import { HorizonMap, terrainShadow } from '../kit/china-tiger-leaping-gorge-shadow.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.58, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
/** The field repeats every P metres; every function of z is periodic in P. */
const P = 8192;
const K = TAU / P;
const riverX = (z: number) => 120 * Math.sin(K * z) + 60 * Math.sin(2 * K * z + 1) + 25 * Math.sin(5 * K * z + 2);
/** The Tiger Leaping Stone stands mid-stream at z = 0, where the river narrows. */
const ZR = 0;
const wrapZ = (dz: number) => dz - P * Math.round(dz / P);
const riverW = (z: number) => { const d = wrapZ(z - ZR); return 84 - 33 * Math.exp(-(d * d) / (2 * 160 * 160)); };
const pn = (z: number, y: number, s: number) => noiseP(z / s, y, P / s);
// the sun sets behind the Haba side (to the viewer's right), so its last light falls on the Jade Dragon face
const SUN_AZ = 75, MOON_AZ = 70, MOON_EL = 52;
const TRAIL_Y = 1020;

const DAY = { ...MOODS.day, fogDensity: 0.00011, key: [1.25, 1.18, 1.05], amb: [0.3, 0.34, 0.42], horizon: [0.16, 0.22, 0.32], exposure: 0.9 };
const GOLD = { ...MOODS.golden, fogDensity: 0.00013 };
// alpenglow: a strong low red-gold key that, with the terrain shadows, lights only the snow
const SUNSET = { ...MOODS.sunset, sunElev: 12, fogDensity: 0.00014, key: [2.3, 1.0, 0.62], rim: [1.4, 0.6, 0.35] };
const DUSK = { ...MOODS.dusk, fogDensity: 0.00012 };
const NIGHT = { ...MOODS.night, key: [0.75, 0.82, 1.1], amb: [0.1, 0.11, 0.17], horizon: [0.06, 0.07, 0.13], fog: [0.06, 0.07, 0.11], fogDensity: 0.0001, exposure: 1.5 };
const DAWN = { ...MOODS.dawn, sunElev: 3, fogDensity: 0.00014 };

class TigerLeapingGorge implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  // (the moods are turned so the loop seam falls in the night while the camera is high and slow, and the low
  // pass over the rapids, at path phase 0.44, falls in daylight)
  private tod = new Timeline([
    { at: 0.12, mood: { ...MOODS.blue, key: [0.62, 0.7, 0.98], amb: [0.09, 0.1, 0.17], fogDensity: 0.00012, exposure: 1.4 } },
    { at: 0.2, mood: DAWN },
    { at: 0.32, mood: DAY },
    { at: 0.52, mood: GOLD },
    { at: 0.64, mood: SUNSET },
    { at: 0.76, mood: DUSK },
    { at: 0.86, mood: NIGHT },
  ], L, SUN_AZ, MOON_AZ, MOON_EL);
  private sky: Sky;
  private hf: Heightfield;
  private sunMap: HorizonMap;
  private moonMap: HorizonMap;
  private water = new Water({ level: 0, body: [0.16, 0.23, 0.18], ripple: 0.9, scale: 5, speed: 6, streak: 0.5, reflect: 0.45, reflectDown: 0.1, glitter: 0.32 });
  private lights = new Lights(16);
  private houses = new Mesh();
  private path: LoopPath;
  private trail: number[][] = [];
  private p = new Float64Array(6);
  private aimK: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 74, minHFov: 62, minVFov: 54 });
    this.aimK = byAspect(this.cam.aspect, 0.6, 1);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 3000, scale: 1600, cover: 0.38, drift: 1 }, { alt: 1800, scale: 700, cover: 0.25, drift: 2, gain: 0.5 }] });
    const hf = new Heightfield(512, 16, -4096, -4096);
    this.hf = hf;
    hf.each((x, z) => groundAt(x, z));
    hf.paint([
      { ...TERRAIN_MATS.snow, albedo: [0.92, 0.94, 0.98] },
      { ...TERRAIN_MATS.rock, albedo: [0.6, 0.56, 0.5], hatch: 0.5 },
      { ...TERRAIN_MATS.forest, albedo: [0.12, 0.24, 0.13] },
      { ...TERRAIN_MATS.grass, albedo: [0.42, 0.4, 0.22] },
    ], (x, z, h, slope) => {
      // the Jade Dragon face carries snow and ice lower than the Haba side
      const snow = (x < riverX(z) ? 2250 : 2700) + 260 * pn(z, x * 0.002 + 5, 128);
      // snow and ice above the line, broken only by the sheerest rock ribs
      if (h > snow && (slope < 0.9 || ihash(Math.floor(x / 24), Math.floor(z / 24)) < 0.5)) return 0;
      if (slope > 0.62 || h > snow - 120) return 1;
      if (h < 1700 && slope < 0.45) return ihash(Math.floor(x / 40), Math.floor(z / 40)) < 0.35 ? 3 : 2;
      return h < 2300 ? 2 : 3;
    }, 0.22);
    this.sunMap = new HorizonMap(hf, SUN_AZ, 4);
    this.moonMap = new HorizonMap(hf, MOON_AZ, 4);
    // the high trail: a ledge along the Haba side at a constant height
    for (let z = -3600; z <= 2400; z += 12) {
      let x = riverX(z) + riverW(z) / 2;
      for (let k = 0; k < 600 && hf.height(x, z) < TRAIL_Y; k++) x += 4;
      this.trail.push([x + 3, TRAIL_Y + 1.5, z]);
    }
    // guesthouses on the shoulder above the trail (lit windows at night)
    {
      const wall = mat([0.72, 0.66, 0.56], RAMP.plaster, {
        wash: 0.1,
        shade: (f) => {
          if (f.v > 1 && f.v < 2.4 && fract(f.u / 3) < 0.45 && f.lights > 0.2) { f.glyph = GL.hash; f.oR = 1; f.oG = 0.75; f.oB = 0.4; f.wash = 0.5; }
        },
      });
      const roof = mat([0.3, 0.28, 0.27], RAMP.tile, { wash: 0.05 });
      this.houses.tag = 5;
      for (const [dz, up, w] of [[-2300, 60, 16], [-2240, 70, 10], [-1150, 50, 14], [-1100, 62, 9], [300, 55, 14]]) {
        const tp = this.trailAt(dz);
        const x = tp[0] + up * 0.8, z = tp[2];
        const y = hf.height(x, z) - 1;
        this.houses.box(x, y, z, w, 5, w * 0.7, wall, 0.3, roof);
      }
    }
    // Descend from the high shoulder, bank toward the Stone, then recover the
    // wide view of both massifs. The new rock grain and local foam hold the scale.
    const tp = (dz: number, out: number, y: number) => [out, y, ZR + dz];
    this.path = new LoopPath([
      tp(-2400, 40, 1400), tp(-1900, 30, 1250), tp(-1400, 40, 1020), tp(-850, -25, 580), tp(-237, -19, 340),
      tp(-490, -22, 420), tp(-1100, -10, 760), tp(-1750, -25, 1120), tp(-2400, -25, 1360), tp(-2650, 0, 1440),
    ]);
  }

  private trailAt(z: number) {
    const k = Math.max(0, Math.min(this.trail.length - 1, Math.round((z + 3600) / 12)));
    return this.trail[k];
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const z = this.p[2], ey = this.p[1];
    const low = smooth(920, 455, ey);
    // From the inside shoulder the low pass crosses the river diagonally.
    // Looking straight down its axis made the bright rapids read as a fall.
    const riverTurn = smooth(510, 380, ey);
    const ez = z + 230 * riverTurn;
    const ex = riverX(z) + (riverW(z) / 2 + this.p[0]) * (1 - 0.38 * low) + 30 * riverTurn;
    const phase = tt / L - 0.665;
    const alpenglow = Math.max(Math.exp(-(phase * phase) / (2 * 0.07 * 0.07)), 0.55 * smooth(0.3, 0.8, s.night));
    const farX = riverX(z + 3600) - 800 + (riverX(z + 2400) - riverX(z + 3600) - 700) * alpenglow;
    const farY = 1550 - 450 * alpenglow, farZ = z + 3600 - 1200 * alpenglow;
    cam.lookAt(ex, ey, ez,
      farX + (riverX(ZR) - farX) * low + (118 - 84 * low) * sway(tt, L, 1, 3, 0.3),
      farY + (25 - farY) * low + (110 - 63 * low) * sway(tt, L, 2, 3, 1.1),
      farZ + (ZR + 76 - farZ) * low);
    this.lights.clear();
    const night = s.lights;

    // the Tiger Leaping Stone: a lumpy boulder in mid-stream
    const sx = riverX(ZR) + 2, sz = ZR;
    const rockC = [0.62, 0.58, 0.52];
    cv.curTag = 11;
    // (drawn about twice life size so it reads from the trail and the low pass)
    blob(cv, cam, s, sx, 21, sz, 36, rockC, RAMP.rock, 3, 0.62, 0.25, 1.8, 0.12);
    blob(cv, cam, s, sx - 10, 4, sz - 12, 11, rockC, RAMP.rock, 5, 0.7, 0.35, 1.4, 0.12);
    blob(cv, cam, s, sx + 9, 3.5, sz + 13, 9, rockC, RAMP.rock, 7, 0.7, 0.35, 1.4, 0.12);
    cv.curTag = 1;
    this.houses.draw(cv, cam, s, tt, this.lights);

    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 9000, grow: 0.02, wave: [0.24, 4, 840, L], tt, L, shimmer: 30, rimGain: 1.3 });
    const se = s.sun[1], me = s.moonDir[1];
    terrainShadow(cv, cam, this.sunMap, this.moonMap, se / Math.sqrt(Math.max(1e-4, 1 - se * se)), me / Math.sqrt(Math.max(1e-4, 1 - me * me)), s.night, 0.6);

    // the trail: a pale ledge with a few hikers
    const tc = [0.55 + 0.3 * (1 - s.night), 0.48 + 0.25 * (1 - s.night), 0.36 + 0.2 * (1 - s.night)];
    const kl = 0.35 + 0.65 * (s.key[0] * 0.5);
    for (let k = 0; k < this.trail.length; k += 1) {
      const p = this.trail[k];
      if (!cam.project(p[0], p[1], p[2])) continue;
      if (cam.sd > 2500) continue;
      cv.putF(cam.sx, cam.sy, cam.sd - 1.5, cam.ppm > 0.25 ? GL.under : GL.dot, tc[0] * kl, tc[1] * kl, tc[2] * kl);
    }
    for (let h = 0; h < 4; h++) {
      const z0 = -2400 + h * 520;
      const tp = this.trailAt(z0 + 60 * Math.sin((TAU * tt) / L + h * 1.7));
      const pose = (tt * (6 + h)) / L * 8;
      figure(cv, cam, s, tp[0], tp[1], tp[2], 1.7, h & 1 ? [0.75, 0.25, 0.15] : [0.25, 0.35, 0.6], pose, false);
    }

    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.35, mistLo: 3350, mistHi: 3950, mistScale: 400, mistDrift: 1, height: 2500, thin: 1.2, drop: 0.85 }, false);
    // KEEP: these faces use fractured rock grain without continuous horizontal bands.
    // The old oversized bedding interval striped an entire cliff like a building facade.
    terrainTexture(cv, cam, this.hf, { kinds: ['snow', 'rock', 'foliage', 'grass'], bed: false, joint: 60, smooth: 0.48, cut: 0.19 - 0.07 * s.night, gain: 1.6, shimmer: 30, tt, L });
    this.water.draw(cv, cam, s, tt, L);
    this.foam(cv, cam, s, tt);
    this.sky.draw(cv, cam, s, tt);
    // eagles circling in the gorge, below the trail
    const fa = (TAU * tt) / L;
    flock(cv, cam, tt, L, 4, riverX(ZR - 900) + 200 * Math.sin(fa), 700 + 80 * Math.sin(2 * fa), ZR - 900 + 200 * Math.cos(fa), 90, s.night > 0.5 ? [0.4, 0.42, 0.5] : [0.08, 0.07, 0.06], 7);
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.35, mistLo: 3350, mistHi: 3950, mistScale: 400, mistDrift: 1, height: 2500 });
    cv.outline([s.rim[0] * 0.25 + 0.05, s.rim[1] * 0.25 + 0.06, s.rim[2] * 0.25 + 0.08], 1, 1.3, 2, [3]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 3));
  }

  /** White water: foam streaks running downstream (towards -z), thick in the rapids around the Stone. */
  private foam(cv: Canvas, cam: Camera, s: { night: number; key: number[]; amb: number[] }, tt: number) {
    const { cols, rows } = cv;
    const Z = cv.z, TG = cv.tag;
    const CA = cam.colA, CB = cam.colB, RY = cam.rowY;
    // moonlit white water stays bright (it is the brightest thing in a night gorge)
    const brightK = Math.max(0.8 * s.night, 0.35 + 0.5 * (s.key[1] + s.amb[1]));
    const drift = (64 * 9 * tt) / L;
    for (let r = 0; r < rows; r++) {
      const Y = RY[r];
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (TG[i] !== 3) continue;
        const d = Z[i];
        const a = CA[c], b = CB[c];
        const x = cam.ex + (cam.rx * a + cam.ux * Y + cam.fx * b) * d, z = cam.ez + (cam.rz * a + cam.uz * Y + cam.fz * b) * d;
        const dz = wrapZ(z - ZR);
        // rapids: strong around the Stone, a few more reaches along the river
        const rap = 0.11 + 0.89 * Math.exp(-(dz * dz) / (2 * 180 * 180)) + 0.29 * clamp01(pn(z, 3.3, 512) * 2 - 1.1);
        // Two whitewater lanes bend around the stone, then merge downstream.
        const center = riverX(z);
        const across = (x - center) / (riverW(z) * 0.5);
        const shoulder = 0.47 * (1 - smooth(40, 170, Math.abs(dz)));
        const lane = (Math.abs(across) - shoulder) * 3.65;
        const along = dz / (dz < 0 ? 125 : 70);
        const collar = Math.exp(-lane * lane - along * along);
        const v = noiseP(z / 8 + drift, across * 2.2 + 7, 64) * 0.65 + noiseP(z / 3 + drift * 2, across * 5 + 2, 128) * 0.35;
        const f = (v - 0.64 + 0.41 * rap + 0.93 * collar) * 2.1 * (1 - 0.5 * Math.abs(across) ** 4);
        if (f <= 0.08) continue;
        const k = Math.min(1, f) * brightK;
        const g = f > 0.75 ? GL.star : f > 0.45 ? GL.tilde : f > 0.25 ? GL.eq : GL.dash;
        cv.set(i, g, 0.82 * k + 0.06, 0.85 * k + 0.06, 0.86 * k + 0.08);
        cv.washAdd(i, 0.4 * k, 0.42 * k, 0.45 * k);
      }
    }
    // spray over the Stone
    if (cam.project(riverX(ZR), 8, ZR)) cv.washGlow(cam.sx, cam.sy, Math.max(2, 12 * cam.ppm), 0.1 * brightK, 0.11 * brightK, 0.12 * brightK);
    for (let k = 0; k < 40; k++) {
      const q = fract((tt * (7 + (k % 4))) / L + ihash(k, 9));
      const ang = ihash(k, 2) * TAU, sp = 8 + 14 * ihash(k, 3);
      const x = riverX(ZR) + Math.cos(ang) * sp * q, z = ZR + Math.sin(ang) * sp * q - 6, y = 4 + 18 * q * (1 - q) * 2.5;
      if (!cam.project(x, y, z)) continue;
      const a = Math.sin(Math.PI * q) * brightK * 0.9;
      cv.putF(cam.sx, cam.sy, cam.sd - 0.5, q < 0.5 ? GL.dot : GL.tick, 0.85 * a, 0.88 * a, 0.9 * a);
    }
  }
}

/** Piecewise-linear profile through [distance, height] points. */
function prof(pts: number[][], e: number) {
  if (e <= pts[0][0]) return pts[0][1];
  for (let k = 1; k < pts.length; k++) if (e <= pts[k][0]) {
    const a = pts[k - 1], b = pts[k], u = (e - a[0]) / (b[0] - a[0]);
    return a[1] + (b[1] - a[1]) * u;
  }
  return pts[pts.length - 1][1];
}

/** Ground: a narrow V, sheer inner walls, the Haba shoulder with the trail, the two snow massifs (periodic in z). */
function groundAt(x: number, z: number) {
  const dx = x - riverX(z), w = riverW(z);
  const e = Math.abs(dx) - w / 2;
  if (e < 0) return -15;
  const jade = dx < 0;
  const sd = jade ? 0 : 1;
  const hi = 620 + 220 * pn(z, 2 + sd * 7, 256);
  let h: number;
  if (jade) {
    // Jade Dragon: a serrated crest of sharp peaks above a colossal wall
    const r1 = 1 - Math.abs(2 * pn(z, 11, 128) - 1), r2 = 1 - Math.abs(2 * pn(z, 13, 64) - 1);
    const Hc = 3150 + 520 * r1 * r1 + 260 * r2 * r2 * r2;
    h = prof([[0, 0], [220, hi], [850, 1450], [1500, 1850], [2050, 2550], [2550, Hc], [3400, 2700]], e + (pn(z, 17, 64) - 0.5) * 160);
  } else {
    // Haba: the shoulder (trail, fields) then the snow pyramid of the summit upstream
    const dzh = wrapZ(z - 4600);
    const Hh = 2700 + 1050 * Math.exp(-(dzh * dzh) / (2 * 1100 * 1100)) + 200 * pn(z, 23, 128);
    h = prof([[0, 0], [200, hi], [480, 960], [1150, 1180], [2100, 1950], [3000, Hh], [3700, 2600]], e + (pn(z, 19, 64) - 0.5) * 140);
  }
  // gullies and ribs down the walls
  const m = Math.sin(Math.PI * clamp01(e / 2900));
  const rib = 1 - Math.abs(2 * pn(z, 31 + sd * 3 + e / 900, 128) - 1);
  h += (rib - 0.55) * 300 * m;
  // inner walls: near-vertical, rough
  if (e < 260) h += (pn(z, 41 + sd, 32) - 0.5) * 60 * (e / 260);
  // far plateau independent of x (the field's x seam stays invisible)
  const ax = Math.abs(x);
  if (ax > 3600) h += (2500 + 200 * pn(z, 51, 512) - h) * clamp01((ax - 3600) / 400);
  return h;
}

export const scene = { id: 'china-tiger-leaping-gorge', name: 'Tiger Leaping Gorge', create: (o: SceneOptions) => new TigerLeapingGorge(o) } satisfies SceneDef;
