// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Forbidden City, Beijing; facts from Wikipedia en/zh "Hall of Supreme Harmony",
// "Forbidden City" and Palace Museum descriptions):
// - The Hall of Supreme Harmony (Taihedian): 11 bays by 5, 64 x 37 m, ridge 26.9 m above its platform (35 m
//   above the courtyard), a double-eave hip roof (chongyan wudian, the highest rank) in yellow glazed tile with
//   upturned corners, chiwen ornaments (3.4 m) at the ridge ends and the full row of ten beasts on each hip;
//   vermilion columns and walls, lattice doors in the middle bays, blue-green painted brackets under the eaves.
// - It stands on the three-tier white marble Xumizuo terrace (8.13 m) that also carries the Hall of Central
//   Harmony (square, pyramid roof) and the Hall of Preserving Harmony (double-eave hip-and-gable), whose roofs
//   show behind it; the central stair has the carved imperial ramp in the middle.
// - The courtyard in front is about 200 x 190 m of grey brick paving with a white marble central path and no
//   trees, closed east and west by long corridor wings and the Tiren and Hongyi pavilions.
// - The sheet asks for the Meridian Gate courtyard and a corner tower: from the Meridian Gate the Hall is hidden
//   by the Gate of Supreme Harmony, and the corner towers stand on the outer wall 400 m away, out of sight from
//   any courtyard; so the view is the Hall's own courtyard and the corner tower is left out.
// - Light: red-gold dusk on the vermilion and gold, then a dark night lit by palace lanterns along the path,
//   floodlights at the terrace and a light snowfall; crows circle the roofs at dusk.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas } from '../kit/canvas.js';
import { Camera, LoopPath, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, mat } from '../kit/mesh.js';
import { RAMP } from '../kit/canvas.js';
import { balustrade, ridgeTile, brackets, columnRed, glazedTile, greyBrick, hall, lattice, marble, paving, terrace, TILE_COLORS, vermilion, wall } from '../kit/arch.js';
import { flock, lantern, precip } from '../kit/cast.js';
import { cylinder } from '../kit/mesh.js';
import { TAU, clamp01, loopTime, smooth } from '../kit/core.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.55, far: 0.45, rays: 0.04, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const HALL_Z = 178, TER_FRONT = 140;

