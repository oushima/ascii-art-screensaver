// Original scene for this project (not derived from any other work).
// Rose: one large crimson rose in warm golden light. The bloom opens and closes over the loop, the stem
// and leaves sway in a breeze, petals come loose and tumble down, and pollen motes drift around it.
// Wide canvases get more roses at other depths and phases, and petals drifting across the width.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { clearGrid } from '../../scene.js';
import { CW, CH } from '../../dragon/raster.js';
import { TAU, clamp, mulberry32 } from '../../kit/math.js';
import { Cam, DIST, GL, VIEW_H, h2 } from './cam.js';
import { Rose, RL, setRoseLight, PID } from './flower.js';

const LOOP = 72;
const W = TAU / LOOP;
const PAINT: PaintStyle = { near: 0.62, far: 0.52, rays: 0.06, nearRadius: 0.73, farRadius: 3.0, rayLength: 6 };
const FOG = 0.05;

const FS = 14; // fields per falling petal
const MS = 8; // fields per mote

class RoseScene implements SceneInstance {
  readonly loopSeconds = LOOP;
  readonly paint = PAINT;
  private cam: Cam;
  private roses: Rose[] = [];
  private viewW: number;
  private nF: number; private f: Float64Array;
  private nM: number; private m: Float64Array;
  private nD: number; private d: Float64Array;
  private w3 = new Float64Array(3);
  private pid: Uint8Array;
  private camK = 1;
  private shade: Float32Array;

  constructor(o: SceneOptions) {
    const { cols, rows } = o;
    this.cam = new Cam(cols, rows);
    this.viewW = (VIEW_H * cols * CW) / (rows * CH);
    const rnd = mulberry32((o.seed ^ 0x2b05e) >>> 0);
    const viewW = this.viewW;
    // the hero: about 60% of the screen height, placed a little off centre on wide screens
    const heroScale = Math.min(1.05, 0.3 * viewW + 0.12);
    this.camK = clamp((viewW - 1) / 4.5, 0.35, 1);
    this.roses.push(new Rose({ x: viewW > 6 ? -0.35 : 0, z: -0.6, headY: 0.35, scale: heroScale, rootY: -3.2, phase: rnd() * 0.6, seed: (o.seed * 31 + 7) | 0, petals: 24, hero: true, swayK: clamp((viewW - 1) / 4.5, 0.4, 1) }));
    // more roses across wide canvases, deeper and smaller, each in its own phase
    const extra = Math.min(5, Math.max(0, Math.floor((viewW - 5.5) / 2.2)));
    for (let i = 0; i < extra; i++) {
      const z = 1.5 + rnd() * 3.5;
      const d = z + DIST;
      const span = (viewW / 2) * (d / DIST);
      let x = (((i + 0.5) / extra) * 2 - 1) * span * 0.9;
      if (Math.abs(x + 0.35) < 2.6) x += x < -0.35 ? -2.6 : 2.6; // keep clear of the hero
      this.roses.push(new Rose({ x, z, headY: -0.2 + rnd() * 1.1, scale: 0.55 + rnd() * 0.25, rootY: -4.5, phase: rnd() * TAU, seed: (o.seed * 17 + i * 101) | 0, petals: 20, hero: false }));
    }
    this.roses.forEach((r, i) => { r.idBase = i * 34; }); // petals 1..30, leaves 31..33
    this.pid = new Uint8Array(cols * rows);
    this.shade = new Float32Array(cols * rows);
    // falling petals
    const widthK = Math.max(0.7, viewW / 4.8);
    this.nF = Math.round(9 * widthK);
    this.f = new Float64Array(this.nF * FS);
    for (let i = 0; i < this.nF; i++) {
      const q = i * FS;
      const fromRose = i < 5 ? 0 : Math.floor(rnd() * this.roses.length);
      const r = this.roses[fromRose];
      this.f[q] = fromRose;
      this.f[q + 1] = i < 5 || rnd() < 0.5 ? 1 : 0; // 1: comes off a rose; 0: blown in from above
      this.f[q + 2] = 3 + Math.floor(rnd() * 3); // falls per loop
      this.f[q + 3] = rnd(); // phase
      this.f[q + 4] = (rnd() * 2 - 1) * (viewW / 2 + 0.5); // x when blown in
      this.f[q + 5] = r.o.z + (rnd() - 0.5) * 1.5;
      this.f[q + 6] = 0.22 + rnd() * 0.12; // fall speed
      this.f[q + 7] = (rnd() < 0.5 ? -1 : 1) * (5 + Math.floor(rnd() * 8)); // tumbles per loop
      this.f[q + 8] = 9 + Math.floor(rnd() * 8); // swings per loop
      this.f[q + 9] = rnd() * TAU;
      this.f[q + 10] = (0.1 + rnd() * 0.06) * (fromRose === 0 ? 1 : r.o.scale);
      this.f[q + 11] = rnd() * TAU; // azimuth on the bloom
      this.f[q + 12] = Math.floor(rnd() * 5) - 2; // yaw turns per loop
      this.f[q + 13] = rnd();
    }
    // pollen and firefly motes
    this.nM = Math.round(46 * widthK);
    this.m = new Float64Array(this.nM * MS);
    for (let i = 0; i < this.nM; i++) {
      const q = i * MS;
      const near = i < 30;
      const r = near ? this.roses[0] : this.roses[Math.floor(rnd() * this.roses.length)];
      this.m[q] = near ? (rnd() * 2 - 1) * 1.3 + r.o.x : (rnd() * 2 - 1) * viewW * 0.55;
      this.m[q + 1] = near ? r.o.headY + (rnd() - 0.3) * 1.6 : (rnd() * 2 - 1) * 1.8;
      this.m[q + 2] = near ? r.o.z + (rnd() - 0.5) * 1.6 : rnd() * 5 - 1;
      this.m[q + 3] = 1 + Math.floor(rnd() * 3);
      this.m[q + 4] = 2 + Math.floor(rnd() * 4);
      this.m[q + 5] = rnd() * TAU;
      this.m[q + 6] = 0.25 + rnd() * 0.35; // radius of wander
      this.m[q + 7] = rnd();
    }
    // fine dust
    this.nD = Math.round((cols * rows) / 160);
    this.d = new Float64Array(this.nD * 4);
    for (let i = 0; i < this.d.length; i++) this.d[i] = rnd();
  }

