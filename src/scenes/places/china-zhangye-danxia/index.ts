// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Zhangye National Geopark, Linze Danxia area, Gansu; facts from Wikipedia
// "Zhangye National Geopark" / "Danxia landform", UNESCO "China Danxia" and geopark descriptions):
// - Rolling hills and sharp ridges a few tens to a few hundred metres high, carved from red sandstone and
//   siltstone laid down over about 24 million years and then tilted and folded: the colour comes in bands
//   (deep red, orange, ochre yellow, cream white, grey-green, purple) that run along the bedding and bend over
//   the hills like the stripes of a layer cake cut at an angle.
// - Rain and wind cut the slopes into fine fluted gullies running down the fall line; the crests are sharp,
//   the valleys between them flat and pale; the park sits on the desert plain of the Hexi Corridor at the foot
//   of the Qilian Shan, whose snowy range closes the southern horizon.
// - Visitors watch from raised wooden viewing platforms and boardwalks on hilltops; the colours blaze at
//   sunset under a low golden sun, then turn violet at dusk.
// - Life: cloud shadows sliding over the hills, dust haze, birds, and a train crossing the plain (the
//   Lanzhou-Xinjiang line runs along the corridor).
// Viewpoint: from a hilltop viewing platform, sweeping slowly across the striped hills.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, FAR, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, Tod } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield } from '../kit/terrain.js';
import { Lights, Mesh, mat } from '../kit/mesh.js';
import { timber } from '../kit/arch.js';
import { figure, flock } from '../kit/cast.js';
import { glowPoint, stroke } from '../kit/draw.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, noise, noiseP, rng, smooth } from '../kit/core.js';
import { TerrainFrag, drawShadedTerrain, horizonMap, sampleMap } from '../kit/china-crescent-lake-terrain.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SUN_AZ = 282, MOON_AZ = 120;
const PLAT = [30, -70]; // a viewing platform with visitors on the next hilltop, below and to the left of the view
const VIEW = [0, 0], VIEW_H = 72; // the hill the camera stands over (it looks south, to the Qilian range)
const PLAT_H = 52;
const RAIL_Z = 560; // the railway across the plain to the north

// the strata: colours of the bands (linear-ish), in the order they repeat with variations
const BANDS = [
  [0.7, 0.14, 0.08], [0.92, 0.45, 0.14], [0.98, 0.8, 0.34], [0.84, 0.74, 0.6], [0.66, 0.16, 0.1],
  [0.4, 0.56, 0.44], [0.95, 0.55, 0.2], [0.96, 0.74, 0.3], [0.5, 0.22, 0.3], [0.92, 0.82, 0.6],
  [0.78, 0.24, 0.12], [0.9, 0.52, 0.46],
];
const BAND_G = Uint8Array.from([...'=:+#.=-%;+x:'].map((c) => c.charCodeAt(0) - 32));
// a second letter of the same weight per band: each patch of rock alternates between the two 12 times per loop
const BAND_G2 = Uint8Array.from([...'+;x%,~~&:=+;'].map((c) => c.charCodeAt(0) - 32));
// dry gravel on the desert floor: small grains only (no smooth sheet that could read as water)
const GRAVEL_RAMP = Uint8Array.from([...'.,.:,;:'].map((c) => c.charCodeAt(0) - 32));
const STRATA_RAMP = Uint8Array.from([...'.,:;=+xX#%&'].map((c) => c.charCodeAt(0) - 32));

const GOLD = { ...MOODS.golden, sunElev: 14, key: [1.45, 1.18, 0.82], amb: [0.16, 0.16, 0.22], exposure: 1.05, horizon: [0.42, 0.3, 0.2], fog: [0.36, 0.3, 0.28], fogDensity: 0.00035 };
const SUNSET = { ...MOODS.sunset, sunElev: 4, key: [1.4, 0.9, 0.55], horizon: [0.45, 0.22, 0.16], fog: [0.32, 0.2, 0.2], fogDensity: 0.0004 };
const VIOLET = { ...MOODS.dusk, zenith: [0.04, 0.03, 0.12], horizon: [0.3, 0.14, 0.28], glow: [0.5, 0.2, 0.3], key: [0.76, 0.58, 0.57], amb: [0.21, 0.18, 0.22], fog: [0.24, 0.14, 0.26], exposure: 1.15 };
const NIGHT = { ...MOODS.night, key: [0.77, 0.78, 0.88], amb: [0.19, 0.18, 0.2], exposure: 1.3, fogDensity: 0.0005 };

