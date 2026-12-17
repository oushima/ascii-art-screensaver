// Original scene for this project (not derived from any other work).
//
// Hong Kong for the two Hong Kong place scenes (Victoria Harbour from Tsim Sha Tsui, and the view down from
// Victoria Peak): one shared model of the harbour, the island's mountains, the city and its landmark towers,
// so both scenes show the same place from two sides. Built once in create(); everything is in metres with
// x east, y up, z north, origin at the Tsim Sha Tsui clock tower (22.2936 N, 114.1694 E); positions come from
// the landmarks' published coordinates (1 degree of latitude = 110.9 km, of longitude here = 102.9 km).
// Facts used (fetched: Wikipedia "Bank of China Tower" for 367 m / roof 315 m / 72 floors, "Peak Tram" for the line;
// the other heights, plans and night lighting are recalled from CTBUH figures and photographs, not fetched):
// - Two IFC 412 m (88 floors), square plan with notched corners, stepped taper near the top, a crown of fins.
// - Bank of China Tower 367 m with its twin masts (roof 315 m): a square (about 52 m, recalled) split on its
//   diagonals into four triangular shafts that stop at four heights under sloped glass tops (recalled); the facade's
//   big X braces are outlined in white light at night.
// - Central Plaza 374 m: a triangular plan with cut corners, gold glass, a lit pyramid crown that changes
//   colour through the night and a mast; The Center 346 m: lit with horizontal neon bands that run through the
//   colours; Cheung Kong Center 283 m: a plain glass box whose light grid plays patterns; Hopewell Centre 216 m
//   round; the Convention Centre's curved wing roof on the Wan Chai waterfront; ICC 484 m in West Kowloon with
//   a facade light show.
// - The island's ridge: Victoria Peak 552 m, High West 494, Mount Gough 479, Mount Kellett 501, Mount Cameron
//   439, Mount Nicholson 430, Jardine's Lookout 433, Mount Butler 436, Mount Parker 532; the Peak Tower stands
//   at Victoria Gap (396 m) with its crescent roof; the Peak Tram climbs 1,364 m from Garden Road (27 m) at up
//   to 27 degrees, single track with a passing loop, green cars (sixth generation, 2022).
// - The harbour is 0.8-1.2 km wide between Tsim Sha Tsui and Central / Wan Chai; Star Ferries (green and white,
//   double-ended) cross from Tsim Sha Tsui to Central and Wan Chai.
import { GL, RAMP } from '../kit/canvas.js';
import type { Canvas } from '../kit/canvas.js';
import type { Camera } from '../kit/camera.js';
import { Frag, Material, Mesh, cylinder, extrude, ledShow, mat, windowGrid } from '../kit/mesh.js';
import { curtainWall, metal } from '../kit/arch.js';
import { Heightfield, TERRAIN_MATS } from '../kit/terrain.js';
import { TAU, clamp01, fbm, fract, ihash, rng, smooth } from '../kit/core.js';

// ---- landmarks (x east, z north, metres from the clock tower) --------------------------------------------
export const SITES = {
  ifc2: [-1070, -954], ifc1: [-1175, -850], boc: [-825, -1606], ckc: [-977, -1540], center: [-1543, -987],
  cplaza: [432, -1486], hopewell: [226, -2096], hkcec: [430, -1080], icc: [-947, 1076],
  peakTower: [-2027, -2474], peak: [-2459, -1963], tramLow: [-1070, -1690],
  ferryTST: [-170, -110], ferryCentral: [-880, -790], ferryWanChai: [560, -1110],
};

const lerpPts = (pts: number[][], x: number) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const a = pts[i - 1], b = pts[i]; return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); }
  return pts[pts.length - 1][1];
};
// north shore of Hong Kong Island (land is south of it)
const ISLAND_SHORE = [[-6000, -1700], [-4400, -1250], [-3000, -860], [-2000, -770], [-700, -760], [-480, -1010], [-200, -1110], [250, -1080], [430, -990], [620, -1120], [1300, -1160], [1900, -1100], [2600, -1010], [3300, -900], [4300, -1060], [6500, -1400]];
// south shore of Kowloon (land is north of it): West Kowloon, Canton Road, Ocean Terminal, the promenade, Hung Hom
const KOWLOON_SHORE = [[-6000, 1900], [-2500, 1150], [-1600, 700], [-700, 560], [-540, 150], [-500, -320], [-400, -330], [-350, -25], [1000, -35], [1500, 300], [1900, 850], [2700, 1300], [4300, 1500], [6500, 2100]];
export const islandShore = (x: number) => lerpPts(ISLAND_SHORE, x);
export const kowloonShore = (x: number) => lerpPts(KOWLOON_SHORE, x);
export const ISLAND_SOUTH = -5300;

// summits: x, z, height, radius of the massif
const PEAKS = [
  [-2459, -1963, 552, 1250], [-3426, -2585, 494, 1100], [-4470, -1840, 269, 800], [-1410, -2780, 479, 1000], [-1688, -3527, 501, 1100],
  [-300, -3100, 380, 1100], [1266, -3571, 439, 1100], [1893, -3904, 430, 1000], [3170, -3072, 433, 1100], [3800, -3400, 436, 1000], [5170, -2840, 532, 1200], [6000, -2200, 300, 1000],
  // Kowloon's hills to the north (Beacon Hill, Lion Rock, Tate's Cairn, Kowloon Peak)
  [-300, 6400, 457, 1400], [1800, 6480, 495, 1300], [3700, 6900, 577, 1500], [5000, 6000, 602, 1500], [-2400, 6200, 380, 1500],
];