  render(t0: number, g: Grid) {
    let t = ((t0 % LOOP) + LOOP) % LOOP;
    t = Math.round(t * 65536) / 65536;
    clearGrid(g);
    const cam = this.cam;
    // the camera drifts slowly around the rose
    cam.begin(g,
      this.camK * (0.42 * Math.sin(W * t + 0.4) + 0.1 * Math.sin(3 * W * t)),
      0.15 + 0.16 * Math.sin(2 * W * t + 1.0) + 0.05 * Math.sin(5 * W * t),
      -DIST + 0.35 * Math.sin(W * t + 2.2),
      0.05 * Math.sin(W * t + 0.4) + 0.02 * Math.sin(2 * W * t + 1),
      0.03 + 0.025 * Math.sin(2 * W * t + 0.3),
      0.015 * Math.sin(3 * W * t + 0.5));
    // warm key light circles slowly above left; rim from behind right
    setRoseLight(-0.55 + 0.3 * Math.sin(W * t), 0.75, -0.45 + 0.25 * Math.cos(W * t));
    RL.bx = 0.6 + 0.2 * Math.sin(2 * W * t); RL.by = 0.4; RL.bz = 0.7;
    { const l = Math.hypot(RL.bx, RL.by, RL.bz); RL.bx /= l; RL.by /= l; RL.bz /= l; }
    for (const r of this.roses) r.frame(t, W);
    // hero first: it hides most of what lies behind it
    PID.buf = this.pid;
    this.pid.fill(0);
    for (const r of this.roses) r.draw(cam, FOG);
    this.drawFalling(t);
    this.outlinePetals(g);
    this.drawMotes(t, g);
    this.drawDust(t, g);
  }

