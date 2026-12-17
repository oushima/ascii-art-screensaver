// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Jiuzhaigou Valley, Sichuan; facts from Wikipedia "Jiuzhaigou", UNESCO
// "Jiuzhaigou Valley Scenic and Historic Interest Area" and park write-ups):
// - Lakes at 2,000-3,100 m held behind travertine (tufa) dams; the water is so clear that the pale calcareous bed
//   and ancient fallen tree trunks lying on it show through (Five Flower Lake); colour runs from green-yellow over
//   shallow travertine to turquoise and deep blue with depth.
// - Nuorilang Falls: about 20 m high and 320 m wide, a broad curtain falling over a travertine lip between shrubs
//   and trees that grow on the lip itself; Pearl Shoal Falls (28 m, 310 m wide) nearby.
// - Steep slopes of mixed forest: dark spruce and fir with larch, maple and birch that turn gold, orange and red
//   in autumn; bare grey limestone crags and snow peaks above (to about 4,700 m).
// - Life: falling water and spray, leaves drifting down and floating on the lakes, ripples, mist over the water,
//   birds; Tibetan prayer flags strung near the shore.
// - View: low over the lower lake, gliding along it towards the wide falls (a closed glide that never stops).
//   Light: bright morning (saturated blue-green with red and gold), golden afternoon, sunset, a moonlit blue night
//   (the falls and the pale bed still glow), dawn.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { flock, precip, stroke } from '../kit/cast.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, noise, rng, smooth } from '../kit/core.js';
import { terrainTexture } from '../kit/china-three-gorges-texture.js';
import { clearWater } from '../kit/china-jiuzhaigou-clearwater.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.58, far: 0.5, rays: 0.07, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
/** The lip of the falls (z at x), its height, and the two water levels. */
// drawn 32 m high (Nuorilang is about 20 m, Pearl Shoal 28 m) so the wide curtain is the focal point
const LIP_H = 32;
const zLip = (x: number) => 560 + 30 * (x / 170) * (x / 170) + 8 * Math.sin(x / 23);
const LOW = 0, HIGH = LIP_H + 0.6;
const lakeHW = (z: number) => 165 + 35 * Math.sin(z / 140 + 0.5) + 20 * Math.sin(z / 61);
const lakeCX = (z: number) => 30 * Math.sin(z / 260);
const FALL_HW = 175;
const levelAt = (x: number, z: number) => (z < zLip(x) ? LOW : HIGH);

const MORNING = { ...MOODS.morning, fogDensity: 0.0006, key: [1.2, 1.08, 0.9], amb: [0.2, 0.24, 0.3], exposure: 0.95 };
const DAY = { ...MOODS.day, fogDensity: 0.0005, amb: [0.2, 0.25, 0.32], exposure: 0.92 };
const NIGHT = { ...MOODS.night, key: [0.58, 0.65, 0.9], amb: [0.1, 0.12, 0.2], horizon: [0.05, 0.07, 0.13], fog: [0.06, 0.08, 0.12], fogDensity: 0.0006, exposure: 1.45 };

