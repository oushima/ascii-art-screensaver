// Original scene for this project (not derived from any other work).
// Places kit addition (added by the Huanglong scene, used by the Huanglong, Longji and Yuanyang scenes): a
// heightfield column marcher that hands every covered cell to a scene shader instead of shading it with one
// terrain material. Terraced landscapes (rice terraces, travertine pools) are drawn as a smooth base surface
// whose terraces are decided per cell from the scene's own contour field, so the bands stay crisp near the
// eye and are filtered (not aliased) where several terraces fall into one row: the shader gets the ground
// point of the row below (px, pz) and can count the terraces in between.
// Helpers: lit() for key + sky ambient + rim on a normal, mirror() for the sky seen in flat water.
import { Canvas } from './canvas.js';
import { Camera } from './camera.js';
import { Heightfield } from './terrain.js';
import { Tod, skyColor } from './tod.js';

/** One covered cell handed to the shader. Reused; read the inputs, write the outputs. */
export class THit {
  // inputs
  x = 0; y = 0; z = 0; // ground point (world metres)
  px = 0; pz = 0; py = 0; // ground point of the nearer row below (same as x, z for the first row)
  depth = 0; // camera depth (as the canvas z-buffer uses)
  k = 0; // heightfield texel index
  nx = 0; ny = 1; nz = 0; // smooth surface normal
  vx = 0; vy = 0; vz = 1; // unit view direction (eye to point)
  c = 0; r = 0; // cell
  mpr = 0; // metres per row across the view at this depth
  // outputs
  glyph = 0; R = 0; G = 0; B = 0; // ink 0..1 (call cv.tone yourself)
  wR = 0; wG = 0; wB = 0; // wash in display units (washScale is applied by the marcher)
  tag = 2; // defaults to the draw call's terrain tag
  skip = false; // leave the cell to later passes (it is still marked as covered at this depth)
}

export interface TerracedDraw { near?: number; far?: number; grow?: number; minStep?: number; tag?: number }

/**
 * March every column outwards, fill the rows each new sample reveals, interpolate the ground point per row
 * between the two samples that bound it, and let `shade` decide letter, ink and wash of each cell.
 */
