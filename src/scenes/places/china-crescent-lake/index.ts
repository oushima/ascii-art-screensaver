// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Crescent Lake / Yueyaquan and the Mingsha Shan dunes, 6 km south of Dunhuang;
// facts from Wikipedia "Crescent Lake (Dunhuang)", travelchinaguide and trip.com pages, photos of the site):
// - A small spring-fed lake bent into a crescent, about 218 m along its curve and up to 54 m wide (often
//   quoted), clear blue-green water with reeds on the southern bank, in a hollow ringed by dunes.
// - Mingsha Shan ("Singing Sand Mountain"): golden dunes with knife-edge crests 50 to 150 m above the oasis,
//   long smooth slip faces and wind ripples; sand streams off the crests in the wind.
// - On the southern bank, in the hollow of the crescent, a group of pavilions and temples: the Crescent
//   Pavilion (Yueya Ge), a wooden multi-storey tower in Han / Tang style with red columns and dark tiled
//   eaves, side halls and corridors; poplars and elms around them.
// - Camel caravans walk the dune crests in lines; sunset gold turns to blue dusk and a clear desert night with
//   the Milky Way; at night a ring of blue lights traces the lake's crescent, the pavilion's lanterns glow.
// Viewpoint: from the dune ridge north of the lake looking south down into the hollow (the classic view).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, FAR, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, Tod } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield } from '../kit/terrain.js';
import { Water, makeRings } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { Lights, Mesh, mat } from '../kit/mesh.js';
import { balustrade, brackets, columnRed, glazedTile, hall, hipRoof, lattice, marble, ridgeTile, skirt, vermilion } from '../kit/arch.js';
import { figure, flock, lantern } from '../kit/cast.js';
import { blob, glowPoint, stroke } from '../kit/draw.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, noise, noiseP, rng, smooth } from '../kit/core.js';
import { TerrainFrag, drawShadedTerrain, horizonMap, sampleMap } from '../kit/china-crescent-lake-terrain.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.58, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SUN_AZ = 288, MOON_AZ = 160;
// the crescent: an arc of radius RC about a centre south of the lake, 218 m long, 54 m at its widest
const CX = 0, CZ = -62, RC = 72, TH = 218 / 2 / RC, LW = 50;
const PAV_Z = -52;
const SAND_RAMP = Uint8Array.from([...'.,:;-~=+*o%#'].map((c) => c.charCodeAt(0) - 32));

/** Signed distance (m, negative inside) to the crescent lake. */
function lakeD(x: number, z: number): number {
  const dx = x - CX, dz = z - CZ;
  const r = Math.hypot(dx, dz), a = Math.atan2(dx, dz);
  const q = a / TH;
  if (q <= -1 || q >= 1) return 8 + Math.min(Math.abs(r - RC), 40) + (Math.abs(a) - TH) * RC;
  const w = LW * Math.pow(1 - q * q, 1.2);
  return Math.abs(r - RC) - w / 2;
}

const NIGHT = { ...MOODS.night, key: [0.56, 0.6, 0.84], amb: [0.13, 0.15, 0.26], rim: [0.3, 0.36, 0.55], horizon: [0.05, 0.06, 0.12], fog: [0.05, 0.06, 0.11], fogDensity: 0.0006, exposure: 1.25 };
const GOLD = { ...MOODS.golden, sunElev: 9, key: [1.55, 1.02, 0.56], exposure: 1.1, amb: [0.13, 0.13, 0.2], fog: [0.5, 0.36, 0.24], fogDensity: 0.0009 };
const SUNSET = { ...MOODS.sunset, sunElev: 2.5, key: [1.2, 0.56, 0.28] };