/** Terrain height at x, z (sea floor at -12). */
export function hkHeight(x: number, z: number): number {
  const si = islandShore(x), sk = kowloonShore(x);
  if (z < si && z > ISLAND_SOUTH + 300 * Math.sin(x / 900)) {
    const inland = si - z;
    let m = 0;
    for (let k = 0; k < 12; k++) {
      const p = PEAKS[k];
      const r = Math.hypot(x - p[0], z - p[1]) / (p[3] * 0.78);
      const v = p[2] * Math.exp(-Math.pow(r, 2.1));
      m = m > v ? m + (v * v) / (m + v) * 0.25 : v + (m * m) / (m + v + 1e-9) * 0.25;
    }
    // ridges and ravines (nullahs) on the slopes
    m *= 0.86 + 0.28 * fbm(x / 520, z / 520);
    // the reclaimed strip along the shore is flat; the slope starts a few hundred metres inland
    const flat = smooth(300, 1150, inland);
    const south = smooth(0, 500, z - ISLAND_SOUTH);
    return 3 + m * flat * south + inland * 0.01;
  }
  if (z > sk) {
    const inland = z - sk;
    let m = 0;
    for (let k = 12; k < PEAKS.length; k++) {
      const p = PEAKS[k];
      const r = Math.hypot(x - p[0], z - p[1]) / p[3];
      m = Math.max(m, p[2] * Math.exp(-Math.pow(r, 1.8)));
    }
    return 4 + Math.min(1, inland / 200) * 4 + m * (0.85 + 0.3 * fbm(x / 600, z / 600)) * smooth(1500, 4000, inland);
  }
  return -12;
}

/** Which side a land point is on: 1 island, 2 Kowloon, 0 water. */
export const sideOf = (x: number, z: number) => (z < islandShore(x) && z > ISLAND_SOUTH ? 1 : z > kowloonShore(x) ? 2 : 0);

/** The terrain field (12.8 km square, 25 m texels) with forest, rock and city ground. */
let cachedTerrain: Heightfield | null = null;
export function hkTerrain(): Heightfield {
  // built on the first create() and shared by both Hong Kong scenes (and by re-creates after a resize): it is
  // static, read-only and a pure function of nothing, so sharing it cannot leak state between frames
  if (cachedTerrain) return cachedTerrain;
  const hf = new Heightfield(512, 25, -6400, -6000);
  cachedTerrain = hf;
  hf.each((x, z) => hkHeight(x, z));
  hf.paint([
    { ...TERRAIN_MATS.forest, albedo: [0.1, 0.2, 0.13] },
    { ...TERRAIN_MATS.rock, albedo: [0.3, 0.3, 0.3] },
    { ...TERRAIN_MATS.earth, albedo: [0.1, 0.1, 0.11], ramp: RAMP.stone, hatch: 0 },
  ], (x, z, h, slope) => (h < 30 || (h < 160 && sideOf(x, z) === 2) ? 2 : slope > 0.55 && ihash(Math.floor(x / 60), Math.floor(z / 60)) < 0.5 ? 1 : 0), 0.3);
  return hf;
}

// ---- materials ---------------------------------------------------------------------------------------------
const lit = (f: Frag, R: number, G: number, B: number, k: number, g: number) => {
  f.oR = Math.min(1, f.oR * 0.4 + R * k); f.oG = Math.min(1, f.oG * 0.4 + G * k); f.oB = Math.min(1, f.oB * 0.4 + B * k);
  f.glyph = g; f.wash = Math.max(f.wash, 0.35 * k);
};
/** Emissive line light following the face's v axis (corner lights, edge neon). */
function edgeLight(albedo: number[], col: number[], k = 1): Material {
  return mat(albedo, RAMP.metal, { emit: [col[0] * 0.08, col[1] * 0.08, col[2] * 0.08], shade: (f) => {
    const on = Math.max(0.15, f.lights) * k;
    // the strip's letter turns over segment by segment (9 times a loop, staggered): no lit cell holds for long
    const seg = Math.floor(f.v / 6), e = (Math.floor((f.tt * 9) / f.L + ihash(seg, f.face, 5) * 9) + seg) % 3;
    lit(f, col[0], col[1], col[2], on * (e === 1 ? 0.8 : 1), e === 0 ? f.vGlyph : e === 1 ? GL.bang : GL.colon);
  } });
}

/** Generic building materials: offices (warm or cool light), residential slabs (small warm windows). */
export function cityMats(): Material[] {
  const resi = (al: number[], col: number[]) => mat(al, RAMP.plaster, {
    wash: 0.06,
    shade: (f) => {
      if (windowGrid(f, 3.4, 2.9, 0.62, col, 0.35)) return;
      if (f.cpm * 2.9 > 1.4 && fract(f.v / 2.9) < 0.18) f.glyph = f.uGlyph;
    },
  });
  return [
    curtainWall([0.15, 0.18, 0.22], 4, 3, 0.5, [0.98, 0.9, 0.72]),
    curtainWall([0.16, 0.19, 0.24], 4, 3.2, 0.45, [0.78, 0.88, 1]),
    curtainWall([0.18, 0.17, 0.16], 3.8, 3, 0.55, [1, 0.82, 0.55]),
    resi([0.32, 0.3, 0.28], [1, 0.84, 0.58]),
    resi([0.28, 0.29, 0.31], [0.9, 0.92, 1]),
    resi([0.3, 0.28, 0.26], [1, 0.78, 0.5]),
  ];
}

export interface CityLot { x: number; z: number; y: number; w: number; d: number; h: number; yaw: number; m: number }

/**
 * Lots for the ordinary towers: Central, Admiralty, Wan Chai, Causeway Bay and the Mid-Levels on the island
 * (towers climb the slopes up to about 260 m), and Kowloon behind the promenade. `fn` filters lots.
 */
