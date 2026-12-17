// Original scene for this project (not derived from any other work).
// The floor: a heap of coins that slowly heaves. Each cell casts a ray and marches it to the heap's
// height field; the hit is shaded as one of many tilted coins lying on the heap, so moving light
// makes them glint.
import { CW, CH } from '../../dragon/raster.js';
import { mulberry32, TAU, glyphId } from '../../kit/math.js';
import { Cam, GL, h2 } from './cam.js';
import { shadeMetal, SH, fogOf } from './coin.js';

const LAT = new Float32Array(256 * 256);
{
  const rnd = mulberry32(0x60_1d);
  for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
}
function noise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = LAT[y0 | x0], b = LAT[y0 | x1], c = LAT[y1 | x0], d = LAT[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const PILE_FRONT = -1.1;
export const PILE_BACK = 8;
const TILE = 0.24;
const ROW = TILE * 0.87;

export class Pile {
  // per frame
  private shx = 0; private shz = 0;
  private bx = 0; private by = 0; private lift = 0; private t = 0; private W = 0;
  readonly hMax: number;
  constructor(private seedX: number, private base: number) {
    this.hMax = base + 1.35;
  }

  frame(t: number, W: number) {
    this.t = t; this.W = W;
    // the heap heaves: a slow global rise and a swell that wanders through it on a closed path
    this.lift = 0.16 * Math.sin(W * t + 0.6) + 0.05 * Math.sin(3 * W * t + 2.1);
    this.bx = 2.2 * Math.cos(W * t);
    this.by = 2.2 * Math.sin(W * t);
    this.shx = 0.09 * Math.sin(W * t + 1.1) + 0.04 * Math.sin(3 * W * t);
    this.shz = 0.06 * Math.sin(2 * W * t + 0.4);
  }

  /** Height of the heap at (x, z). */
  height(x: number, z: number): number {
    const xs = x + this.seedX;
    const fr = z - PILE_FRONT;
    const skirt = fr < 1.2 ? (1.2 - fr) * (1.2 - fr) * 0.9 : 0;
    return this.base + this.lift + 0.035 * fr - skirt
      + 0.42 * noise(xs * 0.38, z * 0.42)
      + 0.17 * noise(xs * 1.25 + 31.7, z * 1.3 + 7.1)
      + 0.24 * (noise(xs * 0.3 + this.bx + 91, z * 0.3 + this.by + 13) - 0.5);
  }

  draw(cam: Cam) {
    const { cols, rows, f, midX, midY } = cam;
    const g = cam.g;
    const hMax = this.hMax + this.lift + 0.035 * (PILE_BACK - PILE_FRONT);
    const W = this.W, t = this.t;
    const tileCells = (cam.f * TILE) / CW; // a tile's width in cells at depth 1
    // Columns bottom to top: a ray one row up never hits nearer than the one below (no overhangs),
    // so each march starts where the previous one ended.
    for (let c = 0; c < cols; c++) {
      const a = ((c + 0.5) * CW - midX) / f;
      let tLow = 0;
      for (let r = rows - 1; r >= 0; r--) {
        const b = (midY - (r + 0.5) * CH) / f;
        const Dx = cam.fx + cam.ux * b + cam.rx * a, Dy = cam.fy + cam.uy * b + cam.ry * a, Dz = cam.fz + cam.uz * b + cam.rz * a;
        if (Dy > -0.004 || Dz <= 0.05) break;
        const tTop = (cam.cy - hMax) / -Dy;
        const tFront = (PILE_FRONT - cam.cz) / Dz;
        const tEnd = (PILE_BACK - cam.cz) / Dz;
        let tt = tTop > tFront ? tTop : tFront;
        if (tLow - 0.05 > tt) tt = tLow - 0.05;
        if (tt > tEnd) break;
        const i = r * cols + c;
        const slope = 0.55 * Math.sqrt(Dx * Dx + Dz * Dz);
        let tPrev = tt, hit = false;
        for (let k = 0; k < 60; k++) {
          const px = cam.cx + Dx * tt, py = cam.cy + Dy * tt, pz = cam.cz + Dz * tt;
          const dh = py - this.height(px, pz);
          if (dh <= 0) { hit = true; break; }
          tPrev = tt;
          tt += Math.max(0.015 + 0.003 * tt, (dh / (-Dy + slope)) * 0.9);
          if (tt > tEnd) break;
        }
        if (!hit) break; // the ray passed over the heap: every ray above does too
        let lo = tPrev, hi = tt;
        for (let k = 0; k < 4; k++) {
          const m = (lo + hi) * 0.5;
          const py = cam.cy + Dy * m;
          if (py - this.height(cam.cx + Dx * m, cam.cz + Dz * m) > 0) lo = m; else hi = m;
        }
        tt = hi;
        tLow = lo;
        if (tt >= cam.z[i]) continue;
        const px = cam.cx + Dx * tt, pz = cam.cz + Dz * tt;
        // heap normal
        const e = 0.06;
        const h0 = this.height(px, pz);
        let nx = -(this.height(px + e, pz) - h0) / e, ny = 1, nz = -(this.height(px, pz + e) - h0) / e;
        const dl = Math.sqrt(Dx * Dx + Dy * Dy + Dz * Dz);
        const vx = Dx / dl, vy = Dy / dl, vz = Dz / dl;
        const fog = fogOf(tt, 0.085);
        // which coin lies here: the top one of the neighbouring tiles that covers the point
        // the coins shuffle a little as the heap heaves (the tile pattern slides with it)
        const qx = px + this.shx + 0.04 * Math.sin(pz * 0.7 + this.shz * 9), qz = pz + this.shz;
        const jr = Math.floor(qz / ROW);
        let best = -1, bcx = 0, bcz = 0, brc = 1, bi = 0, bj = 0;
        for (let dj = -1; dj <= 1; dj++) {
          const j = jr + dj;
          const off = (j & 1) * 0.5 * TILE;
          const ir = Math.floor((qx - off) / TILE);
          for (let di = -1; di <= 1; di++) {
            const ii = ir + di;
            const ha = h2(ii, j), hb = h2(j * 3 + 11, ii * 5 + 2);
            const ccx = (ii + 0.5) * TILE + off + (ha - 0.5) * 0.32 * TILE;
            const ccz = (j + 0.5) * ROW + (hb - 0.5) * 0.32 * TILE;
            const rc = TILE * (0.5 + 0.2 * h2(ii + 77, j - 31));
            const dx = qx - ccx, dz = qz - ccz;
            if (dx * dx + dz * dz > rc * rc) continue;
            const pr = h2(ii * 13 + 5, j * 7 + 3);
            if (pr > best) { best = pr; bcx = ccx; bcz = ccz; brc = rc; bi = ii; bj = j; }
          }
        }
        let gl: number;
        const fine = tileCells / tt > 2.2; // coins big enough to draw their outlines
        if (!fine) {
          // far field: a smooth gold gradient from the heap's shape, with sparse glints from single coins
          const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
          shadeMetal(nx / nl, ny / nl, nz / nl, vx, vy, vz, 0.75, fog * 0.95, 0.2, 0);
          let l = SH.lum * 1.15;
          let glint = 0;
          if (best >= 0) {
            const hc = h2(bi * 29 + 1, bj * 17 + 9);
            if (hc > 0.93) glint = 0.5 + 0.5 * Math.sin(W * t * (3 + ((hc * 40) | 0) % 5) + hc * 50);
          }
          if (glint > 0.85) { gl = GL.star; l = 1.1; }
          else if (glint > 0.6) { gl = GL.plus; l = 0.9; }
          else gl = FAR_G[Math.min(FAR_G.length - 1, Math.floor(l * FAR_G.length))];
          gold2(l, fog);
        } else if (best < 0) {
          // the gaps between coins
          const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
          shadeMetal(nx / nl, ny / nl, nz / nl, vx, vy, vz, 0.2, fog * 0.5, 0.1, 0);
          if (SH.lum < 0.04) continue;
          gl = GL.dot;
        } else {
          // the coin's own tilt, which wobbles a little as the heap settles
          const hc = h2(bi * 29 + 1, bj * 17 + 9);
          const wob = 0.2 * Math.sin(W * t * (2 + ((hc * 4) | 0)) + hc * TAU);
          nx += (h2(bi + 3, bj + 5) - 0.5) * 1.1 + wob;
          nz += (h2(bi + 9, bj + 1) - 0.5) * 1.1 - wob * 0.6;
          const dx = qx - bcx, dz = qz - bcz;
          const rr = Math.sqrt(dx * dx + dz * dz) / brc;
          const edge = fine && rr > 0.84;
          // a slightly domed, embossed face: the highlight slides across it as the view and light move
          const emb = 0.55 + 0.25 * Math.cos(rr * 14);
          nx += (dx / brc) * emb; nz += (dz / brc) * emb;
          const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
          const tint = hc > 0.9 ? 0.85 : 0;
          shadeMetal(nx / nl, ny / nl, nz / nl, vx, vy, vz, edge ? 0.55 : 0.85, fog * 0.9, 0.12, tint);
          // a slow ripple of reflected light from the falling coins travels over the heap
          const l = SH.lum * (0.84 + 0.16 * Math.sin(3 * W * t + 1.7 * px + 0.9 * pz));
          if (SH.spec > 0.5 && fog > 0.4) gl = SH.spec > 0.8 ? GL.star : GL.dollar;
          else if (edge) {
            // outline of the coin as an ellipse seen at a low angle
            gl = Math.abs(dx) > Math.abs(dz) * 1.2 ? (dx < 0 ? GL.lpar : GL.rpar) : dz > 0 ? GL.dash : GL.under;
          } else gl = PILE_G[Math.min(PILE_G.length - 1, Math.floor((1 - Math.exp(-1.5 * l)) * PILE_G.length * 1.12))]; // soft knee: few coins sit at the top letter
        }
        cam.z[i] = tt;
        g.glyph[i] = gl;
        g.ink[i * 3] = SH.r > 1 ? 1 : SH.r; g.ink[i * 3 + 1] = SH.g > 1 ? 1 : SH.g; g.ink[i * 3 + 2] = SH.b > 1 ? 1 : SH.b;
      }
    }
  }
}

const PILE_G = Uint8Array.from([...".:-=oO08$"].map(glyphId));
const FAR_G = Uint8Array.from([...".,:-~=+o"].map(glyphId));
/** Gold ink for the far field (into SH). */
function gold2(l: number, fog: number) {
  const k = l < 0 ? 0 : l > 1.2 ? 1.2 : l;
  SH.r = Math.min(1, (0.25 + 0.75 * k) * fog * 1.05); SH.g = Math.min(1, (0.08 + 0.62 * k * k) * fog); SH.b = Math.min(1, (0.02 + 0.3 * k * k * k) * fog);
}
