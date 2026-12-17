// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Longji Rice Terraces, Longsheng, Guangxi; fetched: Wikipedia "Longji Rice
// Terraces" and search snippets of travel pages on Ping'an; house and village details recalled from photographs):
// - "Dragon's Backbone": terraces built mostly about 650 years ago wrap every ridge of the mountain from the
//   valley stream to near the summits (Wikipedia: 600-800 m above sea level; a travel page gives Ping'an's
//   terraces as 380 m to 880 m, a 500 m climb; the scene uses about 470 m of terraced relief). Following the
//   contour lines, they draw concentric rings around each spur ("Nine Dragons and Five Tigers", "Seven Stars
//   with the Moon"), like the scales on a dragon's back. Real risers are 1-2 m; here a band is 4 m so it reads.
// - In late spring the paddies are flooded: each terrace is a strip of mirror that, at sunset, holds the glow
//   of the sky between dark earth risers; some already carry young green rice. Forest caps the tops.
// - Zhuang villages (Ping'an) sit on the shoulders of the spurs among the terraces: two and three storey wooden
//   stilt houses of dark fir with grey tiled gable roofs, smoke from the kitchens, lit windows at dusk.
// - Mist lies in the valley; the camera tracks slowly along the slope opposite the main terraced mountain.
// - Differs from Yuanyang: evening, green mountainside rings around spurs, wooden villages, no cloud sea.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP, lineGlyph, rampGlyph } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, Tod } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield } from '../kit/terrain.js';
import { Lights, Mesh } from '../kit/mesh.js';
import { house } from '../kit/arch.js';
import { wind } from '../kit/flora.js';
import { figure, flock, smoke } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, noiseP, rng, smooth } from '../kit/core.js';
import { THit, drawTerraced, lit, mirror } from '../kit/china-huanglong-terraces.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SIZE = 2560; // the field repeats every SIZE metres (shapes below are periodic in x with it)
const STEP = 4; // metres of height per terrace
const P = 64; // noise period (lattice units) across the field in x: SIZE / P = 40 m per unit

/** Wrapped x distance (the field repeats every SIZE metres). */
const wx = (dx: number) => dx - SIZE * Math.round(dx / SIZE);
/** Spurs: ridges running down to the stream, each a rounded crest (contours wrap them in U-shaped rings). */
const SPURS = 10;
/** Base relief: the valley stream along x at z = 0, the main terraced mountain north, our slope south. */
function relief(x: number, z: number): number {
  const ux = (x / SIZE) * P;
  if (z >= 0) {
    const q = Math.min(1, z / 1100);
    const rise = 380 * Math.pow(q, 0.9) * (1 - 0.2 * q);
    // spurs: crest lines that wander a little, strongest on the middle slope, dying out at the stream
    let sp = 0;
    const env = smooth(20, 260, z) * (1 - 0.5 * smooth(700, 1050, z));
    if (env > 0) for (let k = 0; k < SPURS; k++) {
      const xk = (k + 0.5) * (SIZE / SPURS) - SIZE / 2 + 60 * Math.sin(z / 170 + k * 2.1);
      const d = wx(x - xk) / (95 + 25 * Math.sin(k * 1.7));
      if (d * d < 9) sp += Math.exp(-d * d) * (0.7 + 0.3 * Math.sin(k * 3.3));
    }
    // knolls on the lower slopes (the "seven stars"): small domes ringed by their own terraces
    let kn = 0;
    if (z < 360) for (let k = 0; k < 7; k++) {
      const kx = -520 + k * 170 + 40 * Math.sin(k * 5.1), kz = 150 + 70 * Math.sin(k * 2.7);
      const dx = wx(x - kx) / 55, dz = (z - kz) / 45;
      kn += Math.exp(-(dx * dx + dz * dz)) * (40 + 15 * Math.sin(k));
    }
    const n = noiseP(ux * 0.5, z / 180 + 3, P / 2) - 0.5;
    let h = rise + 140 * sp * env + kn + 30 * n;
    // the far ranges behind (lower, bluer), closing the view
    h = Math.max(h, (430 + 200 * noiseP(ux * 0.2 + 9, 1.7, P / 4)) * smooth(1080, 1450, z));
    return h * smooth(-10, 60, z) + (1 - smooth(-10, 60, z)) * 2;
  }
  // our slope: rises south to the ridge the camera rides, with its own spurs running down to the stream
  const q = Math.min(1, -z / 650);
  let sp = 0;
  for (let k = 0; k < 8; k++) {
    const xk = (k + 0.25) * (SIZE / 8) - SIZE / 2 + 40 * Math.sin(-z / 140 + k);
    const d = wx(x - xk) / 75;
    sp += Math.exp(-d * d);
  }
  return 2 + 400 * Math.pow(q, 1.05) + 70 * sp * smooth(-30, -200, z) * (1 - smooth(-350, -520, z)) + 25 * (noiseP(ux * 0.5 + 2, -z / 160, P / 2) - 0.5);
}

