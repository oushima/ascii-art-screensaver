// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Li River, Guilin to Yangshuo; facts from Wikipedia "Li River", "Cormorant
// fishing" and Guilin tourism write-ups):
// - Fenglin karst: isolated limestone towers 100-200 m above the river, bases 100-400 m wide (height:width
//   0.5-1.5), near-vertical lower flanks with grey cliff streaks and rounded scrub-covered crowns, standing in
//   4-6 receding rows that get paler and bluer with distance, mist lying between the rows.
// - The river is 50-150 m wide (110 m here), slow and shallow, jade green, a near-mirror that breaks into wobbles
//   at ripples and wakes; peaks fall straight into the water on the outside of bends.
// - Bamboo rafts of 8-9 poles, 8-10 m long with an upturned bow; a fisherman standing at the stern in a conical
//   hat with a long pole; 4-8 cormorants perched upright on the edge, diving now and then; a lantern hangs at
//   the bow at night (night fishing).
// - Phoenix-tail bamboo clumps lean over the water along the banks; river cruise boats (white, 2-3 decks,
//   30-50 m) pass; the light goes from grey-green morning mist (ink-painting look) to sunset gold to a
//   moonlit night; every moment must read: pale mist behind dark-to-pale rows of cones, gold back light, and a
//   luminous blue moonlit mist with the moon's path on the water and the fishing lanterns.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas } from '../kit/canvas.js';
import { Camera, LoopPath, sway } from '../kit/camera.js';
import { Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { Lights } from '../kit/mesh.js';
import { cormorant, cruiseMesh, figure, flock, lantern, raftMesh, wake } from '../kit/cast.js';
import { TAU, loopTime, rng, fract, ihash } from '../kit/core.js';

const L = 120;
import type { Mood } from '../kit/tod.js';
// Scene moods: bright enough that every moment reads (the loop is mostly misty morning and golden hour), yet
// with dim, low-saturation skies; the night is a luminous moonlit blue rather than black.
const INK: Mood = { zenith: [0.15, 0.18, 0.18], horizon: [0.48, 0.53, 0.5], glow: [0.28, 0.27, 0.2], sunElev: 12, key: [0.78, 0.82, 0.74], amb: [0.4, 0.45, 0.43], rim: [0.6, 0.66, 0.6], fog: [0.55, 0.6, 0.57], fogDensity: 0.0013, stars: 0, moon: 0, lights: 0, clouds: [0.66, 0.7, 0.68], exposure: 1.05 };
const GOLD: Mood = { zenith: [0.1, 0.11, 0.2], horizon: [0.74, 0.5, 0.26], glow: [1.0, 0.56, 0.2], sunElev: 6, key: [1.3, 0.86, 0.46], amb: [0.24, 0.22, 0.24], rim: [1.4, 0.75, 0.34], fog: [0.62, 0.46, 0.3], fogDensity: 0.0012, stars: 0, moon: 0, lights: 0.1, clouds: [1.0, 0.7, 0.42], exposure: 1.05 };
const SUNSET: Mood = { zenith: [0.07, 0.07, 0.16], horizon: [0.66, 0.3, 0.2], glow: [1.0, 0.4, 0.16], sunElev: 0.5, key: [1.1, 0.5, 0.3], amb: [0.18, 0.15, 0.2], rim: [1.3, 0.55, 0.3], fog: [0.48, 0.28, 0.28], fogDensity: 0.0012, stars: 0.05, moon: 0.2, lights: 0.55, clouds: [1.0, 0.48, 0.34], exposure: 1.1 };
const MOON: Mood = { zenith: [0.04, 0.06, 0.14], horizon: [0.17, 0.25, 0.38], glow: [0.32, 0.36, 0.46], sunElev: -20, key: [0.62, 0.7, 0.95], amb: [0.16, 0.2, 0.3], rim: [0.55, 0.68, 1.0], fog: [0.22, 0.3, 0.44], fogDensity: 0.0012, stars: 0.7, moon: 1, lights: 1, clouds: [0.3, 0.36, 0.5], exposure: 1.4 };
const DAWN: Mood = { ...INK, horizon: [0.56, 0.48, 0.5], glow: [0.6, 0.4, 0.32], key: [0.85, 0.72, 0.66], fog: [0.56, 0.52, 0.54], lights: 0.2 };
const PAINT: PaintStyle = { near: 0.55, far: 0.5, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const RIVER_W = 110;
/** River centre line x(z): straight past the camera, bending left far ahead, right behind. */
const riverX = (z: number) => 160 * Math.sin(z / 900) - 40 * Math.sin(z / 260 + 0.6) * Math.min(1, Math.max(0, z / 600));

class LiRiver implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  // sun and moon both stand ahead, low over the bend: backlit cones, a gold then a silver path on the water
  private tod = new Timeline([
    { at: 0.0, mood: INK },
    { at: 0.24, mood: INK },
    { at: 0.32, mood: GOLD },
    { at: 0.47, mood: SUNSET },
    { at: 0.56, mood: MOON },
    { at: 0.84, mood: MOON },
    { at: 0.92, mood: DAWN },
  ], L, 345, 12, 20, 0.7);
  private sky: Sky;
  private hf: Heightfield;
  private water = new Water({ level: 0, body: [0.08, 0.22, 0.18], ripple: 0.45, scale: 7, streak: 0.6, reflect: 0.9, glitterPath: true });
  private flora = new Flora();
  private path: LoopPath;
  private raft = raftMesh(9, 9);
  private boat = cruiseMesh(38, 7);
  private rings = makeRings(48);
  private lights = new Lights(24);
  private p = new Float64Array(6);
  private q = new Float64Array(6);
  private tmp = [0, 0];
  private wide: boolean;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 36, minHFov: 46 });
    this.wide = this.cam.cyl;
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 1100, scale: 900, cover: 0.42, drift: 1 }, { alt: 600, scale: 300, cover: 0.3, drift: 2, gain: 0.6 }] });
    const hf = new Heightfield(512, 8, -2048, -1600);
    this.hf = hf;
    // the plain: banks a little above the water, the riverbed below it
    hf.each((x, z) => {
      const dr = Math.abs(x - riverX(z));
      return dr < RIVER_W / 2 ? -3 : 1.5 + Math.min(5, (dr - RIVER_W / 2) * 0.05);
    });
    const r = rng(o.seed * 31 + 7);
    const placed: number[][] = [];
    const tryPeak = (x: number, z: number, R: number, H: number) => {
      if (Math.abs(x - riverX(z)) < R * 0.55 + RIVER_W * 0.5 + 8) return false;
      for (const p of placed) if (Math.hypot(p[0] - x, p[1] - z) < (p[2] + R) * 0.95) return false;
      placed.push([x, z, R]);
      hf.karst(x, z, R, H, placed.length, 1.3 + r() * 0.9, 0.14);
      return true;
    };
    // the frame: towers rising from the water at the bend ahead, one on each side
    tryPeak(riverX(1150) + 260, 1150, 110, 200);
    tryPeak(riverX(1500) - 280, 1500, 130, 240);
    tryPeak(riverX(1900) + 60, 1900, 120, 230);
    // rows of towers receding along both banks: nearer ones lower and sparse, far ones taller and packed
    for (let k = 0; k < 2400 && placed.length < 230; k++) {
      const z = 350 + Math.pow(r(), 0.7) * 2900;
      const side = r() < 0.5 ? -1 : 1;
      const off = RIVER_W / 2 + 120 + Math.pow(r(), 1.3) * 1500;
      const far = (z - 300) / 2900;
      const R = 45 + r() * 75 + far * 50;
      const H = R * (1.5 + r() * 1.1);
      tryPeak(riverX(z) + side * (off + R * 0.6), z, R, H);
    }
    // a few low hills behind the camera so the wide views and the backward glance are not empty
    for (let k = 0; k < 40; k++) {
      const z = -1400 + r() * 1500, side = r() < 0.5 ? -1 : 1;
      tryPeak(riverX(z) + side * (RIVER_W / 2 + 250 + r() * 900), z, 70 + r() * 70, 90 + r() * 90);
    }
    // crowns of dark scrub, grey streaked limestone on the steep flanks (more cliff than scrub low down)
    hf.paint([{ ...TERRAIN_MATS.forest, albedo: [0.16, 0.32, 0.18], streak: 0.3 }, { ...TERRAIN_MATS.limestone, albedo: [0.56, 0.58, 0.55], streak: 0.8, hatch: 0.25 }, { ...TERRAIN_MATS.grass, albedo: [0.2, 0.34, 0.15] }, { ...TERRAIN_MATS.forest, albedo: [0.12, 0.27, 0.15], streak: 0.3 }],
      (x, z, h, slope) => (h < 8 ? 2 : slope > 0.62 && ihash(Math.floor(x / 20), Math.floor(h / 26)) < 0.8 ? 1 : ihash(Math.floor(x / 40), Math.floor(z / 40)) < 0.4 ? 3 : 0), 0.3);
    // bamboo clumps along both banks, leaning over the water; a few broadleaf trees behind
    for (let k = 0; k < 140; k++) {
      const z = -300 + r() * 1700, side = r() < 0.5 ? -1 : 1;
      const x = riverX(z) + side * (RIVER_W / 2 + 2 + r() * 10);
      if (hf.height(x, z) > 10) continue;
      this.flora.add('bamboo', x, hf.height(x, z), z, 7 + r() * 6, -side * (1.5 + r() * 2.5), k);
    }
    for (let k = 0; k < 90; k++) {
      const z = -300 + r() * 1700, side = r() < 0.5 ? -1 : 1;
      const x = riverX(z) + side * (RIVER_W / 2 + 16 + r() * 50);
      if (hf.height(x, z) > 10) continue;
      this.flora.add(r() < 0.7 ? 'broadleaf' : 'bamboo', x, hf.height(x, z), z, 6 + r() * 5, 0, 500 + k);
    }
    this.flora.colors = { leaf: [0.2, 0.46, 0.22], leaf2: [0.42, 0.6, 0.26], trunk: [0.32, 0.3, 0.2], flower: [1, 0.5, 0.6] };
    // the camera's closed glide: down the left half of the river, back up the right, always facing downstream
    const P: number[][] = [];
    for (let k = 0; k < 10; k++) {
      const a = (TAU * k) / 10;
      const z = 60 - 150 * Math.cos(a);
      P.push([riverX(z) - 22 * Math.sin(a), 3.2 + 1.2 * Math.sin(2 * a), z]);
    }
    this.path = new LoopPath(P);
  }

  /** The hero raft: drifts down with the camera a little ahead and inside the view, sways across the river. */
  private raftAt(tt: number, out: number[]) {
    this.path.at(tt / L, this.q);
    const a = (TAU * tt) / L;
    // it wanders relative to the camera (so it never sits still on the screen) but stays in view
    const z = this.q[2] + 31 + 5 * Math.sin(3 * a + 0.5);
    out[0] = this.q[0] + 3 + 4 * Math.sin(2 * a + 1) + 2 * Math.sin(5 * a); out[1] = z;
  }
  /** Cruise boats on a racetrack: downstream on the right, upstream on the left. */
  private boatAt(tt: number, k: number, out: number[]) {
    const ph = fract(tt / L + k * 0.5);
    const a = TAU * ph;
    const z = 700 - 1100 * Math.cos(a) * 0.5 + 200;
    out[0] = riverX(z) + 30 * Math.sin(a); out[1] = z;
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    const ahead = riverX(ez + 300) - ex;
    cam.set(ex, ey, ez, Math.atan2(ahead, 300) + 0.16 * sway(tt, L, 1, 3), 0.05 + 0.015 * sway(tt, L, 2, 5, 1));
    this.lights.clear();
    this.rings.n = 0;
    const night = s.lights;

    // boats first (they occlude terrain and water and get reflected by it)
    const tmp = this.tmp;
    this.raftAt(tt, tmp);
    const rx = tmp[0], rz = tmp[1];
    this.raftAt(tt + 0.5, tmp);
    const ryaw = Math.atan2(tmp[0] - rx, tmp[1] - rz);
    const bob = 0.06 * Math.sin((TAU * 23 * tt) / L);
    this.raft.draw(cv, cam, s, tt, this.lights, rx, bob, rz, ryaw, 1);
    const cy = Math.cos(ryaw), sy = Math.sin(ryaw);
    const onRaft = (lx: number, lz: number, out: number[]) => { out[0] = rx + lx * cy + lz * sy; out[1] = rz - lx * sy + lz * cy; };
    // fisherman at the stern with a hat and a long pole; cormorants along the edges
    onRaft(0, -3.2, tmp);
    figure(cv, cam, s, tmp[0], 0.2 + bob, tmp[1], 1.7, [0.32, 0.3, 0.26], 0, true, 4.5);
    for (let k = 0; k < 5; k++) {
      // each bird dives once per loop at its own time: gone under for 5 s, a ring where it went in
      const dive = fract(tt / L - 0.13 - k * 0.17);
      const side = k & 1 ? 1 : -1;
      onRaft(side * 0.75, -1.5 + k * 1.1, tmp);
      if (dive < 0.045) { addRing(this.rings, tmp[0] + side * 2, tmp[1], dive * L, 1.2); continue; }
      cormorant(cv, cam, s, tmp[0], 0.25 + bob, tmp[1], 0.75, Math.sin((TAU * 17 * tt) / L + k));
    }
    // the raft's lantern at the bow (night fishing)
    onRaft(0, 4.6, tmp);
    lantern(cv, cam, s, null, tmp[0], 1.9 + bob, tmp[1], 0.5, night, [1, 0.55, 0.2], 0.06 * Math.sin((TAU * 9 * tt) / L), 3);
    this.lights.add(tmp[0], 2.4, tmp[1], 0.5 * night, 0.3 * night, 0.1 * night, 7);
    wake(this.rings, (u, out) => this.raftAt(u, out), tt, 6, 1.6, 0.5);
    // more fishing rafts down the river, each with its fisherman, cormorants (one diving now and then) and a
    // lantern at night: the river is a working place
    for (let k = 0; k < 5; k++) {
      const z = 150 + k * 150 + 50 * Math.sin((TAU * tt) / L + k * 2.1);
      const x = riverX(z) + [22, -26, 12, -34, 30][k] + 6 * Math.sin((TAU * 2 * tt) / L + k);
      const yaw = 0.35 * Math.sin(k * 1.7) + 0.1 * Math.sin((TAU * tt) / L + k);
      this.raft.draw(cv, cam, s, tt, this.lights, x, 0, z, yaw, 2 + k);
      const c2 = Math.cos(yaw), s2 = Math.sin(yaw);
      figure(cv, cam, s, x - 3.2 * s2, 0.2, z - 3.2 * c2, 1.7, [0.3, 0.28, 0.24], 0, true, 4.5);
      for (let b = 0; b < 3; b++) {
        const dive = fract(tt / L - 0.07 * k - b * 0.31);
        const bx = x + (b - 1) * 0.8 * c2, bz = z + (b - 1) * 0.8 * -s2 + 1.5 * c2;
        if (dive < 0.04) { addRing(this.rings, bx + 1.5, bz, dive * L, 1); continue; }
        cormorant(cv, cam, s, bx, 0.25, bz, 0.75, Math.sin((TAU * 13 * tt) / L + b + k));
      }
      lantern(cv, cam, s, null, x + 4.6 * s2, 1.9, z + 4.6 * c2, 0.5, night, [1, 0.55, 0.2], 0.05 * Math.sin((TAU * 7 * tt) / L + k), 7 + k);
    }
    // cruise boats
    for (let k = 0; k < 2; k++) {
      this.boatAt(tt, k, tmp);
      const bx = tmp[0], bz = tmp[1];
      this.boatAt(tt + 0.5, k, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      this.boat.draw(cv, cam, s, tt, this.lights, bx, 0, bz, yaw, 9 + k);
      wake(this.rings, (u, out) => this.boatAt(u, k, out), tt, 5, 2.5, 0.9);
    }

    this.flora.draw(cv, cam, s, tt, L, 1400, 1);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 3600, grow: 0.018, wave: [0.25, 3, 400, L], tt, L, shimmer: 40 });
    const fogO = { density: 1.1, mist: 1, mistLo: 8, mistHi: 130, mistScale: 120, mistDrift: 1, height: 1500, thin: 1.4 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    // birds: a loose flock crossing the valley
    // birds: a loose flock circling over the valley ahead (a closed loop: no jump at the seam)
    const fa = (TAU * 2 * tt) / L;
    // dark birds against the pale mist by day, pale ones against the night; egrets low over the water
    const bc = s.night > 0.5 ? [0.55, 0.6, 0.72] : [0.1, 0.12, 0.12];
    flock(cv, cam, tt, L, this.wide ? 16 : 10, riverX(ez + 320) + 230 * Math.sin(fa), 70 + 20 * Math.sin(fa * 1.5), ez + 320 + 90 * Math.cos(fa), 25, bc, 5);
    const fe = (TAU * 3 * tt) / L;
    flock(cv, cam, tt, L, 5, riverX(ez + 120) + 60 * Math.sin(fe), 7 + 2 * Math.sin(fe * 2), ez + 120 + 40 * Math.cos(fe), 8, [0.85, 0.88, 0.85], 9);
    atmosphere(cv, cam, s, tt, L, fogO);
    // crisp cone silhouettes: the rim light of the mood traces every ridge against the paler rows behind
    cv.outline([s.rim[0] * 0.4 + 0.06, s.rim[1] * 0.4 + 0.07, s.rim[2] * 0.4 + 0.07], 1, 1.3, 2, [6, 3]);
  }
}

export const scene: SceneDef = { id: 'china-li-river', name: 'Li River', create: (o: SceneOptions) => new LiRiver(o) };
