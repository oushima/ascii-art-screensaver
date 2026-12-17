// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Honghe Hani Rice Terraces, Yuanyang, Yunnan; fetched: Wikipedia "Honghe Hani
// Rice Terraces" (16,603 ha) and search snippets of travel pages on Duoyishu, Azheke and Qingkou; the colours
// of the dawn mirrors, buffalo and slope steepness are recalled from photographs, not fetched):
// - The Hani system has four layers down each mountain: forest above about 2,000 m that catches the rain,
//   villages between 1,400 and 2,000 m, then the terraces, and the river valley below; at some places more than
//   3,000 terraces run from the forest edge to the valley floor on slopes far steeper than at Longji.
// - Duoyishu is the sunrise viewpoint: a huge bowl of narrow terraces, flooded from winter to spring, whose
//   mirrors take the dawn sky in bands of pink, orange, violet and blue (algae and mud tint them too), while a
//   sea of clouds fills the valley below and the terraces descend into it.
// - Hani "mushroom houses": earthen or brick walls under a steep four-sided thatched roof that overhangs like
//   a mushroom cap, clustered in villages (Azheke, Qingkou with more than 60) with kitchen smoke; water
//   buffalo and farmers in the paddies.
// - The camera rises and sinks slowly on the rim of the bowl; the loop runs night, blue hour, dawn, sunrise,
//   morning, then dusk back into night. Differs from Longji: dawn, colour-banded mirrors in a concave bowl,
//   mushroom-roofed villages and the cloud sea.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP, lineGlyph, rampGlyph } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, Tod } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield } from '../kit/terrain.js';
import { Lights, Material, Mesh, mat, windowGrid } from '../kit/mesh.js';
import { wind } from '../kit/flora.js';
import { blob, figure, flock, smoke, stroke } from '../kit/cast.js';
import { TAU, fract, ihash, loopTime, noiseP, rng, smooth } from '../kit/core.js';
import { THit, drawTerraced, lit, mirror } from '../kit/china-huanglong-terraces.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SIZE = 3072; // field period (m)
const STEP = 3.5; // Stacked narrow paddies grouped into visible courses at the screensaver's cell scale.
const NEAR_COURSE = 3 * STEP;
const P = 64;
const CLOUD = 27; // Valley mist sits below the terraced bowl instead of masking its lowest paddies.
const BX = 0, BZ = 700, BR = 1150; // the bowl: centre and radius
const hamletDistance = (x: number, z: number) => ((x - 51) / 39) ** 2 + ((z + 132) / 31) ** 2;

const wx = (dx: number) => dx - SIZE * Math.round(dx / SIZE);
/** The bowl of Duoyishu: steep concave sides, shallow gullies and spurs running down into the valley. */
function relief(x: number, z: number): number {
  const dx = wx(x - BX), dz = z - BZ;
  const r = Math.sqrt(dx * dx + dz * dz);
  const a = Math.atan2(dx, dz);
  const q = Math.min(1.25, r / BR);
  // concave profile: flat-ish valley floor, the slope steepening towards the rim
  let h = 40 + 560 * Math.pow(Math.min(1, q), 1.7) + (q > 1 ? (q - 1) * 260 : 0);
  // spurs and gullies running down the bowl (the terrace lines zigzag around them)
  const env = smooth(0.25, 0.6, q) * (1 - smooth(1.0, 1.15, q));
  h += env * (55 * Math.sin(a * 9 + 1.3 * Math.sin(r / 140)) + 28 * Math.sin(a * 23 + 2));
  const ux = (x / SIZE) * P;
  h += 30 * (noiseP(ux, z / 200, P) - 0.5);
  // a ridge running from our rim into the bowl: the village sits on its back (Hani villages ride the spurs)
  const t = (z - (BZ - BR)) / (0.5 * BR);
  if (t > -0.3 && t < 1.2) {
    const sx = (dx - 108) / 107;
    const ridge = 575 - 170 * Math.max(0, t) - 300 * (1 - Math.exp(-sx * sx)) - 400 * smooth(0.85, 1.2, t);
    if (ridge > h) h = ridge;
  }
  return h;
}

const NIGHT = { ...MOODS.blue, key: [0.59, 0.67, 0.95], amb: [0.14, 0.17, 0.25], exposure: 1.36,
  horizon: [0.20, 0.20, 0.34], clouds: [0.31, 0.34, 0.46] };
const DAWN = { ...MOODS.dawn, horizon: [0.5, 0.26, 0.3], glow: [0.95, 0.42, 0.3], zenith: [0.06, 0.06, 0.16], clouds: [1, 0.6, 0.6], fogDensity: 0.0007 };
const SUNRISE = { ...MOODS.golden, sunElev: 3, horizon: [0.55, 0.34, 0.2], glow: [1.1, 0.55, 0.2], fogDensity: 0.0007 };

