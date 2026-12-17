// Original scene for this project (not derived from any other work).
// The night orchard: a moon behind blossoming branches at three depths, a hanging bough over the
// rabbit's sitting spot, a mossy ground with glowing mushrooms, falling petals, a petal shower
// when the bough is bumped, petals kicked up by landings, and fireflies. The world repeats every
// D units in x so the camera can follow the rabbit and still close the loop.
import { Sculpt, rampGlyph, hashi, lineGlyph, CW, CH, type Mat } from './sculpt.js';
import { LOOP, T_BUMP, Script } from './script.js';
import { glyphId, mulberry32, clamp, TAU } from '../../kit/math.js';

const W = TAU / LOOP;
const MOON_Z = 4.6; // camera depth the moon is drawn at: in front of the far orchard, behind the mid one
const GL = { dot: glyphId('.'), comma: glyphId(','), quote: glyphId("'"), colon: glyphId(':'), star: glyphId('*'), plus: glyphId('+'), o: glyphId('o'), at: glyphId('@'), amp: glyphId('&'), pct: glyphId('%'), pipe: glyphId('|'), slash: glyphId('/'), back: glyphId('\\'), tick: glyphId('`'), dq: glyphId('"'), tilde: glyphId('~'), dash: glyphId('-'), v: glyphId('v'), eight: glyphId('8') };
const FLOWER_G = [GL.at, GL.star, GL.o, GL.amp, GL.pct, GL.eight, GL.star, GL.o];

interface Tree {
  x: number; z: number; // base
  n: number;
  par: Int16Array; len: Float32Array; ang: Float32Array; wid: Float32Array; dep: Uint8Array;
  // flowers: node index, along fraction, offset x/y, size, hue
  fn: number; fNode: Int16Array; fAlong: Float32Array; fOx: Float32Array; fOy: Float32Array; fSize: Float32Array; fHue: Float32Array;
  maxDep: number;
  special: boolean;
  bright: number;
  phase: number;
}

export interface Layer { z: number; trees: Tree[]; bright: number; scale: number; dens: number }

// value noise for the moon
const LAT = new Float32Array(64 * 64);
{ const r = mulberry32(0x3001); for (let i = 0; i < LAT.length; i++) LAT[i] = r(); }
function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = LAT[((yi & 63) << 6) | (xi & 63)], b = LAT[((yi & 63) << 6) | ((xi + 1) & 63)], c = LAT[(((yi + 1) & 63) << 6) | (xi & 63)], d = LAT[(((yi + 1) & 63) << 6) | ((xi + 1) & 63)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}


export class Orchard {
  layers: Layer[] = [];
  private nodeX = new Float32Array(256); private nodeY = new Float32Array(256); private nodeA = new Float32Array(256);
  private sx = new Float32Array(256); private sy = new Float32Array(256); private sz = new Float32Array(256); private sk = new Float32Array(256);
  private c3 = new Float64Array(3); private o3 = new Float64Array(3);
  private mush: Float32Array; // x, z, h, r, phase per mushroom
  private nMush: number;
  private ffly: Float32Array; private nFly: number;
  private petal: Float32Array; private nPetal: number;
  private burst: Float32Array; private nBurst = 140;
  private gsx: number; private gnx: number;
  readonly bough = { x: 0, y: 0, z: 0 };
  private ID = [0, 1, 0, 1, 0, 0, 0, 0, 1];
  private I3 = Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  private land = new Float64Array(6);
  stars: Float32Array;
  // spatial wave numbers that fit the world period, so the grass wind has no seam at the loop wrap
  private kx1: number; private kx2: number;