class Jiuzhaigou implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: MORNING },
    { at: 0.16, mood: DAY },
    { at: 0.32, mood: { ...MOODS.golden, key: [1.12, 1.08, 1.08], amb: [0.20, 0.23, 0.27], fogDensity: 0.0006 } },
    { at: 0.44, mood: { ...MOODS.sunset, key: [1.14, 0.96, 0.86], amb: [0.18, 0.22, 0.28] } },
    { at: 0.52, mood: MOODS.dusk },
    { at: 0.6, mood: NIGHT },
    { at: 0.82, mood: { ...MOODS.blue, exposure: 1.3 } },
    { at: 0.9, mood: { ...MOODS.dawn, fogDensity: 0.0009 } },
  ], L, 205, 160, 40);
  private sky: Sky;
  private hf: Heightfield;
  private firs = new Flora();
  private golds = new Flora();
  private reds = new Flora();
  private trunks: number[][] = [];
  private streams: number[][] = [];
  private flags: number[][] = [];
  private path: LoopPath;
  private p = new Float64Array(6);
  private aimX: number;
  private sc = [0, 0, 0];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 46, minHFov: 58, minVFov: 34 });
    this.aimX = byAspect(this.cam.aspect, 20, 70);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1200, scale: 800, cover: 0.42, drift: 1 }, { alt: 600, scale: 300, cover: 0.25, drift: 2, gain: 0.5 }] });
    const hf = new Heightfield(512, 4, -1024, -500);
    this.hf = hf;
    hf.each((x, z) => groundAt(x, z));
    // autumn forest in patches: spruce and fir (dark), larch and birch (gold), maple (red), with crags and snow
    hf.paint([
      { ...TERRAIN_MATS.forest, albedo: [0.08, 0.2, 0.12] },
      { ...TERRAIN_MATS.forest, albedo: [0.7, 0.5, 0.12] },
      { ...TERRAIN_MATS.forest, albedo: [0.62, 0.16, 0.07] },
      { ...TERRAIN_MATS.forest, albedo: [0.72, 0.34, 0.08] },
      { ...TERRAIN_MATS.rock, albedo: [0.55, 0.54, 0.52], hatch: 0.45 },
      { ...TERRAIN_MATS.snow, albedo: [0.92, 0.94, 0.98] },
      { ...TERRAIN_MATS.sand, albedo: [0.5, 0.5, 0.38] },
      { ...TERRAIN_MATS.grass, albedo: [0.55, 0.46, 0.2] },
    ], (x, z, h, slope) => {
      if (h < HIGH + 1.5 && Math.abs(x - lakeCX(z)) < lakeHW(z) + 40) return 6; // travertine bed and shallows
      if (h > (z > 1000 ? 240 : 520) + 60 * noise(x / 300, z / 300)) return slope > 0.92 ? 4 : 5;
      if (slope > 0.74 || h > 560 + 60 * noise(x / 200 + 3, z / 200)) return 4;
      const v = fbm(x / 70, z / 70), u = ihash(Math.floor(x / 14), Math.floor(z / 14));
      if (h < 6) return 7;
      if (v < 0.42) return 0;
      if (v < 0.52) return u < 0.5 ? 0 : 1;
      if (v < 0.62) return u < 0.6 ? 1 : 3;
      return u < 0.55 ? 2 : 3;
    }, 0.18);
    // the 'five flowers': the bed is patched with dark mosses and algae between the pale travertine
    for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
      const k = j * 512 + i;
      if (hf.mat[k] !== 6) continue;
      const x = -1024 + i * 4, z = -500 + j * 4;
      const v = fbm(x / 22 + 40, z / 22);
      hf.tint[k] = v > 0.55 ? 0.35 + 0.3 * (1 - v) : 1.15;
    }
    const r = rng(o.seed * 17 + 3);
    // trees: along the shores, on the slopes near the lake, and standing on the lip of the falls
    this.firs.colors = { leaf: [0.08, 0.22, 0.13], leaf2: [0.14, 0.3, 0.18], trunk: [0.25, 0.18, 0.12], flower: [0.2, 0.3, 0.2] };
    this.golds.colors = { leaf: [0.85, 0.6, 0.12], leaf2: [0.95, 0.78, 0.3], trunk: [0.55, 0.5, 0.45], flower: [1, 0.8, 0.3] };
    this.reds.colors = { leaf: [0.75, 0.18, 0.06], leaf2: [0.9, 0.4, 0.1], trunk: [0.3, 0.2, 0.15], flower: [1, 0.4, 0.2] };
    // mountain wind: a livelier sway keeps distant crowns from holding one letter while the glide turns
    this.firs.windK = 2.2; this.golds.windK = 2.6; this.reds.windK = 2.6;
    for (let k = 0; k < 520; k++) {
      const z = -420 + r() * 1100, side = r() < 0.5 ? -1 : 1;
      const x = lakeCX(z) + side * (lakeHW(z) + 4 + Math.pow(r(), 1.6) * 220);
      const h = hf.height(x, z);
      if (h < HIGH + 1 && z > zLip(x) - 10 && z < zLip(x) + 30) continue;
      if (h < 1.5) continue;
      const pick = r();
      const fl = pick < 0.45 ? this.firs : pick < 0.78 ? this.golds : this.reds;
      fl.add(pick < 0.45 ? 'pine' : 'broadleaf', x, h - 0.5, z, (pick < 0.45 ? 12 : 9) + r() * 8, 0, k);
    }
    for (let x = -FALL_HW; x <= FALL_HW; x += 7 + r() * 9) {
      if (r() < 0.35) continue;
      const z = zLip(x) + 2 + r() * 6;
      const fl = r() < 0.5 ? this.firs : r() < 0.6 ? this.golds : this.reds;
      fl.add(fl === this.firs ? 'pine' : 'broadleaf', x, LIP_H, z, 6 + r() * 6, 0, 900 + Math.round(x));
    }
    for (let k = 0; k < 140; k++) {
      const x = -FALL_HW + r() * FALL_HW * 2, z = zLip(x) + 20 + r() * 240;
      const fl = r() < 0.4 ? this.firs : r() < 0.65 ? this.golds : this.reds;
      fl.add(fl === this.firs ? 'pine' : 'broadleaf', x, hf.height(x, z), z, 8 + r() * 8, 0, 2000 + k);
    }
    // ancient trunks lying on the bed of the lower lake
    for (let k = 0; k < 400 && this.trunks.length < 110; k++) {
      const z = -60 + r() * 420, x = lakeCX(z) + (r() * 2 - 1) * lakeHW(z) * 0.8;
      const a = r() * TAU, len = 6 + r() * 12;
      const y0 = hf.height(x, z) + 0.35;
      if (y0 > -0.6 || y0 < -7.5) continue;
      const x1 = x + Math.cos(a) * len, z1 = z + Math.sin(a) * len;
      const y1 = Math.min(-0.6, hf.height(x1, z1) + 0.35);
      this.trunks.push([x, y0, z, x1, y1, z1, r()]);
      // a branch or two
      if (r() < 0.7) { const f = 0.3 + r() * 0.5, b = a + (r() < 0.5 ? 0.8 : -0.8); const bx = x + (x1 - x) * f, bz = z + (z1 - z) * f, by = y0 + (y1 - y0) * f; this.trunks.push([bx, by, bz, bx + Math.cos(b) * len * 0.35, by + 0.4, bz + Math.sin(b) * len * 0.35, r()]); }
    }
    // the curtain of the falls: streams along the lip, broken where trees stand on it
    for (let x = -FALL_HW; x <= FALL_HW; x += 2.2) {
      if (noise(x / 9 + 3, 1.7) < 0.39 || noise(x / 30, 5.1) < 0.33) continue;
      this.streams.push([x, zLip(x), r()]);
    }
    // a string of prayer flags on poles by the left shore
    {
      const z0 = 120, z1 = 205;
      for (let k = 0; k <= 16; k++) {
        const z = z0 + ((z1 - z0) * k) / 16, x = lakeCX(z) - lakeHW(z) - 6;
        const sag = 3.5 * Math.sin((Math.PI * k) / 16);
        this.flags.push([x, Math.max(hf.height(x, z), 1) + 7 - sag, z, k % 5]);
      }
    }
    // the glide: a slow closed loop low over the lake, always facing the falls
    this.path = new LoopPath([[-40, 22, -60], [20, 26, 60], [60, 22, 190], [10, 28, 270], [-60, 24, 180], [-70, 20, 30]]);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    cam.lookAt(ex, ey, ez, this.aimX * sway(tt, L, 1, 3, 0.4), LIP_H * 0.42 + 6 * sway(tt, L, 2, 3, 1.3), zLip(0) + 60);

    // trunks on the bed (pale, calcified)
    const lk = 0.45 * (s.key[1] * Math.max(0.2, s.keyDir[1]) + s.amb[1] * 1.6);
    for (let k = 0; k < this.trunks.length; k++) {
      const q = this.trunks[k];
      // pale, calcified trunks: two strokes side by side so a log is more than a one-cell line
      const v = (2.0 + 0.6 * q[6]) * lk;
      cv.curTag = 8;
      stroke(cv, cam, q[0], q[1], q[2], q[3], q[4], q[5], 1.0 * v, 0.96 * v, 0.82 * v);
      stroke(cv, cam, q[0] + 0.45, q[1] + 0.25, q[2] + 0.45, q[3] + 0.45, q[4] + 0.25, q[5] + 0.45, 0.9 * v, 0.86 * v, 0.72 * v);
    }
    this.firs.draw(cv, cam, s, tt, L, 650);
    this.golds.draw(cv, cam, s, tt, L, 650);
    this.reds.draw(cv, cam, s, tt, L, 650);
    drawTerrain(cv, cam, this.hf, s, { far: 2600, grow: 0.012, wave: [0.3, 3, 260, L], tt, rimGain: 1.2 });
    this.falls(cv, cam, s, tt);
    this.prayerFlags(cv, cam, s, tt);
    clearWater(cv, cam, s, tt, L, {
      levelAt, absorb: [0.55, 0.1, 0.07], scatter: [0.05, 0.8, 0.95], reflect: 0.66, scale: 5, speed: 3, glitter: 0.6,
      foamAt: (x, z, u) => {
        // white water at the foot of the falls and over the lip
        const dl = zLip(x) - z;
        if (Math.abs(x) > FALL_HW + 10) return 0;
        const foot = dl > 0 && dl < 40 ? (1 - dl / 40) * (0.55 + 0.6 * noise(x / 4, (z + (u * 40 * 6) / L) / 3)) : 0;
        const top = dl < 0 && dl > -12 ? (1 + dl / 12) * 0.6 * noise(x / 3 + 5, z / 2) : 0;
        return foot + top;
      },
    }, this.sc);
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.22, mistLo: 0, mistHi: 14, mistScale: 120, mistDrift: 1, height: 400, thin: 0, drop: 0.7 }, false);
    terrainTexture(cv, cam, this.hf, { kinds: ['foliage', 'foliage', 'foliage', 'foliage', 'rock', 'snow', 'snow', 'grass'], bed: 18, joint: 30, cut: 0.09 + 0.03 * s.night, gain: 1.0, shimmer: 40, tt, L });
    this.sky.draw(cv, cam, s, tt);
    const fa = (TAU * 2 * tt) / L;
    flock(cv, cam, tt, L, cv.cols > 300 ? 10 : 6, 80 * Math.sin(fa), 90 + 20 * Math.sin(fa * 1.5), 380 + 120 * Math.cos(fa), 50, s.night > 0.5 ? [0.45, 0.5, 0.6] : [0.1, 0.1, 0.1], 3);
    atmosphere(cv, cam, s, tt, L, { density: 1, mist: 0.22, mistLo: 0, mistHi: 14, mistScale: 120, mistDrift: 1, height: 400, thin: 0 });
    // leaves drifting down near the camera
    const lc = 0.4 + 0.6 * (1 - s.night);
    precip(cv, cam, tt, L, 'leaves', cv.cols > 300 ? 50 : 26, 40, [0.95 * lc, 0.55 * lc, 0.12 * lc], 3, 5, 0.6);
    cv.outline([s.rim[0] * 0.2 + 0.05, s.rim[1] * 0.2 + 0.06, s.rim[2] * 0.2 + 0.07], 1, 1.3, 2, [2, 3, 6]);
  }

  /** The curtain: white streams over the lip, broken by the trees, with spray at the foot. */
  private falls(cv: Canvas, cam: Camera, s: { key: number[]; amb: number[]; keyDir: number[]; night: number }, tt: number) {
    const lit = 0.82 + 0.5 * Math.min(1.2, s.key[1] * Math.max(0.25, s.keyDir[1]) + s.amb[1] * 2);
    for (let k = 0; k < this.streams.length; k++) {
      const [x, z, h] = this.streams[k];
      const crest = LIP_H - 4.9 * noise(x / 22, 6.4);
      const splash = 0.1 + 1.8 * noise(x / 17, 4.7);
      if (!cam.project(x, crest, z)) continue;
      const c0 = cam.sx, r0 = cam.sy, d0 = cam.sd;
      if (!cam.project(x + 2.2 * (h - 0.5), splash, z - 8 - 5 * h)) continue;
      const c1 = cam.sx, r1 = cam.sy;
      const n = Math.max(1, Math.ceil(r1 - r0));
      const col = Math.floor(c0);
      if (col < 0 || col >= cv.cols) continue;
      for (let j = 0; j < n; j++) {
        const u = j / n;
        const row = Math.floor(r0 + (r1 - r0) * u);
        if (row < 0 || row >= cv.rows) continue;
        // pulses running down each stream (whole cycles per loop), brighter where the water breaks
        const q = fract(u * 2.5 - (tt * 30) / L + h);
        const v = (0.36 + 0.64 * q * q) * lit * (0.63 + 0.37 * h);
        const g = u > 0.73 ? GL.tilde : q > 0.75 ? GL.pipe : q > 0.4 ? GL.bang : GL.colon;
        const cc = Math.floor(c0 + (c1 - c0) * u);
        if (cv.put(cc, row, d0 - 1, g, 0.68 * v + 0.05, 0.91 * v + 0.075, v + 0.09)) {
          cv.tag[row * cv.cols + cc] = 7;
          cv.washAdd(row * cv.cols + cc, 0.21 * v, 0.33 * v, 0.38 * v);
        }
      }
    }
    // spray: a glowing mist along the foot
    for (let x = -FALL_HW; x <= FALL_HW; x += 25) {
      if (!cam.project(x, 4, zLip(x) - 8)) continue;
      const a = 0.08 * lit * (0.8 + 0.2 * Math.sin((TAU * 5 * tt) / L + x));
      cv.washGlow(cam.sx, cam.sy, Math.max(2, 14 * cam.ppm), a, a * 1.05, a * 1.1);
    }
  }

  /** Five-colour prayer flags (blue, white, red, green, yellow) fluttering on a sagging line. */
  private prayerFlags(cv: Canvas, cam: Camera, s: { key: number[]; amb: number[]; night: number }, tt: number) {
    const cols = [[0.2, 0.4, 0.95], [0.9, 0.9, 0.9], [0.9, 0.15, 0.1], [0.15, 0.6, 0.25], [0.95, 0.8, 0.15]];
    const k = 0.35 + 0.6 * Math.min(1.2, s.key[1] * 0.6 + s.amb[1] * 2);
    for (let i = 0; i + 1 < this.flags.length; i++) {
      const a = this.flags[i], b = this.flags[i + 1];
      stroke(cv, cam, a[0], a[1], a[2], b[0], b[1], b[2], 0.3 * k, 0.28 * k, 0.25 * k);
      const fl = Math.sin((TAU * 11 * tt) / L + i * 0.9);
      const c = cols[a[3]];
      stroke(cv, cam, a[0], a[1], a[2], a[0] + 0.4 + 0.4 * fl, a[1] - 0.9, a[2] + 0.6, c[0] * k, c[1] * k, c[2] * k);
    }
    const p0 = this.flags[0], p1 = this.flags[this.flags.length - 1];
    stroke(cv, cam, p0[0], 0, p0[2], p0[0], p0[1] + 0.5, p0[2], 0.35 * k, 0.3 * k, 0.25 * k);
    stroke(cv, cam, p1[0], 0, p1[2], p1[0], p1[1] + 0.5, p1[2], 0.35 * k, 0.3 * k, 0.25 * k);
  }
}