export function cityLots(seed: number, island: boolean, kowloon: boolean, fn: (x: number, z: number) => boolean = () => true): CityLot[] {
  const r = rng(seed * 31 + 7);
  const out: CityLot[] = [];
  const keep: number[][] = Object.values(SITES).filter((_, k) => k < 9);
  const step = 46;
  for (let gx = -4600; gx <= 5200; gx += step) for (let gz = -3200; gz <= 4200; gz += step) {
    const x = gx + (r() - 0.5) * step * 0.7, z = gz + (r() - 0.5) * step * 0.7;
    const side = sideOf(x, z);
    if (side === 0 || (side === 1 && !island) || (side === 2 && !kowloon)) { r(); r(); r(); r(); continue; }
    const y = hkHeight(x, z);
    const pick = r(), a = r(), b = r(), c = r();
    if (!fn(x, z)) continue;
    let p = 0, h = 0, w = 0;
    if (side === 1) {
      const inland = islandShore(x) - z;
      if (y > 210) continue;
      // density: the shore strip from Sheung Wan to North Point is packed, the slopes thin out with height
      const core = smooth(-4300, -3600, x) * (1 - smooth(4600, 5200, x));
      p = core * (inland < 900 ? 0.36 : 0.3) * (1 - smooth(110, 210, y));
      if (x > -2300 && x < 700 && inland < 900) { h = 50 + 120 * Math.pow(a, 2.2); w = 28 + 20 * b; } // Central to Wan Chai offices
      else if (inland < 700) { h = 35 + 80 * Math.pow(a, 1.8); w = 24 + 16 * b; }
      else { h = 40 + 60 * a; w = 20 + 10 * b; } // Mid-Levels residential towers: tall and thin on the slope
    } else {
      const inland = z - kowloonShore(x);
      if (y > 120 || inland > 4200) continue;
      p = 0.5 * (1 - smooth(2600, 4200, inland)) * smooth(-2600, -1800, x) * (1 - smooth(3800, 4600, x));
      h = 30 + 70 * Math.pow(a, 1.8) + (inland < 600 ? 50 * a : 0); w = 22 + 18 * b;
    }
    if (pick > p) continue;
    if (keep.some((q) => Math.hypot(q[0] - x, q[1] - z) < 75)) continue;
    // in front of (north of) a landmark, within its width as seen from the harbour, keep the towers low
    for (const q of keep) if (Math.abs(q[0] - x) < 110 && z > q[1] && z - q[1] < 700) h = Math.min(h, 40 + (z - q[1]) * 0.05);
    const m = side === 1 && islandShore(x) - z < 900 ? Math.floor(c * 3) : 3 + Math.floor(c * 3);
    out.push({ x, z, y: y - 4, w, d: w * (0.7 + 0.5 * c), h, yaw: (b - 0.5) * 0.5 + (x > 1000 ? 0.25 : 0), m: side === 2 ? (c < 0.4 ? Math.floor(c * 7.5) : 3 + Math.floor(c * 3) % 3) : m });
  }
  return out;
}

/** Put the lots into a mesh as boxes (with a darker roof). */
export function addLots(M: Mesh, lots: CityLot[], mats: Material[]) {
  const roof = mat([0.12, 0.12, 0.13], RAMP.stone, { wash: 0.04 });
  for (const q of lots) M.box(q.x, q.y, q.z, q.w, q.h + 4, q.d, mats[q.m], q.yaw, roof);
}

