// Original scene for this project (not derived from any other work).
// Fire effects tied to the hero: sparks and smouldering prints where hooves strike, bursts when the
// forehooves slam down, the ring of fire that erupts at the top of the rear and the wall of flame
// the horse leaps. Everything is an analytic function of t: events are found from the gallop phase.
import { Raster } from '../../dragon/raster.js';
import { TAU } from '../../kit/math.js';
import { Cam, fire, FIRE, flameGlyph, GL, h01, hz, smooth, wrapT, LOOP } from './common.js';
import { Timeline, DUTY, LEG_OFF, rearW, leapW, RING_T, STRIKE_T, LAND, LEAP_MID, WALL_RISE } from './timeline.js';
import type { Horse } from './horse.js';

const GRAV = 5.2;

export class Fx {
  /** Ground lights for the background: x, z, intensity, radius (up to 4). */
  readonly lights = new Float64Array(16);
  nLights = 0;
  private r!: Raster;
  private cam!: Cam;
  private cw: number;

  constructor(private tl: Timeline, private horse: Horse, cellWorld: number, private viewW: number) {
    this.cw = cellWorld;
  }

  private put3(x: number, y: number, z: number, gl: number, cr: number, cg: number, cb: number, bias = 0) {
    const r = this.r, c = this.cam;
    if (!r.project(x, y, z, c.cx, c.cy, c.cz)) return false;
    return r.put(r.out[0], r.out[1], r.out[2] + bias, gl, cr, cg, cb);
  }

  draw(r: Raster, cam: Cam, t: number) {
    this.r = r; this.cam = cam;
    this.nLights = 0;
    this.hoofStrikes(t);
    this.bursts(t);
    this.ring(t);
    this.wall(t);
  }

  private addLight(x: number, z: number, I: number, R: number) {
    if (this.nLights >= 4 || I < 0.01) return;
    const k = this.nLights * 4;
    this.lights[k] = x; this.lights[k + 1] = z; this.lights[k + 2] = I; this.lights[k + 3] = R;
    this.nLights++;
  }

  /** Ground coordinate of the hoof of leg i at the instant it touched down (time tc). */
  private contactG(i: number, tc: number): number {
    const tl = this.tl, h = this.horse;
    const f = tl.freq(tc);
    const vg = tl.speed(tc) + (h.hx(tc + 0.001) - h.hx(tc - 0.001)) / 0.002;
    const rest = i >= 2 ? 0.6 : -0.46;
    return h.hx(tc) + rest + (Math.max(0, vg) * DUTY / f) * 0.5 + tl.dist(tc);
  }

  private hoofStrikes(t: number) {
    const tl = this.tl;
    const S = tl.dist(t);
    const p = tl.phase(t);
    for (let i = 0; i < 4; i++) {
      const z = i & 1 ? 0.2 : -0.2;
      for (let k = Math.floor(p) - 5; k <= Math.floor(p); k++) {
        const tc = tl.phaseTime(k + LEG_OFF[i]);
        const age = t - tc;
        if (age < 0 || age > 2.6) continue;
        const w = 1 - rearW(tc) - leapW(tc);
        if (w < 0.6 || tl.speed(tc) < 0.6) continue;
        const g = this.contactG(i, tc);
        const ns = tl.strides, id = (((k % ns) + ns) % ns) * 4 + i;
        // smouldering print, cooling from gold to dark red
        const cool = Math.exp(-age * 1.25);
        fire(0.25 + 0.7 * cool);
        const px = g - S;
        for (let m = -1; m <= 1; m++) {
          const gl = m === 0 ? (cool > 0.5 ? GL.o : GL.eq) : GL.dash;
          this.put3(px + m * 0.045, 0.0, z, gl, FIRE[0] * (0.4 + 0.6 * cool), FIRE[1] * (0.4 + 0.6 * cool), FIRE[2], 0.3);
        }
        // embers lifting off the print
        for (let e = 0; e < 2; e++) {
          const a0 = 0.15 + 0.5 * h01(id, e + 40);
          const ea = age - a0;
          if (ea < 0) continue;
          const life = 1.6 + h01(id, e + 50);
          if (ea > life) continue;
          const ex = px + (h01(id, e + 60) - 0.5) * 0.3 + 0.12 * Math.sin(hz(1.1) * t + id);
          const ey = 0.05 + ea * (0.35 + 0.3 * h01(id, e + 70));
          fire(0.9 * (1 - ea / life));
          this.put3(ex, ey, z + (h01(id, e + 80) - 0.5) * 0.3, ea < 0.4 ? GL.star : GL.dot, FIRE[0], FIRE[1], FIRE[2]);
        }
        // sparks: thrown up and outward from the strike
        if (age > 1.1) continue;
        for (let j = 0; j < 7; j++) {
          const vx = (h01(id, j) - 0.55) * 1.8, vy = 0.9 + 1.4 * h01(id, j + 10), vz = (h01(id, j + 20) - 0.5) * 1.4;
          const life = (2 * vy) / GRAV;
          if (age > life) continue;
          const x = g + vx * age - S, y = vy * age - 0.5 * GRAV * age * age, zz = z + vz * age;
          const heat = 1 - age / life;
          fire(0.45 + 0.55 * heat);
          this.put3(x, y, zz, heat > 0.65 ? GL.star : heat > 0.3 ? GL.plus : GL.tick, FIRE[0], FIRE[1], FIRE[2], -0.1);
        }
      }
    }
  }

