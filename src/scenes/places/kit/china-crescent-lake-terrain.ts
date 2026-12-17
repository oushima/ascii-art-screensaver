// Original scene for this project (not derived from any other work).
// Places kit addition (from china-crescent-lake, reused by china-zhangye-danxia): a terrain column marcher like
// drawTerrain, with two things the dune and badland close-ups need:
//  - smooth shading: the normal is interpolated bilinearly between texels (drawTerrain takes the nearest
//    texel's normal, which shows 4 m facets as blocks of letters when a dune is 60 m from the eye);
//  - a per-sample shader callback that sees the world position, the smooth normal, the depth and the screen
//    scale, so a scene can paint world-anchored texture (sand ripples, rock strata) and its own light model.
// The cost stays columns x steps (the callback runs once per marched sample, not per cell).
import { Canvas, GL, Ramp, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { Heightfield } from './terrain.js';
import { ihash } from './core.js';

/** Inputs and outputs of the shader for one marched sample. Reused; read inputs, write outputs. */
export class TerrainFrag {
  // inputs
  x = 0; z = 0; h = 0; // world position
  nx = 0; ny = 1; nz = 0; // smooth unit normal
  depth = 0; // camera depth (m)
  step = 0; // marching step here (m): a world pattern finer than about 3 steps aliases into stripes
  cpm = 0; // columns per metre at this depth
  dif = 0; // key light n.l (clamped at 0)
  dx = 0; dz = 0; // horizontal view direction of the column (unit)
  texel = 0; // nearest texel index (material, tint)
  // outputs: linear light (before tone mapping), the glyph (0 = take it from `ramp` by brightness), wash share
  R = 0; G = 0; B = 0; glyph = 0; ramp: Ramp | null = null; wash = 0.12; dither = 0;
  tag = 2;
  /** Below this tone-mapped brightness the cell keeps only its wash (share `blankWash`): dark sides become soft light, not letters. */
  minLum = 0; blankWash = 0.3;
}

export interface ShadedTerrainDraw {
  near?: number; far?: number; grow?: number;
  /** Heights below this are left to the water pass. */
  waterLevel?: number;
  tag?: number;
  /** Interpolate normals only nearer than this (m); beyond it the nearest texel's normal is used. */
  smoothFar?: number;
}

/**
 * March every column outwards and fill the rows each sample reveals, shading each sample with `shade`. The
 * shader must set R G B and either a glyph or a ramp. Depth-tested, so draw order does not matter.
 */
export function drawShadedTerrain(cv: Canvas, cam: Camera, hf: Heightfield, s: Tod, o: ShadedTerrainDraw, shade: (f: TerrainFrag) => void, f: TerrainFrag) {
  const near = o.near ?? 2, far = o.far ?? 3000, grow = o.grow ?? 0.02;
  const wl = o.waterLevel ?? -1e9, tag = o.tag ?? 2, smoothFar = o.smoothFar ?? 400;
  const { cols, rows } = cv;
  const ink = cv.g.ink, gl = cv.g.glyph, Z = cv.z, wash = cv.wash, TG = cv.tag;
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  let maxH = -1e9;
  const H = hf.h;
  for (let i = 0; i < H.length; i += 3) if (H[i] > maxH) maxH = H[i];
  maxH += 2;
  const N = hf.N, m = hf.mask, cell = hf.cell, x0 = hf.x0, z0 = hf.z0, NX = hf.nx, NZ = hf.nz;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const fl = cam.f, midY = cam.midY, cyl = cam.cyl, cpmK = cam.f / 12;
  const CHh = 18;
  const wk = cv.washK;
  for (let c = 0; c < cols; c++) {
    cam.columnDir(c);
    const dx = cam.dx, dz = cam.dz;
    f.dx = dx; f.dz = dz;
    const Ax = rx * dx + rz * dz, Ay = ux * dx + uz * dz, Az = fx * dx + fz * dz;
    let top = rows;
    let d = near;
    while (d < far && top > 0) {
      const step = d * grow > 0.4 ? d * grow : 0.4;
      if (maxH > ey) {
        const hy = maxH - ey;
        const yc = Ay * d + uy * hy, zc = Az * d + fy * hy, xc = Ax * d + ry * hy;
        const den = cyl ? Math.sqrt(xc * xc + zc * zc) : zc;
        if (den > 0.05 && (midY - (yc * fl) / den) / CHh - 0.5 >= top) break;
      }
      const x = ex + dx * d, zz = ez + dz * d;
      // bilinear height and (near) bilinear normal
      const gx = (x - x0) / cell, gz = (zz - z0) / cell;
      const xi = Math.floor(gx), zi = Math.floor(gz), u = gx - xi, v = gz - zi;
      const ia = xi & m, ib = (xi + 1) & m, ja = (zi & m) * N, jb = ((zi + 1) & m) * N;
      const a = H[ja + ia], b = H[ja + ib], cc = H[jb + ia], dd = H[jb + ib];
      let h = a + (b - a) * u + (cc - a) * v + (a - b - cc + dd) * u * v;
      const isWater = h < wl;
      if (isWater) h = wl;
      const hy = h - ey;
      const xc = Ax * d + ry * hy, yc = Ay * d + uy * hy, zc = Az * d + fy * hy;
      const depth = cyl ? Math.sqrt(xc * xc + zc * zc) : zc;
      if (depth < 0.05) { d += step; continue; }
      let ry0 = Math.ceil((midY - (yc * fl) / depth) / CHh - 0.5);
      if (ry0 < 0) ry0 = 0;
      if (ry0 < top) {
        if (!isWater) {
          let nx: number, nz: number;
          if (d < smoothFar) {
            const w00 = (1 - u) * (1 - v), w10 = u * (1 - v), w01 = (1 - u) * v, w11 = u * v;
            nx = NX[ja + ia] * w00 + NX[ja + ib] * w10 + NX[jb + ia] * w01 + NX[jb + ib] * w11;
            nz = NZ[ja + ia] * w00 + NZ[ja + ib] * w10 + NZ[jb + ia] * w01 + NZ[jb + ib] * w11;
          } else {
            const k = (u < 0.5 ? ia : ib) + (v < 0.5 ? ja : jb);
            nx = NX[k]; nz = NZ[k];
          }
          const ny = Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz));
          const nl = nx * kx + ny * ky + nz * kz;
          f.step = step; f.x = x; f.z = zz; f.h = h; f.nx = nx; f.ny = ny; f.nz = nz; f.depth = depth; f.cpm = cpmK / depth;
          f.dif = nl > 0 ? nl : 0;
          f.texel = (u < 0.5 ? ia : ib) + (v < 0.5 ? ja : jb);
          f.glyph = 0; f.ramp = null; f.wash = 0.12; f.dither = 0; f.minLum = 0; f.tag = tag;
          shade(f);
          cv.tone(f.R, f.G, f.B, s.exposure);
          const blank = cv.tl < f.minLum;
          const glyph = blank ? 0 : f.glyph || (f.ramp ? rampGlyph(f.ramp, cv.tl, f.dither) : GL.dot);
          const tr = cv.tr, tg = cv.tg, tb = cv.tb, wq = (blank ? f.blankWash : f.wash) * wk;
          for (let r = ry0; r < top; r++) {
            const i = r * cols + c;
            if (depth >= Z[i]) continue;
            Z[i] = depth; TG[i] = f.tag;
            gl[i] = glyph;
            const j = i * 3;
            ink[j] = tr; ink[j + 1] = tg; ink[j + 2] = tb;
            wash[j] = tr * wq; wash[j + 1] = tg * wq; wash[j + 2] = tb * wq;
          }
        }
        top = ry0;
      }
      d += step;
    }
  }
}