class Yuanyang implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: NIGHT },
    { at: 0.09, mood: MOODS.blue },
    { at: 0.16, mood: DAWN },
    { at: 0.26, mood: DAWN },
    { at: 0.4, mood: SUNRISE },
    { at: 0.54, mood: { ...MOODS.morning, fogDensity: 0.0008 } },
    { at: 0.66, mood: { ...MOODS.golden, fogDensity: 0.0008 } },
    { at: 0.76, mood: MOODS.dusk },
    { at: 0.86, mood: NIGHT },
  ], L, 28, 330, 30);
  private sky: Sky;
  private hf: Heightfield;
  private cloudMask: Uint8Array;
  private houses = new Mesh();
  private lights = new Lights(8);
  private path: LoopPath;
  private p = new Float64Array(6);
  private trees: number[] = [];
  private chimneys: number[][] = [];
  private buffalo: number[][] = [];
  private s!: Tod; private tt = 0;
  private o3 = [0, 0, 0]; private o4 = [0, 0, 0];
  private lastC = 0; private lastCol = -1; private lastRow = -1;
  private shade = (H: THit) => this.shadeCell(H);
  private bundLight = 0;
  private moonParcels = 0;
  private morningReflection = 0;
  private wide: boolean;
  private swayK: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 42, minHFov: 60, minVFov: 40 });
    this.wide = this.cam.cyl;
    this.swayK = byAspect(this.cam.aspect, 0.08, 0.2);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1000, scale: 900, cover: 0.5, drift: 1, gain: 0.9 }, { alt: 500, scale: 320, cover: 0.3, drift: 2, gain: 0.6 }] });
    const hf = new Heightfield(512, SIZE / 512, -SIZE / 2, -900);
    this.hf = hf;
    // the cloud sea is part of the surface: flat at CLOUD wherever the ground lies below it
    const mask = new Uint8Array(hf.h.length);
    hf.each((x, z, _h, i) => {
      let h = relief(x, z);
      // A dry spur carries the lower Hani hamlet among the flooded shelves.
      if (x > -170 && x < 15 && z > -65 && z < 125) {
        const dx = (x + 78) / 92, dz = (z - 30) / 95;
        h += 31 * (1 - smooth(0.21, 1, dx * dx + dz * dz));
      }
      // Build level flooded shelves below the hamlet. Interpolate through the
      // outer fringe where the near geometry joins the finer distant courses.
      if (z > -415 && z < 110 && Math.abs(x) < 480) {
        const edge = smooth(-415, -340, z) * (1 - smooth(-5, 110, z)) * (1 - smooth(340, 480, Math.abs(x)));
        const slope = (h + 2.8 * Math.sin(x / 38 + z / 110)) / NEAR_COURSE;
        const shelf = NEAR_COURSE * (Math.floor(slope) + smooth(0.75, 0.98, fract(slope))) + STEP * 0.56;
        h += (shelf - h) * edge;
      }
      // A dry bench above the paddies supports the two nearest Hani houses.
      if (x > 12 && x < 90 && z > -163 && z < -101 && h < 456) {
        h += (456 - h) * (1 - smooth(0.32, 1, hamletDistance(x, z)));
      }
      // billows: the cloud top heaves a little (lit and shaded like a surface)
      const cb = CLOUD + 14 * (noiseP((x / SIZE) * P * 4, z / 60, P * 4) - 0.5) + 8 * (noiseP((x / SIZE) * P * 12 + 3, z / 22, P * 12) - 0.5);
      if (h < cb) { mask[i] = 1; return cb; }
      return h;
    });
    this.cloudMask = mask;
    hf.paint([{ albedo: [1, 1, 1], ramp: RAMP.foliage }], () => 0, 0.2);
    const r = rng(o.seed * 53 + 9);
    // villages in the band just under the forest (Hani: forest, village, terraces, river)
    const H = this.houses;
    H.tag = 4; H.loop = L; H.shimmer = 14; H.wave = [0.15, 3, 40, L];
    const wall = earthWall();
    const thatch = thatchMat();
    const village = (ang: number, rad: number, n: number, seed: number) => {
      const rr = rng(seed);
      const cx = BX + Math.sin(ang) * rad, cz = BZ + Math.cos(ang) * rad;
      let placed = 0;
      for (let k = 0; k < n * 8 && placed < n; k++) {
        const x = cx + (rr() - 0.5) * 120, z = cz + (rr() - 0.5) * 140;
        const y = hf.height(x, z);
        const t0 = hf.texel(x, z);
        const ny = Math.sqrt(Math.max(0, 1 - hf.nx[t0] ** 2 - hf.nz[t0] ** 2));
        if (ny < 0.5 || y < CLOUD + 40) continue;
        const w = 8 + rr() * 2.5, d = 7.5 + rr() * 2.5, hh = 5 + rr() * 1.5; // a little larger than life so the caps read
        mushroomHouse(H, x, y - 1, z, w, d, hh, rr() * 1.5, wall, thatch);
        if (rr() < 0.45) this.chimneys.push([x, y + hh + 4, z, seed * 100 + k]);
        placed++;
      }
    };
    village(0.35, BR * 0.93, 30, 7); // across the bowl, under the forest
    village(-0.9, BR * 0.9, 22, 13);
    village(Math.PI - 0.14, BR * 0.68, 21, 19); // a compact group below the near ridge
    village(Math.PI + 0.12, BR * 0.84, 5, 31); // thatched houses on the near hillside
    // Three Hani houses face the flooded pools from the near spur, where their
    // earthen walls and rounded thatch silhouettes remain visible at moonrise.
    for (const [x, z, yaw] of [[72, -225, 0.34], [87, -208, 0.63], [105, -188, 0.86]]) {
      const y = hf.height(x, z);
      mushroomHouse(H, x, y - 0.6, z, 11, 10, 6.1, yaw, wall, thatch);
    }
    const foundation = mat([0.33, 0.26, 0.19], RAMP.stone, { wash: 0.22 });
    // The hamlets follow both dry spurs. From the far rim, the three roofs
    // on the eastern spine stand apart from the lower hamlet in the paddies.
    for (const [x, z, yaw] of [[-111, 4, 0.14], [-86, 13, 0.44], [-61, 26, 0.83], [-102, 36, 0.27], [-77, 51, 0.73],
      [92, -87, 0.47], [78, -45, 0.32], [108, 15, 0.72]]) {
      const y = hf.height(x, z);
      const foot = Math.min(hf.height(x - 7, z - 7), hf.height(x + 7, z - 7),
        hf.height(x - 7, z + 7), hf.height(x + 7, z + 7), y - 1);
      H.box(x, foot - 0.5, z, 13.8, y - foot + 0.5, 11.8, foundation, yaw, null);
      mushroomHouse(H, x, y - 0.2, z, 13, 11, 7.6, yaw, wall, thatch);
    }
    for (const [x, z, yaw] of [[39, -136, 0.17], [63, -124, 0.48]]) {
      mushroomHouse(H, x, hf.height(x, z) - 0.2, z, 14.5, 12, 10, yaw, wall, thatch, true);
    }
    // forest above the villages (and on the rim behind them)
    for (let k = 0; k < 3000 && this.trees.length < 650 * 4; k++) {
      const a = r() * TAU, rad = BR * (0.98 + r() * 0.25);
      const x = BX + Math.sin(a) * rad, z = BZ + Math.cos(a) * rad;
      if (Math.abs(wx(x - BX)) < 1 && z < 0) continue;
      this.trees.push(x, hf.height(x, z) - 0.5, z, 10 + r() * 12);
    }
    // buffalo resting in near paddies
    for (let k = 0; k < 6; k++) {
      const a = 2.8 + r() * 0.35, rad = BR * (0.74 + r() * 0.08);
      const x = BX + Math.sin(a) * rad, z = BZ + Math.cos(a) * rad;
      this.buffalo.push([x, hf.height(x, z), z, r() * TAU]);
    }
    // camera: on the rim of the bowl (south side), rising and sinking slowly while it drifts along the rim
    const PTS: number[][] = [];
    for (let k = 0; k < 12; k++) {
      const a = (TAU * k) / 12;
      const ang = Math.PI + 0.07 * Math.sin(a);
      const rad = BR * (0.9 + byAspect(this.cam.aspect, 0.08, 0) + 0.03 * Math.cos(a));
      const x = BX + Math.sin(ang) * rad, z = BZ + Math.cos(ang) * rad;
      PTS.push([x, relief(x, z) + 45 + 35 * (0.5 - 0.5 * Math.cos(a)), z]);
    }
    this.path = new LoopPath(PTS);
  }

  private shadeCell(H: THit) {
    const s = this.s, cv = this.cv, tt = this.tt;
    const x = H.x, z = H.z, h = H.y;
    const o = this.o3;
    if (x > 12 && x < 90 && z > -163 && z < -101 && hamletDistance(x, z) < 0.62) {
      lit(H, s, DRY_EARTH, H.nx, H.ny, H.nz, 1, o);
      cv.tone(o[0] + 0.06, o[1] + 0.035, o[2] + 0.02, s.exposure);
      H.glyph = rampGlyph(RAMP.plaster, cv.tl, ihash(Math.floor(x), Math.floor(z)) - 0.5);
      H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
      H.wR = 0.22 * cv.tr; H.wG = 0.22 * cv.tg; H.wB = 0.22 * cv.tb;
      return;
    }
    if (this.cloudMask[H.k]) {
      // the sea of clouds: lit from the low sun, billows drifting along the valley
      const P2 = 32;
      const n = noiseP(x / 90 + (P2 * tt) / L, z / 70, P2) * 0.65 + noiseP(x / 31 - (P2 * 2 * tt) / L + 7, z / 27 + 3, P2) * 0.35;
      const lk = 0.45 + 0.55 * n;
      const kx = s.key, am = s.amb;
      const kd = s.keyDir;
      const dif = Math.max(0, H.nx * kd[0] + H.ny * kd[1] + H.nz * kd[2]) * 2.2 + 0.25;
      const R = (kx[0] * dif * lk + am[0] * 2.2) * 0.95 + s.glow[0] * 0.35 * n;
      const G = (kx[1] * dif * lk + am[1] * 2.2) * 0.95 + s.glow[1] * 0.35 * n;
      const B = (kx[2] * dif * lk + am[2] * 2.2) * 1.0 + s.glow[2] * 0.35 * n;
      const nk = s.night * 0.03, dim = 1 - s.night * 0.35;
      cv.tone(R * dim + nk, G * dim + nk, B * dim + nk * 1.4, s.exposure);
      H.glyph = n > 0.62 && ihash(Math.floor(x / 3), Math.floor(z / 3), 2) < 0.35 ? rampGlyph(CLOUD_R, cv.tl * (0.4 + n), ihash(Math.floor(x / 4), Math.floor(z / 4)) - 0.5) : 0;
      H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
      H.wR = cv.tr * 0.75; H.wG = cv.tg * 0.75; H.wB = cv.tb * 0.75;
      return;
    }
    const dx = wx(x - BX), dz = z - BZ;
    const q = Math.sqrt(dx * dx + dz * dz) / BR;
    const slope = 1 - H.ny;
    if ((q > 0.97 && Math.abs(dx) > 150) || q > 1.08 || slope > 0.82) {
      // forest above the villages, crags
      lit(H, s, slope > 0.82 ? CRAG : FOREST, H.nx, H.ny, H.nz, this.hf.tint[H.k], o);
      // the water forest on the rim: backlit, but the sky lights its canopy from above
      cv.tone(o[0] + FOREST[0] * s.amb[0] * 2 + 0.01, o[1] + FOREST[1] * s.amb[1] * 2.5 + 0.015, o[2] + FOREST[2] * s.amb[2] * 2 + 0.01, s.exposure);
      const res = Math.max(1.5, H.mpr * 1.2);
      const hq = ihash(Math.floor(x / res), Math.floor(z / res), Math.floor(h / res) + 3);
      H.glyph = hq > 0.3 + cv.tl * 1.5 ? 0 : rampGlyph(RAMP.foliage, cv.tl, hq * 2 - 0.5);
      H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
      H.wR = cv.tr * 0.1; H.wG = cv.tg * 0.1; H.wB = cv.tb * 0.1;
      return;
    }
    H.tag = 10;
    const C = h;
    const Cp = H.c === this.lastCol && H.r === this.lastRow - 1 ? this.lastC : H.py;
    this.lastC = C; this.lastCol = H.c; this.lastRow = H.r;
    const ang = Math.atan2(dx, dz);
    if (this.moonParcels > 0) {
      const moon = this.moonParcels;
      if (moon === 1 || ihash(Math.floor(C / NEAR_COURSE), Math.floor(ang * 22), 39) < moon) {
        this.shadeMoonPaddies(H, C, Cp, ang, slope);
        return;
      }
    }
    const kq = C / STEP, kI = Math.floor(kq);
    const span = Math.abs(C - Cp) / STEP;
    let lod = 1;
    while (span / lod > 0.42 && lod < 64) lod *= 2;
    const S2 = STEP * lod;
    const patch = ang * 24 + kI * 0.19 + Math.sin(ang * 7) * 0.55;
    const seg = Math.floor(ang * 9 + kI * 0.13);
    const reveal = this.bundLight;
    // The cross-bunds stand out most in moonlight or in the raking light after sunrise.
    const crossBund = H.mpr < 9 && span < 1.2 && fract(patch) < 0.067 + 0.08 * reveal;
    const bank = crossBund || Math.floor(C / S2) !== Math.floor(Cp / S2)
      || (span < 0.3 && kq - kI < 0.05 + slope * 0.12);
    // Colour patches follow the banks and take their light from the reflected sky.
    const fld = noiseP((ang / TAU) * 24 + 24, kI * 0.06, 24) * 0.8 + (span < 0.5 ? ihash(kI, seg, 3) * 0.2 : 0.1);
    const tint = this.palette(fld);
    const P2 = 32;
    const rip = noiseP(x / 8 + (P2 * 3 * tt) / L, z / 6 + kI, P2);
    const gl = mirror(H, s, (rip - 0.5) * 0.06, (rip - 0.5) * 0.04, this.o4);
    const m = this.o4;
    const fres = 0.6 + 0.4 * Math.pow(1 - Math.abs(H.vy), 3);
    const hz = 0.4 * (1 - s.night * 0.5);
    const sl = 0.3 * (m[0] + m[1] + m[2]) + 0.25 * (s.horizon[0] + s.horizon[1] + s.horizon[2]) * hz + 0.02;
    const parcel = Math.floor(patch);
    const pk = span < 0.65 ? 0.48 + 0.93 * ihash(kI, parcel, 7) : 0.90;
    // brightness from the sky, hue half from the sky and half from the paddy
    const nk = s.night * 0.084;
    // flooded mirrors: the sky itself (silver, gold, pink at dawn) is the colour; the paddy only nudges it
    const tk = 2.1;
    const pool = (0.18 + 0.78 * ihash(kI, parcel, 527)) * Math.max(reveal, 0.74 * s.night);
    let wR = ((m[0] * fres + s.horizon[0] * hz) * 1.1 + tint[0] * sl * tk) * pk + nk * 0.8 + pool * 0.21;
    let wG = ((m[1] * fres + s.horizon[1] * hz) * 1.1 + tint[1] * sl * tk) * pk + nk * 0.85 + pool * 0.34;
    let wB = ((m[2] * fres + s.horizon[2] * hz) * 1.1 + tint[2] * sl * tk) * pk + nk + pool * 0.47;
    const reflected = (wR * 0.22 + wG * 0.62 + wB * 0.16) * (0.51 + 0.46 * ihash(kI, parcel, 81));
    // Nearby pools retain the sky's colour. A flatter silver tone holds the
    // perspective on the opposite slope where individual pools are too small.
    const poolLight = smooth(2.2, 3.6, s.sunElev) * (1 - smooth(2.2, 7, H.mpr));
    const distant = this.morningReflection * (1 - 0.64 * poolLight);
    wR += (reflected * 0.84 - wR) * distant;
    wG += (reflected - wG) * distant;
    wB += (reflected * 1.18 - wB) * distant;
    let glyph: number;
    let wk = 1.1;
    if (bank) {
      lit(H, s, EARTH, H.nx * 0.6, 0.6, H.nz * 0.6, 0.6, o);
      cv.tone(o[0], o[1], o[2], s.exposure);
      glyph = crossBund ? GL.colon : this.bankGlyph(H, x, z);
      wk = 0;
    } else {
      const g2 = gl * (ihash(Math.floor(x * 1.3), Math.floor(z * 1.3), Math.floor((tt * 30) / L + ihash(Math.floor(x), Math.floor(z), 9)) % 30) > 0.88 ? 0.79 : 0.06);
      cv.tone(wR + g2, wG + g2 * 0.85, wB + g2 * 0.7, s.exposure);
      if (g2 > 0.3) glyph = g2 > 0.7 ? GL.star : GL.plus;
      else glyph = rip > 0.74 && H.mpr < 2.5 ? GL.tilde : 0;
    }
    H.glyph = glyph; H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
    H.wR = cv.tr * wk; H.wG = cv.tg * wk; H.wB = cv.tb * wk;
  }

  private pal = [0, 0, 0];
  /** The paddy palette along 0..1: pink, orange, violet, blue, silver, blended. */
  private palette(v: number) {
    const k = Math.max(0, Math.min(0.999, v)) * (PAL.length - 1), i = Math.floor(k), a = k - i;
    const A = PAL[i], B = PAL[i + 1], o = this.pal;
    o[0] = A[0] + (B[0] - A[0]) * a; o[1] = A[1] + (B[1] - A[1]) * a; o[2] = A[2] + (B[2] - A[2]) * a;
    return o;
  }

  private shadeMoonPaddies(H: THit, C: number, Cp: number, ang: number, slope: number) {
    const { cv, s, tt, o3: o } = this;
    const { x, z } = H;
    const kq = C / NEAR_COURSE, kI = Math.floor(kq);
    const span = Math.abs(C - Cp) / NEAR_COURSE;
    let lod = 1;
    while (span / lod > 0.42 && lod < 64) lod *= 2;
    const S2 = NEAR_COURSE * lod;
    const patch = ang * 22 + kI * 0.57 + Math.sin(ang * 7) * 0.57;
    const parcel = Math.floor(patch);
    const crossBund = H.mpr < 18 && span < 1.2 && patch - parcel < 0.13;
    const bank = crossBund || Math.floor(C / S2) !== Math.floor(Cp / S2)
      || (span < 0.3 && kq - kI < 0.05 + slope * 0.12);
    if (bank) {
      lit(H, s, EARTH, H.nx * 0.6, 0.6, H.nz * 0.6, 0.7, o);
      cv.tone(o[0] + 0.019, o[1] + 0.035, o[2] + 0.013, s.exposure);
      H.glyph = crossBund ? GL.colon : this.bankGlyph(H, x, z);
      H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
      H.wR = cv.tr * 0.29; H.wG = cv.tg * 0.29; H.wB = cv.tb * 0.29;
      return;
    }
    // Water picks up sky colour above and different amounts of mud and algae
    // below. Each parcel has a coherent tint across its entire flooded surface.
    const tint = MOON_PALETTE[Math.floor(ihash(kI, parcel, 527) * MOON_PALETTE.length)];
    const P2 = 32;
    const rip = noiseP(x / 8 + (P2 * 3 * tt) / L, z / 6 + kI, P2);
    const gl = mirror(H, s, (rip - 0.5) * 0.06, (rip - 0.5) * 0.04, this.o4);
    const m = this.o4;
    const fres = 0.8 - 0.45 * Math.abs(H.vy);
    const sky = 0.3 * (m[0] + m[1] + m[2]) + 0.16;
    const gain = (0.8 + 0.34 * ihash(kI, parcel, 81)) * sky;
    const g2 = gl > 0 ? gl * (ihash(Math.floor(x * 1.3), Math.floor(z * 1.3), Math.floor((tt * 30) / L + ihash(Math.floor(x), Math.floor(z), 9)) % 30) > 0.88 ? 0.79 : 0.06) : 0;
    cv.tone(m[0] * fres + tint[0] * gain + g2, m[1] * fres + tint[1] * gain + g2 * 0.85,
      m[2] * fres + tint[2] * gain + g2 * 0.7, s.exposure);
    H.glyph = g2 > 0.7 ? GL.star : g2 > 0.3 ? GL.plus : rip > 0.74 ? GL.tilde : 0;
    H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
    H.wR = cv.tr * 0.97; H.wG = cv.tg * 0.97; H.wB = cv.tb * 0.97;
  }

  private bankGlyph(H: THit, x: number, z: number) {
    const cam = this.cam;
    const tx = -H.nz, tz = H.nx;
    const ax = tx * cam.rx + tz * cam.rz;
    const af = tx * cam.fx + tz * cam.fz;
    const ay = -af * (H.vy < 0 ? -H.vy : H.vy) * 1.5;
    const g = lineGlyph(ax, ay);
    return g === GL.dash ? (ihash(Math.floor(x / 2), Math.floor(z / 2)) < 0.6 ? GL.under : GL.dash) : g === GL.pipe ? GL.colon : g;
  }

  private drawTrees(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    const T = this.trees, n = T.length / 4;
    const lk = s.key, am = s.amb;
    cv.curTag = 6;
    for (let i = 0; i < n; i++) {
      const x = T[i * 4], y = T[i * 4 + 1], z = T[i * 4 + 2], h = T[i * 4 + 3];
      if (!cam.project(x, y, z)) continue;
      const bx = cam.sx, by = cam.sy, d = cam.sd, rowsT = h * cam.ppm;
      if (bx < -4 || bx > cv.cols + 4 || by < 0 || by - rowsT > cv.rows) continue;
      cv.tone(TREE[0] * (lk[0] * 0.6 + am[0] * 1.3), TREE[1] * (lk[1] * 0.6 + am[1] * 1.3), TREE[2] * (lk[2] * 0.6 + am[2] * 1.3), s.exposure);
      if (rowsT < 1.5) { cv.put(Math.floor(bx), Math.floor(by - rowsT * 0.5), d, ihash(i, 2) < 0.6 ? GL.caret : GL.star, cv.tr, cv.tg, cv.tb); continue; }
      // broadleaf crowns (the Hani water forest): a rounded clump on a short trunk
      const sw = wind(x, z, tt, L, 0.7) * h * 0.05;
      blob(cv, cam, s, x + sw, y + h * 0.62, z, h * 0.34, TREE, RAMP.foliage, i * 7 + 1, 0.85, 0.45, 1.2, 0.08);
      stroke(cv, cam, x, y, z, x + sw * 0.5, y + h * 0.4, z, cv.tr * 0.6, cv.tg * 0.5, cv.tb * 0.4);
    }
  }

  /** A water buffalo resting or wading: a dark low body, a head with swept-back horns. */
  private drawBuffalo(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    const k = 0.25 + 0.4 * (s.amb[0] + s.key[0] * 0.4);
    const col = [0.22 * k, 0.2 * k, 0.2 * k];
    for (let i = 0; i < this.buffalo.length; i++) {
      const [x, y, z, yaw0] = this.buffalo[i];
      const yaw = yaw0 + 0.25 * Math.sin((TAU * 2 * tt) / L + i);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      blob(cv, cam, s, x, y + 1.0, z, 1.1, col, RAMP.stone, 400 + i, 0.6, 0.1, 1, 0.05);
      const hx = x + sy * 1.6, hz = z + cy * 1.6, hy = y + 1.1 + 0.15 * Math.sin((TAU * 3 * tt) / L + i * 2);
      blob(cv, cam, s, hx, hy, hz, 0.45, col, RAMP.stone, 500 + i, 0.8, 0.1, 1, 0.05);
      stroke(cv, cam, hx - cy * 0.5, hy + 0.3, hz + sy * 0.5, hx - cy * 0.8 - sy * 0.3, hy + 0.5, hz + sy * 0.8 - cy * 0.3, col[0] * 2.5, col[1] * 2.4, col[2] * 2.2);
      stroke(cv, cam, hx + cy * 0.5, hy + 0.3, hz - sy * 0.5, hx + cy * 0.8 - sy * 0.3, hy + 0.5, hz - sy * 0.8 - cy * 0.3, col[0] * 2.5, col[1] * 2.4, col[2] * 2.2);
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.s = s; this.tt = tt;
    const phase = tt / L;
    this.bundLight = 1 - smooth(0.11, 0.2, phase)
      + smooth(0.4, 0.46, phase) * (1 - smooth(0.64, 0.72, phase))
      + smooth(0.96, 1, phase);
    this.morningReflection = smooth(0.13, 0.19, phase) * (1 - smooth(0.68, 0.84, phase));
    this.moonParcels = 1 - smooth(0.09, 0.16, phase) + smooth(0.91, 1, phase);
    this.lastCol = -1;
    this.path.at(tt / L, this.p);
    // Drop below the lookout on the west spur for an oblique view over the
    // thatched hamlet and the terraces immediately below its walls.
    const westSpur = smooth(10, 64, -this.p[0]);
    const hamletReach = 0.58 * smooth(20, 48, -this.p[0]) + 0.42 * smooth(47, 69, -this.p[0])
      + 0.66 * smooth(-6, 19, this.p[0]) * (1 - smooth(25, 52, this.p[0]));
    const ex = this.p[0] + 28 * westSpur + 36 * hamletReach;
    const ez = this.p[2] + 92 * westSpur + 38 * hamletReach;
    const ey = Math.max(this.p[1] - 30 * westSpur, this.hf.height(ex, ez) + 24);
    // look across the bowl (north), panning slowly, tipping down as the camera rises
    const yaw = 0.14 * Math.sin((TAU * tt) / L + 0.6) + this.swayK * sway(tt, L, 2, 3, 0.4)
      + 0.17 * westSpur + (0.16 + 0.15 * westSpur) * hamletReach;
    const pitch = -0.17 - 0.029 * this.bundLight - 0.018 * this.morningReflection
      + 0.04 * sway(tt, L, 1, 2, 1.1) + (this.wide ? 0.05 : 0);
    cam.set(ex, ey, ez, yaw, pitch);
    this.lights.clear();
    this.houses.draw(cv, cam, s, tt, this.lights, 0, 0, 0, 0, 1, 1 + 0.72 * this.morningReflection);
    this.drawTrees(cv, cam, s, tt);
    this.drawBuffalo(cv, cam, s, tt);
    // farmers walking the banks near the camera's village
    for (let k = 0; k < 5; k++) {
      const a = fract(ihash(k, 4) + ((k & 1 ? 1 : -1) * tt) / L);
      const ang = 2.95 + 0.2 * Math.sin(TAU * a), rad = BR * (0.76 + 0.03 * k);
      const x = BX + Math.sin(ang) * rad, z = BZ + Math.cos(ang) * rad;
      figure(cv, cam, s, x, this.hf.height(x, z) + 0.2, z, 1.65, [0.32, 0.22, 0.3], fract((tt * 50) / L + k * 0.3), true, 0);
    }
    drawTerraced(cv, cam, this.hf, this.shade, { far: 2800, grow: 0.028, minStep: 0.5 });
    for (let k = 0; k < this.chimneys.length; k++) {
      const c = this.chimneys[k];
      smoke(cv, cam, tt, L, c[0], c[1], c[2], 18, [0.6, 0.55, 0.55], 6, c[3]);
    }
    const fogO = { density: 0.7, mist: 0.26, mistLo: CLOUD - 10, mistHi: CLOUD + 100, mistScale: 150, mistDrift: 1, height: 500, thin: 1.1, base: 0 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.sky.draw(cv, cam, s, tt);
    const fa = (TAU * tt) / L;
    flock(cv, cam, tt, L, this.wide ? 12 : 8, BX + 350 * Math.sin(fa), CLOUD + 160 + 40 * Math.sin(fa * 2), BZ + 200 * Math.cos(fa), 35, s.night > 0.5 ? [0.4, 0.45, 0.55] : [0.08, 0.07, 0.08], 5);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.2 + 0.04, s.rim[1] * 0.2 + 0.04, s.rim[2] * 0.2 + 0.05], 1, 1.4, 3, [6]);
    // The near mud-plaster houses can drift along one screen cell for 15 s.
    cv.shiftGrain(cam, tt, L, 1 << 4);
  }
}

