// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Yalong Bay, Sanya, Hainan; facts from Wikipedia "Yalong Bay" and Sanya tourism
// descriptions):
// - A crescent bay about 7.5 km long facing south onto the South China Sea, between two green headlands; the
//   beach is fine white coral sand, the water turquoise and clear over the sandy shallows, deepening to blue.
// - Behind the beach a belt of coconut palms, then the resort hotels (St Regis, Ritz-Carlton, Sheraton and
//   others: low and mid-rise, white and cream), and green hills behind them with villas on the slopes.
// - Small islands lie off the bay's mouth (Yezhu, "Wild Boar" island, the largest); sailboats and catamarans
//   cross the bay; the surf is gentle: long low waves rolling in and running up the sand.
// - The view: from the waterline in the east of the bay looking west along the curve of the beach to the
//   western headland, where the sun sets into the sea: gold, then pink, then a dusky purple with the hotels lit.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP, FAR, rampGlyph } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, type Tod } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Mesh, Lights, Material, mat, windowGrid } from '../kit/mesh.js';
import { Water, makeRings } from '../kit/water.js';
import { glowPoint, stroke, figure, wake } from '../kit/cast.js';
import { flockLoop } from '../kit/china-gulangyu-birds.js';
import { wind } from '../kit/flora.js';
import { TAU as TAU_, fract as fract_, ihash as ihash_, fbm, loopTime, rng, clamp01 as clamp01_ } from '../kit/core.js';

