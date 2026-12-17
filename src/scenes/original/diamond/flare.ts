// Original scene for this project (not derived from any other work).
//
// Light around the stones: lens-flare rays from the brightest glints of each frame, bursts of sparkles
// at the strongest flashes of the loop (found once, when the scene is made, by turning the stone
// through the whole loop), and dust motes drifting through the dark.
import { Raster, CW, CH, G } from '../../dragon/raster.js';
import { TAU, mulberry32, glyphId } from '../../kit/math.js';
import { GemInst, GemPainter, Glints } from './gem.js';
import { Env, shade } from './optics.js';
import { K_PAVILION } from './geom.js';

export const LOOP = 60;
export const W = TAU / LOOP;
const CAM_D = 7;
const G_DOT = glyphId('.'), G_APOS = glyphId("'"), G_BACK = glyphId('`'), G_COLON = glyphId(':');

/** A rainbow colour for hue 0..1 (red to violet). */
function spectrum(h: number, out: Float64Array) {
  const x = h * 5;
  out[0] = Math.max(0, Math.min(1, Math.abs(x - 2.5) - 0.5)) * (x > 2.5 ? 0.7 : 1) + (x > 4 ? (x - 4) * 0.6 : 0);
  out[1] = Math.max(0, Math.min(1, 2 - Math.abs(x - 1.8)));
  out[2] = Math.max(0, Math.min(1, x - 2.6));
}

export class Flare {
  // burst events: time, world x, y, z, strength
  private ev: Float64Array; private nEv: number;
  private motes: Float32Array; private nMotes: number; private moteTiles: number;
  private pick = new Int32Array(8);
  private hue = new Float64Array(3);
  private rayScale: number;

  constructor(rows: number, viewW: number, seed: number, hero: GemInst, pose: (t: number, g: GemInst) => void) {
    this.rayScale = rows / 106;
    // find the strongest flashes of the hero over the loop
    const env = new Env();
    const res = new Float64Array(3);
    const m = hero.model;
    const N = LOOP * 10;
    const best = new Float64Array(N), bx = new Float64Array(N), by = new Float64Array(N), bz = new Float64Array(N);
    for (let s = 0; s < N; s++) {
      const t = s / 10;
      pose(t, hero);
      const R = hero.R, sc = hero.scale;
      env.setFrame(R);
      for (let f = 0; f < m.nf; f++) {
        const fx = m.fc[f * 3] * sc, fy = m.fc[f * 3 + 1] * sc, fz = m.fc[f * 3 + 2] * sc;
        const X = hero.px + R[0] * fx + R[1] * fy + R[2] * fz, Y = hero.py + R[3] * fx + R[4] * fy + R[5] * fz, Z = hero.pz + R[6] * fx + R[7] * fy + R[8] * fz;
        const nx = R[0] * m.fn[f * 3] + R[1] * m.fn[f * 3 + 1] + R[2] * m.fn[f * 3 + 2];
        const ny = R[3] * m.fn[f * 3] + R[4] * m.fn[f * 3 + 1] + R[5] * m.fn[f * 3 + 2];
        const nz = R[6] * m.fn[f * 3] + R[7] * m.fn[f * 3 + 1] + R[8] * m.fn[f * 3 + 2];
        const vx = X, vy = Y, vz = Z + CAM_D;
        if (nx * vx + ny * vy + nz * vz >= 0) continue;
        const l = Math.hypot(vx, vy, vz);
        const ox = (R[0] * vx + R[3] * vy + R[6] * vz) / l, oy = (R[1] * vx + R[4] * vy + R[7] * vz) / l, oz = (R[2] * vx + R[5] * vy + R[8] * vz) / l;
        shade(env, hero.optic, ox, oy, oz, m.fn[f * 3], m.fn[f * 3 + 1], m.fn[f * 3 + 2], m.kind[f] !== K_PAVILION, res);
        const k = Math.max(res[0], res[1], res[2]);
        if (k > best[s]) { best[s] = k; bx[s] = X; by[s] = Y; bz[s] = Z; }
      }
    }
    // local peaks, at least 3 s apart, strongest first, at most 9 a loop
    const cand: number[] = [];
    for (let s = 0; s < N; s++) {
      const a = best[(s + N - 1) % N], b = best[(s + 1) % N];
      if (best[s] >= a && best[s] > b) cand.push(s);
    }
    cand.sort((p, q) => best[q] - best[p]);
    const chosen: number[] = [];
    for (const s of cand) {
      if (chosen.length >= 9) break;
      if (chosen.every((c) => Math.min(Math.abs(c - s), N - Math.abs(c - s)) >= 30)) chosen.push(s);
    }
    this.nEv = chosen.length;
    this.ev = new Float64Array(this.nEv * 5);
    chosen.forEach((s, i) => { this.ev.set([s / 10, bx[s], by[s], bz[s], best[s]], i * 5); });
    // dust motes in fixed-width tiles
    const rnd = mulberry32(seed ^ 0x5a5a);
    this.moteTiles = Math.max(1, Math.ceil((viewW + 2) / 4));
    this.nMotes = Math.round(viewW * 14);
    this.motes = new Float32Array(this.nMotes * 6);
    for (let i = 0; i < this.nMotes; i++) {
      this.motes[i * 6] = rnd(); this.motes[i * 6 + 1] = rnd(); this.motes[i * 6 + 2] = -1.5 + rnd() * 7;
      this.motes[i * 6 + 3] = rnd() * TAU; this.motes[i * 6 + 4] = rnd(); this.motes[i * 6 + 5] = 1 + Math.floor(rnd() * 2);
    }
  }