class ForbiddenCity implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: MOODS.golden }, { at: 0.16, mood: MOODS.sunset }, { at: 0.3, mood: MOODS.dusk },
    { at: 0.44, mood: { ...MOODS.blue, key: [0.2, 0.24, 0.38], exposure: 1.05 } }, { at: 0.56, mood: MOODS.night }, { at: 0.84, mood: MOODS.dawn },
  ], L, 235, 140, 34);
  private sky: Sky;
  private mesh = new Mesh();
  private lights = new Lights(48);
  private path: LoopPath;
  private p = new Float64Array(6);
  private lanternPos: number[][] = [];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 34, minHFov: 44 });
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 520, cover: 0.38, drift: 1 }], moonSize: 2.4 });
    const m = this.mesh;
    m.tag = 4;
    m.loop = L;
    m.shimmer = 40;
    m.wave = [0.32, 4, 70, L];
    const tile = glazedTile(TILE_COLORS.yellow);
    const ridge = ridgeTile([0.92, 0.62, 0.15]);
    const red = vermilion();
    // courtyard paving with the marble imperial path down the axis
    m.quad([-100, 0, -10], [100, 0, -10], [100, 0, 200], [-100, 0, 200], paving([0.36, 0.34, 0.31]), 5);
    m.quad([-3.2, 0.03, -10], [3.2, 0.03, -10], [3.2, 0.03, TER_FRONT - 15], [-3.2, 0.03, TER_FRONT - 15], marble(1.2, 2.4, [0.8, 0.79, 0.74]));
    // the three-tier platform (deep: it carries all three great halls)
    const top = terrace(m, { cx: 0, cz: TER_FRONT + 100, tiers: [{ w: 130, d: 200, h: 2.9 }, { w: 118, d: 188, h: 2.7 }, { w: 106, d: 176, h: 2.5 }], stone: marble(0.9, 2.2, [0.6, 0.6, 0.58]), rail: balustrade([1, 0.98, 0.92]), stairW: 22, rampW: 7, railH: 1.4 });
    // the Hall of Supreme Harmony
    hall(m, { cx: 0, cz: HALL_Z, y0: top, bays: 11, bayW: 5.8, depth: 31, colH: 8.6, roof: 'hip', eaves: 2, roofH: 10.2, overhang: 3.2, tile, ridgeMat: ridge, chiwen: 3.4, beasts: 10, doors: 7, sweep: 1.6, upturn: 2.4, wall: red, column: mat([0.82, 0.16, 0.1], RAMP.timber, { wash: 0.2 }), door: lattice([0.3, 0.06, 0.04]), bracket: brackets(), porch: 3 });
    // Hall of Central Harmony (square, pyramid roof) and Hall of Preserving Harmony behind
    hall(m, { cx: 0, cz: 232, y0: top, bays: 5, bayW: 4.6, depth: 23, colH: 7, roof: 'pyramid', roofH: 7.5, tile, ridgeMat: ridge, upturn: 1, wall: red });
    hall(m, { cx: 0, cz: 288, y0: top, bays: 9, bayW: 5.2, depth: 24, colH: 8, roof: 'hipGable', eaves: 2, roofH: 8.2, tile, ridgeMat: ridge, chiwen: 2.4, beasts: 9, upturn: 1.2, wall: red });
    // the east and west sides: long corridor wings and the two pavilions facing each other across the court
    for (const sx of [-1, 1]) {
      const yaw = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      for (const [z0, z1] of [[-8, 70], [118, 196]]) {
        const zc = (z0 + z1) / 2, n = Math.round((z1 - z0) / 4.5);
        hall(m, { cx: sx * 96, cz: zc, y0: 0, yaw, bays: n, bayW: (z1 - z0) / n, depth: 9, colH: 4.6, roof: 'hipGable', roofH: 3.4, tile, ridgeMat: ridge, upturn: 0.4, doors: n, wall: red });
      }
      // Tiren Ge (east) / Hongyi Ge (west): two-storey pavilions on a platform
      m.box(sx * 92, 0, 94, 30, 1.6, 26, marble(0.8, 2), yaw);
      hall(m, { cx: sx * 92, cz: 94, y0: 1.6, yaw, bays: 9, bayW: 3.2, depth: 14, colH: 6.5, roof: 'hipGable', eaves: 2, roofH: 6, tile, ridgeMat: ridge, chiwen: 1.4, beasts: 5, upturn: 0.8, wall: red });
      // the palace wall behind
      wall(m, sx * 102, -12, sx * 102, 330, 0, 10, 3, red, tile, 0);
    }
    // the south side behind the camera: the Gate of Supreme Harmony and its wings (seen on wide screens)
    hall(m, { cx: 0, cz: -24, y0: 4, yaw: Math.PI, bays: 9, bayW: 5.6, depth: 22, colH: 8, roof: 'hipGable', eaves: 2, roofH: 7.5, tile, ridgeMat: ridge, chiwen: 2.2, upturn: 1.1, wall: red });
    m.box(0, 0, -24, 56, 4, 30, marble(0.8, 2.2));
    for (const sx of [-1, 1]) wall(m, sx * 32, -20, sx * 100, -20, 0, 10, 3, red, tile, 0);
    // bronze vats along the sides of the courtyard
    const bronze = mat([0.42, 0.3, 0.16], RAMP.metal, { gloss: 0.6, wash: 0.08 });
    for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) cylinder(m, sx * 58, 30 + k * 40, 0, 1.4, 1.1, 1.3, 8, bronze, bronze);
    // palace lanterns on posts along the imperial path
    const post = greyBrick([0.25, 0.2, 0.16]);
    for (let k = 0; k < 6; k++) for (const sx of [-1, 1]) {
      const z = 34 + k * 17, x = sx * 8;
      m.box(x, 0, z, 0.35, 3.2, 0.35, post, 0, null);
      this.lanternPos.push([x, 3.6, z]);
    }
    // the camera: a slow closed push up the axis and back along the side, always facing the hall, never resting
    this.path = new LoopPath([[0, 10, 4], [20, 12, 36], [12, 14, 72], [-8, 13, 84], [-24, 11, 42]]);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const near = Math.min(1, Math.max(0.3, (HALL_Z - this.p[2] - 60) / 100)); // close up, keep the hall framed
    const tx = near * (14 * sway(tt, L, 2, 3, 0.5) + 6 * sway(tt, L, 5, 7, 2)), ty = 15 + 5 * sway(tt, L, 2, 3, 1);
    cam.lookAt(this.p[0], this.p[1], this.p[2], tx, ty, HALL_Z);
    const night = s.lights;
    this.lights.clear();
    // floodlights at the foot of the terrace wash the hall front from below at night
    for (const fx of [-24, -8, 8, 24]) this.lights.add(fx, 9.5, HALL_Z - 21, 1.1 * night, 0.7 * night, 0.4 * night, 24);
    // the golden roofs are floodlit too at night, so they stay gold instead of going olive under the moon
    for (const fx of [-26, 0, 26]) this.lights.add(fx, 26, HALL_Z - 34, 1.0 * night, 0.75 * night, 0.35 * night, 40);
    // lanterns: swing a little, light the paving around them
    for (let k = 0; k < this.lanternPos.length; k++) {
      const q = this.lanternPos[k];
      const sw = 0.08 * Math.sin((TAU * (5 + (k % 3)) * tt) / L + k);
      lantern(cv, cam, s, this.lights, q[0], q[1], q[2], 0.9, night, [1, 0.24, 0.1], sw, k);
    }
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.sky.draw(cv, cam, s, tt);
    // crows circling over the roofs at dusk
    const a = (TAU * tt) / L * 3;
    const dusk = clamp01(1.2 - Math.abs(tt / L - 0.3) * 4);
    if (dusk > 0) flock(cv, cam, tt, L, 12, 30 * Math.cos(a), 52 + 6 * Math.sin(a * 2), HALL_Z - 10 + 30 * Math.sin(a), 18, [0.05 + 0.2 * s.night, 0.05 + 0.2 * s.night, 0.07 + 0.25 * s.night], 3);
    atmosphere(cv, cam, s, tt, L, { density: 0.7, height: 200 });
    cv.outline([s.rim[0] * 0.35 + 0.05, s.rim[1] * 0.3 + 0.04, s.rim[2] * 0.25 + 0.04], 1, 1.12, 4);
    // snow falls through the night part of the loop
    const snow = smooth(0.5, 0.6, tt / L) * (1 - smooth(0.82, 0.9, tt / L));
    if (snow > 0.02) precip(cv, cam, tt, L, 'snow', Math.round(900 * snow * (cv.cols * cv.rows) / 20000), 45, [0.85 * snow + 0.1, 0.88 * snow + 0.1, 0.95 * snow + 0.12], 5, 7, 0.6);
  }
}

export const scene: SceneDef = { id: 'china-forbidden-city', name: 'Forbidden City', create: (o: SceneOptions) => new ForbiddenCity(o) };