export function drawTerraced(cv: Canvas, cam: Camera, hf: Heightfield, shade: (h: THit) => void, o: TerracedDraw = {}, H: THit = SHARED) {
  const near = o.near ?? 2, far = o.far ?? 5000, grow = o.grow ?? 0.02, minStep = o.minStep ?? 0.25;
  const tag = o.tag ?? 2;
  const { cols, rows } = cv;
  const ink = cv.g.ink, gl = cv.g.glyph, Z = cv.z, wash = cv.wash, TG = cv.tag;
  const wk = cv.washK;
  const maxH = hf.maxHeight;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const f = cam.f, midY = cam.midY, cyl = cam.cyl;
  const CHh = 18;
  const nxA = hf.nx, nzA = hf.nz;
  for (let c = 0; c < cols; c++) {
    cam.columnDir(c);
    const dx = cam.dx, dz = cam.dz;
    const Ax = rx * dx + rz * dz, Ay = ux * dx + uz * dz, Az = fx * dx + fz * dz;
    let top = rows;
    let d = near;
    let sx0 = ex + dx * d, sz0 = ez + dz * d, sh0 = hf.height(sx0, sz0), sd0 = d;
    let lx = sx0, lz = sz0, ly = sh0, first = true;
    while (d < far && top > 0) {
      const step = d * grow > minStep ? d * grow : minStep;
      if (maxH > ey) {
        const hy = maxH - ey;
        const yc = Ay * d + uy * hy, zc = Az * d + fy * hy, xc = Ax * d + ry * hy;
        const den = cyl ? Math.sqrt(xc * xc + zc * zc) : zc;
        if (den > 0.05 && (midY - (yc * f) / den) / CHh - 0.5 >= top) break;
      }
      const x = ex + dx * d, zz = ez + dz * d;
      const h = hf.height(x, zz);
      const hy = h - ey;
      const xc = Ax * d + ry * hy, yc = Ay * d + uy * hy, zc = Az * d + fy * hy;
      const depth = cyl ? Math.sqrt(xc * xc + zc * zc) : zc;
      if (depth < 0.05) { sx0 = x; sz0 = zz; sh0 = h; sd0 = d; d += step; continue; }
      let ry0 = Math.ceil((midY - (yc * f) / depth) / CHh - 0.5);
      if (ry0 < 0) ry0 = 0;
      if (ry0 < top) {
        const span = top - ry0;
        for (let r = top - 1; r >= ry0; r--) {
          const i = r * cols + c;
          // ground point of this row: between the previous sample (at the old top) and this one
          const a = span > 1 ? (top - r) / span : 1;
          const gx = sx0 + (x - sx0) * a, gz = sz0 + (zz - sz0) * a, gy = sh0 + (h - sh0) * a;
          const gd = sd0 + (d - sd0) * a;
          const ghy = gy - ey;
          const gxc = Ax * gd + ry * ghy, gzc = Az * gd + fy * ghy;
          const gdep = cyl ? Math.sqrt(gxc * gxc + gzc * gzc) : gzc;
          if (gdep >= Z[i] || gdep < 0.05) { lx = gx; lz = gz; ly = gy; first = false; continue; }
          if (first) { lx = gx; lz = gz; ly = gy; first = false; }
          const k = hf.texel(gx, gz);
          const nx = nxA[k], nz = nzA[k];
          H.x = gx; H.y = gy; H.z = gz; H.px = lx; H.py = ly; H.pz = lz;
          H.depth = gdep; H.k = k; H.nx = nx; H.nz = nz; H.ny = Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz));
          const vx = gx - ex, vy = ghy, vz = gz - ez, vl = 1 / Math.sqrt(vx * vx + vy * vy + vz * vz);
          H.vx = vx * vl; H.vy = vy * vl; H.vz = vz * vl;
          H.c = c; H.r = r; H.mpr = (gdep * CHh) / f;
          H.glyph = 0; H.R = H.G = H.B = 0; H.wR = H.wG = H.wB = 0; H.skip = false; H.tag = tag;
          shade(H);
          Z[i] = gdep; TG[i] = H.tag;
          lx = gx; lz = gz; ly = gy;
          if (H.skip) continue;
          gl[i] = H.glyph;
          const j = i * 3;
          ink[j] = H.R < 0 ? 0 : H.R > 1 ? 1 : H.R; ink[j + 1] = H.G < 0 ? 0 : H.G > 1 ? 1 : H.G; ink[j + 2] = H.B < 0 ? 0 : H.B > 1 ? 1 : H.B;
          wash[j] = H.wR * wk; wash[j + 1] = H.wG * wk; wash[j + 2] = H.wB * wk;
        }
        top = ry0;
      }
      sx0 = x; sz0 = zz; sh0 = h; sd0 = d;
      d += step;
    }
  }
}
const SHARED = new THit();

/** Key + sky ambient + rim light on a normal into out (before tone mapping), for albedo al and gain g. */
export function lit(H: THit, s: Tod, al: number[], nx: number, ny: number, nz: number, g: number, out: number[]) {
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  const nl = nx * kx + ny * ky + nz * kz;
  const dif = nl > 0 ? nl : 0;
  const nv = -(nx * H.vx + ny * H.vy + nz * H.vz);
  const q = 1 - (nv < 0 ? -nv : nv);
  const rim = q * q * q * Math.max(0, -(nx * kx + nz * kz)) * 0.7;
  const amb = 0.55 + 0.45 * ny;
  out[0] = (al[0] * (s.key[0] * dif + s.amb[0] * amb) + s.rim[0] * rim) * g;
  out[1] = (al[1] * (s.key[1] * dif + s.amb[1] * amb) + s.rim[1] * rim) * g;
  out[2] = (al[2] * (s.key[2] * dif + s.amb[2] * amb) + s.rim[2] * rim) * g;
}

/**
 * The sky mirrored in level water at this cell into out, and the returned specular glint 0..1 of the sun or
 * moon (tilt: small surface tilt from ripples, in radians, along x and z).
 */
export function mirror(H: THit, s: Tod, tiltX: number, tiltZ: number, out: number[]): number {
  const rx = H.vx + tiltX * 2 * -H.vy, ry = -H.vy, rz = H.vz + tiltZ * 2 * -H.vy;
  const l = 1 / Math.sqrt(rx * rx + ry * ry + rz * rz);
  skyColor(s, rx * l, ry * l, rz * l, out);
  const nt = s.night > 0.5;
  const L = nt ? s.moonDir : s.sun;
  const up = nt ? s.moon : Math.max(0, Math.min(1, (s.sunElev + 3) / 6));
  const al = (rx * L[0] + ry * L[1] + rz * L[2]) * l;
  if (al < 0.985 || up <= 0) return 0;
  const k = (al - 0.985) / 0.015;
  return k * k * up;
}