// ---- landmark towers -------------------------------------------------------------------------------------------
/** Add the landmark towers to M; returns roof points for beacons and lasers [x, y, z]. */
export function landmarks(M: Mesh, L: number, withKowloon: boolean): { tops: number[][]; lasers: number[][] } {
  const tops: number[][] = [], lasers: number[][] = [];
  const ground = (s: number[]) => hkHeight(s[0], s[1]) - 2;
  // ---- Two IFC: square with notched corners, stepped taper, crown of fins
  {
    const [x, z] = SITES.ifc2, y0 = ground(SITES.ifc2);
    const glass = ledShow({ ...curtainWall([0.24, 0.29, 0.36], 4.4, 3, 0.45, [0.85, 0.92, 1]), emit: [0.03, 0.04, 0.06] }, [[0.6, 0.75, 1], [0.85, 0.92, 1]], 412, 2, 2, L, 0.25);
    const corner = edgeLight([0.6, 0.65, 0.7], [0.85, 0.92, 1], 0.8);
    const h = 28.5, n = 8;
    const PL = [[-(h - n), h], [h - n, h], [h, h - n], [h, -(h - n)], [h - n, -h], [-(h - n), -h], [-h, -(h - n)], [-h, h - n]];
    const plan = (k: number, out: number[]) => { out[0] = PL[k][0]; out[1] = PL[k][1]; };
    const tiers = [[0, 300, 1], [300, 334, 0.92], [334, 362, 0.84], [362, 386, 0.76]];
    for (const [a, b, sc] of tiers) extrude(M, x, z, 8, plan, [y0 + a, y0 + b], () => sc, () => 0.06, (_y, k) => (k & 1 ? glass : corner));
    // the crown: fins standing above the roof, their tops cut on a slope (the "claw")
    const fins: Material = { ...edgeLight([0.6, 0.66, 0.74], [0.8, 0.9, 1], 1.2), twoSided: true, shade: (f) => {
      const top = 22 * (0.55 + 0.45 * Math.abs(Math.sin(f.u / 11)));
      if (f.v > top || fract(f.u / 3.2) > 0.55) { f.discard = true; return; }
      lit(f, 0.8, 0.9, 1, Math.max(0.2, f.lights) * 1.1, f.vGlyph);
    } };
    extrude(M, x, z, 8, plan, [y0 + 386, y0 + 412], () => 0.72, () => 0.06, fins);
    tops.push([x, y0 + 412, z]); lasers.push([x, y0 + 400, z]);
  }
  // ---- One IFC (210 m), Exchange Square, Jardine House, HSBC: plain towers by the piers
  {
    const m1 = curtainWall([0.26, 0.3, 0.34], 4, 3, 0.5, [0.85, 0.9, 1]);
    for (const [x, z, w, h] of [[-1175, -850, 46, 210], [-1290, -905, 40, 188], [-1350, -960, 40, 188], [-1180, -1060, 42, 178], [-1110, -1350, 44, 178], [-700, -1250, 40, 186], [-600, -1360, 36, 172], [-540, -1330, 36, 172]]) M.box(x, ground([x, z]), z, w, h, w, m1, 0.1, mat([0.15, 0.16, 0.18], RAMP.stone));
  }
  // ---- Bank of China Tower: four triangular shafts with sloped tops, X braces lit white
  {
    const [x, z] = SITES.boc, y0 = ground(SITES.boc);
    const W = 52, hw = W / 2, yaw = 0.26;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (px: number, py: number, pz: number) => [x + px * c + pz * s, y0 + py, z - px * s + pz * c];
    const brace: Material = mat([0.22, 0.27, 0.33], RAMP.glass, {
      gloss: 0.9, wash: 0.12, emit: [0.03, 0.04, 0.06],
      shade: (f) => {
        const th = Math.max(0.9, 0.55 / f.cpm);
        const M2 = 52;
        const a = (f.u - f.v) / M2, b = (f.u + f.v) / M2;
        const da = Math.abs(fract(a + 0.5) - 0.5) * M2, db = Math.abs(fract(b + 0.5) - 0.5) * M2;
        const dh = Math.abs(fract(f.v / M2 + 0.5) - 0.5) * M2;
        const k = 0.35 + 0.75 * f.lights;
        if (da < th) lit(f, 0.92, 0.96, 1, k, GL.slash);
        else if (db < th) lit(f, 0.92, 0.96, 1, k, GL.back);
        else if (dh < th * 0.8) lit(f, 0.85, 0.9, 1, k * 0.8, f.uGlyph);
        else if (windowGrid(f, 3, 4, 0.35, [0.8, 0.88, 1], 0.25)) return;
        else if (f.cpm * 4 > 1.5 && fract(f.v / 4) < 0.15) f.glyph = f.uGlyph;
      },
    });
    const topM: Material = { ...brace, shade: (f) => { const k = 0.25 + 0.6 * f.lights; if (fract(f.v / 9) < 0.25) lit(f, 0.85, 0.92, 1, k, f.uGlyph); } };
    // quadrant corners (centre, then the two outer corners counter-clockwise seen from above) and heights
    const quads: [number[], number[], number][] = [[[-hw, -hw], [hw, -hw], 190], [[hw, -hw], [hw, hw], 255], [[hw, hw], [-hw, hw], 315], [[-hw, hw], [-hw, -hw], 110]];
    for (const [A, B, H] of quads) {
      const sl = 22;
      const a0 = P(A[0], 0, A[1]), b0 = P(B[0], 0, B[1]), c0 = P(0, 0, 0);
      const aT = P(A[0], H - sl, A[1]), bT = P(B[0], H - sl, B[1]), cT = P(0, H, 0);
      M.quad(a0, b0, bT, aT, brace); // the outer face
      M.quad(b0, c0, cT, bT, brace); // the diagonal faces (show where the next shaft is lower)
      M.quad(c0, a0, aT, cT, brace);
      M.quad(aT, bT, cT, null, topM); // the sloped glass top
    }
    // the twin masts
    const mast = metal([0.75, 0.75, 0.78]);
    for (const dx of [-5, 5]) { const p = P(dx * 0.7, 315, dx * 0.7); cylinder(M, p[0], p[2], y0 + 300, y0 + 367, 1.4, 0.4, 5, mast); }
    tops.push(P(-3.5, 367, -3.5), P(3.5, 367, 3.5)); lasers.push(P(0, 318, 0));
  }
  // ---- Cheung Kong Center: a plain glass box with a light grid that plays patterns
  {
    const [x, z] = SITES.ckc, y0 = ground(SITES.ckc);
    const grid = ledShow({ ...curtainWall([0.18, 0.2, 0.24], 4, 3, 0.25, [0.9, 0.95, 1]), shade: (f) => {
      if (f.cpm * 3 > 1.6 && fract(f.u / 3) > 0.2 && fract(f.v / 4) > 0.3 && f.lights > 0.1) {
        const k = f.lights * (0.35 + 0.35 * Math.sin(TAU * (f.v / 60 - (3 * f.tt) / f.L) + f.u / 20));
        if (k > 0.2) lit(f, 0.8, 0.9, 1, k, GL.colon);
      } else if (fract(f.v / 4) < 0.15) f.glyph = f.uGlyph;
    } }, [[0.6, 0.85, 1], [0.9, 0.95, 1]], 283, 1, 3, L, 0.45);
    M.box(x, y0, z, 50, 283, 50, grid, 0.26, mat([0.1, 0.1, 0.12], RAMP.stone));
    tops.push([x, y0 + 285, z]); lasers.push([x, y0 + 283, z]);
  }
  // ---- The Center: horizontal neon bands running through the colours
  {
    const [x, z] = SITES.center, y0 = ground(SITES.center);
    const pal = [[1, 0.2, 0.3], [1, 0.6, 0.1], [1, 0.95, 0.3], [0.2, 1, 0.4], [0.2, 0.7, 1], [0.6, 0.3, 1]];
    const bands: Material = mat([0.16, 0.16, 0.18], RAMP.glass, { gloss: 0.6, emit: [0.02, 0.02, 0.03], shade: (f) => {
      const fl = f.v / 4.4;
      if (fract(fl) < (f.cpm * 4.4 > 2 ? 0.3 : 0.5) && (Math.floor(fl) & 1) === 0) {
        const n = pal.length;
        const ci = Math.floor(f.v / 50 + (n * 4 * f.tt) / f.L + 1000 * n) % n;
        const cc = pal[ci];
        lit(f, cc[0], cc[1], cc[2], 0.3 + 0.75 * f.lights, f.uGlyph);
      } else if (windowGrid(f, 3, 4.4, 0.3, [1, 0.9, 0.7], 0.3)) return;
    } });
    const plan = (k: number, out: number[]) => { const a = (TAU * k) / 8 + TAU / 16; const r = 30; out[0] = Math.sin(a) * r; out[1] = Math.cos(a) * r; };
    extrude(M, x, z, 8, plan, [y0, y0 + 292], () => 1, () => 0, bands);
    cylinder(M, x, z, y0 + 292, y0 + 318, 22, 6, 8, edgeLight([0.4, 0.4, 0.45], [1, 0.8, 0.9], 0.8));
    cylinder(M, x, z, y0 + 318, y0 + 346, 2, 0.4, 5, metal());
    tops.push([x, y0 + 346, z]); lasers.push([x, y0 + 300, z]);
  }
  // ---- Central Plaza: triangle with cut corners, gold glass, a lit pyramid crown and mast
  {
    const [x, z] = SITES.cplaza, y0 = ground(SITES.cplaza);
    const gold = curtainWall([0.42, 0.34, 0.2], 3.6, 3, 0.55, [1, 0.85, 0.5]);
    const edge = edgeLight([0.5, 0.4, 0.2], [1, 0.8, 0.4], 1);
    const plan = (k: number, out: number[]) => {
      const corner = Math.floor(k / 2), a = (TAU * corner) / 3 + (k & 1 ? 0.17 : -0.17) + 0.4;
      const r = 44;
      out[0] = Math.sin(a) * r; out[1] = Math.cos(a) * r;
    };
    extrude(M, x, z, 6, plan, [y0, y0 + 296], () => 1, () => 0, (_y, k) => (k & 1 ? edge : gold));
    const crown = ledShow(mat([0.5, 0.42, 0.25], RAMP.glass, { emit: [0.12, 0.08, 0.03] }), [[1, 0.25, 0.2], [1, 0.75, 0.2], [0.3, 0.6, 1], [0.7, 0.3, 1]], 60, 1, 1, L, 1.1);
    extrude(M, x, z, 6, plan, [y0 + 296, y0 + 306, y0 + 306.01, y0 + 318, y0 + 318.01, y0 + 334], (y) => (y < y0 + 306 ? 0.86 : y < y0 + 318 ? 0.6 : 0.6 - (y - y0 - 318) * 0.032), () => 0, crown);
    cylinder(M, x, z, y0 + 334, y0 + 374, 1.6, 0.4, 5, metal([0.8, 0.75, 0.6]));
    tops.push([x, y0 + 374, z]); lasers.push([x, y0 + 320, z]);
  }
  // ---- Hopewell Centre: a round tower with its ring at the top
  {
    const [x, z] = SITES.hopewell, y0 = ground(SITES.hopewell);
    cylinder(M, x, z, y0, y0 + 216, 23, 23, 12, curtainWall([0.25, 0.25, 0.27], 3.4, 3, 0.5, [1, 0.86, 0.6]));
    cylinder(M, x, z, y0 + 205, y0 + 216, 24, 24, 12, edgeLight([0.4, 0.4, 0.4], [0.6, 0.9, 1], 0.7));
  }
  // ---- Convention Centre: the curved wing roof over the Wan Chai waterfront
  {
    const [x, z] = SITES.hkcec, y0 = 3;
    const roof: Material = mat([0.55, 0.58, 0.62], RAMP.metal, { gloss: 0.7, wash: 0.15, shade: (f) => { if (fract(f.u / 6) < 0.2) f.glyph = f.vGlyph; f.oR += 0.25 * f.lights; f.oG += 0.28 * f.lights; f.oB += 0.35 * f.lights; } });
    const glass = curtainWall([0.2, 0.24, 0.3], 5, 3, 0.75, [1, 0.88, 0.65]);
    M.box(x, y0, z - 30, 150, 22, 70, glass, 0, null);
    // three wings, each a vault that sweeps down towards the water (built as strips)
    for (const [cx, span, rise] of [[-48, 52, 16], [0, 56, 22], [48, 52, 16]]) {
      const n = 6;
      for (let i = 0; i < n; i++) {
        const a0 = Math.PI * (i / n), a1 = Math.PI * ((i + 1) / n);
        const X0 = x + cx - Math.cos(a0) * span / 2, X1 = x + cx - Math.cos(a1) * span / 2;
        const Y0 = y0 + 22 + Math.sin(a0) * rise, Y1 = y0 + 22 + Math.sin(a1) * rise;
        // the front edge reaches out over the water lower than the back
        M.quad([X0, Y0 - 8, z + 12], [X1, Y1 - 8, z + 12], [X1, Y1, z - 60], [X0, Y0, z - 60], roof);
      }
    }
  }
  if (withKowloon) {
    // ---- ICC: a tall square tower with concave corners, a slanted top, the facade light show
    const [x, z] = SITES.icc, y0 = ground(SITES.icc);
    const show = ledShow({ ...curtainWall([0.2, 0.24, 0.3], 4.4, 3, 0.4, [0.8, 0.9, 1]), emit: [0.04, 0.05, 0.08] }, [[0.3, 0.7, 1], [0.9, 0.4, 1], [0.4, 1, 0.8]], 484, 3, 3, L, 0.9);
    const plan = (k: number, out: number[]) => { const a = (TAU * k) / 12; const r = 36 * (1 - 0.1 * Math.cos(4 * a)); out[0] = Math.sin(a + TAU / 8) * r; out[1] = Math.cos(a + TAU / 8) * r; };
    const ys: number[] = []; for (let k = 0; k <= 10; k++) ys.push(y0 + (k / 10) * 470);
    extrude(M, x, z, 12, plan, ys, (y) => 1.12 - 0.12 * smooth(y0, y0 + 80, y) - 0.06 * smooth(y0 + 380, y0 + 470, y), () => 0, show);
    tops.push([x, y0 + 484, z]); lasers.push([x, y0 + 470, z]);
  }
  return { tops, lasers };
}

