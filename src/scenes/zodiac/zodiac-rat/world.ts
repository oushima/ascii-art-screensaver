// Original scene for this project (not derived from any other work).
// The night of water around the hero, drawn per character cell by casting a ray from the camera:
// wet ground with puddles, a stream or a pond, a far bank with a ridge line, a low moon with drifting
// cloud wisps and a glitter path on the water, raindrop rings, low mist, and falling rain on top.
// Everything that depends on x repeats exactly every P world units, because the camera travels
// one period per loop.
import { CW, CH } from '../../dragon/raster.js';
import type { Grid } from '../../scene.js';
import { RAMP } from '../../dragon/raster.js';
import { glyphId, mulberry32 } from '../../kit/math.js';
import { Cam, noiseP, noise, ihash, frac } from './common.js';
import { GL } from './paint.js';

const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const TAU = Math.PI * 2;

export interface WorldOpts {
  P: number; L: number; cols: number; rows: number; seed: number;
  /** 'path': wet ground with puddles in front, a stream behind; 'pond': water everywhere near */
  kind: 'path' | 'pond';
  /** set-piece puddles: x, z, rx, rz */
  pools: number[];
  moonCam: [number, number]; // moon position in camera radians (x right, y up) relative to the view centre
  moonR: number; // radius in radians
}

export class World {
  o: WorldOpts;
  private dropX: Float32Array; private dropP: Float32Array; private dropK: Uint8Array;
  private nRing: number; private ringCs: number;
  private streamN: number; private mistN: number; private glitW: number; private puddleN: number; private ridgeN: number;
  // per frame
  private mX = 0; private mY = 0; private moonR = 0; private moonA = 0; private moonB = 0;
  t = 0;

  constructor(o: WorldOpts) {
    this.o = o;
    const rnd = mulberry32((o.seed | 0) ^ 0x3a1b);
    const n = Math.round((o.cols * o.rows) / 42);
    this.dropX = new Float32Array(n); this.dropP = new Float32Array(n); this.dropK = new Uint8Array(n);
    for (let i = 0; i < n; i++) { this.dropX[i] = rnd(); this.dropP[i] = rnd(); this.dropK[i] = rnd() < 0.3 ? 2 : rnd() < 0.5 ? 1 : 0; }
    this.nRing = Math.max(4, Math.round(o.P / 0.75));
    this.ringCs = o.P / this.nRing;
    this.streamN = Math.max(2, Math.round(o.P / 6));
    this.puddleN = Math.max(2, Math.round(o.P / 2.2));
    this.ridgeN = Math.max(2, Math.round(o.P / 3));
    this.mistN = Math.max(2, Math.round(o.P * 0.35));
    this.glitW = Math.min(1, Math.max(0.45, o.cols / 190));
  }

  /** centre line of the stream (path kind) */
  streamZ(x: number): number {
    return 2.5 + 0.9 * (noiseP((x * this.streamN) / this.o.P, 3.3, this.streamN) - 0.5);
  }

  /** water amount at a ground point: 1 open water, 0 dry; reflectivity for mirror images */
  water(x: number, z: number): number {
    const o = this.o;
    if (o.kind === 'pond') {
      // the pond's near shore is out of view; a far shore line behind
      const shore = 5.2 + 1.2 * (noiseP((x * this.streamN) / o.P, 8.1, this.streamN) - 0.5);
      return z < shore ? 1 : 0;
    }
    // stream
    const sz = this.streamZ(x);
    const dz = Math.abs(z - sz);
    if (dz < 0.85) return 1;
    if (dz < 1.0) return 0.5;
    // puddles on the path
    let w = 0;
    if (z < 1.3 && z > -3) {
      const v = noiseP((x * this.puddleN) / o.P, z * 0.9 + 11, this.puddleN);
      w = (v - 0.6) * 9;
    }
    const pl = o.pools;
    for (let i = 0; i < pl.length; i += 4) {
      let dx = x - pl[i];
      dx -= Math.round(dx / o.P) * o.P;
      const q = (dx * dx) / (pl[i + 2] * pl[i + 2]) + ((z - pl[i + 1]) * (z - pl[i + 1])) / (pl[i + 3] * pl[i + 3]);
      if (q < 1.2) w = Math.max(w, (1.2 - q) * 6);
    }
    return w > 1 ? 1 : w < 0 ? 0 : w;
  }

  /** reflectivity used by the painter's mirror pass (wet ground gives a faint image) */
  mask = (x: number, z: number) => {
    const w = this.water(x, z);
    return w > 0.45 ? 1 : w * 0.5;
  };

