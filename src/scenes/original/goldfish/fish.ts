// Original scene for this project (not derived from any other work).
// A fantail goldfish: a spine that follows its swim path (follow-the-leader along the path's arc
// length), a plump body of lit rings with scales, and translucent flowing fins whose rays carry the
// body's wave on past the tail.
import { Raster, G, lineGlyph } from '../../dragon/raster.js';
import { TAU, clamp, glyphId } from '../../kit/math.js';
import { LOOP, W, KEY, VIEW, HALF, cam, caustic, noise, type Rgb } from './common.js';

export interface Palette { back: Rgb; side: Rgb; belly: Rgb; patch: Rgb; patchAmt: number; fin: Rgb; edge: Rgb }
export const PALETTES: Palette[] = [
  { back: [0.98, 0.3, 0.06], side: [1.0, 0.56, 0.12], belly: [1.0, 0.84, 0.52], patch: [1.0, 0.94, 0.86], patchAmt: 0.12, fin: [1.0, 0.5, 0.2], edge: [1.0, 0.9, 0.78] },
  { back: [0.98, 0.95, 0.9], side: [0.97, 0.94, 0.9], belly: [0.94, 0.94, 0.92], patch: [0.96, 0.2, 0.08], patchAmt: 0.5, fin: [1.0, 0.9, 0.86], edge: [1.0, 1.0, 1.0] },
  { back: [1.0, 0.6, 0.12], side: [1.0, 0.78, 0.3], belly: [1.0, 0.92, 0.66], patch: [0.96, 0.32, 0.06], patchAmt: 0.32, fin: [1.0, 0.74, 0.36], edge: [1.0, 0.95, 0.8] },
];

export interface SwimOpts {
  size: number; palette: Palette;
  xc: number; zc: number; rx: number; rz: number; y0: number;
  laps: number; dir: number; fig8: boolean; ph: number;
  beats: number; // tail beats per loop (integer)
  uneven?: number; // hero path: speed swing that makes the turns quick
  hover?: boolean; // the hero hovers in view and turns around on the spot
  seed: number;
}

const TAB_HZ = 20;
const N_TAB = LOOP * TAB_HZ;
const PU = [0, 0.04, 0.12, 0.25, 0.42, 0.6, 0.78, 0.9, 1];
const PH = [0.05, 0.15, 0.27, 0.35, 0.38, 0.33, 0.2, 0.1, 0.07];
function profile(u: number): number {
  for (let i = 1; i < PU.length; i++) if (u <= PU[i]) {
    const t = (u - PU[i - 1]) / (PU[i] - PU[i - 1]);
    const e = t * t * (3 - 2 * t);
    return PH[i - 1] + (PH[i] - PH[i - 1]) * e;
  }
  return PH[PH.length - 1];
}
const BODY_L = 1.45;
const PATCH_U = 48, PATCH_T = 40; // body length (snout to tail root) at size 1
const G_HI = glyphId('$'), G_MID = glyphId('8'), G_LO = glyphId('o'), G_FINE = glyphId(':');
const GEYE = glyphId('O');
const GO = glyphId('o'), GAT = glyphId('@'), GCOLON = glyphId(':'), GQ = glyphId("'");

export class Fish {
  readonly o: SwimOpts;
  private tab: Float64Array; private cum: Float64Array;
  private K: number; private ds: number;
  private pos: Float64Array; private T: Float64Array; private S: Float64Array; private U: Float64Array;
  private hgt: Float64Array; private wid: Float64Array;
  private cw: number;
  private patch: Float32Array;
  private phase = 0;
  private hx0 = 0; private hy0 = 0;
  /** head position of the frame, for the pond to react to */
  hx = 0; hz = 0;