/** The Peak Tower at Victoria Gap: a block on piers under a crescent ("wok") roof whose ends sweep up. */
export function peakTower(M: Mesh) {
  const [x, z] = SITES.peakTower, y0 = hkHeight(x, z) - 1;
  const yaw = 0.6; // the long axis runs about north-west to south-east along the gap
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (u: number, y: number, w: number) => [x + u * c + w * s, y, z - u * s + w * c];
  const body = mat([0.6, 0.58, 0.55], RAMP.plaster, { wash: 0.1, shade: (f) => { if (windowGrid(f, 2.5, 3.2, 0.8, [1, 0.88, 0.62], 0.3)) return; if (fract(f.v / 3.2) < 0.15) f.glyph = f.uGlyph; } });
  M.box(x, y0, z, 44, 14, 26, body, -yaw);
  M.box(x, y0 + 14, z, 30, 10, 18, body, -yaw);
  const roof: Material = mat([0.5, 0.5, 0.52], RAMP.metal, { twoSided: true, gloss: 0.4, wash: 0.15, emit: [0.02, 0.02, 0.03], shade: (f) => { if (fract(f.u / 3) < 0.25) f.glyph = f.vGlyph; const e = f.v < 2 || f.v > 30 ? 0.45 : 0.12; f.oR += e * f.lights; f.oG += e * 0.9 * f.lights; f.oB += e * 0.75 * f.lights; f.wash = 0.2; } });
  const n = 10, Lh = 36, D = 16;
  for (let i = 0; i < n; i++) {
    const u0 = -Lh + (2 * Lh * i) / n, u1 = -Lh + (2 * Lh * (i + 1)) / n;
    const y = (u: number) => y0 + 30 + 9 * Math.pow(Math.abs(u) / Lh, 2.2);
    M.quad(P(u0, y(u0), -D), P(u1, y(u1), -D), P(u1, y(u1) - 1.5, D), P(u0, y(u0) - 1.5, D), roof);
  }
  // piers under the roof
  for (const u of [-14, 14]) for (const w of [-6, 6]) { const p = P(u, 0, w); cylinder(M, p[0], p[2], y0 + 24, y0 + 31, 0.8, 0.8, 4, body); }
}

