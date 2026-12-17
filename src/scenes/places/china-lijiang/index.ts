// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Lijiang Old Town / Dayan, Yunnan; facts from UNESCO "Old Town of Lijiang",
// Wikipedia "Jade Dragon Snow Mountain", Frommer's and Lonely Planet pages, and photographs):
// - The town's water comes from the Jade Spring at Black Dragon Pool and runs through it in narrow stone-walled
//   canals (3-4 m here) beside flagstone lanes, crossed by small single-arch stone bridges; weeping willows lean
//   over the water and red lanterns hang from the eaves; small candle lanterns are floated on the canals.
// - Naxi houses: two storeys of timber, shop boards below, carved lattice windows above, a pent roof between,
//   deep eaves, grey tile roofs whose ridge ends and eave corners turn up sharply, white-plastered gables with a
//   hanging-fish board (xuanyu) under the ridge end.
// - Wooden water wheels turn at the town's entrance (the reconstructed big wheels at the north gate).
// - Jade Dragon Snow Mountain rises north of the town: Shanzidou 5,596 m, about 3,200 m above the town, a long
//   serrated massif of 13 peaks with glaciers, snow all year. At its true distance (about 25 km) it stands only
//   about 7 degrees above the horizon; here it is drawn about twice as tall (main peak 14 degrees) so it reads
//   over the roofs, as it does in telephoto photographs of the canals.
// - Light: sunset alpenglow on the snow, a lantern-lit blue evening, a moonlit night, and a pink dawn.
// - Recalled, not fetched: the 25 km distance and the 13 peaks. One fetched guide says a single reconstructed wheel
//   stands at the entrance; three are drawn here as a group. The eye glides at roof height (8-10 m) along the canal
//   (the sheet says along the canal; at water level the roofs would hide the mountain).
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP } from '../kit/canvas.js';
import { Camera, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere } from '../kit/sky.js';
import { Frag, Lights, Material, mat } from '../kit/mesh.js';
import { archBridge, glazedTile, lattice, marble, paving, whitewash } from '../kit/arch.js';
import { Water, makeRings, addRing } from '../kit/water.js';
import { blob, figure, flock, glowPoint, lantern, stroke } from '../kit/cast.js';
import { wind } from '../kit/flora.js';
import { ChunkedMesh, lightRoof } from '../kit/china-wuzhen-town.js';
import { Massif } from './mountain.js';
import { TAU, clamp01, fract, ihash, loopTime, rng } from '../kit/core.js';

