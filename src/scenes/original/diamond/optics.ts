// Original scene for this project (not derived from any other work).
//
// Light in and on a gem. The studio is a dark room with a few lights (one big soft key, several small
// hard ones). A facet shows (1) the room reflected in it, weighted by Fresnel, and (2) the light that
// enters, bounces twice off the pavilion facets on the far side and leaves through the crown. That
// inner path is traced per colour channel with a slightly different refractive index, so the colours
// separate: the rainbow fire of a diamond. Facets snap the inner bounces to their sectors, which is
// what makes the returns flash on and off as the stone turns.

const n3 = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };

// direction towards the light, weight, cosine cut-off (size), colour
const LIGHT_DEF: [number[], number, number, number[]][] = [
  [n3(-0.45, 0.7, -0.55), 0.45, 0.72, [0.9, 0.94, 1]], // broad soft dome over the left
  [n3(0.55, 0.65, -0.3), 0.3, 0.78, [0.85, 0.9, 1]], // broad soft panel on the right
  [n3(-0.55, 0.62, -0.56), 2.2, 0.955, [1, 0.97, 0.92]], // big soft key, upper left front
  [n3(0.6, 0.55, -0.58), 1.7, 0.985, [0.82, 0.92, 1]],
  [n3(0.1, 0.95, -0.3), 1.4, 0.975, [1, 1, 1]],
  [n3(-0.18, 0.28, -0.94), 2.0, 0.992, [1, 1, 1]], // near the camera: sparkle when a facet faces us
  [n3(0.78, 0.1, -0.62), 1.4, 0.99, [1, 0.84, 0.6]], // warm
  [n3(-0.82, 0.02, -0.57), 1.3, 0.99, [0.65, 0.82, 1]], // cool
  [n3(0.05, 0.6, 0.8), 1.6, 0.95, [0.9, 0.95, 1]], // behind, seen through the stone
  [n3(-0.35, 0.85, 0.4), 1.2, 0.97, [1, 0.95, 0.9]],
  [n3(0.45, -0.3, -0.84), 1.0, 0.993, [0.9, 0.9, 1]],
  [n3(-0.1, -0.6, -0.8), 0.9, 0.93, [0.75, 0.85, 1]], // a white card below, in front
  [n3(0.3, -0.75, 0.55), 0.7, 0.9, [0.8, 0.9, 1]],
];
// and a scatter of small lights all round the room (more above than below), so every turn of the
// stone lines some facets up with one of them
{
  let a = 0x9e3779b9 >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < 22; i++) {
    const y = -0.7 + 1.65 * rnd(), ph = rnd() * Math.PI * 2, rr = Math.sqrt(Math.max(0, 1 - Math.min(1, y) * Math.min(1, y)));
    const warm = rnd();
    LIGHT_DEF.push([n3(Math.cos(ph) * rr, Math.min(1, y), Math.sin(ph) * rr), 1.1 + rnd() * 1.3, 0.958 + rnd() * 0.03, warm < 0.3 ? [1, 0.88, 0.7] : warm > 0.75 ? [0.75, 0.88, 1] : [1, 1, 1]]);
  }
}
export const NL = LIGHT_DEF.length;

/** The room, seen from inside one gem's object space (lights rotated into it once per frame). */
export class Env {
  private lw = new Float64Array(NL * 3); // world
  private lo = new Float64Array(NL * 3); // object
  private w = new Float64Array(NL); private cut = new Float64Array(NL); private icut = new Float64Array(NL);
  private col = new Float64Array(NL * 3);
  private up = new Float64Array(3);
  constructor() {
    for (let i = 0; i < NL; i++) {
      const [d, w, c, col] = LIGHT_DEF[i];
      this.lw[i * 3] = d[0]; this.lw[i * 3 + 1] = d[1]; this.lw[i * 3 + 2] = d[2];
      this.w[i] = w; this.cut[i] = c; this.icut[i] = 1 / (1 - c);
      this.col[i * 3] = col[0]; this.col[i * 3 + 1] = col[1]; this.col[i * 3 + 2] = col[2];
    }
  }
  /** R is object -> world (row-major 3x3); object vectors are R^T world vectors. */
  setFrame(R: Float64Array) {
    for (let i = 0; i < NL; i++) {
      const x = this.lw[i * 3], y = this.lw[i * 3 + 1], z = this.lw[i * 3 + 2];
      this.lo[i * 3] = R[0] * x + R[3] * y + R[6] * z;
      this.lo[i * 3 + 1] = R[1] * x + R[4] * y + R[7] * z;
      this.lo[i * 3 + 2] = R[2] * x + R[5] * y + R[8] * z;
    }
    this.up[0] = R[3]; this.up[1] = R[4]; this.up[2] = R[5];
  }
  /** Radiance of the room in object-space direction d, colour channel c. */
  sample(dx: number, dy: number, dz: number, c: number): number {
    const u = dx * this.up[0] + dy * this.up[1] + dz * this.up[2];
    let s = 0.03 + 0.12 * (u > 0 ? u * u : 0);
    const lo = this.lo;
    for (let i = 0; i < NL; i++) {
      const k = dx * lo[i * 3] + dy * lo[i * 3 + 1] + dz * lo[i * 3 + 2] - this.cut[i];
      if (k > 0) { const q = k * this.icut[i]; s += this.w[i] * this.col[i * 3 + c] * q * q; }
    }
    return s;
  }
}

