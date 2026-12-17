// Original scene for this project (not derived from any other work).
// Places kit: terrain. A heightfield baked at create() (toroidal: it repeats every size metres, so forward
// travel and panoramas continue), generators for the landforms of the series (conical karst, ridges, sandstone
// pillars, dunes, terraces, cliffs, rolling hills), a per-texel material, and a column marcher that draws it:
// cost is columns x steps, not cells x steps, so very wide grids stay cheap.
import { Canvas, FAR, GL, RAMP, Ramp, rampGlyph } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { TAU, clamp01, fbm, ihash, noise, rng } from './core.js';

/** A material class for terrain texels: albedo, glyph family, how much of it is hatched along the slope. */
export interface TerrainMat {
  albedo: number[]; ramp: Ramp; hatch?: number; wash?: number; gloss?: number;
  /**
   * Vertical weathering streaks on steep faces (karst and limestone cliffs, 0..1, default 0): darker and paler
   * bands running down the cliff, anchored to the world (x + z in 5 m strips, 25 m tall), drawn with '|' where
   * they are strongest.
   */
  streak?: number;
}

export const TERRAIN_MATS = {
  rock: { albedo: [0.42, 0.42, 0.4], ramp: RAMP.rock, hatch: 0.45, wash: 0.12 },
  limestone: { albedo: [0.5, 0.52, 0.5], ramp: RAMP.rock, hatch: 0.3, wash: 0.12 },
  forest: { albedo: [0.12, 0.3, 0.14], ramp: RAMP.foliage, hatch: 0.06, wash: 0.1 },
  grass: { albedo: [0.25, 0.42, 0.16], ramp: RAMP.grass, hatch: 0.05, wash: 0.1 },
  sand: { albedo: [0.75, 0.58, 0.36], ramp: RAMP.plaster, hatch: 0.1, wash: 0.15 },
  redstone: { albedo: [0.66, 0.3, 0.18], ramp: RAMP.stone, hatch: 0.4, wash: 0.12 },
  snow: { albedo: [0.9, 0.92, 0.96], ramp: RAMP.marble, hatch: 0.1, wash: 0.2 },
  earth: { albedo: [0.42, 0.3, 0.2], ramp: RAMP.stone, hatch: 0.2, wash: 0.1 },
} satisfies Record<string, TerrainMat>;

export class Heightfield {
  readonly N: number; readonly mask: number;
  /** Heights (m), normals (x, z components; y is derived), material index per texel. */
  readonly h: Float32Array; nx: Float32Array; nz: Float32Array; readonly mat: Uint8Array;
  /** Per-texel albedo tint (multiplies the material albedo), and a slow colour noise. */
  readonly tint: Float32Array;
  mats: TerrainMat[] = [TERRAIN_MATS.rock];
  /** World size covered (m); the field repeats beyond it. */
  readonly size: number;
  private peak: number | undefined = 0;
  constructor(N: number, readonly cell: number, readonly x0 = 0, readonly z0 = 0) {
    this.N = N; this.mask = N - 1; this.size = N * cell;
    this.h = new Float32Array(N * N); this.nx = new Float32Array(N * N); this.nz = new Float32Array(N * N);
    this.mat = new Uint8Array(N * N); this.tint = new Float32Array(N * N).fill(1);
  }
  private ix(x: number) { return (x - this.x0) / this.cell; }
  private iz(z: number) { return (z - this.z0) / this.cell; }

  /** Cache the height bound until a shaping operation changes the field. */
  get maxHeight() {
    if (this.peak !== undefined) return this.peak;
    let peak = -1e9;
    const h = this.h;
    for (let i = 0; i < h.length; i++) if (h[i] > peak) peak = h[i];
    this.peak = peak;
    return peak;
  }

