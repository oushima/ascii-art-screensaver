// Original scene for this project (not derived from any other work).
// Pig of Water: a round, friendly pig wading through a night pond in the rain. Lotus leaves ride the
// ripples, a lotus flower or two glow pale, fish glint beneath the surface, bubbles rise from the
// pig's snout, its hooves send rings across the water and its image shivers below it. It wallows and
// rocks, then gives one big shake that throws a halo of droplets into the moonlight. The camera
// wades with it through a pond that repeats every P units, so the loop closes; wide canvases let the
// pig roam the width and add piglets wading further out.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { clamp, mulberry32 } from '../../kit/math.js';
import { Cam, wrapT, ihash, frac } from '../zodiac-rat/common.js';
import { Beast, Pose } from '../zodiac-rat/beast.js';
import { Painter, GL, type Mat } from '../zodiac-rat/paint.js';
import { World } from '../zodiac-rat/world.js';
import { FAMILY_PIG, PIG } from './pigspec.js';
import { PigMotion, LOOP, SNIFF_T0, SNIFF_T1, SHAKE_T0 } from './pig.js';

const PAINT: PaintStyle = { near: 0.62, far: 0.5, rays: 0.07, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const W = (Math.PI * 2) / LOOP;
const CAM_D = 6;

const LEAF: Mat = { dark: [0.015, 0.07, 0.08], mid: [0.05, 0.3, 0.32], light: [0.32, 0.78, 0.72], rim: [0.55, 0.9, 0.95], hatch: 0.55, gain: 0.8 };
const PETAL: Mat = { dark: [0.12, 0.05, 0.14], mid: [0.7, 0.45, 0.72], light: [1.0, 0.88, 0.97], rim: [0.9, 0.95, 1.0], hatch: 0, gain: 1.1 };

interface Leaf { x: number; z: number; r: number; a0: number; k: number; ph: number; flower: boolean }
interface Fish { x: number; z: number; r: number; k: number; ph: number; y: number }
interface Reed { x: number; z: number; h: number; lean: number; blades: number }

class PigScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster(true);
  get cv() { return this.r; }
  private cam = new Cam();
  private pt: Painter;
  private m: PigMotion;
  private pig: Beast;
  private pose = new Pose();
  private readonly world?: World;
  private viewH: number; private viewW: number; private baseYaw: number; private roamA: number;
  private leaves: Leaf[] = []; private fish: Fish[] = []; private reeds: Reed[] = [];
  private cast: { b: Beast; p: Pose; x0: number; z: number; ph: number }[] = [];
  private rows: number;
  private wade = (x: number, z: number) => 0.012 * Math.sin((Math.PI * 2 * this.kw * x) / this.m.P + z * 3.3 - W * 22 * this.tw);
  private tw = 0; private kw = 1;

  constructor(o: SceneOptions) {
    const cols = o.cols, rows = (this.rows = o.rows);
    const aspect = (cols * CW) / (rows * CH);
    this.baseYaw = 0.95 + (0.8 - 0.95) * clamp((aspect - 0.6) / 0.6, 0, 1);
    this.viewH = Math.max(2.0, 1.65 / aspect);
    this.viewW = this.viewH * aspect;
    // at least a small sway, so the hero never parks on the same cells while the camera follows it
    this.roamA = Math.max(0.32, this.viewW / 2 - 1.2);
    const cellWorld = this.viewH / rows;
    this.m = new PigMotion();
    const family = !!o.settings['zodiac.element'];
    if (family) this.baseYaw += 0.16 * clamp(aspect - 0.6, 0, 1);
    this.pig = new Beast(family ? FAMILY_PIG : PIG, 1, cellWorld);
    this.pt = new Painter(this.r);
    const P = this.m.P;
    this.kw = Math.round((P * 5.1) / (Math.PI * 2));
    this.pt.setPeriods(LOOP, P);
    // KEEP: only the Water Pig wades. The pond hid the land pig's snout at
    // 10 and 40 seconds. See the muzzle check in zodiac-elements.test.ts.
    if (family) return;
    this.world = new World({ P, L: LOOP, cols, rows, seed: o.seed, kind: 'pond', pools: [], moonCam: [0.09 * Math.min(1.6, aspect), 0.128], moonR: 0.024 });
    const tmp = new Pose();
    const snout = (t: number, out: Float64Array) => {
      this.m.pose(t, tmp); this.pig.layout(tmp);
      const k = this.pig.K - 1;
      out[0] = this.pig.px[k]; out[1] = this.pig.py[k]; out[2] = this.pig.pz[k];
    };
    this.m.findSplashes((t, out) => { this.m.pose(t, tmp); this.pig.layout(tmp); out.set(this.pig.feet); }, snout);
    this.m.makeHalo((t, u, a, out) => {
      this.m.pose(t, tmp); this.pig.layout(tmp);
      const b = this.pig, k = b.ki(u);
      const ca = Math.cos(a), sa = Math.sin(a);
      const w = b.w[k], h = b.h[k];
      for (let m = 0; m < 3; m++) {
        const N = m === 0 ? b.nx[k] : m === 1 ? b.ny[k] : b.nz[k];
        const B = m === 0 ? b.bx[k] : m === 1 ? b.by[k] : b.bz[k];
        const C = m === 0 ? b.px[k] : m === 1 ? b.py[k] : b.pz[k];
        out[m] = C + N * w * ca + B * (h * sa + b.dy[k]);
        out[3 + m] = N * ca + B * sa;
        out[6 + m] = -N * sa + B * ca;
      }
    });
    // pond furniture, periodic in x
    const rnd = mulberry32((o.seed | 0) ^ 0x10705);
    const nL = Math.round(P / 1.7);
    for (let i = 0; i < nL; i++) {
      const front = rnd() < 0.35;
      this.leaves.push({ x: (P * (i + rnd() * 0.7)) / nL, z: front ? -1.9 + rnd() * 0.9 : 1.0 + rnd() * 3.4, r: 0.22 + rnd() * 0.24, a0: rnd() * 6.28, k: rnd() < 0.5 ? 1 : -1, ph: rnd() * 6.28, flower: rnd() < 0.22 });
    }
    // the leaf the pig noses at
    const sn = new Float64Array(3); snout((SNIFF_T0 + SNIFF_T1) / 2 + 0.4, sn);
    this.leaves.push({ x: sn[0] + 0.25, z: sn[2] - 0.15, r: 0.34, a0: 1.0, k: 1, ph: 0.5, flower: true });
    const nF = Math.round(P / 2.4);
    for (let i = 0; i < nF; i++) this.fish.push({ x: (P * (i + rnd())) / nF, z: -1.4 + rnd() * 4.5, r: 0.3 + rnd() * 0.6, k: (1 + Math.floor(rnd() * 4)) * (rnd() < 0.5 ? 1 : -1), ph: rnd() * 6.28, y: -0.12 - rnd() * 0.12 });
    const nR = Math.round(P * 2.4);
    for (let i = 0; i < nR; i++) this.reeds.push({ x: (P * (i + rnd() * 0.8)) / nR, z: 5.0 + rnd() * 1.4, h: 0.5 + rnd() * 0.8, lean: (rnd() - 0.5) * 0.3, blades: 1 + Math.floor(rnd() * 3) });
    if (cols >= 300) {
      const n = cols >= 420 ? 3 : 2;
      for (let i = 0; i < n; i++) this.cast.push({ b: new Beast(PIG, 0.45 + 0.08 * rnd(), cellWorld * 1.7), p: new Pose(), x0: (i + 0.5) * this.viewW / n - this.viewW / 2 + 1.5 * rnd(), z: 2.4 + 0.9 * rnd(), ph: rnd() });
    }
  }

  private camera(t: number) {
    const m = this.m, cam = this.cam;
    const s = (m.P * (t + 0.25)) / LOOP + m.camOffset(t + 0.25);
    const roam = this.roamA * (0.7 * Math.sin(W * t + 2.3) + 0.3 * Math.sin(3 * W * t + 0.4));
    const lift = m.camLift(t);
    cam.yaw = this.baseYaw + 0.006 * Math.sin(W * t + 0.5);
    cam.pitch = -(0.2 * this.viewH) / CAM_D + 0.004 * Math.sin(2 * W * t);
    cam.camD = CAM_D;
    cam.scale = ((this.rows * CH) / this.viewH) * (1 + 0.02 * Math.sin(W * 2 * t + 0.3)) / (1 + 0.12 * lift);
    const rx = Math.cos(cam.yaw), rz = Math.sin(cam.yaw);
    cam.cx = s + 0.8 - rx * roam;
    cam.cz = m.pathZ(s) - rz * roam;
    cam.cy = 0.28 + 0.15 * lift;
  }

  render(t: number, g: Grid) {
    t = wrapT(t, LOOP);
    this.tw = t;
    clearGrid(g);
    const cam = this.cam, pt = this.pt, r = this.r;
    this.camera(t);
    cam.begin(r, g);
    pt.setup(cam, g.cols, g.rows, t);
    pt.mirror = false; pt.bias = 0; pt.gain = 1;
    if (this.world) {
      pt.mask = this.world.mask; pt.waterY = 0;
      pt.wadeFn = this.wade;
    }
    this.m.pose(t, this.pose);
    this.pig.layout(this.pose);
    r.curTag = 1;
    this.pig.draw(pt, this.pose);
    r.curTag = 0;
    if (!this.world) return;
    this.drawCast(t);
    this.drawHalo(t);
    this.drawSplashes(t);
    pt.wadeFn = null;
    this.drawLeaves(t);
    this.drawFish(t);
    this.drawReeds(t, 1);
    // mirror images
    pt.mirror = true;
    this.pig.draw(pt, this.pose, 2);
    this.drawReeds(t, 2);
    pt.mirror = false;
    this.world.shade(g, r.z, cam, t);
    this.world.rain(g, r.z, t, 0.14 + 0.05 * Math.sin(W * 3 * t));
  }

  private drawSplashes(t: number) {
    const pt = this.pt, cam = this.cam;
    const cw = this.viewH / this.rows;
    for (const sp of this.m.splashes) {
      let age = t - sp.t;
      if (age < 0) age += LOOP;
      if (age > 1.6) continue;
      const spx = sp.x + Math.round((cam.cx - sp.x) / this.m.P) * this.m.P;
      const fade = 1 - age / 1.6;
      const R = 0.06 + age * 0.4 * Math.sqrt(sp.s);
      const n = Math.max(8, Math.ceil((Math.PI * 2 * R) / (cw * 0.7)));
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n, ca = Math.cos(a), sa = Math.sin(a);
        const side = ca * cam.rx + sa * cam.rz;
        const gl = Math.abs(side) > 0.85 ? (side > 0 ? GL.rp : GL.lp) : GL.dash;
        const k = fade * 0.85;
        pt.dot(spx + ca * R, 0.004, sp.z + sa * R, gl, 0.45 * k, 0.72 * k, 0.95 * k, 0);
      }
      if (sp.bubble && age < 0.7) {
        for (let b = 0; b < 3; b++) {
          const h = ihash(sp.seed, b);
          pt.dot(spx + (h - 0.5) * 0.12, 0.01 + age * 0.03, sp.z + (ihash(sp.seed + 3, b) - 0.5) * 0.1, b === 0 ? GL.O : GL.o, 0.7, 0.9, 1.0, -0.1);
        }
      }
      for (let d = 0; d < sp.drops; d++) {
        const h1 = ihash(sp.seed, d), h2 = ihash(sp.seed + 17, d), h3 = ihash(sp.seed + 31, d);
        const a = (Math.PI * 2 * (d + h1 * 0.6)) / sp.drops;
        const sp0 = (0.3 + 0.5 * h2) * Math.sqrt(sp.s), vy = (0.8 + 1.2 * h3) * Math.sqrt(sp.s);
        const y = vy * age - 4.9 * age * age;
        if (y < 0) continue;
        pt.dot(spx + Math.cos(a) * sp0 * age, y, sp.z + Math.sin(a) * sp0 * age, vy - 9.8 * age > 0 ? GL.tick : GL.dot, 0.75, 0.9, 1.0, -0.3);
      }
    }
  }

  private drawHalo(t: number) {
    const h = this.m.halo, pt = this.pt;
    const n = h.length / 7;
    for (let i = 0; i < n; i++) {
      let age = t - h[i * 7];
      if (age < 0) age += LOOP;
      if (age > 1.1) continue;
      const x = h[i * 7 + 1] + h[i * 7 + 4] * age, z = h[i * 7 + 3] + h[i * 7 + 6] * age;
      const y = h[i * 7 + 2] + h[i * 7 + 5] * age - 4.9 * age * age;
      if (y < 0) continue;
      const k = 1 - age / 1.1;
      const gl = age < 0.15 ? GL.star : i % 4 === 0 ? GL.o : i % 4 === 1 ? GL.star : i % 4 === 2 ? GL.tick : GL.dot;
      pt.dot(x, y, z, gl, 0.65 + 0.35 * k, 0.85 + 0.15 * k, 1.0, -2);
      // a short streak along the flight
      if (age > 0.04) {
        const vx = h[i * 7 + 4], vy = h[i * 7 + 5] - 9.8 * age, vz = h[i * 7 + 6];
        pt.line(x - vx * 0.06, y - vy * 0.06, z - vz * 0.06, x, y, z, 0.5 * k, 0.7 * k, 0.95 * k);
        pt.dot(x, y, z, gl, 0.65 + 0.35 * k, 0.85 + 0.15 * k, 1.0, -2.1);
      }
    }
    // the shake also stirs a ring of spray on the water around the pig
    let age = t - SHAKE_T0;
    if (age < 0) age += LOOP;
    if (age < 3.6) {
      const cx = this.pose.x + this.pig.fx * 0.5, cz = this.pose.z + this.pig.fz * 0.5;
      const R = 1.0 + 0.25 * age;
      const n = Math.ceil((Math.PI * 2 * R) / ((this.viewH / this.rows) * 0.8));
      const k = Math.min(1, age * 3) * (1 - age / 3.6);
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n;
        if (ihash(i, Math.floor(age * 8)) > 0.55) continue;
        pt.dot(cx + Math.cos(a) * R, 0.005, cz + Math.sin(a) * R * 0.8, GL.dot, 0.6 * k, 0.8 * k, 1.0 * k, 0);
      }
    }
  }

  private drawLeaves(t: number) {
    const pt = this.pt, cam = this.cam, P = this.m.P;
    const half = this.viewW * 1.3 + 2;
    const cw = this.viewH / this.rows;
    for (let li = 0; li < this.leaves.length; li++) {
      const L = this.leaves[li];
      let x = L.x + 0.15 * Math.sin(W * 2 * t + L.ph);
      x += Math.round((cam.cx - x) / P) * P;
      if (Math.abs(x - cam.cx) > half) continue;
      const z = L.z + 0.1 * Math.sin(W * 3 * t + L.ph * 1.7);
      const rot = L.a0 + W * L.k * t;
      const bob = 0.012 * Math.sin(W * 17 * t + L.ph);
      const tilt = 0.06 * Math.sin(W * 11 * t + L.ph);
      const nr = Math.max(2, Math.ceil(L.r / (cw * 0.55)));
      for (let ri = 1; ri <= nr; ri++) {
        const rr = (ri / nr) * L.r;
        const m = Math.max(8, Math.ceil((Math.PI * 2 * rr) / (cw * 0.6)));
        for (let j = 0; j < m; j++) {
          const a = (Math.PI * 2 * j) / m;
          const an = frac((a) / (Math.PI * 2));
          if (an < 0.07 || an > 0.97) continue; // the notch
          const ca = Math.cos(a + rot), sa = Math.sin(a + rot);
          const px = x + ca * rr, pz = z + sa * rr;
          const py = 0.012 + bob + tilt * ca * rr + 0.04 * (rr / L.r) ** 3;
          const edge = ri === nr;
          const vein = !edge && j % Math.max(3, Math.round(m / 9)) === 0;
          pt.surf(px, py, pz, -ca * 0.1, 1, -sa * 0.1, LEAF, edge ? -sa : ca, 0, edge ? ca : sa, edge || vein ? 0 : frac(j * 0.618 + ri * 0.31), false);
        }
      }
      if (L.flower) this.drawFlower(x + 0.05, z - 0.04, t, L.ph);
    }
  }

  private drawFlower(x: number, z: number, t: number, ph: number) {
    const pt = this.pt;
    const sway = 0.02 * Math.sin(W * 5 * t + ph);
    for (let ring = 0; ring < 2; ring++) {
      const n = ring === 0 ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * (i + ring * 0.5)) / n + ph;
        const out = ring === 0 ? 0.13 : 0.07, up = ring === 0 ? 0.12 : 0.17;
        const bx = x + Math.cos(a) * 0.03, bz = z + Math.sin(a) * 0.03;
        const tx = x + Math.cos(a) * out + sway, tz = z + Math.sin(a) * out, ty = 0.03 + up;
        // a petal: a few lit points along a curved blade
        for (let s = 0; s <= 4; s++) {
          const u = s / 4;
          const px = bx + (tx - bx) * u, pz = bz + (tz - bz) * u, py = 0.03 + (ty - 0.03) * Math.sin(u * 1.4);
          pt.surf(px, py, pz, Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6, PETAL, tx - bx, ty, tz - bz, 0, false);
        }
      }
    }
    pt.dot(x, 0.1, z, GL.at, 1.0, 0.85, 0.45, -0.05);
  }

  private drawFish(t: number) {
    const pt = this.pt, cam = this.cam, P = this.m.P;
    const half = this.viewW * 1.3 + 2;
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];
      const a = f.ph + W * f.k * t;
      let x = f.x + Math.cos(a) * f.r;
      x += Math.round((cam.cx - x) / P) * P;
      if (Math.abs(x - cam.cx) > half) continue;
      const z = f.z + Math.sin(a) * f.r * 0.7;
      const y = f.y + 0.03 * Math.sin(W * 9 * t + f.ph);
      // heading along the orbit
      const dx = -Math.sin(a) * Math.sign(f.k), dz = Math.cos(a) * 0.7 * Math.sign(f.k);
      const scr = dx * cam.rx + dz * cam.rz;
      const glint = ihash(i, Math.floor(t * 1.5)) < 0.12;
      const k = glint ? 1 : 0.55;
      for (let s = 0; s < 4; s++) {
        const bx = x - dx * s * 0.06, bz = z - dz * s * 0.06;
        const gl = s === 0 ? (scr > 0 ? GL.rp : GL.lp) : s === 3 ? (scr > 0 ? glyphLt : glyphGt) : GL.tilde;
        pt.dot(bx, y, bz, gl, 0.12 * k, 0.5 * k, 0.55 * k, 0.5);
      }
      if (glint) pt.dot(x, y, z, GL.star, 0.7, 1.0, 0.95, 0.4);
    }
  }

  private drawReeds(t: number, coarse: number) {
    const pt = this.pt, cam = this.cam, P = this.m.P;
    const half = this.viewW * 1.6 + 3;
    for (let i = 0; i < this.reeds.length; i += coarse) {
      const rd = this.reeds[i];
      let x = rd.x;
      x += Math.round((cam.cx - x) / P) * P;
      if (Math.abs(x - cam.cx) > half) continue;
      const sway = 0.07 * (Math.sin(W * 5 * t - rd.x * 0.35) * 0.6 + Math.sin(W * 13 * t - rd.x * 0.9) * 0.4) + rd.lean;
      for (let bl = 0; bl < rd.blades; bl++) {
        const bh = rd.h * (1 - bl * 0.22), bo = (bl - (rd.blades - 1) / 2) * 0.04;
        let px = x + bo, py = 0, pz = rd.z;
        for (let sg = 1; sg <= 3; sg++) {
          const u = sg / 3;
          const nx = x + bo + (sway + bo * 0.8) * u * u * bh * 1.6, ny = bh * u;
          const tip = sg === 3, k = 0.35 + 0.45 * u;
          pt.line(px, py, pz, nx, ny, rd.z, (tip ? 0.45 : 0.06) * k, (tip ? 0.62 : 0.32) * k, (tip ? 0.85 : 0.38) * k);
          px = nx; py = ny;
        }
      }
    }
  }

  private drawCast(t: number) {
    const pt = this.pt, cam = this.cam, P = this.m.P;
    for (const c of this.cast) {
      // piglets wade along with the camera, drifting back and forth
      const x = cam.cx + c.x0 + 0.8 * Math.sin(W * 2 * t + c.ph * 6);
      const p = c.p;
      p.x = x; p.z = c.z; p.ground = -0.38 * c.b.s.len / PIG.len;
      p.y = p.ground + 0.72 * c.b.s.len / PIG.len;
      p.heading = 0.25 * Math.cos(W * 2 * t + c.ph * 6);
      const st = P / Math.round(P / 0.3);
      p.stride = st; p.gait = x / st + c.ph; // feet follow the ground actually covered
      p.lift = 0.06; p.bound = 0;
      p.earFlap = 0.15 * Math.sin(p.gait * Math.PI * 4);
      p.tailPhase = W * 108 * t; p.tailWag = 0.3;
      c.b.layout(p);
      pt.gain = 0.55; pt.bias = 0.05;
      const save = pt.wadeFn; pt.wadeFn = this.wade;
      c.b.draw(pt, p, 1);
      pt.wadeFn = save;
      pt.gain = 1; pt.bias = 0;
    }
  }
}

const glyphLt = '<'.charCodeAt(0) - 32, glyphGt = '>'.charCodeAt(0) - 32;

export const scene = { id: 'zodiac-pig', name: 'Pig of Water', heavy: true, create: (o: SceneOptions) => new PigScene(o) } satisfies SceneDef;