export interface Optic { ior: Float64Array; tint: Float64Array; pavA: number; crownA: number; sectors: number }

const out3 = new Float64Array(3);

/**
 * Colour of a facet seen along object-space view direction v (unit, from the eye into the stone) with
 * outward normal n. `top` says whether the facet is on the crown side (light enters there and leaves
 * there after two pavilion bounces) or on the pavilion side. Writes rgb into res.
 */
export function shade(env: Env, o: Optic, vx: number, vy: number, vz: number, nx: number, ny: number, nz: number, top: boolean, res: Float64Array) {
  let cosi = -(vx * nx + vy * ny + vz * nz);
  if (cosi < 0.02) cosi = 0.02;
  const m = 1 - cosi, m2 = m * m;
  const F = 0.17 + 0.83 * m2 * m2 * m;
  const d2 = 2 * (vx * nx + vy * ny + vz * nz);
  const rx = vx - d2 * nx, ry = vy - d2 * ny, rz = vz - d2 * nz;
  const sinP = Math.sin(o.pavA), cosP = Math.cos(o.pavA), sinC = Math.sin(o.crownA), cosC = Math.cos(o.crownA);
  const step = (2 * Math.PI) / o.sectors;
  for (let c = 0; c < 3; c++) {
    const refl = env.sample(rx, ry, rz, c);
    const eta = 1 / o.ior[c];
    const k = 1 - eta * eta * (1 - cosi * cosi);
    let tx = eta * vx + (eta * cosi - Math.sqrt(k)) * nx;
    let ty = eta * vy + (eta * cosi - Math.sqrt(k)) * ny;
    let tz = eta * vz + (eta * cosi - Math.sqrt(k)) * nz;
    let inner = 0;
    if (top) {
      // two bounces off the pavilion facets in the direction of travel
      for (let b = 0; b < 2; b++) {
        if (b === 0 && ty >= 0) break;
        const a = Math.round(Math.atan2(tz, tx) / step) * step + (b ? step * 0.5 : 0);
        const px = Math.cos(a) * sinP, py = -cosP, pz = Math.sin(a) * sinP;
        const d = tx * px + ty * py + tz * pz;
        if (d > 0) { tx -= 2 * d * px; ty -= 2 * d * py; tz -= 2 * d * pz; }
      }
      if (ty > 0) {
        // leave through the table when steep, else through a crown facet of that sector
        let ex = 0, ey = 1, ez = 0;
        if (ty < 0.86) {
          const a = Math.round(Math.atan2(tz, tx) / step) * step;
          ex = Math.cos(a) * sinC; ey = cosC; ez = Math.sin(a) * sinC;
        }
        inner = exitLight(env, o.ior[c], tx, ty, tz, ex, ey, ez, c);
      } else inner = 0.12 * env.sample(tx, ty, tz, c); // leaks out of the back: the dark "window"
    } else {
      // seen from the side or below: half straight through the far pavilion facet, half bounced off
      // the table first
      const a = Math.round(Math.atan2(tz, tx) / step) * step;
      const through = exitLight(env, o.ior[c], tx, ty, tz, Math.cos(a) * sinP, -cosP, Math.sin(a) * sinP, c);
      if (ty > 0) ty = -ty;
      const a2 = Math.round(Math.atan2(tz, tx) / step) * step + step * 0.5;
      inner = 0.5 * through + 0.6 * exitLight(env, o.ior[c], tx, ty, tz, Math.cos(a2) * sinP, -cosP, Math.sin(a2) * sinP, c);
    }
    res[c] = F * refl + (1 - F) * o.tint[c] * inner;
  }
}

function exitLight(env: Env, ior: number, tx: number, ty: number, tz: number, ex: number, ey: number, ez: number, c: number): number {
  const co = tx * ex + ty * ey + tz * ez;
  if (co <= 0) return 0.05;
  const k = 1 - ior * ior * (1 - co * co);
  if (k < 0) return 0.06 + 0.1 * env.sample(tx, ty, tz, c) * 0.3; // trapped: total internal reflection
  const s = ior * co - Math.sqrt(k);
  out3[0] = ior * tx - s * ex; out3[1] = ior * ty - s * ey; out3[2] = ior * tz - s * ez;
  const l = Math.hypot(out3[0], out3[1], out3[2]) || 1;
  return env.sample(out3[0] / l, out3[1] / l, out3[2] / l, c);
}