  /** Bilinear height at world x, z (wraps). */
  height(x: number, z: number): number {
    const fx = this.ix(x), fz = this.iz(z);
    const xi = Math.floor(fx), zi = Math.floor(fz), u = fx - xi, v = fz - zi, m = this.mask, N = this.N, h = this.h;
    const x0 = xi & m, x1 = (xi + 1) & m, z0 = (zi & m) * N, z1 = ((zi + 1) & m) * N;
    const a = h[z0 + x0], b = h[z0 + x1], c = h[z1 + x0], d = h[z1 + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  /** Index of the texel nearest to x, z. */
  texel(x: number, z: number): number {
    const m = this.mask;
    return (Math.round(this.iz(z)) & m) * this.N + (Math.round(this.ix(x)) & m);
  }

  /** Apply fn(x, z, current) to every texel (world coordinates of the texel centre). */
  each(fn: (x: number, z: number, h: number, i: number) => number) {
    this.peak = undefined;
    const N = this.N;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      this.h[k] = fn(this.x0 + i * this.cell, this.z0 + j * this.cell, this.h[k], k);
    }
  }
  /** Stamp a radial shape (union by max) within radius R around (cx, cz): h = base + H * profile(q), q = r/R. */
  stamp(cx: number, cz: number, R: number, fn: (q: number, ang: number) => number) {
    this.peak = undefined;
    const N = this.N, m = this.mask, c = this.cell;
    const r = Math.ceil(R / c) + 1;
    const ci = Math.round(this.ix(cx)), cj = Math.round(this.iz(cz));
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const wx = (ci + di) * c + this.x0 - cx, wz = (cj + dj) * c + this.z0 - cz;
      const q = Math.sqrt(wx * wx + wz * wz) / R;
      if (q >= 1.25) continue;
      const v = fn(q, Math.atan2(wz, wx));
      const k = ((cj + dj) & m) * N + ((ci + di) & m);
      if (v > this.h[k]) this.h[k] = v;
    }
  }

  // ---- landform generators -----------------------------------------------------------------------------
  /**
   * Conical karst tower (Guilin, Shilin): steep flanks, a rounded point. `lobes` makes the plan irregular,
   * `steep` (1.2..3) how blunt the crown is (low: a sharper cone, high: a dome on cliffs).
   */
  karst(cx: number, cz: number, R: number, H: number, seed: number, steep = 2.4, lobes = 0.18) {
    const a0 = ihash(seed, 3) * TAU, a1 = ihash(seed, 5) * TAU;
    this.stamp(cx, cz, R * (1 + lobes), (q, ang) => {
      const wob = 1 + lobes * (0.6 * Math.sin(2 * ang + a0) + 0.4 * Math.sin(3 * ang + a1));
      const qq = q / wob;
      if (qq >= 1) return -1e9;
      // sugarloaf: the flank stays near vertical until close to the crown, which is rounded
      const prof = Math.pow(1 - Math.pow(qq, steep), 0.7);
      return H * prof;
    });
  }
  /** Tall thin pillar with a flat top (Zhangjiajie). */
  pillar(cx: number, cz: number, R: number, H: number, seed: number) {
    const a0 = ihash(seed, 9) * TAU;
    this.stamp(cx, cz, R * 1.3, (q, ang) => {
      const wob = 1 + 0.15 * Math.sin(3 * ang + a0) + 0.08 * Math.sin(7 * ang + a0 * 2);
      const qq = q / wob;
      if (qq >= 1) return -1e9;
      return H * (qq < 0.8 ? 1 : 1 - Math.pow((qq - 0.8) / 0.2, 3) * 0.15) - (1 - qq) * 0;
    });
  }
  /** Add ridged noise ranges: amplitude H, wavelength (m). */
  ridges(H: number, wavelength: number, seed = 0) {
    const s = 1 / wavelength;
    this.each((x, z, h) => {
      const n = 1 - Math.abs(fbm(x * s + seed * 13.1, z * s) * 2 - 1);
      return h + H * n * n;
    });
  }
  /** Rolling hills: smooth noise of amplitude H and wavelength (m). */
  hills(H: number, wavelength: number, seed = 0) {
    const s = 1 / wavelength;
    this.each((x, z, h) => h + H * fbm(x * s + seed * 7.7, z * s + seed));
  }
  /** Dunes: asymmetric ridges across the wind (wind along +x), crisp crests. */
  dunes(H: number, wavelength: number, seed = 0) {
    const s = 1 / wavelength;
    this.each((x, z, h) => {
      const w = x * s + 0.6 * fbm(z * s * 0.6 + seed, x * s * 0.3) * 2;
      const f = w - Math.floor(w);
      const prof = f < 0.72 ? f / 0.72 : (1 - f) / 0.28; // gentle windward, steep lee
      return h + H * prof * (0.7 + 0.3 * noise(z * s * 0.8, x * s * 0.2 + seed));
    });
  }
  /** Quantise heights into terraces of `step` metres with soft risers (rice terraces, stepped hills). */
  terraces(step: number, riser = 0.2) {
    this.each((_x, _z, h) => {
      const k = h / step, f = k - Math.floor(k);
      return (Math.floor(k) + (f > 1 - riser ? (f - (1 - riser)) / riser : 0)) * step;
    });
  }
  /** Flatten towards `level` where `fn(x,z)` is 1 (rivers, plains, courtyards): h = mix(h, level, fn). */
  flatten(level: number, fn: (x: number, z: number) => number) {
    this.each((x, z, h) => { const a = clamp01(fn(x, z)); return h + (level - h) * a; });
  }