/**
 * Horizon map for cast shadows of a low sun from a fixed azimuth: for every texel, the tangent of the highest
 * elevation angle of the terrain seen towards the sun (marching `reach` metres). A texel is in shadow when the
 * sun's elevation tangent is below it. Baked once at create().
 */
export function horizonMap(hf: Heightfield, sunAzDeg: number, reach = 400, steps = 48): Float32Array {
  const N = hf.N, out = new Float32Array(N * N);
  const az = (sunAzDeg * Math.PI) / 180, sx = Math.sin(az), sz = Math.cos(az);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = hf.x0 + i * hf.cell, z = hf.z0 + j * hf.cell, h0 = hf.h[j * N + i];
    let best = -1;
    for (let k = 1; k <= steps; k++) {
      const q = k / steps, dist = q * q * reach + hf.cell * 0.5;
      const t = (hf.height(x + sx * dist, z + sz * dist) - h0 - 0.3) / dist;
      if (t > best) best = t;
    }
    out[j * N + i] = best;
  }
  return out;
}

/** Bilinear lookup of a per-texel map (wraps like the heightfield). */
export function sampleMap(hf: Heightfield, map: Float32Array, x: number, z: number): number {
  const gx = (x - hf.x0) / hf.cell, gz = (z - hf.z0) / hf.cell;
  const xi = Math.floor(gx), zi = Math.floor(gz), u = gx - xi, v = gz - zi, m = hf.mask, N = hf.N;
  const ia = xi & m, ib = (xi + 1) & m, ja = (zi & m) * N, jb = ((zi + 1) & m) * N;
  const a = map[ja + ia], b = map[ja + ib], c = map[jb + ia], d = map[jb + ib];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Object-anchored dither for terrain glyphs: a stable hash of the world position at `res` metres. */
export const worldDither = (x: number, z: number, res: number, salt = 0) => ihash(Math.floor(x / res), Math.floor(z / res), salt) - 0.5;
