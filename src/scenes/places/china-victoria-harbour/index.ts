// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Victoria Harbour, Hong Kong, from the Tsim Sha Tsui promenade at night; the
// geography, towers and their facts are in hk.ts, from Wikipedia / CTBUH pages and the landmarks' coordinates):
// - Looking south across the harbour (0.8-1.2 km wide here) at the island: Two IFC (412 m) on the right by the
//   Central piers, the Bank of China Tower (367 m) with its sloped triangular shafts and white-lit X braces,
//   Cheung Kong Center and The Center (neon bands) beside it, Central Plaza (374 m, triangular, colour crown)
//   and the Convention Centre's wing roof on the left over Wan Chai.
// - Behind them the Mid-Levels towers climb the slope to the dark ridge of Victoria Peak (552 m) and its
//   neighbours, with the Peak Tower's crescent roof lit at Victoria Gap; cloud drifts over the summits.
// - On the water: green-and-white Star Ferries shuttle between Tsim Sha Tsui and the Central and Wan Chai piers,
//   a red-sailed junk tacks across, a lit cruise boat circles; every lit facade throws long broken colour
//   reflections down the water.
// - Light: blue hour into night; at night the facades run their LED shows and the nightly light show (lasers
//   and searchlights from the rooftops) plays as the memorable moment of the loop.
// - Camera: a slow lateral glide along the promenade (a closed loop between the Star Ferry pier and the Avenue
//   of Stars), aim wandering along the skyline. Portrait screens aim at the Central cluster (IFC and BOC).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights } from '../kit/mesh.js';
import { Water, makeRings } from '../kit/water.js';
import { Heightfield, drawTerrain } from '../kit/terrain.js';
import { beacon, cruiseMesh, glowPoint, lightTrail, wake } from '../kit/cast.js';
import { GL } from '../kit/canvas.js';
import { TAU, clamp01, fract, loopTime, smooth } from '../kit/core.js';
import { SITES, TowerField, sideOf, beam, cityLots, drawStreetLights, hkTerrain, islandShore, landmarks, peakTower, redJunk, starFerry, streetLights } from './hk.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.55, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const NIGHT = { ...MOODS.night, horizon: [0.13, 0.09, 0.16], glow: [0.08, 0.07, 0.12], stars: 0.25, fogDensity: 0.00035, fog: [0.07, 0.065, 0.11], key: [0.3, 0.33, 0.45], rim: [0.35, 0.4, 0.6] };
const BLUE = { ...MOODS.blue, horizon: [0.16, 0.14, 0.24], glow: [0.3, 0.16, 0.2], fogDensity: 0.0004, fog: [0.13, 0.12, 0.2] };
const DUSK = { ...MOODS.dusk, fogDensity: 0.00045, lights: 1, horizon: [0.32, 0.16, 0.2], glow: [0.7, 0.3, 0.16] };
const LASER = [[0.3, 1, 0.45], [0.3, 0.85, 1], [0.75, 0.4, 1], [0.9, 0.95, 1], [0.3, 1, 0.45]];