  draw(r: Raster, t: number, gl: Glints, p: GemPainter) {
    this.drawMotes(r, t, p);
    this.drawBursts(r, t, p);
    this.drawRays(r, gl);
  }

  /** Put a light on top of whatever is there, but only where it is brighter. */
  private glow(r: Raster, c: number, rr: number, glyph: number, cr: number, cg: number, cb: number) {
    const g = r.g;
    if (c < 0 || rr < 0 || c >= g.cols || rr >= g.rows) return;
    const i = rr * g.cols + c;
    const old = Math.max(g.ink[i * 3], g.ink[i * 3 + 1], g.ink[i * 3 + 2]);
    const nw = Math.max(cr, cg, cb);
    if (g.glyph[i] !== 0 && nw <= old * 0.9) return;
    g.glyph[i] = glyph;
    g.ink[i * 3] = cr > 1 ? 1 : cr; g.ink[i * 3 + 1] = cg > 1 ? 1 : cg; g.ink[i * 3 + 2] = cb > 1 ? 1 : cb;
  }

  private drawRays(r: Raster, gl: Glints) {
    // strongest glints, spread out
    const pick = this.pick;
    let np = 0;
    const minD = 9 * CW;
    for (let s = 0; s < pick.length; s++) {
      let bi = -1;
      for (let i = 0; i < gl.n; i++) {
        if (bi >= 0 && gl.k[i] <= gl.k[bi]) continue;
        let ok = true;
        for (let j = 0; j < np; j++) {
          const dx = gl.x[i] - gl.x[pick[j]], dy = (gl.y[i] - gl.y[pick[j]]) * (CW / CH) * 1.5;
          if (dx * dx + dy * dy < minD * minD || i === pick[j]) { ok = false; break; }
        }
        if (ok) bi = i;
      }
      if (bi < 0) break;
      pick[np++] = bi;
    }
    const hue = this.hue;
    for (let j = 0; j < np; j++) {
      const i = pick[j];
      const k = (gl.k[i] - 0.78) / 0.22; // 0..1
      if (k <= 0) continue;
      const rank = j === 0 ? 1 : j === 1 ? 0.7 : 0.45;
      const L = (3 + 22 * k * k * rank) * this.rayScale;
      const c0 = Math.floor(gl.x[i] / CW), r0 = Math.floor(gl.y[i] / CH);
      this.glow(r, c0, r0, G.star, 1, 1, 1);
      // 4 long arms (horizontal, vertical) and 4 short diagonals
      for (let d = 0; d < 8; d++) {
        const dc = d === 0 ? 1 : d === 1 ? -1 : d < 4 ? 0 : d < 6 ? 1 : -1;
        const dr = d < 2 ? 0 : d === 2 ? 1 : d === 3 ? -1 : d === 4 || d === 7 ? 1 : -1;
        const diag = d >= 4;
        const len = Math.round(diag ? L * 0.3 : dc !== 0 ? L : L * 0.45);
        const glyph = dc === 0 ? G.pipe : dr === 0 ? G.dash : dc * dr > 0 ? G.back : G.slash;
        for (let s = 1; s <= len; s++) {
          const q = s / (len + 1);
          const f = Math.pow(1 - q, 1.7) * (0.55 + 0.45 * k);
          // the colours split towards the ends of the arms
          spectrum(q, hue);
          const sp = 0.45 * q;
          const cr = (gl.r[i] * 0.3 + 0.7) * f * (1 - sp) + hue[0] * f * sp;
          const cg = (gl.g[i] * 0.3 + 0.7) * f * (1 - sp) + hue[1] * f * sp;
          const cb = (gl.b[i] * 0.3 + 0.75) * f * (1 - sp) + hue[2] * f * sp;
          this.glow(r, c0 + dc * s, r0 + dr * s, f < 0.12 ? G_DOT : glyph, cr, cg, cb);
        }
      }
      if (k > 0.5) { this.glow(r, c0 - 1, r0, G.plus, 0.9, 0.95, 1); this.glow(r, c0 + 1, r0, G.plus, 0.9, 0.95, 1); }
    }
  }

