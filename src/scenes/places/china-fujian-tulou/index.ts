// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Fujian Tulou, Nanjing County; facts from Wikipedia "Fujian tulou" and
// "Tianluokeng Tulou cluster", the UNESCO listing and Chinese write-ups):
// - The Tianluokeng cluster ("four dishes and a soup") on a terraced hillside: the square Buyun Lou (1796, rebuilt
//   1953, 26 rooms a floor) in the middle, three round tulou (Hechang, Zhenchang 1930, Ruiyun 1936) and the oval
//   Wenchang Lou (1966, 32 rooms a floor) around it, each three storeys (the sheet's "four storeys" is corrected
//   for this cluster; a four-storey round tulou like Chengqi Lou stands lower down the valley).
// - Load-bearing rammed-earth walls about 1.8-2 m thick at the base (ochre earth over a 1-2 m cobble and stone
//   footing), blind on the two lower floors, small windows above; one gate with a granite frame; a ring of
//   radially laid clay-tile roof with eaves about 2 m out; rooms open inwards onto timber galleries round a
//   courtyard with a small ancestral hall in the middle; round ones here 30-40 m across.
// - Tea terraces and bamboo on the slopes, a stream in the valley floor, mist lying in the valley at dawn,
//   cooking smoke rising from the courtyards, windows and lanterns coming on at dusk.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { Lights, Material, Mesh, mat } from '../kit/mesh.js';
import { glazedTile, hall } from '../kit/arch.js';
import { flock, lantern, smoke } from '../kit/cast.js';
import { TAU, clamp01, fbm, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.58, far: 0.5, rays: 0.07, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const fr = (x: number) => x - Math.floor(x);
const ids = (s: string) => Uint8Array.from([...s].map((ch) => ch.charCodeAt(0) - 32));
const EARTH_RAMP = ids('.,:;-=+*#%');
const STONE_RAMP = ids('.,:;=+#%');

/** Rammed earth outer wall: cobble footing, lifts of rammed earth, blind lower floors, small windows above, the gate. */
function earthWall(H: number, floors: number, gateU: number, rooms: number, circ: number): Material {
  const fh = H / floors, bay = circ / rooms;
  return mat([0.74, 0.54, 0.33], EARTH_RAMP, {
    wash: 0.2, dither: 0.8,
    shade: (f) => {
      // the gate: a dark opening in a granite frame, lit from inside at night
      let du = f.u - gateU; du -= Math.round(du / circ) * circ;
      if (Math.abs(du) < 2.1 && f.v < 4.2) {
        if (Math.abs(du) < 1.5 && f.v < 3.6) {
          f.glyph = f.lights > 0.2 ? GL.hash : GL.colon; f.oR *= 0.15; f.oG *= 0.13; f.oB *= 0.12;
          if (f.lights > 0.2) { const k = f.lights * 0.6; f.oR += k; f.oG += k * 0.55; f.oB += k * 0.2; f.wash = 0.45; }
        } else { f.glyph = Math.abs(du) >= 1.5 ? f.vGlyph : f.uGlyph; f.oR = f.oR * 0.6 + 0.2; f.oG = f.oG * 0.6 + 0.2; f.oB = f.oB * 0.6 + 0.22; }
        return;
      }
      if (f.v < 1.6) { // cobble and stone footing
        f.oR *= 0.62; f.oG *= 0.66; f.oB *= 0.75;
        if (f.cpm > 1.5) f.glyph = ihash(Math.floor(f.u / 0.6), Math.floor(f.v / 0.4), 3) < 0.5 ? GL.o : GL.eq;
        return;
      }
      // at night the earth walls keep a pale moonlit and lamp-spill glow so the rings read in the dark
      if (f.night > 0.05) { const nk = f.night * (0.14 + 0.34 * Math.max(0, 1 - f.v / H)); f.oR += nk; f.oG += nk * 0.74; f.oB += nk * 0.5; f.wash = Math.max(f.wash, 0.3); } // floodlit from the foot at night
      // eave shadow under the 2 m overhang
      if (f.v > H - 1.3) { f.oR *= 0.45; f.oG *= 0.42; f.oB *= 0.42; }
      // rammed lifts: a faint course line every 0.9 m (large enough to see), weathering streaks
      const st = 0.85 + 0.25 * fbm(f.u * 0.25 + f.seed, f.v * 0.1 + f.face * 0.01);
      f.oR *= st; f.oG *= st; f.oB *= st;
      if (f.cpm > 2.2 && fr(f.v / 0.9) < 0.12) f.glyph = f.uGlyph;
      // windows on the upper floors only (one per room), lit one by one as it gets dark
      const fl = Math.floor(f.v / fh);
      if (fl >= floors - 2) {
        const iu = Math.floor(f.u / bay), au = f.u / bay - iu, av = (f.v - fl * fh) / fh;
        if (au > 0.42 && au < 0.58 && av > 0.38 && av < 0.7) {
          if (f.cpm * bay < 2.2) { f.glyph = GL.colon; f.oR *= 0.35; f.oG *= 0.32; f.oB *= 0.32; }
          else { f.glyph = GL.hash; f.oR *= 0.18; f.oG *= 0.16; f.oB *= 0.16; }
          // a wave of light runs round the ring at dusk: each window has its own threshold
          const thr = 0.2 + 0.55 * fr(iu / rooms + 0.13 * fl) * 0.7 + 0.25 * ihash(iu, fl, f.seed);
          if (f.lights > thr && ihash(iu, fl, 91 + f.seed) < 0.7 + 0.25 * f.night) {
            const k = Math.min(1, (f.lights - thr) * 4) * (0.85 + 0.15 * Math.sin((f.tt * 7 * TAU) / f.L + iu));
            f.oR = Math.min(1, f.oR + 1.0 * k); f.oG = Math.min(1, f.oG + 0.62 * k); f.oB = Math.min(1, f.oB + 0.24 * k);
            f.glyph = GL.hash; f.wash = 0.55;
          }
        }
      }
    },
  });
}
/** The courtyard side: timber galleries, a railing line at each floor, room doors that glow at night. */
function gallery(H: number, floors: number, rooms: number, circ: number): Material {
  const fh = H / floors, bay = circ / rooms;
  return mat([0.42, 0.26, 0.15], RAMP.timber, {
    wash: 0.14,
    shade: (f) => {
      const fl = Math.floor(f.v / fh), av = (f.v - fl * fh) / fh;
      const iu = Math.floor(f.u / bay), au = f.u / bay - iu;
      if (av > 0.86 || (fl > 0 && av < 0.1)) { f.glyph = f.cpm > 1.2 ? GL.eq : f.uGlyph; f.oR *= 1.25; f.oG *= 1.2; f.oB *= 1.1; return; }
      if (au < 0.08) { f.glyph = f.vGlyph; return; }
      f.glyph = av < 0.7 && au > 0.3 && au < 0.7 ? GL.colon : GL.dot;
      f.oR *= 0.55; f.oG *= 0.5; f.oB *= 0.5;
      if (f.lights > 0.25 && ihash(iu, fl, 17 + f.seed) < 0.45 && au > 0.3 && au < 0.7 && av < 0.7) {
        const k = f.lights * (0.75 + 0.25 * Math.sin((f.tt * 9 * TAU) / f.L + iu * 1.7));
        f.oR = Math.min(1, 1.0 * k); f.oG = Math.min(1, 0.6 * k); f.oB = Math.min(1, 0.25 * k); f.glyph = GL.hash; f.wash = 0.5;
      }
    },
  });
}

interface TulouSpec { cx: number; cz: number; y0: number; R: number; D: number; H: number; floors: number; rooms: number; shape: 'round' | 'square' | 'oval'; gate: number; seed: number }

/**
 * A tulou on any plan (round, square, oval): the outer earth wall, the ring roof sloping out and in from a ridge
 * over the middle of the rooms, the timber gallery wall round the courtyard, the courtyard floor and an
 * ancestral hall in the middle. All faces wind so the outside faces out and the courtyard side faces in.
 */
function tulou(m: Mesh, o: TulouSpec, tile: Material, floorM: Material, hallMats: { wall: Material; tile: Material }) {
  const n = o.shape === 'square' ? 16 : 40;
  const rho = (a: number) => {
    const s = Math.sin(a), c = Math.cos(a);
    if (o.shape === 'square') return 1 / Math.max(Math.abs(s), Math.abs(c));
    if (o.shape === 'oval') return 1 / Math.sqrt((s / 1.38) ** 2 + (c / 0.86) ** 2);
    return 1;
  };
  const pt = (a: number, off: number, y: number) => {
    const r = rho(a);
    return [o.cx + Math.sin(a) * (o.R * r + off * r), y, o.cz + Math.cos(a) * (o.R * r + off * r)];
  };
  // arc length along the outer wall (for continuous texture: windows, gate)
  const S: number[] = [0];
  for (let k = 0; k < n; k++) { const a = pt((TAU * k) / n, 0, 0), b = pt((TAU * (k + 1)) / n, 0, 0); S.push(S[k] + Math.hypot(b[0] - a[0], b[2] - a[2])); }
  const circ = S[n];
  const gateU = circ - (o.gate / TAU) * circ;
  const wallM = earthWall(o.H, o.floors, gateU, o.rooms, circ);
  const Din = o.D, inner = -Din;
  const galM = gallery(o.H, o.floors, Math.round(o.rooms * 0.8), circ * (o.R - Din) / o.R);
  const y0 = o.y0, yt = y0 + o.H, rise = Din * 0.32;
  for (let k = 0; k < n; k++) {
    const a0 = (TAU * k) / n, a1 = (TAU * (k + 1)) / n;
    const u0 = circ - S[k], u1 = circ - S[k + 1];
    // outer wall (outward)
    m.quad(pt(a1, 0, y0 - 2), pt(a0, 0, y0 - 2), pt(a0, 0, yt), pt(a1, 0, yt), wallM, 0, [u1, -2, u0, -2, u0, o.H]);
    // roof: outer slope from the eave (2 m out) to the ridge, inner slope down to the courtyard eave
    const ridge = -Din * 0.45, slopeO = Math.hypot(2 - ridge, rise), slopeI = Math.hypot(ridge - (inner - 1.2), rise + 0.5);
    m.quad(pt(a1, 2, yt - 0.3), pt(a0, 2, yt - 0.3), pt(a0, ridge, yt + rise), pt(a1, ridge, yt + rise), tile, 0, [u1, 0, u0, 0, u0 * 0.85, slopeO]);
    m.quad(pt(a0, inner - 1.2, yt - 0.8), pt(a1, inner - 1.2, yt - 0.8), pt(a1, ridge, yt + rise), pt(a0, ridge, yt + rise), tile, 0, [u0 * 0.7, 0, u1 * 0.7, 0, u1 * 0.85, slopeI]);
    // the gallery wall facing the courtyard (inward)
    const gu0 = u0 * (o.R - Din) / o.R, gu1 = u1 * (o.R - Din) / o.R;
    m.quad(pt(a0, inner, y0), pt(a1, inner, y0), pt(a1, inner, yt - 0.8), pt(a0, inner, yt - 0.8), galM, 0, [gu0, 0, gu1, 0, gu1, o.H - 0.8]);
    // courtyard floor: a fan
    m.quad([o.cx, y0 + 0.05, o.cz], pt(a1, inner, y0 + 0.05), pt(a0, inner, y0 + 0.05), null, floorM);
  }
  // the ancestral hall in the courtyard, facing the gate
  const ri = (o.R - Din) * 0.32;
  hall(m, { cx: o.cx + Math.sin(o.gate) * ri * 0.3, cz: o.cz + Math.cos(o.gate) * ri * 0.3, y0, yaw: o.gate + Math.PI, bays: 3, bayW: Math.max(2.4, ri * 0.55), depth: ri * 1.1, colH: 3.6, roof: 'hipGable', roofH: 2.6, tile: hallMats.tile, wall: hallMats.wall, upturn: 0.5, doors: 3 });
  return { circ, gateU };
}

class Tulou implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.dawn, fogDensity: 0.0009, fog: [0.3, 0.26, 0.28], key: [1.2, 0.8, 0.55], amb: [0.22, 0.2, 0.26], exposure: 1.3 } },
    { at: 0.1, mood: { ...MOODS.mist, zenith: [0.05, 0.06, 0.08], horizon: [0.15, 0.17, 0.18], fog: [0.24, 0.26, 0.27], fogDensity: 0.0018, key: [1.05, 1.0, 0.88], amb: [0.32, 0.36, 0.36], exposure: 1.2 } },
    { at: 0.24, mood: { ...MOODS.golden, fogDensity: 0.0009, amb: [0.22, 0.2, 0.24], exposure: 1.2 } },
    { at: 0.36, mood: { ...MOODS.sunset, amb: [0.18, 0.15, 0.2], exposure: 1.15 } },
    { at: 0.46, mood: { ...MOODS.dusk, amb: [0.14, 0.13, 0.2], exposure: 1.25 } },
    { at: 0.56, mood: { ...MOODS.night, key: [0.45, 0.5, 0.7], amb: [0.08, 0.09, 0.15], exposure: 1.5 } },
    { at: 0.8, mood: { ...MOODS.blue, exposure: 1.25 } },
  ], L, 110, 230, 38);
  private sky: Sky;
  private hf: Heightfield;
  private mesh = new Mesh();
  private flora = new Flora();
  private lights = new Lights(48);
  private units: TulouSpec[] = [];
  private lanterns: number[][] = [];
  private eye = [0, 0, 0];
  private aimK: number; private dist: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 30, minHFov: 40 });
    this.aimK = byAspect(this.cam.aspect, 0, 1);
    this.dist = byAspect(this.cam.aspect, 104, 125);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 500, scale: 420, cover: 0.42, drift: 1, gain: 0.75 }, { alt: 260, scale: 200, cover: 0.25, drift: 2, gain: 0.5 }], moonSize: 2.4 });
    // ---- the cluster on its terraced shelf (south-facing slope rising to +z); gates face downhill
    const slope = 0.24;
    const U = this.units;
    U.push({ cx: 0, cz: 0, y0: 0, R: 17.5, D: 8, H: 11, floors: 3, rooms: 26, shape: 'square', gate: Math.PI, seed: 1 });
    U.push({ cx: -36, cz: 40, y0: 0, R: 17, D: 8, H: 11, floors: 3, rooms: 26, shape: 'round', gate: Math.PI * 0.95, seed: 2 });
    U.push({ cx: 38, cz: 36, y0: 0, R: 16, D: 7.5, H: 11, floors: 3, rooms: 22, shape: 'round', gate: Math.PI * 1.05, seed: 3 });
    U.push({ cx: -44, cz: -30, y0: 0, R: 15.5, D: 7.5, H: 11, floors: 3, rooms: 22, shape: 'round', gate: Math.PI * 0.9, seed: 4 });
    U.push({ cx: 42, cz: -34, y0: 0, R: 19, D: 7, H: 11, floors: 3, rooms: 32, shape: 'oval', gate: Math.PI * 1.1, seed: 5 });
    // further down the valley: a large four-storey round tulou and a square one
    U.push({ cx: 330, cz: -330, y0: 0, R: 31, D: 11, H: 15, floors: 4, rooms: 72, shape: 'round', gate: Math.PI * 1.2, seed: 6 });
    U.push({ cx: -300, cz: -360, y0: 0, R: 18, D: 8, H: 12, floors: 4, rooms: 28, shape: 'square', gate: Math.PI * 0.8, seed: 7 });
    U.push({ cx: 60, cz: -420, y0: 0, R: 21, D: 9, H: 12, floors: 4, rooms: 36, shape: 'round', gate: Math.PI, seed: 8 });
    // terrain: the slope, a valley floor with a stream to the south, ridges all round
    const hf = new Heightfield(512, 6, -1536, -1536);
    this.hf = hf;
    const valley = (x: number) => -150 - 60 * Math.sin(x / 260);
    const base = (x: number, z: number) => {
      const zv = valley(x);
      const dz = z - zv;
      let h = dz < 0 ? -dz * 0.06 + smooth(250, 900, -dz) * 60 : dz < 260 ? dz * slope : 260 * slope + (dz - 260) * 0.07;
      h += 16 * fbm(x * 0.006 + 2, z * 0.006) - 8;
      const rr = Math.hypot(x, z);
      h += smooth(420, 1000, rr) * (z > 0 ? 1 : 0.6) * (40 + 150 * fbm(x * 0.0025 + 5, z * 0.0025 + 1));
      return h - 0 * x;
    };
    for (const u of U) u.y0 = base(u.cx, u.cz) + 0.5;
    hf.each((x, z) => {
      let h = base(x, z);
      // tea terraces on the slopes near the cluster: quantised into 2.2 m steps with short risers
      const tea = (1 - smooth(260, 420, Math.hypot(x, z))) * (h > valley(x) * 0 - 60 ? 1 : 0);
      if (tea > 0) { const k = h / 3.2, f = k - Math.floor(k); const q = (Math.floor(k) + (f > 0.75 ? (f - 0.75) / 0.25 : 0)) * 3.2; h = h + (q - h) * tea; }
      // a stream bed along the valley floor
      const dv = Math.abs(z - valley(x));
      if (dv < 6) h -= (6 - dv) * 0.5;
      // flat pads under each tulou
      for (const u of U) {
        const d = Math.hypot(x - u.cx, z - u.cz) / (u.R * (u.shape === 'oval' ? 1.4 : u.shape === 'square' ? 1.45 : 1.05) + 8);
        if (d < 1.4) h = h + (u.y0 - 0.5 - h) * (1 - smooth(1, 1.4, d));
      }
      return h;
    });
    const tea = { albedo: [0.2, 0.48, 0.16], ramp: RAMP.foliage, hatch: 0, wash: 0.12 };
    const tea2 = { albedo: [0.2, 0.36, 0.13], ramp: ids('    .,:'), hatch: 0, wash: 0.22 };
    const earth = { ...TERRAIN_MATS.earth, albedo: [0.5, 0.36, 0.22], ramp: STONE_RAMP };
    const water = { albedo: [0.2, 0.3, 0.34], ramp: RAMP.water, hatch: 0, wash: 0.2, gloss: 0.5 };
    hf.paint([{ ...TERRAIN_MATS.forest, ramp: ids('   .,:;"*%&@') }, tea, tea2, earth, water, { ...TERRAIN_MATS.forest, albedo: [0.08, 0.2, 0.12], ramp: ids('     .,:;*%') }, { albedo: [0.26, 0.18, 0.1], ramp: ids('   .,'), hatch: 0, wash: 0.12 }, { albedo: [0.5, 0.48, 0.2], ramp: ids('  .,\':;v'), hatch: 0, wash: 0.16 }],
      (x, z, h, sl) => {
        if (Math.abs(z - valley(x)) < 3) return 4;
        for (const u of U) if (Math.hypot(x - u.cx, z - u.cz) < u.R * (u.shape === 'oval' ? 1.4 : u.shape === 'square' ? 1.42 : 1.05) + 3) return ihash(Math.floor(x / 3), Math.floor(z / 3), 5) < 0.55 ? 3 : 6;
        const rr = Math.hypot(x, z);
        if (rr < 230 + 60 * fbm(x * 0.01, z * 0.01) && z > valley(x) + 20) return sl > 0.25 ? 6 : (Math.floor(h / 3.2) & 1 ? 1 : 2); // tea rows on the treads, earth risers
        if (Math.abs(z - valley(x)) < 45 && sl < 0.15) return ihash(Math.floor(x / 26), Math.floor(z / 12), 4) < 0.5 ? 2 : 7; // valley fields
        if (sl > 0.5) return ihash(Math.floor(x / 3), Math.floor(z / 3), 5) < 0.55 ? 3 : 6;
        return ihash(Math.floor(x / 50), Math.floor(z / 50)) < 0.45 ? 5 : 0;
      }, 0.2);
    // ---- meshes
    const M = this.mesh;
    M.tag = 4; M.loop = L; M.shimmer = 15; M.wave = [0.22, 4, 120, L];
    const tile = { ...glazedTile([0.54, 0.46, 0.39], 0.62), gloss: 0.2, wash: 0.23, emit: [0.07, 0.049, 0.033] };
    const floorM = mat([0.42, 0.36, 0.3], STONE_RAMP, { wash: 0.1, shade: (f) => { if (f.cpm > 1.5 && fr(f.u / 1.2) < 0.1) f.glyph = f.uGlyph; } });
    const hallMats = { wall: mat([0.5, 0.36, 0.24], RAMP.timber, { wash: 0.12, shade: (f) => { if (f.lights > 0.3) { const k = f.lights * 0.5; f.oR += k; f.oG += k * 0.55; f.oB += k * 0.2; f.glyph = GL.colon; f.wash = 0.4; } } }), tile };
    for (const u of U) {
      const firstFace = M.nFaces;
      tulou(M, u, tile, floorM, hallMats);
      if (u.shape !== 'square' && u.seed <= 5) M.tagFacesFrom(firstFace, 10);
      // lanterns: a pair at the gate, a few hung along the inner gallery
      const gx = u.cx + Math.sin(u.gate) * (u.R * (u.shape === 'oval' ? 0.86 : 1) + 0.8), gz = u.cz + Math.cos(u.gate) * (u.R * (u.shape === 'oval' ? 0.86 : 1) + 0.8);
      const tx = Math.cos(u.gate), tz = -Math.sin(u.gate);
      this.lanterns.push([gx + tx * 2.6, u.y0 + 3.9, gz + tz * 2.6], [gx - tx * 2.6, u.y0 + 3.9, gz - tz * 2.6]);
      for (let k = 0; k < 4; k++) {
        const a = u.gate + Math.PI + (k - 1.5) * 0.7, r = (u.R - u.D) * (u.shape === 'oval' ? 0.95 : 1) - 0.8;
        this.lanterns.push([u.cx + Math.sin(a) * r, u.y0 + u.H * 0.62, u.cz + Math.cos(a) * r]);
      }
    }
    // ---- plants: bamboo groves and broadleaf trees round the cluster, pines on the ridges
    const r = rng(o.seed * 29 + 5);
    for (let k = 0; k < 140; k++) {
      const a = r() * TAU, rr = 70 + r() * 420;
      const x = Math.sin(a) * rr, z = Math.cos(a) * rr;
      if (U.some((u) => Math.hypot(x - u.cx, z - u.cz) < u.R * 1.5 + 8)) continue;
      const h = hf.height(x, z);
      const kind = rr > 330 ? 'pine' : r() < 0.55 ? 'bamboo' : 'broadleaf';
      this.flora.add(kind, x, h, z, kind === 'bamboo' ? 9 + r() * 5 : 8 + r() * 7, 0, k);
    }
    this.flora.colors = { leaf: [0.18, 0.42, 0.18], leaf2: [0.4, 0.58, 0.24], trunk: [0.3, 0.22, 0.14], flower: [1, 0.6, 0.6] };
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    // a slow orbit over the uphill side (where the viewing terrace is): the camera swings round the cluster and
    // back on an outer, higher arc and an inner, lower one (a closed ellipse in angle and distance, never resting),
    // always looking down across the cluster to the valley and the far ridges
    const th = (TAU * tt) / L;
    const a = 0.41 * Math.sin(th);
    const rad = this.dist + 12 * Math.cos(th);
    const ex = Math.sin(a) * rad, ez = 6 + Math.cos(a) * rad;
    const ground = this.hf.height(ex, ez);
    const Y0 = this.units[0].y0;
    const ey = Math.max(ground + 24, Y0 + 78 + 8 * Math.cos(th) + 5 * Math.sin(2 * th + 0.6));
    this.eye[0] = ex; this.eye[1] = ey; this.eye[2] = ez;
    // aim a little beyond the cluster so the valley, the far ridges and the sky show above it
    const beyond = 2 + 10 * this.aimK;
    const tx = -Math.sin(a) * beyond + 20 * sway(tt, L, 2, 3, 0.3), tz = 4 - Math.cos(a) * beyond + 16 * sway(tt, L, 3, 5, 1.1);
    cam.lookAt(ex, ey, ez, tx, Y0 + 5 + 4 * sway(tt, L, 3, 5, 2), tz);
    const night = s.lights;
    this.lights.clear();
    for (let k = 0; k < this.lanterns.length; k++) {
      const q = this.lanterns[k];
      lantern(cv, cam, s, k % 6 < 2 ? this.lights : null, q[0], q[1], q[2], 0.7, night, [1, 0.22, 0.1], 0.06 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k), k);
    }
    // a warm glow from each courtyard at night
    for (const u of this.units) this.lights.add(u.cx, u.y0 + 4, u.cz, 0.9 * night, 0.5 * night, 0.2 * night, u.R * 0.9);
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 900, 1);
    drawTerrain(cv, cam, this.hf, s, { gain: 1 - 0.5 * s.night, far: 1500, grow: 0.014, wave: [0.35, 9, 150, L], tt });
    const fogO = { density: 1.3, mist: 0.7, mistLo: -4, mistHi: 26, mistScale: 110, mistDrift: 1, height: 260, base: 0, thin: 0.8, drop: 0.45 };
    this.sky.draw(cv, cam, s, tt);
    // cooking smoke from the courtyards in the morning and the evening
    const cook = clamp01(1 - Math.abs(tt / L - 0.1) * 6) + clamp01(1 - Math.abs(tt / L - 0.42) * 5) + 0.15;
    for (let k = 0; k < this.units.length; k++) {
      const u = this.units[k], c = 0.45 * cook;
      smoke(cv, cam, tt, L, u.cx + 3, u.y0 + 3, u.cz - 2, 30 + 6 * (k % 3), [0.7 * c + 0.08, 0.7 * c + 0.08, 0.72 * c + 0.1], 10, k + 3);
    }
    // a flock wheeling over the valley
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.5, 0.52, 0.6] : [0.06, 0.06, 0.07];
    flock(cv, cam, tt, L, this.cam.cyl ? 14 : 9, 120 * Math.sin(fa), 70 + 14 * Math.sin(fa * 1.5), -120 + 80 * Math.cos(fa), 22, bc, 9);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.25 + 0.06, s.rim[1] * 0.22 + 0.05, s.rim[2] * 0.2 + 0.04], 1, 1.12, 4, [6]);
    cv.shiftGrain(cam, tt, L, (1 << 4) | (1 << 10));
  }
}

export const scene = { id: 'china-fujian-tulou', name: 'Fujian Tulou', create: (o: SceneOptions) => new Tulou(o) } satisfies SceneDef;