  /**
   * Petal outlines from the id buffer: where a petal meets another (or the night), the nearer one gets
   * an edge letter that follows the boundary and the farther one falls into its shadow.
   */
  private outlinePetals(g: Grid) {
    const { cols, rows } = g;
    const P = this.pid, z = this.cam.z, S = this.shade;
    S.fill(1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c, a = P[i];
        if (a === 0) continue;
        const zi = z[i];
        let up = false, dn = false, lf = false, rt = false;
        if (r > 0) { const j = i - cols; if (P[j] !== a && (P[j] === 0 || z[j] > zi)) { up = true; if (P[j] !== 0) S[j] = 0.5; } }
        if (r < rows - 1) { const j = i + cols; if (P[j] !== a && (P[j] === 0 || z[j] > zi)) { dn = true; if (P[j] !== 0) S[j] = 0.5; } }
        if (c > 0) { const j = i - 1; if (P[j] !== a && (P[j] === 0 || z[j] > zi)) { lf = true; if (P[j] !== 0) S[j] = 0.5; } }
        if (c < cols - 1) { const j = i + 1; if (P[j] !== a && (P[j] === 0 || z[j] > zi)) { rt = true; if (P[j] !== 0) S[j] = 0.5; } }
        if (!(up || dn || lf || rt)) continue;
        let gl: number;
        const v = up || dn, h = lf || rt;
        if (v && !h) gl = up ? GL.dash : UNDER;
        else if (h && !v) gl = GL.pipe;
        else if ((up && rt) || (dn && lf)) gl = GL.back;
        else if ((up && lf) || (dn && rt)) gl = GL.slash;
        else continue; // a lone cell: keep its shading
        g.glyph[i] = gl;
        const pi = a <= 204 ? (a - 1) % 34 : 99;
        if (pi < 9) {
          // the inner spiral: bright rose-gold rims so the centre always reads
          const k = 0.8 + 0.2 * (1 - pi / 9);
          g.ink[i * 3] = Math.min(1, 0.75 + g.ink[i * 3] * 0.4) * k;
          g.ink[i * 3 + 1] = Math.min(1, 0.36 + g.ink[i * 3 + 1] * 0.6) * k;
          g.ink[i * 3 + 2] = Math.min(1, 0.22 + g.ink[i * 3 + 2] * 0.5) * k;
        } else {
          // the rim catches the light
          g.ink[i * 3] = Math.min(1, g.ink[i * 3] * 1.3 + 0.08);
          g.ink[i * 3 + 1] = Math.min(1, g.ink[i * 3 + 1] * 1.3 + 0.05);
          g.ink[i * 3 + 2] = Math.min(1, g.ink[i * 3 + 2] * 1.2 + 0.03);
        }
      }
    }
    for (let i = 0; i < cols * rows; i++) {
      if (S[i] === 1) continue;
      g.ink[i * 3] *= S[i]; g.ink[i * 3 + 1] *= S[i]; g.ink[i * 3 + 2] *= S[i];
    }
  }

  /** Loose petals: cupped ovals that tumble and swing as they fall. */
  private drawFalling(t: number) {
    const cam = this.cam, F = this.f, w3 = this.w3;
    const L0 = RL;
    for (let i = 0; i < this.nF; i++) {
      const q = i * FS;
      const r = this.roses[F[q]];
      const ncy = F[q + 2];
      const raw = F[q + 3] + (ncy * t) / LOOP;
      const u = raw - Math.floor(raw);
      const tau = (u * LOOP) / ncy; // seconds since it came loose
      const fall = F[q + 6];
      let x: number, y: number, z: number;
      const sw = F[q + 8] * W * t + F[q + 9];
      if (F[q + 1] === 1) {
        // comes off the outer ring of the bloom and is carried off by the breeze
        const az = F[q + 11];
        const rad = 0.7 * r.o.scale;
        x = r.hx + Math.cos(az) * rad + 0.22 * tau + 0.018 * tau * tau;
        y = r.hy + 0.25 * r.o.scale - fall * tau * Math.min(1, 0.4 + tau * 0.5);
        z = r.hz + Math.sin(az) * rad * 0.6 - 0.05 * tau;
      } else {
        const d = F[q + 5] + DIST;
        const top = (VIEW_H / 2) * (d / DIST) + 0.5;
        x = F[q + 4] + 0.25 * tau;
        y = top - fall * tau;
        z = F[q + 5];
      }
      x += 0.16 * Math.sin(sw);
      y += 0.04 * Math.cos(2 * sw);
      if (!cam.project(x, y, z)) continue;
      if (cam.sy > cam.rows * CH + 40) continue;
      const d0 = cam.sd;
      const L = F[q + 10] * (tau < 0.6 ? 0.3 + 0.7 * (tau / 0.6) : 1); // grows in as it comes loose
      const lenPx = (cam.f * L) / d0;
      // orientation: a rocking swing plus slow tumbling
      const rho = 0.7 * Math.cos(sw);
      const beta = F[q + 7] * W * t + 0.4 * Math.sin(sw + 1.1);
      const psi = F[q + 12] * W * t + F[q + 9];
      const crr = Math.cos(rho), srr = Math.sin(rho), cb = Math.cos(beta), sb = Math.sin(beta), cp = Math.cos(psi), sp = Math.sin(psi);
      let e1x = crr, e1y = srr, e1z = 0;
      let e2x = srr * sb, e2y = -crr * sb, e2z = cb;
      let tx = e1x * cp + e1z * sp; e1z = -e1x * sp + e1z * cp; e1x = tx;
      tx = e2x * cp + e2z * sp; e2z = -e2x * sp + e2z * cp; e2x = tx;
      const nx0 = e1y * e2z - e1z * e2y, ny0 = e1z * e2x - e1x * e2z, nz0 = e1x * e2y - e1y * e2x;
      const fog = clamp(1.15 - (d0 - 5) * FOG, 0.25, 1);
      const ns = clamp(Math.ceil((lenPx / CW) * 2.4), 3, 60) | 0;
      const nw = clamp(Math.ceil((lenPx * 0.9 / CW) * 2.2), 3, 60) | 0;
      const cup = 0.35 + 0.15 * Math.sin(sw * 0.5 + F[q + 13] * 6);
      for (let j = 0; j <= ns; j++) {
        const s = (j / ns) * 2 - 1; // along
        const half = 0.62 * Math.pow(Math.max(0, 1 - s * s), 0.5) * (1 - 0.25 * s);
        for (let m = 0; m <= nw; m++) {
          const wv = ((m / nw) * 2 - 1) * half;
          const lift = cup * (wv * wv) * L + 0.12 * L * s * s;
          const X = x + (e1x * s + e2x * wv) * L + nx0 * lift;
          const Y = y + (e1y * s + e2y * wv) * L + ny0 * lift;
          const Z = z + (e1z * s + e2z * wv) * L + nz0 * lift;
          if (!cam.project(X, Y, Z)) continue;
          const c = Math.floor(cam.sx / CW), rr = Math.floor(cam.sy / CH);
          if (c < 0 || rr < 0 || c >= cam.cols || rr >= cam.rows) continue;
          const idx = rr * cam.cols + c;
          if (cam.sd >= cam.z[idx]) continue;
          // normal of the cupped sheet
          const gw = 2 * cup * wv, gs = 0.24 * s;
          let nx = nx0 - e2x * gw - e1x * gs, ny = ny0 - e2y * gw - e1y * gs, nz = nz0 - e2z * gw - e1z * gs;
          const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
          nx /= nl; ny /= nl; nz /= nl;
          const vx = X - cam.cx, vy = Y - cam.cy, vz = Z - cam.cz;
          if (nx * vx + ny * vy + nz * vz > 0) { nx = -nx; ny = -ny; nz = -nz; }
          const ndl = nx * L0.x + ny * L0.y + nz * L0.z;
          const wrap = (ndl + 0.3) / 1.3;
          const edge = Math.abs(wv) > half * 0.8 || Math.abs(s) > 0.9;
          // velvet gradient: dark at the torn base, bright towards the rounded tip, plus a left fill
          const fl = nx * -0.8 + ny * 0.2 + nz * -0.56;
          const grad = 0.55 + 0.45 * (s + 1) * 0.5;
          const raw = (0.06 + (0.85 * (wrap > 0 ? wrap * wrap : 0) + 0.25 * (fl > 0 ? fl : 0)) * grad + (edge ? 0.12 : 0)) * fog;
          const lum = 1.04 * (1 - Math.exp(-1.8 * raw));
          let R: number, G: number, B: number;
          if (lum < 0.4) { const k = lum / 0.4; R = 0.2 + 0.65 * k; G = 0.01 + 0.03 * k; B = 0.04 + 0.08 * k; }
          else { const k = clamp((lum - 0.4) / 0.6, 0, 1); R = 0.85 + 0.15 * k; G = 0.04 + 0.5 * k; B = 0.12 + 0.3 * k; }
          cam.z[idx] = cam.sd;
          cam.g.glyph[idx] = SURF_G[Math.floor(clamp(lum, 0, 0.999) * SURF_G.length)];
          if (i < 49) this.pid[idx] = 205 + i;
          cam.g.ink[idx * 3] = R * fog; cam.g.ink[idx * 3 + 1] = G * fog; cam.g.ink[idx * 3 + 2] = B * fog;
        }
      }
      void w3;
    }
  }

  /** Pollen and fireflies: warm points that wander on closed paths and pulse. */
  private drawMotes(t: number, g: Grid) {
    const cam = this.cam, M = this.m;
    for (let i = 0; i < this.nM; i++) {
      const q = i * MS;
      const a = M[q + 3], b = M[q + 4], ph = M[q + 5], rad = M[q + 6];
      const x = M[q] + rad * (Math.sin(a * W * t + ph) + 0.4 * Math.sin(b * 2 * W * t + ph * 2));
      const y = M[q + 1] + rad * 0.8 * (Math.sin(b * W * t + ph * 1.3) + 0.3 * Math.cos(3 * a * W * t));
      const z = M[q + 2] + rad * 0.6 * Math.cos(a * W * t + ph * 0.7);
      if (!cam.project(x, y, z)) continue;
      const c = Math.floor(cam.sx / CW), r = Math.floor(cam.sy / CH);
      if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) continue;
      const idx = r * g.cols + c;
      if (cam.sd >= cam.z[idx]) continue;
      // a slow pulse, with a brief flare now and then
      const pulse = 0.5 + 0.5 * Math.sin((3 + (i % 4)) * W * t * 2 + ph * 3);
      const fl = Math.max(0, Math.sin((1 + (i % 3)) * W * t + ph * 5));
      const flare = Math.pow(fl, 12);
      const fog = clamp(1.2 - (cam.sd - 5) * 0.06, 0.3, 1);
      const k = (0.22 + 0.5 * pulse + 0.5 * flare) * fog;
      if (k < 0.18) continue;
      g.glyph[idx] = flare > 0.5 ? GL.star : pulse > 0.75 ? GL.plus : M[q + 7] > 0.5 ? GL.dot : GL.tick;
      g.ink[idx * 3] = Math.min(1, k * 1.05); g.ink[idx * 3 + 1] = Math.min(1, k * 0.78); g.ink[idx * 3 + 2] = Math.min(1, k * 0.32);
      cam.z[idx] = cam.sd;
      // a big flare lights its neighbours
      if (flare > 0.6) {
        const kk = k * 0.4;
        for (const [dc, dr, gl] of NB) {
          const cc = c + dc, r2 = r + dr;
          if (cc < 0 || r2 < 0 || cc >= g.cols || r2 >= g.rows) continue;
          const j = r2 * g.cols + cc;
          if (g.glyph[j] !== 0) continue;
          g.glyph[j] = gl;
          g.ink[j * 3] = kk; g.ink[j * 3 + 1] = kk * 0.75; g.ink[j * 3 + 2] = kk * 0.3;
        }
      }
    }
  }

  /** Very fine dust in the light, drifting down and sideways. */
  private drawDust(t: number, g: Grid) {
    const { cols, rows } = g;
    const D = this.d;
    for (let i = 0; i < this.nD; i++) {
      const o = i * 4;
      const k = 1 + ((D[o + 2] * 2) | 0);
      const yv = (D[o + 1] + (k * t) / LOOP) % 1;
      const xv = D[o] + (0.02 * Math.sin(W * t * (2 + k) + D[o + 3] * TAU)) * (190 / cols) + (t / LOOP) * (k === 1 ? 1 : -1) * 0.0;
      const c = Math.floor((((xv % 1) + 1) % 1) * cols), r = Math.floor(yv * rows);
      const idx = r * cols + c;
      if (g.glyph[idx] !== 0) continue;
      const tw = 0.5 + 0.5 * Math.sin(W * t * (7 + k * 3) + D[o + 3] * TAU);
      const b = (0.08 + 0.18 * tw) * (0.5 + D[o + 2]);
      g.glyph[idx] = tw > 0.9 ? GL.plus : GL.dot;
      // nearer the bloom the dust is warmer
      g.ink[idx * 3] = b; g.ink[idx * 3 + 1] = b * 0.6; g.ink[idx * 3 + 2] = b * 0.35;
    }
  }
}

const UNDER = '_'.charCodeAt(0) - 32;
const SURF_G = Uint8Array.from([...'.:;=+oO8@'].map((ch) => ch.charCodeAt(0) - 32));
const NB: [number, number, number][] = [[-1, 0, GL.dash], [1, 0, GL.dash], [0, -1, GL.pipe], [0, 1, GL.pipe]];

void h2;
export const scene: SceneDef = { id: 'rose', name: 'Rose', create: (o) => new RoseScene(o) };
