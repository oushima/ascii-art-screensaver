// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Victoria Peak, Hong Kong, the view down from Victoria Gap at dusk and night;
// the shared model of the harbour, the island, the city and its towers is in ../china-victoria-harbour/hk.ts):
// - From about 400-500 m up beside the Peak Tower (Victoria Gap, 396 m, its crescent "wok" roof with upswept
//   ends) the slope falls steeply north-east to Central; the towers stand on the slope directly below, Two
//   IFC (412 m) rising almost to eye level, the Bank of China Tower's lit X braces, Central Plaza's crown.
// - Beyond: the dark band of Victoria Harbour (0.8-1.2 km wide) with ferries, then Kowloon's sea of lights with
//   ICC (484 m, above eye level, its facade light show) and the hills of Lion Rock and Kowloon Peak at 6-8 km.
// - The Peak Tram climbs 1,364 m from Garden Road (27 m) to the Peak (396 m) at 4-27 degrees on a single track
//   with a passing loop; two green cars (sixth generation, 2022) counterbalance each other, meeting halfway.
// - Light: dusk into night, a sea of window lights and street lights; low cloud drifts across the Peak; aircraft
//   lights cross the sky. Unlike the harbour scene this looks DOWN from the mountain, with the tram in front.
// - Camera: a slow crane down the slope beside the tram line and back up over the Peak Tower (a closed loop).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, mat } from '../kit/mesh.js';
import { Water, makeRings } from '../kit/water.js';
import { Heightfield, drawTerrain } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { beacon, glowPoint, lightTrail, stroke, wake } from '../kit/cast.js';
import { TAU, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';
import { SITES, TowerField, beam, cityLots, drawStreetLights, hkHeight, hkTerrain, islandShore, kowloonShore, landmarks, peakTower, starFerry, streetLights } from '../china-victoria-harbour/hk.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.55, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const NIGHT = { ...MOODS.night, horizon: [0.12, 0.09, 0.15], glow: [0.08, 0.07, 0.12], stars: 0.3, fogDensity: 0.00022, fog: [0.08, 0.07, 0.12], key: [0.3, 0.33, 0.45], rim: [0.35, 0.4, 0.6] };
const BLUE = { ...MOODS.blue, horizon: [0.17, 0.15, 0.26], glow: [0.3, 0.18, 0.22], fogDensity: 0.00028, fog: [0.14, 0.13, 0.22] };
const DUSK = { ...MOODS.dusk, fogDensity: 0.00022, lights: 1, horizon: [0.2, 0.11, 0.16], glow: [0.45, 0.2, 0.13], key: [0.55, 0.38, 0.42], fog: [0.16, 0.1, 0.15] };
// the tram line from the Peak terminus down to Garden Road (a slight bend at May Road)
const TRACK = [[-2027, -2474], [-1880, -2350], [-1700, -2215], [-1520, -2060], [-1330, -1890], [-1190, -1780], [-1070, -1690]];

class VictoriaPeak implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([{ at: 0, mood: DUSK }, { at: 0.1, mood: BLUE }, { at: 0.34, mood: NIGHT }, { at: 0.86, mood: BLUE }], L, 290, 35, 13);
  private sky: Sky;
  private hf: Heightfield;
  private towers = new Mesh();
  private city: TowerField;
  private water = new Water({ level: 0, body: [0.03, 0.06, 0.1], ripple: 0.6, scale: 14, streak: 0.8, reflect: 0.35, reflectDown: 0.06, glitter: 1.2 });
  private ferry = starFerry();
  private tram: Mesh;
  private flora = new Flora();
  private rings = makeRings(24);
  private lights = new Lights(24);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private tops: number[][];
  private lasers: number[][];
  private street: Float32Array;
  private roads: number[][][] = [];
  private shoreLamps: number[] = [];
  // the track sampled every few metres: x, y, z, cumulative length
  private trk: Float64Array;
  private trkLen = 0;
  private aimX: number; private swayX: number; private aimY: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 42, minHFov: 40, minVFov: 34 });
    this.aimX = byAspect(this.cam.aspect, -1150, -900);
    // three monitors (cylindrical): aim nearer level so the horizon does not bow; portrait: aim higher (less slope)
    this.aimY = this.cam.cyl ? 230 : byAspect(this.cam.aspect, 40, -40);
    this.swayX = byAspect(this.cam.aspect, 150, 380);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 700, scale: 700, cover: 0.3, drift: 1, gain: 0.5 }], moonSize: 2.2 });
    this.hf = hkTerrain();
    const T = this.towers;
    T.tag = 4; T.loop = L; T.shimmer = 14; T.wave = [0.15, 4, 260, L];
    const lm = landmarks(T, L, true);
    peakTower(T);
    this.tops = lm.tops; this.lasers = lm.lasers;
    // seen from above the towers stand apart (slimmer than the harbour scene's wall), so the streets and the water show between them
    this.city = new TowerField(cityLots(o.seed + 1, true, true, (x, z) => x > -4300 && x < 4800 && z < 4500 && Math.hypot(x - SITES.peakTower[0], z - SITES.peakTower[1]) > 500).map((q) => ({ ...q, w: q.w * 0.72, d: q.d * 0.72, h: q.h * 0.8 })));
    this.street = streetLights(o.seed, 4200, true, true);
    // main roads with car lights: the island's waterfront roads, Nathan Road and Salisbury Road in Kowloon
    const shoreRoad: number[][] = [];
    for (let x = -3600; x <= 3600; x += 200) shoreRoad.push([x, 5, islandShore(x) - 45]);
    this.roads.push(shoreRoad);
    const nathan: number[][] = [];
    for (let z = 60; z <= 3600; z += 300) nathan.push([260 + z * 0.04, 6, z]);
    this.roads.push(nathan);
    const kRoad: number[][] = [];
    for (let x = -2000; x <= 3000; x += 250) kRoad.push([x, 6, Math.max(60, kowloonShore(x) + 120)]);
    this.roads.push(kRoad);
    // lamp strings along both waterfronts: they draw the harbour's edges in light
    for (let x = -3800; x <= 3800; x += 22) {
      this.shoreLamps.push(x, 6, islandShore(x) - 8);
      const kz = kowloonShore(x);
      if (x > -2400 && x < 3200) this.shoreLamps.push(x, 6, kz + 8);
    }
    // the tram track: sampled along the line, riding a little above the ground
    const pts: number[] = [];
    let len = 0;
    for (let k = 0; k + 1 < TRACK.length; k++) {
      const a = TRACK[k], b = TRACK[k + 1], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8);
      for (let i = 0; i < n; i++) {
        const x = a[0] + ((b[0] - a[0]) * i) / n, z = a[1] + ((b[1] - a[1]) * i) / n;
        if (pts.length) len += Math.hypot(x - pts[pts.length - 4], z - pts[pts.length - 2]);
        pts.push(x, hkHeight(x, z) + 3, z, len);
      }
    }
    this.trk = Float64Array.from(pts);
    this.trkLen = len;
    // a two-car tram, built tilted to the line's mean gradient (bow up-slope at -z after the yaw)
    const slope = Math.atan2(this.trk[1] - this.trk[this.trk.length - 3], len);
    this.tram = this.tramMesh(slope);
    // trees along the line and on the slopes near the Peak
    const r = rng(o.seed * 7 + 11);
    for (let k = 0; k < 120; k++) {
      const u = r(), side = r() < 0.5 ? -1 : 1, off = 12 + r() * 120;
      const i = Math.min(this.trk.length / 4 - 1, Math.floor(u * 0.75 * (this.trk.length / 4))) * 4;
      const tx = this.trk[i], tz = this.trk[i + 2];
      const x = tx + side * off * 0.62, z = tz - side * off * 0.78;
      this.flora.add(r() < 0.6 ? 'broadleaf' : 'pine', x, hkHeight(x, z), z, 7 + r() * 7, 0, k);
    }
    this.flora.colors = { leaf: [0.2, 0.34, 0.22], leaf2: [0.3, 0.44, 0.26], trunk: [0.16, 0.12, 0.1], flower: [0.6, 0.4, 0.3] };
    // the crane: down beside the tram line from above the Peak Tower, back up over the shoulder to the south
    this.path = new LoopPath([[-2470, 560, -2920], [-2180, 540, -2560], [-1870, 430, -2300], [-1660, 385, -2135], [-1780, 500, -2480], [-2200, 600, -2850]]);
  }

  private tramMesh(slope: number): Mesh {
    const m = new Mesh();
    const green = mat([0.12, 0.5, 0.26], RAMP.plaster, { wash: 0.3, emit: [0.04, 0.2, 0.09] });
    const cream = mat([0.85, 0.82, 0.7], RAMP.plaster, { wash: 0.2, shade: (f) => {
      if (f.v > 0.4 && f.v < 1.5 && fract(f.u / 1.5) < 0.7) { const on = Math.max(0.6, f.lights * 1.2); f.glyph = GL.hash; f.oR = Math.min(1, 1.0 * on); f.oG = Math.min(1, 0.86 * on); f.oB = 0.55 * on; f.wash = 0.5; }
    } });
    const roof = mat([0.75, 0.75, 0.72], RAMP.metal, { wash: 0.15 });
    const c = Math.cos(slope), s = Math.sin(slope);
    // local: along the car (w, +z down-slope), up (v), across (u); tilt so the car follows the gradient
    const P = (u: number, v: number, w: number) => [u, v * c - w * s, w * c + v * s];
    const box = (w0: number, w1: number, v0: number, v1: number, hw: number, M: typeof green) => {
      const A = P(-hw, v0, w0), B = P(hw, v0, w0), C = P(hw, v0, w1), D = P(-hw, v0, w1);
      const A2 = P(-hw, v1, w0), B2 = P(hw, v1, w0), C2 = P(hw, v1, w1), D2 = P(-hw, v1, w1);
      m.quad(A, B, B2, A2, M); m.quad(B, C, C2, B2, M); m.quad(C, D, D2, C2, M); m.quad(D, A, A2, D2, M);
      m.quad(A2, B2, C2, D2, roof);
    };
    for (const w0 of [-15, 0.6]) {
      box(w0, w0 + 14.4, 0.3, 1.4, 1.4, green);
      box(w0, w0 + 14.4, 1.4, 3.1, 1.4, cream);
    }
    return m;
  }

  /** Point on the track at distance d from the top: x, y, z into out. */
  private trackAt(d: number, out: number[]) {
    const T = this.trk, n = T.length / 4;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m * 4 + 3] <= d) lo = m; else hi = m; }
    const a = lo * 4, b = hi * 4, f = Math.max(0, Math.min(1, (d - T[a + 3]) / (T[b + 3] - T[a + 3] || 1)));
    out[0] = T[a] + (T[b] - T[a]) * f; out[1] = T[a + 1] + (T[b + 1] - T[a + 1]) * f; out[2] = T[a + 2] + (T[b + 2] - T[a + 2]) * f;
  }

  private ferryAt(tt: number, k: number, out: number[]) {
    const to = k === 2 ? SITES.ferryWanChai : SITES.ferryCentral, from = SITES.ferryTST;
    const p = 0.5 - 0.5 * Math.cos((TAU * 2 * tt) / L + k * 2.2);
    out[0] = from[0] + (to[0] - from[0]) * p; out[1] = from[1] + (to[1] - from[1]) * p;
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L), u = tt / L;
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(u, this.p);
    cam.lookAt(this.p[0], this.p[1], this.p[2], this.aimX + this.swayX * sway(tt, L, 1, 3, 0.3), this.aimY + 50 * sway(tt, L, 2, 3, 1.2), -900 + 250 * sway(tt, L, 1, 2, 2));
    const n = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    const tmp = [0, 0, 0];
    // the trams: counterbalanced, one up while the other goes down; they pass at the loop halfway
    // one round trip per loop, phased so a car passes under the camera as it cranes down beside the line
    const q = 0.5 - 0.5 * Math.cos((TAU * tt) / L - 1.35);
    for (let k = 0; k < 2; k++) {
      const d = (k === 0 ? q : 1 - q) * (this.trkLen - 30) + 15;
      this.trackAt(d, tmp);
      const x = tmp[0], y = tmp[1], z = tmp[2];
      this.trackAt(d + 5, tmp);
      const yaw = Math.atan2(tmp[0] - x, tmp[2] - z);
      // at the passing loop the two cars move apart onto their own rails
      const mid = Math.abs(d / this.trkLen - 0.5), off = (k ? 1 : -1) * 2.2 * (1 - smooth(0.04, 0.09, mid));
      const ox = x + Math.cos(yaw) * off, oz = z - Math.sin(yaw) * off;
      this.tram.draw(cv, cam, s, tt, this.lights, ox, y, oz, yaw, k, 1.6);
      this.lights.add(ox, y + 6, oz, 0.9 * n, 0.8 * n, 0.55 * n, 40);
      if (cam.project(ox, y + 2, oz)) cv.washGlow(cam.sx, cam.sy, Math.max(2, 18 * cam.ppm), 0.16 + 0.1 * n, 0.14 + 0.08 * n, 0.08 + 0.04 * n);
      // head lamp down the line
      this.trackAt(d + (k === 0 ? 31 : -1), tmp);
      glowPoint(cv, cam, tmp[0], tmp[1] + 1.6, tmp[2], GL.star, 1, 0.95, 0.8, 4, 0.35);
    }
    // the track: two rails catching the lamplight, sleepers, lamps every 60 m
    {
      const T = this.trk, m = T.length / 4;
      const rk = 0.18 + 0.45 * n;
      for (let i = 0; i + 1 < m; i++) {
        const a = i * 4, b = a + 4;
        const dx = T[b] - T[a], dz = T[b + 2] - T[a + 2], l = Math.hypot(dx, dz) || 1;
        const px = (-dz / l) * 0.8, pz = (dx / l) * 0.8;
        stroke(cv, cam, T[a] + px, T[a + 1], T[a + 2] + pz, T[b] + px, T[b + 1], T[b + 2] + pz, rk * 0.9, rk * 0.85, rk * 0.75);
        stroke(cv, cam, T[a] - px, T[a + 1], T[a + 2] - pz, T[b] - px, T[b + 1], T[b + 2] - pz, rk * 0.9, rk * 0.85, rk * 0.75);
        if (i % 8 === 0) {
          const ph = ihash(i, 5);
          const b2 = n * (0.75 + 0.25 * Math.sin((TAU * 3 * tt) / L + ph * 9));
          glowPoint(cv, cam, T[a] + px * 4, T[a + 1] + 4, T[a + 2] + pz * 4, GL.o, 1 * b2, 0.82 * b2, 0.5 * b2, 6, 0.35);
        }
      }
    }
    // floodlights wash the Peak Tower from below at night
    { const [px, pz] = SITES.peakTower; this.lights.add(px - 30, 380, pz + 25, 1.2 * n, 0.95 * n, 0.7 * n, 90); this.lights.add(px + 25, 380, pz + 30, 1.0 * n, 0.9 * n, 0.8 * n, 90); }
    // ferries on the harbour far below
    for (let k = 0; k < 3; k++) {
      this.ferryAt(tt, k, this.tmp);
      const to = k === 2 ? SITES.ferryWanChai : SITES.ferryCentral, from = SITES.ferryTST;
      this.ferry.draw(cv, cam, s, tt, this.lights, this.tmp[0], 0, this.tmp[1], Math.atan2(to[0] - from[0], to[1] - from[1]), k, 1.3);
      wake(this.rings, (qq, out) => this.ferryAt(qq, k, out), tt, 4, 2.5, 1.2);
    }
    this.city.draw(cv, cam, s, tt, L);
    this.towers.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 700, 1.8);
    drawTerrain(cv, cam, this.hf, s, { near: 40, far: 10000, grow: 0.024, waterLevel: 0.5, tag: 2, gain: 0.85, rimGain: 2, wave: [0.2, 3, 500, L], tt });
    drawStreetLights(cv, cam, this.street, tt, L, n, 1);
    {
      const S = this.shoreLamps;
      for (let i = 0; i < S.length; i += 3) {
        if (!cam.project(S[i], S[i + 1], S[i + 2])) continue;
        const tw = 0.75 + 0.25 * Math.sin((TAU * 4 * tt) / L + i * 0.37);
        const b = (0.25 + 0.6 * n) * tw;
        if (cv.putF(cam.sx, cam.sy, cam.sd - 1, GL.dot, b, b * 0.85, b * 0.55)) cv.washAdd(Math.floor(cam.sy) * cv.cols + Math.floor(cam.sx), b * 0.08, b * 0.06, b * 0.03);
      }
    }
    for (let k = 0; k < this.roads.length; k++) lightTrail(cv, cam, tt, L, this.roads[k], cv.cols > 300 ? 60 : 36, 2 + k, [1, 0.95, 0.8], [1, 0.2, 0.12], 5 + k);
    const mistO = { density: 1, height: 700, mist: 0.45, mistLo: 470, mistHi: 720, mistScale: 300, mistDrift: 2 };
    atmosphere(cv, cam, s, tt, L, mistO, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // searchlights from the rooftops all night, the laser show for a stretch of the night
    const show = smooth(0.5, 0.54, u) * (1 - smooth(0.74, 0.78, u));
    for (let k = 0; k < this.lasers.length; k++) {
      const p = this.lasers[k];
      if (n > 0.3) beam(cv, cam, p[0], p[1], p[2], 0.4 * Math.sin((TAU * 3 * tt) / L + k * 1.7), 0.6 + 0.25 * Math.sin((TAU * 2 * tt) / L + k), 2500, 0.3 * n, 0.32 * n, 0.38 * n, false, 0.08);
      if (show > 0.01) for (let b = 0; b < 2; b++) {
        const c = [[0.3, 1, 0.45], [0.3, 0.85, 1], [0.75, 0.4, 1]][(k + b) % 3];
        beam(cv, cam, p[0], p[1], p[2], Math.PI + 0.9 * Math.sin((TAU * (4 + b) * tt) / L + k * 2.1), 0.15 + 0.4 * (0.5 + 0.5 * Math.sin((TAU * (5 + k) * tt) / L + b)), 2500, c[0] * show, c[1] * show, c[2] * show, true, 0.14);
      }
    }
    for (let k = 0; k < this.tops.length; k++) { const b = this.tops[k]; beacon(cv, cam, tt, L, b[0], b[1] + 2, b[2], 30 + (k % 3) * 5, k * 0.37); }
    // aircraft lights crossing high over Kowloon
    for (let k = 0; k < 2; k++) {
      const a = (TAU * tt) / L + k * Math.PI;
      const ax = 500 + 5000 * Math.sin(a), az = 3500 + 2500 * Math.cos(a);
      const blink = fract((tt * (40 + k * 10)) / L + k * 0.3) < 0.25;
      glowPoint(cv, cam, ax, 1100 + 200 * k, az, blink ? GL.star : GL.dot, blink ? 1 : 0.7, blink ? 0.25 : 0.7, blink ? 0.2 : 0.75, blink ? 60 : 0, 0.4);
    }
    atmosphere(cv, cam, s, tt, L, mistO);
    // the forest in the dark keeps only its wash where it is too dim to carry a letter: black OLED, letters on light
    {
      const gl = g.glyph, ink = g.ink, tg = cv.tag;
      for (let i = 0; i < gl.length; i++) {
        if (gl[i] === 0 || (tg[i] !== 2 && tg[i] !== 6)) continue;
        const j = i * 3, m = Math.max(ink[j], ink[j + 1], ink[j + 2]);
        if (m < 0.13) gl[i] = 0;
      }
    }
    cv.outline([0.1 + 0.15 * s.rim[0], 0.1 + 0.15 * s.rim[1], 0.16 + 0.2 * s.rim[2]], 1, 1.15, 2, [3, 5, 6]);
  }
}

export const scene: SceneDef = { id: 'china-victoria-peak', name: 'Victoria Peak', create: (o: SceneOptions) => new VictoriaPeak(o) };