  constructor(o: SwimOpts, cellWorld: number) {
    this.o = o;
    this.cw = cellWorld;
    this.tab = new Float64Array(N_TAB * 3);
    for (let i = 0; i < N_TAB; i++) this.pathAt(i / TAB_HZ, this.tab, i * 3);
    this.cum = new Float64Array(2 * N_TAB + 1);
    for (let j = 1; j <= 2 * N_TAB; j++) {
      const a = ((j - 1) % N_TAB) * 3, b = (j % N_TAB) * 3;
      this.cum[j] = this.cum[j - 1] + Math.hypot(this.tab[b] - this.tab[a], this.tab[b + 1] - this.tab[a + 1], this.tab[b + 2] - this.tab[a + 2]);
    }
    const L = BODY_L * o.size;
    this.ds = Math.max(0.012, cellWorld * 0.5);
    this.K = Math.max(8, Math.ceil(L / this.ds));
    const K = this.K;
    this.ds = L / (K - 1);
    this.pos = new Float64Array(K * 3); this.T = new Float64Array(K * 3); this.S = new Float64Array(K * 3); this.U = new Float64Array(K * 3);
    this.hgt = new Float64Array(K); this.wid = new Float64Array(K);
    for (let k = 0; k < K; k++) { const h = profile(k / (K - 1)) * o.size; this.hgt[k] = h; this.wid[k] = h * 0.74; }
    // the colour patches never change on a fish: bake them into a small table
    this.patch = new Float32Array(PATCH_U * PATCH_T);
    for (let i = 0; i < PATCH_U; i++) for (let j = 0; j < PATCH_T; j++) {
      const u = (i + 0.5) / PATCH_U, th = ((j + 0.5) / PATCH_T) * TAU;
      const nn = noise(u * 2.6 + o.seed * 13.1, th * 0.7 + o.seed * 7.7 + (Math.cos(th) < 0 ? 31 : 0));
      this.patch[i * PATCH_T + j] = clamp((nn - (1 - o.palette.patchAmt * 1.4) * 0.75) * 6, 0, 1);
    }
  }

  pathAt(t: number, out: Float64Array, i = 0) {
    const o = this.o;
    if (o.uneven) {
      // KEEP: the hero cruises slowly side-on through the middle and turns fast at the ends
      // (th races where cos th = +-1), so the head-on view during a turn is brief.
      const th = o.dir * (W * t + o.uneven * Math.sin(2 * W * t)) + o.ph;
      out[i] = o.xc + o.rx * Math.cos(th);
      out[i + 2] = o.zc + o.rz * Math.sin(th);
      out[i + 1] = o.y0 + 0.06 * Math.sin(2 * W * t + 1) + 0.03 * Math.sin(5 * W * t);
      return;
    }
    const th = o.dir * (o.laps * W * t + 0.25 * Math.sin(W * t + o.ph)) + o.ph;
    if (o.fig8) {
      out[i] = o.xc + o.rx * Math.sin(th);
      out[i + 2] = o.zc + o.rz * Math.sin(2 * th) * 0.8;
    } else {
      out[i] = o.xc + o.rx * Math.cos(th) + 0.16 * o.rx * Math.cos(3 * th + o.ph);
      out[i + 2] = o.zc + o.rz * Math.sin(th) + 0.14 * o.rz * Math.sin(2 * th + 1);
    }
    out[i + 1] = o.y0 + 0.1 * Math.sin(2 * W * t + o.ph * 2) + 0.05 * Math.sin(5 * W * t + o.ph);
  }

  /**
   * Heading of a hovering fish (radians in the water plane; 0 faces +x). KEEP: it dwells side-on
   * and turns around in 2.6 s four times per loop, each turn a smoothstep, so the head-on and
   * tail-on views pass quickly. Guard: tools/original_goldfish_measure.mts (no area dips).
   */
  private heading(t: number): number {
    const seg = LOOP / 4;
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const k = Math.floor(tt / seg), ts = tt - k * seg;
    const turnAt = seg * 0.55, dur = 2.6;
    const e = clamp((ts - turnAt) / dur, 0, 1);
    const sm = e * e * e * (e * (6 * e - 15) + 10); // smootherstep: gentle start, quick middle
    return Math.PI * (k + sm) + 0.12 * Math.sin(3 * W * t + this.o.ph);
  }

  private spine(t: number) {
    const K = this.K, ds = this.ds, { tab, cum, pos, T, S, U } = this;
    if (this.o.hover) { this.hoverSpine(t); this.frames(); return; }
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const ih = tt * TAB_HZ;
    let j = Math.floor(ih) + N_TAB;
    const frac = ih - Math.floor(ih);
    const head = cum[j] + (cum[j + 1] - cum[j]) * frac;
    for (let k = 0; k < K; k++) {
      const target = head - k * ds;
      while (j > 0 && cum[j] > target) j--;
      const i0 = (j % N_TAB) * 3, i1 = ((j + 1) % N_TAB) * 3;
      const seg = cum[j + 1] - cum[j];
      const f = seg > 1e-9 ? (target - cum[j]) / seg : 0;
      pos[k * 3] = tab[i0] + (tab[i1] - tab[i0]) * f;
      pos[k * 3 + 1] = tab[i0 + 1] + (tab[i1 + 1] - tab[i0 + 1]) * f;
      pos[k * 3 + 2] = tab[i0 + 2] + (tab[i1 + 2] - tab[i0 + 2]) * f;
    }
    // the front of a goldfish is stiff: hold it straight along the chord from the snout to mid
    // body and let only the rear follow the curve of the path
    {
      const k1 = Math.round((K - 1) * 0.55);
      let dx = pos[0] - pos[k1 * 3], dy = pos[1] - pos[k1 * 3 + 1], dz = pos[2] - pos[k1 * 3 + 2];
      const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
      for (let k = 1; k < K; k++) {
        const u = k / (K - 1);
        const w = u < 0.4 ? 0 : u > 0.8 ? 1 : (3 - 2 * ((u - 0.4) / 0.4)) * ((u - 0.4) / 0.4) ** 2;
        if (w >= 1) break;
        const rx = pos[0] - dx * k * ds, ry = pos[1] - dy * k * ds, rz = pos[2] - dz * k * ds;
        pos[k * 3] = rx + (pos[k * 3] - rx) * w; pos[k * 3 + 1] = ry + (pos[k * 3 + 1] - ry) * w; pos[k * 3 + 2] = rz + (pos[k * 3 + 2] - rz) * w;
      }
    }
    this.frames();
  }

