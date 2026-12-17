// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Zhangjiajie / Wulingyuan, Hunan; facts from Wikipedia "Wulingyuan" and
// "Zhangjiajie National Forest Park", UNESCO listing 640, tourism write-ups of Yuanjiajie and Tianzi Mountain):
// - More than 3,000 quartz-sandstone pillars and peaks, many over 200 m tall (fetched), standing close together like a
//   forest; here 150-400 m above the valley, 15-40 m across, near-vertical walls with horizontal bedding and
//   vertical joints, grey-buff rock with dark wet streaks, flat tops crowned with pines and pines clinging to
//   ledges (widths, colours and the pines are recalled from photographs, not fetched).
// - Deep, forested gorges (Golden Whip Stream) between them, very often filled with a sea of cloud from which
//   the pillars rise like floating mountains (the "Avatar" Hallelujah Mountain is the Qiankun Column).
// - Natural bridges ("Tianqiaoshengkong", one of the highest natural bridges: fetched); its span of a few tens of
//   metres between two pillars is recalled, not fetched.
// - The 326 m Bailong Elevator and the 1,050 m Huangshi Zhai plateau are in the park (fetched; not shown).
// - Moods: dawn mist with light shafts, golden evening, moonlit cloud sea at night. Life: drifting cloud, birds,
//   macaques on the rocks. Camera: a slow closed glide weaving among the pillars just below their tops.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { Mesh, mat, Material } from '../kit/mesh.js';
import { flock, blob, stroke } from '../kit/cast.js';
import { cloudSea } from '../kit/china-zhangjiajie-cloudsea.js';
import { TAU, clamp01, fract, ihash, loopTime, noise, rng } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.58, far: 0.52, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SEA = 95; // cloud deck top (m above the valley floor)
const NEAR_R = 1350; // pillars within this radius of the centre are meshes; beyond, heightfield pillars

const NIGHT = { ...MOODS.night, key: [0.4, 0.46, 0.68], amb: [0.08, 0.095, 0.16], rim: [0.5, 0.6, 0.85], clouds: [0.2, 0.22, 0.3], fog: [0.06, 0.075, 0.13], fogDensity: 0.0009, exposure: 1.45 };
const DAWN = { ...MOODS.dawn, fogDensity: 0.0013, amb: [0.2, 0.18, 0.25] };

interface Pillar { x: number; z: number; R: number; H: number; tx: number; tz: number; hi: Mesh; lo: Mesh }
const CROWN = [0.12, 0.27, 0.12];