class VictoriaHarbour implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([{ at: 0, mood: DUSK }, { at: 0.14, mood: BLUE }, { at: 0.32, mood: NIGHT }, { at: 0.86, mood: BLUE }], L, 285, 200, 48);
  private sky: Sky;
  private hf: Heightfield;
  private towers = new Mesh();
  private city: TowerField;
  private water = new Water({ level: 0, body: [0.02, 0.035, 0.06], ripple: 0.75, scale: 10, streak: 1, reflect: 0.92, glitter: 0.3 });
  private ferry = starFerry();
  private junk = redJunk(32);
  private cruise = cruiseMesh(44, 9, [0.85, 0.85, 0.82], [0.2, 0.4, 0.8]);
  private rings = makeRings(48);
  private lights = new Lights(16);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private tops: number[][];
  private lasers: number[][];
  private street: Float32Array;
  private road: number[][];
  private aimX: number; private swayX: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 31, minHFov: 23, minVFov: 30 });
    this.aimX = byAspect(this.cam.aspect, -950, -600);
    this.swayX = byAspect(this.cam.aspect, 200, 480);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 700, cover: 0.32, drift: 1, gain: 0.5 }], moonSize: 2.2 });
    this.hf = hkTerrain();
    const T = this.towers;
    T.tag = 4; T.loop = L; T.shimmer = 14; T.wave = [0.15, 4, 260, L];
    const lm = landmarks(T, L, false);
    peakTower(T);
    this.tops = lm.tops; this.lasers = lm.lasers;
    this.city = new TowerField(cityLots(o.seed, true, true, (x, z) => x > -4400 && x < 4600 && z < 2600 && (sideOf(x, z) === 1 || (x > -1800 && x < 3500 && Math.hypot(x - 200, z) > 900 && Math.hypot(x + 340, z + 60) > 1000))));
    this.street = streetLights(o.seed, 1700, true, true);
    // the waterfront roads of the island (Connaught Road, Harcourt Road, Gloucester Road)
    this.road = [];
    for (let x = -3000; x <= 3000; x += 250) this.road.push([x, 5, islandShore(x) - 40]);
    for (let x = 3000; x >= -3000; x -= 250) this.road.push([x, 5, islandShore(x) - 48]);
    // the promenade: a closed glide between the Star Ferry pier and the Avenue of Stars
    this.path = new LoopPath([[720, 9, -58], [180, 14, -72], [-340, 10, -60], [180, 6, -48]]);
  }

  private ferryAt(tt: number, k: number, out: number[]) {
    const to = k === 2 ? SITES.ferryWanChai : SITES.ferryCentral, from = SITES.ferryTST;
    // two crossings each way per loop; the cosine eases each ferry into and out of its pier
    const p = 0.5 - 0.5 * Math.cos((TAU * 2 * tt) / L + k * 2.2);
    out[0] = from[0] + (to[0] - from[0]) * p; out[1] = from[1] + (to[1] - from[1]) * p;
  }
  private junkAt(tt: number, out: number[]) {
    const a = (TAU * tt) / L;
    out[0] = -100 + 300 * Math.sin(a); out[1] = -330 + 90 * Math.cos(a);
  }
  private cruiseAt(tt: number, out: number[]) {
    const a = -(TAU * tt) / L + 1;
    out[0] = 700 + 420 * Math.sin(a); out[1] = -620 + 150 * Math.cos(a);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L), u = tt / L;
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(u, this.p);
    cam.lookAt(this.p[0], this.p[1], this.p[2], this.aimX + this.swayX * sway(tt, L, 1, 3, 0.4), 175 + 30 * sway(tt, L, 2, 3, 1), -1500);
    const n = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    const tmp = this.tmp;
    // ferries
    for (let k = 0; k < 3; k++) {
      this.ferryAt(tt, k, tmp);
      const to = k === 2 ? SITES.ferryWanChai : SITES.ferryCentral, from = SITES.ferryTST;
      const yaw = Math.atan2(to[0] - from[0], to[1] - from[1]);
      this.ferry.draw(cv, cam, s, tt, this.lights, tmp[0], 0, tmp[1], yaw, k, 1);
      if (n > 0.2) glowPoint(cv, cam, tmp[0], 7.5, tmp[1], GL.dot, 1, 0.95, 0.85, 3, 0.25);
      wake(this.rings, (q, out) => this.ferryAt(q, k, out), tt, 5, 2, 0.9);
    }
    // the junk (heading along its loop) and the cruise boat
    this.junkAt(tt, tmp); const jx = tmp[0], jz = tmp[1];
    this.junkAt(tt + 0.5, tmp);
    this.junk.draw(cv, cam, s, tt, this.lights, jx, 0, jz, Math.atan2(tmp[0] - jx, tmp[1] - jz), 7);
    wake(this.rings, (q, out) => this.junkAt(q, out), tt, 4, 2.5, 0.6);
    this.cruiseAt(tt, tmp); const bx = tmp[0], bz = tmp[1];
    this.cruiseAt(tt + 0.5, tmp);
    this.cruise.draw(cv, cam, s, tt, this.lights, bx, 0, bz, Math.atan2(tmp[0] - bx, tmp[1] - bz), 9);
    wake(this.rings, (q, out) => this.cruiseAt(q, out), tt, 4, 2.5, 0.7);
    // the island
    this.city.draw(cv, cam, s, tt, L);
    this.towers.draw(cv, cam, s, tt);
    drawTerrain(cv, cam, this.hf, s, { near: 900, far: 6500, grow: 0.018, waterLevel: 0.5, tag: 2, gain: 1.25, rimGain: 2.2, wave: [0.2, 3, 500, L], tt });
    drawStreetLights(cv, cam, this.street, tt, L, n, 0.9);
    lightTrail(cv, cam, tt, L, this.road, cv.cols > 300 ? 70 : 40, 2, [1, 0.95, 0.8], [1, 0.2, 0.12], 5);
    atmosphere(cv, cam, s, tt, L, { density: 1, height: 500, mist: 0.6, mistLo: 360, mistHi: 640, mistScale: 420, mistDrift: 1 }, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // the light show: lasers fan out from the rooftops (the memorable moment), searchlights sweep all night
    const show = smooth(0.42, 0.46, u) * (1 - smooth(0.7, 0.74, u));
    for (let k = 0; k < this.lasers.length; k++) {
      const q = this.lasers[k];
      if (n > 0.3) {
        const az = Math.PI + 0.6 * Math.sin((TAU * 3 * tt) / L + k * 1.7), el = 0.55 + 0.25 * Math.sin((TAU * 2 * tt) / L + k);
        beam(cv, cam, q[0], q[1], q[2], az, el, 2500, 0.35 * n, 0.37 * n, 0.42 * n, false, 0.1);
      }
      if (show > 0.01) for (let b = 0; b < 3; b++) {
        const c = LASER[(k + b) % LASER.length];
        const az = 0.9 * Math.sin((TAU * (4 + b) * tt) / L + k * 2.1 + b * 2) + (b - 1) * 0.35;
        const el = 0.12 + 0.35 * (0.5 + 0.5 * Math.sin((TAU * (5 + k) * tt) / L + b * 1.3));
        beam(cv, cam, q[0], q[1], q[2], az, el, 3000, c[0] * show, c[1] * show, c[2] * show, true, 0.16);
      }
    }
    for (let k = 0; k < this.tops.length; k++) { const b = this.tops[k]; beacon(cv, cam, tt, L, b[0], b[1] + 2, b[2], 30 + (k % 3) * 5, k * 0.37); }
    // a helicopter crossing high over the harbour (red and white blink)
    {
      const a = (TAU * tt) / L;
      const hx = -400 + 2600 * Math.sin(a), hz = -2600 + 1700 * Math.cos(a);
      const blink = fract((tt * 50) / L) < 0.3;
      glowPoint(cv, cam, hx, 650, hz, blink ? GL.star : GL.dot, blink ? 1 : 0.6, blink ? 0.2 : 0.6, blink ? 0.15 : 0.65, blink ? 20 : 0, 0.4);
    }
    atmosphere(cv, cam, s, tt, L, { density: 1, height: 500, mist: 0.6, mistLo: 360, mistHi: 640, mistScale: 420, mistDrift: 1 });
    cv.outline([0.1 + 0.15 * s.rim[0], 0.1 + 0.15 * s.rim[1], 0.16 + 0.2 * s.rim[2]], 1, 1.15, 2, [3, 5]);
    void clamp01;
  }
}

export const scene: SceneDef = { id: 'china-victoria-harbour', name: 'Victoria Harbour', create: (o: SceneOptions) => new VictoriaHarbour(o) };
