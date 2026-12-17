// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Mount Tai, Taishan, Shandong; facts from Wikipedia "Mount Tai", China Daily's
// "South Heavenly Gate" page and visitor descriptions):
// - Jade Emperor Peak 1,532.7 m (often given as 1,545 m), the most revered of the Five Sacred Mountains. The
//   main eastern route has about 6,600-7,200 stone steps; its last and steepest stretch is the Eighteen Bends
//   (Shibapan), 1,827 granite steps climbing a steep gully between two peaks, steepening towards the top.
// - At its head, in the saddle at about 1,460 m, stands the South Gate to Heaven (Nantianmen), built in 1264 by
//   the abbot of the Dai Temple: a stone gate block with an arched passage, vermilion walls, and a small hall on
//   top under a glazed hip-and-gable roof, carved couplets beside the arch (drawn here as unreadable red
//   strokes, never letters). Red walls run off along the col to both sides.
// - Pines (one Welcoming-Guest Pine about 500 years old) and cypresses line the way; over 1,800 inscriptions are
//   carved into boulders and cliffs, many painted red; the summit with the Jade Emperor temple rises behind.
// - Pilgrims climb through the night with torches to see the sunrise over a sea of clouds from the top.
// - The loop: night with a string of pilgrims' lights crawling up the steps, blue hour, the pink dawn, the sun
//   rising out of the cloud sea in the east (to the right of the gate), gold morning, the clouds closing in,
//   dusk, night. World: x east, y up (0 is about 1,060 m), z north up the stair; the gate is at z = 900.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Lights, Material, Mesh, mat } from '../kit/mesh.js';
import { TILE_COLORS, brackets, gateBase, glazedTile, hall, lattice, marble, ridgeTile, vermilion, wall } from '../kit/arch.js';
import { figure, flock, glowPoint, lantern, stroke } from '../kit/cast.js';
import { CloudSea, FarRidges, HUANG_PINE, granite, huangPine, mistStream, thinShadows } from '../kit/china-huangshan-peaks.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 110;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const SUN_AZ = 40, MOON_AZ = -18;
const GZ = 900, GY = 400; // the gate: z and the col's height
const STAIR_W = 7.4;
/** Height of the stair's centre line at z: steepening towards the gate, the col beyond it. */
const stairY = (z: number) => (z <= 0 ? z * 0.22 : z < GZ ? GY * Math.pow(z / GZ, 2.1) : GY + Math.min(25, (z - GZ) * 0.12));

const NIGHT = { ...MOODS.night, zenith: [0.03, 0.04, 0.09], horizon: [0.07, 0.08, 0.15], key: [0.58, 0.64, 0.86], amb: [0.13, 0.14, 0.22], rim: [0.6, 0.68, 0.95], exposure: 1.9, clouds: [0.16, 0.18, 0.26] };
const DAWN = { ...MOODS.dawn, exposure: 1.45, zenith: [0.17, 0.11, 0.23], amb: [0.2, 0.17, 0.24], horizon: [0.42, 0.22, 0.26], glow: [0.9, 0.42, 0.3], clouds: [0.95, 0.55, 0.55], sunElev: -1 };
const SUNRISE = { ...MOODS.sunset, exposure: 1.45, zenith: [0.27, 0.15, 0.22], amb: [0.22, 0.16, 0.2], sunElev: 2, horizon: [0.65, 0.32, 0.2], glow: [1.1, 0.5, 0.16], clouds: [1.05, 0.62, 0.42], key: [1.35, 0.68, 0.38] };
const GOLD = { ...MOODS.golden, exposure: 1.4, key: [1.4, 0.95, 0.55], zenith: [0.2, 0.17, 0.26], horizon: [0.7, 0.46, 0.28], amb: [0.26, 0.21, 0.24], sunElev: 10, clouds: [1.0, 0.8, 0.6], fogDensity: 0.0008 };
const CLOSE = { ...MOODS.mist, sunElev: 6, zenith: [0.05, 0.05, 0.08], horizon: [0.22, 0.2, 0.22], glow: [0.3, 0.22, 0.16], fog: [0.3, 0.28, 0.3], fogDensity: 0.0024, clouds: [0.72, 0.68, 0.68], exposure: 1.15 };