  /** Assign materials: fn(x, z, h, slope 0..1) returns an index into `mats` and optionally a tint (0.5..1.5). */
  paint(mats: TerrainMat[], fn: (x: number, z: number, h: number, slope: number) => number, tintNoise = 0.25) {
    this.mats = mats;
    this.bakeNormals();
    const N = this.N;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const x = this.x0 + i * this.cell, z = this.z0 + j * this.cell;
      const ny = Math.sqrt(Math.max(0, 1 - this.nx[k] * this.nx[k] - this.nz[k] * this.nz[k]));
      this.mat[k] = fn(x, z, this.h[k], 1 - ny);
      this.tint[k] = 1 + tintNoise * (fbm(x * 0.013, z * 0.013) * 2 - 1);
    }
  }
  /** Normals from central differences (call after shaping; paint() calls it). */
  bakeNormals() {
    const N = this.N, m = this.mask, c2 = 2 * this.cell, h = this.h;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const gx = (h[j * N + ((i + 1) & m)] - h[j * N + ((i - 1) & m)]) / c2;
      const gz = (h[((j + 1) & m) * N + i] - h[((j - 1) & m) * N + i]) / c2;
      const l = Math.sqrt(gx * gx + gz * gz + 1);
      this.nx[j * N + i] = -gx / l; this.nz[j * N + i] = -gz / l;
    }
  }
}

export interface TerrainDraw {
  /** Nearest and farthest distance marched (m). */
  near?: number; far?: number;
  /** Step growth per metre (default 0.02: 2% of the distance). */
  grow?: number;
  /** Heights below this are left to the water pass (draw nothing there). */
  waterLevel?: number;
  /** Object tag written into the canvas. */
  tag?: number;
  /** Light multiplier (default 1). */
  gain?: number;
  /** Rim light multiplier (default 1). */
  rimGain?: number;
  /** Cloud shadows: a travelling light wave [amplitude 0..0.4, cycles per loop (integer), wavelength m, loop s]. */
  wave?: number[];
  /** Loop time (needed by wave and shimmer). */
  tt?: number;
  /** Loop length (needed by shimmer). */
  L?: number;
  /** Grain shimmer: each texel re-picks its dithered letter this many times per loop (needs tt and L). Default 0. */
  shimmer?: number;
}

/**
 * Draw a heightfield with a column marcher: for each screen column, march outwards from the eye and fill the
 * rows each new sample reveals above what nearer samples already covered. Lit by the time of day (key, sky
 * ambient, rim), glyphs from the texel's material family, hatched along steep slopes. Depth-tested against the
 * canvas, so draw order does not matter.
 */
