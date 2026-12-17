// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Three Gorges of the Yangtze; facts from Wikipedia "Three Gorges", "Wu Gorge",
// "Goddess Peak" and Yangtze cruise write-ups):
// - Qutang (8 km), Wu (45 km) and Xiling (66 km) gorges: a broad, slow, olive-green river (since the dam about
//   175 m above sea level, 150-300 m wide in Wu Gorge) between limestone walls that fall sheer into the water,
//   with horizontal bedding, vertical joints and dark rain streaks, then forested slopes up to ridges about
//   1,000 m above the river and peaks behind; spurs interlock at each bend, so the view ahead is closed by a wall.
// - The twelve peaks of Wu Gorge with Goddess Peak (Shennu Feng): a slim rock pillar on the north ridge.
// - Thin cascades down the gullies after rain. (The gorge's hanging coffins were tried and dropped: at any
//   distance the glide allows they are a few cells and do not read.)
// - Traffic: white river cruise ships of 4-5 decks (about 100 m), dark cargo barges, a wooden junk; channel
//   marker lights along both banks (red on one side, white on the other) that blink at night.
// - Weather: morning fog lying in the gorge (ink-wash greys), cloud on the peaks, monkeys and birds; here the loop
//   runs from foggy morning through golden light and sunset to a moonlit night with lit ships, then dawn.
// - Xiling Gorge view from below the Three Gorges Dam. The concrete spillway, cranes and tailwater
//   are modelled as a compact section fitted to the scene's river width.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings } from '../kit/water.js';
import { Mesh, Lights, mat, windowGrid } from '../kit/mesh.js';
import { bargeMesh, flock, glowPoint, junkMesh, stroke, wake } from '../kit/cast.js';
import { TAU, fract, ihash, loopTime, noiseP, rng } from '../kit/core.js';
import { terrainTexture } from '../kit/china-three-gorges-texture.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.58, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
/** The world repeats every P metres along the river (the heightfield's period): one loop travels it once. */
const P = 4096;
const K = TAU / P;
/** River centre line and width, periodic in z. */
const riverX = (z: number) => 300 * Math.sin(K * z) + 140 * Math.sin(2 * K * z + 1.0) + 50 * Math.sin(3 * K * z + 2.2);
const riverW = (z: number) => 340 + 70 * Math.sin(3 * K * z + 0.4);
/** Periodic noise along the river: s must divide P (and P / s <= 256, so s >= 16). */
const pn = (z: number, y: number, s: number) => noiseP(z / s, y, P / s);
/** Centre of the camera's glide (z), and the ships' tracks: [from, to] relative to it, phase, place across the river. */
const Z0 = 1300;
const DAM_Z = Z0 + 545;
const DAM_X = riverX(DAM_Z);
// the cruise ship passes close on the left in golden light (loop phase 0.25), the barges at night
const TRACKS = [[1700, -500, 0.52, -0.22], [-400, 1700, 0.44, 0.2], [-450, 900, 0.0, 0.3]];

const MIST = { ...MOODS.mist, fogDensity: 0.0013, key: [0.95, 0.95, 0.88], amb: [0.2, 0.23, 0.23] };
const NIGHT = { ...MOODS.night, key: [0.85, 0.92, 1.25], amb: [0.17, 0.18, 0.27], horizon: [0.09, 0.1, 0.17], glow: [0.12, 0.13, 0.18], rim: [0.5, 0.6, 0.85], fog: [0.16, 0.18, 0.26], fogDensity: 0.0009, exposure: 1.7 };

