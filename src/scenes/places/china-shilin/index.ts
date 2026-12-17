// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Shilin Stone Forest, Shilin Yi Autonomous County, Yunnan; facts from Wikipedia
// "Stone Forest", the UNESCO South China Karst listing and tourism write-ups of the Major Stone Forest):
// - A maze of grey Permian limestone pillars and blades (Maokou Formation, over 270 million years: fetched),
//   mostly 5-30 m tall (heights recalled, not fetched), standing shoulder to shoulder:
//   thin, sharp-tipped, elongated in plan, deeply fluted by vertical rain grooves (karren), streaked dark with
//   lichen and wet stains; narrow paths wind between them.
// - The pond mirrors the stone tips. The Ashima formation stands beside a shallow cove. Pines and evergreen
//   oaks grow in the gaps, with grass and reeds along the water.
// - The Yi people live here (fetched; the Sani branch and the ring dances are recalled); their Torch Festival
//   lights fires at night (fetched).
// - Moods: soft overcast morning with mist between the stones, shafts of sun, golden evening, a firelit night
//   with the moon. The camera walks slowly round the pond on a closed loop through the maze.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP, rampGlyph } from '../kit/canvas.js';
import { glyphOf } from '../kit/core.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { Flora } from '../kit/flora.js';
import { Mesh, mat, Material } from '../kit/mesh.js';
import { figure, flock, smoke, glowPoint } from '../kit/cast.js';
import { TAU, clamp01, fract, ihash, loopTime, noise, rng, smooth } from '../kit/core.js';