  /** Sparks fanning out from a point on the ground plus a shock ring. */
  private burst(x: number, z: number, age: number, n: number, seed: number, power: number) {
    if (age < 0 || age > 1.6) return;
    for (let j = 0; j < n; j++) {
      const a = h01(seed, j) * TAU;
      const sp = (0.8 + 2.4 * h01(seed, j + 100)) * power;
      const vy = (1.2 + 2.8 * h01(seed, j + 200)) * power;
      const life = (2 * vy) / GRAV;
      if (age > life) continue;
      const xx = x + Math.cos(a) * sp * age, zz = z + Math.sin(a) * sp * age * 0.7, yy = vy * age - 0.5 * GRAV * age * age;
      const heat = 1 - age / life;
      fire(0.5 + 0.5 * heat);
      this.put3(xx, yy, zz, heat > 0.6 ? GL.star : heat > 0.3 ? GL.plus : GL.dot, FIRE[0], FIRE[1], FIRE[2], -0.1);
    }
    if (age < 0.9) {
      const R = 0.2 + 3.2 * age * power;
      const M = Math.min(160, Math.ceil((TAU * R) / (this.cw * 1.2)));
      const k = 1 - age / 0.9;
      fire(0.55 + 0.45 * k);
      for (let m = 0; m < M; m++) {
        const a = (m / M) * TAU;
        this.put3(x + Math.cos(a) * R, 0.02, z + Math.sin(a) * R * 0.7, GL.tilde, FIRE[0] * k, FIRE[1] * k, FIRE[2] * k, 0.2);
      }
    }
  }

  private bursts(t: number) {
    const tl = this.tl, h = this.horse;
    const S = tl.dist(t);
    const lt = wrapT(t), lap = t - lt;
    // the forehooves come down after the rear, and all four after the leap
    const ev = [STRIKE_T, LAND, LAND + 0.14];
    for (let e = 0; e < ev.length; e++) {
      for (const L of [0, -LOOP]) {
        const te = lap + ev[e] + L;
        const age = t - te;
        if (age < 0 || age > 1.6) continue;
        const g = h.hx(te) + (e === 2 ? -0.45 : 0.62) + tl.dist(te);
        this.burst(g - S, -0.1, age, e === 0 ? 46 : 34, 7000 + e, e === 0 ? 1.15 : 0.9);
        if (age < 0.6) this.addLight(g - S, 0, 1.4 * (1 - age / 0.6), 1.6);
      }
    }
  }

  /** One flame tongue standing on the ground at (x, z), height H. */
  private tongue(x: number, z: number, H: number, heat0: number, seed: number, t: number, lean: number) {
    if (H < 0.03) return;
    const r = this.r, c = this.cam;
    // quick cull on the base
    if (!r.project(x, 0, z, c.cx, c.cy, c.cz)) return;
    const bx = r.out[0] / 12;
    if (bx < -12 || bx > r.g.cols + 12) return;
    const step = this.cw * 0.75;
    const n = Math.max(2, Math.ceil(H / step));
    const fr = Math.floor(wrapT(t) * 12);
    for (let i = 0; i <= n; i++) {
      const q = i / n;
      const y = H * q;
      const sh = 0.05 * Math.sin(y * 9 - hz(4.1) * t + seed) * q + lean * q * q * H;
      const heat = heat0 * Math.pow(1 - q, 0.65) * (0.85 + 0.3 * h01(seed, fr + i));
      fire(heat);
      // a tapering tongue: hot letters in the core, curved edges, a pointed tip
      const wq = 0.075 * Math.pow(1 - q, 0.7) * Math.min(1, H * 1.2 + 0.3);
      if (q > 0.82) {
        this.put3(x + sh, y, z, q > 0.93 ? GL.tick : GL.caret, FIRE[0], FIRE[1], FIRE[2]);
        continue;
      }
      this.put3(x + sh, y, z, flameGlyph(heat), FIRE[0], FIRE[1], FIRE[2]);
      if (wq > this.cw * 0.6) {
        const e = heat * 0.7;
        fire(e);
        const top = q > 0.45;
        this.put3(x + sh - wq, y, z - 0.01, top ? GL.slash : GL.lpar, FIRE[0], FIRE[1], FIRE[2]);
        this.put3(x + sh + wq, y, z - 0.01, top ? GL.bslash : GL.rpar, FIRE[0], FIRE[1], FIRE[2]);
      }
    }
    // an ember breaking off the tip now and then
    const rate = Math.round((0.7 + 0.5 * h01(seed, 1)) * LOOP) / LOOP;
    let ph = t * rate + h01(seed, 2); ph -= Math.floor(ph);
    const ey = H + ph * 0.9;
    fire(0.85 * (1 - ph));
    this.put3(x + lean * H + 0.15 * Math.sin(hz(1.3) * t + seed) * ph, ey, z, ph < 0.3 ? GL.star : GL.dot, FIRE[0], FIRE[1], FIRE[2]);
  }