/** Rammed-earth walls, ochre, with two small lit windows per side at night. */
function earthWall(): Material {
  return mat([0.74, 0.53, 0.33], RAMP.plaster, { wash: 0.34, emit: [0.12, 0.08, 0.044], shade: (f) => {
    // A recessed doorway separates the sunlit earth from the overhanging straw.
    if (f.cpm > 0.48 && f.v < 2.65 && Math.abs(f.u - 3.9) < 0.94) {
      f.glyph = f.vGlyph;
      f.oR *= 0.32; f.oG *= 0.34; f.oB *= 0.37;
      return;
    }
    windowGrid(f, 4.3, 4.8, 0.48, [1, 0.66, 0.32], 0.32, 1);
  } });
}
/** Thatch: straw strands running down the roof, grey-brown. */
function thatchMat(): Material {
  return mat([0.72, 0.58, 0.4], RAMP.grass, { wash: 0.25, emit: [0.15, 0.115, 0.072], dither: 0.9, shade: (f) => { if (f.cpm > 1.2 && fract(f.u / 0.45) < 0.3) f.glyph = f.vGlyph; } });
}
/**
 * A Hani mushroom house: a square earthen body and a steep four-sided thatched roof that overhangs far and
 * bulges (two pitches: a steep cap over a flatter skirt), like a mushroom cap.
 */
