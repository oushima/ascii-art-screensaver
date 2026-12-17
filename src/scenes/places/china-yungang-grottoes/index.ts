// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Yungang Grottoes, Datong; fetched: Wikipedia "Yungang Grottoes", UNESCO
// document 151592, China Highlights, Lonely Planet and Frommers pages; recalled from photographs: the Buddha's
// features, colours, the park in front):
// - A sandstone cliff about 800 m long and 10-18 m high on the south face of the Wuzhou hills, warm buff to
//   ochre, cut with 53 major caves (doors with a window above) and about 51,000 niches of small seated Buddhas;
//   a Ming fort's rammed-earth wall and gate stand on the hill (left out here: in frame they read as a city wall).
// - Cave 20 (one of the five Tanyao caves, 460s): its front wall and ceiling collapsed long ago, so the 13.7 m
//   seated Buddha sits in the open air: very broad shoulders, robe over the left shoulder, hands in meditation,
//   long ears, an ushnisha of curls, a strong nose and thin moustache, a great flame mandorla carved with rows of
//   small seated Buddhas and flying apsaras; a standing Buddha remains on the east (viewer's left) side; the
//   lower body is weathered.
// - Caves 5 and 6 are fronted by four-storey wooden buildings (1651, some sources 1621): red timber, grey-green
//   tiled eaves with upturned corners (here 25-65 m east of Cave 20, nearer than in reality so they share the
//   panorama on wide screens: a stated simplification).
// - All carvings were once painted; worn traces of red, blue-green and ochre remain in the niches.
// - The cliff faces south, so the golden sun lights it all day: golden hour, sunset, then lamps and a floodlit
//   Buddha at night. Life: dust motes in the light, swallows, lamplight flicker, a few visitors.
//   Camera: a slow closed push from the plaza up to the Buddha's face and back out along the cliff.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, type Mood } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Mesh, Lights, Material, mat } from '../kit/mesh.js';
import { glazedTile, hipRoof, lattice, paving, skirt, bracketBand } from '../kit/arch.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { figure, lantern, smoke, stroke } from '../kit/cast.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, noise } from '../kit/core.js';
import { Carving, CARVE_RAMP, birds, PART, nicheTex, seatedBuddha, standingFigure } from '../kit/c05-buddha.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const sym = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) - 32));
// sandstone grain without horizontal letters (rows of dashes read as brick): points, curls and soft blots
const SAND = sym(".,'`:;!*o%&@");
const AW = 12, AD = 9, ABW = 9.5; // Cave 20's alcove: half width at the front, depth, half width at the back
const FAC = [-79, 76]; // flanking (moved from their real places so both sides frame the Buddha) // the wooden facades of Caves 5 and 6
const cliffH0 = (x: number) => 16 + 5 * fbm(x / 40 + 1, 0.3) + 3 * (fbm(x / 7, 2.2) - 0.5) * 2 + (Math.abs(x) < 30 ? 3 * (1 - Math.abs(x) / 30) : 0);
let CH: Float32Array | null = null; // tabulated on first use (the face shader calls it per cell)
const cliffH = (x: number) => {
  if (!CH) { CH = new Float32Array(1601); for (let i = 0; i <= 1600; i++) CH[i] = cliffH0(i - 800); }
  const f = Math.min(1599.999, Math.max(0, x + 800)), i = Math.floor(f);
  return CH[i] + (CH[i + 1] - CH[i]) * (f - i);
};
const faceZ = (x: number) => 1.4 * (fbm(x / 25, 5.1) - 0.5) * 2;
/** Other caves along the face: door (and a window above it) at x, width. */
// slot k sits near x = -520 + 44 k (null where Cave 20 or the facades stand), so a cell checks only its own slot
const CAVES: (number[] | null)[] = [];
for (let k = 0; k < 26; k++) { const x = -520 + k * 44 + 12 * Math.sin(k * 2.3); CAVES.push(Math.abs(x) > 26 && Math.abs(Math.abs(x) - 27) > 14 ? [x, 3.2 + 1.5 * ((k * 7) % 3) / 2] : null); }