  /** Frames along the spine, the swimming wave, and frames bent along the wave. */
  private frames() {
    const K = this.K, { pos, T, S, U } = this;
    // frames on the bare path: forward, side, up (kept close to world up)
    for (let k = 0; k < K; k++) {
      const a = Math.max(0, k - 1) * 3, b = Math.min(K - 1, k + 1) * 3;
      let fx = pos[a] - pos[b], fy = pos[a + 1] - pos[b + 1], fz = pos[a + 2] - pos[b + 2];
      const l = Math.hypot(fx, fy, fz) || 1;
      fx /= l; fy /= l; fz /= l;
      let ux = -fx * fy, uy = 1 - fy * fy, uz = -fz * fy;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      T[k * 3] = fx; T[k * 3 + 1] = fy; T[k * 3 + 2] = fz;
      U[k * 3] = ux; U[k * 3 + 1] = uy; U[k * 3 + 2] = uz;
      S[k * 3] = uy * fz - uz * fy; S[k * 3 + 1] = uz * fx - ux * fz; S[k * 3 + 2] = ux * fy - uy * fx;
    }
    // the swimming wave: small at the head, strong at the tail root
    const ph = this.phase, sz = this.o.size;
    for (let k = 0; k < K; k++) {
      const u = k / (K - 1);
      const a = sz * (0.012 + 0.1 * u * u) * Math.sin(ph - u * 4.2);
      pos[k * 3] += S[k * 3] * a; pos[k * 3 + 1] += S[k * 3 + 1] * a; pos[k * 3 + 2] += S[k * 3 + 2] * a;
    }
    // bend the frames along the wave so the body follows its own curve
    for (let k = 1; k < K; k++) {
      const a = (k - 1) * 3, b = k * 3;
      let fx = pos[a] - pos[b], fy = pos[a + 1] - pos[b + 1], fz = pos[a + 2] - pos[b + 2];
      const l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
      const ux = U[b], uy = U[b + 1], uz = U[b + 2];
      T[b] = fx; T[b + 1] = fy; T[b + 2] = fz;
      S[b] = uy * fz - uz * fy; S[b + 1] = uz * fx - ux * fz; S[b + 2] = ux * fy - uy * fx;
    }
    this.hx = pos[0]; this.hz = pos[2];
  }

  /** A hovering fish: its body centre drifts slowly, it faces along heading(t) and bends into turns. */
  private hoverSpine(t: number) {
    const o = this.o, K = this.K, ds = this.ds, pos = this.pos;
    const psi = this.heading(t);
    const turn = (this.heading(t + 0.05) - this.heading(t - 0.05)) / 0.1; // rad/s
    const bend = clamp(turn * 0.45, -1.4, 1.4); // the body curls into the turn
    const L = ds * (K - 1);
    // centre of the body, drifting a little forward along its heading as it hovers
    const cx = o.xc + o.rx * (0.7 * Math.sin(W * t + o.ph) + 0.3 * Math.sin(3 * W * t));
    const cy = o.y0 + 0.06 * Math.sin(2 * W * t + 1) + 0.03 * Math.sin(5 * W * t);
    const cz = o.zc + o.rz * Math.sin(2 * W * t + 1.3);
    // build from the head back, angle bending along the body, then centre it
    let x = 0, z = 0, sx = 0, sz = 0;
    for (let k = 0; k < K; k++) {
      const u = k / (K - 1);
      if (k > 0) { const a = psi - bend * u * u; x -= ds * Math.cos(a); z -= ds * Math.sin(a); }
      pos[k * 3] = x; pos[k * 3 + 2] = z;
      sx += x; sz += z;
    }
    sx /= K; sz /= K;
    for (let k = 0; k < K; k++) { pos[k * 3] += cx - sx; pos[k * 3 + 1] = cy; pos[k * 3 + 2] += cz - sz; }
    void L;
  }