/** A Star Ferry: green hull, white upper deck with a band of warm windows, green top deck; double-ended. */
export function starFerry(l = 36, w = 9.5): Mesh {
  const m = new Mesh();
  const green = mat([0.1, 0.45, 0.25], RAMP.plaster, { wash: 0.25, emit: [0.03, 0.16, 0.07], shade: (f) => { if (f.v > 1.1 && f.v < 1.4) f.glyph = f.uGlyph; } });
  const white = mat([0.85, 0.86, 0.84], RAMP.plaster, { wash: 0.2, emit: [0.12, 0.12, 0.11], shade: (f) => {
    if (f.v > 0.5 && f.v < 1.8 && fract(f.u / 1.7) < 0.62) { const on = Math.max(0.25, f.lights); f.glyph = GL.hash; f.oR = Math.min(1, 1 * on); f.oG = Math.min(1, 0.88 * on); f.oB = 0.6 * on; f.wash = 0.45; }
  } });
  const roofM = mat([0.1, 0.45, 0.25], RAMP.plaster, { wash: 0.2, emit: [0.03, 0.15, 0.07] });
  m.box(0, 0, 0, w, 1.8, l, green);
  m.box(0, 1.8, 0, w * 0.92, 2.3, l * 0.86, white, 0, roofM);
  m.box(0, 4.1, 0, w * 0.7, 2.0, l * 0.5, white, 0, roofM);
  return m;
}

/** A junk with three battened red sails, backlit at night (the harbour's tourist junk). */
export function redJunk(l = 26): Mesh {
  const m = new Mesh();
  const wood = mat([0.32, 0.18, 0.09], RAMP.timber, { wash: 0.12, shade: (f) => { if (f.v > 1 && f.v < 1.5 && f.lights > 0.2 && fract(f.u / 2) < 0.5) { f.glyph = GL.colon; f.oR = 1; f.oG = 0.75; f.oB = 0.4; } } });
  const sail = mat([0.75, 0.13, 0.06], RAMP.plaster, { twoSided: true, wash: 0.35, emit: [0.12, 0.015, 0.005], shade: (f) => {
    const k = 0.45 + 0.55 * f.lights;
    // backlit panels between dark battens; the leech (aft edge) curves
    if (fract(f.v / 1.8) < 0.22 && f.cpm * 1.8 > 1.2) { f.glyph = f.uGlyph; f.oR *= 0.5; f.oG *= 0.5; f.oB *= 0.5; return; }
    f.oR = Math.min(1, f.oR + 0.55 * k); f.oG = Math.min(1, f.oG + 0.08 * k); f.oB = Math.min(1, f.oB + 0.03 * k);
    f.glyph = f.lum > 0.4 ? GL.eq : GL.colon;
  } });
  const mast = mat([0.2, 0.12, 0.06], RAMP.timber);
  m.box(0, 0, 0, l * 0.24, 2, l * 0.8, wood);
  m.box(0, 2, -l * 0.38, l * 0.22, 1.8, l * 0.16, wood);
  // three sails (fore sail smallest), each on its own mast and set at its own angle, so they fan out
  for (const [z, h, w, a] of [[-l * 0.24, l * 0.56, l * 0.3, 0.5], [l * 0.06, l * 0.74, l * 0.36, 0.35], [l * 0.34, l * 0.44, l * 0.22, 0.2]]) {
    const c = Math.cos(a), s = Math.sin(a);
    const P = (dz: number, y: number) => [-dz * s, y, z + dz * c];
    m.quad(P(-w * 0.5, 2.8), P(w * 0.35, 2.8), P(w * 0.3, 2.8 + h), P(-w * 0.75, 2.8 + h * 0.88), sail);
    m.box(0, 2, z + w * 0.35, 0.3, h + 1.5, 0.3, mast);
  }
  return m;
}

/**
 * A laser or searchlight beam from (x, y, z) towards azimuth `az` (radians, 0 = north, east positive) and
 * elevation `el`, `len` metres: thin line glyphs where it crosses the sky and a glow in the wash.
 */