const GOLD: Mood = { ...MOODS.golden, sunElev: 10, key: [1.35, 0.92, 0.55], amb: [0.2, 0.18, 0.2], horizon: [0.45, 0.32, 0.22], fog: [0.46, 0.38, 0.3], fogDensity: 0.0012 };
const SUNSET: Mood = { ...MOODS.sunset, key: [1.2, 0.56, 0.3], exposure: 1.05 };
const DUSK: Mood = { ...MOODS.dusk, key: [0.55, 0.4, 0.45], amb: [0.12, 0.1, 0.17], lights: 1, exposure: 1.2 };
const NIGHT: Mood = { ...MOODS.night, key: [0.3, 0.34, 0.5], amb: [0.05, 0.06, 0.11], lights: 1, exposure: 1.35 };
const DAWN: Mood = { ...MOODS.dawn, key: [1.05, 0.68, 0.5], amb: [0.16, 0.15, 0.22], fogDensity: 0.0016 };

class Yungang implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: SUNSET }, { at: 0.07, mood: DUSK }, { at: 0.15, mood: NIGHT }, { at: 0.38, mood: NIGHT },
    { at: 0.46, mood: DAWN }, { at: 0.54, mood: GOLD }, { at: 0.88, mood: GOLD },
  ], L, 160, 200, 36, 0.6);
  private sky: Sky;
  private cliff = new Mesh();
  private build = new Mesh();
  private hf: Heightfield;
  private flora = new Flora();
  private buddha = new Carving();
  private lights = new Lights(32);
  private path: LoopPath;
  private p = new Float64Array(6);
  private lamps: number[][] = [];
  private aim: number; private back: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 40, minHFov: 38, minVFov: 34 });
    this.aim = byAspect(this.cam.aspect, 0.95, 0.8);
    this.back = byAspect(this.cam.aspect, -14, 0);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 500, cover: 0.32, drift: 1, gain: 0.6 }], moonSize: 2.5 });
    // ---- the cliff: sandstone with niches of small Buddhas, cave doors and windows, worn paint
    const C = this.cliff;
    C.tag = 4; C.loop = L; C.shimmer = 60; C.wave = [0.16, 3, 60, L];
    const face: Material = mat([0.4, 0.3, 0.21], SAND, {
      wash: 0.16, dither: 1.1,
      shade: (f) => {
        const x = f.x, y = f.y;
        if (Math.abs(x) < AW) { f.discard = true; return; }
        // caves: a door with a window above, dark inside, lamp-lit at night
        const k0 = Math.round((x + 520) / 44);
        for (let k = Math.max(0, k0 - 1); k <= Math.min(CAVES.length - 1, k0 + 1); k++) {
          const q = CAVES[k];
          if (!q) continue;
          const dx = x - q[0], hw = q[1] / 2;
          if (Math.abs(dx) > hw + 0.5) continue;
          const door = Math.abs(dx) < hw && y < 6.5, win = Math.abs(dx) < hw * 0.75 && y > 8.4 && y < 11;
          if (door || win) {
            const lit = f.lights * (0.8 + 0.2 * Math.sin((TAU * (5 + (k % 4)) * f.tt) / f.L + k));
            const b = 0.04 + lit * (door ? 0.4 : 0.6) * (0.6 + 0.4 * ihash(Math.floor(y * 2), Math.floor(dx * 2), k));
            f.oR = 0.05 + b; f.oG = 0.04 + b * 0.68; f.oB = 0.03 + b * 0.38;
            f.glyph = lit > 0.3 ? (ihash(Math.floor(y), k) < 0.5 ? GL.colon : GL.plus) : 0;
            f.wash = 0.1 + lit * 0.45;
            return;
          }
          if (y < 11.6 && Math.abs(dx) > hw - 0.05) { f.glyph = (Math.floor((f.tt * 8) / f.L + ihash(Math.floor(y), k)) & 1) ? f.vGlyph : GL.colon; f.oR *= 0.75; f.oG *= 0.72; f.oB *= 0.7; return; }
          break;
        }
        // the thousand-Buddha walls: rows of tiny niches with traces of red, blue-green and ochre paint
        const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5);
        const ph = Math.floor((f.tt * 10) / f.L + ihash(uc, vc, 93)) % 10;
        // the recess letter changes now and then (object-anchored, staggered): no niche holds one letter for long
        if (y > 1.2 && y < cliffH(x) - 2.5 && nicheTex(f, 1.1 + 0.4 * ihash(Math.floor(y / 1.4), 3), 1.4, 1.2, cliffH(x) - 2.5, 0.72, 1.1, Math.floor(x / 37), ihash(uc, vc, 140 + ph) < 0.5 ? GL.colon : GL.dot)) {
          const hu = ihash(Math.floor(x / 1.3), Math.floor(y / 1.4), 17);
          if (hu < 0.1) { f.oR *= 1.15; f.oG *= 0.75; f.oB *= 0.65; } else if (hu < 0.16) { f.oR *= 0.75; f.oG *= 1.0; f.oB *= 1.1; }
        }
        // horizontal sandstone strata: soft wavy bands of tone (no vertical joints, so they never read as brick)
        // weathering: darker blotches and scoured hollows in the sandstone (a natural face, not masonry)
        if (noise(x / 6, y / 5) > 0.64) { f.oR *= 0.7; f.oG *= 0.68; f.oB *= 0.66; }
        // pores that come and go slowly (object-anchored, staggered)
        if (ihash(uc, vc, 91 + ph) < 0.3) f.glyph = 0;
        if (f.lum < 0.3 && ihash(uc, vc, 77) < (0.3 - f.lum) * 6) f.glyph = 0;
      },
    });
    const top = mat([0.6, 0.47, 0.32], SAND, { wash: 0.1 });
    for (let x = -700; x < 700; x += 5) {
      const x1 = x + 5, h0 = cliffH(x), h1 = cliffH(x1), z0 = faceZ(x), z1 = faceZ(x1);
      C.quad([x, 0, z0], [x1, 0, z1], [x1, h1, z1], [x, h0, z0], face);
      C.quad([x, h0, z0], [x1, h1, z1], [x1, h1 + 0.8, z1 + 10], [x, h0 + 0.8, z0 + 10], top);
    }
    // Cave 20's open alcove: back wall with the mandorla (carved), splayed side walls, the broken ceiling lip
    const alc: Material = mat([0.44, 0.39, 0.32], SAND, { wash: 0.12, dither: 1.7, emit: [0.13, 0.109, 0.086], shade: (f) => { const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5), ph = Math.floor((f.tt * 10) / f.L + ihash(uc, vc, 93)) % 10; if (ihash(uc, vc, 91 + ph) < 0.38 + Math.max(0, 0.25 - f.lum)) f.glyph = 0; } });
    const hb = cliffH(0) - 2;
    C.quad([-ABW, 0, AD], [ABW, 0, AD], [ABW, hb, AD], [-ABW, hb, AD], alc);
    C.quad([-AW, 0, 0], [-ABW, 0, AD], [-ABW, hb, AD], [-AW, hb, 0], alc);
    C.quad([ABW, 0, AD], [AW, 0, 0], [AW, hb, 0], [ABW, hb, AD], alc);
    // The ceiling of Cave 20 has collapsed, leaving the sandstone Buddha exposed to daylight.
    // the plaza in front: stone paving, a stepped dais and a bronze incense burner
    C.quad([-90, 0.02, -120], [90, 0.02, -120], [90, 0.02, -1], [-90, 0.02, -1], paving([0.28, 0.25, 0.21], 1.6), 5);
    C.box(0, 0, 4, 22, 0.8, 9, mat([0.5, 0.4, 0.28], SAND, { wash: 0.1, dither: 1.5, shade: (f) => { if (fract(f.u / 1.2) < 0.1) f.glyph = f.vGlyph; else if (ihash(Math.floor(f.u * f.cpm), Math.floor(f.v * f.cpm * 1.5), Math.floor((f.tt * 14) / f.L + ihash(Math.floor(f.u * 3), 5)) % 14) < 0.35) f.glyph = 0; } }));
    // (the Ming fort's earthen wall on the hill is left out: in frame it read as a city wall)
    // ---- the carvings of Cave 20: the seated Buddha with its mandorla, the standing Buddha to the east
    const B = this.buddha;
    B.tag = 7; B.shimmer = 60; B.pores = 0.055;
    B.mats[0] = { albedo: [0.84, 0.78, 0.67], ramp: CARVE_RAMP, wash: 0.24, emit: [0.08, 0.067, 0.05] };
    const robe = B.addMat({ albedo: [0.74, 0.69, 0.60], ramp: CARVE_RAMP, wash: 0.16 });
    const halo = B.addMat({ albedo: [0.38, 0.29, 0.20], ramp: CARVE_RAMP, wash: 0.13 });
    const worn = B.addMat({ albedo: [0.62, 0.47, 0.32], ramp: CARVE_RAMP, wash: 0.14 });
    seatedBuddha(B, { h: 13.7, y: 0.8, z: 0.8, shoulders: 0.31, head: 0.15, ears: 1.25, throne: 0, halo: 0.19, mandorla: 0.74, robe, haloMat: halo, body: 0 });
    // the robe over the left shoulder: a broad drape across the chest
    B.ell(1.8, 0.8 + 13.7 * 0.5, 0.8 + 13.7 * 0.42 * 0.36, 3.6, 13.7 * 0.12, 1.4, robe, PART.robe);
    // the weathered lap: worn, broken stone in front of the legs
    B.ell(-3.4, 1.6, 0.8 + 13.7 * 0.42 * 0.95, 2.2, 1.4, 1.0, worn, PART.plain);
    standingFigure(B, { h: 9.5, x: -8.2, z: 0.4, kind: 'disciple', haloMat: halo, lean: 0.2 });
    B.place(0, 0, AD, Math.PI);
    // ---- the four-storey wooden buildings in front of Caves 5 and 6
    const T = this.build;
    T.tag = 5; T.loop = L; T.shimmer = 20;
    const tile = glazedTile([0.26, 0.36, 0.3]);
    const red = mat([0.6, 0.15, 0.08], sym(".:;!|1]#"), { wash: 0.18, shade: (f) => { if (fract(f.u / 2.6) < 0.14) f.glyph = f.vGlyph; } });
    const win = lattice([0.5, 0.14, 0.08], [1, 0.66, 0.3], 0.45);
    const br = mat([0.16, 0.4, 0.36], sym(".:|=#"), { wash: 0.12, shade: (f) => { const q = fract(f.u / 1.1); f.glyph = q < 0.2 ? GL.pipe : q < 0.6 ? GL.hash : GL.eq; } });
    for (const fx of FAC) {
      const zf = faceZ(fx);
      let y = 0;
      for (let k = 0; k < 4; k++) {
        const w = 17 - k * 1.6, d = 7 - k * 0.6, h = k === 0 ? 5 : 3.6;
        T.box(fx, y, zf - d / 2 + 0.5, w, h, d, red, 0, null);
        T.quad([fx - w * 0.3, y + h * 0.2, zf - d + 0.45], [fx + w * 0.3, y + h * 0.2, zf - d + 0.45], [fx + w * 0.3, y + h * 0.85, zf - d + 0.45], [fx - w * 0.3, y + h * 0.85, zf - d + 0.45], win);
        bracketBand(T, fx, zf - d / 2 + 0.5, w + 0.3, d + 0.3, y + h, y + h + 0.45, br);
        if (k < 3) skirt(T, fx, zf - d / 2 + 0.5, 0, w + 4.4, d + 4.4, w * 0.9, d * 0.9, y + h + 0.2, y + h + 2, tile, tile, 1.4, 1.6);
        y += h + (k < 3 ? 1.9 : 0.45);
      }
      hipRoof(T, { cx: fx, cz: zf - 2.4, w: 16, d: 8.5, eaveY: y, ridgeY: y + 4.6, ridge: 6, tile, ridgeMat: tile, chiwen: 1.1, beasts: 3, sweep: 1.7, upturn: 1.5 }, 0.45);
      this.lamps.push([fx - 5, 2.8, zf - 9], [fx + 5, 2.8, zf - 9]);
    }
    // ---- ground: the plaza and park in front, the plateau behind the cliff
    const hf = new Heightfield(512, 8, -2048, -1400);
    this.hf = hf;
    hf.each((x, z) => {
      if (z < 12 || (Math.abs(x) < AW + 4 && z < AD + 12)) return -0.2 + (z < -130 ? Math.min(6, (-130 - z) * 0.02) * fbm(x / 90, z / 90) : 0);
      return cliffH(x) + 0.6 + Math.min(30, (z - 12) * 0.05) + 6 * fbm(x / 200, z / 200);
    });
    hf.paint([{ ...TERRAIN_MATS.grass, albedo: [0.32, 0.36, 0.2] }, { ...TERRAIN_MATS.sand, albedo: [0.58, 0.46, 0.3] }], (_x, z) => (z > 12 ? 1 : 0), 0.25);
    this.flora.tag = 6;
    for (let k = 0; k < 120; k++) {
      const x = -600 + k * 10 + ihash(k, 1) * 6, z = -34 - ihash(k, 2) * 60;
      if (Math.abs(x) < 30 && z > -80) continue;
      if (ihash(k, 4) < 0.4) continue;
      this.flora.add(ihash(k, 3) < 0.5 ? 'pine' : 'broadleaf', x, 0, z, 6 + 5 * ihash(k, 5), 0, k);
    }
    // the camera: from the plaza up to the Buddha's face, then back out along the cliff to the east and round
    // a small frontal orbit 30-38 m from the Buddha: head to knees always fill most of the frame
    this.path = new LoopPath([[-10, 5, -31], [-7, 6, -29], [2, 7.4, -33], [7, 6, -36], [-2, 4, -38]]);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2] - this.back;
    // look at the Buddha (the face when near, the whole figure when far), wandering a little
    const tx = -2 + ex * (1 - this.aim) + 2.5 * sway(tt, L, 2, 3, 0.3);
    const ty = 11.4 + 1.05 * sway(tt, L, 1, 3, 1.1);
    cam.lookAt(ex, ey, ez, tx, ty, AD);
    const night = s.lights;
    this.lights.clear();
    // the floodlit Buddha, with a slow shifting of lamplight; lamps on the plaza
    const fl = 0.76 + 0.24 * Math.sin((TAU * 5 * tt) / L) * Math.sin((TAU * 11 * tt) / L + 0.7);
    this.lights.add(-5, 1.5, -2, 1.3 * night * fl, 0.85 * night * fl, 0.35 * night * fl, 30);
    this.lights.add(5, 1.5, -2, 0.8 * night * fl, 0.5 * night * fl, 0.19 * night * fl, 30);
    this.lights.add(0, 8, -14, 1.1 * night, 0.75 * night, 0.28 * night, 34);
    for (let k = 0; k < this.lamps.length; k++) {
      const q = this.lamps[k];
      lantern(cv, cam, s, k % 2 === 0 ? this.lights : null, q[0], q[1], q[2], 0.8, night, [1, 0.28, 0.12], 0.07 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k), k);
      stroke(cv, cam, q[0], 0, q[2], q[0], q[1] - 0.4, q[2], 0.2, 0.15, 0.1);
    }
    this.cliff.draw(cv, cam, s, tt, this.lights);
    this.build.draw(cv, cam, s, tt, this.lights);
    this.buddha.draw(cv, cam, s, tt, L, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 700, 0.85);
    drawTerrain(cv, cam, this.hf, s, { near: 2, far: 1600, grow: 0.03, tag: 2, wave: [0.15, 2, 200, L], tt });
    // carved flying apsaras on the upper mandorla: dim relief outlines that catch the light
    this.apsaraRelief(s.key, night);
    // visitors on the plaza by day
    const day = 1 - s.night;
    if (day > 0.25) for (let k = 0; k < 8; k++) {
      const x = 40 * Math.sin(TAU * (tt / L + ihash(k, 4)) * (k & 1 ? 1 : -1)), z = -16 - 18 * ihash(k, 5);
      figure(cv, cam, s, x, 0, z, 1.65, [0.18 + 0.4 * ihash(k, 6), 0.14, 0.13 + 0.2 * ihash(k, 7)], fract((tt * 30) / L + ihash(k, 8)));
    }
    // incense from the burner
    atmosphere(cv, cam, s, tt, L, { density: 0.8, height: 140, mist: 0.3, mistLo: 0, mistHi: 8, mistScale: 90, mistDrift: 2 }, false);
    this.sky.draw(cv, cam, s, tt);
    if (day > 0.3) birds(cv, cam, tt, L, 9, 30 * Math.sin((TAU * 2 * tt) / L), 26 + 3 * Math.sin((TAU * 3 * tt) / L), -6, 18, [0.14, 0.1, 0.08], 4);
    this.motes(tt, s.key, day, night);
    atmosphere(cv, cam, s, tt, L, { density: 0.8, height: 140, mist: 0.3, mistLo: 0, mistHi: 8, mistScale: 90, mistDrift: 2 });
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.24 + 0.05, s.rim[2] * 0.2 + 0.05], 1, 1.12, 4, [6, 2]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 5) | (1 << 7));
  }

  /** Two flying figures carved high on the mandorla, as dim relief strokes fixed to the rock. */
  private apsaraRelief(key: number[], night: number) {
    const cv = this.cv, cam = this.cam, z = AD - 0.25;
    const k = 0.18 + 0.2 * (key[0] + key[1]) * 0.5 + 0.15 * night;
    const R = 0.7 * k, G = 0.52 * k, B = 0.34 * k;
    for (const sx of [-1, 1]) {
      const x0 = sx * 7.2, y0 = 16.2;
      // body, trailing legs, reaching arm, and a ribbon arcing over
      stroke(cv, cam, x0, y0, z, x0 - sx * 1.6, y0 - 0.5, z, R, G, B);
      stroke(cv, cam, x0 - sx * 1.6, y0 - 0.5, z, x0 - sx * 2.4, y0 + 0.4, z, R, G, B);
      stroke(cv, cam, x0, y0, z, x0 + sx * 1.0, y0 + 0.6, z, R, G, B);
      for (let q = 0; q < 6; q++) {
        const a0 = q / 6, a1 = (q + 1) / 6;
        stroke(cv, cam, x0 - sx * 2.6 * a0, y0 + 0.9 + Math.sin(a0 * Math.PI) * 1.1, z, x0 - sx * 2.6 * a1, y0 + 0.9 + Math.sin(a1 * Math.PI) * 1.1, z, R * 0.9, G * 0.9, B * 0.9);
      }
    }
  }

  /** Dust motes drifting in the light in front of the cliff (world-anchored, periodic). */
  private motes(tt: number, key: number[], day: number, night: number) {
    const cv = this.cv, cam = this.cam;
    const n = Math.round((cv.cols * cv.rows) / 120);
    for (let i = 0; i < n; i++) {
      const a = ihash(i, 51), b = ihash(i, 52), c = ihash(i, 53);
      const q = fract((tt * (1 + (i % 3))) / L + a);
      const x = (b - 0.5) * 50 + 3 * Math.sin(TAU * q * 2 + i), z = -2 - c * 30, y = 1 + 18 * fract(q + ihash(i, 54));
      if (!cam.project(x, y, z)) continue;
      const v = Math.sin(Math.PI * q) * clamp01(1.4 - cam.sd / 60);
      if (v < 0.05) continue;
      const k = v * (0.25 * day * (key[0] + key[1]) * 0.5 + 0.35 * night);
      cv.putF(cam.sx, cam.sy, cam.sd, ihash(i, 55) < 0.7 ? GL.dot : GL.quote, 1.0 * k, 0.8 * k, 0.5 * k);
    }
  }
}

export const scene = { id: 'china-yungang-grottoes', name: 'Yungang Grottoes', create: (o: SceneOptions) => new Yungang(o) } satisfies SceneDef;