export function drawTerrain(cv: Canvas, cam: Camera, hf: Heightfield, s: Tod, o: TerrainDraw = {}) {
  const near = o.near ?? 2, far = o.far ?? 5000, grow = o.grow ?? 0.02;
  const wl = o.waterLevel ?? -1e9, gain = o.gain ?? 1, rimG = o.rimGain ?? 1;
  const tag = o.tag ?? 2;
  const shim = o.shimmer && o.L ? o.shimmer : 0, tt0 = o.tt ?? 0, L0 = o.L ?? 1;
  const wv = o.wave, wph = wv ? (2 * Math.PI * wv[1] * (o.tt ?? 0)) / wv[3] : 0, wk2 = wv ? (2 * Math.PI) / wv[2] : 0;
  const { cols, rows } = cv;
  const ink = cv.g.ink, gl = cv.g.glyph, z = cv.z, wash = cv.wash;
  const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
  const K = s.key, A = s.amb, Rm = s.rim;
  const mats = hf.mats;
  // highest point of the field: once even that cannot rise above what is already covered, stop marching
  const maxH = hf.maxHeight;
  const ex = cam.ex, ey = cam.ey, ez = cam.ez;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const f = cam.f, midX = cam.midX, midY = cam.midY, cyl = cam.cyl;
  const CHh = 18;
  for (let c = 0; c < cols; c++) {
    cam.columnDir(c);
    const dx = cam.dx, dz = cam.dz;
    // camera-space coordinates of the point (dx*d, h-ey, dz*d) are linear in d and h
    const Ax = rx * dx + rz * dz, Ay = ux * dx + uz * dz, Az = fx * dx + fz * dz;
    let top = rows; // rows >= top are covered
    let d = near;
    while (d < far && top > 0) {
      const step = d * grow > 0.5 ? d * grow : 0.5;
      // projected row of the highest possible point at this distance: if it is already covered, nothing beyond can show
      if (maxH > ey) {
        const hy = maxH - ey;
        const yc = Ay * d + uy * hy, zc = Az * d + fy * hy, xc = Ax * d + ry * hy;
        const den = cyl ? Math.sqrt(xc * xc + zc * zc) : zc;
        if (den > 0.05 && (midY - (yc * f) / den) / CHh - 0.5 >= top) break;
      }
      const x = ex + dx * d, zz = ez + dz * d;
      let h = hf.height(x, zz);
      const isWater = h < wl;
      if (isWater) h = wl;
      const hy = h - ey;
      const xc = Ax * d + ry * hy, yc = Ay * d + uy * hy, zc = Az * d + fy * hy;
      const depth = cyl ? Math.sqrt(xc * xc + zc * zc) : zc;
      if (depth < 0.05) { d += step; continue; }
      let ry0 = Math.ceil((midY - (yc * f) / depth) / CHh - 0.5);
      if (ry0 < 0) ry0 = 0;
      if (ry0 < top) {
        if (!isWater) {
          const k = hf.texel(x, zz);
          const nx = hf.nx[k], nz = hf.nz[k], ny = Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz));
          const M = mats[hf.mat[k]] ?? mats[0];
          const nl = nx * kx + ny * ky + nz * kz;
          const dif = nl > 0 ? nl : 0;
          // rim: surfaces facing away from the eye and towards the back light glow at the edge
          const nv = -(nx * dx + nz * dz);
          const q = 1 - Math.abs(nv);
          const rim = q * q * q * Math.max(0, -(nx * kx + nz * kz)) * 0.8 * rimG;
          const tn = hf.tint[k];
          const al = M.albedo;
          const amb = 0.55 + 0.45 * ny;
          let gk = wv ? gain * (1 + wv[0] * Math.sin(wph + (x * 0.8 + zz * 0.6) * wk2)) : gain;
          const stk = M.streak ?? 0;
          let sv = 0;
          if (stk > 0 && ny < 0.75) {
            sv = ihash(Math.floor((x + zz) / 5), Math.floor(h / 25), 17);
            gk *= 1 + stk * (sv - 0.5) * 0.9;
          }
          const R = (al[0] * tn * (K[0] * dif + A[0] * amb) + Rm[0] * rim) * gk;
          const G = (al[1] * tn * (K[1] * dif + A[1] * amb) + Rm[1] * rim) * gk;
          const B = (al[2] * tn * (K[2] * dif + A[2] * amb) + Rm[2] * rim) * gk;
          cv.tone(R, G, B, s.exposure);
          const slope = 1 - ny;
          const hsh = shim ? ihash(k, 11 + (Math.floor((tt0 * shim) / L0 + ihash(k, 5)) % shim) * 31) : ihash(k, 11);
          let glyph: number;
          if (slope > 0.45 && hsh < (M.hatch ?? 0) * 1.4) {
            // hatch along the fall line as seen on screen: the normal's sideways part decides the slant
            const sideN = nx * rx + nz * rz;
            glyph = slope > 0.85 && Math.abs(sideN) < 0.35 ? PIPE : sideN > 0 ? BACK : SLASH;
            if (Math.abs(sideN) < 0.2 && slope > 0.7) glyph = PIPE;
          } else glyph = rampGlyph(M.ramp, cv.tl, hsh - 0.5);
          if (stk > 0 && sv > 0.72 && slope > 0.35) glyph = PIPE;
          const wk = (M.wash ?? 0.1) * cv.washK;
          const tr = cv.tr, tg = cv.tg, tb = cv.tb;
          for (let r = ry0; r < top; r++) {
            const i = r * cols + c;
            if (depth >= z[i]) continue;
            z[i] = depth; cv.tag[i] = tag;
            gl[i] = glyph;
            const j = i * 3;
            ink[j] = tr; ink[j + 1] = tg; ink[j + 2] = tb;
            wash[j] = tr * wk; wash[j + 1] = tg * wk; wash[j + 2] = tb * wk;
          }
        }
        top = ry0;
      }
      d += step;
    }
  }
}

const PIPE = GL.pipe, BACK = GL.back, SLASH = GL.slash;

/** Convenience: a random scatter of points inside a box, deterministic from the seed (for peaks, trees, houses). */
export function scatter(n: number, x0: number, x1: number, z0: number, z1: number, seed: number, minDist = 0): number[][] {
  const r = rng(seed);
  const pts: number[][] = [];
  let tries = 0;
  while (pts.length < n && tries < n * 40) {
    tries++;
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
    if (minDist > 0 && pts.some((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 < minDist * minDist)) continue;
    pts.push([x, z, r(), r()]);
  }
  return pts;
}
export { FAR };