export function beam(cv: Canvas, cam: Camera, x: number, y: number, z: number, az: number, el: number, len: number, R: number, G: number, B: number, glyphs = true, glowK = 0.12) {
  const ce = Math.cos(el);
  const n = 48;
  let px = 0, py = 0, pd = 0, ok = false;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (i / n) * len + 1;
    const X = x + Math.sin(az) * ce * t, Y = y + Math.sin(el) * t, Z = z + Math.cos(az) * ce * t;
    if (!cam.project(X, Y, Z)) { ok = false; continue; }
    const sx = cam.sx, sy = cam.sy, sd = cam.sd;
    const far = sx < -cv.cols || sx > cv.cols * 2 || sy < -cv.rows || sy > cv.rows * 2;
    if (far) { ok = false; continue; }
    if (ok && Math.abs(sx - px) < cv.cols * 0.5) {
      const dx = sx - px, dy = sy - py;
      const m = Math.min(600, Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy) * 1.0))));
      const g = Math.abs(dy) * 1.5 > 2.1 * Math.abs(dx) ? GL.pipe : Math.abs(dx) > 2.1 * Math.abs(dy) * 1.5 ? GL.dash : dx * dy < 0 ? GL.slash : GL.back;
      const fade = 1 - i / n;
      for (let k = 0; k < m; k++) {
        const u = k / m, cx = px + dx * u, cy = py + dy * u;
        const c = Math.floor(cx), r = Math.floor(cy);
        if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
        const j = r * cv.cols + c, d = pd + (sd - pd) * u;
        if (cv.z[j] < d) continue;
        const a = fade * (0.55 + 0.45 * fade);
        cv.washAdd(j, R * a * glowK, G * a * glowK, B * a * glowK);
        if (glyphs && (cv.g.glyph[j] === 0 || cv.z[j] > 1e8)) cv.set(j, g, R * a, G * a, B * a);
      }
    }
    px = sx; py = sy; pd = sd; ok = true;
  }
}

/** Street lights scattered over the city ground (the "sea of lights" between towers), as x, y, z triples. */
export function streetLights(seed: number, n: number, island: boolean, kowloon: boolean): Float32Array {
  const r = rng(seed * 17 + 3);
  const out: number[] = [];
  for (let k = 0; k < n * 6 && out.length < n * 3; k++) {
    const x = -4500 + r() * 9800, z = -3000 + r() * 7200;
    const sd = sideOf(x, z);
    if (sd === 0 || (sd === 1 && !island) || (sd === 2 && !kowloon)) continue;
    const y = hkHeight(x, z);
    if (sd === 1 && (y > 300 || x < -4300 || x > 5000)) continue;
    if (sd === 2 && (y > 140 || z - kowloonShore(x) > 4000)) continue;
    // streets run along the contours on the island: favour lower ground
    if (sd === 1 && r() < y / 320) continue;
    out.push(x, y + 4, z);
  }
  return Float32Array.from(out);
}

/** Draw the street lights: warm dots that twinkle slowly (each its own phase, whole cycles per loop). */
export function drawStreetLights(cv: Canvas, cam: Camera, P: Float32Array, tt: number, L: number, on: number, k = 1) {
  if (on < 0.05) return;
  for (let i = 0; i < P.length; i += 3) {
    if (!cam.project(P[i], P[i + 1], P[i + 2])) continue;
    const c = Math.floor(cam.sx), r = Math.floor(cam.sy);
    if (c < 0 || r < 0 || c >= cv.cols || r >= cv.rows) continue;
    const j = r * cv.cols + c;
    if (cv.z[j] < cam.sd - 2) continue;
    const h = ihash(i, 7);
    const tw = 0.6 + 0.4 * Math.sin((TAU * (2 + (i % 5)) * tt) / L + h * 20);
    const b = on * k * tw * (0.5 + 0.5 * h) * clamp01(2600 / cam.sd);
    if (b < 0.08) continue;
    const warm = h < 0.7;
    cv.put(c, r, cam.sd - 2, b > 0.45 ? GL.star : GL.dot, warm ? b : b * 0.85, warm ? b * 0.7 : b * 0.9, warm ? b * 0.4 : b);
    cv.washAdd(j, (warm ? 0.5 : 0.35) * b * 0.25, (warm ? 0.35 : 0.4) * b * 0.25, (warm ? 0.18 : 0.45) * b * 0.25);
  }
}

/**
 * Many ordinary towers drawn as lit boxes without a mesh: each is projected once (foot and top), its two visible
 * sides filled cell by cell with walls and windows keyed to the tower's own metres (floor and bay), so the
 * pattern travels with the tower. Thousands stay cheap: the cost is the cells they cover.
 */