  /** Draw every cell that nothing nearer has claimed. */
  shade(g: Grid, zb: Float32Array, cam: Cam, t: number) {
    const o = this.o, cols = g.cols, rows = g.rows, P = o.P, L = o.L;
    this.t = t;
    const k = 1 / (cam.scale * cam.camD);
    // moon in camera radians, with a slow drift across the loop
    this.mX = o.moonCam[0] + 0.012 * Math.sin((TAU * t) / L + 0.4);
    this.mY = o.moonCam[1] + 0.004 * Math.sin((2 * TAU * t) / L + 1.1);
    this.moonR = o.moonR;
    const moonCol = cam.midX / CW + (this.mX / k) / CW;
    const horizonRow = (cam.midY - (Math.tan(-cam.pitch) / k)) / CH; // approx row of the horizon
    void horizonRow;
    const glyph = g.glyph, ink = g.ink;
    const ripK = Math.max(1, Math.round(P / 1.3));
    const rippleT = (TAU * 6 * t) / L;
    const flowT = (this.streamN * 2 * t) / L; // stream texture drift: whole lattice periods per loop
    const cloudT = (16 * t) / L;
    const ex = cam.ex, ey = cam.ey, ez = cam.ez;
    for (let r = 0; r < rows; r++) {
      const py = (r + 0.5) * CH;
      const b = (cam.midY - py) * k;
      // ray direction for column 0 and per-column step
      cam.toWorld((0.5 * CW - cam.midX) * k, b, 1);
      let dx = cam.o0, dy = cam.o1, dz = cam.o2;
      cam.toWorld(CW * k, 0, 0);
      const sx = cam.o0, sy = cam.o1, sz = cam.o2;
      for (let c = 0; c < cols; c++, dx += sx, dy += sy, dz += sz) {
        const i = r * cols + c;
        if (zb[i] < 1e8) continue;
        let gi = 0, cr = 0, cg = 0, cb = 0;
        if (dy < -1e-4) {
          const th = (ey - 0) / -dy;
          const gx = ex + dx * th, gz = ez + dz * th;
          const dist = th * Math.hypot(dx, dy, dz);
          if (gz < 60) {
            const fade = Math.min(1, Math.exp(-(dist - 7) / 16));
            const w = this.water(gx, gz);
            const farBank = o.kind === 'path' ? gz > this.streamZ(gx) + 1.0 : w === 0;
            if (w > 0.5) {
              // ---- open water
              // glitter path of the moon: a column under the moon, wider near the viewer
              const near = Math.min(1, 6 / dist);
              const wob = Math.sin(gz * 7.0 + rippleT * 2 + Math.sin((TAU * ripK * gx) / P) * 1.3) * (3 + 10 * near);
              const dc = (c - moonCol + wob) / ((2 + 16 * near * near) * this.glitW);
              let glit = Math.exp(-dc * dc);
              const sparkle = noiseP((gx * ripK) / P + 0.35 * Math.sin(rippleT * 1.5), gz * 5.0 + 0.3 * Math.sin(rippleT), ripK);
              glit *= sparkle > 0.55 ? (sparkle - 0.55) * 4.5 : 0;
              // raindrop rings
              const ring = this.ringAt(gx, gz, t, dist);
              // water texture: drifting contour lines
              const flow = o.kind === 'path' && !farBank && gz > 1.5 ? flowT : 0;
              const v = noiseP((gx * this.streamN * 3) / P - flow * 3, gz * 2.3 + 0.2 * Math.sin(rippleT * 0.5), this.streamN * 3);
              const cont = Math.abs(frac(v * 5 + 0.13 * Math.sin(rippleT + (TAU * this.streamN * gx) / P)) - 0.5);
              if (glit > 0.22) {
                const q = Math.min(1, glit);
                gi = q > 0.8 ? GL.star : q > 0.55 ? GL.eq : q > 0.38 ? GL.tilde : GL.dash;
                cr = 0.55 + 0.4 * q; cg = 0.68 + 0.3 * q; cb = 0.85 + 0.15 * q;
                const ff = 0.5 + 0.5 * fade; cr *= ff; cg *= ff; cb *= ff;
              } else if (ring > 0) {
                gi = this.ringGlyph;
                cr = 0.25 + 0.5 * ring; cg = 0.45 + 0.45 * ring; cb = 0.6 + 0.4 * ring;
                cr *= fade; cg *= fade; cb *= fade;
              } else if (cont < 0.07 * (0.35 + 0.65 * Math.min(1, dist / 9))) {
                gi = cont < 0.035 ? GL.tilde : GL.dash;
                const kk = (0.32 + 0.35 * near) * fade;
                cr = 0.05 * kk; cg = 0.32 * kk; cb = 0.55 * kk;
              }
            } else if (farBank) {
              // ---- far bank: dark ground with sparse stubble, thinning with distance
              const width = Math.round(P * 9);
              const x = Math.floor(gx * 9) % width;
              const h = ihash(x < 0 ? x + width : x, Math.floor(gz * 9));
              if (h < 0.1 * fade) {
                gi = h < 0.03 ? GL.tick : GL.comma;
                const kk = 0.35 * fade;
                cr = 0.06 * kk; cg = 0.3 * kk; cb = 0.32 * kk;
              }
            } else {
              // ---- wet ground: pebbles and grit, a faint sheen, small rain splashes
              // grit on a world grid whose spacing steps with distance, so near cells do not smear into runs
              const lv = dist < 5 ? 48 : dist < 9 ? 24 : 12;
              let xi = Math.floor(gx * lv); const per = Math.round(P * lv); xi %= per; if (xi < 0) xi += per;
              const h = ihash(xi + lv * 7919, Math.floor(gz * lv) + 977);
              const sheen = w * 0.6;
              if (h < 0.06 + sheen * 0.2) {
                gi = h < 0.008 ? GL.o : h < 0.035 ? GL.dot : GL.comma;
                const kk = (0.3 + 0.25 * near1(dist)) * fade;
                cr = 0.14 * kk; cg = 0.2 * kk; cb = 0.38 * kk;
              }
              const ring = this.ringAt(gx, gz, t, dist);
              if (ring > 0.5) { gi = GL.dot; cr = 0.4 * ring * fade; cg = 0.55 * ring * fade; cb = 0.75 * ring * fade; }
            }
            // low mist over the water and the far bank
            if (gi === 0 && dist > 9) {
              const m = noiseP((gx * this.mistN) / P, gz * 0.6, this.mistN) * 0.7 + noiseP((gx * this.mistN * 3) / P - (this.mistN * 3 * t) / L, gz * 1.7 + 4, this.mistN * 3) * 0.3;
              const mk = (m - 0.62) * 3 * Math.min(1, (dist - 9) / 6);
              if (mk > 0) { gi = mk > 0.3 ? GL.colon : GL.dot; const kk = Math.min(0.4, mk * 0.6); cr = 0.32 * kk; cg = 0.42 * kk; cb = 0.62 * kk; }
            }
          }
          if (gi === 0 && gz >= 60) { /* beyond the world: dark */ }
        } else {
          // ---- sky (camera space radians)
          const a = ((c + 0.5) * CW - cam.midX) * k, bb = b;
          const mx = a - this.mX, my = bb - this.mY;
          const md = Math.sqrt(mx * mx + my * my) / this.moonR;
          // clouds: thin wisps drifting across, silvered near the moon
          const cl = noiseP(a * 40 + cloudT, bb * 120 + 3, 16) * 0.65 + noiseP(a * 90 - cloudT * 2, bb * 260 + 9, 32) * 0.35;
          const cloud = (cl - 0.64) * 4 - Math.max(0, md - 3) * 0.06;
          if (md < 1) {
            const u = mx / this.moonR, v = my / this.moonR;
            const zz = Math.sqrt(Math.max(0, 1 - u * u - v * v));
            const sw = 0.25 * Math.sin((TAU * t) / L);
            const crat = noise(u * 2.6 + 20 + sw, v * 2.6 + 4) * 0.6 + noise(u * 6 + 7, v * 6 - sw) * 0.4;
            let lum = 0.55 + 0.4 * zz - 0.45 * Math.max(0, crat - 0.45);
            if (cloud > 0) lum *= 1 - Math.min(0.7, cloud);
            const n = RAMP_G.length;
            gi = RAMP_G[Math.min(n - 1, Math.floor((1 - lum) * (n - 1) * 0.7))];
            cr = 0.78 * lum + 0.15; cg = 0.84 * lum + 0.12; cb = 0.92 * lum + 0.08;
          } else if (cloud > 0 && md < 9) {
            const lit = Math.exp(-(md - 1) * 0.45);
            gi = cloud > 0.45 ? GL.tilde : GL.dash;
            const kk = 0.12 + 0.6 * lit;
            cr = 0.45 * kk; cg = 0.55 * kk; cb = 0.8 * kk;
          } else if (md < 3.2) {
            // halo: faint flickering dust of light
            const tick = Math.floor(t * 3 + ihash(c, r)) % (L * 3);
            const hh = ihash(c * 7 + tick * 131, r);
            if (hh < 0.25 * (3.2 - md) / 2.2) { gi = GL.dot; const kk = 0.35 * (3.2 - md) / 2.2; cr = 0.5 * kk; cg = 0.6 * kk; cb = 0.85 * kk; }
          } else if (cloud > -0.15 && bb < 0.06) {
            // distant ridge haze near the horizon
          }
          // far ridge line: a backdrop at fixed distance in world space (parallax as the camera travels)
          if (gi === 0 || md >= 1) {
            const zr = 40;
            if (dz > 0.05) {
              const tt = (zr - ez) / dz;
              const xr = ex + dx * tt, yr = ey + dy * tt;
              const hr = 1.6 + 2.2 * noiseP((xr * this.ridgeN) / P, 1.7, this.ridgeN) + 0.7 * noiseP((xr * this.ridgeN * 4) / P, 5.1, this.ridgeN * 4);
              if (yr < hr) {
                const edge = hr - yr;
                const px = CH * tt * k; // world size of a row at the ridge
                if (edge < px * 1.2) {
                  // the ridge line breathes with passing mist so it never sits still
                  const n2 = this.ridgeN * 4;
                  const mv = noiseP((xr * n2) / P - (2 * n2 * t) / L, 7.7, n2);
                  gi = mv > 0.62 ? GL.tilde : mv > 0.3 ? GL.dash : GL.us;
                  const kk = 0.6 + 0.6 * mv;
                  cr = 0.12 * kk; cg = 0.18 * kk; cb = 0.36 * kk;
                }
                else if (md >= 1) {
                  const width = Math.round(P * 3);
                  const x = Math.floor(xr * 3) % width;
                  const hh = ihash(x < 0 ? x + width : x, Math.floor(yr * 3));
                  if (hh < 0.05) { gi = GL.dot; cr = 0.06; cg = 0.1; cb = 0.22; } else { gi = 0; }
                }
              }
            }
          }
        }
        if (gi) {
          glyph[i] = gi;
          ink[i * 3] = cr > 1 ? 1 : cr; ink[i * 3 + 1] = cg > 1 ? 1 : cg; ink[i * 3 + 2] = cb > 1 ? 1 : cb;
        }
      }
    }
  }

