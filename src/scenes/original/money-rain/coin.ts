// Original scene for this project (not derived from any other work).
// Gold coins: an embossed relief (normal map built once), metal shading with a moving key light, and a
// ray cast per cell against the coin's cylinder, so faces, milled edges and highlights stay crisp at
// any size.
import { CW, CH } from '../../dragon/raster.js';
import { TAU, clamp, glyphId } from '../../kit/math.js';
import { Cam, GL, lineGlyph, rampGlyph, h2 } from './cam.js';

// ---------------------------------------------------------------- light
/** Key light (unit, towards the light), back rim light, set per frame. */
export const LIGHT = { x: 0.5, y: 0.75, z: -0.45, bx: -0.55, by: 0.35, bz: 0.76 };
export function setLight(x: number, y: number, z: number) {
  const l = Math.hypot(x, y, z);
  LIGHT.x = x / l; LIGHT.y = y / l; LIGHT.z = z / l;
}

/** Output of the shaders. */
export const SH = { r: 0, g: 0, b: 0, lum: 0, spec: 0 };

/** Gold: deep amber shadow -> gold -> pale gold -> near-white highlight. */
function gold(l: number, tint: number) {
  let r: number, g: number, b: number;
  if (l < 0.4) {
    const k = l / 0.4;
    r = 0.22 + 0.76 * k; g = 0.06 + 0.46 * k; b = 0.01 + 0.06 * k;
  } else if (l < 0.8) {
    const k = (l - 0.4) / 0.4;
    r = 0.98 + 0.02 * k; g = 0.52 + 0.3 * k; b = 0.07 + 0.25 * k;
  } else {
    const k = clamp((l - 0.8) / 0.4, 0, 1);
    r = 1; g = 0.82 + 0.16 * k; b = 0.32 + 0.56 * k;
  }
  if (tint > 0) { // a few silver coins
    const m = (r + g + b) / 3;
    r = r + (m * 0.95 - r) * tint; g = g + (m * 0.98 - g) * tint; b = b + (m * 1.08 - b) * tint;
  }
  SH.r = r; SH.g = g; SH.b = b;
}

/**
 * Shade polished metal. n: unit normal facing the viewer, (dx,dy,dz): unit view ray. alb: albedo of the
 * relief, fog: depth dimming, env: strength of the reflected warm sky.
 */
export function shadeMetal(nx: number, ny: number, nz: number, dx: number, dy: number, dz: number, alb: number, fog: number, env: number, tint: number) {
  const L = LIGHT;
  const ndl = nx * L.x + ny * L.y + nz * L.z;
  const diff = ndl > 0 ? ndl : 0;
  const dn = dx * nx + dy * ny + dz * nz;
  const rx = dx - 2 * dn * nx, ry = dy - 2 * dn * ny, rz = dz - 2 * dn * nz;
  const rl = rx * L.x + ry * L.y + rz * L.z;
  let spec = 0;
  if (rl > 0) { spec = rl * rl; spec *= spec; spec *= spec; spec *= spec; spec *= spec; } // rl^32
  let sky = 0.5 + 0.5 * ry; sky *= sky;
  const fres = 1 + (dn < 0 ? dn : -dn); // 1 - |n.v|
  const back = nx * L.bx + ny * L.by + nz * L.bz + 0.25;
  const rim = back > 0 ? fres * fres * fres * back : 0;
  const broad = rl > 0 ? rl * rl * rl * rl : 0;
  // a soft warm fill from the lower left front keeps the shadow side readable
  const fl = nx * -0.55 + ny * -0.1 + nz * -0.83;
  const fill = fl > 0 ? fl * 0.22 : 0;
  const lum = (0.05 + fill * (0.5 + alb) + 0.8 * diff * alb + env * sky * alb + 0.35 * broad * alb + 1.1 * spec) * fog;
  gold(lum, tint);
  const rk = rim * 0.9 * fog;
  SH.r = SH.r * fog + rk * 1.0 + spec * 0.15;
  SH.g = SH.g * fog + rk * 0.32;
  SH.b = SH.b * fog + rk * 0.12;
  SH.lum = lum + rk * 0.5;
  SH.spec = spec;
}

// ---------------------------------------------------------------- relief
const TEX = 256;
/** Two faces: obverse (star) and reverse (sunburst). nx, ny (local), albedo. */
export const TN = new Float32Array(2 * TEX * TEX * 3);