  private ring(t: number) {
    const tl = this.tl, h = this.horse;
    const lt = wrapT(t), lap = t - lt;
    for (const L of [0, -LOOP]) {
      const te = lap + RING_T + L;
      const a = t - te;
      if (a < 0 || a > 8.5) continue;
      const S = tl.dist(t);
      const cxw = h.hx(te) + 0.05 + tl.dist(te) - S;
      const cz = 0.15;
      const R = 0.4 + 2.1 * (1 - Math.exp(-3.0 * a));
      const H = (1.8 * Math.exp(-1.5 * a) + 0.72) * smooth(0, 0.18, a) * (1 - smooth(5.0, 8.2, a));
      const NT = 84;
      for (let k = 0; k < NT; k++) {
        const ang = (k / NT) * TAU + 0.03 * Math.sin(k * 3.7);
        const x = cxw + Math.cos(ang) * R, z = cz + Math.sin(ang) * R * 0.72;
        const fl = 0.75 + 0.25 * Math.sin(hz(2.3) * t + k * 1.9) + 0.15 * Math.sin(hz(5.3) * t + k * 0.7);
        this.tongue(x, z, H * fl * (0.55 + 0.7 * h01(k, 3)) * (z < -0.5 ? 0.55 : 1), 1.0, 300 + k, t, 0.06 * Math.sin(hz(0.5) * t + k));
      }
      this.burst(cxw, cz, a, 50, 9100, 1.3);
      // the shock of light racing out ahead of the flames
      if (a < 1.4) {
        const Rs = 0.4 + 5.0 * a;
        const k = 1 - a / 1.4;
        const M = Math.min(240, Math.ceil((TAU * Rs) / (this.cw * 1.0)));
        fire(0.65 + 0.35 * k);
        for (let m = 0; m < M; m++) {
          const ang = (m / M) * TAU;
          this.put3(cxw + Math.cos(ang) * Rs, 0.03, cz + Math.sin(ang) * Rs * 0.72, k > 0.5 ? GL.eq : GL.tilde, FIRE[0] * k, FIRE[1] * k, FIRE[2] * k, 0.2);
        }
      }
      this.addLight(cxw, cz, (1.3 * Math.exp(-1.2 * a) + 0.7) * (1 - smooth(5.0, 8.2, a)), R + 0.8);
    }
  }

  private wall(t: number) {
    const tl = this.tl, h = this.horse;
    const lt = wrapT(t), lap = t - lt;
    for (const L of [0, -LOOP]) {
      const tm = lap + LEAP_MID + L;
      const tr = lap + WALL_RISE + L;
      if (t < tr || t > tm + 6) continue;
      const S = tl.dist(t);
      const xw = h.hx(tm) + tl.dist(tm) - S;
      if (xw < -this.viewW * 0.75 - 2 || xw > this.viewW * 0.75 + 2) continue;
      const rise = smooth(tr, tr + 0.6, t), fall = 1 - smooth(tm + 1.5, tm + 5.5, t);
      const surge = 1 + 0.5 * Math.exp(-(t - tr) * 2.5);
      const H = 1.0 * rise * fall * surge;
      const step = 0.13;
      for (let z = -2.6, k = 0; z <= 2.6; z += step, k++) {
        const fl = 0.78 + 0.22 * Math.sin(hz(2.7) * t + k * 1.3) + 0.14 * Math.sin(hz(6.1) * t + k * 2.1);
        this.tongue(xw + 0.04 * Math.sin(k * 2.7), z, H * fl * (0.6 + 0.6 * h01(k, 5)) * (z < -1.4 ? 0.7 : 1), 1.0, 500 + k, t, 0.05);
      }
      this.addLight(xw, 0, 1.6 * rise * fall, 2.2);
    }
  }
}
