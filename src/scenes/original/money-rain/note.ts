// Original scene for this project (not derived from any other work).
// Banknotes: a bent, rippling sheet of paper with a printed frame, an oval and corner numerals,
// splatted as points so the cloth-like ripple is followed exactly.
import { CW, CH } from '../../dragon/raster.js';
import { clamp } from '../../kit/math.js';
import { Cam, GL, lineGlyph, rampGlyph } from './cam.js';
import { LIGHT, fogOf } from './coin.js';

export interface NotePose {
  x: number; y: number; z: number;
  // long axis e1, short axis e2 (unit, orthogonal)
  e1x: number; e1y: number; e1z: number;
  e2x: number; e2y: number; e2z: number;
  L: number; // half length; half width is 0.44 L
  // ripple: w = L * (b1 sin(1.5u + p1) + b2 sin(4u - p2 + 1.5v) + b3 v^2)
  b1: number; p1: number; b2: number; p2: number; b3: number;
  hue: number; // 0 green, 1 a warmer olive
}

const WID = 0.44;

/** Albedo of the print at (u, v) in [-1,1]^2; 2 marks a frame line along u, 3 along v. */
function print(u: number, v: number, out: Float64Array): number {
  const au = Math.abs(u), av = Math.abs(v);
  let a = 0.78, line = 0;
  if (au > 0.93 || av > 0.86) a = 0.95; // white margin
  else if (au > 0.86 || av > 0.74) {
    a = 0.5; // the printed frame band
    if (Math.abs(au - 0.895) < 0.02) line = 3;
    else if (Math.abs(av - 0.8) < 0.035) line = 2;
  } else {
    // the oval with its portrait
    const ox = u / 0.34, oy = v / 0.62;
    const od = ox * ox + oy * oy;
    if (od < 1) a = od > 0.78 ? 0.35 : 0.62 + 0.2 * Math.sin(v * 22 + u * 3);
    // corner numerals
    if (au > 0.55 && au < 0.8 && av > 0.32 && av < 0.7) a = 1;
    // guilloche wave
    else if (od >= 1) a = 0.66 + 0.18 * Math.sin(u * 30 + 6 * Math.sin(v * 5));
  }
  out[0] = line;
  return a;
}

const tmp = new Float64Array(1);

export function drawNote(cam: Cam, p: NotePose, fogK: number) {
  if (!cam.project(p.x, p.y, p.z)) return;
  const d0 = cam.sd;
  const lenPx = (cam.f * p.L) / d0;
  const sx = cam.sx, sy = cam.sy;
  if (sx + lenPx < 0 || sx - lenPx > cam.cols * CW || sy + lenPx < 0 || sy - lenPx > cam.rows * CH) return;
  const fog = fogOf(d0, fogK);
  // screen directions of the two axes, for frame lines
  cam.project(p.x + p.e1x * p.L, p.y + p.e1y * p.L, p.z + p.e1z * p.L);
  const glU = lineGlyph(cam.sx - sx, cam.sy - sy);
  cam.project(p.x + p.e2x * p.L, p.y + p.e2y * p.L, p.z + p.e2z * p.L);
  const glV = lineGlyph(cam.sx - sx, cam.sy - sy);
  // normal of the flat sheet
  const nx0 = p.e1y * p.e2z - p.e1z * p.e2y, ny0 = p.e1z * p.e2x - p.e1x * p.e2z, nz0 = p.e1x * p.e2y - p.e1y * p.e2x;
  const nu = clamp(Math.ceil((lenPx / CW) * 2.6), 4, 220) | 0;
  const nv = clamp(Math.ceil((lenPx * WID / CW) * 3.2), 3, 120) | 0;
  const L = p.L, Lw = L * WID;
  const L0 = LIGHT;
  for (let j = 0; j <= nv; j++) {
    const v = (j / nv) * 2 - 1;
    for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1;
      const s1 = Math.sin(1.5 * u + p.p1), s2 = Math.sin(4 * u - p.p2 + 1.5 * v);
      const w = L * (p.b1 * s1 + p.b2 * s2 + p.b3 * v * v);
      // derivatives of w per unit u and v
      const dwu = L * (p.b1 * 1.5 * Math.cos(1.5 * u + p.p1) + p.b2 * 4 * Math.cos(4 * u - p.p2 + 1.5 * v));
      const dwv = L * (p.b2 * 1.5 * Math.cos(4 * u - p.p2 + 1.5 * v) + 2 * p.b3 * v);
      const wx = p.x + p.e1x * u * L + p.e2x * v * Lw + nx0 * w;
      const wy = p.y + p.e1y * u * L + p.e2y * v * Lw + ny0 * w;
      const wz = p.z + p.e1z * u * L + p.e2z * v * Lw + nz0 * w;
      if (!cam.project(wx, wy, wz)) continue;
      const c = Math.floor(cam.sx / CW), r = Math.floor(cam.sy / CH);
      if (c < 0 || r < 0 || c >= cam.cols || r >= cam.rows) continue;
      const d = cam.sd;
      if (d >= cam.z[r * cam.cols + c]) continue;
      // normal = n0 - e1 dw/du / L - e2 dw/dv / Lw
      const gu = dwu / L, gv = dwv / Lw;
      let nx = nx0 - p.e1x * gu - p.e2x * gv, ny = ny0 - p.e1y * gu - p.e2y * gv, nz = nz0 - p.e1z * gu - p.e2z * gv;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx /= nl; ny /= nl; nz /= nl;
      // face the viewer
      const vx = wx - cam.cx, vy = wy - cam.cy, vz = wz - cam.cz;
      const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
      let back = false;
      if (nx * vx + ny * vy + nz * vz > 0) { nx = -nx; ny = -ny; nz = -nz; back = true; }
      const ndl = nx * L0.x + ny * L0.y + nz * L0.z;
      // half vector sheen
      let hx = L0.x - vx / vl, hy = L0.y - vy / vl, hz = L0.z - vz / vl;
      const hl = Math.sqrt(hx * hx + hy * hy + hz * hz);
      hx /= hl; hy /= hl; hz /= hl;
      let sh = nx * hx + ny * hy + nz * hz;
      sh = sh > 0 ? sh * sh * sh * sh * sh * sh * sh * sh : 0;
      const a = print(back ? -u : u, v, tmp);
      const diff = ndl > 0 ? ndl : -ndl * 0.35; // light shines through the paper
      const lum = (0.16 + 0.8 * diff * a + 0.35 * sh) * fog;
      // paper green, warmed by the key light
      const k = clamp(lum * 1.25, 0, 1.2);
      const warm = (ndl > 0 ? ndl : 0) * 0.25;
      let R = (0.06 + 0.5 * k + warm * 0.8) * (1 + 0.25 * p.hue);
      let G = 0.18 + 0.85 * k + warm * 0.4;
      let B = (0.1 + 0.42 * k) * (1 - 0.3 * p.hue);
      if (back) { R *= 0.85; B *= 1.1; }
      R = R * fog + sh * 0.3; G = G * fog + sh * 0.3; B = B * fog + sh * 0.2;
      let gl: number;
      const line = tmp[0];
      if (line === 2) { gl = glU; R *= 0.7; G *= 0.8; B *= 0.7; }
      else if (line === 3) { gl = glV; R *= 0.7; G *= 0.8; B *= 0.7; }
      else gl = rampGlyph(lum);
      cam.put(c, r, d, gl, R, G, B);
    }
  }
}

export { GL };