function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Height of the relief at (u, v) on the unit disc; albedo in out[0]. */
function relief(face: number, u: number, v: number, out: Float64Array): number {
  const r = Math.hypot(u, v);
  let phi = Math.atan2(u, v); // 0 at the top, clockwise
  if (phi < 0) phi += TAU;
  let h = 0, alb = 0.3;
  // raised outer rim with a bevel
  const rim = smooth(0.86, 0.9, r) * (1 - smooth(0.975, 1.0, r));
  h += 0.07 * rim;
  if (rim > 0.3) alb = 1;
  // a ring of beads
  const nb = 64;
  const ab = (phi / TAU) * nb;
  const fb = ab - Math.floor(ab) - 0.5;
  const bu = fb * (TAU * 0.81 / nb), bv = r - 0.81;
  const bd = (bu * bu + bv * bv) / (0.022 * 0.022);
  if (bd < 1) { h += 0.04 * Math.sqrt(1 - bd); alb = 1; }
  // lettering band: letters on a 3x5 grid, from hashed bits
  if (r > 0.62 && r < 0.75) {
    const nl = 34;
    const a = (phi / TAU) * nl;
    const li = Math.floor(a);
    const gap = li % 9 === 8; // word gaps
    if (!gap) {
      const ax = (a - li) * 4; // 3 columns + spacing
      const ay = ((r - 0.625) / 0.12) * 5;
      const cx = Math.floor(ax), cy = Math.floor(ay);
      if (cx < 3 && cy >= 0 && cy < 5) {
        const bit = h2(li * 7 + face * 101, cx * 5 + cy) < (cx === 1 ? 0.45 : 0.62);
        if (bit) { h += 0.03; alb = 1; }
      }
    }
  }
  // inner ring
  const ir = Math.abs(r - 0.585);
  if (ir < 0.012) { h += 0.03; alb = 1; }
  if (face === 0) {
    // a faceted five-pointed star: a low pyramid with sharp ridges
    const k = 5;
    const sector = (phi * k) / TAU;
    const s = Math.abs(sector - Math.floor(sector) - 0.5) * 2; // 1 at a point, 0 between points
    const sr = 0.2 + 0.3 * Math.pow(s, 1.6);
    if (r < sr) {
      const ridge = 1 - Math.abs(sector - Math.floor(sector) - 0.5) * 0.5;
      h += 0.11 * (1 - r / sr) * ridge;
      alb = 1;
    }
  } else {
    // sunburst rays around a domed centre
    const rays = 0.5 + 0.5 * Math.cos(phi * 16);
    if (r > 0.17 && r < 0.56) h += 0.028 * smooth(0.55, 0.85, rays) * (1 - smooth(0.4, 0.56, r));
    if (r < 0.17) h += 0.08 * Math.sqrt(1 - (r / 0.17) * (r / 0.17));
    if (r < 0.17 || (rays > 0.7 && r < 0.56)) alb = 1;
  }
  out[0] = alb;
  return h;
}