class ThreeGorges implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: MIST },
    { at: 0.13, mood: { ...MOODS.morning, fogDensity: 0.0011, amb: [0.16, 0.19, 0.24] } },
    { at: 0.3, mood: { ...MOODS.golden, fogDensity: 0.001 } },
    { at: 0.42, mood: MOODS.sunset },
    { at: 0.52, mood: MOODS.dusk },
    { at: 0.62, mood: NIGHT },
    { at: 0.84, mood: { ...MOODS.blue, exposure: 1.25 } },
    { at: 0.93, mood: { ...MOODS.dawn, fogDensity: 0.0012 } },
  ], L, 70, -55, 38);
  private sky: Sky;
  private hf: Heightfield;
  private water = new Water({ level: 0, body: [0.18, 0.29, 0.16], ripple: 0.5, scale: 9, streak: 0.8, reflect: 0.6, glitter: 0.3 });
  private rings = makeRings(48);
  private lights = new Lights(24);
  private cruise = cruiseShip();
  private dam = spillway();
  private barge = bargeMesh(70, 12);
  private junk = junkMesh(20, [0.5, 0.28, 0.14]);
  private falls: number[][][] = [];
  private town = new Mesh();
  private markers: number[][] = [];
  private tmp = [0, 0];
  private aimSway: number;
  private goddess = [0, 0, 0];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 50, minHFov: 54, minVFov: 40 });
    this.aimSway = byAspect(this.cam.aspect, 30, 90);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1300, scale: 700, cover: 0.45, drift: 1 }, { alt: 700, scale: 260, cover: 0.3, drift: 2, gain: 0.5 }] });
    const hf = new Heightfield(512, 8, -2048, 0);
    this.hf = hf;
    hf.each((x, z) => groundAt(x, z));
    // A slender peak on the left bank above the spillway.
    const gz = Z0 + 1200, gx = riverX(gz) - 170 - 100;
    const gb = hf.height(gx, gz);
    // a rock column on a shoulder, leaning a little and tapering to a rounded head
    hf.stamp(gx, gz, 46, (q, ang) => { const w = q * (1 + 0.25 * Math.cos(ang)); return w < 1 ? gb + 200 * Math.pow(1 - Math.pow(w, 1.4), 0.55) : -1e9; });
    this.goddess = [gx, gb + 200, gz];
    hf.paint([
      { ...TERRAIN_MATS.limestone, albedo: [0.56, 0.53, 0.47], hatch: 0.55 },
      { ...TERRAIN_MATS.forest, albedo: [0.15, 0.3, 0.15] },
      { ...TERRAIN_MATS.rock, albedo: [0.44, 0.4, 0.34], hatch: 0.6 },
      { ...TERRAIN_MATS.grass, albedo: [0.3, 0.36, 0.2] },
    ], (x, z, h, slope) => {
      // forest clothes the slopes; bare limestone only on the sheerest walls (rock bands come from the texture)
      if (slope > 0.86) return ihash(Math.floor(z / 40), Math.floor(h / 60)) < 0.6 ? 0 : 2;
      return h > 700 && ihash(Math.floor(x / 30), Math.floor(z / 30)) < 0.3 ? 3 : 1;
    }, 0.2);
    // limestone bedding (horizontal bands) and rain streaks (vertical) in the tint, keyed to world position
    for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
      const k = j * 512 + i, h = hf.h[k];
      const z = j * 8, x = -2048 + i * 8;
      const band = 0.84 + 0.16 * Math.sin(h / 9 + 2 * Math.sin(z / 300));
      const streak = 1;
      hf.tint[k] *= band * streak;
    }
    // a river town on the south bank (the white tower blocks of the relocated towns, Wushan or Fengjie type),
    // stepped up the slope; windows light at dusk. The site is one the glide sees at every sampled moment.
    {
      const r = rng(o.seed * 41 + 9);
      const wall = mat([0.86, 0.86, 0.83], RAMP.plaster, {
        wash: 0.14, emit: [0.16, 0.16, 0.15],
        shade: (f) => {
          if (f.ny > 0.5) return;
          if (windowGrid(f, 3.2, 3, 0.75, [1, 0.86, 0.6])) return;
          // by day: dark window rows keyed to the face, so the blocks read as flats
          if (f.cpm * 3 >= 1.6 && fract(f.v / 3) < 0.35) { f.glyph = f.uGlyph; f.oR *= 0.55; f.oG *= 0.55; f.oB *= 0.6; }
        },
      });
      const roof = mat([0.55, 0.52, 0.5], RAMP.stone, { wash: 0.08 });
      this.town.tag = 5; this.town.loop = L; this.town.shimmer = 12;
      for (let k = 0; k < 26; k++) {
        const z = Z0 + 560 + r() * 360, e = 10 + Math.pow(r(), 1.4) * 110;
        const x = riverX(z) + riverW(z) / 2 + e;
        const w = 12 + r() * 10, d = 12 + r() * 8, h = 18 + r() * 40;
        let base = 1e9;
        for (const [ax, az] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) base = Math.min(base, hf.height(x + ax, z + az));
        this.town.box(x, Math.max(0.5, base) - 2, z, w, h + 2, d, wall, 0, roof);
      }
    }
    // cascades down gullies: polylines over the cliff face from the rim to the water
    for (const [z, side, top] of [[Z0 + 700, -1, 160], [Z0 + 1150, 1, 200], [Z0 + 1800, -1, 140], [Z0 + 2300, 1, 180]]) {
      const pts: number[][] = [];
      for (let y = top; y >= 0; y -= 6) pts.push([this.faceX(z, side, y) - side * 1.5, y, z]);
      this.falls.push(pts);
    }
    // channel markers every 256 m: red on the south (right) bank, white on the north
    for (let k = 0; k < 16; k++) for (const side of [-1, 1]) {
      const z = k * 256 + (side > 0 ? 128 : 0);
      this.markers.push([riverX(z) + side * (riverW(z) / 2 - 6), 5, z, side]);
    }
  }

  /** x of the cliff face at height y on one side (side -1 north/left, +1 south/right) at z. */
  private faceX(z: number, side: number, y: number) {
    let x = riverX(z) + side * riverW(z) / 2;
    for (let k = 0; k < 200 && this.hf.height(x, z) < y; k++) x += side * 1;
    return x;
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    // Glide on a closed track below the spillway, looking upriver.
    const a = (TAU * tt) / L;
    const ez = Z0 + 236 + 43 * Math.cos(a);
    const ex = riverX(ez) + 52 * Math.sin(a);
    const ey = 52 + 8 * sway(tt, L, 2, 5, 1.2);
    cam.lookAt(ex, ey, ez, DAM_X + this.aimSway * 0.38 * sway(tt, L, 1, 3, 2.1),
      76 + 11 * sway(tt, L, 2, 3, 0.7), DAM_Z);
    this.lights.clear();
    this.rings.n = 0;
    const night = s.lights;
    const tmp = this.tmp;

    // ---- ships on tracks along the river: each fades in far ahead (in the fog) and leaves behind the camera
    // (the junk of TRACKS[2] was dropped: from the upper deck it read as a black box, not a boat)
    for (let k = 0; k < 2; k++) {
      const tr = TRACKS[k];
      const posAt = (u: number, out: number[]) => {
        const f = fract(u / L + tr[2]);
        const zz = Z0 + tr[0] + (tr[1] - tr[0]) * f;
        out[0] = riverX(zz) + riverW(zz) * tr[3]; out[1] = zz;
      };
      const f = fract(tt / L + tr[2]);
      const fade = Math.min(1, f / 0.1, (1 - f) / 0.1);
      posAt(tt, tmp);
      const sx = tmp[0], sz = tmp[1];
      posAt(tt + 0.5, tmp);
      const yaw = Math.atan2(tmp[0] - sx, tmp[1] - sz);
      if (fade > 0.03) {
        const gain = fade;
        if (k === 0) this.cruise.draw(cv, cam, s, tt, this.lights, sx, 0, sz, yaw, 3, gain);
        else if (k === 1) for (let b = 0; b < 2; b++) this.barge.draw(cv, cam, s, tt, this.lights, sx - Math.sin(yaw) * b * 76, 0, sz - Math.cos(yaw) * b * 76, yaw, 7 + b, gain);
        else this.junk.draw(cv, cam, s, tt, this.lights, sx, 0.1 * Math.sin((TAU * 19 * tt) / L), sz, yaw, 11, gain);
        const nk = night * fade;
        if (nk > 0.05) {
          // masthead and port lights (a lantern on the junk)
          if (k < 2) {
            glowPoint(cv, cam, sx, k ? 9 : 24, sz, GL.star, 1 * nk, 0.95 * nk, 0.85 * nk, 2, 0.4);
            glowPoint(cv, cam, sx - 9 * Math.cos(yaw), 8, sz, GL.dot, 1 * nk, 0.15 * nk, 0.1 * nk, 1.5, 0.4);
            this.lights.add(sx, 14, sz, 0.8 * nk, 0.7 * nk, 0.5 * nk, 90);
          } else glowPoint(cv, cam, sx, 4, sz - 6 * Math.cos(yaw), GL.o, 1 * nk, 0.6 * nk, 0.25 * nk, 3, 0.5);
        }
      }
      wake(this.rings, posAt, tt, 6, 2, k === 2 ? 0.7 : 1.1);
    }

    this.town.draw(cv, cam, s, tt, this.lights, 0, 0, 0, 0, 0, 0.12);
    this.dam.draw(cv, cam, s, tt, undefined, DAM_X, 0, DAM_Z);
    // A cruise ship on the reach below the dam.
    {
      const shipAhead = (u: number, out: number[]) => {
        const a2 = (TAU * u) / L, cz = Z0 + 236 + 43 * Math.cos(a2);
        const zz = cz + 150 + 25 * Math.sin(a2 + 0.6);
        out[0] = riverX(zz) - riverW(zz) * 0.18; out[1] = zz;
      };
      shipAhead(tt, tmp);
      const sx = tmp[0], sz = tmp[1];
      // The bow follows the bend toward the dam.
      const yaw = Math.atan2(riverX(sz + 40) - riverX(sz - 40), 80) - 0.21;
      this.cruise.draw(cv, cam, s, tt, this.lights, sx, 0, sz, yaw, 5, 1.65);
      if (night > 0.05) {
        glowPoint(cv, cam, sx, 26, sz, GL.star, night, 0.95 * night, 0.85 * night, 2, 0.4);
        glowPoint(cv, cam, sx + 9.5 * Math.cos(yaw), 8, sz, GL.dot, 0.15 * night, 1 * night, 0.3 * night, 1.5, 0.4);
        this.lights.add(sx, 14, sz, 0.8 * night, 0.7 * night, 0.5 * night, 90);
      }
      wake(this.rings, (u, out) => { shipAhead(u, out); }, tt, 6, 2, 1.2);
    }
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 4200, grow: 0.016, wave: [0.29, 5, 500, L], tt, L, shimmer: 28, rimGain: 1.4 });

    // cascades: white threads running down the gullies (brighter after the fog, moonlit at night)
    const fk = 0.55 + 0.45 * (1 - s.night * 0.5);
    for (let f = 0; f < this.falls.length; f++) {
      const pts = this.falls[f];
      const dz = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const q = fract(i / 7 - (8 * tt) / L + f * 0.3);
        const k = (0.3 + 0.7 * q * q) * fk;
        const c = [0.75 * k + 0.1, 0.8 * k + 0.1, 0.82 * k + 0.12];
        if (!cam.project(a[0], a[1], a[2] + dz)) continue;
        const d0 = cam.sd - 2;
        const sx0 = cam.sx, sy0 = cam.sy;
        if (!cam.project(b[0], b[1], b[2] + dz)) continue;
        const n = Math.max(1, Math.ceil(Math.abs(cam.sy - sy0)));
        for (let j = 0; j < n; j++) {
          const u = j / n;
          const r0 = Math.floor(sy0 + (cam.sy - sy0) * u), c0 = Math.floor(sx0 + (cam.sx - sx0) * u);
          const ii = r0 * cv.cols + c0;
          if (r0 < 0 || c0 < 0 || r0 >= cv.rows || c0 >= cv.cols || cv.z[ii] < d0 - 30) continue;
          cv.put(c0, r0, d0, q > 0.7 ? GL.pipe : GL.colon, c[0], c[1], c[2]);
          cv.washAdd(ii, c[0] * 0.12, c[1] * 0.12, c[2] * 0.12);
        }
      }
    }
    // channel markers on the banks: blink, light the water at night
    for (let k = 0; k < this.markers.length; k++) {
      const m = this.markers[k];
      const z = m[2];
      if (z - ez > 2400 || z - ez < -400) continue;
      const on = fract((tt * 30) / L + ihash(k, 4)) < 0.5 ? 1 : 0.25;
      const red = m[3] > 0;
      const v = (0.3 + 0.9 * night) * on;
      stroke(cv, cam, m[0], 0, z, m[0], 4.2, z, 0.3, 0.3, 0.3);
      glowPoint(cv, cam, m[0], m[1], z, on > 0.5 ? GL.star : GL.dot, (red ? 1 : 0.9) * v, (red ? 0.18 : 0.95) * v, (red ? 0.1 : 0.85) * v, 1.5 * night + 0.5, 0.45);
    }

    const fogO = { density: 1, mist: 1, mistLo: 10, mistHi: 230, mistScale: 220, mistDrift: 1, height: 500, thin: 1.4, drop: 0.8 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    // after the fog, so far cells keep plain symbols (the fog's thinning map would turn them into brackets)
    terrainTexture(cv, cam, this.hf, { kinds: ['rock', 'foliage', 'rock', 'grass'], bed: 16, joint: 1e9, smooth: 1, smoothR: 2, rockRamp: '.,:;~*x%&@', bands: { period: 58, width: 0.2, warp: 16, color: [0.62, 0.58, 0.5] }, cut: 0.1 + 0.03 * s.night, shimmer: 12, tt, L });
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // birds circling in the gorge
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.6] : [0.1, 0.11, 0.1];
    flock(cv, cam, tt, L, cv.cols > 300 ? 14 : 9, riverX(ez + 420) + 120 * Math.sin(fa), 160 + 40 * Math.sin(fa * 1.5), ez + 420 + 80 * Math.cos(fa), 45, bc, 5);
    atmosphere(cv, cam, s, tt, L, fogO);
    // light shafts down the gorge when the sun is low and ahead
    if (this.sky.lightVis > 0.2 && s.night < 0.5) rays(cv, this.sky.lightX, this.sky.lightY, tt, L, 0.12 * this.sky.lightVis, [s.glow[0], s.glow[1], s.glow[2]], 50);
    cv.outline([s.rim[0] * 0.22 + 0.05, s.rim[1] * 0.22 + 0.06, s.rim[2] * 0.22 + 0.07], 1, 1.3, 2, [3]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 5) | (1 << 6) | (1 << 10));
  }
}