const L = 110;
const PAINT: PaintStyle = { near: 0.6, far: 0.52, rays: 0.12, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const POND_A = 46, POND_B = 26; // pond half axes (m), centred at the origin
const pondQ = (x: number, z: number) => (x / POND_A) ** 2 + (z / POND_B) ** 2;
const FIRE = [-22, 0.6, POND_B + 3]; // the dancers' fire on a clearing on the far (north) shore, mirrored in the pond
const ASHIMA = [-48, -37];
const gardenPool = (x: number, z: number) => ((x + 42) / 6.5) ** 2 + ((z + 36.6) / 6) ** 2;
const poolDistance = (x: number, z: number) => Math.min(pondQ(x, z), gardenPool(x, z));
const coveDistance = (x: number, z: number) => ((x + 52.6) / 5.5) ** 2 + ((z + 29) / 3.4) ** 2;
const shoreDistance = (x: number, z: number) => Math.min(poolDistance(x, z), coveDistance(x, z));

const NIGHT = { ...MOODS.night, key: [0.55, 0.62, 0.8], amb: [0.26, 0.29, 0.35], rim: [0.45, 0.5, 0.72],
  horizon: [0.19, 0.22, 0.29], fogDensity: 0.0032, fog: [0.13, 0.16, 0.21], exposure: 1.4 };
// (the fog colours are luminous: the far forest fades into bright haze, the stones stand dark against it)
const FIRST_LIGHT = { ...MOODS.day, sunElev: 28, fogDensity: 0.0011, key: [1.0, 1.0, 0.93], amb: [0.29, 0.33, 0.39],
  zenith: [0.13, 0.24, 0.42], horizon: [0.36, 0.46, 0.58], clouds: [0.74, 0.82, 0.89] };
const MORNING = { ...MOODS.morning, fogDensity: 0.0055, amb: [0.3, 0.33, 0.37], fog: [0.38, 0.4, 0.42] };
const GOLDEN = { ...MOODS.golden, fogDensity: 0.005, amb: [0.24, 0.22, 0.26], fog: [0.5, 0.38, 0.27] };
const DUSK = { ...MOODS.dusk, fogDensity: 0.0045, fog: [0.28, 0.18, 0.24], amb: [0.18, 0.15, 0.22], key: [0.7, 0.5, 0.55] };

interface Stone { x: number; z: number; r: number; hi: Mesh; lo: Mesh }

/** The pale, shouldered limestone pillar and dark cap of the Ashima formation. */
function ashima(m: Mesh) {
  const [x, z] = ASHIMA;
  const shaft = mat([0.76, 0.69, 0.55], FLUTE, { wash: 0.29, emit: [0.095, 0.082, 0.057], shade: (f) => {
    const moon = f.night * (0.13 + 0.13 * Math.max(0, f.ny));
    f.oR += 0.95 * moon; f.oG += moon; f.oB += 1.07 * moon;
  } });
  const cap = mat([0.46, 0.43, 0.37], FLUTE, { wash: 0.16, emit: [0.051, 0.049, 0.04] });
  const profile = [[-0.4, 0, 1.4, 1.1], [1.8, 0.15, 1.18, 0.95], [4.1, 0.25, 1.3, 1.3],
    [5.8, 0.22, 1.22, 1.08], [6.65, -0.05, 0.76, 0.57], [7.45, -0.43, 0.65, 0.59],
    [8.3, -0.66, 0.82, 0.74], [9.0, -0.61, 0.58, 0.57], [9.25, -0.48, 0.28, 0.29]];
  const rings = profile.map(([y, off, rx, rz], row) => Array.from({ length: 7 }, (_, k) => {
    const a = TAU * k / 7, wobble = 0.85 + 0.29 * ihash(row, k, 88);
    return [x + Math.sin(a) * rx * wobble, y + 0.26 * ihash(row, k, 34), z + off + Math.cos(a) * rz * wobble];
  }));
  for (let r = 1; r < rings.length; r++) for (let k = 0; k < 7; k++) {
    const j = (k + 1) % 7, lo = rings[r - 1], hi = rings[r], stone = r >= 6 ? cap : shaft;
    m.quad(lo[k], hi[k], hi[j], lo[j], stone);
  }
  const tip = [x - 0.18, 9.45, z - 0.5], top = rings[rings.length - 1];
  for (let k = 0; k < 7; k++) m.quad(top[k], tip, top[(k + 1) % 7], null, cap);
  blade(m, x + 0.35, z + 1.15, 1.07, 1.16, 0.6, 5.8, 7, 5, 57, shaft);
}

/** Fluted limestone letters, light to heavy: thin and vertical (block letters stacked in columns read as windows). */
const FLUTE = Uint8Array.from([...".,:;!|"].map(glyphOf));
/** Warm grey karst limestone: vertical rain flutes, horizontal erosion bands, dark lichen, paler weathered crowns. */
function limestone(tint: { pale: number; bedding: Float64Array }): Material {
  // Sample a small rock texture instead of evaluating several noise fields per visible letter.
  const grain = Float32Array.from({ length: 4096 }, (_, i) => noise((i & 63) * 0.12, (i >> 6) * 0.12));
  return mat([0.68, 0.70, 0.67], FLUTE, {
    wash: 0.13, dither: 0.6,
    shade: (f) => {
      const u = (Math.floor(f.u * 3) + f.face * 13) & 63, v = Math.floor(f.v * 2.4) & 63;
      const lich = grain[(v << 6) | u];
      let k = 0.68 + 0.5 * lich;
      const tip = clamp01((f.y - 6) / 18);
      k *= 0.8 + 0.35 * tip;
      // erosion bands: the bedding planes weather into deep horizontal grooves every 1.6-2.8 m (warped, so they
      // undulate round the stone); strong enough to read from across the pond
      const bh = tint.bedding[f.face];
      const warp = grain[(((Math.floor(f.y * 1.25) + f.face * 5) & 63) << 6) | ((u + 19) & 63)];
      const bq = fract(f.y / bh + 0.84 * warp);
      if (bq < 0.1) {
        // (subtle: strong level bands read as the floors of a building)
        f.oR *= 0.78 * k; f.oG *= 0.78 * k; f.oB *= 0.8 * k;
        return;
      }
      if (lich < 0.32 && f.y < 4) { f.oR *= 0.7; f.oG *= 0.78; f.oB *= 0.62; } // lichen near the ground
      f.oR *= k; f.oG *= k; f.oB *= k;
      // Low light brings out the pale, fluted limestone that distinguishes the Major Stone Forest.
      // Shilin Karst Management Plan, UNESCO World Heritage nomination 1248.
      const pale = tint.pale;
      if (pale > 0) {
        const luma = 0.24 * f.oR + 0.62 * f.oG + 0.14 * f.oB + 0.12;
        f.oR += (luma * 0.94 - f.oR) * pale;
        f.oG += (luma - f.oG) * pale;
        f.oB += (luma * 1.08 - f.oB) * pale;
        f.wash += 0.06 * pale;
      }
      // flutes: vertical grooves every ~0.8 m, shadowed (only where they resolve)
      if (0.85 * f.cpm > 1.6) {
        const fl = fract(f.u / 0.85 + 0.14 * grain[(v << 6) | (f.face & 63)]);
        if (fl < 0.3) { f.glyph = f.vGlyph; f.oR *= 0.62; f.oG *= 0.62; f.oB *= 0.66; }
      } else if (ihash(Math.floor(f.u / 2.2), f.face, 5) < 0.3) { f.glyph = f.vGlyph; f.oR *= 0.7; f.oG *= 0.7; f.oB *= 0.72; }
      if (f.y < 1.2 && ihash(Math.floor(f.u * 2), Math.floor(f.v * 3), 9) < 0.5) { f.oR *= 0.5; f.oG *= 0.8; f.oB *= 0.45; f.glyph = GL.dquote; }
    },
  });
}

/**
 * One blade of stone: an elongated plan (rx x rz, turned by yaw), stacked rings narrowing to a sharp, jagged tip.
 */
function blade(m: Mesh, x: number, z: number, rx: number, rz: number, yaw: number, H: number, n: number, levels: number, seed: number, rock: Material) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const tipX = (ihash(seed, 7) - 0.5) * rx * 0.5, tipZ = (ihash(seed, 8) - 0.5) * rz * 0.5;
  const ring = (l: number, k: number) => {
    const q = l / levels;
    const a = (TAU * k) / n + ihash(seed, k) * 0.3;
    // base flare, a waist, then a long taper to the point
    // a pillar that narrows into a sharp, weathered ridge of points (not a dome, not a smooth needle)
    const prof = q < 0.18 ? 1.25 - q : 1.07 * Math.pow(1 - (q - 0.18) / 0.9, 0.54);
    // rough, bulging and pinched flanks (solution pockets), not a smooth shaft
    const wob = 1 + 0.57 * (noise(seed * 2.3 + k * 1.7, q * 4.5) - 0.5) * 2;
    const r = Math.max(0.05, prof * wob);
    const sway = (noise(seed * 4.1, q * 2.5) - 0.5) * rx * 1.2;
    let lx = Math.sin(a) * rx * r + tipX * q * q + sway, lz = Math.cos(a) * rz * r + tipZ * q * q;
    let y = -1.5 + (H + 1.5) * q;
    if (l === levels) { y = H * (0.8 + 0.2 * ihash(seed, k, 3)); } // a jagged ridge of weathered points
    return [x + lx * c + lz * s, y, z - lx * s + lz * c];
  };
  const face = (a: number[], b: number[], cc: number[], d: number[], hx: number, hz: number) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = vy * uz - vz * uy, nz = vx * uy - vy * ux;
    if (nx * hx + nz * hz >= 0) m.quad(a, b, cc, d, rock); else m.quad(b, a, d, cc, rock);
  };
  for (let l = 0; l < levels; l++) for (let k = 0; k < n; k++) {
    const a = ring(l, k), b = ring(l, k + 1), C = ring(l + 1, k + 1), D = ring(l + 1, k);
    face(a, b, C, D, (a[0] + b[0]) / 2 - x, (a[2] + b[2]) / 2 - z);
  }
  // close the crown with a fan to its highest point
  const apex = ring(levels, 0);
  apex[1] = H * 1.01; apex[0] = x + tipX * c + tipZ * s; apex[2] = z - tipX * s + tipZ * c;
  for (let k = 0; k < n; k++) {
    const a = ring(levels, k), b = ring(levels, k + 1);
    const ux = b[0] - a[0], uz = b[2] - a[2];
    const hx = (a[0] + b[0]) / 2 - apex[0], hz = (a[2] + b[2]) / 2 - apex[2];
    // outward = away from the apex horizontally
    const nx = (apex[1] - a[1]) * uz, nz = -(apex[1] - a[1]) * ux;
    if (nx * hx + nz * hz >= 0) m.quad(a, b, apex, null, rock); else m.quad(b, a, apex, null, rock);
  }
}

