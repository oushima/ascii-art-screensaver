// Original scene for this project (not derived from any other work).
// Rat of Water: a sleek water rat on a moonlit, rain-soaked path beside a stream. The camera travels
// with it through a world that repeats every P units (P is the distance it covers in one loop), so the
// loop closes exactly. Rain falls, rings spread on the puddles, a low moon lays a glitter path on the
// water, mist drifts over the far bank and a leaf boat rides the stream. The rat scurries, rises on
// its hind legs to sniff, leaps a puddle in a crown of droplets, drinks and runs on; its image
// shivers in the water below it. Wide canvases let it roam across the width and add small rats
// running along the far bank.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { Raster, CH, CW } from '../../dragon/raster.js';
import { clamp, mulberry32 } from '../../kit/math.js';
import { Cam, wrapT, ihash } from './common.js';
import { Beast, Pose } from './beast.js';
import { Painter, GL, type Mat } from './paint.js';
import { RAT } from './ratspec.js';
import { RatMotion, LOOP, LEAP_T0, LEAP_D, DRINK_T0, DRINK_T1, type Splash } from './rat.js';
import { World } from './world.js';

const PAINT: PaintStyle = { near: 0.62, far: 0.5, rays: 0.07, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const W = (Math.PI * 2) / LOOP;
const CAM_D = 6;

const LEAF: Mat = { dark: [0.02, 0.08, 0.09], mid: [0.05, 0.3, 0.32], light: [0.3, 0.75, 0.7], rim: [0.6, 0.9, 1.0], hatch: 1.0, gain: 0.7 };

interface Reed { x: number; z: number; h: number; lean: number; ph: number; blades: number }

class RatScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private r = new Raster(true);
  get cv() { return this.r; }
  private cam = new Cam();
  private pt: Painter;
  private m: RatMotion;
  private rat: Beast;
  private pose = new Pose();
  private world: World;
  private viewH: number; private viewW: number; private baseYaw: number; private roamA: number;
  private reeds: Reed[] = [];
  private cast: { b: Beast; p: Pose; x0: number; z: number; k: number; stride: number; ph: number }[] = [];
  private cols: number; private rows: number;

  constructor(o: SceneOptions) {
    const cols = (this.cols = o.cols), rows = (this.rows = o.rows);
    const aspect = (cols * CW) / (rows * CH);
    this.baseYaw = 0.91 + (0.72 - 0.91) * clamp((aspect - 0.6) / 0.6, 0, 1);
    this.viewH = Math.max(1.9, 2.28 / aspect);
    this.viewW = this.viewH * aspect;
    // at least a small sway, so the hero never parks on the same cells while the camera follows it
    this.roamA = Math.max(0.32, this.viewW / 2 - 1.2 - 0.33 * Math.max(0, aspect - 2.15));
    const cellWorld = this.viewH / rows;
    this.m = new RatMotion();
    this.rat = new Beast(RAT, 1, cellWorld);
    this.pt = new Painter(this.r);
    // set pieces: the leap puddle and the drinking pool sit exactly where the story needs them
    const P = this.m.P;
    this.pt.setPeriods(LOOP, P);
    const lx = this.m.distAt(LEAP_T0 + LEAP_D * 0.5) + 0.8;
    const tmp = new Pose();
    const f = new Float64Array(16);
    const nose = (t: number, out: Float64Array) => {
      this.m.pose(t, tmp); this.rat.layout(tmp);
      const k = this.rat.K - 1;
      out[0] = this.rat.px[k]; out[1] = this.rat.py[k]; out[2] = this.rat.pz[k];
    };
    nose((DRINK_T0 + DRINK_T1) / 2, f);
    const pools = [lx, this.m.pathZ(lx), 1.05, 0.55, f[0] + 0.35, f[2], 0.75, 0.5];
    this.world = new World({ P, L: LOOP, cols, rows, seed: o.seed, kind: 'path', pools, moonCam: [-0.1 * Math.min(1.6, aspect), 0.128], moonR: 0.022 });
    this.m.findSplashes((t, out) => { this.m.pose(t, tmp); this.rat.layout(tmp); out.set(this.rat.feet); }, nose);
    // reeds along both banks of the stream (periodic in x)
    const rnd = mulberry32((o.seed | 0) ^ 0x5eed5);
    const nR = Math.round(P * 2.2);
    for (let i = 0; i < nR; i++) {
      const x = (P * (i + rnd() * 0.8)) / nR;
      const far = rnd() < 0.7;
      const zc = this.world.streamZ(x);
      this.reeds.push({ x, z: far ? zc + 0.95 + rnd() * 0.9 : zc - 0.95 - rnd() * 0.25, h: (far ? 0.55 : 0.35) + rnd() * 0.6, lean: (rnd() - 0.5) * 0.3, ph: rnd() * 6.28, blades: 1 + Math.floor(rnd() * 3) });
    }
    // small rats on the far bank on very wide canvases
    if (cols >= 300) {
      const n = cols >= 420 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const k = i % 2 === 0 ? 2 : 3; // overtakes the camera: k periods per loop
        const st = (k * P) / Math.round((k * P) / 0.36);
        const sz = 0.42 + 0.08 * rnd();
        this.cast.push({ b: new Beast(RAT, sz, cellWorld * 1.6), p: new Pose(), x0: rnd() * P, z: 0, k, stride: st, ph: rnd() });
      }
    }
  }

  private camera(t: number) {
    const m = this.m, cam = this.cam;
    const s = (m.P * (t + 0.25)) / LOOP + m.camOffset(t + 0.25);
    const roam = this.roamA * (0.8 * Math.sin(W * t + 0.3) + 0.2 * Math.sin(2 * W * t + 1.9));
    cam.yaw = this.baseYaw + 0.006 * Math.sin(W * t + 0.5);
    cam.pitch = -(0.21 * this.viewH) / CAM_D + 0.004 * Math.sin(2 * W * t);
    cam.camD = CAM_D;
    const lift = m.camLift(t);
    cam.scale = (this.rows * CH) / this.viewH * (1 + 0.02 * Math.sin(W * 2 * t + 0.3)) / (1 + 0.18 * lift);
    const rx = Math.cos(cam.yaw), rz = Math.sin(cam.yaw);
    cam.cx = s + 0.9 - rx * roam;
    cam.cz = m.pathZ(s) - rz * roam;
    cam.cy = 0.5 + 0.36 * lift + 0.3 * m.leapLift(t);
  }

  render(t: number, g: Grid) {
    t = wrapT(t, LOOP);
    clearGrid(g);
    const cam = this.cam, pt = this.pt, r = this.r;
    this.camera(t);
    cam.begin(r, g);
    pt.setup(cam, g.cols, g.rows, t);
    pt.mirror = false; pt.bias = 0; pt.gain = 1;
    pt.mask = this.world.mask; pt.waterY = 0;
    this.m.pose(t, this.pose);
    this.rat.layout(this.pose);
    r.curTag = 1;
    this.rat.draw(pt, this.pose);
    r.curTag = 0;
    this.drawSplashes(t);
    this.drawLeaf(t);
    this.drawReeds(t, 1);
    this.drawCast(t);
    // mirror images in the water
    pt.mirror = true;
    this.rat.draw(pt, this.pose, 2);
    this.drawLeaf(t);
    this.drawReeds(t, 2);
    pt.mirror = false;
    this.world.shade(g, r.z, cam, t);
    this.world.rain(g, r.z, t, -0.16 + 0.05 * Math.sin(W * 3 * t));
  }

  private drawSplashes(t: number) {
    const pt = this.pt, cam = this.cam;
    const cw = this.viewH / this.rows;
    for (const sp of this.m.splashes) {
      let age = t - sp.t;
      if (age < 0) age += LOOP;
      if (age > 1.5) continue;
      const spx = sp.x + Math.round((cam.cx - sp.x) / this.m.P) * this.m.P;
      const wet = this.world.water(spx, sp.z);
      // spreading ring
      const R = 0.05 + age * 0.42 * Math.sqrt(sp.s);
      const fade = 1 - age / 1.5;
      if (wet > 0.3 || sp.s > 1) {
        for (let ring = 0; ring < (sp.s > 1 ? 2 : 1); ring++) {
          const RR = R * (1 - ring * 0.45);
          const n = Math.max(8, Math.ceil((Math.PI * 2 * RR) / (cw * 0.7)));
          for (let i = 0; i < n; i++) {
            const a = (Math.PI * 2 * i) / n;
            const ca = Math.cos(a), sa = Math.sin(a);
            const side = ca * cam.rx + sa * cam.rz;
            const gl = Math.abs(side) > 0.85 ? (side > 0 ? GL.rp : GL.lp) : GL.dash;
            const k = fade * (0.55 + 0.45 * wet);
            pt.dot(spx + ca * RR, 0.002, sp.z + sa * RR * 1.0, gl, 0.5 * k, 0.75 * k, 0.95 * k, 0);
          }
        }
      }
      // droplets: ballistic, a crown for big ones
      for (let d = 0; d < sp.drops; d++) {
        const h1 = ihash(sp.seed, d), h2 = ihash(sp.seed + 17, d), h3 = ihash(sp.seed + 31, d);
        const a = (Math.PI * 2 * (d + h1 * 0.6)) / sp.drops;
        const big = sp.s > 1.5;
        const sp0 = big ? 0.9 + 0.5 * h2 : (0.35 + 0.6 * h2) * Math.sqrt(sp.s);
        const vy = big ? 2.4 + 1.2 * h3 : (0.9 + 1.1 * h3) * Math.sqrt(sp.s);
        const y = vy * age - 4.9 * age * age;
        if (y < 0) continue;
        const r0 = big ? 0.18 : 0;
        const x = spx + Math.cos(a) * (r0 + sp0 * age), z = sp.z + Math.sin(a) * (r0 + sp0 * age);
        const up = vy - 9.8 * age > 0;
        const k = 0.75 + 0.25 * (1 - age);
        pt.dot(x, y, z, big ? (d % 3 === 0 ? GL.star : d % 3 === 1 ? GL.o : GL.tick) : up ? GL.tick : sp.s > 1 && d % 3 === 0 ? GL.star : GL.dot, 0.75 * k, 0.9 * k, 1.0 * k, big ? -3 : -0.2);
      }
    }
  }

  private drawLeaf(t: number) {
    const pt = this.pt, P = this.m.P;
    // the leaf boat rides the stream alongside the rat (one period per loop, like the camera)
    const x = (P * t) / LOOP + 1.2 + 1.6 * Math.sin(W * t + 2.0) + 0.6 * Math.sin(3 * W * t);
    const z = this.world.streamZ(x) - 0.15;
    const y0 = 0.025 + 0.012 * Math.sin(W * 13 * t);
    const spin = 0.35 * Math.sin(W * 2 * t + 0.5) + 0.2;
    const cs = Math.cos(spin), sn = Math.sin(spin);
    const roll = 0.12 * Math.sin(W * 11 * t + 1);
    const cw = (this.viewH / this.rows) * (pt.mirror ? 2 : 1);
    const Lh = 0.2, Wd = 0.07;
    const nu = Math.ceil((2 * Lh) / (cw * 0.5)), nv = Math.max(3, Math.ceil((2 * Wd) / (cw * 0.5)));
    for (let i = 0; i <= nu; i++) {
      const s = -1 + (2 * i) / nu;
      const half = Wd * Math.pow(1 - s * s, 0.7);
      for (let j = 0; j <= nv; j++) {
        const w = -1 + (2 * j) / nv;
        const lx = s * Lh, lz = w * half, ly = 0.06 * w * w + 0.035 * s * s + roll * w * half;
        const wx = x + lx * cs - lz * sn, wz = z + lx * sn + lz * cs;
        const nx = -0.12 * w, ny = 1, nz = 0;
        const edge = j === 0 || j === nv;
        pt.surf(wx, y0 + ly, wz, nx, ny, nz, LEAF, cs, 0, sn, edge || j === nv >> 1 ? 0 : 0.5, false);
      }
    }
    // a little mast of a stalk with a curled sail of leaf
    pt.line(x, y0 + 0.04, z, x - 0.02, y0 + 0.24, z, 0.3, 0.7, 0.62);
  }

  private drawReeds(t: number, coarse: number) {
    const pt = this.pt, cam = this.cam, P = this.m.P;
    const half = this.viewW * 1.4 + 3;
    const gust = (k: number) => Math.sin(W * 5 * t - k * 0.35) * 0.6 + Math.sin(W * 13 * t - k * 0.9) * 0.4;
    for (let i = 0; i < this.reeds.length; i += coarse) {
      const rd = this.reeds[i];
      let x = rd.x;
      x += Math.round((cam.cx - x) / P) * P;
      if (Math.abs(x - cam.cx) > half) continue;
      const sway = 0.07 * gust(rd.x) + rd.lean;
      for (let bl = 0; bl < rd.blades; bl++) {
        const bh = rd.h * (1 - bl * 0.22), bo = (bl - (rd.blades - 1) / 2) * 0.035;
        let px = x + bo, py = 0, pz = rd.z;
        const segs = 3;
        for (let sg = 1; sg <= segs; sg++) {
          const u = sg / segs;
          const nxp = x + bo + (sway + bo * 0.8) * u * u * bh * 1.6, nyp = bh * u, nzp = rd.z;
          const tip = sg === segs;
          const k = 0.35 + 0.45 * u;
          pt.line(px, py, pz, nxp, nyp, nzp, (tip ? 0.45 : 0.06) * k, (tip ? 0.62 : 0.32) * k, (tip ? 0.85 : 0.38) * k);
          px = nxp; py = nyp; pz = nzp;
        }
        // a rain bead slides down some blades
        if (!pt.mirror && (i + bl) % 5 === 0) {
          const ph = (((W * (4 + (i % 3)) * t) / (Math.PI * 2) + rd.ph) % 1 + 1) % 1;
          const u = 1 - ph;
          pt.dot(x + bo + (sway + bo * 0.8) * u * u * bh * 1.6, bh * u, rd.z, GL.dot, 0.7, 0.85, 1.0, -0.05);
        }
      }
    }
  }

  private drawCast(t: number) {
    const pt = this.pt, cam = this.cam, P = this.m.P;
    for (const c of this.cast) {
      let x = c.x0 + (c.k * P * t) / LOOP;
      x += Math.round((cam.cx - x) / P) * P;
      const z = this.world.streamZ(x) + 1.35;
      const p = c.p;
      p.x = x; p.z = z; p.y = 0.43 * c.b.s.len / RAT.len;
      p.heading = 0; p.gait = (c.k * P * t) / LOOP / c.stride + c.ph; p.stride = c.stride; p.bound = 1; p.lift = 0.05;
      const gp = p.gait * Math.PI * 2;
      p.y += 0.012 * Math.sin(gp * 2);
      p.pitch = 0.06 * Math.sin(gp + 1.2);
      p.tailPhase = W * 20 * t; p.tailWag = 0.25; p.tailLift = 0.1; p.earL = 0.3; p.earR = 0.3;
      c.b.layout(p);
      pt.gain = 0.6; pt.bias = 0.05;
      c.b.draw(pt, p, 1);
      pt.gain = 1; pt.bias = 0;
    }
  }
}

export const scene = { id: 'zodiac-rat', name: 'Rat of Water', heavy: true, create: (o: SceneOptions) => new RatScene(o) } satisfies SceneDef;