/** Rock: buff-grey sandstone, broken bedding, wet streaks, shrubs clinging to it, darker towards the gorge. */
function sandstone(): Material {
  return mat([0.66, 0.6, 0.5], RAMP.rock, {
    wash: 0.13, dither: 0.8,
    shade: (f) => {
      const low = clamp01((f.y - SEA + 40) / 200);
      const col = Math.floor(f.u / 2.6);
      const streak = 0.8 + 0.35 * ihash(col, f.face, 17);
      const k = (0.62 + 0.38 * low) * streak;
      f.oR *= k; f.oG *= k; f.oB *= k * 1.03;
      const res = f.cpm * 1.5;
      const bed = 6 + 3 * ihash(f.face, 3);
      const band = Math.floor(f.y / bed);
      // shrubs and small pines clinging to the walls: patches keyed to the rock's own coordinates
      // (smooth noise in the rock's own u, y: blobby patches, finer grain where the face is close)
      const veg = noise(f.u / 6 + f.face * 7.3, f.y / 8) * 0.7 + 0.3 * noise(f.u / 1.7 + 40, f.y / 2.1 + f.face);
      if (veg > 0.56 && f.y > SEA - 10) {
        const dk = 0.75 + 0.5 * ihash(Math.floor(f.u * 1.3), Math.floor(f.y * 1.1), 9);
        f.oR = (f.oR * 0.3 + 0.015) * dk; f.oG = (f.oG * 0.8 + 0.03) * dk; f.oB = f.oB * 0.38 * dk;
        if (res * 4 > 2) { const h = ihash(Math.floor(f.u * 2.3), Math.floor(f.y * 1.9), f.face); f.glyph = h < 0.3 ? GL.amp : h < 0.6 ? GL.star : h < 0.85 ? GL.dquote : GL.comma; }
        return;
      }
      // a dark wet streak running down from a ledge
      if (ihash(col, band >> 2, f.face + 77) < 0.12) { f.oR *= 0.55; f.oG *= 0.55; f.oB *= 0.6; if (2.6 * f.cpm > 1.5) f.glyph = GL.bang; return; }
      // broken bedding planes: short overhang segments, shadowed underneath
      if (bed * res > 2.2 && fract(f.y / bed) < Math.max(0.12, 0.9 / (bed * res)) && ihash(Math.floor(f.u / 7), band, f.face) < 0.55) { f.glyph = GL.under; f.oR *= 0.68; f.oG *= 0.66; f.oB *= 0.7; }
    },
  });
}
// (the crowns' forest catches the moon: lifted by night so the tree-topped crowns read in the dark)
const canopy = () => mat([0.13, 0.27, 0.12], RAMP.foliage, { wash: 0.1, dither: 0.9, shade: (f) => { if (f.night > 0) { const k = 1 + 1.8 * f.night; f.oR = Math.min(1, f.oR * k); f.oG = Math.min(1, f.oG * k); f.oB = Math.min(1, f.oB * k * 1.15); } } });

/** One pillar: stacked rings of `n` sides with a wobbly plan, a slight waist and a shoulder, a green flat top. */
function buildPillar(m: Mesh, x: number, z: number, R: number, H: number, n: number, levels: number, seed: number, rock: Material, top: Material) {
  const ys: number[] = [];
  const y0 = -40;
  for (let l = 0; l <= levels; l++) ys.push(y0 + ((H - y0) * l) / levels);
  const ring = (y: number, k: number) => {
    const a = (TAU * k) / n + ihash(seed, k) * 0.35;
    const q = (y - y0) / (H - y0);
    const lob = 1 + 0.3 * (noise(seed * 3.7 + k * 0.9, q * 3.1) - 0.5) * 2 + 0.14 * Math.sin(2 * a + seed);
    // some taper to a thin crown, some swell at the shoulder; the stacked blocks are offset level by level
    const tap = 0.3 + 0.45 * ihash(seed, 31);
    const prof = (1.3 - 0.3 * Math.min(1, q * 2.5)) * (1 - tap * q * q) * (q > 0.93 ? 1 - (q - 0.93) * 1.5 : 1);
    const rr = R * lob * prof;
    // the axis meanders smoothly (no stepped setbacks: those read as skyscrapers)
    const jx = (noise(seed * 5.1, q * 3.3) - 0.5) * R * 0.5, jz = (noise(seed * 5.1 + 70, q * 3.3) - 0.5) * R * 0.5;
    // a slight lean: the whole column drifts sideways with height
    const lx = (ihash(seed, 41) - 0.5) * R * 0.9 * q * q, lz = (ihash(seed, 43) - 0.5) * R * 0.9 * q * q;
    return [x + Math.sin(a) * rr + jx + lx, y, z + Math.cos(a) * rr + jz + lz];
  };
  const face = (a: number[], b: number[], c: number[], d: number[] | null, mm: Material, hx: number, hy: number, hz: number) => {
    // orient so the normal points along the hint (outwards)
    const q = d ?? c;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = q[0] - a[0], vy = q[1] - a[1], vz = q[2] - a[2];
    const nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux;
    if (nx * hx + ny * hy + nz * hz >= 0) m.quad(a, b, c, d, mm);
    else if (d) m.quad(b, a, d, c, mm); else m.quad(b, a, c, null, mm);
  };
  for (let l = 0; l < levels; l++) for (let k = 0; k < n; k++) {
    const a = ring(ys[l], k), b = ring(ys[l], k + 1), C = ring(ys[l + 1], k + 1), D = ring(ys[l + 1], k);
    face(a, b, C, D, rock, (a[0] + b[0]) / 2 - x, 0, (a[2] + b[2]) / 2 - z);
  }
  // the crown: a low dome of forest (two rings), not a flat roof
  const tx = (ihash(seed, 41) - 0.5) * R * 0.9, tz = (ihash(seed, 43) - 0.5) * R * 0.9;
  const mid = (k: number) => { const p = ring(H, k); return [x + tx + (p[0] - x - tx) * 0.62, H + R * 0.32, z + tz + (p[2] - z - tz) * 0.62]; };
  const ctr = [x + tx, H + R * 0.5, z + tz];
  for (let k = 0; k < n; k++) {
    face(ring(H, k), ring(H, k + 1), mid(k + 1), mid(k), top, ring(H, k)[0] - x, R, ring(H, k)[2] - z);
    face(mid(k), mid(k + 1), ctr, null, top, 0, 1, 0);
  }
}