  draw(r: Raster, t: number) {
    const o = this.o;
    this.phase = TAU * o.beats * t / LOOP + o.ph * 3;
    this.spine(t);
    this.drawBody(r, t);
    this.drawFins(r, t);
  }

  private drawBody(r: Raster, t: number) {
    const { pos, T, S, U, K, hgt, wid } = this;
    const pal = this.o.palette, seed = this.o.seed;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const step = this.cw * 0.6;
    for (let k = 0; k < K; k++) {
      const u = k / (K - 1);
      const h = hgt[k], w = wid[k];
      const px = pos[k * 3], py = pos[k * 3 + 1], pz = pos[k * 3 + 2];
      const sx = S[k * 3], sy = S[k * 3 + 1], sz = S[k * 3 + 2];
      const ux = U[k * 3], uy = U[k * 3 + 1], uz = U[k * 3 + 2];
      const M = clamp(Math.ceil((TAU * Math.max(h, w)) / step), 10, 320);
      // skip rings that are off the screen
      const shr = r.project(px, py, pz, cx, cy, cz);
      if (shr === 0) continue;
      const rpx = shr * (h > w ? h : w) + 24;
      if (r.out[0] < -rpx || r.out[0] > r.g.cols * 12 + rpx || r.out[1] < -rpx || r.out[1] > r.g.rows * 18 + rpx) continue;
      // the body's direction on the screen, for hatching along it
      const rsx = r.out[0], rsy = r.out[1];
      if (k === 0) { this.hx0 = rsx; this.hy0 = rsy; continue; }
      const hatch = lineGlyph(this.hx0 - rsx, this.hy0 - rsy);
      this.hx0 = rsx; this.hy0 = rsy;
      const ca = 0.88 + 0.45 * caustic(px, pz);
      const along = u * 22;
      const row = Math.floor(along), fr = along - row;
      // walk the ring by rotation (no trig per sample) and skip the far side before any other work
      const svh = (sx * VIEW[0] + sy * VIEW[1] + sz * VIEW[2]) * h, uvw = (ux * VIEW[0] + uy * VIEW[1] + uz * VIEW[2]) * w;
      const dth = TAU / M, cd = Math.cos(dth), sd = Math.sin(dth);
      const th0 = row & 1 ? Math.PI / M : 0;
      let c = Math.cos(th0), s = Math.sin(th0);
      for (let m = 0; m < M; m++) {
        if (m > 0) { const c2 = c * cd - s * sd; s = s * cd + c * sd; c = c2; }
        const nvRaw = c * svh + s * uvw;
        const nl2 = c * c * h * h + s * s * w * w;
        if (nvRaw < 0 && nvRaw * nvRaw > 0.0225 * nl2) continue; // the far side is hidden anyway
        const th = th0 + m * dth;
        let nx = sx * c * h + ux * s * w, ny = sy * c * h + uy * s * w, nz = sz * c * h + uz * s * w;
        const nl = Math.sqrt(nl2) || 1; nx /= nl; ny /= nl; nz /= nl;
        const nv = nvRaw / nl;
        const x = px + sx * w * c + ux * h * s, y = py + sy * w * c + uy * h * s, z = pz + sz * w * c + uz * h * s;
        const kd = nx * KEY[0] + ny * KEY[1] + nz * KEY[2];
        const rim = 1 - Math.abs(nv);
        const hl = nx * HALF[0] + ny * HALF[1] + nz * HALF[2];
        const spec = hl > 0 ? Math.pow(hl, 40) * 0.55 : 0;
        let lum = (0.26 + 0.78 * (kd > 0 ? kd : -0.42 * kd)) * ca + 0.45 * rim * rim * rim; // the pale bottom bounces light onto the belly
        // scales: staggered discs, darker seams between them
        const around = (th / TAU) * 26;
        const fy = around - Math.floor(around);
        const disc = Math.pow(Math.sin(Math.PI * clamp(fr, 0.03, 0.97)) * Math.sin(Math.PI * clamp(fy, 0.03, 0.97)), 0.5);
        lum *= 0.9 + 0.1 * disc;
        // colour: deep back, bright flank, pale belly, and patches
        let cr: number, cg: number, cb: number;
        if (s > 0.35) { const q = clamp((s - 0.35) / 0.5, 0, 1); cr = pal.side[0] + (pal.back[0] - pal.side[0]) * q; cg = pal.side[1] + (pal.back[1] - pal.side[1]) * q; cb = pal.side[2] + (pal.back[2] - pal.side[2]) * q; }
        else if (s < -0.15) { const q = clamp((-0.15 - s) / 0.5, 0, 1); cr = pal.side[0] + (pal.belly[0] - pal.side[0]) * q; cg = pal.side[1] + (pal.belly[1] - pal.side[1]) * q; cb = pal.side[2] + (pal.belly[2] - pal.side[2]) * q; }
        else { cr = pal.side[0]; cg = pal.side[1]; cb = pal.side[2]; }
        if (s > -0.5) {
          const pq = this.patch[(Math.min(PATCH_U - 1, (u * PATCH_U) | 0) * PATCH_T) + Math.min(PATCH_T - 1, ((th / TAU) * PATCH_T) | 0)];
          cr += (pal.patch[0] - cr) * pq; cg += (pal.patch[1] - cg) * pq; cb += (pal.patch[2] - cb) * pq;
        }
        // head: a smoother, brighter hood
        if (u < 0.14) lum = lum * 0.85 + 0.08;
        lum = clamp(lum + spec, 0, 1);
        // KEEP: glints ripple along the scales with the swimming wave, after the clamp so even the
        // brightest scales change class; the hovering hero would otherwise hold letters for 20 s.
        // Guard: original-goldfish test "no cell keeps the same glyph lit for 20 s".
        const wv = Math.sin(u * 19 - this.phase * 0.5 + th * 2.2);
        lum *= 0.8 + 0.2 * wv * (0.6 + 0.4 * Math.sin(u * 7 + 5 * W * t));
        // KEEP: few glyph classes so the flank shades smoothly: bright scales, then fine hatching
        // along the body for the mid and shadow tones (no letter soup on the belly).
        const sh = r.project(x, y, z, cx, cy, cz);
        if (!sh) continue;
        const gl = lum > 0.8 ? G_HI : lum > 0.64 ? G_MID : lum > 0.5 ? G_LO : lum > 0.3 ? (wv > -0.35 ? hatch : G_FINE) : lum > 0.17 ? G_FINE : G.dot;
        const kk = 0.3 + 0.78 * lum;
        r.put(r.out[0], r.out[1], r.out[2], gl, (cr + spec) * kk, (cg + spec) * kk, (cb + spec) * kk);
      }
    }
    // silhouette: the two rim lines where the body turns away from the camera
    {
      let lx0 = 0, ly0 = 0, lz0 = 0, rx0 = 0, ry0 = 0, rz0 = 0;
      const vx = VIEW[0], vy = VIEW[1], vz = VIEW[2];
      const step2 = Math.max(1, Math.round(K / 60));
      for (let k = 0; k < K; k += step2) {
        const b = k * 3, h = hgt[k], w = wid[k];
        const sv = S[b] * vx + S[b + 1] * vy + S[b + 2] * vz, uv = U[b] * vx + U[b + 1] * vy + U[b + 2] * vz;
        const th = Math.atan2(-h * sv, w * uv);
        const c = Math.cos(th), sn = Math.sin(th);
        const ox = S[b] * w * c + U[b] * h * sn, oy = S[b + 1] * w * c + U[b + 1] * h * sn, oz = S[b + 2] * w * c + U[b + 2] * h * sn;
        const ax = pos[b] + ox, ay = pos[b + 1] + oy, az = pos[b + 2] + oz;
        const bx = pos[b] - ox, by = pos[b + 1] - oy, bz = pos[b + 2] - oz;
        if (k > 0) {
          const u = k / (K - 1);
          const kk = 0.55 + 0.3 * (1 - u);
          r.stroke(lx0, ly0, lz0, ax, ay, az, pal.edge[0] * kk, pal.edge[1] * kk * 0.85, pal.edge[2] * kk * 0.6, cx, cy, cz);
          r.stroke(rx0, ry0, rz0, bx, by, bz, pal.edge[0] * kk, pal.edge[1] * kk * 0.85, pal.edge[2] * kk * 0.6, cx, cy, cz);
        }
        lx0 = ax; ly0 = ay; lz0 = az; rx0 = bx; ry0 = by; rz0 = bz;
      }
    }
    // eyes: dark, with a gold ring and a glint
    const ke = Math.round((K - 1) * 0.1);
    for (let sd = -1; sd <= 1; sd += 2) {
      const h = hgt[ke], w = wid[ke];
      const b = ke * 3;
      // on the surface, a little proud of it (goldfish eyes bulge)
      const ec = 0.86 * 1.08, es = 0.5 * 1.08;
      const ex = pos[b] + S[b] * sd * w * ec + U[b] * h * es, ey = pos[b + 1] + S[b + 1] * sd * w * ec + U[b + 1] * h * es, ez = pos[b + 2] + S[b + 2] * sd * w * ec + U[b + 2] * h * es;
      const facing = (S[b] * sd) * VIEW[0] + (S[b + 1] * sd) * VIEW[1] + (S[b + 2] * sd) * VIEW[2] + 0.4 * (U[b] * VIEW[0] + U[b + 1] * VIEW[1] + U[b + 2] * VIEW[2]);
      if (facing < -0.1) continue;
      const er = 0.07 * this.o.size;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU;
        const qx = ex + (T[b] * Math.cos(a) + U[b] * Math.sin(a)) * er, qy = ey + (T[b + 1] * Math.cos(a) + U[b + 1] * Math.sin(a)) * er, qz = ez + (T[b + 2] * Math.cos(a) + U[b + 2] * Math.sin(a)) * er;
        if (r.project(qx, qy, qz, cx, cy, cz)) r.put(r.out[0], r.out[1], r.out[2] - 0.03, GEYE, 1.0, 0.86, 0.5);
      }
      if (r.project(ex, ey, ez, cx, cy, cz)) r.put(r.out[0], r.out[1], r.out[2] - 0.05, GAT, 0.32, 0.12, 0.1);
      if (r.project(ex + VIEW[0] * er * 0.3 - T[b] * er * 0.3, ey + U[b + 1] * er * 0.4, ez, cx, cy, cz)) r.put(r.out[0], r.out[1], r.out[2] - 0.06, GQ, 1, 1, 1);
    }
  }

  // reusable endpoint buffers for fins
  private ra = new Float64Array(3); private rb = new Float64Array(3);
  private da = new Float64Array(3); private db = new Float64Array(3);
  private wv = new Float64Array(3); private wv2 = new Float64Array(3);
  private edge = new Float64Array(3);

  private drawFins(r: Raster, t: number) {
    const { pos, T, S, U, K, hgt, wid } = this;
    const sz = this.o.size, ph = this.phase;
    const { ra, rb, da, db, wv, wv2 } = this;
    const set = (v: Float64Array, a: number, b: number, c: number) => { v[0] = a; v[1] = b; v[2] = c; };
    const at = (u: number) => Math.min(K - 1, Math.max(0, Math.round(u * (K - 1)))) * 3;
    // ---- tail: two wide lobes fanning from the tail root, splayed sideways and drooping
    {
      const b = (K - 1) * 3;
      const tx = -T[b], ty = -T[b + 1], tz = -T[b + 2];
      const breathe = 0.12 * Math.sin(2 * W * t * 3 + this.o.ph);
      for (let s = -1; s <= 1; s += 2) {
        set(ra, pos[b], pos[b + 1], pos[b + 2]); set(rb, pos[b], pos[b + 1], pos[b + 2]);
        const a0 = 0.1, a1 = 1.05 + breathe;
        set(da, tx * Math.cos(a0) + S[b] * s * Math.sin(a0) - U[b] * 0.12, ty * Math.cos(a0) + S[b + 1] * s * Math.sin(a0) - U[b + 1] * 0.12, tz * Math.cos(a0) + S[b + 2] * s * Math.sin(a0) - U[b + 2] * 0.12);
        set(db, tx * Math.cos(a1) + S[b] * s * Math.sin(a1) - U[b] * 0.4, ty * Math.cos(a1) + S[b + 1] * s * Math.sin(a1) - U[b + 1] * 0.4, tz * Math.cos(a1) + S[b + 2] * s * Math.sin(a1) - U[b + 2] * 0.4);
        set(wv, S[b], S[b + 1], S[b + 2]); set(wv2, U[b], U[b + 1], U[b + 2]);
        this.fin(r, 0.7 * sz, 0.64 * sz, 1, sz * 0.14, sz * 0.07, ph - 4.2, 3.4, 0.85, s * 0.9, 8);
      }
    }
    // ---- dorsal fin: tall, leaning back, rippling
    {
      const b0 = at(0.2), b1 = at(0.6);
      set(ra, pos[b0] + U[b0] * hgt[b0 / 3] * 0.95, pos[b0 + 1] + U[b0 + 1] * hgt[b0 / 3] * 0.95, pos[b0 + 2] + U[b0 + 2] * hgt[b0 / 3] * 0.95);
      set(rb, pos[b1] + U[b1] * hgt[b1 / 3] * 0.95, pos[b1 + 1] + U[b1 + 1] * hgt[b1 / 3] * 0.95, pos[b1 + 2] + U[b1 + 2] * hgt[b1 / 3] * 0.95);
      set(da, U[b0] * 0.9 - T[b0] * 0.4, U[b0 + 1] * 0.9 - T[b0 + 1] * 0.4, U[b0 + 2] * 0.9 - T[b0 + 2] * 0.4);
      set(db, U[b1] * 0.45 - T[b1] * 0.9, U[b1 + 1] * 0.45 - T[b1 + 1] * 0.9, U[b1 + 2] * 0.45 - T[b1 + 2] * 0.9);
      set(wv, S[b1], S[b1 + 1], S[b1 + 2]); set(wv2, -T[b1], -T[b1 + 1], -T[b1 + 2]);
      this.fin(r, 0.36 * sz, 0.3 * sz, 2, sz * 0.06, sz * 0.03, ph - 1.5, 2.2, 0.85, 0, 6);
    }
    // ---- pectoral, pelvic and anal fins in pairs
    for (let s = -1; s <= 1; s += 2) {
      // pectoral: paddling near the head
      let b = at(0.22);
      let h = hgt[b / 3], w = wid[b / 3];
      set(ra, pos[b] + S[b] * s * w * 0.75 - U[b] * h * 0.45, pos[b + 1] + S[b + 1] * s * w * 0.75 - U[b + 1] * h * 0.45, pos[b + 2] + S[b + 2] * s * w * 0.75 - U[b + 2] * h * 0.45);
      set(rb, ra[0] - T[b] * 0.06 * sz, ra[1] - T[b + 1] * 0.06 * sz, ra[2] - T[b + 2] * 0.06 * sz);
      const pad = Math.sin(2 * this.phase + s);
      set(da, S[b] * s * (0.7 + 0.2 * pad) - T[b] * 0.3 - U[b] * 0.45, S[b + 1] * s * (0.7 + 0.2 * pad) - T[b + 1] * 0.3 - U[b + 1] * 0.45, S[b + 2] * s * (0.7 + 0.2 * pad) - T[b + 2] * 0.3 - U[b + 2] * 0.45);
      set(db, S[b] * s * 0.35 - T[b] * 0.85 - U[b] * 0.3, S[b + 1] * s * 0.35 - T[b + 1] * 0.85 - U[b + 1] * 0.3, S[b + 2] * s * 0.35 - T[b + 2] * 0.85 - U[b + 2] * 0.3);
      set(wv, U[b], U[b + 1], U[b + 2]); set(wv2, S[b] * s, S[b + 1] * s, S[b + 2] * s);
      this.fin(r, 0.3 * sz, 0.26 * sz, 3, sz * 0.06, sz * 0.03, 2 * this.phase + s, 2.0, 0.8, 0, 5);
      // pelvic
      b = at(0.5); h = hgt[b / 3]; w = wid[b / 3];
      set(ra, pos[b] + S[b] * s * w * 0.3 - U[b] * h * 0.9, pos[b + 1] + S[b + 1] * s * w * 0.3 - U[b + 1] * h * 0.9, pos[b + 2] + S[b + 2] * s * w * 0.3 - U[b + 2] * h * 0.9);
      set(rb, ra[0] - T[b] * 0.08 * sz, ra[1] - T[b + 1] * 0.08 * sz, ra[2] - T[b + 2] * 0.08 * sz);
      set(da, -U[b] * 0.75 - T[b] * 0.4 + S[b] * s * 0.4, -U[b + 1] * 0.75 - T[b + 1] * 0.4 + S[b + 1] * s * 0.4, -U[b + 2] * 0.75 - T[b + 2] * 0.4 + S[b + 2] * s * 0.4);
      set(db, -U[b] * 0.4 - T[b] * 0.9 + S[b] * s * 0.3, -U[b + 1] * 0.4 - T[b + 1] * 0.9 + S[b + 1] * s * 0.3, -U[b + 2] * 0.4 - T[b + 2] * 0.9 + S[b + 2] * s * 0.3);
      set(wv, S[b] * s, S[b + 1] * s, S[b + 2] * s); set(wv2, -T[b], -T[b + 1], -T[b + 2]);
      this.fin(r, 0.26 * sz, 0.22 * sz, 4, sz * 0.05, sz * 0.02, ph - 2.2 + s, 2.0, 0.75, 0, 4);
      // anal
      b = at(0.8); h = hgt[b / 3];
      set(ra, pos[b] + S[b] * s * 0.02 - U[b] * h * 0.85, pos[b + 1] + S[b + 1] * s * 0.02 - U[b + 1] * h * 0.85, pos[b + 2] + S[b + 2] * s * 0.02 - U[b + 2] * h * 0.85);
      set(rb, ra[0] - T[b] * 0.1 * sz, ra[1] - T[b + 1] * 0.1 * sz, ra[2] - T[b + 2] * 0.1 * sz);
      set(da, -U[b] * 0.8 - T[b] * 0.5 + S[b] * s * 0.3, -U[b + 1] * 0.8 - T[b + 1] * 0.5 + S[b + 1] * s * 0.3, -U[b + 2] * 0.8 - T[b + 2] * 0.5 + S[b + 2] * s * 0.3);
      set(db, -U[b] * 0.35 - T[b] * 0.95 + S[b] * s * 0.3, -U[b + 1] * 0.35 - T[b + 1] * 0.95 + S[b + 1] * s * 0.3, -U[b + 2] * 0.35 - T[b + 2] * 0.95 + S[b + 2] * s * 0.3);
      this.fin(r, 0.24 * sz, 0.2 * sz, 5, sz * 0.05, sz * 0.02, ph - 3.4 + s, 2.0, 0.7, 0, 4);
    }
  }

  /**
   * A fin membrane between the root line ra..rb, its rays turning from da to db. Each ray point is
   * pushed along wv by a wave travelling out along the ray (so the fin trails the body's motion)
   * and along wv2 by a slower flutter. Rays are line letters; the membrane between them is faint.
   */
  private fin(r: Raster, lenA: number, lenB: number, kind: number, amp: number, amp2: number, ph: number, waveK: number, glow: number, fork: number, rays: number) {
    const { ra, rb, da, db, wv, wv2, edge } = this;
    const pal = this.o.palette;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const cell = this.cw * 0.62;
    const span = Math.max(Math.hypot(rb[0] - ra[0], rb[1] - ra[1], rb[2] - ra[2]), Math.hypot(db[0] - da[0], db[1] - da[1], db[2] - da[2]) * Math.max(lenA, lenB));
    const nA = clamp(Math.ceil(span / cell), 3, 120);
    const nR = clamp(Math.ceil(Math.max(lenA, lenB) / cell), 3, 120);
    const rayEvery = Math.max(1, Math.round(nA / rays));
    let ex = 0, ey = 0, ez = 0;
    for (let ai = 0; ai <= nA; ai++) {
      const a = ai / nA;
      const ox = ra[0] + (rb[0] - ra[0]) * a, oy = ra[1] + (rb[1] - ra[1]) * a, oz = ra[2] + (rb[2] - ra[2]) * a;
      let dx = da[0] + (db[0] - da[0]) * a, dy = da[1] + (db[1] - da[1]) * a, dz = da[2] + (db[2] - da[2]) * a;
      const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
      let len = lenA + (lenB - lenA) * a;
      if (kind === 1) len *= (0.8 + 0.28 * Math.sin(Math.PI * a)) * (1 - 0.22 * Math.exp(-((a / 0.1) ** 2)));
      else len *= 0.55 + 0.45 * Math.sin(Math.PI * (0.12 + 0.88 * a));
      const isRay = ai % rayEvery === 0;
      let qx = ox, qy = oy, qz = oz;
      for (let ri = 1; ri <= nR; ri++) {
        const rr = ri / nR;
        const w1 = amp * Math.pow(rr, 1.4) * Math.sin(ph - rr * waveK - a * 1.2);
        const w2 = amp2 * rr * Math.sin(ph * 0.5 + 1.3 - rr * waveK * 1.4 + a * 2.4 + fork);
        const x = ox + dx * len * rr + wv[0] * w1 + wv2[0] * w2, y = oy + dy * len * rr + wv[1] * w1 + wv2[1] * w2, z = oz + dz * len * rr + wv[2] * w1 + wv2[2] * w2;
        if (isRay) {
          const k = (0.95 + 0.25 * rr) * glow;
          r.stroke(qx, qy, qz, x, y, z, (pal.fin[0] * (1 - rr) + pal.edge[0] * rr) * k, (pal.fin[1] * (1 - rr) + pal.edge[1] * rr) * k, (pal.fin[2] * (1 - rr) + pal.edge[2] * rr) * k, cx, cy, cz);
        } else if ((ri & 1) === 0 && ((ai >> 1) + (ri >> 1)) % 2 === 0) {
          // faint membrane: a sparse veil of dots, brighter towards the frilly edge
          if (r.project(x, y, z, cx, cy, cz)) {
            const k = (0.12 + 0.35 * rr * rr) * glow;
            r.put(r.out[0], r.out[1], r.out[2] + 0.02, rr > 0.6 ? GCOLON : G.dot, (pal.fin[0] * (1 - rr) + pal.edge[0] * rr) * k, (pal.fin[1] * (1 - rr) + pal.edge[1] * rr) * k, (pal.fin[2] * (1 - rr) + pal.edge[2] * rr) * k);
          }
        }
        qx = x; qy = y; qz = z;
      }
      // the free edge: a bright frill
      if (ai > 0) r.stroke(ex, ey, ez, qx, qy, qz, pal.edge[0] * 0.75 * glow + 0.1, pal.edge[1] * 0.7 * glow + 0.08, pal.edge[2] * 0.65 * glow + 0.06, cx, cy, cz);
      ex = qx; ey = qy; ez = qz;
    }
    void edge; void lineGlyph;
  }
}