const CROWNS = [[0.9, 0.95, 1], [0.3, 0.85, 1], [1, 0.35, 0.75], [0.95, 0.85, 0.55]];
export class TowerField {
  readonly n: number;
  private d: Float32Array; // x y0 z w d h yaw type
  constructor(lots: CityLot[]) {
    this.n = lots.length;
    this.d = new Float32Array(lots.length * 8);
    lots.forEach((q, k) => this.d.set([q.x, q.y, q.z, q.w, q.d, q.h, q.yaw, q.m], k * 8));
  }
  draw(cv: Canvas, cam: Camera, s: { amb: number[]; key: number[]; keyDir: number[]; lights: number; exposure: number; rim: number[] }, tt: number, L: number, tag = 5) {
    const D = this.d, cols = cv.cols, rows = cv.rows, Z = cv.z, gl = cv.g.glyph, ink = cv.g.ink;
    const on = s.lights;
    cv.curTag = tag;
    for (let k = 0; k < this.n; k++) {
      const o = k * 8;
      const x = D[o], y0 = D[o + 1], z = D[o + 2], w = D[o + 3], dd = D[o + 4], h = D[o + 5], yaw = D[o + 6], type = D[o + 7];
      if (!cam.project(x, y0, z)) continue;
      const sx = cam.sx, syB = cam.sy, sd = cam.sd, ppm = cam.ppm;
      const syT = syB - h * ppm;
      if (syT > rows || syB < 0) continue;
      // seen from above (the Peak), the roof shows as a band over the top edge
      const hd = Math.hypot(x - cam.ex, z - cam.ez) + 1, el = (cam.ey - y0 - h) / hd;
      // the two sides seen: which corner faces the eye decides their widths and their light
      const vx = x - cam.ex, vz = z - cam.ez, va = Math.atan2(vx, vz) - yaw;
      const ca = Math.cos(va), sa = Math.sin(va);
      const wa = Math.abs(ca) * w, wb = Math.abs(sa) * dd; // widths of the two faces (metres on screen)
      const cpm = ppm * 1.5;
      const tw = (wa + wb) * cpm;
      const c0 = sx - tw / 2;
      if (c0 > cols || c0 + tw < 0) continue;
      const split = c0 + (sa > 0 ? wb : wa) * cpm;
      const lft = sa > 0 ? 0.55 : 1, rgt = sa > 0 ? 1 : 0.55;
      const resi = type >= 3;
      const fh = resi ? 2.9 : 3.8, bw = resi ? 3.4 : 3;
      const share = resi ? 0.42 : 0.36;
      const warm = type === 1 || type === 4 ? 0 : 1;
      const lc0 = warm ? 1 : 0.78, lc1 = warm ? 0.82 : 0.88, lc2 = warm ? 0.55 : 1;
      const rowsPerFloor = fh * ppm;
      const ca0 = Math.max(0, Math.floor(c0)), ca1 = Math.min(cols - 1, Math.floor(c0 + tw));
      const roofR = el > 0.01 ? (Math.abs(Math.cos(va)) * dd + Math.abs(Math.sin(va)) * w) * ppm * el : 0;
      const ra0 = Math.max(0, Math.floor(syT - roofR)), ra1 = Math.min(rows - 1, Math.floor(syB));
      const amb = (s.amb[0] + s.amb[1] + s.amb[2]) / 3;
      const base = 0.16 + type * 0.01;
      const seed = k * 13 + 1;
      const ch = ihash(k, 77), crown = ch < 0.24 ? Math.floor(ch * 17) % CROWNS.length : -1, crownH = Math.min(h * 0.2, 14);
      for (let c = ca0; c <= ca1; c++) {
        const cc = c + 0.5;
        const leftFace = cc < split;
        const um = leftFace ? (cc - c0) / cpm : (cc - split) / cpm; // metres along the face
        const kf = leftFace ? lft : rgt;
        const bay = Math.floor(um / bw), fu = um / bw - bay;
        const faceId = leftFace ? 1 : 2;
        for (let r = ra0; r <= ra1; r++) {
          const i = r * cols + c;
          if (sd >= Z[i]) continue;
          const v = (syB - (r + 0.5)) / ppm;
          if (v < 0) continue;
          if (v > h) {
            // the roof: dark, with a lit rim on its near edge and a few roof lights
            const q = (syT - (r + 0.5)) / Math.max(1e-3, roofR);
            if (q > 1) continue;
            const rl = 0.05 + (s.amb[2] + s.rim[2] * 0.2) * 0.35;
            const edge = q < 0.25 || Math.abs(cc - c0 - tw * 0.5) > tw * 0.5 - 1;
            const g2 = edge ? GL.dash : ihash(bay, Math.floor(q * 4), seed) < 0.12 * on ? GL.dot : GL.colon;
            const lk = edge ? 2.2 : 1;
            Z[i] = sd; cv.tag[i] = tag; gl[i] = g2;
            const j2 = i * 3;
            ink[j2] = rl * 0.8 * lk; ink[j2 + 1] = rl * 0.85 * lk; ink[j2 + 2] = rl * lk;
            cv.washSet(i, 0.012, 0.012, 0.016);
            continue;
          }
          const fl = Math.floor(v / fh);
          let g = 0, R = 0, G = 0, B = 0;
          if (rowsPerFloor >= 1.3 && bw * cpm >= 1.5) {
            // windows resolve: each lit with its own share, warm or cool, switching slowly
            const lit = fu > 0.15 && fu < 0.85 && (v / fh - fl) > 0.3 && ihash(bay * 3 + faceId, fl, seed) < share * on;
            if (lit) {
              const b = 0.45 + 0.4 * ihash(bay, fl, seed + 5);
              // each window's letter steps through # = : (9 times a loop, staggered): offices flicker, cells never hold
              const e = (Math.floor((tt * 9) / L + ihash(bay, fl, seed + 6) * 9) + Math.floor(b * 7)) % 3;
              g = e === 0 ? GL.hash : e === 1 ? GL.eq : GL.colon; R = lc0 * b; G = lc1 * b; B = lc2 * b;
            }
          } else {
            // floors read as lit runs a few metres long (keyed to the floor and a run along the face)
            const run = Math.floor(um / (bw * 3));
            if ((fl & 1) === 0 && ihash(run * 3 + faceId, fl, seed) < share * on) {
              const b = 0.4 + 0.35 * ihash(run, fl, seed + 9);
              // an even count of turns per loop, so it closes at the seam
              g = (Math.floor((tt * 10) / L + ihash(run, fl, seed + 6) * 10) % 2) ? GL.eq : GL.dash;
              R = lc0 * b; G = lc1 * b; B = lc2 * b;
            }
          }
          if (!g) {
            // the wall between windows: dark, lit a little by the sky and the key on the brighter side
            const l = base * kf * (amb * 2.2 + s.key[1] * 0.25);
            cv.tone(l * 0.9, l * 0.95, l * 1.1, s.exposure);
            g = cv.tl > 0.1 ? (ihash(bay, fl, seed + 3) < 0.5 ? GL.dot : GL.colon) : 0;
            R = cv.tr; G = cv.tg; B = cv.tb;
            // the roof edge catches the sky
            if (v > h - fh * 0.7) { g = GL.dash; R += 0.06 + s.rim[0] * 0.15; G += 0.06 + s.rim[1] * 0.15; B += 0.08 + s.rim[2] * 0.18; }
          }
          // some towers wear a lit crown band (white, cyan or magenta LED strips) that breathes slowly
          if (crown >= 0 && v > h - crownH && on > 0.2) {
            const cc = CROWNS[crown];
            const b = on * (0.55 + 0.35 * Math.sin((TAU * 3 * tt) / L + k));
            if (v > h - crownH * 0.45 || (Math.floor(v / 2) & 1) === 0) { g = v > h - fh * 0.5 ? GL.dash : GL.eq; R = cc[0] * b; G = cc[1] * b; B = cc[2] * b; }
          }
          Z[i] = sd; cv.tag[i] = tag;
          gl[i] = g;
          const j = i * 3;
          ink[j] = R > 1 ? 1 : R; ink[j + 1] = G > 1 ? 1 : G; ink[j + 2] = B > 1 ? 1 : B;
          cv.washSet(i, R * 0.3 + 0.012, G * 0.3 + 0.012, B * 0.3 + 0.016);
        }
      }
    }
  }
}