const TAU = TAU_, fract = fract_, ihash = ihash_, clamp01 = clamp01_;
const L = 90;
const PAINT: PaintStyle = { near: 0.6, far: 0.52, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
/** The beach line: z of the waterline at x (a crescent opening to the south, headlands at the ends). */
const beachZ = (x: number) => (x * x) / 7200 + 40 * Math.sin(x / 900);
const ISLAND = [-2700, -900];

function groundH(x: number, z: number): number {
  const s = z - beachZ(x); // metres inland of the waterline (negative: out at sea)
  let h: number;
  if (s < 0) h = -0.4 - Math.min(26, -s * 0.03 + Math.max(0, -s - 200) * 0.02);
  else if (s < 70) h = 0.15 + s * 0.035;
  else {
    const q = s - 70;
    // hills behind the resorts, higher towards the headlands at both ends of the bay
    const ends = clamp01((Math.abs(x) - 2200) / 1400);
    const hill = (140 + 160 * ends) * clamp01((q - 250 + 350 * ends) / 700) * (0.7 + 0.6 * fbm(x * 0.0012, z * 0.0012));
    h = 2.6 + q * 0.006 + hill + 3 * (fbm(x * 0.01, z * 0.01) - 0.5);
  }
  // the headlands run out into the sea at both ends
  const hx = Math.abs(x) - 3300;
  if (hx > 0 && s > -500) h = Math.max(h, Math.min(170, hx * 0.5) * clamp01((s + 500) / 400) * (0.75 + 0.5 * fbm(x * 0.004, z * 0.004)));
  // Wild Boar island off the bay's mouth
  const qi = Math.hypot(x - ISLAND[0], (z - ISLAND[1]) * 1.6) / 420;
  if (qi < 1) h = Math.max(h, 125 * Math.pow(1 - qi, 1.25) * (0.85 + 0.3 * fbm(x * 0.01, z * 0.01)) - 3);
  return h;
}

class YalongBay implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0, mood: { ...MOODS.golden, sunElev: 9, horizon: [0.5, 0.34, 0.2], glow: [1, 0.6, 0.25], zenith: [0.06, 0.1, 0.22], fogDensity: 0.0003 } },
    { at: 0.22, mood: { ...MOODS.sunset, horizon: [0.56, 0.24, 0.22], glow: [1, 0.4, 0.18], fogDensity: 0.00035 } },
    { at: 0.4, mood: { ...MOODS.dusk, horizon: [0.34, 0.14, 0.26], glow: [0.6, 0.22, 0.3], zenith: [0.04, 0.03, 0.12], key: [0.55, 0.38, 0.5], fogDensity: 0.00035 } },
    { at: 0.56, mood: { ...MOODS.blue, horizon: [0.12, 0.1, 0.24], exposure: 1.25 } },
    { at: 0.7, mood: { ...MOODS.night, key: [0.34, 0.38, 0.55], amb: [0.07, 0.08, 0.13], exposure: 1.4 } },
    { at: 0.88, mood: { ...MOODS.dawn, horizon: [0.3, 0.2, 0.26], fogDensity: 0.0004 } },
  ], L, 274, 96, 30);
  private sky: Sky;
  private hf: Heightfield;
  private resorts = new Mesh();
  private sail = new Mesh();
  private water = new Water({ level: 0, body: [0.02, 0.07, 0.12], ripple: 0.7, scale: 9, speed: 2, streak: 0.6, reflect: 0.75, reflectDown: 0.2, glitter: 1.4 });
  private rings = makeRings(30);
  private lights = new Lights(16);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tmp = [0, 0];
  private palms: number[] = []; // x y z height lean seed
  private walkers: number[][] = [];
  private lamps: number[] = [];
  private wide: boolean;
  private shallow = [0, 0, 0];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 34, minHFov: 50, minVFov: 30 });
    this.wide = this.cam.cyl;
    this.sky = new Sky(L, { seed: o.seed, starDensity: 8, clouds: [{ alt: 1800, scale: 1100, cover: 0.42, drift: 1, gain: 0.85 }, { alt: 900, scale: 500, cover: 0.25, drift: 2, gain: 0.6 }] });
    const hf = new Heightfield(512, 20, -5120, -4600);
    this.hf = hf;
    hf.each((x, z) => groundH(x, z));
    const sand = { ...TERRAIN_MATS.sand, albedo: [1, 0.95, 0.84], ramp: RAMP.plaster, hatch: 0.02, wash: 0.2 };
    const wet = { ...TERRAIN_MATS.sand, albedo: [0.62, 0.56, 0.5], ramp: RAMP.plaster, hatch: 0, wash: 0.18 };
    const grass = { ...TERRAIN_MATS.grass, albedo: [0.2, 0.34, 0.14] };
    const jungle = { ...TERRAIN_MATS.forest, albedo: [0.1, 0.26, 0.12] };
    const rock = { ...TERRAIN_MATS.rock, albedo: [0.42, 0.38, 0.33] };
    hf.paint([sand, wet, grass, jungle, rock], (x, z, h, slope) => {
      const s = z - beachZ(x);
      if (h < 0.8 && s < 12) return 1;
      if (s < 70 && h < 3.2) return 0;
      if (slope > 0.6) return 4;
      return s < 260 ? 2 : 3;
    }, 0.25);
    const r = rng(o.seed * 29 + 11);
    // ---- palms: a belt along the top of the beach, denser near the camera's stretch, a few leaning over the sand
    for (let k = 0; k < 2600 && this.palms.length < 6 * 420; k++) {
      // most palms along the stretch the camera looks along (west of it), the rest spread over the bay
      const x = r() < 0.6 ? -1600 + r() * 3200 : -3600 + r() * 7200;
      const s = 34 + Math.pow(r(), 1.8) * 170;
      const z = beachZ(x) + s;
      const h = 11 + r() * 13;
      const lean = (r() < 0.25 ? -1 : 0.35) * (2 + r() * 4);
      this.palms.push(x, groundH(x, z), z, h, lean, k);
    }
    // ---- resorts: low and mid-rise blocks behind the palms, villas on the hill slopes
    const R = this.resorts;
    R.tag = 4; R.loop = L; R.shimmer = 12; R.wave = [0.14, 3, 200, L];
    const walls: Material[] = [[0.97, 0.96, 0.92], [0.94, 0.9, 0.82], [0.9, 0.86, 0.8]].map((al) => mat(al, RAMP.plaster, {
      wash: 0.22, emit: [0.1, 0.09, 0.085], // white render catches the whole bright sky
      shade: (f) => {
        if (windowGrid(f, 3.4, 3.4, 0.7, [1, 0.8, 0.5], 0.35, 1.3)) return;
        if (f.lights > 0.1) { const e = f.lights * 0.22; f.oR = Math.min(1, f.oR + e); f.oG = Math.min(1, f.oG + e * 0.75); f.oB = Math.min(1, f.oB + e * 0.45); } // floodlit facades
        if (f.cpm * 3.4 > 2 && fract(f.v / 3.4) < 0.18) f.glyph = f.uGlyph; // balcony slabs
      },
    }));
    const roofM = mat([0.55, 0.3, 0.2], RAMP.tile, { wash: 0.12 });
    const sites: number[][] = [];
    // the big beachfront hotels: long white slabs of 7 to 14 storeys right behind the palm belt, stepped tops
    for (let x = -3100; x < 2000; x += 150 + r() * 70) {
      const sIn = 150 + r() * 40, z = beachZ(x) + sIn, g = groundH(x, z);
      const w = 80 + r() * 70, d = 22 + r() * 8, h = 30 + r() * 32;
      const yaw = -Math.atan(2 * x / 7200 + (40 / 900) * Math.cos(x / 900)); // the long face looks at the sea
      const m = walls[Math.floor(r() * 3)];
      R.box(x, g - 1, z, w, h + 1, d, m, yaw, roofM);
      R.box(x, g + h, z + 3, w * 0.6, 7, d * 0.7, m, yaw, roofM);
      sites.push([x, z]);
    }
    for (let k = 0; k < 2000 && sites.length < 100; k++) {
      const x = -3000 + r() * 6000, s = 300 + r() * 260, z = beachZ(x) + s;
      if (sites.some((q) => Math.hypot(q[0] - x, q[1] - z) < 120)) continue;
      const g = groundH(x, z);
      if (g > 25) continue;
      const w = 50 + r() * 90, d = 18 + r() * 12, h = 12 + Math.pow(r(), 2) * 22;
      const yaw = Math.atan2(2 * x / 7200 + (40 / 900) * Math.cos(x / 900), 1) * -1; // face the sea
      R.box(x, g - 1, z, w, h + 1, d, walls[Math.floor(r() * 3)], yaw, roofM);
      sites.push([x, z]);
    }
    for (let k = 0; k < 3000 && sites.length < 260; k++) {
      const x = -3800 + r() * 7600, s = 450 + r() * 900, z = beachZ(x) + s;
      const g = groundH(x, z);
      if (g < 20 || g > 160 || sites.some((q) => Math.hypot(q[0] - x, q[1] - z) < 60)) continue;
      R.box(x, g - 3, z, 14 + r() * 10, 9 + r() * 4, 12 + r() * 6, walls[Math.floor(r() * 3)], r() * 0.6 - 0.3, roofM);
      sites.push([x, z]);
    }
    // ---- a sailboat (hull, mast, a mainsail and a jib), drawn at several places
    const S = this.sail;
    S.tag = 7; S.loop = L;
    const hull = mat([0.88, 0.88, 0.86], RAMP.plaster, { wash: 0.15 });
    const cloth = mat([0.94, 0.9, 0.84], RAMP.plaster, { twoSided: true, wash: 0.25, shade: (f) => { if (fract(f.v / 2.2) < 0.12 && f.cpm * 2.2 > 2) f.glyph = f.uGlyph; } });
    S.box(0, 0, 0, 2.6, 1, 9, hull);
    S.quad([0, 1.4, -3.2], [0, 1.4, 1.4], [0, 13, 1.2], null, cloth);
    S.quad([0, 1.4, 1.8], [0, 1.4, 4.4], [0, 10.5, 1.5], null, cloth);
    // lamps along the beach walk in front of the hotels
    for (let x = -3200; x < 1700; x += 45) this.lamps.push(x, groundH(x, beachZ(x) + 44) + 3.5, beachZ(x) + 44);
    // people strolling on the sand near the camera's stretch
    for (let k = 0; k < 16; k++) this.walkers.push([-400 + r() * 2200, 4 + r() * 30, r(), r()]);
    // the camera: a closed glide along the waterline (walking west), out over the shallows and back
    const P: number[][] = [];
    for (const [x, y, s] of [[1950, 90, -50], [1600, 108, -130], [1200, 100, -120], [950, 86, -60], [1150, 74, -10], [1600, 78, -15]]) P.push([x, y, beachZ(x) + s]);
    this.path = new LoopPath(P);
  }

  /** A palm: a curved trunk and drooping fronds that sway; silhouette against the sunset with a warm rim. */
  private palm(cv: Canvas, cam: Camera, x: number, y: number, z: number, h: number, lean: number, seed: number, tt: number, col: number[], rim: number[]) {
    if (!cam.project(x, y + h, z)) return;
    if (cam.sd > 2600) return;
    const size = cam.ppm * h;
    if (size < 1.6) return;
    const sw = wind(x, z, tt, L, 1.3) * h;
    // trunk: three segments bending into the lean
    let px = x, py = y, pz = z;
    const segs = size > 12 ? 4 : size > 4 ? 2 : 1;
    for (let i = 1; i <= segs; i++) {
      const u = i / segs;
      const nx = x + (lean + sw * 0.5) * u * u, ny = y + h * u, nz = z;
      stroke(cv, cam, px, py, pz, nx, ny, nz, col[0] * 1.3 + rim[0] * 0.2, col[1] * 1.2 + rim[1] * 0.15, col[2] * 1.2 + rim[2] * 0.1);
      px = nx; py = ny; pz = nz;
    }
    const tx = px, ty = py, tz = pz;
    const nf = size > 10 ? 9 : size > 4 ? 6 : 4, fl = h * 0.42;
    for (let f = 0; f < nf; f++) {
      const a = (TAU * f) / nf + seed * 1.7;
      const ca = Math.cos(a), sa = Math.sin(a);
      const flap = 0.15 * Math.sin((TAU * (5 + (f % 3)) * tt) / L + f + seed) + sw * 0.04;
      let qx = tx, qy = ty, qz = tz;
      const ns = size > 14 ? 4 : size > 5 ? 2 : 1;
      for (let i = 1; i <= ns; i++) {
        const u = i / ns;
        // a frond rises a little, then droops (a falling arc), lifted and dropped by the wind
        const rx = tx + ca * fl * u + sw * 0.15 * u, ry = ty + fl * (0.25 * u - (0.75 + flap) * u * u), rz = tz + sa * fl * u;
        const k = 0.7 + 0.3 * u;
        stroke(cv, cam, qx, qy, qz, rx, ry, rz, (col[0] + rim[0] * 0.35 * u) * k, (col[1] * 1.6 + rim[1] * 0.3 * u) * k, (col[2] + rim[2] * 0.2 * u) * k);
        qx = rx; qy = ry; qz = rz;
      }
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    // the loop starts in the night part of the day (the seam falls where the picture changes least)
    const s = this.tod.at(loopTime(tt + L * 0.62, L));
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    const sw = this.wide ? 200 : byAspect(cam.aspect, 200, 380);
    cam.lookAt(ex, ey, ez, byAspect(cam.aspect, -700, -1100) + sw * sway(tt, L, 1, 2, 0.6), 12 * sway(tt, L, 2, 3, 0.2), byAspect(cam.aspect, 320, 180));
    const on = s.lights;
    this.lights.clear();
    this.resorts.draw(cv, cam, s, tt, this.lights);
    // sailboats crossing the bay on slow closed tracks
    this.rings.n = 0;
    const tmp = this.tmp;
    const boatAt = (u: number, k: number, out: number[]) => { const a = TAU * (u / L + k * 0.27); out[0] = -900 + k * 450 + 800 * Math.sin(a); out[1] = -330 - k * 220 + 120 * Math.cos(a); };
    for (let k = 0; k < 4; k++) {
      boatAt(tt, k, tmp); const bx = tmp[0], bz = tmp[1];
      boatAt(tt + 0.5, k, tmp);
      const yaw = Math.atan2(tmp[0] - bx, tmp[1] - bz);
      this.sail.draw(cv, cam, s, tt, this.lights, bx, 0.05 * Math.sin(TAU * 11 * tt / L + k), bz, yaw, k);
      if (on > 0.2) glowPoint(cv, cam, bx, 13.5, bz, GL.dot, on, 0.9 * on, 0.7 * on, 2, 0.4);
      wake(this.rings, (u, out) => boatAt(u, k, out), tt, 4, 3, 0.8);
    }
    // palms: silhouettes rimmed by the low sun
    const lk = s.key[1] * 0.35 + s.amb[1] * 1.4;
    const pc = [0.05 + 0.26 * lk, 0.1 + 0.48 * lk, 0.05 + 0.2 * lk];
    const rim = s.rim;
    const P = this.palms;
    for (let i = 0; i < P.length; i += 6) {
      const dx = P[i] - ex;
      if (dx > 400 || dx < -3600) continue; // behind the camera
      this.palm(cv, cam, P[i], P[i + 1], P[i + 2], P[i + 3], P[i + 4], P[i + 5], tt, pc, rim);
    }
    for (let i = 0; i < this.lamps.length; i += 3) {
      const b = on * (0.85 + 0.15 * Math.sin((TAU * (5 + (i % 4)) * tt) / L + i));
      if (b > 0.05) glowPoint(cv, cam, this.lamps[i], this.lamps[i + 1], this.lamps[i + 2], b > 0.5 ? GL.o : GL.dot, b, 0.75 * b, 0.42 * b, 4, 0.5);
    }
    // people on the sand: tiny silhouettes walking slowly along the waterline
    for (let k = 0; k < this.walkers.length; k++) {
      const q = this.walkers[k];
      const x = q[0] + 30 * Math.sin(TAU * (tt / L + q[2]));
      figure(cv, cam, s, x, groundH(x, beachZ(x) + q[1]), beachZ(x) + q[1], 1.7, [0.08, 0.06, 0.07], fract((12 * tt) / L + q[3]));
    }
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 0, far: 5500, grow: 0.017, wave: [0.15, 2, 500, L], tt, L, shimmer: 10 });
    const fog = { density: 1, height: 220, mist: 0.3, mistLo: 0, mistHi: 25, mistScale: 300, mistDrift: 1 };
    atmosphere(cv, cam, s, tt, L, fog, false);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.surf(cv, cam, s, tt);
    this.sky.draw(cv, cam, s, tt);
    if (this.sky.lightVis > 0.1 && s.night < 0.6) rays(cv, this.sky.lightX, this.sky.lightY, tt, L, 0.12 * (1 - s.night), [s.glow[0], s.glow[1] * 0.85, s.glow[2] * 0.7], cv.rows * 0.6);
    // seabirds
    const a = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.4, 0.42, 0.5] : [0.06, 0.04, 0.05];
    flockLoop(cv, cam, tt, L, this.wide ? 14 : 9, ex - 500 + 150 * Math.sin(a), 40 + 10 * Math.sin(2 * a), ez + 60 + 90 * Math.cos(a), 45, bc, 6);
    atmosphere(cv, cam, s, tt, L, fog);
    cv.outline([0.06 + 0.3 * rim[0], 0.05 + 0.2 * rim[1], 0.06 + 0.16 * rim[2]], 1, 1.25, 4, [6, 3, 2]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 3) | (1 << 4));
    const w = cv.wash;
    for (let i = 0; i < w.length; i++) if (w[i] > 1.2) w[i] = 1.2;
  }

  /**
   * The shallows: water over white sand glows turquoise near the beach and deepens to blue; low breakers roll
   * in and run up as a sheet of foam. Works on the water cells the kit water pass wrote (tag 3).
   */
  private surf(cv: Canvas, cam: Camera, s: Tod, tt: number) {
    const { cols, rows } = cv;
    const Z = cv.z, TG = cv.tag, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
    const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    const light = s.key[1] * 0.5 + s.amb[1] * 1.6;
    const tq = this.shallow;
    tq[0] = 0.02 * light; tq[1] = 0.75 * light; tq[2] = 0.68 * light;
    const sunK = clamp01(1 - s.night);
    const ph = tt / L;
    const sandK = 0.78;
    for (let r = 0; r < rows; r++) {
      const Y = RY[r];
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const tg = TG[i];
        if ((tg !== 3 && tg !== 2) || Z[i] >= FAR) continue;
        const a = CA[c], b = CB[c];
        const dy = ry * a + uy * Y + fy * b;
        if (dy >= 0) continue;
        if (tg === 2) {
          // the white coral sand: pale, catching the whole sky (it is backlit by the low sun), wet and mirror-dark
          // at the waterline; found where the ray meets the beach's height near the waterline
          const t1 = (1.2 - ey) / dy;
          if (t1 <= 0 || Math.abs(t1 - Z[i]) > Z[i] * 0.06 + 3) continue;
          const bx = ex + (rx * a + ux * Y + fx * b) * t1, bz = ez + (rz * a + uz * Y + fz * b) * t1;
          const sIn = bz - beachZ(bx);
          if (sIn < -2 || sIn > 75) continue;
          const wetK = sIn < 10 ? 0.55 + 0.045 * sIn : 1;
          const sk = sandK * wetK;
          const mk = s.night * 0.9; // moonlight on the white sand
          const R = 1 * (s.horizon[0] * 1.5 + s.glow[0] * 0.35 + s.amb[0] * 1.5 + s.key[0] * mk) * sk, G = 0.95 * (s.horizon[1] * 1.5 + s.glow[1] * 0.35 + s.amb[1] * 1.5 + s.key[1] * mk) * sk, B = 0.86 * (s.horizon[2] * 1.5 + s.glow[2] * 0.25 + s.amb[2] * 1.5 + s.key[2] * mk) * sk;
          cv.tone(R, G, B, s.exposure);
          // grain: each patch of sand re-picks its letter 30 times a loop, staggered (no bright cell holds one letter)
          const gx = Math.floor(bx * 0.8), gz = Math.floor(bz * 0.8);
          const rp = Math.floor(ph * 30 + ihash(gx, gz, 3) * 30) % 30;
          cv.set(i, rampGlyph(RAMP.marble, cv.tl * 0.9, (ihash(gx, gz, rp * 7 + 5) - 0.5) * 2.2), cv.tr, cv.tg, cv.tb);
          cv.washSet(i, cv.tr * 0.22, cv.tg * 0.22, cv.tb * 0.22);
          continue;
        }
        const t = -ey / dy;
        const x = ex + (rx * a + ux * Y + fx * b) * t, z = ez + (rz * a + uz * Y + fz * b) * t;
        const off = beachZ(x) - z; // metres out from the waterline
        if (off > 900) continue;
        const sh = Math.exp(-off / 230);
        cv.washAdd(i, tq[0] * sh * 0.75, tq[1] * sh * 0.75, tq[2] * sh * 0.75);
        // breakers: three crests rolling in, 10 per loop each, foam where they break near the sand
        if (off < 90) {
          const w = (off / 45 + ph * 10 + 0.15 * Math.sin(x / 70)) % 1;
          const crest = Math.max(0, 1 - Math.abs(w - 0.5) * 8) * clamp01(1.2 - off / 90);
          const swash = off < 4 ? clamp01(1 - off / 4) * (0.5 + 0.5 * Math.sin(TAU * (ph * 10) + x / 50)) : 0;
          const foam = Math.max(crest, swash);
          if (foam > 0.25 && ihash(Math.floor(x * 1.5), Math.floor(z * 2), 7) < 0.8) {
            const k = (0.35 + 0.65 * foam) * (0.35 + 0.65 * light);
            const fr = 0.85 + 0.15 * sunK * s.glow[0], fg = 0.88 + 0.08 * sunK * s.glow[1], fb = 0.92;
            cv.set(i, foam > 0.7 ? GL.tilde : foam > 0.45 ? GL.dash : GL.dot, fr * k, fg * k, fb * k);
            cv.washAdd(i, 0.12 * k, 0.14 * k, 0.15 * k);
          }
        }
      }
    }
  }
}

export const scene: SceneDef = { id: 'china-yalong-bay', name: 'Yalong Bay', create: (o: SceneOptions) => new YalongBay(o) };