const L = 100;
const D = 165; // one stretch of the canal; the town repeats every D metres and the camera glides one per loop
const HW = 2; // half the canal width
const BANK = 1.0;
const LANE = 3.2; // the flagstone lane on the east side
const PAINT: PaintStyle = { near: 0.6, far: 0.55, rays: 0.06, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const BRIDGES = [D * 0.18, D * 0.52, D * 0.84];
const WHEEL = D * 0.66; // the water wheels on the west side
const cxAt = (z: number) => 1.6 * Math.sin((TAU * z) / D) + 0.8 * Math.sin((2 * TAU * z) / D + 2);
const slopeAt = (z: number) => 1.6 * (TAU / D) * Math.cos((TAU * z) / D) + 0.8 * ((2 * TAU) / D) * Math.cos((2 * TAU * z) / D + 2);
const fr = (x: number) => x - Math.floor(x);
const WARM = [1.0, 0.6, 0.28];

function sparse(m: Material, thr: number): Material {
  const sub = m.shade;
  return { ...m, shade: (f, cv) => { if (sub) sub(f, cv); if (f.lum < thr && f.wash < 0.3 && ihash(Math.floor(f.u * 3), Math.floor(f.v * 3), 5) < 0.75) f.glyph = 0; } };
}
/** Naxi shop front (ground floor): vertical shop boards, warm light between them at night. */
function shopFront(seed: number): Material {
  return mat([0.42, 0.24, 0.13], RAMP.timber, {
    wash: 0.1,
    shade: (f: Frag) => {
      const bay = Math.floor(f.u / 2.2), bu = fr(f.u / 2.2);
      if (fr(f.u / 0.38) < 0.2) f.glyph = f.vGlyph;
      const open = ihash(bay, seed, f.face) < 0.55;
      if (open && f.v > 0.2 && f.v < 2.4 && bu > 0.12 && bu < 0.88 && f.lights > 0.13) {
        const k = f.lights * (0.75 + 0.25 * Math.sin((TAU * 4 * f.tt) / f.L + bay * 1.9));
        f.oR = Math.min(1, f.oR * 0.3 + WARM[0] * k * 0.9); f.oG = Math.min(1, f.oG * 0.3 + WARM[1] * k * 0.85); f.oB = Math.min(1, f.oB * 0.3 + WARM[2] * k * 0.7);
        f.glyph = fr(f.u / 0.38) < 0.2 ? f.vGlyph : GL.colon; f.wash = 0.45;
      }
    },
  });
}

class Lijiang implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  private cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.golden, amb: [0.22, 0.2, 0.26], fogDensity: 0.003 } },
    { at: 0.15, mood: { ...MOODS.sunset, amb: [0.18, 0.15, 0.22], fogDensity: 0.003 } },
    { at: 0.29, mood: { ...MOODS.dusk, amb: [0.16, 0.15, 0.26], fogDensity: 0.003, exposure: 1.25 } },
    { at: 0.42, mood: { ...MOODS.blue, amb: [0.12, 0.15, 0.27], fogDensity: 0.003, exposure: 1.3 } },
    { at: 0.55, mood: { ...MOODS.night, key: [0.42, 0.48, 0.66], amb: [0.09, 0.11, 0.19], fogDensity: 0.004, exposure: 1.55 } },
    { at: 0.8, mood: { ...MOODS.blue, amb: [0.12, 0.15, 0.27], fogDensity: 0.003, exposure: 1.3 } },
    { at: 0.9, mood: { ...MOODS.dawn, amb: [0.2, 0.17, 0.25], fogDensity: 0.003 } },
  ], L, 262, 205, 40);
  private sky: Sky;
  private town: ChunkedMesh;
  private massif: Massif;
  private water = new Water({ level: 0, body: [0.03, 0.09, 0.08], ripple: 0.9, scale: 3, streak: 0.8, reflect: 0.88, glitter: 0.3, mask: (x, z) => HW + 0.1 - Math.abs(x - cxAt(z + this.zc)) });
  private zc = 0;
  private lights = new Lights(40);
  private rings = makeRings(48);
  private lanterns: number[][] = [];
  private willows: number[][] = [];
  private tmp = [0, 0];
  private aimUp: number;
  private swayK = 1;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 40, minHFov: 42, minVFov: 30 });
    // portrait: a smaller yaw sway keeps the main summit in the narrow view
    this.swayK = byAspect(this.cam.aspect, 0.4, 1);
    this.aimUp = byAspect(this.cam.aspect, 9, 7);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 500, cover: 0.4, drift: 1, gain: 0.5 }] });
    // Jade Dragon Snow Mountain: a long jagged crest with the main peak left of centre (azimuths in degrees)
    {
      // the main summit (Shanzidou) left of centre, then a serrated crest of lesser peaks falling away north
      const pr = rng(o.seed * 101 + 9);
      // a high serrated ridge (a broad hump) with the main summit and a few lesser horns standing above it
      // a broad white massif: a long high ridge with rounded summits, the main one (Shanzidou) left of centre
      const peaks: { az: number; el: number; w: number; sharp: number }[] = [
        { az: -2, el: 10.5, w: 36, sharp: 0.55 }, { az: -8, el: 15.5, w: 16, sharp: 0.85 }, { az: -20, el: 12, w: 12, sharp: 0.8 },
        { az: 7, el: 13, w: 12, sharp: 0.85 }, { az: 19, el: 11, w: 13, sharp: 0.8 }, { az: -30, el: 7.5, w: 12, sharp: 0.7 },
      ];
      for (let az = -26; az < 28; az += 4 + pr() * 4) {
        const env = Math.max(0, 1 - Math.pow(Math.abs(az + 2) / 34, 2));
        peaks.push({ az, el: 10.5 * Math.pow(env, 0.6) + 0.5 + pr() * 1.1, w: 3 + pr() * 3, sharp: 0.7 + pr() * 0.3 });
      }
      this.massif = new Massif(-44, 42, peaks, 0.5 * Math.PI / 180, o.seed);
    }
    const r = rng(o.seed * 37 + 5);
    this.town = new ChunkedMesh(D, 6, (m) => { m.tag = 4; m.loop = L; m.shimmer = 24; m.wave = [0.22, 5, 40, L]; });
    const tile = sparse({ ...glazedTile([0.3, 0.31, 0.33], 0.3), dither: 1.5 }, 0.09);
    // ridge tiles: a rhythm of joints whose letter steps every few seconds, tile by tile (a ridge running along the
    // canal sits in the same cells while the camera glides along it, so a fixed pattern would hold one letter)
    const ridge = mat([0.34, 0.35, 0.37], RAMP.tile, { gloss: 0.4, wash: 0.16, shade: (f) => {
      const k = Math.floor(f.u / 0.9), st = (Math.floor((f.tt * 12) / f.L + ihash(k, 3)) + k) % 3;
      f.glyph = st === 0 ? GL.o : st === 1 ? GL.eq : f.uGlyph;
    } });
    const white = sparse({ ...whitewash([0.88, 0.87, 0.82]), emit: [0.02, 0.02, 0.025], dither: 1.4 }, 0.08);
    const stone = marble(0.35, 0.8, [0.46, 0.44, 0.4]);
    const flags = sparse(paving([0.4, 0.38, 0.34], 0.7), 0.1);
    const upper = sparse(lattice([0.42, 0.18, 0.1], [1.0, 0.6, 0.28], 0.28), 0.06);
    const fronts = [sparse(shopFront(1), 0.07), sparse(shopFront(2), 0.07)];
    const plankUp = sparse(mat([0.38, 0.22, 0.12], RAMP.timber, { shade: (f) => { if (fr(f.u / 0.4) < 0.2) f.glyph = f.vGlyph; } }), 0.07);
    const fish = mat([0.25, 0.14, 0.08], RAMP.timber, { twoSided: true, shade: (f) => { f.glyph = f.vGlyph; } });
    const at = (s: number, n: number) => [cxAt(s) + n, s];
    const yawFor = (s: number, side: number) => { const th = Math.atan(slopeAt(s)); return side > 0 ? Math.PI / 2 - th : -Math.PI / 2 - th; };
    // canal walls, the lane on the east, a narrow ledge on the west
    for (let s = 0; s < D; s += 5) {
      const m = this.town.at(s + 2.5);
      for (const side of [-1, 1]) {
        const a = at(s, side * HW), b = at(s + 5, side * HW);
        if (side > 0) m.quad([b[0], -0.5, b[1]], [a[0], -0.5, a[1]], [a[0], BANK, a[1]], [b[0], BANK, b[1]], stone, 0, [0, 0, 5, 0, 5, BANK + 0.5]);
        else m.quad([a[0], -0.5, a[1]], [b[0], -0.5, b[1]], [b[0], BANK, b[1]], [a[0], BANK, a[1]], stone, 0, [0, 0, 5, 0, 5, BANK + 0.5]);
        const w = side > 0 ? LANE + 0.6 : 0.8;
        const a2 = at(s, side * (HW + w)), b2 = at(s + 5, side * (HW + w));
        if (side > 0) m.quad([b[0], BANK, b[1]], [a[0], BANK, a[1]], [a2[0], BANK, a2[1]], [b2[0], BANK, b2[1]], flags);
        else m.quad([a[0], BANK, a[1]], [b[0], BANK, b[1]], [b2[0], BANK, b2[1]], [a2[0], BANK, a2[1]], flags);
      }
    }
    // the paved plaza and the race of the water wheels on the west side
    for (let s = WHEEL - 30; s < WHEEL + 14; s += 6) {
      const m = this.town.at(s + 3);
      const a = at(s, -(HW + 0.8)), b = at(s + 6, -(HW + 0.8)), a2 = at(s, -(HW + 16)), b2 = at(s + 6, -(HW + 16));
      m.quad([a[0], BANK, a[1]], [b[0], BANK, b[1]], [b2[0], BANK, b2[1]], [a2[0], BANK, a2[1]], flags);
    }
    for (const ds of [-8, 8]) { const [x, z] = at(WHEEL + ds, -(HW + 2.2)); this.lanterns.push([x, BANK + 2.4, z]); }
    // little arched bridges
    for (const zb of BRIDGES) {
      const c = cxAt(zb);
      archBridge(this.town.at(zb), c - 4.2, c + 4.2, zb, BANK - 0.1, 2.4, 1.5, 1, marble(0.25, 0.7, [0.5, 0.48, 0.44]), mat([0.5, 0.48, 0.44], RAMP.marble, { twoSided: true, shade: (f) => { const k = Math.floor(f.u / 1.0), st = (Math.floor((f.tt * 14) / f.L + ihash(k, 5)) + k) & 1; f.glyph = fr(f.u / 1.0) < 0.25 ? GL.pipe : f.v > 0.7 ? (st ? GL.eq : GL.dash) : st ? GL.colon : GL.dot; } }));
    }
    // Naxi houses on both sides
    for (const side of [-1, 1]) {
      let s = 1 + r() * 3;
      while (s < D - 3) {
        const w = 5 + r() * 3;
        const sc = s + w / 2;
        if (BRIDGES.some((zb) => Math.abs(sc - zb) < w / 2 + 1.4) || (side < 0 && sc > WHEEL - 24 - w / 2 && sc < WHEEL + 8 + w / 2)) { s += 2.5; continue; }
        const m = this.town.at(sc);
        const nf = side > 0 ? HW + LANE + 0.6 : HW + 0.8;
        const d = 7 + r() * 2.5;
        const h1 = 3, h2 = 2.7, h = h1 + h2;
        const [hx, hz] = at(sc, side * (nf + d / 2));
        const yaw = yawFor(sc, side);
        const c = Math.cos(yaw), sn = Math.sin(yaw);
        const P = (x: number, y: number, z: number) => [hx + x * c + z * sn, y, hz - x * sn + z * c];
        const hw = w / 2, hd = d / 2, y0 = BANK;
        // ground floor shop front, upper floor of lattice between posts, white gable walls, back
        m.quad(P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y0 + h1, -hd), P(-hw, y0 + h1, -hd), fronts[Math.floor(r() * 2)]);
        const up = r() < 0.7 ? upper : plankUp;
        m.quad(P(-hw, y0 + h1, -hd + 0.4), P(hw, y0 + h1, -hd + 0.4), P(hw, y0 + h, -hd + 0.4), P(-hw, y0 + h, -hd + 0.4), up);
        m.quad(P(hw, y0, -hd), P(hw, y0, hd), P(hw, y0 + h, hd), P(hw, y0 + h, -hd), white);
        m.quad(P(-hw, y0, hd), P(-hw, y0, -hd), P(-hw, y0 + h, -hd), P(-hw, y0 + h, hd), white);
        m.quad(P(hw, y0, hd), P(-hw, y0, hd), P(-hw, y0 + h, hd), P(hw, y0 + h, hd), white);
        // pent roof over the shop front
        m.quad(P(-hw - 0.3, y0 + h1 - 0.35, -hd - 1.1), P(hw + 0.3, y0 + h1 - 0.35, -hd - 1.1), P(hw + 0.3, y0 + h1 + 0.25, -hd + 0.4), P(-hw - 0.3, y0 + h1 + 0.25, -hd + 0.4), tile, 0, [0, 0, w + 0.6, 0, w + 0.6, 1.6]);
        // main roof: deep eaves, sharply turned-up ridge ends; white gable triangles with the hanging-fish board
        const ridgeY = y0 + h + d * 0.34;
        lightRoof(m, hx, hz, yaw, w + 1.6, d + 2.2, y0 + h, ridgeY, tile, ridge, 1.5, 0.9);
        for (const gx of [-hw, hw]) {
          const g0 = P(gx, y0 + h, gx < 0 ? hd : -hd), g1 = P(gx, y0 + h, gx < 0 ? -hd : hd), g2 = P(gx, ridgeY, 0);
          m.quad(g0, g1, g2, null, white);
          const f0 = P(gx * 1.01, ridgeY - 0.25, -0.22), f1 = P(gx * 1.01, ridgeY - 0.25, 0.22), f2 = P(gx * 1.01, ridgeY - 1.5, 0);
          m.quad(f0, f1, f2, null, fish);
        }
        // red lanterns along the eaves (most houses), one or two
        const nl = r() < 0.75 ? (w > 6.5 ? 2 : 1) : 0;
        for (let k = 0; k < nl; k++) { const q = P(-hw * 0.5 + k * hw, y0 + h1 - 0.9, -hd - 0.8); this.lanterns.push([q[0], q[1], q[2]]); }
        // a second row of roofs behind
        if (r() < 0.85) {
          const d2 = 7 + r() * 2, w2 = w * (0.8 + r() * 0.5), h2b = 5 + r() * 2.5;
          const [bx, bz] = at(sc + (r() - 0.5) * 3, side * (nf + d + 1.2 + d2 / 2));
          m.box(bx, BANK, bz, w2, h2b, d2, white, yaw, null);
          lightRoof(m, bx, bz, yaw, w2 + 1.4, d2 + 1.8, BANK + h2b, BANK + h2b + d2 * 0.34, tile, ridge, 1.5, 0.8);
        }
        s += w + 0.2;
      }
    }
    // willows along the lane edge and at the wheels
    for (let s = 3; s < D; s += 20 + r() * 10) {
      if (BRIDGES.some((zb) => Math.abs(s - zb) < 3)) continue;
      const [x, z] = at(s, HW + 0.6);
      this.willows.push([x, z, 6 + r() * 2.5, r() * 100]);
    }
  }

  /** A weeping willow: a leaning trunk, a crown and strands hanging over the water that sway with the wind. */
  private willow(x: number, z: number, h: number, seed: number, tt: number, fade: number, zKey: number) {
    const cv = this.cv, cam = this.cam, s = this.tod.s;
    const k = (s.amb[1] * 1.6 + s.key[1] * 0.5 + this.tod.s.lights * 0.05) * fade;
    const lean = -0.6;
    const wv = wind(x, zKey, tt, L, 1.4) * h;
    const tx = x + lean + wv * 0.3, ty = BANK + h * 0.8;
    stroke(cv, cam, x, BANK, z, tx, ty, z, 0.2 * k, 0.15 * k, 0.1 * k);
    blob(cv, cam, s, tx, ty + 0.3, z, h * 0.1, [0.3, 0.42, 0.18], RAMP.foliage, seed, 0.6, 0.5, fade);
    if (!cam.project(tx, ty, z)) return;
    const ns = cam.ppm * h > 8 ? 22 : 9;
    for (let i = 0; i < ns; i++) {
      const a = (TAU * i) / ns + seed;
      const r0 = h * 0.25 * (0.5 + 0.5 * ihash(i, seed));
      const sx = tx + Math.cos(a) * r0, sz = z + Math.sin(a) * r0 * 0.6;
      const len = h * (0.45 + 0.3 * ihash(i, seed, 2));
      const sw = wv * (0.6 + 0.4 * ihash(i, seed, 3)) + 0.25 * Math.sin((TAU * 5 * tt) / L + i + seed);
      const g = 0.2 + 0.25 * ihash(i, seed, 4);
      stroke(cv, cam, sx, ty + 0.2, sz, sx + sw, Math.max(BANK + 0.4, ty - len), sz, (0.1 + g) * k * 0.8, (0.22 + g) * k, g * 0.6 * k);
    }
  }

  /** The water wheels: big wooden wheels in a race on the west side, turning face-on to the canal's view. */
  private wheels(tt: number) {
    const cv = this.cv, cam = this.cam, s = this.tod.s;
    const k = s.amb[0] * 2.4 + s.key[0] * 0.8 + s.lights * 0.9;
    const wood = [0.62 * k, 0.4 * k, 0.2 * k];
    for (let w = 0; w < 3; w++) {
      let zz = WHEEL - 5 + w * 5 - this.zc;
      zz -= D * Math.floor((zz + 40) / D);
      if (zz < -10 || zz > 150) continue;
      const cx = cxAt(zz + this.zc) - HW - 3.9 - (w & 1) * 0.8, R = 3.4 - (w & 1) * 0.6, cy = BANK + R - 0.9;
      const ang = ((TAU * 6 * tt) / L) * (w & 1 ? 1 : -1) + w * 0.7;
      // the wheel face, filled point by point: a solid rim band, 16 paddle boards standing out, 8 spokes
      if (!cam.project(cx, cy, zz)) continue;
      const ppm = cam.ppm * 1.5; // columns per metre here
      if (ppm < 0.3) continue;
      const na = Math.min(400, Math.ceil(TAU * (R + 0.6) * ppm * 1.4)), nr = Math.min(30, Math.ceil((R + 0.6) * ppm * 1.2) + 2);
      const np = 16;
      for (let ia = 0; ia < na; ia++) {
        const th = (TAU * ia) / na;
        const rel = (((th - ang) / TAU) * np) % 1, pr = rel < 0 ? rel + 1 : rel; // place between paddles 0..1
        const spoke = Math.abs(((((th - ang) / TAU) * 8) % 1 + 1) % 1 - 0.5) > 0.47;
        const ct = Math.cos(th), st = Math.sin(th);
        for (let ir = 0; ir < nr; ir++) {
          const rr = ((ir + 0.5) / nr) * (R + 0.6);
          const rim = rr > R * 0.8 && rr < R;
          const paddle = rr >= R && pr < 0.12;
          if (!rim && !paddle && !(spoke && rr < R * 0.8)) continue;
          const px = cx + ct * rr, py = cy + st * rr;
          if (!cam.project(px, py, zz)) continue;
          // lit from above-left and by the lanterns: boards brighter, the rim with a grain
          const lk = 0.75 + 0.35 * st + (paddle ? 0.2 : 0);
          const g = paddle ? GL.pipe : spoke && !rim ? (Math.abs(ct) > 0.7 ? GL.dash : Math.abs(st) > 0.7 ? GL.pipe : ct * st > 0 ? GL.slash : GL.back) : ((Math.floor(((th - ang) / TAU) * 48 + 4800) & 1) ? GL.eq : GL.o); // the rim's grain turns with the wheel
          cv.putF(cam.sx, cam.sy, cam.sd, g, wood[0] * lk, wood[1] * lk, wood[2] * lk);
        }
        // water pouring off the boards on the rising side, glinting
        if (pr < 0.12 && st > -0.2 && ct * (w & 1 ? -1 : 1) > 0.3 && ia % 3 === 0) {
          const x0 = cx + ct * R, y0 = cy + st * R;
          const q = fract((tt * 41) / L + ia * 0.37 + w * 0.2);
          glowPoint(cv, cam, x0, y0 - q * (y0 - BANK + 0.8), zz + 0.1, q < 0.4 ? GL.quote : q < 0.8 ? GL.dot : GL.comma, 0.45 * k + 0.15, 0.55 * k + 0.2, 0.7 * k + 0.25, 0, 0);
        }
      }
      // the hub
      glowPoint(cv, cam, cx, cy, zz - 0.1, GL.o, wood[0] * 1.3, wood[1] * 1.3, wood[2] * 1.3, 0, 0);
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const zc = (D * tt) / L;
    this.zc = zc;
    // the eye glides up the canal at roof height (it stays at z = 0; the town moves past)
    const ex = cxAt(zc) + 2.2 + 1.0 * sway(tt, L, 1, 3); // over the canal's edge and the flagstone lane
    const ey = 6.9 + (cam.cyl ? 3.5 : 0) + 0.9 * sway(tt, L, 2, 3, 0.4); // three monitors: rise over the roofs beside the eye
    cam.lookAt(ex, ey, 0, this.swayK * (60 * sway(tt, L, 1, 2, 2.1) + 16 * Math.sin((TAU * 3 * tt) / L + 0.4)) + cxAt(zc + 60), ey + this.aimUp + 4 * sway(tt, L, 3, 4, 1), 220);
    const on = s.lights;
    this.lights.clear();
    this.rings.n = 0;
    const k0 = Math.floor((zc - 20) / D);
    for (let k = k0; k <= k0 + 1; k++) for (let i = 0; i < this.lanterns.length; i++) {
      const q = this.lanterns[i];
      const z = q[2] + k * D - zc;
      if (z < -20 || z > 120) continue;
      lantern(cv, cam, s, z < 50 && z > -12 ? this.lights : null, q[0], q[1], z, 0.5, on, [1, 0.2, 0.08], 0.05 * Math.sin((TAU * (5 + (i % 3)) * tt) / L + i), i);
    }
    for (let k = k0; k <= k0 + 1; k++) for (const w of this.willows) {
      const z = w[1] + k * D - zc;
      if (z < 24 || z > 90) continue;
      this.willow(w[0], z, w[2], w[3], tt, clamp01((z - 24) / 16), w[1]);
    }
    this.wheels(tt);
    // floating candle lanterns drift down the canal towards the eye
    for (let i = 0; i < 16; i++) {
      const q = fract((2 * tt) / L + ihash(i, 3));
      const zw = zc + 120 - q * 160; // world z of the drifting lantern: it flows at the canal's speed, against the glide
      const z = zw - zc;
      const x = cxAt(zw) + (ihash(i, 4) - 0.5) * HW * 1.4;
      const fade = clamp01(q * 10) * clamp01((1 - q) * 6) * (0.3 + 0.7 * on);
      const fl = 0.8 + 0.2 * Math.sin((TAU * 29 * tt) / L + i);
      glowPoint(cv, cam, x, 0.12, z, fl > 0.92 ? GL.star : GL.o, fade * fl, 0.55 * fade * fl, 0.2 * fade * fl, 0.9, 0.8);
    }
    // a few people on the lane
    for (let i = 0; i < 4; i++) {
      const q = fract(tt / L * (i & 1 ? 1 : -1) + i * 0.27);
      const zw = zc + 10 + q * 90;
      figure(cv, cam, s, cxAt(zw) + HW + 1 + (i % 2) * 1.4, BANK, zw - zc, 1.6, [0.34, 0.28, 0.24], fract((9 * tt) / L + i * 0.3), false, 0);
    }
    this.town.draw(cv, cam, s, tt, this.lights, 30, 200, 20, zc);
    const fogO = { density: 1, mist: 0.35, mistLo: 0, mistHi: 3, mistScale: 30, mistDrift: 1, height: 60 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.massif.draw(cv, cam, s, tt, L, 20);
    this.water.draw(cv, cam, s, tt, L, this.rings);
    this.sky.draw(cv, cam, s, tt);
    const dusk = clamp01(1 - Math.abs(tt / L - 0.2) * 5);
    if (dusk > 0) { const fa = (TAU * 2 * tt) / L; flock(cv, cam, tt, L, 9, 20 * Math.sin(fa), 40 + 8 * Math.sin(fa * 1.5), 140, 25, [0.08, 0.07, 0.09], 6); }
    atmosphere(cv, cam, s, tt, L, fogO);
    cv.outline([s.rim[0] * 0.3 + 0.06, s.rim[1] * 0.3 + 0.06, s.rim[2] * 0.3 + 0.08], 1, 1.2, 4, [3, 6, 9]);
    void this.tmp;
  }
}

export const scene: SceneDef = { id: 'china-lijiang', name: 'Lijiang Old Town', create: (o: SceneOptions) => new Lijiang(o) };
