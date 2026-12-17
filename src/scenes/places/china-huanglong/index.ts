// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Huanglong, Songpan, Sichuan; numbers fetched from Wikipedia "Huanglong Scenic
// and Historic Interest Area"; colours, forest and boardwalk recalled from photographs, not fetched):
// - A travertine flow 3.6 km long; its main water body is about 2.5 km long and 30-170 m wide, running down a
//   forested valley of the Minshan from the ancient temple at the top (3,568 m) to the lowest pools (3,230 m):
//   about a 10% grade. Seen from above, the yellow calcite ribbon winding through dark forest is the "yellow
//   dragon" of the name; the Golden Sand Pavement (1.3 km) is its scaled back: thin sheets of water over gold.
// - Thousands of pools held by scalloped calcite dams (the Five-Colour Pool alone has 693, Flamboyant 658,
//   Azalea 400): dams cream to gold, water turquoise, azure, jade and yellow-green by depth and minerals, thin
//   falls over every rim. Here the pools are 10-20 m long (larger than many real ones, so they read as pools).
// - Spruce and fir forest on both slopes, the ancient temple (3,568 m; Wikipedia calls it Buddhist, it is also
//   known as a Taoist temple) with grey tiled roofs and red walls at the head
//   of the pools, and the snow massif of Xuebaoding (5,588 m) behind; a wooden boardwalk with walkers and
//   lamps runs beside the pools. The loop goes golden hour, sunset, dusk, moonlit night, blue hour, dawn.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP, lineGlyph, rampGlyph } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, Tod } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield } from '../kit/terrain.js';
import { wind } from '../kit/flora.js';
import { Lights, Mesh } from '../kit/mesh.js';
import { glazedTile, hall, TILE_COLORS, vermilion, brackets } from '../kit/arch.js';
import { figure, flock, lantern, stroke } from '../kit/cast.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, noise, noiseP, rng, smooth } from '../kit/core.js';
import { THit, drawTerraced, lit, mirror } from '../kit/china-huanglong-terraces.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };

// ---- the valley (x across, z up the valley, y up; metres) -------------------------------------------------
/** Centre line of the travertine ribbon: it winds like a dragon. */
const vc = (z: number) => 85 * Math.sin(z / 190 + 0.4) + 26 * Math.sin(z / 77 + 1.3);
/** Half width of the ribbon. */
const halfW = (z: number) => 62 + 20 * Math.sin(z / 150 + 2) + 10 * Math.sin(z / 61);
/** Zones along z: lower pools, the golden sheet flow (the dragon's back), the upper Five-Colour pools. */
const GOLD0 = -120, GOLD1 = 250, TOP = 330, TEMPLE_Z = 372;
const POOL_STEP = 1.25; // metres of fall per pool
/** Grade of the valley floor (pools are steeper than the golden flow). */
const grade = (z: number) => 0.075 + 0.035 * (1 - smooth(GOLD0 - 60, GOLD0 + 40, z) + smooth(GOLD1 - 40, GOLD1 + 60, z)) - 0.02 * smooth(TOP, TOP + 80, z);
// floor height: integral of the grade, tabulated at create() (module-level tables are not allowed)
const FZ0 = -800, FZ1 = 2600;

const DUSK_NIGHT = { ...MOODS.night, key: [0.3, 0.36, 0.52], amb: [0.06, 0.08, 0.13], exposure: 1.8, horizon: [0.05, 0.06, 0.12] };