/** Ground: the lower lake's travertine basin, the lip and the upper shoal, forested walls, crags and snow. */
function groundAt(x: number, z: number) {
  const lip = zLip(x);
  const cx = lakeCX(z), hw = lakeHW(z);
  const dx = Math.abs(x - cx);
  // valley walls
  const e = Math.max(0, dx - hw);
  let wall = e < 1 ? 0 : 2 + e * 0.3 + Math.pow(e / 700, 1.6) * 620;
  wall += (fbm(x / 160, z / 160) - 0.5) * 120 * clamp01(e / 200);
  // the valley closes upstream behind the falls into peaks
  // the valley closes upstream into peaks (and the field wraps from z = 1548 to -500 inside mountains)
  const far = smooth(1150, 1520, z) + smooth(-330, -480, z);
  const pk = 1 - Math.abs(2 * fbm(x / 180 + 7, z / 220) - 1);
  wall += far * (90 + 310 * pk * pk);
  let h: number;
  if (z < lip) {
    // lower lake: a basin with a pale shallow margin and deep middle, patchy
    const q = Math.min(1, dx / hw);
    const depth = 7 * Math.pow(1 - q * q, 0.8) * (0.6 + 0.7 * fbm(x / 40, z / 40)) + 0.4;
    h = dx < hw ? -depth + 1.2 * (1 - q) * 0 : 0.6;
    // the far shore of the lake: rising towards the foot of the falls at the lip (the cliff is at the lip)
    if (e > 0) h = Math.max(h, wall);
    // the near end of the lake (behind the camera) closes with a shore
    const nearEnd = clamp01((-330 - z) / 60);
    h += nearEnd * 8;
  } else {
    // upper shoal over the lip: a shallow sheet with islands of trees (just above or below the upper level)
    const isl = fbm(x / 18 + 11, z / 18);
    h = LIP_H + (isl > 0.55 ? 1.2 : -0.4 - 0.6 * isl);
    if (Math.abs(x) > FALL_HW) h = Math.max(h, LIP_H + 2);
    h = Math.max(h, wall + LIP_H * smooth(-40, 0, Math.abs(x) - FALL_HW));
  }
  // a travertine dam where the lake meets the lip: the face of the falls is a near-vertical step
  return h;
}

export const scene = { id: 'china-jiuzhaigou', name: 'Jiuzhaigou', create: (o: SceneOptions) => new Jiuzhaigou(o) } satisfies SceneDef;