/** Ground height: river bed, a low sheer cliff, steep forested slopes and rock ribs up to the peaks (periodic in z). */
function groundAt(x: number, z: number) {
  const w = riverW(z);
  const e = Math.abs(x - riverX(z)) - w / 2;
  const side = x > riverX(z) ? 1 : 0;
  if (e < 0) return -25;
  // the sheer foot: low most of the way, Kuimen-like walls where it rises
  const H1 = 25 + 120 * Math.pow(pn(z, 3.1 + side * 7, 512), 2) + 25 * pn(z, 9 + side * 5, 128);
  // buttresses and gullies: the cliff line steps in and out
  const ee = e + (pn(z, 17 + side * 3, 128) - 0.5) * 30;
  if (ee <= 16) return ee <= 0 ? 0 : H1 * Math.pow(ee / 16, 0.6);
  // spurs: the slope's reach swells and shrinks along the river, so ridges step down to the water in turn
  const reach = 520 + 520 * pn(z, 45 + side * 3, 512) + 160 * pn(z, 47 + side, 128);
  // the ridge breaks into separate peaks (the twelve peaks of Wu)
  const pk = pn(z, 31 + side * 11, 256);
  const Hr = 520 + 760 * pk * pk + 200 * pn(z, 41 + side, 64) + 50 * pn(z, 43 + side, 16);
  const q = Math.min(1, (ee - 16) / reach);
  // irregular relief: knolls and hollows in both directions (not ribs running down the slope, which read as
  // columns of buildings from the river)
  const bump = (pn(z, 51 + side * 2 + q * 5, 128) - 0.5) * 140 * q + (pn(z, 57 + side * 3 + q * 11, 64) - 0.5) * 70 * q;
  let h = H1 + (Hr - H1) * Math.pow(q, 0.8) + bump;
  if (q >= 1) {
    const ex = ee - 16 - reach;
    h += 160 * Math.min(1, ex / 400) * pn(z, 61 + side * 9, 128);
    if (ex > 300) {
      // far plateau independent of x so the field's x seam is invisible
      const f = Math.min(1, (ex - 300) / 300);
      const far = 1000 + 300 * pn(z, 81, 256);
      h += (far - h) * f;
    }
  }
  return h;
}