  constructor(readonly D: number, readonly script: Script, seed: number, readonly cols: number, readonly rows: number, viewW: number) {
    const rnd = mulberry32((seed | 0) ^ 0x0c4a2d);
    // layers: far, mid, near
    const specs = [
      { z: 5.6, spacing: 1.9, scale: 1.4, bright: 0.24, dens: 0.16 },
      { z: 2.7, spacing: 2.4, scale: 1.15, bright: 0.55, dens: 0.42 },
      { z: 0.9, spacing: 3.0, scale: 1.1, bright: 0.9, dens: 0.85 },
    ];
    for (const sp of specs) {
      const n = Math.max(2, Math.round(D / sp.spacing));
      const L: Layer = { z: sp.z, trees: [], bright: sp.bright, scale: sp.scale, dens: sp.dens };
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.2 + 0.6 * rnd()) * D) / n;
        L.trees.push(this.makeTree(x, sp.z + (rnd() - 0.5) * 0.5, sp.scale * (0.85 + 0.3 * rnd()), rnd, false, sp.bright));
      }
      this.layers.push(L);
    }
    // the bough over the sitting spot: a tree in the near layer leaning left
    const near = this.layers[2];
    // keep other near trees away from the sitting spot
    const xs = script.xSit;
    near.trees = near.trees.filter((tr) => Math.abs(wrapD(tr.x - (xs + 1.9), D)) > 1.4 && Math.abs(wrapD(tr.x - xs, D)) > 0.9);
    near.trees.push(this.makeSpecial(xs, rnd));
    // mushrooms
    this.nMush = Math.max(6, Math.round(D * 1.6));
    this.mush = new Float32Array(this.nMush * 5);
    for (let i = 0; i < this.nMush; i++) {
      const cl = Math.floor(i / 3);
      const cx = ((cl + 0.3 * rnd()) * 3 * D) / this.nMush;
      this.mush[i * 5] = cx + (rnd() - 0.5) * 0.35;
      this.mush[i * 5 + 1] = (i % 3 === 0 ? -0.55 : 0.5) + rnd() * 1.6;
      this.mush[i * 5 + 2] = 0.04 + rnd() * 0.08;
      this.mush[i * 5 + 3] = 0.025 + rnd() * 0.035;
      this.mush[i * 5 + 4] = rnd() * TAU;
    }
    // fireflies
    this.nFly = Math.max(8, Math.round(D * 2.2));
    this.ffly = new Float32Array(this.nFly * 8);
    for (let i = 0; i < this.nFly; i++) {
      const f = this.ffly;
      f[i * 8] = rnd() * D; f[i * 8 + 1] = 0.25 + rnd() * 1.9; f[i * 8 + 2] = -0.8 + rnd() * 3.6;
      f[i * 8 + 3] = 1 + Math.floor(rnd() * 3); f[i * 8 + 4] = rnd() * TAU; f[i * 8 + 5] = 0.15 + rnd() * 0.35;
      f[i * 8 + 6] = 2 + Math.floor(rnd() * 5); f[i * 8 + 7] = rnd() * TAU;
    }
    // falling petals: period LOOP/k
    this.nPetal = Math.max(20, Math.round(D * 7));
    this.petal = new Float32Array(this.nPetal * 6);
    for (let i = 0; i < this.nPetal; i++) {
      const p = this.petal;
      p[i * 6] = rnd() * D; p[i * 6 + 1] = -1.0 + rnd() * 6.5; p[i * 6 + 2] = 3 + Math.floor(rnd() * 4); p[i * 6 + 3] = rnd(); p[i * 6 + 4] = rnd() * TAU; p[i * 6 + 5] = rnd();
    }
    this.burst = new Float32Array(this.nBurst * 6);
    for (let i = 0; i < this.nBurst; i++) {
      const b = this.burst;
      b[i * 6] = (rnd() - 0.5) * 0.9; b[i * 6 + 1] = (rnd() - 0.3) * 0.3; b[i * 6 + 2] = 0.3 + (rnd() - 0.5) * 0.8;
      b[i * 6 + 3] = (rnd() - 0.5) * 1.4; b[i * 6 + 4] = rnd() * 0.9; b[i * 6 + 5] = rnd();
    }
    this.kx1 = (TAU * Math.max(1, Math.round((1.7 * D) / TAU))) / D;
    this.kx2 = (TAU * Math.max(1, Math.round((0.9 * D) / TAU))) / D;
    this.gnx = Math.max(8, Math.round(D / 0.07));
    this.gsx = D / this.gnx;
    const ns = Math.round((cols * rows) / 160);
    this.stars = new Float32Array(ns * 3);
    for (let i = 0; i < ns; i++) { this.stars[i * 3] = rnd(); this.stars[i * 3 + 1] = rnd() * 0.55; this.stars[i * 3 + 2] = rnd(); }
    void viewW;
  }

  private makeTree(x: number, z: number, s: number, rnd: () => number, special: boolean, bright: number): Tree {
    const par: number[] = [], len: number[] = [], ang: number[] = [], wid: number[] = [], dep: number[] = [];
    const maxDep = 4;
    const grow = (p: number, a: number, l: number, w: number, d: number) => {
      const id = par.length;
      par.push(p); len.push(l); ang.push(a); wid.push(w); dep.push(d);
      if (d >= maxDep || id > 120) return;
      const k = d === 0 ? 2 + (rnd() < 0.4 ? 1 : 0) : rnd() < 0.3 ? 3 : 2;
      for (let i = 0; i < k; i++) {
        const spread = (i - (k - 1) / 2) * (0.55 + 0.35 * rnd()) + (rnd() - 0.5) * 0.3;
        grow(id, spread * (d === 0 ? 1.2 : 1), (d === 0 ? 0.85 : 0.72) * l * (0.8 + 0.25 * rnd()), w * 0.62, d + 1);
      }
    };
    grow(-1, Math.PI / 2 + (rnd() - 0.5) * 0.35, (0.6 + 0.35 * rnd()) * s, 0.075 * s, 0);
    return this.finish(x, z, par, len, ang, wid, dep, rnd, special, bright, maxDep);
  }

  private finish(x: number, z: number, par: number[], len: number[], ang: number[], wid: number[], dep: number[], rnd: () => number, special: boolean, bright: number, maxDep: number): Tree {
    const n = par.length;
    const fl: number[][] = [];
    // blossom clusters: one or two puffs per outer branch, bigger at the tips
    for (let i = 0; i < n; i++) {
      // puffs only on the outer branches: fewer, fuller clusters (cheaper per frame, reads better)
      if (dep[i] < maxDep - 1) continue;
      const tip = dep[i] >= maxDep;
      const m = 1;
      for (let j = 0; j < m; j++) {
        const along = tip ? 0.6 + 0.4 * rnd() : 0.5 + 0.5 * rnd();
        const R = (tip ? 0.2 : 0.17) * (0.8 + 0.4 * rnd()) * Math.min(1.4, len[i] / 0.45 + 0.35) * (special ? 1.7 : 1);
        fl.push([i, along, (rnd() - 0.5) * 0.08, 0.04 + rnd() * 0.05, R, rnd()]);
      }
    }
    const T: Tree = {
      x, z, n, par: Int16Array.from(par), len: Float32Array.from(len), ang: Float32Array.from(ang), wid: Float32Array.from(wid), dep: Uint8Array.from(dep),
      fn: fl.length, fNode: Int16Array.from(fl.map((f) => f[0])), fAlong: Float32Array.from(fl.map((f) => f[1])), fOx: Float32Array.from(fl.map((f) => f[2])), fOy: Float32Array.from(fl.map((f) => f[3])),
      fSize: Float32Array.from(fl.map((f) => f[4])), fHue: Float32Array.from(fl.map((f) => f[5])), maxDep, special, bright, phase: rnd() * TAU,
    };
    return T;
  }

  /** A trunk to the right of the sitting spot whose bough arches left; its twig hangs where the ears reach. */
  private makeSpecial(xs: number, rnd: () => number): Tree {
    const par: number[] = [], len: number[] = [], ang: number[] = [], wid: number[] = [], dep: number[] = [];
    const px: number[] = [], py: number[] = [], pa: number[] = [];
    const BX = 1.45; // base relative to the sitting spot
    const add = (p: number, x: number, y: number, w: number, d: number) => {
      const x0 = p < 0 ? 0 : px[p], y0 = p < 0 ? -0.05 : py[p];
      const a = Math.atan2(y - y0, x - x0);
      par.push(p); len.push(Math.hypot(x - x0, y - y0)); ang.push(a - (p < 0 ? 0 : pa[p])); wid.push(w); dep.push(d);
      px.push(x); py.push(y); pa.push(a);
      return par.length - 1;
    };
    const t0 = add(-1, -0.12, 1.35, 0.12, 0);
    const t1 = add(t0, -0.02, 2.5, 0.085, 1);
    add(t1, -0.4, 3.0, 0.05, 2); add(t1, 0.35, 3.1, 0.05, 2);
    const u0 = add(t0, 0.45, 2.1, 0.06, 1);
    add(u0, 0.9, 2.5, 0.035, 2);
    // the bough
    const b0 = add(t0, -0.75, 2.05, 0.1, 1);
    const b1 = add(b0, -1.3, 2.42, 0.075, 2);
    add(b1, -1.45, 2.75, 0.03, 3);
    const b2 = add(b1, -1.62, 2.4, 0.055, 3);
    add(b2, -BX - 0.32, 2.3, 0.035, 4); // the twig the ears hit
    add(b0, -0.95, 1.75, 0.03, 2);
    void rnd;
    return this.finish(xs + BX, 0.32, par, len, ang, wid, dep, rnd, true, 1.0, 4);
  }

  /** Wind sway: integer harmonics of the loop so it closes. */
  private wind(t: number, x: number) {
    return 0.6 * Math.sin(3 * W * t + x * 0.7) + 0.3 * Math.sin(7 * W * t + x * 1.3 + 1.1) + 0.15 * Math.sin(17 * W * t + x * 2.1);
  }

  /** Shake of the bough after the bump: decaying swing. */
  shake(tt: number) {
    const d = tt - T_BUMP;
    if (d < 0 || d > 5) return 0;
    return Math.exp(-1.3 * d) * Math.sin(d * 11) * 0.16;
  }

  drawTrees(sc: Sculpt, t: number, camX: number) {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    for (let li = 0; li < this.layers.length; li++) {
      const L = this.layers[li];
      for (const tr of L.trees) this.drawTree(sc, t, tt, tr, camX, L);
    }
  }

  private drawTree(sc: Sculpt, t: number, tt: number, tr: Tree, camX: number, L: Layer) {
    // nearest copy of the tree to the camera
    const bx = camX + wrapD(tr.x - camX, this.D);
    const nx = this.nodeX, ny = this.nodeY, na = this.nodeA;
    const wnd = this.wind(t, tr.x + tr.phase);
    const shake = tr.special ? this.shake(tt) : 0;
    // node end positions
    for (let i = 0; i < tr.n; i++) {
      const p = tr.par[i];
      const d = tr.dep[i];
      const sway = (0.012 * d * d + 0.004) * wnd + (tr.special && d >= 1 ? shake * (d / 4) : 0);
      const a = (p < 0 ? 0 : na[p]) + tr.ang[i] + (p < 0 ? 0.01 * wnd : sway);
      na[i] = a;
      const x0 = p < 0 ? 0 : nx[p], y0 = p < 0 ? -0.05 : ny[p];
      nx[i] = x0 + Math.cos(a) * tr.len[i]; ny[i] = y0 + Math.sin(a) * tr.len[i];
    }
    // project nodes (and the base)
    const c3 = this.c3, o = this.o3;
    for (let i = 0; i < tr.n; i++) {
      sc.toCam(bx + nx[i], ny[i], tr.z, c3);
      const s = sc.scr(c3[0], c3[1], c3[2], o);
      this.sx[i] = o[0]; this.sy[i] = o[1]; this.sz[i] = c3[2]; this.sk[i] = s;
    }
    sc.toCam(bx, -0.05, tr.z, c3);
    const s0 = sc.scr(c3[0], c3[1], c3[2], o);
    const baseX = o[0], baseY = o[1], baseZ = c3[2];
    // cull whole trees far off screen
    const cols = sc.r.g.cols * CW;
    let minx = baseX, maxx = baseX;
    for (let i = 0; i < tr.n; i++) { if (this.sx[i] < minx) minx = this.sx[i]; if (this.sx[i] > maxx) maxx = this.sx[i]; }
    if (maxx < -200 || minx > cols + 200) return;
    const br = L.bright;
    // segments
    for (let i = 0; i < tr.n; i++) {
      const p = tr.par[i];
      const ax = p < 0 ? baseX : this.sx[p], ay = p < 0 ? baseY : this.sy[p], az = p < 0 ? baseZ : this.sz[p];
      const ka = p < 0 ? s0 : this.sk[p];
      const w0 = (p < 0 ? tr.wid[i] * 1.25 : tr.wid[p] * 0.85) * ka, w1 = tr.wid[i] * 0.8 * this.sk[i];
      this.limb(sc, ax, ay, az, this.sx[i], this.sy[i], this.sz[i], w0, w1, br, i * 31 + (tr.x * 100) | 0);
    }
    // blossom clusters
    const tipShed = tr.special ? this.shed(tt) : 0;
    for (let f = 0; f < tr.fn; f++) {
      const i = tr.fNode[f], p = tr.par[i];
      const q = tr.fAlong[f];
      const x0 = p < 0 ? 0 : nx[p], y0 = p < 0 ? 0 : ny[p];
      const fx = x0 + (nx[i] - x0) * q + tr.fOx[f], fy = y0 + (ny[i] - y0) * q + tr.fOy[f];
      sc.toCam(bx + fx, fy, tr.z - 0.05, c3);
      const k = sc.scr(c3[0], c3[1], c3[2], o);
      if (!k) continue;
      const shed = tr.special && tr.dep[i] >= 3 ? tipShed : 0;
      this.cluster(sc, o[0], o[1], c3[2], tr.fSize[f] * k, tr.fHue[f], f * 131 + ((tr.x * 37) | 0), br, 1 - (1 - shed) * (tr.special ? 1 : L.dens), t);
    }
  }

  /** A puff of blossom drawn cell by cell: three lobes, lit from the moon side, gaps where sky shows through. */
  private cluster(sc: Sculpt, cx: number, cy: number, cz: number, rpx: number, hue: number, id: number, br: number, shed: number, t: number) {
    if (rpx < CW * 0.6) {
      sc.r.put(cx, cy, cz, GL.star, 1.0 * br * 0.8, 0.6 * br * 0.8, 0.72 * br * 0.8);
      return;
    }
    const g = sc.r.g;
    const cc = Math.floor(cx / CW), cr = Math.floor(cy / CH);
    const rx = Math.ceil(rpx / CW) + 1, ry = Math.ceil(rpx / CH) + 1;
    if (cc + rx < 0 || cc - rx >= g.cols || cr + ry < 0 || cr - ry >= g.rows) return;
    // lobes (rigid with the cluster)
    const a1 = hue * 6.283, a2 = a1 + 2.2, a3 = a1 + 4.1;
    const l1x = 0.35 * Math.cos(a1), l1y = 0.3 * Math.sin(a1), l2x = 0.38 * Math.cos(a2), l2y = 0.28 * Math.sin(a2), l3x = 0.3 * Math.cos(a3), l3y = 0.25 * Math.sin(a3);
    const dens = 1 - shed;
    const flick = t * W * 5;
    for (let dr = -ry; dr <= ry; dr++) {
      const row = cr + dr;
      if (row < 0 || row >= g.rows) continue;
      const py = (row + 0.5) * CH;
      const v = (py - cy) / rpx;
      for (let dc = -rx; dc <= rx; dc++) {
        const col = cc + dc;
        if (col < 0 || col >= g.cols) continue;
        const px = (col + 0.5) * CW;
        const u = (px - cx) / rpx;
        // cheap rejection first: the hash decides most empty cells before the lobes are evaluated
        const h = hashi(id * 13 + dc * 7 + 1000, dr * 11 + 500);
        if (h > 0.9 * dens) continue;
        let f = 1 - (u * u + v * v * 1.3);
        let e = 1 - ((u - l1x) ** 2 + (v - l1y) ** 2) / 0.45; if (e > f) f = e;
        e = 1 - ((u - l2x) ** 2 + (v - l2y) ** 2) / 0.4; if (e > f) f = e;
        e = 1 - ((u - l3x) ** 2 + (v - l3y) ** 2) / 0.35; if (e > f) f = e;
        if (f <= 0) continue;
        if (h > (0.05 + 0.85 * f) * dens) continue;
        const h2 = hashi(id * 5 + dc * 3 + 77, dr * 17 + 9);
        // moon side (upper left) is lit, the underside sinks into plum shadow
        let lit = 0.55 - 0.45 * (u * 0.6 + v * 0.8) + 0.25 * f;
        lit += 0.12 * Math.sin(flick + h2 * 30);
        lit = clamp(lit, 0.08, 1.1) * br;
        let gl: number;
        if (br < 0.4) gl = h2 < 0.25 ? GL.star : h2 < 0.6 ? GL.colon : GL.dot;
        else if (h2 < 0.3) gl = FLOWER_G[(id + dc * 3 + dr) & 7];
        else if (h2 < 0.55) gl = lit > 0.55 ? GL.o : GL.colon;
        else if (h2 < 0.8) gl = f < 0.25 ? GL.quote : GL.star;
        else gl = f < 0.3 ? GL.dot : GL.at;
        let r = 1.0, gg = 0.5 + 0.22 * hue + 0.15 * h2, b = 0.66 + 0.14 * h2;
        if (lit > 0.85 && h2 < 0.2) { gg = 0.9; b = 0.9; } // white highlight
        else if (lit < 0.35) { r = 0.75; gg = 0.22; b = 0.48; } // plum shadow
        else if (h2 > 0.94) { r = 0.55; gg = 0.9; b = 0.45; } // a fresh leaf
        sc.r.put(px, py, cz - f * 0.01, gl, r * lit, gg * lit, b * lit);
      }
    }
  }

  /** Share of bough flowers that fell in the shower; grows back slowly over the rest of the loop. */
  private shed(tt: number) {
    const d = tt - T_BUMP;
    if (d < 0) return 0;
    return 0.55 * clamp(d / 0.6, 0, 1) * (1 - clamp((d - 8) / 20, 0, 1));
  }

  /** A thick branch in screen space: lit edge facing the moon (upper left), dark bark inside. */
  private limb(sc: Sculpt, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w0: number, w1: number, br: number, seed: number) {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const ux = dx / len, uy = dy / len;
    // normal pointing towards the moon side (left/up in screen)
    let nx = -uy, ny = ux;
    if (nx * -0.7 + ny * -0.7 < 0) { nx = -nx; ny = -ny; }
    const steps = Math.ceil(len / (CH * 0.7));
    const edgeG = lineGlyph(dx, dy);
    const r = sc.r;
    for (let i = 0; i <= steps; i++) {
      const q = i / steps;
      const cx = x0 + dx * q, cy = y0 + dy * q, cz = z0 + (z1 - z0) * q;
      const w = w0 + (w1 - w0) * q;
      const across = Math.max(1, Math.ceil((2 * w) / (CW * 0.85)));
      for (let j = 0; j <= across; j++) {
        const s = across === 0 ? 0 : (j / across) * 2 - 1; // -1 dark side .. +1 moon side
        const px = cx + nx * s * w, py = cy + ny * s * w;
        const edge = Math.abs(s) > 0.72 || w < CW * 0.7;
        let gl: number, lum: number;
        if (edge) {
          gl = edgeG;
          lum = s > 0 ? 0.75 : 0.22;
        } else {
          // bark: parallel grain lines along the branch, broken here and there
          const bark = hashi(seed + j * 7, Math.floor((q * len) / (CH * 2)));
          if ((j & 1) === 1 || bark < 0.3) { r.put(px, py, cz + 0.003, 0, 0, 0, 0); continue; }
          lum = 0.12 + 0.2 * (s * 0.5 + 0.5) + 0.1 * bark;
          gl = bark > 0.85 ? GL.colon : edgeG;
        }
        const k = lum * br;
        r.put(px, py, cz + Math.abs(s) * 0.002, gl, (0.25 + 0.45 * (s > 0 ? 1 : 0.3)) * k, (0.42 + 0.55 * (s > 0 ? 1 : 0.4)) * k, (0.34 + 0.35 * (s > 0 ? 1 : 0.4)) * k);
      }
    }
  }

  /** Glowing mushrooms drawn as small glyph domes: lit cap, outline strokes, pale stem. */
  drawMushrooms(sc: Sculpt, t: number, camX: number) {
    const vis = ((sc.r.g.cols * CW) / 2 / sc.scale) * 1.6 + 1;
    const c3 = this.c3, o = this.o3, r = sc.r;
    for (let i = 0; i < this.nMush; i++) {
      const m = this.mush;
      const x = camX + wrapD(m[i * 5] - camX, this.D);
      if (Math.abs(x - camX) > vis * (1 + m[i * 5 + 1] / 7)) continue;
      const z = m[i * 5 + 1], h = m[i * 5 + 2], rr = m[i * 5 + 3], ph = m[i * 5 + 4];
      const pulse = 0.5 + 0.5 * Math.sin(12 * W * t + ph) * Math.sin(5 * W * t + ph * 2);
      const gl = 0.45 + 0.55 * pulse;
      sc.toCam(x, 0, z, c3);
      const k = sc.scr(c3[0], c3[1], c3[2], o);
      if (!k) continue;
      const bx = o[0], by = o[1], bz = c3[2];
      const top = by - h * k;
      // stem
      for (let y = by; y > top; y -= CH * 0.8) r.put(bx, y, bz, GL.pipe, 0.35 * gl, 0.55 * gl, 0.45 * gl);
      const cw = rr * k * 1.3, ch = rr * k * 0.75;
      if (cw < CW * 0.9) { r.put(bx, top, bz - 0.001, GL.star, 0.4 * gl, 1.0 * gl, 0.8 * gl); continue; }
      const r0 = Math.floor((top - ch) / CH), r1 = Math.floor(top / CH);
      for (let row = r0; row <= r1; row++) {
        const yc = (row + 0.5) * CH;
        const dy = clamp((top - yc) / ch, 0, 1);
        const half = cw * Math.sqrt(1 - dy * dy * 0.92);
        const c0 = Math.floor((bx - half) / CW), c1 = Math.floor((bx + half) / CW);
        for (let col = c0; col <= c1; col++) {
          const xc = (col + 0.5) * CW;
          const u = (xc - bx) / cw;
          let g: number;
          let lum = gl * (0.65 + 0.35 * (1 - dy)) * (1.05 - 0.35 * (u + 1) * 0.5);
          if (col === c0) g = row === r1 ? GL.dash : GL.slash;
          else if (col === c1) g = row === r1 ? GL.dash : GL.back;
          else if (row === r1) { g = GL.dash; lum *= 0.6; }
          else g = hashi(i * 7 + col - c0, row - r0) < 0.2 ? GL.o : rampGlyph(0.55 + 0.4 * lum);
          r.put(xc, yc, bz - 0.002, g, 0.3 * lum, 1.0 * lum, 0.78 * lum);
        }
      }
    }
  }

  /** Glow pools of the mushrooms on the ground: returns tint 0..1 at a world (x, z). */
  private pool(x: number, z: number, t: number) {
    let best = 0;
    for (let i = 0; i < this.nMush; i++) {
      const m = this.mush;
      const dx = wrapD(m[i * 5] - x, this.D), dz = m[i * 5 + 1] - z;
      if (dx > 0.6 || dx < -0.6) continue;
      const d2 = dx * dx + dz * dz * 0.8;
      const v = Math.exp(-d2 * 22) * (0.6 + 0.4 * Math.sin(t * (2 * W * 6) + m[i * 5 + 4]));
      if (v > best) best = v;
    }
    return best;
  }

  /** Ground: inverse projection of every empty cell below the horizon onto y = 0. */
  drawGround(sc: Sculpt, t: number, camX: number, camY: number, pitch: number, rabbitX: number) {
    const g = sc.r.g, z = sc.r.z;
    const cols = g.cols, rows = g.rows;
    const cxp = Math.cos(pitch), sxp = Math.sin(pitch);
    const k = sc.scale * sc.camD;
    const horizonY = -sxp / cxp; // screen Y (up) of the horizon
    for (let rr = 0; rr < rows; rr++) {
      const Y = (sc.midY - (rr + 0.5) * CH) / k;
      const den = cxp * Y + sxp;
      if (Y >= horizonY - 1e-4 || den >= -1e-6) continue;
      const depth = (sxp * sc.camD - camY) / den;
      if (depth <= 0.2) continue;
      const zw = -sxp * Y * depth + cxp * (depth - sc.camD);
      if (zw > 9) continue;
      const fade = clamp(1 - (zw + 0.5) / 9.5, 0, 1);
      // texture tiles about two cells wide at this depth, a whole number of them per world period
      const colW = (CW * depth) / k;
      const nx = Math.max(8, Math.round(this.D / (colW * 2.3)));
      const gx = this.D / nx;
      const zq = Math.round(zw * 23);
      for (let c = 0; c < cols; c++) {
        const i = rr * cols + c;
        if (z[i] < 1e8) continue;
        const X = ((c + 0.5) * CW - sc.midX) / k;
        const xw = X * depth + camX;
        const fx = xw / gx;
        const xi0 = Math.floor(fx);
        // only the cell nearest the tile's own spot draws it, so a tile never smears over several cells
        const xi = ((xi0 % nx) + nx) % nx;
        const h = hashi(xi, zq);
        const spot = 0.25 + 0.5 * hashi(xi + 77, zq);
        if (Math.abs(fx - xi0 - spot) > 0.5 * (colW / gx)) continue;
        const pool = zw < 4 ? this.pool(xw, zw, t) : 0;
        // shadow under the rabbit
        const ddx = xw - rabbitX, ddz = zw;
        const shadow = Math.exp(-(ddx * ddx * 3 + ddz * ddz * 12));
        const dens = 0.45 + 0.3 * fade + pool;
        if (h > dens) continue;
        const h2 = hashi(xi + 911, zq * 3 + 1);
        let gl: number, r: number, gg: number, b: number;
        const lum = (0.12 + 0.3 * h2) * fade * (1 - 0.7 * shadow) + pool * 0.55;
        if (h2 > 0.93) {
          // fallen petal
          gl = h2 > 0.97 ? GL.o : GL.dot; r = 1.0; gg = 0.55; b = 0.68;
        } else {
          // grass, bending with the wind
          const wv = Math.sin(t * W * 9 + xw * this.kx1 + h2 * 3) + 0.6 * Math.sin(t * W * 4 - xw * this.kx2);
          gl = h2 < 0.25 ? GL.comma : h2 < 0.45 ? GL.quote : wv > 0.5 ? GL.slash : wv < -0.5 ? GL.back : h2 < 0.7 ? GL.pipe : GL.dq;
          r = 0.25 + 0.2 * h2; gg = 0.7 + 0.2 * h2; b = 0.45;
        }
        r = r * lum + pool * 0.15; gg = gg * lum + pool * 0.55; b = b * lum + pool * 0.45;
        g.glyph[i] = gl;
        g.ink[i * 3] = clamp(r, 0, 1); g.ink[i * 3 + 1] = clamp(gg, 0, 1); g.ink[i * 3 + 2] = clamp(b, 0, 1);
        z[i] = 1e7;
      }
    }
  }

  /** Falling petals, the bump shower, petals kicked up by landings, fireflies. */
  drawParticles(sc: Sculpt, t: number, camX: number) {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const c3 = this.c3, o = this.o3, r = sc.r;
    const vis = (r.g.cols * CW) / 2 / sc.scale + 0.5;
    const windDrift = 0.12;
    for (let i = 0; i < this.nPetal; i++) {
      const p = this.petal;
      const k = p[i * 6 + 2], P = LOOP / k;
      const ph = ((tt / P + p[i * 6 + 3]) % 1);
      const z = p[i * 6 + 1];
      const y = 3.3 - ph * 3.6;
      const yy = y < 0.01 ? 0.01 : y;
      const sw = Math.sin(ph * TAU * 3 + p[i * 6 + 4]);
      const x0 = p[i * 6] + windDrift * ph * P + 0.18 * sw;
      const x = camX + wrapD(x0 - camX, this.D);
      if (Math.abs(x - camX) > vis * (sc.camD + z) / sc.camD + 0.3) continue;
      sc.toCam(x, yy, z, c3);
      if (!sc.scr(c3[0], c3[1], c3[2], o)) continue;
      const spin = Math.cos(ph * TAU * 5 + p[i * 6 + 4]);
      const depthK = clamp(1.1 - z * 0.13, 0.3, 1.1) * (y < 0.01 ? 0.5 : 1);
      const gl = Math.abs(spin) < 0.3 ? GL.dash : spin > 0 ? (p[i * 6 + 5] > 0.5 ? GL.o : GL.star) : GL.quote;
      r.put(o[0], o[1], c3[2], gl, 1.0 * depthK, (0.58 + 0.2 * p[i * 6 + 5]) * depthK, 0.72 * depthK);
    }
    // the shower from the bough
    const db = tt - T_BUMP;
    if (db >= 0 && db < 9) {
      const bx = this.script.xSit - 0.3, by = 2.3;
      for (let i = 0; i < this.nBurst; i++) {
        const b = this.burst;
        const delay = b[i * 6 + 5] * 0.7;
        const d = db - delay;
        if (d < 0) continue;
        const vx = b[i * 6 + 3], vy = b[i * 6 + 4];
        let y = by + b[i * 6 + 1] + (vy * (1 - Math.exp(-3 * d))) / 3 - 0.5 * d - 0.06 * d * d;
        const sw = Math.sin(d * (3 + b[i * 6 + 5] * 3) + i);
        const x0 = bx + b[i * 6] + (vx * (1 - Math.exp(-1.6 * d))) / 1.6 + 0.12 * sw + 0.06 * d;
        const z = b[i * 6 + 2];
        let fade = 1;
        if (y < 0.01) { fade = clamp(1 - (0.01 - y) / 0.8, 0, 1) * 0.55; y = 0.01; }
        if (fade <= 0) continue;
        const x = camX + wrapD(x0 - camX, this.D);
        sc.toCam(x, y, z, c3);
        if (!sc.scr(c3[0], c3[1], c3[2], o)) continue;
        const spin = Math.cos(d * (6 + b[i * 6 + 5] * 4) + i);
        const gl = Math.abs(spin) < 0.25 ? GL.dash : spin > 0.6 ? GL.at : spin > 0 ? GL.o : GL.star;
        const k = fade * (0.85 + 0.25 * b[i * 6 + 5]);
        r.put(o[0], o[1], c3[2], gl, 1.0 * k, (0.62 + 0.3 * b[i * 6 + 5] * (1 - Math.min(1, d / 3))) * k, (0.76 + 0.2 * b[i * 6 + 5]) * k);
      }
    }
    // petals kicked up by landings
    const nl = this.script.landings(t, this.land);
    for (let l = 0; l < nl; l++) {
      const d = t - this.land[l * 2], lx = this.land[l * 2 + 1];
      for (let j = 0; j < 7; j++) {
        const h1 = hashi(Math.floor(lx * 97) + j, 5), h2 = hashi(Math.floor(lx * 97) + j, 9);
        const vx = (h1 - 0.5) * 1.4, vy = 0.6 + h2 * 0.9;
        const y = vy * d - 1.4 * d * d;
        if (y < 0) continue;
        const x = lx + vx * d - 0.25;
        const z = (hashi(j, Math.floor(lx * 31)) - 0.5) * 0.6;
        const wx = camX + wrapD(x - camX, this.D);
        sc.toCam(wx, y + 0.02, z, c3);
        if (!sc.scr(c3[0], c3[1], c3[2], o)) continue;
        const k = clamp(1 - d / 1.4, 0, 1);
        r.put(o[0], o[1], c3[2], j & 1 ? GL.quote : GL.dot, 1.0 * k, 0.6 * k, 0.72 * k);
      }
    }
    // fireflies
    for (let i = 0; i < this.nFly; i++) {
      const f = this.ffly;
      const h = f[i * 8 + 3], ph = f[i * 8 + 4], a = f[i * 8 + 5];
      const x0 = f[i * 8] + a * Math.sin(h * W * t + ph) + 0.1 * Math.sin(3 * h * W * t + ph * 2);
      const y = f[i * 8 + 1] + 0.25 * Math.sin((h + 1) * W * t + ph * 1.3) + 0.05 * Math.sin(t * W * 19 + ph);
      const z = f[i * 8 + 2] + 0.3 * Math.cos(h * W * t + ph);
      const x = camX + wrapD(x0 - camX, this.D);
      sc.toCam(x, y, z, c3);
      if (!sc.scr(c3[0], c3[1], c3[2], o)) continue;
      // blink: a few soft pulses per loop
      const bl = Math.sin(f[i * 8 + 6] * W * t + f[i * 8 + 7]);
      const lum = bl > 0.3 ? (bl - 0.3) / 0.7 : 0;
      if (lum < 0.05) {
        r.put(o[0], o[1], c3[2], GL.dot, 0.12, 0.2, 0.06);
        continue;
      }
      const gl = lum > 0.7 ? GL.star : lum > 0.35 ? GL.plus : GL.dot;
      r.put(o[0], o[1], c3[2], gl, 0.75 * lum + 0.1, 1.0 * lum + 0.1, 0.35 * lum);
    }
  }

  /** Moon (screen space, behind everything), with a faint halo, and a few slow stars. */
  drawSky(sc: Sculpt, t: number) {
    const g = sc.r.g, z = sc.r.z;
    const cols = g.cols, rows = g.rows;
    const R = Math.min(rows * 0.15, cols * 0.09);
    const mx = Math.min(cols * 0.3, cols * 0.5 - R * 2) + cols * 0.02 * Math.sin(W * t + 0.5) + 2.0 * Math.sin(3 * W * t);
    const my = rows * 0.2 + rows * 0.02 * Math.sin(2 * W * t + 1.2);
    const r0 = Math.max(0, Math.floor(my - R * 2.2)), r1 = Math.min(rows - 1, Math.ceil(my + R * 2.2));
    const rot = W * t; // the craters turn slowly
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (let rr = r0; rr <= r1; rr++) {
      const dy = (rr + 0.5 - my) / R;
      for (let c = Math.max(0, Math.floor(mx - R * 3.4)); c <= Math.min(cols - 1, Math.ceil(mx + R * 3.4)); c++) {
        const i = rr * cols + c;
        if (z[i] < MOON_Z) continue;
        const dx = (c + 0.5 - mx) / (R * 1.5);
        const d2 = dx * dx + dy * dy;
        if (d2 < 1) {
          const nz = Math.sqrt(1 - d2);
          const u = dx * cr - dy * sr, v = dx * sr + dy * cr;
          const cr1 = noise(u * 3 + 10, v * 3 + 10), cr2 = noise(u * 7 + 3, v * 7 + 5);
          let lum = 0.66 + 0.3 * nz - 0.3 * cr1 - 0.14 * cr2 + 0.1 * (dx < 0 ? -dx : 0);
          lum += 0.05 * Math.sin(t * W * 9 + c * 0.7 + rr * 1.3);
          lum = clamp(lum, 0.1, 0.93);
          g.glyph[i] = rampGlyph(lum);
          const k = 0.25 + 0.6 * lum;
          g.ink[i * 3] = 0.8 * k; g.ink[i * 3 + 1] = 0.95 * k; g.ink[i * 3 + 2] = 0.82 * k;
          z[i] = MOON_Z;
        } else if (d2 < 4.4 && z[i] > 1e8) {
          // halo: sparse dim dots that breathe outward
          const d = Math.sqrt(d2);
          const ring = Math.sin(d * 9 - t * W * 8 + 0.3 * Math.sin(c * 0.3));
          const h = hashi(c, rr);
          if (ring > 0.6 && h < 0.5 * (2.1 - d)) {
            const k = 0.22 * (2.1 - d);
            g.glyph[i] = h < 0.1 ? GL.colon : GL.dot;
            g.ink[i * 3] = 0.35 * k; g.ink[i * 3 + 1] = 0.6 * k; g.ink[i * 3 + 2] = 0.45 * k;
            z[i] = 1e8 - 1;
          }
        }
      }
    }
    // stars drift slowly and twinkle
    const st = this.stars;
    for (let s = 0; s < st.length; s += 3) {
      // stars sway a little and come back: periodic, and they never sit still for long
      const x = (st[s] + 0.012 * Math.sin(2 * W * t + st[s + 2] * 40) + 2) % 1;
      const c = Math.floor(x * cols), rr = Math.floor(st[s + 1] * rows);
      const i = rr * cols + c;
      if (z[i] < 1e8 + 0) continue;
      const tw = 0.5 + 0.5 * Math.sin(t * W * (7 + Math.floor(st[s + 2] * 10)) + st[s + 2] * 50);
      g.glyph[i] = tw > 0.9 ? GL.plus : GL.dot;
      const k = 0.12 + 0.3 * tw;
      g.ink[i * 3] = 0.6 * k; g.ink[i * 3 + 1] = 0.85 * k; g.ink[i * 3 + 2] = 0.75 * k;
    }
  }
}

/** Wrap a world x difference into [-D/2, D/2). */
export function wrapD(dx: number, D: number) {
  return dx - D * Math.floor(dx / D + 0.5);
}