{
  const tmp = new Float64Array(1);
  const H = new Float32Array(TEX * TEX), A = new Float32Array(TEX * TEX);
  for (let face = 0; face < 2; face++) {
    for (let j = 0; j < TEX; j++) for (let i = 0; i < TEX; i++) {
      const u = (i / (TEX - 1)) * 2 - 1, v = (j / (TEX - 1)) * 2 - 1;
      H[j * TEX + i] = relief(face, u, v, tmp);
      A[j * TEX + i] = tmp[0];
    }
    const du = 2 / (TEX - 1);
    for (let j = 0; j < TEX; j++) for (let i = 0; i < TEX; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(TEX - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(TEX - 1, j + 1);
      const gx = (H[j * TEX + i1] - H[j * TEX + i0]) / ((i1 - i0) * du);
      const gy = (H[j1 * TEX + i] - H[j0 * TEX + i]) / ((j1 - j0) * du);
      const o = (face * TEX * TEX + j * TEX + i) * 3;
      TN[o] = -gx * 2.2; TN[o + 1] = -gy * 2.2; TN[o + 2] = A[j * TEX + i];
    }
  }
}

// ---------------------------------------------------------------- drawing
/** A coin to draw this frame. a: unit axis; e1: unit in-plane direction (the design's "right"). */
export interface CoinPose {
  x: number; y: number; z: number;
  ax: number; ay: number; az: number;
  ex: number; ey: number; ez: number;
  R: number; T: number;
  tint: number; // 0 gold .. 1 silver
  env: number;
}

const BIG = 1e9;
const FIELD_G = Uint8Array.from([...'.,:;=+'].map(glyphId));
/** After drawCoin: the top row the coin covers in each column c0..c1 (-1: none). */
export const COLTOP = new Int32Array(4096);
export const COLS = { c0: 0, c1: -1 };

/**
 * Ray-cast one coin into the camera. Returns the projected radius in cells (0 when culled), so the
 * caller can add motion streaks.
 */
export function drawCoin(cam: Cam, p: CoinPose, fogK: number): number {
  if (!cam.project(p.x, p.y, p.z)) return 0;
  const d0 = cam.sd, sx = cam.sx, sy = cam.sy;
  const prPx = (cam.f * (p.R + p.T)) / Math.max(0.3, d0 - p.R);
  const c0 = Math.max(0, Math.floor((sx - prPx) / CW)), c1 = Math.min(cam.cols - 1, Math.floor((sx + prPx) / CW));
  const r0 = Math.max(0, Math.floor((sy - prPx) / CH)), r1 = Math.min(cam.rows - 1, Math.floor((sy + prPx) / CH));
  if (c0 > c1 || r0 > r1) return 0;
  const fog = fogOf(d0, fogK);
  const ax = p.ax, ay = p.ay, az = p.az, ex = p.ex, ey = p.ey, ez = p.ez;
  // e2 = a x e1 (the design's "up")
  const fx = ay * ez - az * ey, fy = az * ex - ax * ez, fz = ax * ey - ay * ex;
  const R = p.R, R2 = R * R, hT = p.T * 0.5;
  const Wx = cam.cx - p.x, Wy = cam.cy - p.y, Wz = cam.cz - p.z;
  const wa = Wx * ax + Wy * ay + Wz * az;
  const Wpx = Wx - ax * wa, Wpy = Wy - ay * wa, Wpz = Wz - az * wa;
  const Cc = Wpx * Wpx + Wpy * Wpy + Wpz * Wpz - R2;
  const prCells = (cam.f * p.R) / d0 / CW;

  // tiny coins: one letter that flips between face and edge
  if (prCells < 0.75) {
    const vx = -Wx, vy = -Wy, vz = -Wz;
    const vl = Math.hypot(vx, vy, vz);
    const va = (vx * ax + vy * ay + vz * az) / vl;
    const s = va > 0 ? -1 : 1;
    shadeMetal(ax * s, ay * s, az * s, vx / vl, vy / vl, vz / vl, 1, fog, p.env, p.tint);
    let gl: number;
    const fo = Math.abs(va);
    if (SH.spec > 0.45) gl = GL.star;
    else if (fo > 0.55) gl = prCells > 0.45 ? GL.O : GL.o;
    else if (fo > 0.3) gl = GL.zero;
    else {
      // the edge: a short line across the axis as it appears on screen
      cam.project(p.x + ax * 0.3, p.y + ay * 0.3, p.z + az * 0.3);
      const dxs = cam.sx - sx, dys = cam.sy - sy;
      gl = lineGlyph(-dys, dxs);
    }
    const k = 0.35 + 0.65 * clamp(SH.lum * 1.4, 0, 1);
    cam.putPx(sx, sy, d0, gl, SH.r * k + SH.spec * 0.5, SH.g * k + SH.spec * 0.45, SH.b * k + SH.spec * 0.35);
    return prCells;
  }

  // the edge letter: reeding runs along the axis
  cam.project(p.x + ax * R, p.y + ay * R, p.z + az * R);
  const edgeGl = lineGlyph(cam.sx - sx, cam.sy - sy);
  const detail = prCells > 9;
  for (let c = c0; c <= c1; c++) COLTOP[c] = -1;
  COLS.c0 = c0; COLS.c1 = c1;
  const nReed = Math.round(Math.min(160, prCells * 5)) | 0;
  const f = cam.f, midX = cam.midX, midY = cam.midY;
  for (let r = r0; r <= r1; r++) {
    const b = (midY - (r + 0.5) * CH) / f;
    const Bx = cam.fx + cam.ux * b, By = cam.fy + cam.uy * b, Bz = cam.fz + cam.uz * b;
    for (let c = c0; c <= c1; c++) {
      const a = ((c + 0.5) * CW - midX) / f;
      const Dx = Bx + cam.rx * a, Dy = By + cam.ry * a, Dz = Bz + cam.rz * a;
      const da = Dx * ax + Dy * ay + Dz * az;
      // slab between the two faces
      let tsn: number, tsx: number;
      if (Math.abs(da) < 1e-9) {
        if (Math.abs(wa) > hT) continue;
        tsn = -BIG; tsx = BIG;
      } else {
        const ta = (-hT - wa) / da, tb = (hT - wa) / da;
        if (ta < tb) { tsn = ta; tsx = tb; } else { tsn = tb; tsx = ta; }
      }
      // infinite cylinder around the axis
      const Dpx = Dx - ax * da, Dpy = Dy - ay * da, Dpz = Dz - az * da;
      const A = Dpx * Dpx + Dpy * Dpy + Dpz * Dpz;
      let tcn: number, tcx: number;
      if (A < 1e-12) {
        if (Cc > 0) continue;
        tcn = -BIG; tcx = BIG;
      } else {
        const B = 2 * (Dpx * Wpx + Dpy * Wpy + Dpz * Wpz);
        const disc = B * B - 4 * A * Cc;
        if (disc < 0) continue;
        const sq = Math.sqrt(disc);
        tcn = (-B - sq) / (2 * A); tcx = (-B + sq) / (2 * A);
      }
      const tn = tsn > tcn ? tsn : tcn, tx = tsx < tcx ? tsx : tcx;
      if (tn > tx || tn < 0.25) continue;
      const i = r * cam.cols + c;
      if (tn >= cam.z[i]) continue;
      const dl = Math.sqrt(Dx * Dx + Dy * Dy + Dz * Dz);
      const vx = Dx / dl, vy = Dy / dl, vz = Dz / dl;
      const hx = Wx + Dx * tn, hy = Wy + Dy * tn, hz = Wz + Dz * tn; // hit relative to the centre
      let gl: number;
      if (tsn > tcn) {
        // a face: which one, and where on it
        const s = da > 0 ? -1 : 1; // outward normal s*a faces the camera
        let lu = (hx * ex + hy * ey + hz * ez) / R, lv = (hx * fx + hy * fy + hz * fz) / R;
        let nx = ax * s, ny = ay * s, nz = az * s, alb = 0.9;
        if (detail) {
          const face = s > 0 ? 0 : 1;
          if (s > 0) lu = -lu; // e1 runs right to left when the obverse faces the viewer
          let ti = Math.round((lu + 1) * 0.5 * (TEX - 1)), tj = Math.round((lv + 1) * 0.5 * (TEX - 1));
          ti = ti < 0 ? 0 : ti > TEX - 1 ? TEX - 1 : ti; tj = tj < 0 ? 0 : tj > TEX - 1 ? TEX - 1 : tj;
          const o = (face * TEX * TEX + tj * TEX + ti) * 3;
          let gu = TN[o], gv = TN[o + 1];
          alb = TN[o + 2];
          if (s > 0) gu = -gu;
          nx += ex * gu + fx * gv; ny += ey * gu + fy * gv; nz += ez * gu + fz * gv;
          const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
          nx /= nl; ny /= nl; nz /= nl;
        } else {
          const rr = lu * lu + lv * lv;
          if (rr > 0.72) { // a plain raised rim
            const k = 0.35 * s;
            nx += (ex * lu + fx * lv) * k; ny += (ey * lu + fy * lv) * k; nz += (ez * lu + fz * lv) * k;
            const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
            nx /= nl; ny /= nl; nz /= nl; alb = 1;
          } else if (rr < 0.2) alb = 1;
        }
        shadeMetal(nx, ny, nz, vx, vy, vz, alb, fog, p.env, p.tint);
        if (alb < 0.5 && SH.spec < 0.35) {
          // the sunken field: light, fine letters so the raised design stands out
          const l = SH.lum * 2.2;
          gl = FIELD_G[l < 0 ? 0 : l >= 1 ? FIELD_G.length - 1 : Math.floor(l * FIELD_G.length)];
        } else gl = rampGlyph(0.25 + SH.lum * 0.9);
      } else {
        // the milled edge
        const ha = hx * ax + hy * ay + hz * az;
        let nx = (hx - ax * ha) / R, ny = (hy - ay * ha) / R, nz = (hz - az * ha) / R;
        const cu = nx * ex + ny * ey + nz * ez, cv = nx * fx + ny * fy + nz * fz;
        const ang = Math.atan2(cv, cu);
        const reed = Math.sin(ang * nReed);
        // tangent = a x n
        const tx2 = ay * nz - az * ny, ty2 = az * nx - ax * nz, tz2 = ax * ny - ay * nx;
        nx += tx2 * reed * 0.45; ny += ty2 * reed * 0.45; nz += tz2 * reed * 0.45;
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
        shadeMetal(nx / nl, ny / nl, nz / nl, vx, vy, vz, 0.85, fog, p.env * 0.8, p.tint);
        gl = SH.lum > 0.95 ? rampGlyph(SH.lum) : reed > -0.2 ? edgeGl : GL.colon;
      }
      cam.z[i] = tn;
      if (COLTOP[c] < 0) COLTOP[c] = r;
      const g = cam.g;
      g.glyph[i] = gl;
      g.ink[i * 3] = SH.r > 1 ? 1 : SH.r; g.ink[i * 3 + 1] = SH.g > 1 ? 1 : SH.g; g.ink[i * 3 + 2] = SH.b > 1 ? 1 : SH.b;
    }
  }
  return prCells;
}

/** Depth dimming shared by everything in the scene. */
export function fogOf(d: number, k: number): number {
  const f = 1.18 - (d - 4) * k;
  return f < 0.18 ? 0.18 : f > 1 ? 1 : f;
}