/** Concrete spillway with gated chutes meeting the green tailwater. */
function spillway(): Mesh {
  const mesh = new Mesh();
  mesh.tag = 10;
  mesh.loop = L;
  mesh.shimmer = 22;
  const width = riverW(DAM_Z) + 95;
  const crest = 146;
  const concrete = mat([0.52, 0.54, 0.5], RAMP.plaster, {
    wash: 0.23, emit: [0.10, 0.11, 0.10],
    shade: (f) => {
      const x = f.u - width / 2;
      const gate = Math.abs(x) < 115 && fract((x + 115) / 23) < 0.76;
      if (!gate || f.y > 118) {
        const seam = fract(f.u / 24) < 0.035;
        if (seam) { f.glyph = f.vGlyph; f.oR *= 0.63; f.oG *= 0.64; f.oB *= 0.66; }
        else if (ihash(Math.floor(f.u * f.cpm), Math.floor(f.v * f.cpm * 1.5), 53) < 0.28) f.glyph = 0;
        return;
      }
      const release = 0.56 + 0.44 * Math.sin((TAU * 11 * f.tt) / f.L + Math.floor(x / 23)) ** 2;
      const froth = 0.5 + 0.5 * Math.sin(f.y * 0.42 - (TAU * 41 * f.tt) / f.L + f.u * 1.15);
      const light = release * (0.5 + 0.5 * froth);
      f.glyph = froth > 0.68 ? GL.bang : froth > 0.38 ? GL.pipe : GL.colon;
      f.oR = 0.31 + 0.48 * light; f.oG = 0.42 + 0.46 * light; f.oB = 0.44 + 0.46 * light;
      f.wash = 0.36;
    },
  });
  const deck = mat([0.61, 0.59, 0.54], RAMP.plaster, { wash: 0.14, emit: [0.13, 0.13, 0.11] });
  const metal = mat([0.25, 0.38, 0.44], RAMP.metal, { wash: 0.08, emit: [0.06, 0.09, 0.11] });
  mesh.quad([-width / 2, 0, -41], [width / 2, 0, -41],
    [width / 2, crest, 0], [-width / 2, crest, 0], concrete);
  mesh.box(0, crest - 2, 6, width, 5, 17, deck);
  for (let x = -115; x <= 115; x += 23) {
    mesh.box(x, crest + 3, 4, 4, 10, 9, metal);
    mesh.box(x, crest + 12, 4, 10, 2, 11, deck);
  }
  return mesh;
}