/**
 * The near grass re-picks its blade letter a dozen times per loop, staggered per patch of ground (keyed to the
 * world point under the cell, not the screen): at a slow walk the ground right below the eye barely crosses a cell.
 */
function grassShimmer(cv: Canvas, cam: Camera, tt: number) {
  const gl = cv.g.glyph, ink = cv.g.ink, Z = cv.z, TG = cv.tag, cols = cv.cols;
  const CA = cam.colA, CB = cam.colB, RY = cam.rowY;
  for (let i = 0; i < gl.length; i++) {
    if (TG[i] !== 2 || !gl[i] || Z[i] > 40) continue;
    const c = i % cols, r = (i - c) / cols, d = Z[i];
    const a = CA[c], b = CB[c], Y = RY[r];
    const px = cam.ex + (cam.rx * a + cam.ux * Y + cam.fx * b) * d, pz = cam.ez + (cam.rz * a + cam.uz * Y + cam.fz * b) * d;
    const gx = Math.floor(px / 0.8), gz = Math.floor(pz / 0.8);
    const sh = Math.floor((tt * 12) / L + ihash(gx, gz, 5)) % 12;
    const j = i * 3, m = Math.max(ink[j], ink[j + 1], ink[j + 2]);
    gl[i] = rampGlyph(RAMP.grass, Math.min(1, m * 1.8), (ihash(gx, gz, 70 + sh) - 0.5) * 1.4);
  }
}