/** Our slope's village, in the foreground rings the camera looks across. */
const NEAR_V = [400, -180];

const NIGHT = { ...MOODS.night, key: [0.28, 0.32, 0.46], amb: [0.06, 0.07, 0.12], exposure: 1.9, horizon: [0.05, 0.06, 0.12], glow: [0.1, 0.1, 0.16] };

class Longji implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.golden, fogDensity: 0.0008 } },
    { at: 0.18, mood: { ...MOODS.sunset, fogDensity: 0.0009 } },
    { at: 0.32, mood: MOODS.dusk },
    { at: 0.43, mood: MOODS.blue },
    { at: 0.52, mood: NIGHT },
    { at: 0.7, mood: NIGHT },
    { at: 0.8, mood: MOODS.blue },
    { at: 0.9, mood: { ...MOODS.dawn, fogDensity: 0.0009 } },
  ], L, 10, -25, 22);
  private sky: Sky;
  private hf: Heightfield;
  private houses = new Mesh();
  private lights = new Lights(8);
  private path: LoopPath;
  private p = new Float64Array(6);
  private trees: number[] = [];
  private chimneys: number[][] = [];
  private s!: Tod; private tt = 0;
  /** The memorable moment: just before sunset a flare of light runs across the mirrors, paddy after paddy. */
  private flare = 0; private flareX = 0;
  private o3 = [0, 0, 0]; private o4 = [0, 0, 0];
  private lastC = 0; private lastCol = -1; private lastRow = -1;
  private shade = (H: THit) => this.shadeCell(H);
  private wide: boolean;
  private swayK: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 40, minHFov: 56, minVFov: 40 });
    this.wide = this.cam.cyl;
    this.swayK = byAspect(this.cam.aspect, 0.1, 0.22);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 800, cover: 0.45, drift: 1, gain: 0.8 }, { alt: 500, scale: 300, cover: 0.3, drift: 2, gain: 0.6 }] });
    const hf = new Heightfield(512, SIZE / 512, -SIZE / 2, -1100);
    this.hf = hf;
    hf.each((x, z) => relief(x, z));
    hf.paint([{ albedo: [1, 1, 1], ramp: RAMP.foliage }], () => 0, 0.2);
    const r = rng(o.seed * 41 + 5);
    // villages: Ping'an-like clusters on spur shoulders (one big one across the valley, one on our slope below)
    const H = this.houses;
    H.tag = 4; H.loop = L; H.shimmer = 14; H.wave = [0.15, 3, 50, L];
    const village = (cx: number, cz: number, n: number, rad: number, seed: number) => {
      const rr = rng(seed);
      let placed = 0;
      for (let k = 0; k < n * 6 && placed < n; k++) {
        const a = rr() * TAU, d = Math.sqrt(rr()) * rad;
        const x = cx + Math.cos(a) * d * 1.3, z = cz + Math.sin(a) * d * 0.8;
        const y = hf.height(x, z);
        // houses step down the slope: each stands on its own terrace, facing downhill
        const k0 = hf.texel(x, z);
        const ny = Math.sqrt(Math.max(0, 1 - hf.nx[k0] ** 2 - hf.nz[k0] ** 2));
        if (ny < 0.72) continue;
        const yaw = Math.atan2(hf.nx[k0], hf.nz[k0]) + (rr() - 0.5) * 0.3;
        const w = 9 + rr() * 5, dd = 7 + rr() * 3, hh = 6 + rr() * 3.5;
        house(H, x, z, y - 1.5, w, dd, hh, yaw, 'timber', seed + k);
        if (rr() < 0.4) this.chimneys.push([x, y + hh + 2.5, z, seed * 100 + k]);
        placed++;
      }
    };
    village(140, 360, 34, 95, 11);
    village(NEAR_V[0], NEAR_V[1], 22, 70, 23);
    // forest caps on the summits and clumps between the paddies (fir and bamboo: cones and tufts)
    for (let k = 0; k < 2600 && this.trees.length < 700 * 4; k++) {
      const x = (r() - 0.5) * 1700, z = -700 + r() * 1900;
      const y = hf.height(x, z);
      if (z < -150) continue; // keep the camera's own ridge clear
      const top = z > 0 ? smooth(470, 560, y) : smooth(330, 380, y);
      const clump = noiseP(((x / SIZE) * P * 3) % (P * 3), z / 60, P * 3) > 0.72 ? 0.5 : 0;
      if (r() > top + clump) continue;
      this.trees.push(x, y - 0.5, z, 8 + r() * 10);
    }
    // camera: a closed glide along our ridge, high above the valley, looking across at the main mountain
    const PTS: number[][] = [];
    const back = this.wide ? 0 : byAspect(this.cam.aspect, -60, 0);
    for (let k = 0; k < 12; k++) {
      const a = (TAU * k) / 12;
      const x = 260 * Math.sin(a), z = -330 + back + 40 * Math.cos(a);
      PTS.push([x, relief(x, z) + 55 + 12 * Math.sin(2 * a), z]);
    }
    this.path = new LoopPath(PTS);
  }

  /** Terrace index field: the contour of the base relief. */
  private shadeCell(H: THit) {
    const s = this.s, cv = this.cv, tt = this.tt;
    const x = H.x, z = H.z, h = H.y;
    const o = this.o3;
    const C = h;
    const Cp = H.c === this.lastCol && H.r === this.lastRow - 1 ? this.lastC : H.py;
    this.lastC = C; this.lastCol = H.c; this.lastRow = H.r;
    const top = z > 0 ? smooth(500, 580, h) : smooth(350, 400, h);
    const slope = 1 - H.ny;
    const stream = z > -40 && z < 40 && h < 12;
    if (top > 0.5 || slope > 0.75 || stream) {
      // forest, crags, the stream bed
      const al = stream ? STREAMBED : slope > 0.75 ? CRAG : FOREST;
      lit(H, s, al, H.nx, H.ny, H.nz, this.hf.tint[H.k], o);
      cv.tone(o[0], o[1], o[2], s.exposure);
      const res = Math.max(1.5, H.mpr * 1.2);
      const hq = ihash(Math.floor(x / res), Math.floor(z / res), Math.floor(h / res) + 3);
      const keep = 0.3 + cv.tl * 1.5;
      H.glyph = hq > keep ? 0 : rampGlyph(stream ? RAMP.water : RAMP.foliage, cv.tl, hq * 2 - 0.5);
      H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
      H.wR = cv.tr * 0.1; H.wG = cv.tg * 0.1; H.wB = cv.tb * 0.1;
      return;
    }
    H.tag = 10;
    const kq = C / STEP, kI = Math.floor(kq);
    const span = Math.abs(C - Cp) / STEP; // terraces crossed between this row and the row below
    // banks are drawn where a contour line crosses between this row and the one below; far away only every
    // 2nd, 4th, 8th... bank, so the rings around the spurs stay readable lines at any distance
    let lod = 1;
    while (span / lod > 0.24 && lod < 64) lod *= 2;
    const S2 = STEP * lod;
    const bank = Math.floor(C / S2) !== Math.floor(Cp / S2) || (span < 0.3 && kq - kI < 0.06 + slope * 0.15);
    // which paddies are flooded mirrors and which already hold young rice (per terrace and stretch)
    const seg = Math.floor((x * 0.6 + z * 0.8) / 45 + kI * 0.37);
    // most paddies carry rice (green, some ripening gold); only about a third are still open water
    const green = ihash(kI, seg, 3) < 0.94;
    const ripe = ihash(kI >> 2, seg, 11) < 0.14;
    const P2 = 32;
    const rip = noiseP(x / 9 + (P2 * 3 * tt) / L, z / 7 + kI, P2);
    const gl = mirror(H, s, (rip - 0.5) * 0.06, (rip - 0.5) * 0.04, this.o4);
    const m = this.o4;
    const fres = 0.55 + 0.45 * Math.pow(1 - Math.abs(H.vy), 3);
    // each paddy holds its own share of the glow (water depth, angle, mud)
    const fx = (x - this.flareX) / 160;
    const pk = (0.3 + 0.9 * ihash(kI, seg, 7)) * (1 + (this.flare > 0 ? this.flare * 1.6 * Math.exp(-fx * fx) : 0));
    const nk = s.night * 0.05;
    // the mirrors take the sky above them plus the glow near the horizon (paddies tilt and ripple)
    const hz = 0.35 * (1 - s.night * 0.6);
    let wR = ((m[0] * fres + s.horizon[0] * hz) * 2 + 0.015) * pk + nk * 0.6, wG = ((m[1] * fres + s.horizon[1] * hz) * 2 + 0.02) * pk + nk * 0.7, wB = ((m[2] * fres + s.horizon[2] * hz) * 2 + 0.03) * pk + nk;
    if (green) {
      const rc = ripe ? RIPE : RICE;
      lit(H, s, rc, 0, 1, 0, 1.25, o);
      const nr = 0.32 + s.night * 0.21; // moonlit rice keeps its colour in the darkest frame
      wR = wR * 0.07 + (o[0] + rc[0] * nr) * 0.72; wG = wG * 0.07 + o[1] + rc[1] * nr; wB = wB * 0.07 + o[2] + rc[2] * nr;
    }
    lit(H, s, EARTH, H.nx * 0.6, 0.6, H.nz * 0.6, 1, o);
    const eR = o[0], eG = o[1], eB = o[2];
    let glyph: number;
    const fq = 0;
    if (bank) {
      // the earth bank: a dark line following the contour, catching a little rim light
      cv.tone((eR + s.rim[0] * 0.04) * 0.6, (eG + s.rim[1] * 0.04) * 0.6, (eB + s.rim[2] * 0.04) * 0.6, s.exposure);
      glyph = this.bankGlyph(H, x, z);
    } else {
      const g2 = gl * (ihash(Math.floor(x * 1.3), Math.floor(z * 1.3), Math.floor((tt * 30) / L + ihash(Math.floor(x), Math.floor(z), 9)) % 30) > 0.8 ? 1 : 0.15);
      cv.tone(wR + g2, wG + g2 * 0.9, wB + g2 * 0.8, s.exposure);
      if (g2 > 0.3) glyph = g2 > 0.7 ? GL.star : GL.plus;
      else if (green) glyph = rampGlyph(RAMP.grass, cv.tl, ihash(Math.floor(x * 2), Math.floor(z * 2)) - 0.5);
      else if (rip < 0.6 || H.mpr > 2.5 || ihash(Math.floor(x / 2), kI, 5) < 0.5) glyph = 0; // calm mirror: only the wash
      else glyph = rip > 0.7 ? GL.tilde : GL.dash; // a breath of wind ruffles it
    }
    const riser = bank ? 1 : 0;
    H.glyph = glyph; H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
    const wk = riser ? 0.0 : 0.45; void fq;
    H.wR = cv.tr * wk; H.wG = cv.tg * wk; H.wB = cv.tb * wk;
  }

  /** Line glyph along the contour (the bank) on screen, from the surface normal. */
  private bankGlyph(H: THit, x: number, z: number) {
    const cam = this.cam;
    // contour tangent: horizontal and perpendicular to the downhill direction
    const tx = -H.nz, tz = H.nx;
    const ax = tx * cam.rx + tz * cam.rz; // across the screen
    // the tangent's rise on screen: perspective (depth change) plus the slope seen from above
    const af = tx * cam.fx + tz * cam.fz;
    const ay = -af * (H.vy < 0 ? -H.vy : H.vy) * 1.5;
    const g = lineGlyph(ax, ay);
    return g === GL.dash ? (ihash(Math.floor(x / 2), Math.floor(z / 2)) < 0.6 ? GL.under : GL.dash) : g === GL.pipe ? GL.colon : g;
  }

  /** Fir and bamboo on the tops and in clumps: narrow cones (fir) at a distance as ^, near as tiers. */
  private drawTrees(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    const T = this.trees, n = T.length / 4;
    const lk = s.key, am = s.amb;
    cv.curTag = 6;
    for (let i = 0; i < n; i++) {
      const x = T[i * 4], y = T[i * 4 + 1], z = T[i * 4 + 2], h = T[i * 4 + 3];
      if (!cam.project(x, y, z)) continue;
      const bx = cam.sx, by = cam.sy, d = cam.sd, rowsT = h * cam.ppm;
      if (bx < -2 || bx > cv.cols + 2 || by < 0 || by - rowsT > cv.rows) continue;
      cv.tone(TREE[0] * (lk[0] * 0.6 + am[0] * 1.3), TREE[1] * (lk[1] * 0.6 + am[1] * 1.3), TREE[2] * (lk[2] * 0.6 + am[2] * 1.3), s.exposure);
      if (rowsT < 1.5) { cv.put(Math.floor(bx), Math.floor(by - rowsT * 0.5), d, ihash(i, 2) < 0.5 ? GL.caret : GL.star, cv.tr, cv.tg, cv.tb); continue; }
      const sw = wind(x, z, tt, L, 0.7) * h * 0.05 * cam.ppm * 1.5;
      const r0 = Math.max(0, Math.ceil(by - rowsT)), r1 = Math.min(cv.rows - 1, Math.floor(by));
      for (let rr = r0; rr <= r1; rr++) {
        const q = (rr + 0.5 - (by - rowsT)) / rowsT;
        const hw = Math.max(0.5, q * h * 0.22 * cam.ppm * 1.5 * (0.75 + 0.25 * fract(q * 4 + i * 0.37)));
        const cx = bx + sw * (1 - q);
        for (let c = Math.max(0, Math.round(cx - hw)); c <= Math.min(cv.cols - 1, Math.round(cx + hw)); c++) {
          const g = hw <= 0.8 ? GL.caret : c === Math.round(cx - hw) ? GL.slash : c === Math.round(cx + hw) ? GL.back : rampGlyph(RAMP.foliage, cv.tl, ihash(c - Math.round(cx), rr - r0, i) - 0.5);
          cv.put(c, rr, d - 0.2, g, cv.tr, cv.tg, cv.tb);
        }
      }
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.s = s; this.tt = tt;
    const ph = tt / L;
    this.flare = smooth(0.08, 0.12, ph) * (1 - smooth(0.22, 0.27, ph));
    this.flareX = -700 + 1600 * Math.min(1, Math.max(0, (ph - 0.08) / 0.19));
    this.lastCol = -1;
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    // aim across the valley at the terraced mountain, panning with the glide
    const yaw = 0.62 + 0.22 * Math.sin((TAU * tt) / L) + this.swayK * sway(tt, L, 2, 3, 0.4);
    const pitch = -0.16 + 0.05 * sway(tt, L, 1, 2, 1.3);
    cam.set(ex, ey, ez, yaw, pitch);
    this.lights.clear();
    const on = s.lights;
    this.houses.draw(cv, cam, s, tt, this.lights, 0, 0, 0, 0, 1);
    this.drawTrees(cv, cam, s, tt);
    drawTerraced(cv, cam, this.hf, this.shade, { far: 2400, grow: 0.028, minStep: 0.5 });
    // kitchen smoke from the stilt houses, drifting up into the evening
    for (let k = 0; k < this.chimneys.length; k++) {
      const c = this.chimneys[k];
      smoke(cv, cam, tt, L, c[0], c[1], c[2], 22, [0.55 + on * 0.1, 0.52, 0.5], 7, c[3]);
    }
    // a farmer or two walking the banks near our village
    for (let k = 0; k < 4; k++) {
      const a = fract(ihash(k, 9) + ((k & 1 ? 1 : -1) * tt) / L);
      const x = NEAR_V[0] + 110 * Math.cos(TAU * a), z = NEAR_V[1] + 50 * Math.sin(TAU * a);
      figure(cv, cam, s, x, this.hf.height(x, z) + 0.3, z, 1.7, [0.3, 0.26, 0.2], fract((tt * 50) / L + k * 0.3), true, 0);
    }
    const fogO = { density: 0.55, mist: 0.6, mistLo: 10, mistHi: 140, mistScale: 160, mistDrift: 1, height: 500, thin: 1.1, base: 0 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.sky.draw(cv, cam, s, tt);
    const fa = (TAU * tt) / L;
    flock(cv, cam, tt, L, this.wide ? 12 : 8, 300 * Math.sin(fa), 260 + 30 * Math.sin(fa * 2), 200 + 120 * Math.cos(fa), 30, s.night > 0.5 ? [0.4, 0.45, 0.55] : [0.08, 0.07, 0.07], 3);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.2 + 0.04, s.rim[1] * 0.2 + 0.04, s.rim[2] * 0.2 + 0.05], 1, 1.4, 3, [6]);
  }
}

const FOREST = [0.07, 0.2, 0.1], CRAG = [0.3, 0.3, 0.27], STREAMBED = [0.2, 0.24, 0.24];
const EARTH = [0.2, 0.2, 0.1], RICE = [0.3, 0.62, 0.16], RIPE = [0.72, 0.6, 0.18], TREE = [0.08, 0.22, 0.11];
const ids = (str: string) => Uint8Array.from([...str].map((ch) => ch.charCodeAt(0) - 32));
const MIRROR_R = ids(".-~=~=*");
const FAR_R = ids(".:-~=+*");
void clamp01;

export const scene = { id: 'china-longji-terraces', name: 'Longji Rice Terraces', create: (o: SceneOptions) => new Longji(o) } satisfies SceneDef;