  private drawBursts(r: Raster, t: number, p: GemPainter) {
    const hue = this.hue;
    for (let e = 0; e < this.nEv; e++) {
      let dt = (t - this.ev[e * 5]) % LOOP;
      if (dt < 0) dt += LOOP;
      if (dt > 2.2) continue;
      const ox = this.ev[e * 5 + 1], oy = this.ev[e * 5 + 2], oz = this.ev[e * 5 + 3];
      const n = 22;
      for (let j = 0; j < n; j++) {
        const a = (j / n) * TAU + e * 1.7 + Math.sin(j * 12.9898 + e * 78.233) * 0.3;
        const sp = 0.6 + 0.7 * (0.5 + 0.5 * Math.sin(j * 4.1 + e * 2.3));
        const dist = (sp * (1 - Math.exp(-2.4 * dt))) / 2.4 * 1.6;
        const x = ox + Math.cos(a) * dist, y = oy + Math.sin(a) * dist * 0.9 - 0.12 * dt * dt, z = oz - 0.2;
        if (r.project(x, y, z, p.camX, p.camY, 0) === 0) continue;
        const life = 1 - dt / 2.2;
        const twinkle = 0.6 + 0.4 * Math.sin(dt * 19 + j * 2.1);
        const f = life * twinkle;
        spectrum((j * 0.37) % 1, hue);
        const w = 0.55 * life;
        const glyph = life > 0.7 ? G.star : life > 0.4 ? G.plus : life > 0.2 ? G_APOS : G_DOT;
        this.glow(r, Math.floor(r.out[0] / CW), Math.floor(r.out[1] / CH), glyph, (hue[0] * (1 - w) + w) * f, (hue[1] * (1 - w) + w) * f, (hue[2] * (1 - w) + w) * f);
      }
    }
  }

  private drawMotes(r: Raster, t: number, p: GemPainter) {
    const m = this.motes, g = r.g;
    const tiles = this.moteTiles;
    for (let i = 0; i < this.nMotes; i++) {
      const z = m[i * 6 + 2], sc = (CAM_D + z) / CAM_D;
      // a slow drift up and to the right, each mote through its own tile: whole crossings per loop,
      // hidden where it wraps
      let u = m[i * 6] + (m[i * 6 + 5] * t) / LOOP; u -= Math.floor(u);
      if (u < 0.03 || u > 0.97) continue;
      let v = m[i * 6 + 1] + (2 * t) / LOOP; v -= Math.floor(v);
      const ph = m[i * 6 + 3];
      const x = (((i % tiles) + u) / tiles - 0.5) * tiles * 4 * sc + 0.1 * Math.sin(3 * W * t + ph) + p.camX;
      const y = (v - 0.5) * 4.6 * sc;
      if (r.project(x, y, z, p.camX, p.camY, 0) === 0) continue;
      const c = Math.floor(r.out[0] / CW), rr = Math.floor(r.out[1] / CH);
      if (c < 0 || rr < 0 || c >= g.cols || rr >= g.rows) continue;
      const ci = rr * g.cols + c;
      if (g.glyph[ci] !== 0 && r.z[ci] < r.out[2]) continue;
      const tw = 0.5 + 0.5 * Math.sin((5 + (i % 4)) * W * t + ph * 3);
      const near = z < 1;
      const k = (0.1 + 0.22 * tw * tw) * (near ? 1.3 : 0.8);
      const sz = m[i * 6 + 4];
      const glyph = sz > 0.96 && tw > 0.8 ? G.plus : sz > 0.7 ? (tw > 0.6 ? G_APOS : G_BACK) : near ? G_COLON : G_DOT;
      g.glyph[ci] = glyph;
      g.ink[ci * 3] = 0.7 * k; g.ink[ci * 3 + 1] = 0.82 * k; g.ink[ci * 3 + 2] = 1.0 * k;
    }
  }
}