class Huanglong implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.golden, fogDensity: 0.0009 } },
    { at: 0.16, mood: { ...MOODS.sunset, fogDensity: 0.0008 } },
    { at: 0.28, mood: MOODS.dusk },
    { at: 0.38, mood: DUSK_NIGHT },
    { at: 0.6, mood: DUSK_NIGHT },
    { at: 0.7, mood: MOODS.blue },
    { at: 0.8, mood: { ...MOODS.dawn, sunElev: 4, fogDensity: 0.0007 } },
    { at: 0.9, mood: { ...MOODS.morning, fogDensity: 0.0009 } },
  ], L, 250, 15, 24);
  private sky: Sky;
  private hf: Heightfield;
  private floorT = new Float32Array(FZ1 - FZ0 + 1);
  private trees: number[] = []; // x, y, z, height, seed
  private temple = new Mesh();
  private lights = new Lights(24);
  private path: LoopPath;
  private p = new Float64Array(6);
  private walk: number[][] = []; // boardwalk polyline (x, y, z)
  private lamps: number[][] = [];
  private lampOn = new Float32Array(32);
  private o3 = [0, 0, 0]; private o4 = [0, 0, 0];
  private s!: Tod; private tt = 0; private wave = 0;
  private shade = (H: THit) => this.shadeCell(H);
  private wide: boolean;
  private aimSway: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 39, minHFov: 56, minVFov: 43 });
    this.wide = this.cam.cyl;
    this.aimSway = byAspect(this.cam.aspect, 12, 30);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 700, cover: 0.4, drift: 1, gain: 0.7 }, { alt: 450, scale: 260, cover: 0.25, drift: 2, gain: 0.5 }] });
    // floor table
    let y = 0;
    for (let z = 0; z <= FZ1 - FZ0; z++) { this.floorT[z] = y; y += grade(z + FZ0); }
    const off = this.floorT[-FZ0];
    for (let z = 0; z <= FZ1 - FZ0; z++) { this.floorT[z] -= off; this.vcT[z] = vc(z + FZ0); this.hwT[z] = halfW(z + FZ0); } // floor(0) = 0
    const hf = new Heightfield(512, 6, -1536, -700);
    this.hf = hf;
    const fl = (z: number) => this.floorAt(z);
    hf.each((x, z) => {
      const dx = Math.abs(x - vc(z)), W = halfW(z);
      let h = fl(z);
      // the ribbon is a little convex (the dragon's back), the valley walls rise steeply to forested ridges
      const inner = dx < W ? 1 - (dx / W) * (dx / W) : 0;
      h += 2.2 * inner;
      // the golden spine (the dragon's back): a low calcite ridge down the middle of the flow
      const gz = smooth(GOLD0 - 40, GOLD0 + 20, z) * (1 - smooth(GOLD1 - 20, GOLD1 + 40, z));
      const gq = Math.abs((x - vc(z)) / W - 0.3 * Math.sin(z / 34)) / 0.5;
      if (gz > 0 && gq < 1) h += 5 * gz * (1 - gq * gq);
      const out = Math.max(0, dx - W);
      h += Math.min(330, Math.pow(out, 1.12) * 0.26) + 110 * smooth(60, 360, out) * (fbm(x / 320, z / 280) - 0.35);
      // the snow massif closing the head of the valley (Xuebaoding stands for the whole range)
      const pz = (z - 2050) / 420, px = (x - vc(2050) - 120) / 900;
      const q = Math.sqrt(px * px + pz * pz);
      if (q < 1.4) {
        const rid = 1 - Math.abs(noise(x / 110, z / 95) * 2 - 1);
        h = Math.max(h, fl(Math.min(z, 1900)) + 980 * Math.pow(Math.max(0, 1 - q / 1.4), 1.25) * (0.72 + 0.28 * rid));
      }
      // keep the field continuous where it wraps (x = +-1536): a high ridge there
      const edge = smooth(1150, 1500, Math.abs(x));
      return h * (1 - edge) + edge * 520;
    });
    hf.paint([{ albedo: [1, 1, 1], ramp: RAMP.foliage }], () => 0, 0.25);
    // flora: spruce and fir on the banks, thinning with height
    const r = rng(o.seed * 17 + 3);
    for (let k = 0; k < 900 && this.trees.length < 420 * 5; k++) {
      const z = -500 + r() * 1500;
      const side = r() < 0.5 ? -1 : 1;
      const x = vc(z) + side * (halfW(z) + 4 + Math.pow(r(), 1.6) * 180);
      const h = hf.height(x, z);
      if (Math.abs(x - vc(z)) < halfW(z) + 2) continue;
      this.trees.push(x, h - 0.5, z, 14 + r() * 16, k);
    }
    // trees standing in the pools (Huanglong's pools run between spruce and fir on calcite islands)
    for (let k = 0; k < 400 && this.trees.length < 520 * 5; k++) {
      const z = 170 + r() * 190;
      const x = vc(z) + (r() - 0.5) * 1.8 * halfW(z);
      if (noise(x / 25 + 9, z / 25) < 0.6) continue;
      this.trees.push(x, fl(z) + 0.8, z, 6 + r() * 8, 900 + k);
    }
    // the temple at the head of the pools: a main hall and a gate hall, grey tiles, red walls
    const T = this.temple;
    T.tag = 4; T.loop = L; T.shimmer = 16; T.wave = [0.18, 3, 60, L];
    const tx = vc(TEMPLE_Z) + 6, ty = fl(TEMPLE_Z) + 2.5;
    const tile = glazedTile(TILE_COLORS.grey, 0.45);
    hall(T, { cx: tx, cz: TEMPLE_Z, y0: ty, bays: 5, bayW: 5, depth: 14, colH: 6.5, roof: 'hipGable', eaves: 2, roofH: 6.5, overhang: 1.9, tile, wall: vermilion(0.9), bracket: brackets(), yaw: 0.05, doors: 3, porch: 1.5 });
    hall(T, { cx: tx - 2, cz: TEMPLE_Z - 26, y0: fl(TEMPLE_Z - 26) + 2.5, bays: 3, bayW: 3.8, depth: 8, colH: 4.5, roof: 'hipGable', eaves: 1, roofH: 4, overhang: 1.3, tile, wall: vermilion(0.9), yaw: 0.05, doors: 1 });
    T.box(tx, ty - 2.5, TEMPLE_Z, 30, 2.5, 18, { albedo: [0.45, 0.44, 0.4], ramp: RAMP.stone }, 0.05, null);
    // boardwalk: along the west bank, a little above the ground, lamps every 36 m
    for (let z = -560; z <= TEMPLE_Z - 30; z += 6) {
      const x = vc(z) - halfW(z) - 5 + 3 * Math.sin(z / 40);
      this.walk.push([x, Math.max(hf.height(x, z), fl(z)) + 1.2, z]);
    }
    for (let k = 0; k < this.walk.length; k += 6) this.lamps.push(this.walk[k]);
    // the camera: a closed circuit above the lower pools, drifting down the valley and climbing back, always
    // looking up the pools towards the temple and the snow
    const P: number[][] = [];
    const back = this.wide ? 60 : byAspect(this.cam.aspect, 80, 0);
    for (let k = 0; k < 12; k++) {
      const a = (TAU * k) / 12;
      const z = -30 - back + 150 * Math.cos(a);
      P.push([vc(z) - 8 + 22 * Math.sin(a), fl(z) + 34 + 8 * Math.cos(a) + 4 * Math.sin(2 * a), z]);
    }
    this.path = new LoopPath(P);
  }

  private floorAt(z: number) {
    const f = z - FZ0;
    if (f <= 0) return this.floorT[0] + (f) * 0.08;
    if (f >= FZ1 - FZ0) return this.floorT[FZ1 - FZ0] + (f - (FZ1 - FZ0)) * 0.06;
    const i = Math.floor(f), a = f - i;
    return this.floorT[i] + (this.floorT[i + 1] - this.floorT[i]) * a;
  }

  /** Contour value of the travertine: pools are bands of constant floor(C / POOL_STEP), rims are scalloped. */
  private contour(x: number, z: number) {
    const n1 = noise(x / 41 + 3.1, z / 35);
    const u = (x - this.vcAt(z)) / 17 + 1.3 * n1;
    const fl = Math.floor(u);
    this.cLobe = fl;
    const fu = u - fl;
    const lobe = 1 - 4 * (fu - 0.5) * (fu - 0.5);
    const n2 = noise(x / 21 + 7.7, z / 18);
    return this.floorAt(z) + (0.45 + 0.4 * n1) * lobe * POOL_STEP * 1.6 + 0.6 * POOL_STEP * n2;
  }

  private shadeCell(H: THit) {
    const s = this.s, tt = this.tt, cv = this.cv;
    const x = H.x, z = H.z;
    const dxv = Math.abs(x - this.vcAt(z)), W = this.hwAt(z) + 4 * (noise(x / 13, z / 13) - 0.5);
    const o = this.o3;
    // lamp light on nearby ground at night
    let lr = 0, lg = 0, lb = 0;
    const lt = this.lights;
    const nearWalk = x - this.vcAt(z) < -(W - 14) || z > TEMPLE_Z - 60;
    if (nearWalk) for (let k = 0; k < lt.n; k++) {
      const q = lt.d, b = k * 7;
      const ddx = x - q[b], ddz = z - q[b + 2];
      const dd2 = ddx * ddx + ddz * ddz, R2 = q[b + 6] * q[b + 6];
      if (dd2 >= R2) continue;
      const w = (1 - dd2 / R2); const w2 = w * w;
      lr += q[b + 3] * w2; lg += q[b + 4] * w2; lb += q[b + 5] * w2;
    }
    if (dxv < W && z < TOP + 40) {
      H.tag = 9;
      // ---- travertine ------------------------------------------------------------------------------
      const gold = smooth(GOLD0 - 30, GOLD0 + 30, z) * (1 - smooth(GOLD1 - 30, GOLD1 + 30, z)) * (1 - smooth(0.18, 0.29, Math.abs((x - this.vcAt(z)) / W - 0.3 * Math.sin(z / 34))));
      const edge = clamp01((W - dxv) / 6);
      const C = this.contour(x, z); this.cLobe0 = this.cLobe;
      const Cp = H.c === this.lastCol && H.r === this.lastRow - 1 ? this.lastC : this.contour(H.px, H.pz);
      this.lastC = C; this.lastCol = H.c; this.lastRow = H.r;
      const step = gold > 0.5 ? POOL_STEP * 0.5 : z > TOP - 230 ? POOL_STEP * 0.75 : POOL_STEP;
      const kq = C / step, fq = kq - Math.floor(kq), kI = Math.floor(kq);
      const span = Math.abs(C - Cp) / step; // pools crossed by this one row
      const lobeId = this.cLobe0;
      const id = ihash(kI, lobeId, 5);
      // ripples and the light running down the flow
      const P = 32;
      const flow = noiseP(kq * 0.7 + (P * 4 * tt) / L, (x - this.vcAt(z)) / 6, P);
      const dragon = this.wave * Math.exp(-Math.pow((z - (TOP - (TOP + 200) * this.wavePos)) / 70, 2));
      // pool hue: deep turquoise / azure / jade, shallow yellow-green and gold; the top pools are the most varied
      const top = smooth(TOP - 260, TOP - 160, z);
      const hue = id < 0.5 - top * 0.1 ? 0 : id < 0.62 ? 1 : id < 0.92 ? 2 : 3;
      // golden calcite shows through the shallow water; only the pool's deep end by the dam is turquoise
      const depth = Math.min(1, Math.pow(1 - fq, 0.85) * (0.85 + 0.24 * ihash(kI, lobeId, 9))) * (1 - gold) * edge;
      const dc = hue === 0 ? DEEP_T : hue === 1 ? DEEP_A : hue === 2 ? DEEP_J : DEEP_Y;
      let aR = SHALLOW[0] + (dc[0] - SHALLOW[0]) * depth, aG = SHALLOW[1] + (dc[1] - SHALLOW[1]) * depth, aB = SHALLOW[2] + (dc[2] - SHALLOW[2]) * depth;
      const rimW = gold > 0.5 ? 0.3 : 0.24, faceW = gold > 0.5 ? 0 : 0.12;
      let kind = fq < rimW ? 1 : fq > 1 - faceW ? 2 : 0; // 0 water, 1 rim crest, 2 dam face with a thin fall
      if (span > 0.55) kind = 3; // several pools in one row: filtered
      if (gold > 0.5 && kind !== 3) kind = fq < rimW ? 1 : 4; // gold sheet flow
      lit(H, s, RIM, 0, 1, 0, 1, o);
      const rimL = this.rimL; rimL[0] = o[0]; rimL[1] = o[1]; rimL[2] = o[2];
      // water: body colour lit from above, the sky mirrored, glints
      const tilt = (flow - 0.5) * 0.12;
      const gl = mirror(H, s, tilt, tilt * 0.6, this.o4);
      const fres = 0.12 + 0.5 * Math.pow(1 - Math.abs(H.vy), 4);
      const kl = s.key, am = s.amb;
      const ky = Math.max(0.2, s.keyDir[1]);
      const lw = 0.6 + 0.4 * flow;
      // mineral water keeps its own hue under coloured light: mostly the light's brightness, a little its tint
      const iR = kl[0] * ky * 0.9 + am[0] * 1.6, iG = kl[1] * ky * 0.9 + am[1] * 1.6, iB = kl[2] * ky * 0.9 + am[2] * 1.6;
      const il = (0.3 * iR + 0.55 * iG + 0.15 * iB) * 0.75;
      const wg = 1.38 + 0.45 * (1 - s.night);
      let R = aR * (il + iR * 0.25) * lw * wg + this.o4[0] * fres + lr * aR;
      let G = aG * (il + iG * 0.25) * lw * wg + this.o4[1] * fres + lg * aG;
      let B = aB * (il + iB * 0.25) * lw * wg + this.o4[2] * fres + lb * aB;
      // moonlit mineral water keeps its colour at night (the darkest frame must still read)
      const nk = s.night * (0.30 + 0.24 * depth);
      R += aR * nk; G += aG * nk; B += aB * nk;
      // Cool mineral pools stay separate from the amber calcite even in shadow.
      const mineral = (1 - gold) * s.night * (0.10 + 0.29 * depth);
      G += 0.27 * mineral;
      B += 0.33 * mineral;
      let glyph: number;
      if (kind === 0) {
        cv.tone(R, G, B, s.exposure);
        const g2 = gl > 0.25 ? gl * (ihash(Math.floor(x * 1.5), Math.floor(z * 1.5), Math.floor(tt * 24 / L + ihash(Math.floor(x), Math.floor(z), 9)) % 24) > 0.86 ? 1 : 0.1) : 0;
        if (g2 > 0.25) { glyph = g2 > 0.6 ? GL.star : GL.plus; cv.tone(R + g2 * 1.2, G + g2 * 1.1, B + g2, s.exposure); }
        // Quiet water between the white lips makes the terraces read as pools.
        else glyph = flow > 0.77 ? GL.tilde : flow > 0.64 ? GL.dot : 0;
      } else if (kind === 1 || kind === 4) {
        // calcite rim: cream-gold, brightest where water spills over; the dragon light runs down it
        const wet = kind === 4 ? 0.6 + 0.4 * flow : 0.8;
        const k1 = (1.35 + dragon * 2.2) * wet;
        const al = kind === 4 ? GOLDSAND : RIM;
        lit(H, s, al, H.nx * 0.5, 1, H.nz * 0.5, k1, o);
        R = o[0] + lr * al[0] + al[0] * nk * 0.8; G = o[1] + lg * al[1] + al[1] * nk * 0.8; B = o[2] + lb * al[2] + al[2] * nk * 0.8;
        if (kind === 4) { const sc = 0.3 + 0.7 * Math.sin(Math.PI * fq); R = R * sc + this.o4[0] * 0.25; G = G * sc + this.o4[1] * 0.25; B = B * sc + this.o4[2] * 0.25; }
        cv.tone(R, G, B, s.exposure);
        if (kind === 1 && H.mpr < 1.2) glyph = this.contourGlyph(x, z, C);
        else if (kind === 4) glyph = fq < 0.18 ? (ihash(lobeId, kI) < 0.5 ? GL.lpar : GL.rpar) : rampGlyph(GOLD_R, cv.tl * (0.45 + 0.8 * flow), (ihash(Math.floor(x), Math.floor(z * 0.7)) - 0.5) * 1.6);
        else glyph = rampGlyph(RAMP.marble, cv.tl, ihash(kI, lobeId) - 0.5);
        if (gl > 0.3) { glyph = GL.star; }
      } else if (kind === 2) {
        // dam face: a thin sheet falling over the rim (white streaks that run down, periodic in the loop)
        const fall = fract((fq - (1 - faceW)) / faceW * 0.5 + (tt * 6) / L + ihash(lobeId, kI) );
        const foam = 0.5 + 0.5 * Math.sin(TAU * fall);
        lit(H, s, RIM, H.nx, 0.5, H.nz - 0.6, 1.0, o);
        const fk = (0.35 + 0.65 * foam) * (0.7 + 0.5 * (s.amb[1] * 2 + s.key[1] * 0.4)) + s.night * 0.08;
        R = o[0] * 0.5 + R * 0.25 + FOAM[0] * fk * 0.45 + lr * 0.6; G = o[1] * 0.5 + G * 0.25 + FOAM[1] * fk * 0.45 + lg * 0.6; B = o[2] * 0.5 + B * 0.25 + FOAM[2] * fk * 0.45 + lb * 0.6;
        cv.tone(R, G, B, s.exposure);
        glyph = foam > 0.6 ? GL.pipe : foam > 0.25 ? GL.bang : GL.colon;
      } else {
        // far: water and rims mixed in the row; the rim share grows with the pools per row
        const rs = Math.min(0.6, 0.35 + span * 0.04) * (1 - gold) + gold * 0.85;
        if (gold > 0.5) { lit(H, s, GOLDSAND, 0, 1, 0, 1.2, o); rimL[0] = o[0]; rimL[1] = o[1]; rimL[2] = o[2]; }
        R = R * (1 - rs) + rimL[0] * rs * (1 + dragon * 2); G = G * (1 - rs) + rimL[1] * rs * (1 + dragon * 2); B = B * (1 - rs) + rimL[2] * rs * (1 + dragon * 2);
        cv.tone(R, G, B, s.exposure);
        glyph = rampGlyph(gold > 0.5 ? GOLD_R : FAR_R, cv.tl, (ihash(kI, lobeId, 3) - 0.5) * 1.4 + (flow - 0.5) * 1.2);
        if (gl > 0.35 && flow > 0.6) glyph = GL.plus;
      }
      H.glyph = glyph; H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
      const wk = kind === 0 ? 0.64 : kind === 3 ? 0.35 : 0.2;
      H.wR = cv.tr * wk; H.wG = cv.tg * wk; H.wB = cv.tb * wk;
      return;
    }
    // ---- forest, rock, snow -------------------------------------------------------------------------
    const h = H.y, fz = this.floorAt(Math.min(z, 1900));
    const rel = h - fz;
    const slope = 1 - H.ny;
    const snow = rel < 300 ? 0 : smooth(380, 480, rel + 60 * (noise(x / 90, z / 90) - 0.5)) * (slope < 0.75 ? 1 : 0.6);
    const rock = clamp01(smooth(0.55, 0.75, slope) + smooth(300, 380, rel) * 0.8) * (1 - snow);
    const al = snow > 0.5 ? SNOW : rock > 0.5 ? ROCK : FOREST;
    const tint = this.hf.tint[H.k];
    lit(H, s, al, H.nx, H.ny, H.nz, tint * (1 + (snow > 0.5 ? this.wave * 0.5 : 0)), o);
    let R = o[0] + lr * al[0] * 0.6, G = o[1] + lg * al[1] * 0.6, B = o[2] + lb * al[2] * 0.6;
    if (snow > 0.5) { const nk = s.night * 0.1; R += nk * 0.8; G += nk * 0.9; B += nk * 1.2; }
    cv.tone(R, G, B, s.exposure);
    const res = Math.max(1.5, H.mpr * 1.2);
    const hq = ihash(Math.floor(x / res), Math.floor(z / res), Math.floor(h / res) + 7);
    let glyph: number;
    if (snow > 0.5 || rock > 0.5) {
      // the hatch letter re-picks 8 times per loop, staggered per texel (no letter holds on the big faces)
      if (slope > 0.5 && fract(hq + (8 * this.tt) / L) < 0.45) {
        const sideN = H.nx * this.cam.rx + H.nz * this.cam.rz;
        glyph = Math.abs(sideN) < 0.25 ? GL.pipe : sideN > 0 ? GL.back : GL.slash;
      } else glyph = rampGlyph(snow > 0.5 ? RAMP.marble : RAMP.rock, cv.tl, hq - 0.5);
    } else {
      // conifer forest: spiky tops at a distance, clumps up close
      // sparse letters on the dark forest: negative space, the ribbon stays the brightest thing
      const keep = 0.25 + cv.tl * 1.4;
      glyph = hq > keep ? 0 : hq < 0.12 && H.mpr > 0.6 ? GL.caret : rampGlyph(RAMP.foliage, cv.tl, hq * 2 - 0.5);
    }
    H.glyph = glyph; H.R = cv.tr; H.G = cv.tg; H.B = cv.tb;
    const wk = snow > 0.5 ? 0.22 : 0.1;
    H.wR = cv.tr * wk; H.wG = cv.tg * wk; H.wB = cv.tb * wk;
  }

  /** Line glyph that follows the rim (the contour) on screen. */
  private contourGlyph(x: number, z: number, C: number) {
    const e = 0.8;
    const gx = this.contour(x + e, z) - C, gz = this.contour(x, z + e) - C;
    // tangent along the rim (horizontal, perpendicular to the gradient)
    const tx = -gz, tz = gx;
    const cam = this.cam;
    // screen direction: right component and the perspective drop of the tangent
    const xr = tx * cam.rx + tz * cam.rz;
    const zf = tx * cam.fx + tz * cam.fz;
    const dxs = xr, dys = zf * 0.25 * Math.sign(-cam.fy || 1);
    const g = lineGlyph(dxs, dys);
    return g === GL.dash ? (ihash(Math.floor(x), Math.floor(z)) < 0.5 ? GL.dash : GL.tilde) : g === GL.pipe ? GL.rpar : g;
  }

  /** Spruce and fir: narrow cones of stacked tiers, edges in slashes, lit on the key side, swaying a little. */
  private drawSpruces(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    const T = this.trees, n = T.length / 5;
    const kx = s.keyDir[0], kz = s.keyDir[2];
    const side = kx * cam.rx + kz * cam.rz; // key light from screen right (+) or left (-)
    const lk = s.key, am = s.amb, rm = s.rim;
    cv.curTag = 6;
    for (let i = 0; i < n; i++) {
      const x = T[i * 5], y = T[i * 5 + 1], z = T[i * 5 + 2], h = T[i * 5 + 3], sd = T[i * 5 + 4];
      const dx = x - cam.ex, dz = z - cam.ez;
      if (dx * dx + dz * dz > 1.2e6) continue;
      if (!cam.project(x, y, z)) continue;
      const bx = cam.sx, by = cam.sy, d = cam.sd, ppm = cam.ppm;
      const rowsT = h * ppm;
      if (bx < -rowsT || bx > cv.cols + rowsT || by < 0 || by - rowsT > cv.rows) continue;
      const sw = wind(x, z, tt, L, 0.6) * h * 0.04;
      const ty = by - rowsT, txs = bx + sw * ppm * 1.5;
      const id = sd * 131 + 7;
      if (rowsT < 1.6) {
        cv.tone(SPRUCE[0] * (lk[0] * 0.5 + am[0]), SPRUCE[1] * (lk[1] * 0.5 + am[1]), SPRUCE[2] * (lk[2] * 0.5 + am[2]), s.exposure);
        cv.put(Math.floor(txs), Math.floor(ty + 0.5), d, GL.caret, cv.tr, cv.tg, cv.tb);
        continue;
      }
      const r0 = Math.max(0, Math.ceil(ty)), r1 = Math.min(cv.rows - 1, Math.floor(by));
      for (let r = r0; r <= r1; r++) {
        const q = (r + 0.5 - ty) / rowsT; // 0 at the tip, 1 at the foot
        const cx = bx + (txs - bx) * (1 - q);
        const trunk = q > 0.9;
        const tier = 0.72 + 0.28 * fract(q * (4 + (sd % 3)) + ihash(sd, 1));
        const hw = trunk ? 0.3 : Math.max(0.5, q * h * 0.21 * tier * ppm * 1.5);
        const c0 = Math.max(0, Math.round(cx - hw)), c1 = Math.min(cv.cols - 1, Math.round(cx + hw));
        for (let c = c0; c <= c1; c++) {
          const u = (c + 0.5 - cx) / (hw + 0.01); // -1..1 across
          const lt = 0.35 + 0.65 * Math.max(0, u * side + 0.3);
          const edge = Math.abs(u) > 0.7;
          const rimk = edge ? Math.max(0, -u * side) * 0.6 : 0;
          const R = (SPRUCE[0] * (lk[0] * lt * 0.8 + am[0] * 1.2) + rm[0] * rimk * 0.3), G = (SPRUCE[1] * (lk[1] * lt * 0.8 + am[1] * 1.2) + rm[1] * rimk * 0.3), B = (SPRUCE[2] * (lk[2] * lt * 0.8 + am[2] * 1.2) + rm[2] * rimk * 0.3);
          cv.tone(trunk ? R * 0.7 : R, trunk ? G * 0.6 : G, trunk ? B * 0.5 : B, s.exposure);
          let g: number;
          if (trunk) g = GL.pipe;
          else if (c === c0 && hw > 0.8) g = GL.slash;
          else if (c === c1 && hw > 0.8) g = GL.back;
          else if (hw <= 0.8) g = GL.caret;
          else g = rampGlyph(RAMP.foliage, cv.tl, ihash(Math.round(u * 3), Math.round(q * rowsT), id) - 0.5);
          if (cv.put(c, r, d - 0.3, g, cv.tr, cv.tg, cv.tb)) cv.washSet(r * cv.cols + c, cv.tr * 0.08, cv.tg * 0.08, cv.tb * 0.08);
        }
      }
    }
  }

  private wavePos = 0;
  private rimL = [0, 0, 0];
  private cLobe = 0; private cLobe0 = 0;
  private vcT = new Float32Array(FZ1 - FZ0 + 1); private hwT = new Float32Array(FZ1 - FZ0 + 1);
  private vcAt(z: number) { const f = Math.min(FZ1 - FZ0 - 1, Math.max(0, z - FZ0)), i = f | 0; return this.vcT[i] + (this.vcT[i + 1] - this.vcT[i]) * (f - i); }
  private hwAt(z: number) { const f = Math.min(FZ1 - FZ0 - 1, Math.max(0, z - FZ0)), i = f | 0; return this.hwT[i] + (this.hwT[i + 1] - this.hwT[i]) * (f - i); }
  private lastC = 0; private lastCol = -1; private lastRow = -1;

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.s = s; this.tt = tt;
    // the memorable moment: just after golden hour starts, a band of light runs down the golden dragon
    const ph = tt / L;
    const wv = smooth(0.02, 0.06, ph) * (1 - smooth(0.2, 0.25, ph));
    this.wave = wv; this.wavePos = clamp01((ph - 0.03) / 0.2);
    this.path.at(ph, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    const az = this.p[2] + 288 + 34 * sway(tt, L, 1, 2);
    const tx = vc(az) + this.aimSway * sway(tt, L, 1, 3, 0.7), ty = this.floorAt(az) + 1.5 + 13 * sway(tt, L, 2, 5, 2);
    cam.lookAt(ex, ey, ez, tx, ty, az);
    // three monitors: the cylindrical view is short, so tip it up to keep the snow peak in the frame
    if (this.wide) cam.set(ex, ey, ez, cam.yaw, cam.pitch + 0.09);
    this.lights.clear();
    const on = s.lights;
    // lamps along the boardwalk and lanterns at the temple
    for (let k = 0; k < this.lamps.length; k++) {
      const p = this.lamps[k];
      lantern(cv, cam, s, null, p[0], p[1] + 1.6, p[2], 0.45, on, [1, 0.66, 0.32], 0.04 * Math.sin((TAU * 5 * tt) / L + k), 30 + k);
      if (on > 0.05) this.lights.add(p[0], p[1] + 1.6, p[2], 0.55 * on, 0.36 * on, 0.16 * on, 16);
    }
    const tz = TEMPLE_Z - 6.5, txx = vc(TEMPLE_Z) + 6;
    for (let k = -2; k <= 2; k++) {
      lantern(cv, cam, s, this.lights, txx + k * 4.2, this.floorAt(TEMPLE_Z) + 8.2, tz, 0.7, on, [1, 0.25, 0.1], 0.05 * Math.sin((TAU * 7 * tt) / L + k), 60 + k);
    }
    this.temple.draw(cv, cam, s, tt, this.lights, 0, 0, 0, 0, 1);
    // boardwalk rails and walkers
    const wc = 0.6 + 0.6 * (s.amb[0] + s.key[0] * 0.4);
    for (let k = 1; k < this.walk.length; k++) {
      const a = this.walk[k - 1], b = this.walk[k];
      if (Math.abs(a[2] - ez) > 700) continue;
      stroke(cv, cam, a[0], a[1], a[2], b[0], b[1], b[2], 0.34 * wc + 0.3 * on, 0.22 * wc + 0.18 * on, 0.13 * wc + 0.06 * on);
      stroke(cv, cam, a[0], a[1] + 1, a[2], b[0], b[1] + 1, b[2], 0.26 * wc, 0.17 * wc, 0.1 * wc);
    }
    const nW = this.walk.length;
    for (let k = 0; k < 9; k++) {
      // walkers stroll up and down the boardwalk (a closed lap each loop)
      const dir = k & 1 ? 1 : -1;
      const q = fract(ihash(k, 3) + (dir * (1 + (k % 2)) * tt) / L);
      const fi = q * (nW - 1), i0 = Math.floor(fi), a = fi - i0;
      const A = this.walk[i0], B = this.walk[Math.min(nW - 1, i0 + 1)];
      const px = A[0] + (B[0] - A[0]) * a + 0.6, py = A[1] + (B[1] - A[1]) * a, pz = A[2] + (B[2] - A[2]) * a;
      figure(cv, cam, s, px, py, pz, 1.7, k % 3 === 0 ? [0.55, 0.18, 0.14] : [0.22, 0.24, 0.3], fract((tt * 40) / L + k * 0.3), false, 0);
    }
    this.drawSpruces(cv, cam, s, tt);
    drawTerraced(cv, cam, this.hf, this.shade, { far: 2600, grow: 0.024, minStep: 0.4 });
    const fogO = { density: 0.5, mist: 0.35, mistLo: 20, mistHi: 140, mistScale: 140, mistDrift: 1, height: 900, thin: 1.2, base: 0 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.sky.draw(cv, cam, s, tt);
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.6] : [0.1, 0.1, 0.12];
    flock(cv, cam, tt, L, this.wide ? 12 : 7, vc(450) + 150 * Math.sin(fa), this.floorAt(450) + 90 + 20 * Math.sin(fa * 1.5), 420 + 120 * Math.cos(fa), 30, bc, 4);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.22 + 0.04, s.rim[1] * 0.22 + 0.05, s.rim[2] * 0.22 + 0.06], 1, 1.4, 3, [6]);
  }
}

const DEEP_T = [0.04, 0.6, 0.62], DEEP_A = [0.06, 0.34, 0.85], DEEP_J = [0.1, 0.55, 0.36], DEEP_Y = [0.45, 0.62, 0.16];
const SHALLOW = [0.92, 0.72, 0.3];
const FOAM = [0.95, 1.0, 1.0];
const RIM = [1.0, 0.8, 0.46], GOLDSAND = [1.0, 0.62, 0.16];
const SPRUCE = [0.08, 0.24, 0.17];
const FOREST = [0.07, 0.2, 0.14], ROCK = [0.42, 0.42, 0.44], SNOW = [0.86, 0.9, 1.0];
const ids = (str: string) => Uint8Array.from([...str].map((ch) => ch.charCodeAt(0) - 32));
const GOLD_R = ids(".:;=*%#");
const FAR_R = ids(".:~=+*%");
void fract;

export const scene = { id: 'china-huanglong', name: 'Huanglong', create: (o: SceneOptions) => new Huanglong(o) } satisfies SceneDef;