class Zhangjiajie implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: DAWN },
    { at: 0.1, mood: { ...MOODS.mist, fogDensity: 0.0018 } },
    { at: 0.24, mood: { ...MOODS.morning, fogDensity: 0.0012 } },
    { at: 0.36, mood: MOODS.golden },
    { at: 0.47, mood: MOODS.sunset },
    { at: 0.56, mood: MOODS.dusk },
    { at: 0.64, mood: NIGHT },
    { at: 0.84, mood: MOODS.blue },
    { at: 0.93, mood: DAWN },
  ], L, 95, 280, 34);
  private sky: Sky;
  private hf: Heightfield;
  private pillars: Pillar[] = [];
  private bridge = new Mesh();
  private bridgeAt = [0, 0, 0, 0];
  private flora = new Flora();
  private path: LoopPath;
  private p = new Float64Array(6);
  private q = new Float64Array(6);
  private wide: boolean;
  private stepBack: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 46, minHFov: 42, minVFov: 34 });
    this.wide = this.cam.cyl;
    this.stepBack = byAspect(this.cam.aspect, 1, 0); // portrait: look up more (tall subjects fill the tall frame)
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 700, cover: 0.38, drift: 1, gain: 0.7 }] });
    const r = rng(o.seed * 7 + 3);
    // An oval on the near side of the bridge keeps its opening visible between the paired pillars.
    const bcx = 220, bcz = -40;
    const P: number[][] = [];
    for (let k = 0; k < 12; k++) {
      const a = (TAU * k) / 12;
      P.push([bcx + 106 * Math.sin(a), 209 + 19 * Math.sin(2 * a + 1.3), bcz + 326 + 63 * Math.cos(a)]);
    }
    this.path = new LoopPath(P);
    const pathPts: number[][] = [];
    for (let k = 0; k < 160; k++) { this.path.at(k / 160, this.p); pathPts.push([this.p[0], this.p[2]]); }
    const clear = (x: number, z: number, R: number) => {
      for (const p of pathPts) if (Math.hypot(p[0] - x, p[1] - z) < R * 1.3 + 45) return false;
      return true;
    };
    const rock = sandstone(), top = canopy();
    const placed: number[][] = [];
    const add = (x: number, z: number, R: number, H: number) => {
      for (const p of placed) if (Math.hypot(p[0] - x, p[1] - z) < (p[2] + R) * 1.45 + 6) return false;
      if (!clear(x, z, R)) return false;
      placed.push([x, z, R]);
      const id = placed.length;
      const hi = new Mesh(), lo = new Mesh();
      for (const mm of [hi, lo]) { mm.tag = 4; mm.loop = L; mm.shimmer = 14; mm.wave = [0.18, 3, 260, L]; }
      buildPillar(hi, x, z, R, H, 9, Math.max(5, Math.round(H / 34)), id, rock, top);
      buildPillar(lo, x, z, R, H, 7, 5, id, rock, top);
      this.pillars.push({ x, z, R, H, tx: (ihash(id, 41) - 0.5) * R * 0.9, tz: (ihash(id, 43) - 0.5) * R * 0.9, hi, lo });
      // pines on the crown and along the rim, a few on ledges
      const nt = 5 + Math.floor(R / 4);
      for (let k = 0; k < nt; k++) {
        const a = ihash(id, k) * TAU, rr = R * (k < nt / 2 ? 0.7 + 0.25 * ihash(id, k, 2) : 0.35 * ihash(id, k, 3));
        const ltx = (ihash(id, 41) - 0.5) * R * 0.9, ltz = (ihash(id, 43) - 0.5) * R * 0.9;
        this.flora.add('pine', x + ltx + Math.sin(a) * rr, H + R * 0.42 * (1 - rr / R), z + ltz + Math.cos(a) * rr, 6 + 6 * ihash(id, k, 4), Math.sin(a) * 2, id * 16 + k);
      }
      for (let k = 0; k < 3; k++) {
        const a = ihash(id, k, 7) * TAU, yy = SEA + 20 + ihash(id, k, 8) * (H - SEA - 40);
        this.flora.add('pine', x + Math.sin(a) * R * 1.12, yy, z + Math.cos(a) * R * 1.12, 6 + 5 * ihash(id, k, 9), Math.sin(a) * 4, id * 16 + 8 + k);
      }
      return true;
    };
    // the Qiankun Column: a slender very tall pillar the glide passes close to, and a natural bridge
    this.path.at(0.18, this.p);
    const qa = Math.atan2(this.p[0], this.p[2]);
    add(Math.sin(qa) * 560, Math.cos(qa) * 560, 20, 400);
    // the bridge stands ahead of the glide, a little outside it, spanning across the view
    // (site found by a search over the glide: the longest stretch with it ahead at 180-480 m, around t = 10-24 s)
    const tx = 0.993, tz = -0.12; // across the line of sight
    const bR = 30, gap = 34, bH = 270;
    add(bcx - tx * (bR + gap / 2), bcz - tz * (bR + gap / 2), bR, bH);
    add(bcx + tx * (bR + gap / 2), bcz + tz * (bR + gap / 2), bR, bH + 12);
    this.buildBridge(bcx, bcz, tx, tz, gap + bR * 1.1, bH - 26, rock);
    this.bridgeAt = [bcx, bH - 26, bcz, Math.atan2(tx, tz)];
    // the forest: dense near the glide, thinning out to the heightfield ring
    for (let k = 0; k < 9000 && this.pillars.length < 110; k++) {
      const a = r() * TAU, d = 120 + Math.pow(r(), 0.8) * (NEAR_R - 120);
      const R = 15 + Math.pow(r(), 1.6) * 26;
      const H = 170 + Math.pow(r(), 0.8) * 200;
      const x = Math.sin(a) * d, z = Math.cos(a) * d;
      // Preserve the sightline from the oval to the bridge above the valley.
      if (z > bcz + 34 && z < bcz + 440 && Math.abs(x - bcx) < 105 + R) continue;
      add(x, z, R, H);
    }
    // the far field and the valley floor: heightfield (repeats every 4096 m; the glide stays near its centre)
    const hf = new Heightfield(512, 8, -2048, -2048);
    this.hf = hf;
    hf.hills(70, 260, o.seed);
    const far: number[][] = [];
    for (let k = 0; k < 4000 && far.length < 520; k++) {
      const a = r() * TAU, d = NEAR_R + 40 + r() * 620;
      const x = Math.sin(a) * d, z = Math.cos(a) * d;
      const R = 14 + r() * 24;
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2] + R + 30)) continue;
      if (far.some((p) => Math.hypot(p[0] - x, p[1] - z) < (p[2] + R) * 1.5)) continue;
      far.push([x, z, R]);
      // near-vertical walls, a rounded forested crown (karst profile with a very blunt top)
      hf.karst(x, z, R, 80 + Math.pow(r(), 1.6) * 280, k + 99, 3.2, 0.28);
    }
    hf.paint([{ ...TERRAIN_MATS.rock, albedo: [0.5, 0.46, 0.4] }, { ...TERRAIN_MATS.forest, albedo: [0.1, 0.24, 0.11] }], (_x, _z, h, slope) => (slope > 0.5 && h > 60 ? 0 : 1), 0.3);
    this.flora.colors = { leaf: [0.12, 0.3, 0.14], leaf2: [0.2, 0.38, 0.17], trunk: [0.25, 0.2, 0.15], flower: [1, 1, 1] };
    this.flora.windK = 0.6;
  }

  /** A natural rock bridge: an arched slab between two pillars (span along t), thickness tapering to the middle. */
  private buildBridge(cx: number, cz: number, tx: number, tz: number, span: number, y: number, rock: Material) {
    const m = this.bridge;
    m.tag = 4; m.loop = L; m.shimmer = 14;
    const seg = 10, w = 5;
    const nx = -tz, nz = tx; // across the bridge
    const P = (s: number, side: number, up: number) => {
      const u = s - 0.5;
      // flat-ish deck, the underside an arch: thin at mid-span, thick where it meets the pillars
      const yy = up > 0 ? y + 2 + 1.5 * Math.cos(Math.PI * u) : y - 3 - 16 * u * u * 4;
      return [cx + tx * u * span + nx * side * w * 0.5, yy, cz + tz * u * span + nz * side * w * 0.5];
    };
    for (let k = 0; k < seg; k++) {
      const s0 = k / seg, s1 = (k + 1) / seg;
      // top, two sides, underside
      m.quad(P(s0, -1, 1), P(s1, -1, 1), P(s1, 1, 1), P(s0, 1, 1), rock);
      m.quad(P(s1, -1, 1), P(s0, -1, 1), P(s0, -1, 0), P(s1, -1, 0), rock);
      m.quad(P(s0, 1, 1), P(s1, 1, 1), P(s1, 1, 0), P(s0, 1, 0), rock);
      m.quad(P(s0, 1, 0), P(s1, 1, 0), P(s1, -1, 0), P(s0, -1, 0), rock);
    }
    for (let k = 1; k < 4; k++) this.flora.add('pine', cx + tx * (k / 4 - 0.5) * span * 0.8, y + 4, cz + tz * (k / 4 - 0.5) * span * 0.8, 5 + 3 * ihash(k, 4), 0, 900 + k);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    this.path.at(ph, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    cam.lookAt(ex, ey, ez, this.bridgeAt[0] + 31 * sway(tt, L, 2, 5),
      this.bridgeAt[1] - 26 + 16 * sway(tt, L, 3, 7, 0.6) + 23 * this.stepBack,
      this.bridgeAt[2], 0.014 * sway(tt, L, 1, 3, 2));

    // pillars: meshes, culled per pillar, detailed near the eye
    const fx = cam.fx, fz = cam.fz, fl = Math.hypot(fx, fz) || 1;
    // the rock is read as much by sky light as by the sun: lift it, more so by night (moonlit walls must read)
    const rockGain = 1.3 + 0.9 * s.night;
    const halfH = cam.hfov * 0.5 + 0.04;
    for (const P of this.pillars) {
      const dx = P.x - ex, dz = P.z - ez;
      const d = Math.hypot(dx, dz);
      if (d > 2600) continue;
      const cosA = (dx * fx + dz * fz) / (fl * (d || 1));
      const ang = Math.acos(Math.max(-1, Math.min(1, cosA)));
      if (ang - Math.atan((P.R * 1.4) / Math.max(1, d)) > halfH) continue;
      (d < 320 ? P.hi : P.lo).draw(cv, cam, s, tt, undefined, 0, 0, 0, 0, 0, rockGain);
      if (d > 260) {
        // a bushy crown of trees: rounded, a little wider than the rock (pines are too small to read out here)
        const cx = P.x + P.tx, cz = P.z + P.tz;
        cv.curTag = 6;
        for (let k = 0; k < 3; k++) {
          const a = k * 2.1 + P.R;
          blob(cv, cam, s, cx + Math.sin(a) * P.R * 0.35, P.H + P.R * (0.3 + 0.2 * k), cz + Math.cos(a) * P.R * 0.35, P.R * (0.5 - 0.1 * k), CROWN, RAMP.foliage, 700 + k * 31 + (P.R | 0), 0.95, 0.55, rockGain * 0.85 * (1 + 1.8 * s.night), 0.14);
        }
      }
    }
    this.bridge.draw(cv, cam, s, tt, undefined, 0, 0, 0, 0, 0, rockGain);
    this.flora.draw(cv, cam, s, tt, L, 420, 0.9 + 1.6 * s.night); // moonlit pines on the crowns
    // macaques crossing the bridge and sitting on it (tiny dark silhouettes)
    {
      const [bx, by, bz, ba] = this.bridgeAt;
      const tx = Math.sin(ba), tz = Math.cos(ba);
      for (let k = 0; k < 3; k++) {
        const u = Math.sin(TAU * (ph * (k + 1)) + k * 2) * 0.32;
        const mx = bx + tx * u * 60, mz = bz + tz * u * 60, my = by + 4.6;
        blob(cv, cam, s, mx, my + 0.35, mz, 0.42, [0.12, 0.1, 0.08], RAMP.stone, 300 + k, 0.8, 0.2, 1, 0);
        stroke(cv, cam, mx - tx * 0.4, my + 0.3, mz - tz * 0.4, mx - tx * 0.9, my + 0.9, mz - tz * 0.9, 0.1, 0.08, 0.07);
      }
    }
    drawTerrain(cv, cam, this.hf, s, { tag: 8, gain: 0.85 + 0.6 * s.night, near: 100, far: 2600, grow: 0.03, wave: [0.2, 2, 500, L], tt });
    cloudSea(cv, cam, s, tt, L, { level: SEA, scale: 190, cover: 0.56, drift: 1, close: [350, 2000], gain: 1.12 + 0.54 * s.night, letters: 0.15 + 0.09 * s.night, billow: 54 });
    const fogO = { density: 1.35, height: 380, mist: 0.75, mistLo: SEA + 20, mistHi: SEA + 150, mistScale: 140, mistDrift: 2, thin: 1.3, drop: 0.84 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.sky.draw(cv, cam, s, tt);
    // light shafts through the pillars when the sun is low and in view
    const sunUp = (1 - s.night) * clamp01((25 - s.sunElev) / 20);
    if (this.sky.lightVis > 0.2 && sunUp > 0.05) rays(cv, this.sky.lightX, this.sky.lightY, tt, L, 0.22 * sunUp, s.glow, cv.rows * 0.7);
    // birds: a flock circling over the gorge ahead, and a pair of raptors wheeling closer
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.07, 0.07, 0.08];
    flock(cv, cam, tt, L, this.wide ? 16 : 10, 380 * Math.sin(fa), 250 + 30 * Math.sin(fa * 1.5), 380 * Math.cos(fa), 40, bc, 5);
    const ra = (TAU * 3 * tt) / L;
    flock(cv, cam, tt, L, 2, ex + 140 * Math.sin(ra), ey + 25, ez + 140 * Math.cos(ra), 12, bc, 9);
    atmosphere(cv, cam, s, tt, L, fogO);
    const rg = 0.22 + 0.3 * s.night; // moonlit rims on the pillars by night
    cv.outline([s.rim[0] * rg + 0.05, s.rim[1] * rg + 0.05, s.rim[2] * rg + 0.07], 1, 1.3, 2, [6, 7, 8]);
  }
}

export const scene = { id: 'china-zhangjiajie', name: 'Zhangjiajie', create: (o: SceneOptions) => new Zhangjiajie(o) } satisfies SceneDef;