function mushroomHouse(M: Mesh, cx: number, y0: number, cz: number, w: number, d: number, h: number, yaw: number, wall: Material, thatch: Material, roundedCap = false) {
  M.box(cx, y0, cz, w, h, d, wall, yaw, null);
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (lx: number, ly: number, lz: number) => [cx + lx * c + lz * sn, ly, cz - lx * sn + lz * c];
  const k = w / 6, ov = 1.7 * k, yE = y0 + h - 0.4, yM = y0 + h + 1.4 * k, yA = y0 + h + 4.4 * k;
  const W0 = w / 2 + ov, D0 = d / 2 + ov, W1 = w / 2 + 0.2, D1 = d / 2 + 0.2, W2 = 0.6, D2 = 0.4;
  // skirt ring (flatter) then cap (steep), each four trapezoids, corners counter-clockwise from outside
  const ring = (wa: number, da: number, ya: number, wb: number, db: number, yb: number) => {
    const A = [[-wa, -da], [wa, -da], [wa, da], [-wa, da]], B = [[-wb, -db], [wb, -db], [wb, db], [-wb, db]];
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      M.quad(P(A[k][0], ya, A[k][1]), P(A[k2][0], ya, A[k2][1]), P(B[k2][0], yb, B[k2][1]), P(B[k][0], yb, B[k][1]), thatch);
    }
  };
  if (roundedCap) {
    // A deep straw skirt and a curved shoulder show through on the near roofs.
    const shoulder = y0 + h + 0.67 * k, middle = y0 + h + 2.1 * k, crown = y0 + h + 3.55 * k;
    ring(W0, D0, yE, W0 * 0.97, D0 * 0.97, shoulder);
    ring(W0 * 0.97, D0 * 0.97, shoulder, W0 * 0.79, D0 * 0.77, middle);
    ring(W0 * 0.79, D0 * 0.77, middle, W0 * 0.48, D0 * 0.45, crown);
    ring(W0 * 0.48, D0 * 0.45, crown, W2, D2, yA);
  } else {
    ring(W0, D0, yE, W1, D1, yM);
    ring(W1, D1, yM, W2, D2, yA);
  }
  M.quad(P(-W2, yA, -D2), P(W2, yA, -D2), P(W2, yA, D2), P(-W2, yA, D2), thatch);
}