  private ringGlyph = 0;
  /** brightness of a raindrop ring at a ground point (0 when none); sets ringGlyph */
  private ringAt(gx: number, gz: number, t: number, dist: number): number {
    const cs = this.ringCs, n = this.nRing, L = this.o.L;
    let i = Math.floor(gx / cs); const j = Math.floor(gz / cs);
    i %= n; if (i < 0) i += n;
    const h1 = ihash(i, j), h2 = ihash(i + 911, j), h3 = ihash(i, j + 5153);
    const k = 3 + Math.floor(h3 * 5); // rings per loop... scaled below
    const per = L / (k * 4);
    const age = frac(t / per + h1) * per;
    const R = age * 0.45;
    const rmax = cs * 0.42;
    if (R > rmax) return 0;
    const cx = (Math.floor(gx / cs) + 0.5 + (h2 - 0.5) * 0.12) * cs, cz = (j + 0.5 + (h1 - 0.5) * 0.12) * cs;
    const ddx = gx - cx, ddz = gz - cz;
    const d = Math.sqrt(ddx * ddx + ddz * ddz);
    const wdt = 0.01 + dist * 0.006;
    const e = Math.abs(d - R);
    if (e > wdt) return 0;
    this.ringGlyph = Math.abs(ddx) > d * 0.8 ? (ddx > 0 ? GL.rp : GL.lp) : GL.dash;
    return (1 - R / rmax) * (1 - e / wdt);
  }

