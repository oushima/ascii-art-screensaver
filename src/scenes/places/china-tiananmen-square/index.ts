// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Tiananmen, the Gate of Heavenly Peace, seen from the square; facts from
// Wikipedia "Tiananmen", "Tiananmen Square", "Huabiao" and Palace Museum descriptions; sizes marked by eye):
// - ARCHITECTURE ONLY, by design: no people, no portrait, no emblem, no flags, no placards or any text.
// - The gate is 66 m long, 37 m deep and 32 m high: a massive red platform (about 13 m, by eye 120 m long) on a
//   white marble plinth, pierced by five arched passages (the middle one largest), carrying a timber tower of
//   nine bays by five under a double-eave hip-and-gable roof of yellow glazed tile, with vermilion columns and
//   a white marble balustrade round its terrace.
// - In front, the Golden Water River runs in a stone channel crossed by white marble bridges (five face the
//   passages); a pair of carved marble huabiao columns with cloud boards and a pair of stone lions stand before
//   them; then Chang'an Avenue and the broad, empty, grey-paved square with tall ornate lampposts.
// - Long red walls with yellow coping run east and west from the gate; old trees of the parks rise behind them.
// - Light: a red-gold sunset from the west, then floodlights switch on across the facade and the lampposts
//   light down the square, into a floodlit blue night; swifts wheel round the roof at dusk.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Water } from '../kit/water.js';
import { Mesh, Lights, Material, mat, cylinder } from '../kit/mesh.js';
import { balustrade, brackets, glazedTile, hall, lattice, marble, paving, ridgeTile, TILE_COLORS, vermilion, wall } from '../kit/arch.js';
import { Flora } from '../kit/flora.js';
import { flockLoop } from '../kit/china-temple-of-heaven-flock.js';
import { blob, glowPoint, stroke } from '../kit/cast.js';
import { TAU, clamp01, ihash, loopTime, smooth } from '../kit/core.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.08, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const BASE_W = 118, BASE_D = 40, BASE_H = 13;
const MOAT0 = -52, MOAT1 = -36; // the Golden Water River channel (z)
const AVE0 = -125, AVE1 = -70; // Chang'an Avenue (z)
const NIGHT = { ...MOODS.night, key: [0.3, 0.36, 0.55], amb: [0.07, 0.09, 0.16], horizon: [0.08, 0.07, 0.13], zenith: [0.012, 0.016, 0.05], exposure: 1.4 };

const fr = (x: number) => x - Math.floor(x);

/** The red platform: plastered red with a marble plinth and a faint course rhythm (keyed to the face). */
function platformRed(): Material {
  return mat([0.58, 0.1, 0.07], RAMP.plaster, {
    wash: 0.22,
    shade: (f) => {
      if (f.v < 1.6) { f.oR = Math.min(1, f.oR * 1.5 + 0.12); f.oG = Math.min(1, f.oG * 4 + 0.1); f.oB = Math.min(1, f.oB * 5 + 0.1); f.glyph = fr(f.u / 1.4) < 0.1 ? f.vGlyph : f.v > 1.3 ? GL.eq : f.glyph; return; }
      const p = 3.2;
      if (p * f.cpm >= 2) {
        if (fr(f.u / p + Math.floor(f.v / 1.6) * 0.5) < 0.06) { f.glyph = f.vGlyph; return; }
        if (fr(f.v / 1.6) < 0.08) { f.glyph = f.uGlyph; return; }
      }
      // plaster grain, slowly re-dithered and keyed to the face (a long plain wall never holds one letter)
      const uc = Math.floor(f.u * f.cpm), vc = Math.floor(f.v * f.cpm * 1.5);
      const st = Math.floor((f.tt * 24) / f.L + ihash(uc, vc, 2) * 24) % 24;
      const h = ihash(uc, vc, 11 + st);
      if (h < 0.22) f.glyph = GL.colon; else if (h < 0.4) f.glyph = GL.dot; else if (h < 0.5) f.glyph = GL.semi;
    },
  });
}