const FOREST = [0.06, 0.17, 0.1], CRAG = [0.3, 0.28, 0.26], EARTH = [0.24, 0.2, 0.12], TREE = [0.07, 0.2, 0.1];
const DRY_EARTH = [0.42, 0.31, 0.19];
const PAL = [[0.46, 0.69, 0.96], [0.73, 0.9, 1], [0.54, 0.51, 0.92], [0.41, 0.78, 0.89], [0.88, 0.91, 0.98], [0.74, 0.52, 0.78]];
const MOON_PALETTE = [[0.17, 0.46, 0.78], [0.19, 0.65, 0.64], [0.57, 0.31, 0.60],
  [0.66, 0.39, 0.24], [0.44, 0.62, 0.80], [0.29, 0.40, 0.68]];
const CLOUD_R = Uint8Array.from([...".,:~-=o"].map((ch) => ch.charCodeAt(0) - 32));
const T_PINK = [1.0, 0.45, 0.62], T_ORANGE = [1.0, 0.6, 0.25], T_BLUE = [0.35, 0.55, 1.0], T_VIOLET = [0.66, 0.42, 0.95], T_SILVER = [0.85, 0.88, 0.95];

export const scene = { id: 'china-yuanyang-terraces', name: 'Yuanyang Terraces', create: (o: SceneOptions) => new Yuanyang(o) } satisfies SceneDef;