class Shilin implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: FIRST_LIGHT },
    { at: 0.16, mood: MORNING },
    { at: 0.28, mood: { ...MOODS.day, fogDensity: 0.0035, exposure: 0.9, amb: [0.3, 0.34, 0.4] } },
    { at: 0.4, mood: GOLDEN },
    { at: 0.5, mood: { ...MOODS.sunset, fogDensity: 0.004 } },
    { at: 0.57, mood: DUSK },
    { at: 0.64, mood: NIGHT },
    { at: 0.86, mood: { ...MOODS.blue, fogDensity: 0.004 } },
    { at: 0.93, mood: { ...MOODS.dawn, fogDensity: 0.005 } },
  ], L, 240, 30, 36);
  private sky: Sky;
  private hf: Heightfield;
  private stones: Stone[] = [];
  private stoneTint = { pale: 0, bedding: new Float64Array(0) };
  private ashima = new Mesh();
  private water = new Water({ level: 0, body: [0.05, 0.12, 0.11], ripple: 0.35, scale: 4, streak: 0.7, reflect: 0.9,
    mask: (x, z) => 1.02 - shoreDistance(x, z) });
  private rings = makeRings(24);
  private flora = new Flora();
  private path: LoopPath;
  private walkway = new Mesh();
  private p = new Float64Array(6);
  private q = new Float64Array(6);
  private wide: boolean;
  private rise: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 53, minHFov: 46, minVFov: 43 });
    this.wide = this.cam.cyl;
    this.rise = byAspect(this.cam.aspect, 0.12, 0);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 700, scale: 500, cover: 0.5, drift: 1, gain: 0.75 }] });
    const r = rng(o.seed * 11 + 5);
    // Walk the edge of the Major Stone Forest through clustered blades and pinnacles.
    const P: number[][] = [];
    for (let k = 0; k < 10; k++) {
      const a = (TAU * k) / 10;
      const rr = 1 + 0.12 * Math.sin(3 * a + 1) + 0.06 * Math.sin(5 * a);
      P.push([-65 + 4.2 * Math.sin(a) * rr, 2.5 + 0.85 * Math.sin(2 * a + 0.4), -37 + 7 * Math.cos(a) * rr]);
    }
    this.path = new LoopPath(P);
    const pathPts: number[][] = [];
    for (let k = 0; k < 140; k++) { this.path.at(k / 140, this.p); pathPts.push([this.p[0], this.p[2]]); }
    const rock = limestone(this.stoneTint);
    const placed: number[][] = [];
    const tryCluster = (x: number, z: number, R: number, Hmax: number, nb: number) => {
      if (poolDistance(x, z) < 1.25) return false;
      if (Math.hypot(x - ASHIMA[0], z - ASHIMA[1]) < R + 4.2) return false;
      if (Math.hypot(x - FIRE[0], z - FIRE[2]) < 9 + R) return false;
      // Keep the low crowns beside the footpath in view. High near blades
      // occupied a quarter of the image and read as distant mountain cliffs.
      const clearance = (R * 1.8 + 4) ** 2;
      let walkDistance = Infinity;
      for (const p of pathPts) {
        const dx = p[0] - x, dz = p[1] - z;
        const d2 = dx * dx + dz * dz;
        if (d2 < clearance) return false;
        if (d2 < walkDistance) walkDistance = d2;
      }
      Hmax = Math.min(Hmax, 3.1 + 0.39 * Math.sqrt(walkDistance));
      for (const p of placed) if (Math.hypot(p[0] - x, p[1] - z) < (p[2] + R) * 0.92) return false;
      placed.push([x, z, R]);
      const id = placed.length;
      const hi = new Mesh(), lo = new Mesh();
      for (const m of [hi, lo]) { m.tag = 4; m.loop = L; m.shimmer = 11; m.wave = [0.16, 3, 60, L]; }
      // the blades of a group grow from one fused base: a low, wide, banded plinth
      const pyaw = ihash(id, 1, 6) * 0.9;
      blade(hi, x, z, R * 0.45, R * 0.65, pyaw, Hmax * (0.22 + 0.1 * ihash(id, 40)), 9, 4, id * 8 + 7, rock);
      blade(lo, x, z, R * 0.45, R * 0.65, pyaw, Hmax * (0.22 + 0.1 * ihash(id, 40)), 5, 2, id * 8 + 7, rock);
      for (let b = 0; b < nb; b++) {
        const a = ihash(id, b) * TAU, d = b === 0 ? 0 : R * (0.25 + 0.4 * ihash(id, b, 2));
        const bx = x + Math.sin(a) * d, bz = z + Math.cos(a) * d;
        const H = Hmax * (b === 0 ? 1 : 0.3 + 0.65 * ihash(id, b, 3) ** 1.5); // very different heights
        // wide, lumpy blades: about half as wide as they are tall (thin straight spires read as a castle's towers)
        const rx = Math.min(R * 0.5, H * (0.07 + 0.06 * ihash(id, b, 4))), rz = rx * (1.4 + 1.4 * ihash(id, b, 5)); // blades and pillars in many shapes
        const yaw = ihash(id, 1, 6) * 0.9 + (ihash(id, b, 7) - 0.5) * 0.6; // blades of a group run roughly parallel (joints)
        blade(hi, bx, bz, rx, rz, yaw, H, 8, 7, id * 8 + b, rock);
        blade(lo, bx, bz, rx, rz, yaw, H, 5, 3, id * 8 + b, rock);
      }
      this.stones.push({ x, z, r: R, hi, lo });
      // The paths run among bare pinnacles, with trees rooted at ground level.
      if (ihash(id, 30) < 0.55) {
        const a = ihash(id, 31) * TAU, d = R * 1.1;
        const tx = x + Math.sin(a) * d, tz = z + Math.cos(a) * d;
        if (!pathPts.some((p) => Math.hypot(p[0] - tx, p[1] - tz) < 13)) this.flora.add(ihash(id, 32) < 0.6 ? 'pine' : 'broadleaf', x + Math.sin(a) * d, 0.3, z + Math.cos(a) * d, 6 + 6 * ihash(id, 33), 0, id);
      }
      return true;
    };
    // The flank across the pond is an unbroken group of pale blades.
    if (!tryCluster(-12, -32, 7, 17, 6)) throw new Error('pond-side blades not placed');
    tryCluster(-28, -32, 8.5, 16, 11);
    tryCluster(-35, -49, 6.7, 14, 9);
    tryCluster(-47, -24, 6.4, 14, 8);
    tryCluster(-21, -52, 7, 11.5, 8);
    // a ring of tall groups right round the pond (the mirror's subjects), then the maze outwards
    for (let k = 0; k < 1500 && placed.length < 80; k++) {
      const a = r() * TAU, q = 1.22 + r() * 0.5;
      tryCluster(Math.sin(a) * POND_A * Math.sqrt(q) * 1.05, Math.cos(a) * POND_B * Math.sqrt(q) * 1.3, 3.5 + r() * 4, 10 + r() * 16, 3 + Math.floor(r() * 3));
    }
    for (let k = 0; k < 400; k++) {
      this.path.at(k / 400, this.p);
      const side = k & 1 ? 1 : -1, nx = this.p[5] * side, nz = -this.p[3] * side;
      const R = 2.5 + r() * 3.5, off = R + 5 + r() * 6;
      tryCluster(this.p[0] + nx * off * (side > 0 ? 1 : 0.8), this.p[2] + nz * off, R, 6 + r() * 14, 3 + Math.floor(r() * 3));
    }
    for (let k = 0; k < 5000 && placed.length < 240; k++) {
      const a = r() * TAU, d = 40 + Math.pow(r(), 0.7) * 150;
      tryCluster(Math.sin(a) * d * 1.3, Math.cos(a) * d, 3 + r() * 5, 5 + r() * 23, 3 + Math.floor(r() * 4));
    }
    let faces = 0;
    for (const { hi, lo } of this.stones) faces = Math.max(faces, hi.nFaces, lo.nFaces);
    this.stoneTint.bedding = Float64Array.from({ length: faces }, (_, face) => 2.2 + 0.6 * (noise(face * 1.7, 3.3) - 0.5));
    this.ashima.tag = 12; this.ashima.loop = L; this.ashima.shimmer = 18;
    ashima(this.ashima);
    // ground: gentle, a hollow for the pond; far off, the rest of the forest as heightfield spikes and hills
    const hf = new Heightfield(512, 2, -512, -512);
    hf.each((x, z) => {
      const q = poolDistance(x, z);
      return q < 1 || coveDistance(x, z) < 1 ? -1.5 : 0.25 + Math.min(1.2, (q - 1) * 0.8) + 0.6 * noise(x / 9, z / 9);
    });
    // the far forest: tight groups of blunt-tipped stones (not lone needles)
    for (let k = 0; k < 260; k++) {
      const a = r() * TAU, d = 205 + r() * 280;
      const gx = Math.sin(a) * d * 1.2, gz = Math.cos(a) * d, gh = 5 + r() * 8;
      for (let j = 0; j < 5; j++) hf.karst(gx + (r() - 0.5) * 18, gz + (r() - 0.5) * 18, 5 + r() * 6, gh * (0.5 + 0.55 * r()), k * 8 + j + 7, 4, 0.35); // rounded tops
    }
    hf.each((x, z, h) => h + 30 * Math.max(0, Math.hypot(x, z) - 380) / 120 * noise(x / 60, z / 60));
    hf.paint([{ ...TERRAIN_MATS.grass, albedo: [0.25, 0.42, 0.18] }, { ...TERRAIN_MATS.limestone, albedo: [0.52, 0.53, 0.52] }, { ...TERRAIN_MATS.earth, albedo: [0.4, 0.33, 0.25] }],
      (x, z, h, slope) => (slope > 0.5 ? 1 : Math.abs(Math.hypot(x / 1.3, z) - 66) < 2.5 ? 2 : 0), 0.3);
    this.hf = hf;
    // A narrow slab walk approaches the low crowns through the lawn.
    const walk = this.walkway;
    walk.loop = L; walk.shimmer = 16; walk.tag = 8;
    const slab = mat([0.56, 0.57, 0.51], RAMP.stone, { wash: 0.2, emit: [0.09, 0.095, 0.086] });
    const lane = [[-74, -40], [-70, -39.5], [-67, -37], [-64, -36.2], [-61, -35], [-58, -34.2], [-55, -34]];
    const side = (x: number, z: number) => [x, hf.height(x, z) + 0.065, z];
    for (let i = 1; i < lane.length; i++) {
      const [x0, z0] = lane[i - 1], [x1, z1] = lane[i];
      walk.quad(side(x0, z0 - 0.95), side(x1, z1 - 0.95), side(x1, z1 + 0.95), side(x0, z0 + 0.95), slab);
    }
    // grass and reeds round the water, pines and oaks beyond
    for (let k = 0; k < 70; k++) {
      const a = r() * TAU, q = 1.02 + r() * 0.12;
      this.flora.add(r() < 0.6 ? 'reed' : 'grass', Math.sin(a) * POND_A * q, 0.2, Math.cos(a) * POND_B * q, 0.8 + r() * 1.2, 0, 1000 + k);
    }
    for (const [x, z] of [[-54.2, -32.6], [-53.2, -32.3], [-52.3, -32.4]]) {
      this.flora.add('reed', x, Math.max(-0.18, hf.height(x, z)), z, 1.25, 0, 1300 + x);
    }
    for (let k = 0; k < 60; k++) {
      const a = r() * TAU, d = 60 + r() * 120;
      const x = Math.sin(a) * d * 1.3, z = Math.cos(a) * d;
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2] + 2) || pathPts.some((p) => Math.hypot(p[0] - x, p[1] - z) < 13)) continue;
      this.flora.add(r() < 0.5 ? 'pine' : 'broadleaf', x, 0.4, z, 7 + r() * 8, 0, 2000 + k);
    }
    this.flora.colors = { leaf: [0.14, 0.32, 0.15], leaf2: [0.26, 0.42, 0.18], trunk: [0.28, 0.22, 0.16], flower: [1, 1, 1] };
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    const dayLimestone = 0.27 + 0.73 * smooth(0.24, 0.34, ph) * (1 - smooth(0.55, 0.64, ph));
    this.stoneTint.pale = Math.max(dayLimestone, 0.82 * s.night);
    this.path.at(ph, this.p);
    const ex = this.p[0];
    // Follow the north side of the cove before the path turns into the blades.
    const bank = smooth(-65, -62.7, ex) * smooth(-38, -33.5, this.p[2]);
    const ez = this.p[2] + 4 * bank;
    // KEEP: keep the walking camera above the uneven shore. At the old low point, the
    // foreground hid the stone forest and its height check dropped to 22.9%.
    const ey = Math.max(this.p[1], this.hf.height(ex, ez) + 1.65);
    cam.lookAt(ex, ey, ez, -29,
      7.2 + 1.6 * sway(tt, L, 3, 4, 1) + 6 * this.rise, -36 + 6 * sway(tt, L, 2, 5), 0.012 * sway(tt, L, 1, 3, 2));
    const n = s.lights;
    const rockGain = 2.5 + 2.45 * s.night; // grey limestone reads by its sky light (overcast is its signature light)
    const fx = cam.fx, fz = cam.fz, fln = Math.hypot(fx, fz) || 1, halfH = cam.hfov * 0.5 + 0.05;
    for (const S of this.stones) {
      const dx = S.x - ex, dz = S.z - ez, dd = Math.hypot(dx, dz) || 1;
      // Past the close groups the heightfield already supplies the skyline.
      if (dd > 280) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / (fln * dd))));
      if (ang - Math.atan((S.r * 1.6) / dd) > halfH) continue;
      const gain = rockGain * (1 - smooth(230, 280, dd));
      (dd < 24 && S.r * cam.scaleAt(dd) > 11 ? S.hi : S.lo).draw(cv, cam, s, tt, undefined, 0, 0, 0, 0, 0, gain);
    }
    this.ashima.draw(cv, cam, s, tt);
    this.flora.draw(cv, cam, s, tt, L, 260, 1);
    this.dancers(cv, cam, s, tt, n);
    // visitors in the stone lanes, walking the loop the other way (one lap per loop), tiny and faceless
    const vc = [[0.55, 0.16, 0.12], [0.18, 0.26, 0.5], [0.6, 0.55, 0.45], [0.2, 0.36, 0.25]];
    for (let k = 0; k < 7; k++) {
      this.path.at(fract(-ph + k / 7 + 0.02), this.q);
      const side = (ihash(k, 51) - 0.5) * 2.4, tl = Math.hypot(this.q[3], this.q[5]) || 1;
      const c = vc[k % 4], kk = 0.75 + 0.5 * n;
      figure(cv, cam, s, this.q[0] + (this.q[5] / tl) * side, 0.45, this.q[2] - (this.q[3] / tl) * side, 1.6 + 0.15 * ihash(k, 52), [c[0] * kk, c[1] * kk, c[2] * kk], fract(ph * 70 + k * 0.3), ihash(k, 53) < 0.3, 0);
    }
    this.walkway.draw(cv, cam, s, tt);
    drawTerrain(cv, cam, this.hf, s, { near: 0.5, far: 520, grow: 0.028, waterLevel: 0, wave: [0.2, 2, 50, L], tt });
    const fogO = { density: 1, height: 40, mist: 0.6, mistLo: 1, mistHi: 9, mistScale: 30, mistDrift: 2, thin: 1.2, drop: 0.85 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    // rings on the pond: a fish rising now and then, and rain-free dimples from insects
    this.rings.n = 0;
    for (let k = 0; k < 6; k++) {
      const age = fract(ph * 4 + ihash(k, 3)) * (L / 4);
      if (age > 8) continue;
      addRing(this.rings, (ihash(k, 4) - 0.5) * POND_A * 1.2, (ihash(k, 5) - 0.5) * POND_B * 1.2, age, 0.7 * (1 - age / 8));
    }
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    const sunUp = (1 - s.night) * clamp01((30 - s.sunElev) / 25);
    if (this.sky.lightVis > 0.2 && sunUp > 0.05) rays(cv, this.sky.lightX, this.sky.lightY, tt, L, 0.25 * sunUp, s.glow, cv.rows * 0.8);
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.07, 0.07, 0.08];
    flock(cv, cam, tt, L, this.wide ? 12 : 8, 60 * Math.sin(fa), 45 + 8 * Math.sin(fa * 1.5), 60 * Math.cos(fa), 14, bc, 5);
    atmosphere(cv, cam, s, tt, L, fogO);
    grassShimmer(cv, cam, tt);
    cv.outline([s.rim[0] * 0.2 + 0.05, s.rim[1] * 0.2 + 0.05, s.rim[2] * 0.2 + 0.07], 1, 1.25, 2, [6, 3]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 3) | (1 << 4) | (1 << 8) | (1 << 12), 2);
  }

  /** A ring of Sani dancers round a fire on the clearing (tiny faceless figures in bright clothes). */
  private dancers(cv: Canvas, cam: Camera, s: ReturnType<Timeline['at']>, tt: number, n: number) {
    const [cx, , cz] = FIRE;
    const cols = [[0.85, 0.2, 0.15], [0.2, 0.3, 0.7], [0.9, 0.85, 0.8], [0.8, 0.5, 0.15]];
    const spin = (TAU * 3 * tt) / L;
    for (let k = 0; k < 10; k++) {
      const a = (TAU * k) / 10 + spin;
      const rr = 3.4 + 0.3 * Math.sin((TAU * 6 * tt) / L + k);
      const c = cols[k % cols.length], kk = 0.3 * (1 - n) + 0.06; // dark figures: silhouettes against the fire by dusk
      figure(cv, cam, s, cx + Math.sin(a) * rr, 0.4 + 0.12 * Math.max(0, Math.sin((TAU * 18 * tt) / L + k * 1.3)), cz + Math.cos(a) * rr, 1.6, [c[0] * kk, c[1] * kk, c[2] * kk], fract((tt * 18) / L + k * 0.25), false, 0);
    }
    // the fire: glow and rising sparks / smoke (smoke by day, sparks and glow by night)
    const fl = 0.8 + 0.2 * Math.sin((TAU * 29 * tt) / L);
    const seen = cam.project(cx, 0.9, cz) && cam.sx >= 0 && cam.sy >= 0 && cam.sx < cv.cols && cam.sy < cv.rows && cv.z[Math.floor(cam.sy) * cv.cols + Math.floor(cam.sx)] > cam.sd - 3;
    glowPoint(cv, cam, cx, 0.9, cz, n > 0.3 ? GL.star : GL.dot, (0.35 + n) * fl, (0.15 + 0.45 * n) * fl, 0.05 + 0.1 * n, seen ? 1.5 : 0, 0.4);
    smoke(cv, cam, tt, L, cx, 1.4, cz, 9, n > 0.4 ? [1, 0.55, 0.2] : [0.45, 0.45, 0.45], 10, 3);
    // the glow only where the fire itself is in sight (the wash has no depth: it would shine through stone)
    // (no big warm glow: lit stone bases read as castle floodlighting)
  }
}

export const scene = { id: 'china-shilin', name: 'Shilin Stone Forest', create: (o: SceneOptions) => new Shilin(o) } satisfies SceneDef;