/** A Yangtze cruise ship: long white hull, four decks of windows (lit at night), a bridge and a funnel. */
function cruiseShip(): Mesh {
  const m = new Mesh();
  m.tag = 6;
  // white paint reads white in shade too (a little self light: the hull and decks are the brightest thing on the river)
  const hull = mat([0.82, 0.83, 0.82], RAMP.plaster, { wash: 0.12, emit: [0.22, 0.22, 0.21], shade: (f) => { if (f.v < 1.2) { f.oR *= 0.3; f.oG *= 0.4; f.oB *= 0.5; } } });
  const deck = mat([0.86, 0.86, 0.84], RAMP.plaster, {
    wash: 0.12, emit: [0.25, 0.25, 0.24],
    shade: (f) => {
      const b = fract(f.v / 3);
      if (b > 0.3 && b < 0.75) {
        const fine = 3 * f.cpm >= 2;
        const win = fine ? fract(f.u / 3) < 0.65 : true;
        if (!win) return;
        const on = f.lights * (ihash(Math.floor(f.u / 3), Math.floor(f.v / 3), f.face) < 0.8 ? 1 : 0.2);
        f.glyph = on > 0.2 ? (fine ? GL.hash : GL.eq) : fine ? GL.colon : GL.dash;
        if (on > 0.2) { f.oR = Math.min(1, f.oR * 0.4 + 1.0 * on); f.oG = Math.min(1, f.oG * 0.4 + 0.82 * on); f.oB = Math.min(1, f.oB * 0.4 + 0.5 * on); f.wash = 0.45; }
        else { f.oR *= 0.45; f.oG *= 0.5; f.oB *= 0.6; }
      }
    },
  });
  const blue = mat([0.13, 0.43, 0.48], RAMP.plaster, { wash: 0.16, emit: [0.03, 0.12, 0.13] });
  m.box(0, 0, 0, 19, 5, 124, hull);
  for (let k = 0; k < 5; k++) m.box(0, 5 + k * 3, -4 - k * 4, 18 - k * 0.6, 3, 108 - k * 12, deck);
  m.box(0, 20, 30, 11, 3, 9, blue);
  m.box(0, 20, -18, 4, 7, 5, blue);
  return m;
}

export const scene = { id: 'china-three-gorges', name: 'Three Gorges', create: (o: SceneOptions) => new ThreeGorges(o) } satisfies SceneDef;