class ZhangyeDanxia implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: GOLD }, { at: 0.24, mood: SUNSET }, { at: 0.38, mood: VIOLET }, { at: 0.5, mood: MOODS.blue },
    { at: 0.6, mood: NIGHT }, { at: 0.78, mood: NIGHT }, { at: 0.88, mood: { ...MOODS.dawn, sunElev: 4 } },
  ], L, SUN_AZ, MOON_AZ, 24);
  private sky: Sky;
  private hf: Heightfield;
  private hz: Float32Array;
  private deck = new Mesh();
  private lights = new Lights(8);
  private path: LoopPath;
  private p = new Float64Array(6);
  private tf = new TerrainFrag();
  private s!: Tod;
  private people: number[][] = [];
  private range = new Float32Array(720); // elevation (radians) of the Qilian skyline by azimuth (half degrees)
  private snow = new Float32Array(720);
  private baseYaw: number; private sweep: number; private pitch: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 36, minHFov: 58, minVFov: 26 });
    this.baseYaw = (184 * Math.PI) / 180;
    this.sweep = byAspect(this.cam.aspect, 0.3, 0.42);
    // portrait's tall view looks down onto the camera's own hilltop: lift the aim there
    this.pitch = byAspect(this.cam.aspect, 0.02, -0.06);
    this.sky = new Sky(L, { seed: o.seed, starDensity: 11, clouds: [{ alt: 1600, scale: 1100, cover: 0.32, drift: 1, gain: 0.7 }, { alt: 900, scale: 500, cover: 0.2, drift: 2, gain: 0.5, glyphs: false }] });
    // ---- the hills ------------------------------------------------------------------------------------------
    const hf = new Heightfield(512, 3, -768, -768);
    this.hf = hf;
    // tall bare ridges south of the viewpoint, running north-west to south-east, knife-edged, with fluted
    // gullies down their walls; a low desert floor between them and to the north
    hf.each((x, z) => {
      const belt = smooth(-110, -260, z) * smooth(760, 520, Math.abs(x)) + 0.55 * smooth(40, -40, z) * smooth(160, 420, Math.abs(x)) * smooth(760, 560, Math.abs(x));
      const along = (x * 0.8 + z * 0.6), across = (-x * 0.6 + z * 0.8);
      const n = fbm(along / 420 + 0.5 * fbm(x / 300, z / 300 + 3), across / 120 + 0.35 * fbm(x / 200 + 7, z / 200));
      const ridge = 1 - Math.abs(2 * n - 1);
      const big = 0.55 + 0.6 * fbm(x / 380 + 2, z / 380 + 5);
      let h = 4 + 6 * fbm(x / 90, z / 90) + Math.min(1.2, belt) * (14 + 125 * Math.pow(ridge, 2.2) * big);
      // fluted gullies: narrow grooves running down the walls (across the ridge line)
      const fl = 1 - Math.abs(2 * noise(along / 7 + 2 * noise(across / 30, along / 30), across / 26) - 1);
      h += fl * fl * 4.5 * smooth(12, 50, h);
      // the platform's hill and the hill the camera stands over
      for (const [cx, cz, H, R] of [[PLAT[0], PLAT[1], PLAT_H, 60], [VIEW[0], VIEW[1], VIEW_H - 6, 38]]) {
        const pd = Math.hypot(x - cx, z - cz);
        if (pd < R) h = Math.max(h, H * Math.pow(1 - smooth(10, R, pd), 1.3) - 0.3 * fl);
        if (pd < 10) h = H;
      }
      return h;
    });
    hf.paint([{ albedo: [0.8, 0.4, 0.2], ramp: RAMP.stone }], () => 0, 0.08);
    this.hz = horizonMap(hf, SUN_AZ, 180, 28);
    // ---- the Qilian range on the southern horizon (a skyline function of azimuth) ----------------------------
    for (let k = 0; k < 720; k++) {
      const az = (k / 2) * (Math.PI / 180);
      const south = Math.max(0, -Math.cos(az)); // strongest towards azimuth 180
      const n = fbm(k / 26 + 3, 1.7) * 0.6 + fbm(k / 7, 4.1) * 0.4;
      const peak = 1 - Math.abs(2 * fbm(k / 15 + 9, 2.2) - 1);
      this.range[k] = (0.012 + 0.075 * Math.pow(south, 1.1) * (0.3 + n * 0.5 + 1.2 * peak * peak)) * (0.35 + 0.65 * south);
      this.snow[k] = this.range[k] * (0.55 + 0.2 * n);
    }
    // ---- the platform: a wooden deck with a railing, stairs down the ridge, a few visitors --------------------
    const D = this.deck;
    D.tag = 4; D.loop = L; D.shimmer = 12;
    const wood = timber([0.42, 0.28, 0.17]);
    const plank = mat([0.5, 0.36, 0.22], RAMP.timber, { wash: 0.1, shade: (f) => { if (fract(f.u / 0.6) < 0.25) f.glyph = f.vGlyph; } });
    D.box(PLAT[0], PLAT_H, PLAT[1], 22, 0.5, 22, wood, 0.3, plank);
    const rail = mat([0.46, 0.3, 0.18], RAMP.timber, { twoSided: true, wash: 0.08, shade: (f) => { const a = fract(f.u / 1.6); f.glyph = a < 0.12 ? f.vGlyph : f.v > 0.85 ? f.uGlyph : 0; if (!f.glyph) f.discard = true; } });
    const c = Math.cos(0.3), s = Math.sin(0.3);
    const P = (x: number, z: number, y: number) => [PLAT[0] + x * c + z * s, y, PLAT[1] - x * s + z * c];
    const corners = [[-11, -11], [11, -11], [11, 11], [-11, 11]];
    for (let k = 0; k < 4; k++) { const a = corners[k], b = corners[(k + 1) % 4]; if (k !== 1) continue; D.quad(P(a[0], a[1], PLAT_H + 0.5), P(b[0], b[1], PLAT_H + 0.5), P(b[0], b[1], PLAT_H + 1.6), P(a[0], a[1], PLAT_H + 1.6), rail); }
    // the boardwalk stairs down the ridge to the south-west (on the hill surface)
    let px = PLAT[0] - 8, pz = PLAT[1] + 9;
    for (let k = 0; k < 22; k++) {
      const nx = px - 1.2 - 0.5 * Math.sin(k / 5), nz = pz + 2.2;
      const y0 = hf.height(px, pz) + 0.4, y1 = hf.height(nx, nz) + 0.4;
      const ox = -0.9 * 0.53, oz = 0.9 * 0.85;
      D.quad([nx - ox, y1, nz - oz], [nx + ox, y1, nz + oz], [px + ox, y0, pz + oz], [px - ox, y0, pz - oz], plank);
      px = nx; pz = nz;
    }
    const r = rng(o.seed * 7 + 1);
    for (let k = 0; k < 7; k++) this.people.push([(r() - 0.5) * 16, (r() - 0.5) * 16, r()]);
    // ---- the camera: on and around the platform, a slow sweep across the hills -------------------------------
    const PP: number[][] = [];
    for (let k = 0; k < 6; k++) {
      const a = (TAU * k) / 6;
      PP.push([VIEW[0] + 7 * Math.sin(a), VIEW_H + 4 + 1.5 * Math.sin(2 * a), VIEW[1] - 4 + 5 * Math.cos(a)]);
    }
    this.path = new LoopPath(PP);
  }

  /** The Qilian range: distant snowy peaks on the southern horizon in cells the terrain left empty. */
  private farRange() {
    const cv = this.cv, cam = this.cam, s = this.s;
    const { cols, rows } = cv;
    const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
    const kD = s.key, fog = s.fog, hor = s.horizon;
    const alpen = clamp01((s.sunElev + 3) / 8) * (1 - s.night);
    for (let c = 0; c < cols; c++) {
      cam.columnDir(c);
      let az = Math.atan2(cam.dx, cam.dz); if (az < 0) az += TAU;
      const k = Math.floor((az / TAU) * 720) % 720;
      const top = this.range[k], snowLine = top - this.snow[k] * 0.35;
      for (let r = 0; r < rows; r++) {
        const i = r * cols + c;
        if (Z[i] < FAR) continue;
        const a = CA[c], b = CB[c], Y = RY[r];
        const x0 = cam.rx * a + cam.ux * Y + cam.fx * b, y0 = cam.ry * a + cam.uy * Y + cam.fy * b, z0 = cam.rz * a + cam.uz * Y + cam.fz * b;
        const el = Math.atan2(y0, Math.hypot(x0, z0));
        if (el > top && el > 0) continue;
        if (el <= 0 || top < 0.014) {
          // the plain beyond the marched hills, out to the horizon: haze only
          Z[i] = 50000; cv.tag[i] = 7; cv.fogged[i] = 1;
          cv.washSet(i, (fog[0] * 0.5 + hor[0] * 0.5) * 0.8, (fog[1] * 0.5 + hor[1] * 0.5) * 0.8, (fog[2] * 0.5 + hor[2] * 0.5) * 0.8);
          continue;
        }
        const isSnow = el > snowLine;
        // the range is 60 km away: mostly haze, with sunlit snow turning pink at sunset
        const lr = isSnow ? 0.75 * kD[0] * (0.35 + 0.65 * alpen) + 0.1 : hor[0] * 1.1 + 0.02;
        const lg = isSnow ? 0.72 * kD[1] * (0.35 + 0.5 * alpen) + 0.1 : hor[1] * 1.1 + 0.03;
        const lb = isSnow ? 0.8 * kD[2] * 0.5 + 0.16 : hor[2] * 1.3 + 0.05;
        const R = fog[0] * 0.4 + lr * 0.6, G = fog[1] * 0.4 + lg * 0.6, B = fog[2] * 0.4 + lb * 0.6;
        Z[i] = 60000; cv.tag[i] = 7; cv.fogged[i] = 1;
        cv.washSet(i, R * 0.55, G * 0.55, B * 0.55);
        if (isSnow && ihash(Math.floor(az * 900), Math.floor(el * 900), 3) < 0.55) cv.set(i, el > top - 0.002 ? GL.caret : GL.colon, R * 0.8, G * 0.8, B * 0.8);
      }
    }
  }

  /** The train on the plain: a line of carriages crossing once per loop (lit windows at night). */
  private train(tt: number) {
    const cv = this.cv, cam = this.cam, s = this.s;
    const x0 = 2400 * (fract(tt / L + 0.3) - 0.5);
    const n = 16;
    for (let k = 0; k < n; k++) {
      const xa = x0 - k * 26, xb = xa - 24;
      const fade = clamp01((1150 - Math.abs(xa)) / 120);
      if (fade <= 0) continue;
      const lit = s.lights;
      const R = (0.3 + 0.2 * s.key[0]) * fade, G = (0.3 + 0.2 * s.key[1]) * fade, B = (0.32 + 0.2 * s.key[2]) * fade;
      stroke(cv, cam, xa, 3, RAIL_Z, xb, 3, RAIL_Z, R, G, B, GL.eq);
      if (lit > 0.1) glowPoint(cv, cam, (xa + xb) / 2, 3.2, RAIL_Z - 1.5, GL.dot, 1 * lit * fade, 0.8 * lit * fade, 0.45 * lit * fade, 6, 0.4);
      if (k === 0) glowPoint(cv, cam, xa + 1, 3.5, RAIL_Z - 1.5, GL.star, 1 * fade * (0.4 + lit), 0.95 * fade * (0.4 + lit), 0.8 * fade * (0.4 + lit), 12, 0.5);
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.s = s;
    this.path.at(tt / L, this.p);
    const yaw = this.baseYaw + this.sweep * sway(tt, L, 1, 2, 0.3) + 0.06 * Math.sin((TAU * 3 * tt) / L);
    cam.set(this.p[0], this.p[1], this.p[2], yaw, this.pitch + 0.03 * sway(tt, L, 2, 3, 1));
    this.lights.clear();
    // visitors on the platform: faceless silhouettes that shift about
    const pc = [0.18 + 0.4 * s.rim[0] * 0.3, 0.14 + 0.3 * s.rim[1] * 0.3, 0.14 + 0.3 * s.rim[2] * 0.3];
    for (let k = 0; k < this.people.length; k++) {
      const q = this.people[k];
      const x = PLAT[0] + q[0] + 2.5 * Math.sin((TAU * (1 + (k % 2)) * tt) / L + q[2] * 6), z = PLAT[1] + q[1] + 2 * Math.cos((TAU * tt) / L + q[2] * 4);
      figure(cv, cam, s, x, PLAT_H + 0.5, z, 1.7, pc, fract((tt * 7) / L + q[2]));
    }
    this.deck.draw(cv, cam, s, tt, this.lights);
    this.train(tt);
    // the hills: strata colours along the tilted, folded bedding; flutes down steep slopes; cast shadows
    const sunT = Math.tan((s.sunElev * Math.PI) / 180), dayK = 1 - s.night;
    const K = s.key, A = s.amb, Rm = s.rim, Zn = s.zenith;
    const hf = this.hf, hz = this.hz;
    const kx = s.keyDir[0], kz = s.keyDir[2];
    const rx = cam.rx, rz = cam.rz;
    drawShadedTerrain(cv, cam, hf, s, { far: 1500, grow: 0.014, smoothFar: 600 }, (f) => {
      // stratum coordinate: the beds are tipped steeply (tilt along x and z outweighs height) and folded, so the
      // bands run diagonally across the ridge walls and wave over the crests, like a layer cake on its side
      const sc = 0.36 * f.h + 0.28 * f.x - 0.12 * f.z + 18 * Math.sin(f.x / 140 + f.z / 230) + 6 * Math.sin(f.z / 60 - f.x / 90);
      const bw = 4.4;
      const bi = Math.floor(sc / bw);
      const col = BANDS[((bi % 12) + 12) % 12];
      const va = 0.88 + 0.24 * ihash(bi, 7);
      // the dry desert floor between the ridges: dull grey-brown gravel, no colour bands
      // (the bare rock bands show on the ridge walls; gentle low ground is gravel, so nothing reads as fields)
      const plain = 1 - Math.max(smooth(0.1, 0.24, 1 - f.ny) * smooth(8, 22, f.h), smooth(45, 70, f.h));
      if (plain < 0.5) f.tag = 10;
      const al0 = (col[0] * va) * (1 - plain) + 0.5 * plain, al1 = (col[1] * va) * (1 - plain) + 0.36 * plain, al2 = (col[2] * va) * (1 - plain) + 0.22 * plain;
      let sh = 1;
      if (dayK > 0.02) sh = 1 - 0.6 * dayK * (1 - smooth(-0.03, 0.02, sunT - sampleMap(hf, hz, f.x, f.z)));
      // cloud shadows sliding over the hills
      const cs = 1 - 0.35 * dayK * smooth(0.55, 0.7, noiseP(f.x / 260 + (32 * tt) / L, f.z / 260, 16));
      const dif = (0.2 + 0.8 * f.dif) * sh * cs;
      const amb = 0.55 + 0.45 * f.ny;
      const nv = -(f.nx * f.dx + f.nz * f.dz), q = 1 - Math.abs(nv);
      const rim = q * q * q * Math.max(0, -(f.nx * kx + f.nz * kz)) * 0.8;
      f.R = al0 * (K[0] * dif + A[0] * amb * 2.0) + Zn[0] * amb * 0.3 + Rm[0] * rim * 0.5;
      f.G = al1 * (K[1] * dif + A[1] * amb * 2.0) + Zn[1] * amb * 0.35 + Rm[1] * rim * 0.5;
      f.B = al2 * (K[2] * dif + A[2] * amb * 2.0) + Zn[2] * amb * 0.6 + Rm[2] * rim * 0.5;
      // glyphs: bedding lines along the bands (where they resolve), flutes down the steep faces
      const slope = 1 - f.ny;
      if (plain < 0.5 && slope > 0.33 && ihash(Math.floor(f.x * 0.7), Math.floor(f.z * 0.7), 5) < 0.5) {
        // gullies: strokes down the fall line of the wall as it appears on screen
        const sideN = f.nx * rx + f.nz * rz;
        f.glyph = Math.abs(sideN) < 0.28 ? GL.pipe : sideN > 0 ? GL.back : GL.slash;
      } else if (plain < 0.5) {
        const px = Math.floor(f.x * 0.7), pz = Math.floor(f.z * 0.7);
        const alt = Math.floor((tt * 12) / L + ihash(px, pz, 4) * 12) & 1;
        f.glyph = (alt ? BAND_G2 : BAND_G)[((bi % 12) + 12) % 12];
      }
      f.ramp = plain > 0.5 ? GRAVEL_RAMP : STRATA_RAMP;
      {
        const gx = Math.floor(f.x * 0.8), gz = Math.floor(f.z * 0.8);
        f.dither = (Math.floor((tt * 12) / L + ihash(gx, gz, 3) * 12) & 1 ? 0.5 : -0.5) + (ihash(gx, gz, 9) - 0.5) * 0.3;
      }
      f.wash = plain > 0.5 ? 0.12 : 0.25;
      f.minLum = plain > 0.5 ? 0.05 : 0.2 + 0.3 * (ihash(Math.floor(f.x * 0.6), Math.floor(f.z * 0.6), 23) - 0.5);
      f.blankWash = 0.5;
    }, this.tf);
    const fogO = { density: 1, height: 220, mist: 0.1, mistLo: 0, mistHi: 25, mistScale: 180, mistDrift: 1, drop: 0.86 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.farRange();
    this.sky.draw(cv, cam, s, tt);
    // birds wheeling over the valley
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.4, 0.42, 0.55] : [0.12, 0.07, 0.06];
    flock(cv, cam, tt, L, 8, 160 * Math.sin(fa) + 120, PLAT_H + 40 + 10 * Math.sin(fa * 1.5), 260 + 80 * Math.cos(fa), 20, bc, 2);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.22 + 0.04, s.rim[2] * 0.25 + 0.06], 1, 1.15, 2, [7]);
  }
}

export const scene = { id: 'china-zhangye-danxia', name: 'Zhangye Danxia', create: (o: SceneOptions) => new ZhangyeDanxia(o) } satisfies SceneDef;