class Tiananmen implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.golden, exposure: 1.05 } }, { at: 0.14, mood: MOODS.sunset }, { at: 0.27, mood: { ...MOODS.dusk, exposure: 1.2 } },
    { at: 0.4, mood: { ...MOODS.blue, exposure: 1.3 } }, { at: 0.52, mood: NIGHT }, { at: 0.78, mood: NIGHT }, { at: 0.9, mood: { ...MOODS.dawn, exposure: 1.1 } },
  ], L, 235, 140, 34);
  private sky: Sky;
  private mesh = new Mesh();
  private far = new Mesh();
  private flora = new Flora();
  private water = new Water({ level: -1.2, body: [0.02, 0.04, 0.05], ripple: 0.35, scale: 5, streak: 0.8, reflect: 0.9, mask: (x, z) => (z > MOAT0 && z < MOAT1 && Math.abs(x) < 420 ? 1 : 0) });
  private lights = new Lights(56);
  private path: LoopPath;
  private p = new Float64Array(6);
  private lamps: number[][] = [];
  private top = 0;
  private aimY: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 30, minHFov: 50, minVFov: 24 });
    this.aimY = byAspect(this.cam.aspect, 20, 22);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 650, cover: 0.42, drift: 1, gain: 0.85 }, { alt: 450, scale: 260, cover: 0.2, drift: 2, gain: 0.5 }], moonSize: 2.3 });
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 30; m.wave = [0.25, 4, 80, L];
    const tile = glazedTile(TILE_COLORS.yellow, 0.5);
    const ridge = ridgeTile([0.95, 0.66, 0.16]);
    const red = platformRed();
    const dark = mat([0.03, 0.025, 0.03], RAMP.stone, { wash: 0.02, twoSided: true, shade: (f) => { if (f.lights > 0.2 && f.v < 0.6) { f.glyph = GL.dot; f.oR = 0.5 * f.lights; f.oG = 0.35 * f.lights; f.oB = 0.2 * f.lights; } } });
    const white = marble(0.6, 1.5, [0.88, 0.87, 0.82]);
    // ---- the platform with five arched passages
    m.box(0, 0, 0, BASE_W, BASE_H, BASE_D, red);
    const arches: number[][] = [[0, 7, 10.5], [-19, 5.6, 8.8], [19, 5.6, 8.8], [-36, 4.4, 7.2], [36, 4.4, 7.2]];
    for (const [ax, aw, ah] of arches) {
      const z = -BASE_D / 2 - 0.06, yb = ah - aw / 2;
      m.quad([ax - aw / 2, 0, z], [ax + aw / 2, 0, z], [ax + aw / 2, yb, z], [ax - aw / 2, yb, z], dark);
      for (let k = 0; k < 8; k++) {
        const a0 = Math.PI * (k / 8), a1 = Math.PI * ((k + 1) / 8);
        m.quad([ax, yb, z], [ax + Math.cos(a0) * aw / 2, yb + Math.sin(a0) * aw / 2, z], [ax + Math.cos(a1) * aw / 2, yb + Math.sin(a1) * aw / 2, z], null, dark);
      }
    }
    // the parapet and the yellow tile coping round the platform top, the white balustrade round the terrace
    const cop = glazedTile(TILE_COLORS.yellow, 0.4);
    wall(m, -BASE_W / 2, -BASE_D / 2 + 0.6, BASE_W / 2, -BASE_D / 2 + 0.6, BASE_H, 1.2, 1.2, red, cop);
    wall(m, BASE_W / 2 - 0.6, -BASE_D / 2, BASE_W / 2 - 0.6, BASE_D / 2, BASE_H, 1.2, 1.2, red, cop);
    wall(m, -BASE_W / 2 + 0.6, BASE_D / 2, -BASE_W / 2 + 0.6, -BASE_D / 2, BASE_H, 1.2, 1.2, red, cop);
    m.box(0, BASE_H, 2, 66, 1.6, 33, white);
    const rail = balustrade([0.95, 0.94, 0.9]);
    m.quad([-33, BASE_H + 1.6, -14.5], [33, BASE_H + 1.6, -14.5], [33, BASE_H + 2.7, -14.5], [-33, BASE_H + 2.7, -14.5], rail);
    // the tower: nine bays by five, double-eave hip-and-gable, yellow tile
    this.top = hall(m, { cx: 0, cz: 2, y0: BASE_H + 1.6, bays: 9, bayW: 6.2, depth: 24, colH: 7.6, roof: 'hipGable', eaves: 2, roofH: 7.4, overhang: 3, tile, ridgeMat: ridge, chiwen: 2.2, beasts: 9, sweep: 1.6, upturn: 1.8, doors: 9, porch: 2.4, wall: vermilion(1), column: mat([0.8, 0.14, 0.09], RAMP.timber, { wash: 0.2 }), door: lattice([0.36, 0.08, 0.05]), bracket: brackets() });
    // the long walls east and west
    for (const sx of [-1, 1]) wall(m, sx * BASE_W / 2, -6, sx * 700, -6, 0, 10, 2.4, red, cop);
    // ---- the Golden Water River and its bridges
    const stone = marble(0.8, 2.4, [0.6, 0.58, 0.55]);
    for (const sx of [-1, 1]) {
      // the channel walls (seen from the south: the far wall's face) and the paving each side of it
      m.quad([sx > 0 ? 0 : -420, -3, MOAT1], [sx > 0 ? 420 : 0, -3, MOAT1], [sx > 0 ? 420 : 0, 0, MOAT1], [sx > 0 ? 0 : -420, 0, MOAT1], stone);
    }
    const pave = paving([0.27, 0.26, 0.25], 1.3);
    for (let i = 0; i < 8; i++) {
      const x0 = -420 + i * 105;
      m.quad([x0, 0, MOAT1], [x0 + 105, 0, MOAT1], [x0 + 105, 0, -BASE_D / 2], [x0, 0, -BASE_D / 2], pave, 5);
      m.quad([x0, 0, AVE1], [x0 + 105, 0, AVE1], [x0 + 105, 0, MOAT0], [x0, 0, MOAT0], pave, 5);
    }
    for (const bx of [0, -19, 19, -36, 36, -62, 62]) {
      const w = bx === 0 ? 8 : Math.abs(bx) > 50 ? 5 : 6;
      const n = 8, z0 = MOAT0 - 2, z1 = MOAT1 + 2;
      for (let k = 0; k < n; k++) {
        const za = z0 + ((z1 - z0) * k) / n, zb = z0 + ((z1 - z0) * (k + 1)) / n;
        const ya = 1.3 * Math.sin((Math.PI * k) / n), yb = 1.3 * Math.sin((Math.PI * (k + 1)) / n);
        m.quad([bx - w / 2, ya, za], [bx + w / 2, ya, za], [bx + w / 2, yb, zb], [bx - w / 2, yb, zb], white);
        for (const sx of [-1, 1]) {
          const x = bx + sx * w / 2;
          const q = sx < 0 ? [[x, ya, za], [x, yb, zb], [x, yb + 1, zb], [x, ya + 1, za]] : [[x, yb, zb], [x, ya, za], [x, ya + 1, za], [x, yb + 1, zb]];
          m.quad(q[0], q[1], q[2], q[3], rail);
        }
      }
      // the arch face under the deck, seen from the square
      m.quad([bx - w / 2, -3, MOAT0 - 0.2], [bx + w / 2, -3, MOAT0 - 0.2], [bx + w / 2, 0.2, MOAT0 - 0.2], [bx - w / 2, 0.2, MOAT0 - 0.2], white);
    }
    // the huabiao pair: carved marble columns with cloud boards, a disc and a crouching beast on top
    for (const sx of [-1, 1]) {
      const hx = sx * 30, hz = MOAT0 - 10;
      m.box(hx, 0, hz, 4, 1.2, 4, white);
      for (const [x0, z0, x1, z1] of [[-2, -2, 2, -2], [2, -2, 2, 2], [2, 2, -2, 2], [-2, 2, -2, -2]]) m.quad([hx + x0, 1.2, hz + z0], [hx + x1, 1.2, hz + z1], [hx + x1, 2.2, hz + z1], [hx + x0, 2.2, hz + z0], rail);
      const carved = marble(0.35, 0.7, [0.92, 0.9, 0.85]);
      carved.shade = (f) => { const a = fr(f.v / 0.9 + f.u * 0.6); if (a < 0.25) f.glyph = GL.slash; else if (a < 0.4) f.glyph = GL.tilde; };
      cylinder(m, hx, hz, 1.2, 9.6, 0.55, 0.5, 8, carved, null);
      m.quad([hx - 1.1, 8.1, hz], [hx + 1.1, 8.1, hz], [hx + 0.8, 8.8, hz], [hx - 0.8, 8.8, hz], { ...white, twoSided: true });
      cylinder(m, hx, hz, 9.6, 9.9, 1.1, 1.1, 10, white, white);
    }
    // ---- the avenue and the square
    const asphalt = mat([0.06, 0.06, 0.065], RAMP.stone, { wash: 0.04, shade: (f) => { if (fr(f.u / 9) < 0.45 && Math.abs(fr(f.v / 3.75) - 0.5) < 0.05) { f.glyph = GL.dash; f.oR = Math.max(f.oR, 0.16); f.oG = Math.max(f.oG, 0.15); f.oB = Math.max(f.oB, 0.12); } else f.glyph = 0; } });
    const F = this.far;
    F.tag = 5; F.loop = L; F.shimmer = 20; F.wave = [0.2, 3, 150, L];
    for (let i = 0; i < 8; i++) {
      const x0 = -420 + i * 105;
      F.quad([x0, -0.02, AVE0], [x0 + 105, -0.02, AVE0], [x0 + 105, -0.02, AVE1], [x0, -0.02, AVE1], asphalt, 5);
      for (let j = 0; j < 6; j++) {
        const z0 = -900 + j * 129;
        F.quad([x0, 0, z0], [x0 + 105, 0, z0], [x0 + 105, 0, z0 + 129], [x0, 0, z0 + 129], pave, 5);
      }
    }
    // the colonnaded halls on the square's west and east sides (plain masses, far and dim)
    const hallStone = mat([0.5, 0.46, 0.4], RAMP.stone, { wash: 0.1, shade: (f) => { if (fr(f.u / 6) < 0.25 && f.v < 22) f.glyph = f.vGlyph; else if (f.lights > 0.3 && f.v > 6 && f.v < 20 && fr(f.u / 6) > 0.5 && fr(f.v / 4) > 0.5) { f.glyph = GL.eq; f.oR = 0.75 * f.lights; f.oG = 0.6 * f.lights; f.oB = 0.38 * f.lights; f.wash = 0.4; } } });
    F.box(-220, 0, -480, 170, 30, 300, hallStone, Math.PI / 2);
    F.box(220, 0, -480, 160, 28, 300, hallStone, Math.PI / 2);
    // the parks' old trees behind the long walls
    for (let k = 0; k < 220; k++) {
      const sx = k & 1 ? 1 : -1;
      const x = sx * (70 + ihash(k, 1) * 600), z = 12 + ihash(k, 2) * 160;
      this.flora.add(ihash(k, 3) < 0.6 ? 'cypress' : 'broadleaf', x, 0, z, 14 + ihash(k, 4) * 10, 0, k);
    }
    this.flora.colors = { leaf: [0.06, 0.14, 0.08], leaf2: [0.12, 0.2, 0.1], trunk: [0.2, 0.16, 0.12], flower: [1, 1, 1] };
    // lampposts: along the avenue's south side and down both sides of the square
    for (let k = 0; k < 9; k++) for (const sx of [-1, 1]) this.lamps.push([sx * (24 + k * 42), AVE0 - 4, 0]);
    for (let k = 0; k < 9; k++) for (const sx of [-1, 1]) this.lamps.push([sx * 70, AVE0 - 40 - k * 60, 1]);
    // the camera: a long slow loop up the square towards the gate and back, crane rising as it nears
    this.path = new LoopPath([[0, 12, -330], [30, 14, -250], [26, 18, -160], [0, 20, -128], [-26, 18, -160], [-30, 14, -250]]);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.path.at(tt / L, this.p);
    const tx = 30 * sway(tt, L, 2, 5, 0.4), ty = this.aimY + 5 * sway(tt, L, 3, 4, 1.3);
    cam.lookAt(this.p[0], this.p[1], this.p[2], tx, ty, 0);
    const ph = tt / L;
    this.lights.clear();
    // the moment: floodlights switch on bay by bay across the facade from the middle outwards, then hold
    const off = 1 - smooth(0.88, 0.94, ph);
    for (let k = 0; k < 9; k++) {
      const x = (k - 4) * 13, on = smooth(0.3 + Math.abs(k - 4) * 0.012, 0.31 + Math.abs(k - 4) * 0.012, ph) * off;
      this.lights.add(x, 1, -BASE_D / 2 - 14, 1.5 * on, 0.85 * on, 0.45 * on, 26);
      this.lights.add(x * 0.55, BASE_H + 3, -15, 1.4 * on, 1.0 * on, 0.55 * on, 20);
    }
    for (const sx of [-1, 1]) this.lights.add(sx * 30, 3, MOAT0 - 14, 0.9 * s.lights, 0.85 * s.lights, 0.8 * s.lights, 12);
    // lampposts: clusters of white globes, lit in a wave running away down the square
    for (let k = 0; k < this.lamps.length; k++) {
      const q = this.lamps[k];
      const d = q[2] === 0 ? Math.abs(q[0]) / 400 : 0.2 + Math.abs(q[1]) / 900;
      const on = smooth(0.27 + d * 0.06, 0.28 + d * 0.06, ph) * off * s.lights;
      const x = q[2] === 0 ? q[0] : q[0], z = q[1];
      // the post itself (dark) and the head of globes
      stroke(cv, cam, x, 0, z, x, 8.2, z, 0.14 + 0.25 * on, 0.13 + 0.22 * on, 0.12 + 0.18 * on);
      for (let j = 0; j < 5; j++) {
        const a = (TAU * j) / 5;
        glowPoint(cv, cam, x + Math.cos(a) * 0.9 * (j ? 1 : 0), 8.6 + (j ? 0 : 0.9), z + Math.sin(a) * 0.9 * (j ? 1 : 0), GL.o, 0.25 + 0.85 * on, 0.25 + 0.8 * on, 0.25 + 0.66 * on, on > 0.1 ? 1.6 : 0, 0.35);
      }
    }
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.far.draw(cv, cam, s, tt, this.lights);
    this.flora.draw(cv, cam, s, tt, L, 1400, 0.8);
    // stone lions before the bridges
    for (const sx of [-1, 1]) {
      const lx = sx * 12, lz = MOAT0 - 6;
      blob(cv, cam, s, lx, 1.9, lz, 1, [0.6, 0.58, 0.54], RAMP.stone, 70 + sx, 1.3, 0.45);
      blob(cv, cam, s, lx, 3.1, lz - 0.3, 0.6, [0.6, 0.58, 0.54], RAMP.stone, 72 + sx, 1, 0.4);
      blob(cv, cam, s, sx * 30, 10.4, MOAT0 - 10, 0.5, [0.85, 0.83, 0.78], RAMP.marble, 74 + sx, 1, 0.4); // the beast atop each huabiao
    }
    const fogO = { density: 0.8, height: 160, mist: 0.2, mistLo: 0, mistHi: 6, mistScale: 120, mistDrift: 1, thin: 1.1 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.water.draw(cv, cam, s, tt, L);
    this.sky.draw(cv, cam, s, tt);
    // swifts wheeling round the tower roof, a second loose flock higher up
    const a = (TAU * 3 * tt) / L;
    const dusk = 0.35 + 0.65 * clamp01(1 - Math.abs(ph - 0.25) * 4);
    const bc = s.night > 0.5 ? [0.5 * dusk, 0.52 * dusk, 0.62 * dusk] : [0.04, 0.04, 0.05];
    flockLoop(cv, cam, tt, L, cam.cyl ? 22 : 14, 45 * Math.sin(a), this.top + 6 + 4 * Math.sin(a * 2), 10 * Math.cos(a), 22, bc, 5);
    flockLoop(cv, cam, tt, L, 9, -80 * Math.cos(a / 3), this.top + 30, 40 * Math.sin(a / 3), 40, bc, 9);
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.3 + 0.05, s.rim[2] * 0.3 + 0.06], 1, 1.15, 4, [6]);
  }
}

export const scene: SceneDef = { id: 'china-tiananmen-square', name: 'Tiananmen Square', create: (o: SceneOptions) => new Tiananmen(o) };