class CrescentLake implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: GOLD }, { at: 0.17, mood: SUNSET }, { at: 0.3, mood: MOODS.dusk }, { at: 0.4, mood: MOODS.blue },
    { at: 0.5, mood: NIGHT }, { at: 0.74, mood: NIGHT }, { at: 0.86, mood: { ...MOODS.dawn, sunElev: 3 } },
  ], L, SUN_AZ, MOON_AZ, 13);
  private sky: Sky;
  private hf: Heightfield;
  private hz: Float32Array;
  private water = new Water({ level: 0, body: [0.08, 0.37, 0.37], ripple: 0.35, scale: 5, streak: 0.7, reflect: 0.7, reflectDown: 0.2, glitter: 0.6, mask: (x, z) => -lakeD(x, z) });
  private flora = new Flora();
  private mesh = new Mesh();
  private lights = new Lights(40);
  private rings = makeRings(4);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tf = new TerrainFrag();
  private lanterns: number[][] = [];
  private ring: number[][] = [];
  private crests: number[][] = [];
  private nearTrail: number[][]; private farTrail: number[][];
  private s!: Tod;
  private tmp = [0, 0, 0];
  private aimZ: number; private swayX: number; private aimY: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 46, minHFov: 64, minVFov: 34 });
    this.aimZ = this.cam.cyl ? -24 : byAspect(this.cam.aspect, -36, -53);
    this.aimY = this.cam.cyl ? 14 : byAspect(this.cam.aspect, 3, 13);
    this.swayX = byAspect(this.cam.aspect, 25, 60);
    this.sky = new Sky(L, { seed: o.seed, starDensity: 14, moonSize: 2.6, clouds: [{ alt: 2200, scale: 1400, cover: 0.22, drift: 1, gain: 0.5, glyphs: false }] });
    // ---- the dunes ------------------------------------------------------------------------------------------
    const hf = new Heightfield(512, 4, -1024, -1024);
    this.hf = hf;
    hf.each((x, z) => {
      const dl = lakeD(x, z);
      const dB = Math.hypot(x, (z - PAV_Z - 6) * 1.2) - 46;
      const dO = Math.max(0, Math.min(Math.max(dl, 0), Math.max(dB, 0)));
      // dune walls: tallest to the south (the main ridge behind the pavilions), lower in the north
      const south = smooth(60, -260, z);
      const Hm = 90 + 45 * south + 25 * fbm(x / 500 + 3, z / 500);
      const rise = Math.pow(smooth(3, 170, dO), 0.9);
      // sinuous knife-edge crests: ridged noise with a warp
      const wx = x / 210 + 0.6 * fbm(z / 300, x / 300 + 5), wz = z / 260 + 0.5 * fbm(x / 280 + 9, z / 280);
      const n = fbm(wx, wz);
      const ridge = 1 - Math.abs(2 * n - 1);
      let h = 1.2 + rise * Hm * (0.42 + 0.68 * ridge * ridge);
      // small transverse dunes on the big ones (wind from the west: gentle windward, steep lee)
      const w = x / 64 + 0.8 * fbm(z / 90, x / 120);
      const fw = w - Math.floor(w);
      h += rise * 7 * (fw < 0.75 ? fw / 0.75 : (1 - fw) / 0.25) * (0.6 + 0.4 * noise(z / 70, x / 90));
      // the camera's corridor along the northern ridge stays below the eye
      // the slope from the viewpoint down to the lake stays below the line of sight
      const cor = smooth(200, 130, Math.abs(x)) * smooth(20, 60, z) * smooth(320, 270, z);
      const cap = 4 + Math.max(0, z - 45) * 0.3;
      if (h > cap) h -= (h - cap) * cor;
      if (dl < 0) h = -2.5 + Math.max(0, 3.7 + dl);
      return h;
    });
    hf.paint([{ albedo: [0.8, 0.57, 0.33], ramp: RAMP.plaster }, { albedo: [0.55, 0.47, 0.32], ramp: RAMP.grass }], (x, z, h) => (h < 3.2 && z < -14 && Math.hypot(x, z - PAV_Z) < 70 ? 1 : 0), 0.12);
    this.hz = horizonMap(hf, SUN_AZ, 240, 32);
    // crest points: high texels that are a local maximum across the wind (sand streams off them)
    const r = rng(o.seed * 17 + 3);
    for (let k = 0; k < 6000 && this.crests.length < 260; k++) {
      const x = -700 + r() * 1400, z = -700 + r() * 1100;
      const h = hf.height(x, z);
      if (h < 40) continue;
      if (hf.height(x - 6, z) < h - 0.3 && hf.height(x + 6, z) < h - 0.3 && Math.abs(hf.height(x, z + 6) - h) < 3) this.crests.push([x, h, z, r()]);
    }
    // ---- the pavilions on the southern bank ------------------------------------------------------------
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 14; m.wave = [0.18, 3, 60, L];
    const tile = glazedTile([0.2, 0.26, 0.25]);
    const ridgeM = ridgeTile([0.25, 0.3, 0.28]);
    const red = vermilion(0.95), col = columnRed(), lat = lattice([0.45, 0.12, 0.07], [1, 0.66, 0.3]), rail = balustrade([0.72, 0.5, 0.36]);
    const yaw = Math.PI; // fronts face north, towards the lake and the viewer
    // the platform and the Crescent Pavilion: three storeys, each with its own eave, a hip-and-gable roof
    m.box(0, 0, PAV_Z, 34, 2.2, 24, marble(0.7, 1.8, [0.66, 0.6, 0.52]));
    let y = 2.2, w = 21, d = 14;
    for (let k = 0; k < 3; k++) {
      const h = k === 0 ? 6.4 : 5.2;
      m.box(0, y, PAV_Z, w, h, d, red, yaw, null);
      const zf = PAV_Z + d / 2 + 0.06;
      m.quad([w * 0.42, y + 0.3, zf], [-w * 0.42, y + 0.3, zf], [-w * 0.42, y + h * 0.92, zf], [w * 0.42, y + h * 0.92, zf], lat);
      for (let b = 0; b <= 5; b++) { const x = -w / 2 + (b * w) / 5; m.box(x, y, zf + 0.45, 0.55, h, 0.55, col, 0, null); }
      if (k > 0) m.quad([w / 2 + 0.6, y, zf + 1.1], [-w / 2 - 0.6, y, zf + 1.1], [-w / 2 - 0.6, y + 1.1, zf + 1.1], [w / 2 + 0.6, y + 1.1, zf + 1.1], rail);
      m.box(0, y + h, PAV_Z, w + 0.8, 0.7, d + 0.8, brackets([0.12, 0.38, 0.34], [0.2, 0.28, 0.55]), yaw, null);
      const ov = 2.6 - k * 0.3;
      const top = y + h + 0.7;
      if (k < 2) skirt(m, 0, PAV_Z, yaw, w + ov * 2, d + ov * 2, w * 0.9, d * 0.9, top - 0.4, top + 1.6, tile, ridgeM, 0.9, 1.6);
      else hipRoof(m, { cx: 0, cz: PAV_Z, yaw, w: w + ov * 2, d: d + ov * 2, eaveY: top - 0.4, ridgeY: top + 5.2, ridge: w * 0.5, tile, ridgeMat: ridgeM, chiwen: 1.1, beasts: 3, sweep: 1.7, upturn: 1.2 }, 0.45);
      for (const sx of [-1, 1]) this.lanterns.push([sx * (w / 2 + ov * 0.8), top - 0.9, PAV_Z + d / 2 + ov * 0.8]);
      y = top + 1.4; w *= 0.8; d *= 0.82;
    }
    // side halls, a long corridor between them, and the temple hall further back
    for (const sx of [-1, 1]) {
      hall(m, { cx: sx * 33, cz: PAV_Z - 12, y0: 0.6, yaw, bays: 3, bayW: 3.8, depth: 8, colH: 4.2, roof: 'hipGable', roofH: 3.6, tile, ridgeMat: ridgeM, chiwen: 0.6, upturn: 0.7, wall: red, door: lat, doors: 1 });
      hall(m, { cx: sx * 22, cz: PAV_Z - 4, y0: 0.4, yaw, bays: 2, bayW: 3, depth: 4, colH: 3, roof: 'hipGable', roofH: 2, tile, ridgeMat: ridgeM, upturn: 0.4, wall: red, door: lat, doors: 2 });
      this.lanterns.push([sx * 33, 4.4, PAV_Z - 6.2]);
    }
    hall(m, { cx: 0, cz: PAV_Z - 34, y0: 1, yaw, bays: 5, bayW: 4.2, depth: 12, colH: 5, roof: 'hip', eaves: 2, roofH: 4.6, tile, ridgeMat: ridgeM, chiwen: 1, upturn: 1, wall: red, door: lat, doors: 3 });
    // ---- trees and reeds -----------------------------------------------------------------------------
    for (let k = 0; k < 70; k++) {
      const x = (r() - 0.5) * 120, z = PAV_Z + (r() - 0.6) * 70;
      if (z > PAV_Z - 4 && Math.abs(x) < 50) continue;
      if (Math.abs(x) < 22 && Math.abs(z - PAV_Z) < 16) continue;
      if (lakeD(x, z) < 4 || hf.height(x, z) > 4) continue;
      this.flora.add(r() < 0.6 ? 'cypress' : 'broadleaf', x, hf.height(x, z), z, 8 + r() * 7, 0, k);
    }
    for (let k = 0; k < 90; k++) {
      const a = (r() * 2 - 1) * TH * 0.95, rr = RC - (LW / 2) * Math.pow(1 - (a / TH) ** 2, 1.2) - 1 - r() * 4;
      const x = CX + Math.sin(a) * rr, z = CZ + Math.cos(a) * rr;
      this.flora.add('reed', x, 0.4, z, 1.6 + r(), 0, 200 + k);
    }
    this.flora.colors = { leaf: [0.32, 0.42, 0.18], leaf2: [0.55, 0.55, 0.24], trunk: [0.36, 0.28, 0.2], flower: [0.9, 0.7, 0.3] };
    // ---- the ring of blue lights round the lake (on at night) -------------------------------------------
    for (let a = -TH; a <= TH; a += 5.5 / RC) {
      const q = a / TH, ww = LW * Math.pow(1 - q * q, 1.2) / 2 + 2;
      for (const sd of [-1, 1]) this.ring.push([CX + Math.sin(a) * (RC + sd * ww), CZ + Math.cos(a) * (RC + sd * ww)]);
    }
    // ---- caravan trails: one across the near slope, one along the southern skyline crest -----------------
    this.nearTrail = [];
    for (let k = 0; k <= 26; k++) { const x = 135 - k * 10.4; this.nearTrail.push([x, 0, 150 - 14 * Math.sin(k / 5) - 6 * Math.cos(k / 3)]); }
    this.farTrail = [];
    for (let k = 0; k <= 30; k++) {
      const x = -220 + k * 12;
      let best = -1e9, bz = -300;
      for (let z = -120; z > -420; z -= 6) { const h = hf.height(x, z); if (h > best) { best = h; bz = z; } }
      this.farTrail.push([x, 0, bz]);
    }
    for (let k = 1; k < this.farTrail.length - 1; k++) this.farTrail[k][2] = (this.farTrail[k - 1][2] + this.farTrail[k][2] * 2 + this.farTrail[k + 1][2]) / 4;
    for (const T of [this.nearTrail, this.farTrail]) for (const q of T) q[1] = hf.height(q[0], q[2]);
    // ---- the camera: a slow glide along the northern dune ridge, always facing the hollow -----------------
    const P: number[][] = [];
    for (let k = 0; k < 8; k++) {
      const a = (TAU * k) / 8;
      const x = byAspect(this.cam.aspect, 45, 100) * Math.sin(a), z = byAspect(this.cam.aspect, 150, 205) + 20 * Math.cos(a) + 10 * Math.sin(2 * a);
      P.push([x, 103 + 6 * Math.sin(2 * a + 1), z]);
    }
    this.path = new LoopPath(P);
  }

  /** A walking Bactrian camel (two humps), side-on along the heading (hx, hz); g: gait phase in strides. */
  private camel(x: number, y: number, z: number, hx: number, hz: number, g: number, k: number, fade: number, rider: boolean) {
    const cv = this.cv, cam = this.cam, s = this.s;
    if (!cam.project(x, y + 1.2, z)) return;
    const size = cam.ppm * 2.2;
    if (cam.sx < -10 || cam.sx > cv.cols + 10) return;
    // the silhouette is dark against the sand, its back and humps catch the rim light
    const lit = 0.25 + 0.75 * (1 - s.night);
    const base = [0.16 * fade, 0.11 * fade, 0.08 * fade];
    const rimC = [(0.12 + s.rim[0] * 0.5 * lit) * fade, (0.08 + s.rim[1] * 0.42 * lit) * fade, (0.06 + s.rim[2] * 0.4 * lit) * fade];
    if (size < 2.2) {
      cv.putF(cam.sx, cam.sy, cam.sd - 0.5, size < 1.1 ? GL.caret : GL.m, rimC[0], rimC[1], rimC[2]);
      if (size > 1.1) cv.putF(cam.sx + hx * 0.8, cam.sy + 1, cam.sd - 0.5, GL.pipe, base[0] * 2, base[1] * 2, base[2] * 2);
      return;
    }
    const P = (a: number, up: number, out: number[]) => { out[0] = x + hx * a; out[1] = y + up; out[2] = z + hz * a; };
    const A = [0, 0, 0], B = [0, 0, 0];
    const seg = (a0: number, u0: number, a1: number, u1: number, c: number[]) => { P(a0, u0, A); P(a1, u1, B); stroke(cv, cam, A[0], A[1], A[2], B[0], B[1], B[2], c[0], c[1], c[2]); };
    // legs: diagonal pairs swing in a pace (camels pace: both legs of one side together)
    for (let l = 0; l < 4; l++) {
      const front = l < 2 ? 1 : -1, side = l & 1;
      const ph = TAU * g + (side ? Math.PI : 0);
      const sw = Math.sin(ph) * 0.35, lift = Math.max(0, Math.cos(ph)) * 0.18;
      const hipA = front * 0.75;
      seg(hipA, 1.25, hipA + sw * 0.5, 0.62 + lift, side ? rimC : base);
      seg(hipA + sw * 0.5, 0.62 + lift, hipA + sw, lift * 0.6, side ? rimC : base);
    }
    // solid silhouette: body, two humps, the head; the top catches the rim light, the rest stays dark
    const ell = (a: number, up: number, rx: number, ry: number) => {
      P(a, up, A);
      if (!cam.project(A[0], A[1], A[2])) return;
      const cx = cam.sx, cy = cam.sy, d = cam.sd - 0.3, rc = Math.max(0.6, rx * cam.ppm * 1.5), rr = Math.max(0.5, ry * cam.ppm);
      for (let r = Math.floor(cy - rr); r <= Math.ceil(cy + rr); r++) for (let c = Math.floor(cx - rc); c <= Math.ceil(cx + rc); c++) {
        const u = (c + 0.5 - cx) / rc, v = (r + 0.5 - cy) / rr;
        if (u * u + v * v > 1) continue;
        const top = v < -0.35;
        cv.put(c, r, d, top ? GL.caret : v > 0.4 ? GL.pct : GL.hash, top ? rimC[0] * 1.3 : base[0] * 1.6, top ? rimC[1] * 1.3 : base[1] * 1.6, top ? rimC[2] * 1.3 : base[2] * 1.6);
      }
    };
    ell(0, 1.42, 0.95, 0.36);
    ell(-0.52, 2.0, 0.26, 0.24); ell(0.45, 2.0, 0.26, 0.24);
    // neck forward and down, then up to the head
    const nb = 0.05 * Math.sin(TAU * g * 2);
    seg(0.85, 1.55, 1.35, 1.35 + nb, rimC);
    seg(1.35, 1.35 + nb, 1.55, 1.85 + nb, rimC);
    ell(1.66, 1.86 + nb, 0.2, 0.13);
    seg(-0.85, 1.6, -1.0, 1.0 + 0.08 * Math.sin(TAU * g), base);
    if (rider) { P(-0.02, 2.0, A); figure(cv, cam, s, A[0], A[1], A[2], 0.95, [0.5 * fade, 0.36 * fade, 0.28 * fade]); }
  }

  /** A caravan walking a trail once per loop (fades in and out at the ends of the trail). */
  private caravan(trail: number[][], tt: number, n: number, ph: number, seed: number) {
    const tmp = this.tmp;
    const segs = trail.length - 1;
    let total = 0;
    for (let i = 0; i < segs; i++) total += Math.hypot(trail[i + 1][0] - trail[i][0], trail[i + 1][2] - trail[i][2]);
    for (let k = 0; k <= n; k++) {
      // u: distance of this animal along the trail; the train walks once per loop
      const u0 = fract(tt / L + ph) * (total + n * 5) - k * 5;
      if (u0 < 0 || u0 > total) continue;
      let u = u0, i = 0;
      for (; i < segs; i++) { const sl = Math.hypot(trail[i + 1][0] - trail[i][0], trail[i + 1][2] - trail[i][2]); if (u <= sl || i === segs - 1) break; u -= sl; }
      const a = trail[i], b = trail[i + 1], sl = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, f = Math.min(1, u / sl);
      tmp[0] = a[0] + (b[0] - a[0]) * f; tmp[2] = a[2] + (b[2] - a[2]) * f;
      const y = this.hf.height(tmp[0], tmp[2]);
      const fade = clamp01(u0 / 12) * clamp01((total - u0) / 12);
      const hx = (b[0] - a[0]) / sl, hz = (b[2] - a[2]) / sl;
      if (k === 0) {
        // the guide walks ahead on foot
        if (this.cam.project(tmp[0], y + 1, tmp[2])) figure(this.cv, this.cam, this.s, tmp[0], y, tmp[2], 1.7, [0.4 * fade, 0.28 * fade, 0.22 * fade], fract(u0 / 1.4));
        continue;
      }
      this.camel(tmp[0], y, tmp[2], hx, hz, u0 / 2.2, k + seed, fade, ihash(k, seed) < 0.6);
    }
  }

  /** The Milky Way: a soft band of light with a dark rift and dense faint stars, anchored to the sky. */
  private milkyWay(tt: number) {
    const s = this.s, cv = this.cv, cam = this.cam;
    const vis = s.stars * clamp01(s.night * 1.4 - 0.3);
    if (vis < 0.03) return;
    const { cols, rows } = cv;
    // the galactic plane's normal (a band arching over the southern sky from the south-west horizon)
    // (it leaves the horizon in the south-south-east and climbs to 35 degrees in the south-west)
    const nx = 0.495, ny = 0.821, nz = 0.284;
    const e1x = 0.5, e1y = 0, e1z = -0.866; // a direction in the plane
    const e2x = ny * e1z - nz * e1y, e2y = nz * e1x - nx * e1z, e2z = nx * e1y - ny * e1x;
    const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY, gl = cv.g.glyph;
    const K = 0.9 / Math.max(0.002, cam.vfov / rows); // lattice cells per radian (about one per screen cell)
    for (let r = 0; r < rows; r++) {
      const Y = RY[r];
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (Z[i] < FAR) continue;
        const a = CA[c], b = CB[c];
        const x0 = cam.rx * a + cam.ux * Y + cam.fx * b, y0 = cam.ry * a + cam.uy * Y + cam.fy * b, z0 = cam.rz * a + cam.uz * Y + cam.fz * b;
        const il = 1 / Math.sqrt(x0 * x0 + y0 * y0 + z0 * z0);
        const dx = x0 * il, dy = y0 * il, dz = z0 * il;
        if (dy < 0.01) continue;
        const dn = dx * nx + dy * ny + dz * nz;
        if (dn > 0.4 || dn < -0.4) continue;
        const ang = Math.atan2(dx * e2x + dy * e2y + dz * e2z, dx * e1x + dy * e1y + dz * e1z);
        const n1 = fbm(ang * 5 + 40, dn * 14 + 3);
        const band = Math.exp(-((dn / 0.17) ** 2));
        const rift = 1 - 0.75 * Math.exp(-(((dn - 0.02 + 0.03 * Math.sin(ang * 3)) / 0.035) ** 2)) * smooth(0.3, 0.6, n1);
        const I = band * (0.35 + 0.9 * n1 * n1) * rift * vis * clamp01(dy * 5);
        if (I < 0.01) continue;
        cv.washAdd(i, 0.1 * I, 0.1 * I, 0.14 * I);
        if (gl[i]) continue;
        const qa = Math.floor(ang * K), qb = Math.floor(dn * K);
        const hs = ihash(qa, qb, 71);
        if (hs > I * 0.3) continue;
        const life = Math.sin(Math.PI * fract((tt * (3 + (qa & 1))) / L + ihash(qb, qa, 5)));
        const br = (0.22 + 0.5 * ihash(qa, qb, 9)) * life * vis;
        if (br < 0.08) continue;
        cv.set(i, br > 0.45 ? GL.plus : hs < I * 0.08 ? GL.comma : GL.dot, br * 0.85, br * 0.9, br);
      }
    }
  }

  /** Sand blown off the crests: streams of grains that lift, drift downwind (east) and fade. */
  private blowingSand(tt: number) {
    const cv = this.cv, cam = this.cam, s = this.s;
    const gust = 0.55 + 0.45 * Math.sin((TAU * 2 * tt) / L + 0.7);
    const lit = 0.35 + 0.65 * (1 - s.night);
    for (let k = 0; k < this.crests.length; k++) {
      const q = this.crests[k];
      const dx = q[0] - cam.ex, dz = q[2] - cam.ez;
      if (dx * dx + dz * dz > 900 * 900) continue;
      for (let j = 0; j < 4; j++) {
        const age = fract((tt * (6 + (k % 4))) / L + q[3] + j * 0.25);
        const x = q[0] + age * 22 * gust, y = q[1] + 0.6 + Math.sin(age * Math.PI) * 2.2 - age * 3, z = q[2] + (ihash(k, j) - 0.5) * 6 + age * 4;
        if (!cam.project(x, y, z)) continue;
        const a = Math.sin(age * Math.PI) * gust * lit * clamp01(1.4 - cam.sd / 700);
        if (a < 0.06) continue;
        const R = (0.85 * s.key[0] * 0.5 + 0.25) * a, G = (0.62 * s.key[1] * 0.5 + 0.2) * a, B = (0.4 * s.key[2] * 0.5 + 0.18) * a;
        cv.putF(cam.sx, cam.sy, cam.sd - 1, age < 0.3 ? GL.tilde : age < 0.6 ? GL.dash : GL.dot, R, G, B);
        if (j === 0) cv.washGlow(cam.sx, cam.sy, 1.5 + age * 3, R * 0.12, G * 0.12, B * 0.12);
      }
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.s = s;
    this.path.at(tt / L, this.p);
    // the aim wanders on its own rhythms (3 and 5 cycles) so the pavilion never parks in one place on screen
    cam.lookAt(this.p[0], this.p[1], this.p[2], this.swayX * sway(tt, L, 1, 2, 0.4) + 16 * Math.sin((TAU * 3 * tt) / L + 0.8), this.aimY + 8 * sway(tt, L, 2, 3, 1) + 3 * Math.sin((TAU * 5 * tt) / L), this.aimZ + 25 * sway(tt, L, 1, 3, 2));
    const night = s.lights;
    this.lights.clear();
    // lanterns on the eaves and floodlights that warm the pavilion fronts at night
    for (let k = 0; k < this.lanterns.length; k++) {
      const q = this.lanterns[k];
      lantern(cv, cam, s, this.lights, q[0], q[1], q[2], 0.8, night, [1, 0.3, 0.1], 0.06 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k), k);
    }
    this.lights.add(0, 4, PAV_Z + 20, 1.6 * night, 1.0 * night, 0.5 * night, 30);
    this.lights.add(0, 16, PAV_Z + 16, 1.2 * night, 0.8 * night, 0.4 * night, 26);
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 800, 0.9);
    this.caravan(this.nearTrail, tt, 7, 0.1, 1);
    this.caravan(this.farTrail, tt, 9, 0.55, 5);
    // the dunes: sand with world-anchored wind ripples, slip faces, cast shadows of the low sun
    const sunT = Math.tan((s.sunElev * Math.PI) / 180), dayK = 1 - s.night;
    const K = s.key, A = s.amb, Rm = s.rim, Zn = s.zenith;
    const hf = this.hf, hz = this.hz;
    const ripPh = (TAU * tt) / L;
    drawShadedTerrain(cv, cam, hf, s, { waterLevel: 0, far: 1500, grow: 0.016, smoothFar: 500 }, (f) => {
      const grass = hf.mat[f.texel] === 1;
      const tn = hf.tint[f.texel];
      const al0 = grass ? 0.55 : 0.86 * tn, al1 = grass ? 0.47 : 0.66 * tn, al2 = grass ? 0.32 : 0.42 * tn;
      // cast shadow from the sun's azimuth (only while the sun is the key light)
      let sh = 1;
      if (dayK > 0.02) sh = 1 - dayK * (1 - smooth(-0.025, 0.02, sunT - sampleMap(hf, hz, f.x, f.z)));
      let dif = f.dif * sh;
      // wind ripples on the gentle windward slopes; their period grows with distance in steps of 4x so they
      // always span at least 2.5 columns (anchored to the world, not to the screen)
      const slope = 1 - f.ny;
      let gl = 0;
      if (!grass && slope < 0.3) {
        const kf = Math.log(Math.max(2.6 / (1.1 * f.cpm), (3.2 * f.step) / 1.1)) / Math.log(4);
        let lv = Math.floor(kf + 0.5 + (ihash(Math.floor(f.x / 9), Math.floor(f.z / 9), 3) - 0.5) * 0.5);
        if (lv < 0) lv = 0;
        const lam = 1.1 * Math.pow(4, lv);
        const ph = (f.x + 0.45 * f.z + 5 * noise(f.x / 37 + 2, f.z / 41)) / lam + 0.15 * Math.sin(ripPh + f.z / 50);
        const fr = ph - Math.floor(ph);
        const strength = 1 - smooth(0.12, 0.3, slope);
        const wv = Math.cos(fr * TAU);
        dif *= 1 + 0.22 * strength * wv;
        if (fr < 0.1 && strength > 0.6 && dif > 0.25 && lv < 2) gl = GL.tilde;
      }
      const amb = 0.55 + 0.45 * f.ny;
      // shadows take the blue of the open sky
      const nv = -(f.nx * f.dx + f.nz * f.dz), q = 1 - Math.abs(nv);
      const rim = q * q * q * Math.max(0, -(f.nx * s.keyDir[0] + f.nz * s.keyDir[2])) * 0.9;
      f.R = al0 * (K[0] * dif + A[0] * amb * 2.0) + Zn[0] * amb * 0.35 + Rm[0] * rim * 0.6;
      f.G = al1 * (K[1] * dif + A[1] * amb * 2.0) + Zn[1] * amb * 0.45 + Rm[1] * rim * 0.6;
      f.B = al2 * (K[2] * dif + A[2] * amb * 2.0) + Zn[2] * amb * 0.85 + Rm[2] * rim * 0.6;
      f.glyph = gl;
      f.ramp = grass ? RAMP.grass : SAND_RAMP;
      // grain shimmer: each patch of sand changes its letter 14 times per loop, staggered (burn-in on big even slopes)
      const gx = Math.floor(f.x * 1.4), gz = Math.floor(f.z * 1.4);
      // (alternating +-half a ramp step guarantees the letter changes at every re-pick)
      f.dither = (Math.floor((tt * 14) / L + ihash(gx, gz, 3) * 14) & 1 ? 0.5 : -0.5) + (ihash(gx, gz, 7) - 0.5) * 0.3;
      f.wash = 0.08;
      // dim shadowed sand keeps only soft light (OLED, and the lit crests stand out); the edge is dithered in the world
      // Small gaps in the sand grain keep the expanse airy in the higher view.
      f.minLum = ihash(f.texel, 127, 5) < 0.11 ? 1.01 : 0.17;
      f.blankWash = 0.35;
    }, this.tf);
    const fogO = { density: 0.6, height: 260, mist: 0.12, mistLo: 0, mistHi: 30, mistScale: 140, mistDrift: 1, drop: 0.85 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    // the blue lights round the lake at night
    if (night > 0.05) for (let k = 0; k < this.ring.length; k++) {
      const q = this.ring[k];
      const tw = 0.8 + 0.2 * Math.sin((TAU * 5 * tt) / L + k * 0.7);
      const b = night * tw;
      glowPoint(cv, cam, q[0], 0.6, q[1], GL.dot, 0.3 * b, 0.6 * b, 1 * b, 2.5, 0.35);
    }
    this.sky.draw(cv, cam, s, tt);
    this.milkyWay(tt);
    this.blowingSand(tt);
    // swallows or desert larks over the oasis at dusk and dawn
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.1, 0.07, 0.06];
    flock(cv, cam, tt, L, 9, 40 * Math.sin(fa), 45 + 8 * Math.sin(fa * 1.5), 20 + 50 * Math.cos(fa), 22, bc, 4);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.25 + 0.05, s.rim[2] * 0.25 + 0.06], 1, 1.18, 2, [6, 3]);
    void noiseP;
  }
}

export const scene = { id: 'china-crescent-lake', name: 'Crescent Lake and Mingsha Dunes', create: (o: SceneOptions) => new CrescentLake(o) } satisfies SceneDef;
