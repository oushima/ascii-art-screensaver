// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Huangshan, the Yellow Mountains, Anhui; facts from Wikipedia "Huangshan" and
// "Pinus hwangshanensis", China Daily and travel-office pages on the Guest-Greeting Pine):
// - A granite massif of steep, fluted pillars and peaks: Lotus Peak 1,864 m, Bright Summit 1,860 m, Celestial
//   Capital 1,829 m; pale grey granite cut by vertical joints, rounded crowns, pines on every ledge and top.
// - The sea of clouds (yunhai) fills the valleys below about 1,500 m; the peaks stand out of it like islands,
//   in layer after layer that fade with distance (the ink-wash look); clouds pour over the cols.
// - Huangshan pines grow straight out of cracks in the rock: twisting trunks, level branches, flat layered needle
//   pads, flat crowns. The Guest-Greeting Pine (over 1,600 m): about 10 m tall, trunk girth 2.16 m, its two long
//   branches reach 9.6 m out to one side like an arm held out to welcome guests. It frames the foreground here.
// - More than 60,000 carved stone steps climb the peaks; here a flight winds up the nearest pillar, railed with
//   chains, with tiny hikers (head torches before dawn: people climb at night for the sunrise).
// - Light: the loop runs moonlit night, blue hour, pink dawn, the sun rising out of the cloud sea in the east,
//   gold morning; then the clouds swell up and close in, and dusk falls into night. World: x east, y up (0 is
//   the cloud top, about 1,500 m), z north; the view looks north-north-east with the sunrise to the right.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Material, Mesh, mat } from '../kit/mesh.js';
import { figure, flock, glowPoint, stroke } from '../kit/cast.js';
import { CloudSea, FarRidges, HUANG_PINE, granite, huangPine, mistStream, spire } from '../kit/china-huangshan-peaks.js';
import { TAU, clamp01, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SUN_AZ = 34, MOON_AZ = -35;

const NIGHT = { ...MOODS.night, key: [0.34, 0.4, 0.56], amb: [0.16, 0.19, 0.24], rim: [0.5, 0.58, 0.85], exposure: 1.3, clouds: [0.16, 0.18, 0.26] };
const DAWN = { ...MOODS.dawn, amb: [0.2, 0.17, 0.24], horizon: [0.42, 0.22, 0.26], glow: [0.9, 0.42, 0.3], clouds: [0.95, 0.55, 0.55], sunElev: -1 };
const SUNRISE = { ...MOODS.sunset, amb: [0.2, 0.15, 0.2], sunElev: 1.5, horizon: [0.55, 0.28, 0.18], glow: [1.1, 0.5, 0.16], clouds: [1.05, 0.62, 0.42], key: [1.2, 0.62, 0.36] };
const GOLD = { ...MOODS.golden, amb: [0.24, 0.2, 0.24], sunElev: 9, clouds: [1.0, 0.8, 0.6], fogDensity: 0.0009 };
const CLOSE = { ...MOODS.mist, sunElev: 6, zenith: [0.05, 0.05, 0.08], horizon: [0.22, 0.2, 0.22], glow: [0.3, 0.22, 0.16], fog: [0.3, 0.28, 0.3], fogDensity: 0.0026, clouds: [0.62, 0.6, 0.62], exposure: 0.95 };

/** Places of the near pillars (x, z, foot radius, top height, seed) */
interface Pillar { x: number; z: number; r: number; top: number; seed: number; dome?: number }

class Huangshan implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: NIGHT }, { at: 0.13, mood: MOODS.blue }, { at: 0.23, mood: DAWN }, { at: 0.32, mood: SUNRISE },
    { at: 0.43, mood: GOLD }, { at: 0.56, mood: GOLD }, { at: 0.65, mood: CLOSE }, { at: 0.76, mood: MOODS.dusk }, { at: 0.86, mood: NIGHT },
  ], L, SUN_AZ, MOON_AZ, 32);
  private sky: Sky;
  private hf: Heightfield;
  private sea: CloudSea;
  private ridges: FarRidges;
  private rock = new Mesh();
  private near = new Mesh();
  private stair = new Mesh();
  private path: LoopPath;
  private pillars: Pillar[] = [];
  private pines: number[][] = [];
  private greetingRoot: number[] = [];
  private companionRoot: number[] = [];
  private stairPts: number[][] = [];
  private rails: number[][] = [];
  private p = new Float64Array(6);
  private wide: boolean;
  private aimX: number; private swayK: number; private back: number; private tilt: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 40, minHFov: 50, minVFov: 30 });
    this.wide = this.cam.cyl;
    this.aimX = byAspect(this.cam.aspect, 0.16, 0.27); this.swayK = byAspect(this.cam.aspect, 0.04, 0.09); this.back = byAspect(this.cam.aspect, 9, 0); this.tilt = byAspect(this.cam.aspect, 0.07, 0);
    this.sky = new Sky(L, { seed: o.seed, sun: false, starDensity: 8, clouds: [{ alt: 900, scale: 700, cover: 0.3, drift: 1, gain: 0.55 }] });
    this.sea = new CloudSea(L, { level: 13, amp: 41, scale: 132, gain: 1.45, scatter: 0.32, drift: 1, drift2: -1, swell: [55, 1, 0.66] });
    this.ridges = new FarRidges([
      { dist: 9000, height: 1100, rough: 1.4, seed: 21, fog: 0.82 },
      { dist: 5600, height: 720, rough: 2.2, seed: 13, fog: 0.64, jag: 1.6 },
      { dist: 3400, height: 420, rough: 3.4, seed: 5, fog: 0.45, jag: 2 },
    ], -20);
    const r = rng(o.seed * 977 + 3);

    // ---- far field: a heightfield of fluted granite pillars and peaks standing in the cloud basin
    const hf = new Heightfield(512, 6, -1536, -900);
    this.hf = hf;
    hf.each((x, z) => -200 + 50 * Math.sin(x / 310 + 1) * Math.cos(z / 270));
    hf.ridges(140, 700, 3);
    const stampPillar = (cx: number, cz: number, R: number, H: number, seed: number) => {
      const a0 = ihash(seed, 3) * TAU, a1 = ihash(seed, 5) * TAU;
      hf.stamp(cx, cz, R * 1.3, (q, ang) => {
        const wob = 1 + 0.1 * Math.sin(3 * ang + a0) + 0.07 * Math.sin(7 * ang + a1) + 0.05 * Math.sin(13 * ang + a0 * 2);
        const qq = q / wob;
        if (qq >= 1) return -1e9;
        return H * Math.pow(1 - qq * qq, 0.49) - 34 * qq; // a rounded dome on steep but curving flanks
      });
    };
    // clusters of pillars (Huangshan peaks are groups of fins and needles), receding in rows
    let placed = 0;
    const sites: number[][] = [];
    for (let k = 0; k < 2000 && placed < 30; k++) {
      const z = 480 + Math.pow(r(), 0.9) * 1600;
      const x = (r() - 0.5) * 2 * (250 + z * 1.15);
      if (Math.abs(x) > 1450) continue;
      void 0;
      // islands with cloud between them: keep clusters apart
      if (sites.some((q) => Math.hypot(q[0] - x, (q[1] - z) * 1.4) < 380)) continue;
      sites.push([x, z]);
      const far = (z - 480) / 1600;
      // a rounded granite dome, with a fin of smaller rounded humps running off it (Huangshan's whaleback crests),
      // standing out of the cloud: no needles or straight-sided columns
      const R0 = 90 + r() * 80 + far * 60;
      const H0 = 50 + r() * 120 + far * 150;
      stampPillar(x, z, R0, H0, placed * 7);
      const dir = r() * TAU, cl = 2 + Math.floor(r() * 3);
      for (let j = 1; j <= cl; j++) {
        const d = R0 * (0.55 + 0.5 * j), R = R0 * (0.62 - 0.08 * j) * (0.8 + 0.4 * r());
        stampPillar(x + Math.sin(dir) * d, z + Math.cos(dir) * d * 0.8, R, H0 * (0.85 - 0.15 * j) * (0.8 + 0.4 * r()), placed * 7 + j);
      }
      placed++;
    }
    // a few big domed massifs behind (Lotus and Bright Summit style), wide and tall
    stampPillar(-420, 1700, 130, 360, 901); stampPillar(460, 1850, 150, 390, 902); stampPillar(-40, 2050, 110, 330, 903);
    hf.paint([{ ...TERRAIN_MATS.rock, albedo: [0.5, 0.49, 0.47], hatch: 0.6 }, { ...TERRAIN_MATS.forest, albedo: [0.1, 0.24, 0.15] }],
      (x, z, h, slope) => (slope < 0.45 && ihash(Math.floor(x / 18), Math.floor(z / 18)) < 0.75 ? 1 : 0), 0.2);

    // ---- near pillars as meshes (faceted granite that keeps its joints up close)
    const G = granite([0.67, 0.65, 0.59], 3.4, 8, 0.4);
    const rk = this.rock;
    rk.tag = 4; rk.loop = L; rk.shimmer = 14; rk.wave = [0.18, 3, 160, L];
    const nr = this.near; nr.tag = 9; nr.loop = L; nr.shimmer = 30; nr.wave = [0.2, 4, 30, L];
    // the viewpoint's own outcrop (left foreground) and the hero pillar with the stair (right middle)
    for (const q of [[-8, 16, 15, 203], [66, 168, 30, 182], [24, 150, 18, 92], [-100, 270, 42, 172], [170, 380, 50, 188], [-220, 400, 50, 160], [250, 190, 26, 108], [-35, 440, 34, 128], [340, 300, 46, 150], [-335, 210, 38, 118], [95, 530, 44, 140]]) {
      this.pillars.push({ x: q[0], z: q[1], r: q[2], top: q[3], seed: this.pillars.length + 1 });
    }
    for (const P of this.pillars) {
      // Huangshan's peaks are rounded granite: steep, curving flanks up to a domed crown (whale-backs and
      // sugar-loaves), never straight-sided columns. Outside the viewpoint's own ledge the whole part above the cloud
      // is one rounded dome.
      if (P.seed !== 1) P.r = Math.max(P.r, P.top * (P.seed === 2 ? 0.85 : 0.6));
      const r1 = P.r * (0.78 + 0.08 * ihash(P.seed, 1));
      P.dome = P.seed === 1 ? r1 * 0.9 : P.top + 30;
      // the viewpoint's own rock is close: its own mesh, no outline (its slow-moving edge would hold one letter)
      // KEEP: named dome dimensions prevent treating them as an object tag. Root the pines on
      // the generated rock vertices so changes in dome height cannot leave them floating.
      const rings = spire(P.seed === 1 ? this.near : rk, P.x, P.z, -90, P.top, P.r * 1.1, r1, P.seed === 2 ? 18 : 14, 3, P.seed, G,
        { domeScale: P.dome / r1, domeSections: P.seed === 1 ? 3 : 8 });
      if (P.seed === 1) {
        const crown = rings.slice(4).flat();
        const rootNear = (x: number, z: number) => crown.reduce((best, p) =>
          (p[0] - x) ** 2 + (p[2] - z) ** 2 < (best[0] - x) ** 2 + (best[2] - z) ** 2 ? p : best);
        this.greetingRoot = rootNear(P.x + 3, P.z - 4);
        this.companionRoot = rootNear(P.x - 5, P.z + 4);
      }
      // pines on the crown and ledges
      const n = 4 + Math.floor(ihash(P.seed, 7) * 4);
      for (let k = 0; k < n; k++) {
        const turn = ihash(P.seed, k, 2);
        const ring = rings[4 + Math.floor(ihash(P.seed, k, 3) * (rings.length - 5))];
        const [x, y, z] = ring[Math.floor(turn * ring.length)];
        this.pines.push([x, y - 0.35, z, 5 + 5 * ihash(P.seed, k, 5), turn * TAU, P.seed * 10 + k]);
      }
    }
    // ---- the stone stair: down from the viewpoint along a knife-edge fin, over the col, then winding up the hero
    // pillar's flank to its crown; chain rail on posts; carved steps on top of a fin of stone blocks
    {
      const P = this.pillars[1];
      const sm = mat([0.55, 0.52, 0.47], RAMP.stone, { wash: 0.12, shade: (f) => { if (f.cpm * 0.3 > 1.2) { if (fract(f.v / 0.3) < 0.3) f.glyph = f.uGlyph; } else if ((Math.floor(f.v * f.cpm * 1.5) & 1) === 0) f.glyph = f.uGlyph; } });
      const st = this.stair; st.tag = 5; st.loop = L; st.shimmer = 24; st.wave = [0.22, 5, 60, L];
      const route: number[][] = [];
      // switchback flights up the pillar's south-west face (towards the camera), each cut as a ledge
      {
        const fa = -2.35, fx = Math.sin(fa), fz = Math.cos(fa), tx = fz, tz = -fx;
        const y0 = 25, n = 8, dy = (P.top - 8 - y0) / n;
        for (let k = 0; k <= n; k++) {
          const sd = k & 1 ? 1 : -1, q = k / n;
          // hug the dome: its radius at this height plus a ledge
          const yq = y0 + dy * k, r1h = P.r * 0.82, dq = Math.max(0, Math.min(1, (yq - (P.top - (P.dome ?? 0))) / (P.dome ?? 1)));
          const rr = r1h * Math.sqrt(1 - dq * dq) + 3;
          const lat = P.r * 0.4 * (1 - 0.7 * q);
          const rr2 = Math.sqrt(Math.max(1, rr * rr - lat * lat)) + 2;
          route.push([P.x + fx * rr2 + tx * sd * lat, y0 + dy * k, P.z + fz * rr2 + tz * sd * lat]);
        }
      }
      const quadOut = (p: number[][], out: number[], m: Material, uv?: number[]) => {
        const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2];
        const vx = p[3][0] - p[0][0], vy = p[3][1] - p[0][1], vz = p[3][2] - p[0][2];
        const nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux;
        if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) st.quad(p[0], p[1], p[2], p[3], m, 0, uv);
        else st.quad(p[1], p[0], p[3], p[2], m, 0, uv);
      };
      const w = 1.1;
      for (let k = 0; k + 1 < route.length; k++) {
        const A = route[k], B = route[k + 1];
        const len = Math.hypot(B[0] - A[0], B[2] - A[2]), n = Math.max(1, Math.ceil(len / 3));
        const dx = (B[0] - A[0]) / len, dz = (B[2] - A[2]) / len, sx = dz, sz = -dx;
        for (let i = 0; i < n; i++) {
          const f0 = i / n, f1 = (i + 1) / n;
          const a = [A[0] + (B[0] - A[0]) * f0, A[1] + (B[1] - A[1]) * f0, A[2] + (B[2] - A[2]) * f0];
          const b = [A[0] + (B[0] - A[0]) * f1, A[1] + (B[1] - A[1]) * f1, A[2] + (B[2] - A[2]) * f1];
          const sl = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
          quadOut([[a[0] - sx * w, a[1], a[2] - sz * w], [a[0] + sx * w, a[1], a[2] + sz * w], [b[0] + sx * w, b[1], b[2] + sz * w], [b[0] - sx * w, b[1], b[2] - sz * w]], [0, 1, 0], sm, [0, 0, 2 * w, 0, 2 * w, sl]);
          // the fin under the steps: stone falling away on both sides
          const dep = 14;
          for (const sd of [-1, 1]) {
            const ox = sx * w * sd * 1.05, oz = sz * w * sd * 1.05, wx = sx * sd * 1.6, wz = sz * sd * 1.6;
            quadOut([[a[0] + ox, a[1] - 0.2, a[2] + oz], [b[0] + ox, b[1] - 0.2, b[2] + oz], [b[0] + ox + wx, b[1] - dep, b[2] + oz + wz], [a[0] + ox + wx, a[1] - dep, a[2] + oz + wz]], [sx * sd, 0.3, sz * sd], G);
          }
          this.stairPts.push(a);
          this.rails.push([a[0] + sx * w * 0.95, a[1], a[2] + sz * w * 0.95]);
        }
      }
    }
    // the camera: drifting along the summit ridge on a closed loop, looking out over the cloud sea
    const cP: number[][] = [];
    for (let k = 0; k < 10; k++) {
      const a = (TAU * k) / 10;
      cP.push([-1 + 11 * Math.sin(a), 207 + 3 * Math.sin(2 * a + 0.5), -7 + this.back + 4 * Math.cos(a)]);
    }
    this.path = new LoopPath(cP);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    // look across to the peaks; the aim wanders (and swings towards the sunrise around phase 0.3)
    const toSun = smooth(0.18, 0.3, tt / L) * (1 - smooth(0.42, 0.55, tt / L));
    // the aim is set relative to the pine, so the pine always holds the left of the frame while the camera drifts
    const main = this.greetingRoot, second = this.companionRoot;
    const yawPine = Math.atan2(main[0] - ex, main[2] - ez);
    const yaw = yawPine + this.aimX + this.swayK * sway(tt, L, 1, 2) + 0.07 * toSun;
    cam.set(ex, ey, ez, yaw, -0.067 + this.tilt + 0.031 * sway(tt, L, 2, 3, 1));

    // geometry
    this.rock.draw(cv, cam, s, tt, undefined, 0, 0, 0, 0, 0, 1.16 + 0.3 * s.night);
    this.near.draw(cv, cam, s, tt);
    this.stair.draw(cv, cam, s, tt);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: -40, far: 2600, grow: 0.009, wave: [0.22, 2, 300, L], tt });
    // the Guest-Greeting Pine on the outcrop's edge, its long arm reaching east over the void
    huangPine(cv, cam, s, tt, L, main[0], main[1] - 0.35, main[2], 10, 0.5, 0.16, 7, HUANG_PINE, 9.6, 1.3, 5.04, 10);
    huangPine(cv, cam, s, tt, L, second[0], second[1] - 0.35, second[2], 6.5, -0.6, 0.25, 11, HUANG_PINE, 0, 0, 1);
    for (const p of this.pines) huangPine(cv, cam, s, tt, L, p[0], p[1], p[2], p[3], p[4], 0.2, p[5] | 0, HUANG_PINE, p[5] % 3 === 0 ? p[3] * 0.7 : 0, p[4] + 1.2, 1);
    // chain rail along the stair (posts and a sagging chain) and the hikers
    const night = s.lights;
    const rails = this.rails;
    const rk = 0.35 * (s.amb[0] + s.key[0] * 0.4) + 0.04;
    for (let k = 0; k + 2 < rails.length; k += 2) {
      const a = rails[k], b = rails[k + 2];
      stroke(cv, cam, a[0], a[1], a[2], a[0], a[1] + 1.1, a[2], rk * 1.4, rk * 1.3, rk * 1.2);
      stroke(cv, cam, a[0], a[1] + 1, a[2], b[0], b[1] + 0.85, b[2], rk * 1.1, rk * 1.05, rk);
    }
    const sp = this.stairPts, ns = sp.length;
    for (let h = 0; h < 6; h++) {
      // climbers go up, a few come down; whole passes per loop (they leave the top and re-enter at the foot
      // out of sight behind the pillar)
      const q = fract((h % 3 === 2 ? -1 : 1) * (1 + (h % 2)) * tt / L + ihash(h, 5));
      const f = q * (ns - 1), i = Math.floor(f), w = f - i;
      const a = sp[i], b = sp[Math.min(ns - 1, i + 1)];
      const x = a[0] + (b[0] - a[0]) * w, y = a[1] + (b[1] - a[1]) * w, z = a[2] + (b[2] - a[2]) * w;
      const col = h % 3 === 0 ? [0.75, 0.2, 0.15] : h % 3 === 1 ? [0.2, 0.32, 0.55] : [0.6, 0.55, 0.3];
      figure(cv, cam, s, x, y, z, 1.7, col, fract(tt * 0.9 + h * 0.3));
      if (night > 0.2) glowPoint(cv, cam, x, y + 1.75, z, GL.star, night * 1, night * 0.92, night * 0.7, 2.2, 0.45);
    }

    // the sea of clouds and the far ridges
    this.sea.draw(cv, cam, s, tt);
    this.ridges.draw(cv, cam, s, tt, L);
    // clouds pouring over the col between the hero pillar and its western neighbour
    mistStream(cv, cam, s, tt, L, [[20, 40, 260], [5, 32, 205], [-5, 12, 170], [-12, -6, 140]], 14, 2, 7, 18, 0.9, 3);
    mistStream(cv, cam, s, tt, L, [[-170, 30, 300], [-160, 18, 260], [-150, -4, 215]], 10, 3, 6, 15, 0.8, 9);
    const swellNow = this.sea.level(tt);
    const fogO = { density: 1.3, height: 260, base: swellNow - 10, mist: 0.75, mistLo: swellNow - 5, mistHi: swellNow + 45, mistScale: 120, mistDrift: 1, thin: 1.2, drop: 0.86 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.sky.draw(cv, cam, s, tt);
    this.sun(cv, cam, s, tt);
    // birds circling over the gap
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.1, 0.09, 0.1];
    flock(cv, cam, tt, L, this.wide ? 12 : 7, 40 + 120 * Math.sin(fa), 150 + 20 * Math.sin(fa * 1.5), 330 + 80 * Math.cos(fa), 30, bc, 4);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.3 + 0.05, s.rim[2] * 0.3 + 0.07], 1, 1.3, 2, [6, 7, 8, 9]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 5) | (1 << 9));
  }

  /** The sun: rises out of the cloud sea at dawn, hidden again when the clouds close in. Rays at sunrise. */
  private sun(cv: Canvas, cam: Camera, s: ReturnType<Timeline['at']>, tt: number) {
    const ph = tt / L;
    const vis = smooth(0.22, 0.3, ph) * (1 - smooth(0.58, 0.68, ph));
    if (vis <= 0.01) return;
    const sd = s.sun;
    if (!cam.project(cam.ex + sd[0] * 1e5, cam.ey + sd[1] * 1e5, cam.ez + sd[2] * 1e5)) return;
    const cx = cam.sx, cy = cam.sy;
    const R = ((2.6 * Math.PI) / 360) * cam.f / 12;
    cv.washGlow(cx, cy, R * 9, s.glow[0] * 0.4 * vis, s.glow[1] * 0.4 * vis, s.glow[2] * 0.4 * vis, true);
    const ry = R / 1.5;
    for (let r = Math.floor(cy - ry - 1); r <= cy + ry + 1; r++) for (let c = Math.floor(cx - R - 1); c <= cx + R + 1; c++) {
      if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
      const i = r * cv.cols + c;
      if (cv.z[i] < 1e8) continue;
      const dx = (c + 0.5 - cx) / R, dy = (r + 0.5 - cy) / ry, q = dx * dx + dy * dy;
      if (q > 1) continue;
      const sh = 0.9 + 0.1 * Math.sin((TAU * 11 * tt) / L + c * 1.7 + r);
      cv.set(i, q < 0.45 ? GL.at : GL.O, 1 * vis * sh, 0.74 * vis * sh, 0.42 * vis * sh);
      cv.washAdd(i, 0.5 * vis, 0.28 * vis, 0.1 * vis);
    }
    const rs = clamp01(1 - Math.abs(ph - 0.34) / 0.12) * 0.25 * vis;
    rays(cv, cx, cy, tt, L, rs, [1, 0.62, 0.32], 55);
  }
}

export const scene = { id: 'china-huangshan', name: 'Huangshan', create: (o: SceneOptions) => new Huangshan(o) } satisfies SceneDef;