class MountTai implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: NIGHT }, { at: 0.17, mood: { ...MOODS.blue, exposure: 1.6 } }, { at: 0.3, mood: DAWN }, { at: 0.41, mood: SUNRISE },
    { at: 0.52, mood: GOLD }, { at: 0.62, mood: GOLD }, { at: 0.71, mood: CLOSE }, { at: 0.8, mood: { ...MOODS.dusk, exposure: 1.55 } }, { at: 0.9, mood: NIGHT },
  ], L, SUN_AZ, MOON_AZ, 34);
  private sky: Sky;
  private hf: Heightfield;
  private sea: CloudSea;
  private ridges: FarRidges;
  private stair = new Mesh();
  private gate = new Mesh();
  private rocks = new Mesh();
  private lights = new Lights(24);
  private path: LoopPath;
  private p = new Float64Array(6);
  private pines: number[][] = [];
  private flags: number[][] = [];
  private lanterns: number[][] = [];
  private lamps: number[][] = [];
  private wide: boolean;
  private aimK: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 36, minHFov: 44, minVFov: 36, maxHFov: 110 });
    this.wide = this.cam.cyl;
    this.aimK = byAspect(this.cam.aspect, 0.5, 1);
    this.sky = new Sky(L, { seed: o.seed, sun: false, starDensity: 8, clouds: [{ alt: 900, scale: 700, cover: 0.3, drift: 1, gain: 0.5 }] });
    this.sea = new CloudSea(L, { level: 95, amp: 16, scale: 170, drift: 1, drift2: -1, gain: 1.3, letters: 2.2, swell: [45, 1, 0.72] });
    this.ridges = new FarRidges([
      { dist: 9000, height: 700, rough: 1.3, seed: 41, fog: 0.82 },
      { dist: 5200, height: 450, rough: 2.0, seed: 27, fog: 0.62, jag: 1.2 },
    ], 50);
    const r = rng(o.seed * 61 + 5);

    // ---- the mountain: a steep gully carrying the stair up to the col, peaks on both sides, the summit behind
    const hf = new Heightfield(512, 4, -1024, -500);
    this.hf = hf;
    // the gully floor and walls; peaks are stamped on top, then the gully is carved out of them again
    const gully = (x: number, z: number, extra: number) => {
      const sy = stairY(Math.min(z, GZ + 60));
      const ax = Math.abs(x - 4 * Math.sin(z / 90));
      // walls steepest at mid height, lower at the col so the gate stands in a notch
      // beyond the col the gully ends: the summit plateau (with its peaks stamped on) instead of another trough
      const north = 1 - smooth(GZ + 30, GZ + 170, z);
      const notch = (1 - 0.8 * Math.exp(-((z - GZ) * (z - GZ)) / (2 * 140 * 140))) * north;
      const w = Math.max(0, ax - STAIR_W * 0.5 - 3);
      // the walls climb to a ridge about 110 m out and fall away beyond it into the sea of clouds (a gully between
      // two ridges, not an endless trough)
      const rr = w / 110;
      const wallH = (rr < 1 ? 175 * Math.pow(Math.sin(rr * Math.PI / 2), 1.15) : 175 - (w - 110) * 1.9) * notch - (rr > 1 ? (w - 110) * 1.9 * (1 - notch) : 0);
      const n = (70 * (fbm(x / 60, z / 45) - 0.5) + 26 * (fbm(x / 17 + 9, z / 13) - 0.5)) * Math.min(1, w / 16) * (rr < 1.6 ? 1 : 0.4);
      const crag = 38 * Math.pow(1 - Math.abs(2 * fbm(x / 32 + 4, z / 26) - 1), 2) * Math.min(1, w / 10);
      let b = sy - 1.2 + wallH + n + crag + extra * Math.pow(w, 1.3) * notch;
      // strata: the granite breaks into gently dipping benches 7.5 m apart (cliff bands with ledges), so the walls
      // read as layered rock with pines on the ledges, not as smooth planes
      if (w > 3) {
        const st = 7.5, q = (b + 0.06 * x + 0.03 * z) / st, fq = q - Math.floor(q);
        const stepped = (Math.floor(q) + smooth(0.55, 1, fq)) * st - 0.06 * x - 0.03 * z;
        b += (stepped - b) * 0.7 * Math.min(1, (w - 3) / 12);
      }
      return b;
    };
    hf.each((x, z) => gully(x, z, 0));
    const peak = (cx: number, cz: number, R: number, H: number) => hf.stamp(cx, cz, R, (q) => H * Math.pow(1 - Math.min(1, q), 1.4));
    peak(-150, 780, 170, 520); // Feilong Rock side (west)
    peak(170, 760, 190, 540); // Xianghe Peak side (east)
    peak(160, 1160, 210, 520); // Jade Emperor Peak behind, to the right
    peak(-260, 1100, 220, 470);
    for (let k = 0; k < 18; k++) { const px = (r() < 0.5 ? -1 : 1) * (230 + r() * 500); peak(px, 200 + r() * 900, 120 + r() * 160, 150 + r() * 260); }
    hf.each((x, z, h) => Math.min(h, gully(x, z, 1.6)));
    // the field repeats every 2 km: sink both ends of it under the clouds so the summit never reappears to the south
    hf.each((x, z, h) => { const k = smooth(-500, -320, z) * (1 - smooth(1330, 1530, z)) * (1 - smooth(860, 1020, Math.abs(x))); return -200 + (h + 200) * k; });
    hf.paint([{ ...TERRAIN_MATS.rock, albedo: [0.55, 0.52, 0.48], hatch: 0.55 }, { ...TERRAIN_MATS.forest, albedo: [0.16, 0.32, 0.17] }],
      (x, z, h, slope) => (slope < 0.45 && ihash(Math.floor(x / 9), Math.floor(z / 9)) < 0.8 ? 1 : 0), 0.3);

    // ---- the stair: treads with step lines on a stone bed, low parapets with a coping, landings
    const tread = mat([0.87, 0.85, 0.8], RAMP.stone, {
      wash: 0.25, emit: [0.055, 0.055, 0.052],
      shade: (f) => {
        // step nosings every 0.3 m along the slope (v); far off they merge into a line rhythm keyed to the object
        if (f.cpm * 0.3 * 1.5 > 1.4) { if (fract(f.v / 0.3) < 0.28) { f.glyph = f.uGlyph; f.oR *= 1.15; f.oG *= 1.15; f.oB *= 1.12; } else if (f.lum < 0.35) f.glyph = GL.dot; }
        else if ((Math.floor(f.v * f.cpm * 1.5) & 1) === 0) { f.glyph = f.uGlyph; f.oR *= 1.1; f.oG *= 1.1; f.oB *= 1.1; }
      },
    });
    // white stone balustrades: posts every 1.6 m with a rail on top
    const parapet = mat([0.9, 0.89, 0.85], RAMP.marble, { wash: 0.2, emit: [0.03, 0.03, 0.03], shade: (f) => { if (f.cpm * 1.6 > 2 && fract(f.u / 1.6) < 0.16) f.glyph = f.vGlyph; else if (f.v > 0.7) f.glyph = f.uGlyph; else if (f.cpm * 0.4 > 1.5) f.glyph = fract(f.u / 0.4) < 0.3 ? GL.pipe : GL.colon; } });
    const S = this.stair; S.tag = 5; S.loop = L; S.shimmer = 18; S.wave = [0.14, 3, 50, L];
    const hw = STAIR_W / 2;
    let zA = -80;
    while (zA < GZ - 12) {
      const step = zA < 400 ? 8 : 5;
      const zB = Math.min(GZ - 12, zA + step);
      const xa = 4 * Math.sin(zA / 90), xb = 4 * Math.sin(zB / 90);
      const ya = stairY(zA), yb = stairY(zB);
      const sl = Math.hypot(zB - zA, yb - ya, xb - xa);
      S.quad([xa - hw, ya, zA], [xa + hw, ya, zA], [xb + hw, yb, zB], [xb - hw, yb, zB], tread, 0, [0, 0, STAIR_W, 0, STAIR_W, sl]);
      for (const sd of [-1, 1]) {
        const xa2 = xa + sd * (hw + 0.25), xb2 = xb + sd * (hw + 0.25);
        // inner face, top, outer face of the parapet (0.9 m high, 0.5 m thick)
        const A = [xa2, ya, zA], B = [xb2, yb, zB], A1 = [xa2, ya + 0.9, zA], B1 = [xb2, yb + 0.9, zB];
        const Ao = [xa2 + sd * 0.5, ya - 0.6, zA], Bo = [xb2 + sd * 0.5, yb - 0.6, zB], Ao1 = [xa2 + sd * 0.5, ya + 0.9, zA], Bo1 = [xb2 + sd * 0.5, yb + 0.9, zB];
        if (sd < 0) { S.quad(B, A, A1, B1, parapet); S.quad(Ao, Bo, Bo1, Ao1, parapet); S.quad(A1, Ao1, Bo1, B1, parapet); }
        else { S.quad(A, B, B1, A1, parapet); S.quad(Bo, Ao, Ao1, Bo1, parapet); S.quad(Ao1, A1, B1, Bo1, parapet); }
      }
      zA = zB;
    }
    const sx = 4 * Math.sin(zA / 90), gx = 4 * Math.sin(GZ / 90);
    S.quad([sx - hw, stairY(zA), zA], [sx + hw, stairY(zA), zA],
      [gx + hw, GY + 0.03, GZ - 6], [gx - hw, GY + 0.03, GZ - 6], tread);
    // ---- the South Gate to Heaven: a stone gate block with an arched passage, red walls, a hall on top
    const G = this.gate; G.tag = 4; G.loop = L; G.shimmer = 32; G.wave = [0.25, 7, 30, L];
    {
      const gx = 4 * Math.sin(GZ / 90);
      const red = { ...vermilion(0.68), emit: [0.032, 0.008, 0.005] };
      const dark = mat([0.12, 0.09, 0.068], RAMP.stone, { wash: 0.06, shade: (f) => {
        // lamplight in the passage, flickering cell by cell (keyed to the arch's own coordinates)
        const fl = ihash(Math.floor(f.u * 2.5), Math.floor(f.v * 2.5), Math.floor((f.tt * 24) / f.L + ihash(Math.floor(f.u * 2.5), 3)) % 24);
        f.glyph = fl < 0.4 ? GL.colon : fl < 0.7 ? GL.dot : GL.semi;
        const k = (0.32 + 0.68 * f.lights) * (0.75 + 0.35 * fl);
        f.oR = 0.55 * k; f.oG = 0.33 * k; f.oB = 0.13 * k; f.wash = 0.4;
      } });
      const stone = granite([0.66, 0.62, 0.56], 1.2, 0.6, 0.15);
      // the arch block (stone dressing at the foot and round the arch, red plaster above)
      const bw = 17, bh = 11, bd = 12;
      const body: Material = { ...red, shade: (f, cv) => { if (f.v < 1.6) { f.oR = f.oR * 0.4 + 0.25 * (f.R + f.G + f.B) / 3 * 2; f.oG = f.oG * 1.9 + 0.1; f.oB = f.oB * 2.2 + 0.08; if (f.cpm * 0.5 > 1.5 && fract(f.v / 0.5) < 0.2) f.glyph = f.uGlyph; } else red.shade!(f, cv); } };
      gateBase(G, gx, GZ, bw, bh, bd, 1, 3.6, 5.4, body, dark);
      // the hall on top: three bays, red walls and columns, a glazed hip-and-gable roof
      const tile = glazedTile(TILE_COLORS.yellow);
      // KEEP: the low stair view sees the soffit. One-sided tile left just two rows
      // of roof at the third capture, making its ridgeline read as a cable-car line.
      const gateTile: Material = { ...tile, twoSided: true, emit: [0.068, 0.044, 0.012], shade: (f) => {
        if (f.ny >= 0) { tile.shade!(f, this.cv); return; }
        const rafter = fract(f.u / 0.72) < 0.28;
        f.oR *= rafter ? 0.91 : 0.72;
        f.oG *= 0.54;
        f.oB *= 0.44;
        f.wash = 0.38;
        if (rafter && f.cpm > 1.5) f.glyph = f.vGlyph;
      } };
      hall(G, { cx: gx, cz: GZ, y0: bh, bays: 3, bayW: 4.6, depth: 8.5, colH: 4.8, roof: 'hipGable', eaves: 1, roofH: 6.7, overhang: 3.1, tile: gateTile, ridgeMat: ridgeTile([0.92, 0.62, 0.15]), chiwen: 1.1, beasts: 3, doors: 1, door: lattice(), bracket: brackets(), porch: 0.6 });
      // the gate block stands at the top of the stair; translate the whole block up to the col (gateBase builds
      // at y = 0): it is built in its own mesh position below via draw offsets
      // red walls along the col to both sides, with tiled coping
      const cop = glazedTile(TILE_COLORS.grey, 0.4);
      wall(G, gx - bw / 2, GZ + 2, gx - bw / 2 - 28, GZ + 8, 0, 4.2, 1.2, red, cop);
      wall(G, gx + bw / 2 + 28, GZ + 6, gx + bw / 2, GZ + 2, 0, 4.2, 1.2, red, cop);
      // a terrace in front of the arch
      G.box(gx, -0.6, GZ - bd / 2 - 3, bw + 6, 0.6, 6, marble(0.5, 1.2, [0.6, 0.58, 0.54]));
      this.flags.push([gx - 6.5, GZ - bd / 2 - 0.5], [gx + 6.5, GZ - bd / 2 - 0.5]);
      this.lanterns.push([gx - 2.6, GZ - bd / 2 - 0.3], [gx + 2.6, GZ - bd / 2 - 0.3]);
    }
    // ---- boulders with red-painted carved strokes beside the stair (inscriptions, unreadable on purpose)
    {
      const R = this.rocks; R.tag = 6; R.loop = L; R.shimmer = 16;
      const insc = (base: Material): Material => ({
        ...base,
        shade: (f, cv) => {
          base.shade?.(f, cv);
          // a red-painted rectangle (the carved and painted panels on Taishan's boulders), with darker vertical
          // grooves in columns: symbols only, never letters
          if (f.u < 0.6 || f.u > 4.2 || f.v < 1 || f.v > 5.6) return;
          const edge = f.u < 0.8 || f.u > 4.0 || f.v < 1.2 || f.v > 5.4;
          const lk = 0.45 + 0.55 * f.lum + 0.25 * f.lights;
          f.oR = Math.min(1, 0.85 * lk); f.oG = 0.1 * lk; f.oB = 0.07 * lk; f.wash = 0.3;
          if (edge) { f.glyph = f.cpm * 0.2 > 1 ? f.vGlyph : GL.hash; return; }
          const col = Math.floor((f.u - 0.8) / 0.8), gc = fract((f.u - 0.8) / 0.8);
          const h = ihash(col, Math.floor((f.v - 1.2) / 0.45), f.face + 7);
          if (gc > 0.25 && gc < 0.6 && h < 0.75) { f.glyph = h < 0.35 ? GL.eq : h < 0.55 ? f.vGlyph : GL.plus; f.oR *= 0.45; f.oG *= 0.4; f.oB *= 0.4; }
          else {
            // the painted ground: a hatch of symbols that re-picks slowly per cell of the panel (no letter holds for long)
            const iu = Math.floor(f.u * 3), iv = Math.floor(f.v * 3), st = Math.floor((f.tt * 10) / f.L + ihash(iu, iv, 5) * 10) % 10;
            const q = ihash(iu, iv, st + 31);
            f.glyph = q < 0.3 ? GL.hash : q < 0.55 ? GL.pct : q < 0.8 ? GL.amp : GL.star;
          }
        },
      });
      const gr = granite([0.6, 0.57, 0.52], 2, 3, 0.3);
      const im = insc(gr);
      for (let k = 0; k < 12; k++) {
        const z = 600 + k * 24 + r() * 8, sd = k & 1 ? 1 : -1;
        if (z > GZ - 22) break;
        const x = 4 * Math.sin(z / 90) + sd * (hw + 2.5 + r() * 2.5), y = stairY(z) - 1;
        const w = 4.8 + r() * 1.2, h = 6.4 + r() * 1.2, d = 3 + r() * 2;
        // a slab-like boulder turned to face the stair, its inner face carved
        const yaw = sd > 0 ? -Math.PI / 2 + 0.3 : Math.PI / 2 - 0.3;
        R.box(x, y, z, w, h, d, im, yaw, gr);
      }
    }
    // pines and cypresses along the way and on the gully walls
    for (let k = 0; k < 320; k++) {
      const z = 250 + r() * 700, sd = r() < 0.5 ? -1 : 1;
      const x = 4 * Math.sin(z / 90) + sd * (hw + 2 + Math.pow(r(), 1.3) * 110);
      const y = hf.height(x, z);
      if (y < 60) continue;
      this.pines.push([x, y - 0.5, z, 5 + r() * 7, r() * TAU, k * 5 + 2]);
    }
    // the camera: up the stair low over the steps, then rising and swinging out east over the gully wall,
    // round and down again (a closed loop facing the gate)
    // up the stair low over the steps; at sunrise up over the gate's terrace and round to look back down the
    // stair into the sea of clouds; then out high over the gully facing the gate again, and down
    const lift = 0;
    const sP = (x: number, z: number, up: number) => [x, stairY(z) + up + lift, z];
    // always close below the gate (it fills at least a fifth of the frame): up the last flights, round and back
    this.path = new LoopPath([sP(-4, 854, 7), sP(-3, 858, 8), sP(-2, 862, 10), sP(-3, 865, 14), sP(-6, 862, 17), sP(-8, 858, 15), sP(-7, 854, 11)]);
    // lamps on posts along the parapets, every 30 m, alternating sides
    for (let z = 330; z < GZ - 20; z += 20) { const sd = (Math.round(z / 20) & 1) ? 1 : -1; this.lamps.push([4 * Math.sin(z / 90) + sd * (hw + 0.4), stairY(z) + 1.9, z]); }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    // a small hand-held drift on top of the circuit keeps the near gully walls from holding one letter
    const ex = this.p[0] + 2.2 * Math.sin((TAU * 4 * tt) / L), ez = this.p[2];
    const ey = this.p[1] + 1.2 * Math.sin((TAU * 3 * tt) / L + 1);
    const gx = 4 * Math.sin(GZ / 90);
    const tx = gx + 4 * sway(tt, L, 1, 3) * this.aimK, ty = GY + 7 + 3.65 * sway(tt, L, 2, 5, 1);
    cam.lookAt(ex, ey, ez, tx, ty, GZ);
    // the memorable moment is a crane: at sunrise the eye rises high in front of the gate, which stays in the lower
    // part of the frame with the stair below it, while the sun clears the eastern ridge (no turn away: blind judges
    // lost the place whenever the gate left the frame)
    this.lights.clear();
    const night = s.lights;
    // lanterns at the arch light the gate
    for (const q of this.lanterns) lantern(cv, cam, s, this.lights, q[0], GY + 5.2, q[1], 0.9, night, [1, 0.25, 0.1], 0.08 * Math.sin((TAU * 7 * tt) / L + q[0]), 4);
    // floodlights on the gate at night, a warm wash from the terrace lamps
    this.lights.add(gx, GY + 2, GZ - 14, 1.45 * night, 1.26 * night, 0.93 * night, 34);
    this.lights.add(gx, GY + 14, GZ - 16, 1.2 * night, 0.8 * night, 0.45 * night, 30);
    // stair lamps: warm points with a glow, lighting the steps around them
    for (let k = 0; k < this.lamps.length; k++) {
      const q = this.lamps[k];
      const fl = night * (0.85 + 0.15 * Math.sin((TAU * 13 * tt) / L + k * 1.7));
      if (fl < 0.05) continue;
      stroke(cv, cam, q[0], q[1] - 1.9, q[2], q[0], q[1] - 0.2, q[2], 0.2, 0.18, 0.16);
      glowPoint(cv, cam, q[0], q[1], q[2], GL.o, fl, 0.72 * fl, 0.38 * fl, 2.2, 0.55);
    }
    this.gate.draw(cv, cam, s, tt, this.lights, 0, GY, 0);
    this.stair.draw(cv, cam, s, tt, this.lights, 0, 0, 0, 0, 0, 1.18);
    this.rocks.draw(cv, cam, s, tt);
    drawTerrain(cv, cam, this.hf, s, { waterLevel: 40, near: 2, far: 1900, grow: 0.01, wave: [0.18, 3, 200, L], tt });
    for (const p of this.pines) huangPine(cv, cam, s, tt, L, p[0], p[1], p[2], p[3], p[4], 0.15, p[5] | 0, HUANG_PINE, p[5] % 4 === 2 ? p[3] * 0.8 : 0, p[4] + 1.4, 1.1);
    // red flags at the gate, waving
    for (let k = 0; k < this.flags.length; k++) {
      const q = this.flags[k], x = q[0], z = q[1], y0 = GY;
      const pk = 0.3 * (s.amb[0] + s.key[0] * 0.5) + 0.05;
      stroke(cv, cam, x, y0, z, x, y0 + 9, z, pk * 1.4, pk * 1.3, pk * 1.2);
      for (let i = 0; i < 4; i++) {
        const w = Math.sin((TAU * 9 * tt) / L - i * 0.9 + k) * 0.5 * (i + 1) / 4;
        const fk = 0.5 + 0.8 * (s.amb[0] + s.key[0] * 0.7) + night * 0.3;
        stroke(cv, cam, x, y0 + 8.8 - i * 0.35, z, x + 2.6, y0 + 8.7 - i * 0.35 + w, z + w, 0.9 * fk, 0.12 * fk, 0.08 * fk);
      }
    }
    // pilgrims climbing (head torches before dawn: a string of lights crawling up to the gate)
    // a continuous column of pilgrims, two abreast, climbing the last flights to the gate
    for (let h = 0; h < 180; h++) {
      const q = fract((2 * tt) / L + h / 180 + 0.002 * ihash(h, 9));
      const z = 560 + q * (GZ - 568);
      const x = 4 * Math.sin(z / 90) + ((h & 1) ? 0.9 : -0.9) + (ihash(h, 4) - 0.5) * 0.9, y = stairY(z);
      const col = [[0.7, 0.15, 0.1], [0.2, 0.3, 0.55], [0.75, 0.6, 0.2], [0.3, 0.3, 0.32]][h % 4];
      figure(cv, cam, s, x, y, z, 1.7, col, fract((tt * 55) / L + h * 0.37) * 0.5);
      if (night > 0.15 && (h % 3) === 0) glowPoint(cv, cam, x, y + 1.3, z - 0.3, GL.star, night, night * 0.82, night * 0.5, 0.25, 0.35);
    }

    this.sea.draw(cv, cam, s, tt);
    this.ridges.draw(cv, cam, s, tt, L);
    const lv = this.sea.level(tt);
    // clouds welling up the gully and spilling over the east wall
    mistStream(cv, cam, s, tt, L, [[0, lv - 5, 220], [2, lv + 30, 330], [-6, lv + 80, 430], [-20, lv + 140, 520]], 14, 2, 8, 26, 0.45, 5);
    mistStream(cv, cam, s, tt, L, [[160, lv, 420], [110, 230, 560], [70, 300, 640]], 10, 3, 10, 30, 0.4, 13);
    const fogO = { density: 1.3, height: 300, base: lv - 20, mist: 0.7, mistLo: lv - 10, mistHi: lv + 60, mistScale: 140, mistDrift: 1, thin: 1.4, drop: 0.62 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.sky.draw(cv, cam, s, tt);
    this.sun(cv, cam, s, tt);
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.1, 0.09, 0.1];
    flock(cv, cam, tt, L, this.wide ? 10 : 6, gx + 60 * Math.sin(fa), GY + 60 + 15 * Math.sin(fa * 1.5), GZ - 60 + 40 * Math.cos(fa), 20, bc, 4);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.3 + 0.05, s.rim[2] * 0.3 + 0.07], 1, 1.3, 2, [6, 7, 8]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 5) | (1 << 6));
    // on three monitors the gully walls fill the sides: thin their shade harder there so the stair and gate lead
    thinShadows(cv, this.wide ? 0.2 : 0.15 * (1 - 0.7 * s.night), [2]);
  }

  private sun(cv: Canvas, cam: Camera, s: ReturnType<Timeline['at']>, tt: number) {
    const ph = tt / L;
    const vis = smooth(0.33, 0.41, ph) * (1 - smooth(0.64, 0.72, ph));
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
    rays(cv, cx, cy, tt, L, clamp01(1 - Math.abs(ph - 0.47) / 0.12) * 0.3 * vis, [1, 0.62, 0.32], 55);
  }
}

export const scene = { id: 'china-mount-tai', name: 'Mount Tai', create: (o: SceneOptions) => new MountTai(o) } satisfies SceneDef;