  /** Falling rain in screen space, over the background and the mirror images. */
  rain(g: Grid, zb: Float32Array, t: number, wind: number) {
    const cols = g.cols, rows = g.rows, L = this.o.L;
    const n = this.dropX.length;
    const span = rows + 10;
    for (let d = 0; d < n; d++) {
      const kind = this.dropK[d];
      const k = kind === 2 ? 28 : kind === 1 ? 17 : 9; // whole falls per loop
      const y = frac(this.dropP[d] + (k * t) / L) * span - 5;
      const slope = wind * (kind === 2 ? 1 : 0.7);
      const x0 = this.dropX[d] * (cols + 20) - 10;
      const len = kind === 2 ? 2 : 1;
      const gl = kind === 0 ? GL.dot : slope < -0.18 ? GL.slash : slope > 0.18 ? GL.back : GL.pipe;
      const kk = kind === 2 ? 0.45 : kind === 1 ? 0.3 : 0.22;
      for (let s = 0; s < len; s++) {
        const yy = Math.floor(y - s);
        const xx = Math.floor(x0 + slope * (y - s));
        if (yy < 0 || yy >= rows || xx < 0 || xx >= cols) continue;
        const i = yy * cols + xx;
        if (zb[i] < 40) continue; // keep the creatures clear
        const f = kk * (1 - s * 0.3);
        g.glyph[i] = gl;
        g.ink[i * 3] = 0.42 * f; g.ink[i * 3 + 1] = 0.56 * f; g.ink[i * 3 + 2] = 0.86 * f;
      }
    }
  }
}

function near1(dist: number) { return Math.min(1, 5 / dist); }
