// Original scene for this project (not derived from any other work).
//
// Places kit addition (c04): carved and cast seated figures. A reusable seated-Buddha / bodhisattva builder on
// top of Mesh, plus the general organic primitives it is made of (ellipsoids, lofted superellipse bodies,
// limbs) and a lotus throne. Built once at create(); draw it with mesh.draw like any other mesh.
//
// How to use it:
//   const m = new Mesh(); m.loop = L; m.shimmer = 16;              // shimmer: big smooth bodies hold letters
//   const b = seatedBuddha(m, { x, y, z, yaw, H: 71, pose: 'pendant', mudra: 'knees', style: BUDDHA_STYLES.sandstone });
//   lotusThrone(m, x, y0, z, radius, height, 24, BUDDHA_STYLES.bronze);   // optional seat
//   b.top / b.headY / b.chest / b.lap give world anchors for lights, halos, incense and the camera.
// - The figure faces -z before `yaw` (the same convention as arch.ts halls): yaw = PI faces +z.
// - H is the height of the figure from its seat base (lotus pose) or from the soles (pendant pose) to the top
//   of the ushnisha. Proportions follow Tang / Ming iconometry measured on photos: head (with hair) about a
//   fifth of a seated height, shoulders about a third of H for a pendant figure and half of H in lotus pose,
//   long earlobes, a low ushnisha, downcast half-closed eyes.
// - pose: 'lotus' (legs crossed, a broad lap: Tian Tan, most temple Buddhas) or 'pendant' (seated on a bench
//   with the legs down, feet on the ground: Leshan's Maitreya, Longmen and Yungang pendant-leg figures).
// - mudra: 'offer' (both hands raised holding an offering: devas), 'knees' (both hands on the knees), 'dhyana' (hands in the lap), 'abhaya' (right hand raised, palm
//   out; left hand open on the lap: Tian Tan), 'ruyi' (right hand holds a ruyi sceptre across the chest, the
//   left in dhyana: Samantabhadra).
// - heads: 1, or 10 for the ten-directional bodhisattva (four faces, four smaller faces above turned 45
//   degrees, two stacked on top). hair: 'curls' (snail-shell curls) or 'crown' (a jewelled crown band).
// - Every texture (hair curls, robe folds, the face, lichen) is keyed to the figure's own coordinates and
//   falls back to plain shading when it is smaller than about two cells (no letter soup, no screen-keyed
//   patterns). The face draws closed eyes, brows, nose and mouth only when the head is large enough.
// - Faces are flat; tessellation is chosen so a figure 60 rows tall reads as smooth carving. Face counts:
//   lotus pose about 1,400, pendant pose about 1,750, ten heads about 2,900; `detail` (default 1) scales the
//   points round every part and the rings pole to pole, and below 0.6 drops fingers and toes: use 0.3 for
//   attendants a few rows tall (about 450 faces). Mesh cost is per face plus per covered cell, so keep small
//   figures coarse.
// - Used by china-mount-emei (ten-headed gilt Samantabhadra), china-leshan-buddha (pendant sandstone Maitreya)
//   and china-tian-tan-buddha (bronze lotus Buddha with abhaya, devas with 'offer').
import { GL, RAMP, Ramp, lineGlyph } from './canvas.js';
import { Frag, Material, Mesh, mat } from './mesh.js';
import { TAU, clamp01, fract, ihash } from './core.js';

/** Surface look of a figure: base albedo, glyph family, glint, the hair darkening, lichen and stain shares. */
export interface BuddhaStyle {
  albedo: number[]; ramp: Ramp; gloss?: number; emit?: number[];
  /** Hair colour multiplier (1 = like the body). */
  hair?: number[];
  /** Green growth patches 0..1 (carved cliff figures), rain stains 0..1 (dark vertical streaks). */
  moss?: number; stain?: number;
  /** Robe colour multiplier (painted robes), default 1. */
  robe?: number[];
  wash?: number;
}
export const BUDDHA_STYLES = {
  sandstone: { albedo: [0.62, 0.34, 0.24], ramp: RAMP.stone, gloss: 0, hair: [0.55, 0.5, 0.5], moss: 0.35, stain: 0.4, wash: 0.16 } as BuddhaStyle,
  bronze: { albedo: [0.42, 0.37, 0.27], ramp: RAMP.metal, gloss: 0.55, hair: [0.85, 0.85, 0.9], wash: 0.14 } as BuddhaStyle,
  gold: { albedo: [1.0, 0.7, 0.26], ramp: RAMP.metal, gloss: 0.8, hair: [0.55, 0.62, 0.9], wash: 0.2 } as BuddhaStyle,
  stone: { albedo: [0.55, 0.53, 0.5], ramp: RAMP.stone, gloss: 0, hair: [0.6, 0.6, 0.62], moss: 0.15, stain: 0.2, wash: 0.14 } as BuddhaStyle,
};

export interface BuddhaSpec {
  x: number; y: number; z: number; yaw?: number;
  H: number;
  pose?: 'lotus' | 'pendant';
  mudra?: 'knees' | 'dhyana' | 'abhaya' | 'ruyi' | 'offer';
  heads?: 1 | 10;
  hair?: 'curls' | 'crown';
  style?: BuddhaStyle;
  /** Shoulder half-width as a share of H (default 0.17 pendant, 0.24 lotus). */
  shoulder?: number;
  /** Tessellation multiplier (1 = default). */
  detail?: number;
  /**
   * Robe folds: strength 0..1 of the U-folds on the chest (default 1) and whether the legs carry vertical pleats
   * (default true). A colossus seen whole reads better with soft folds and no pleats (regular lines turn into a
   * building's grid at that scale).
   */
  folds?: number; pleats?: boolean;
  /** Head size multiplier (default 1; colossi seen from below read better with 1.1-1.2). */
  head?: number;
}

/** World anchors of a built figure (metres). */
export interface BuddhaAnchors { top: number[]; head: number[]; chest: number[]; lap: number[]; knees: number[]; faceR: number }

type Xf = (x: number, y: number, z: number) => number[];

// ---- general organic primitives (usable for any carved figure, animal or statue) -----------------------------

/** An ellipsoid of quads in a local frame `T` (centre, radii); nu around, nv pole to pole. */
export function ellipsoid(mesh: Mesh, T: Xf, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, nu: number, nv: number, m: Material) {
  const P = (i: number, j: number) => {
    const th = (Math.PI * j) / nv - Math.PI / 2, ph = (TAU * i) / nu;
    return T(cx + rx * Math.cos(th) * Math.sin(ph), cy + ry * Math.sin(th), cz + rz * Math.cos(th) * Math.cos(ph));
  };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
    if (j === 0) mesh.quad(a, d, c, null, m);
    else if (j === nv - 1) mesh.quad(b, a, c, null, m);
    else mesh.quad(b, a, d, c, m);
  }
}

/**
 * A lofted body along y: rings [y, rx, rz, cz, cx?] of superellipse sections (power `p`: 2 = ellipse, lower =
 * rounder box), `nu` points around; optional caps. Good for torsos, robes, laps, pedestals, trunks.
 */
export function loft(mesh: Mesh, T: Xf, rings: number[][], nu: number, m: Material, p = 2, capTop: Material | null = null, capBottom: Material | null = null) {
  const e = 2 / p;
  const sp = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), e);
  const R = (ring: number[], k: number) => {
    const a = (TAU * k) / nu;
    return T((ring[4] ?? 0) + ring[1] * sp(Math.sin(a)), ring[0], ring[3] + ring[2] * sp(Math.cos(a)));
  };
  for (let l = 0; l + 1 < rings.length; l++) for (let k = 0; k < nu; k++) {
    const a = R(rings[l], k), b = R(rings[l], k + 1), C = R(rings[l + 1], k + 1), D = R(rings[l + 1], k);
    mesh.quad(b, a, D, C, m);
  }
  if (capTop) { const r = rings[rings.length - 1]; const c = T(r[4] ?? 0, r[0], r[3]); for (let k = 0; k < nu; k++) mesh.quad(c, R(r, k + 1), R(r, k), null, capTop); }
  if (capBottom) { const r = rings[0]; const c = T(r[4] ?? 0, r[0], r[3]); for (let k = 0; k < nu; k++) mesh.quad(c, R(r, k), R(r, k + 1), null, capBottom); }
}

/** A limb (tapered tube) between two local points, with round joints at both ends. */
export function limb(mesh: Mesh, T: Xf, a: number[], b: number[], ra: number, rb: number, seg: number, m: Material, joints = true) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  const ax = dx / l, ay = dy / l, az = dz / l;
  const hx = Math.abs(ay) < 0.9 ? 0 : 1, hy = Math.abs(ay) < 0.9 ? 1 : 0;
  let px = hy * az, py = -hx * az, pz = hx * ay - hy * ax;
  const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
  const qx = ay * pz - az * py, qy = az * px - ax * pz, qz = ax * py - ay * px;
  const o = (r: number, t: number, p: number[]) => T(p[0] + (px * Math.cos(t) + qx * Math.sin(t)) * r, p[1] + (py * Math.cos(t) + qy * Math.sin(t)) * r, p[2] + (pz * Math.cos(t) + qz * Math.sin(t)) * r);
  for (let i = 0; i < seg; i++) {
    const t0 = (TAU * i) / seg, t1 = (TAU * (i + 1)) / seg;
    mesh.quad(o(ra, t0, a), o(ra, t1, a), o(rb, t1, b), o(rb, t0, b), m);
  }
  if (joints) {
    // joints are mostly hidden inside the next part: keep them coarse
    const js = Math.max(6, seg - 2);
    ellipsoid(mesh, T, a[0], a[1], a[2], ra, ra, ra, js, 4, m);
    ellipsoid(mesh, T, b[0], b[1], b[2], rb, rb, rb, js, 4, m);
  }
}

/** Local-to-world transform: scale s, yaw (front -z before yaw), origin. */
export function frame(x: number, y: number, z: number, yaw: number, s = 1): Xf {
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  return (lx, ly, lz) => [x + (lx * c + lz * sn) * s, y + ly * s, z + (-lx * sn + lz * c) * s];
}

/**
 * A lotus throne: a drum with two rings of upturned pointed petals (outer row leans out), centred at x, z from
 * y0 up to y0 + h, radius r. `petals` per ring.
 */
export function lotusThrone(mesh: Mesh, x: number, y0: number, z: number, r: number, h: number, petals: number, style: BuddhaStyle) {
  const body = mat(style.albedo, style.ramp, { gloss: style.gloss, wash: style.wash ?? 0.14, emit: style.emit });
  const petalM = mat(style.albedo, style.ramp, {
    gloss: style.gloss, wash: style.wash ?? 0.14, emit: style.emit, twoSided: true,
    // the petal's midrib and rim as line glyphs when they resolve
    shade: (f) => { if (f.cpm * r * 0.15 > 1.5 && Math.abs(fract(f.u / (TAU * r / petals) + 0.5) - 0.5) < 0.08) f.glyph = f.vGlyph; },
  });
  const T = frame(x, y0, z, 0);
  loft(mesh, T, [[0, r * 0.82, r * 0.82, 0], [h * 0.25, r * 0.78, r * 0.78, 0], [h * 0.9, r * 0.9, r * 0.9, 0]], 24, body, 2, body);
  for (let row = 0; row < 2; row++) {
    const yb = h * (row ? 0.42 : 0.12), yt = h * (row ? 1.08 : 0.72), rb = r * (row ? 0.86 : 0.8), rt = r * (row ? 1.02 : 1.1);
    for (let k = 0; k < petals; k++) {
      const a = (TAU * (k + row * 0.5)) / petals, w = (Math.PI / petals) * 1.05;
      const p = (aa: number, rr: number, yy: number) => T(Math.sin(aa) * rr, yy, Math.cos(aa) * rr);
      // a kite: left base, right base, tip, and a mid point bulging out
      mesh.quad(p(a + w, rb, yb), p(a - w, rb, yb), p(a - w * 0.6, (rb + rt) / 2 + r * 0.04, (yb + yt) / 2), p(a, rt, yt), petalM);
      mesh.quad(p(a + w, rb, yb), p(a, rt, yt), p(a + w * 0.6, (rb + rt) / 2 + r * 0.04, (yb + yt) / 2), null, petalM);
    }
  }
}

// ---- the figure ------------------------------------------------------------------------------------------------

/**
 * Build a seated Buddha (or a bodhisattva with `heads: 10` and `hair: 'crown'`) into `mesh`. Returns world
 * anchors. See the file header for the conventions.
 */
export function seatedBuddha(mesh: Mesh, o: BuddhaSpec): BuddhaAnchors {
  const H = o.H, yaw = o.yaw ?? 0, pose = o.pose ?? 'lotus', mudra = o.mudra ?? (pose === 'pendant' ? 'knees' : 'dhyana');
  const st = o.style ?? BUDDHA_STYLES.stone;
  const dk = o.detail ?? 1;
  const n = (k: number) => Math.max(6, Math.round(k * dk));
  const T = frame(o.x, o.y, o.z, yaw, H);
  // small figures (detail < 1) also get fewer rings pole to pole and fewer points round the small parts
  const ell = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, nu: number, nv: number, m: Material) =>
    ellipsoid(mesh, T, cx, cy, cz, rx, ry, rz, Math.max(5, Math.round(nu * Math.min(1, dk + 0.2))), Math.max(4, Math.round(nv * Math.min(1, dk + 0.1))), m);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  // world -> local (units of H)
  const loc = (f: Frag, out: number[]) => {
    const dx = (f.x - o.x) / H, dz = (f.z - o.z) / H;
    out[0] = dx * cy - dz * sy; out[1] = (f.y - o.y) / H; out[2] = dx * sy + dz * cy;
  };
  const L3 = [0, 0, 0];
  const hairK = st.hair ?? [1, 1, 1], robeK = st.robe ?? [1, 1, 1];
  const moss = st.moss ?? 0, stain = st.stain ?? 0;
  const foldK = o.folds ?? 1, pleats = o.pleats ?? true;
  // surface ageing shared by every part: lichen patches and rain stains keyed to the figure (not the screen)
  const age = (f: Frag) => {
    if (!moss && !stain) return;
    const lx = L3[0], ly = L3[1];
    if (stain) {
      const col = Math.floor(lx * 60);
      const s = ihash(col, 7, 3);
      if (s < stain * 0.5) { const k = 0.72 + 0.2 * fract(ly * 9 + s * 5); f.oR *= k; f.oG *= k; f.oB *= k; }
    }
    if (moss) {
      const m = ihash(Math.floor(lx * 18 + 50), Math.floor(ly * 14), 11);
      if (m < moss * 0.45 && f.ny > -0.2) {
        f.oR = f.oR * 0.55; f.oG = Math.min(1, f.oG * 0.8 + f.lum * 0.22); f.oB *= 0.6;
        if (f.cpm * H * 0.05 > 1.5) f.glyph = m < moss * 0.2 ? GL.dquote : GL.semi;
      }
    }
  };
  const base = { gloss: st.gloss, wash: st.wash ?? 0.14, emit: st.emit };
  const al = st.albedo;
  // skin: hands, feet, neck
  const skin = mat(al, st.ramp, { ...base, shade: (f) => { loc(f, L3); age(f); } });
  // robe: U-shaped fold lines across the chest and arms, vertical pleats on the legs and lap
  const robe = mat([al[0] * robeK[0], al[1] * robeK[1], al[2] * robeK[2]], st.ramp, {
    ...base,
    shade: (f) => {
      loc(f, L3);
      const lx = L3[0], ly = L3[1];
      const sp = 0.035; // fold spacing (share of H)
      if (sp * H * f.cpm >= 1.7) {
        const lowerBody = ly < (pose === 'pendant' ? 0.36 : 0.17);
        if (!lowerBody) {
          // folds hang in U-curves from the left shoulder towards the right hip (a robe over one shoulder)
          const q = (ly - 2.2 * (lx - 0.05) * (lx - 0.05) + 0.25 * lx) / sp;
          if (fract(q) < 0.2 && (foldK >= 1 || (Math.floor(q) & 1) === 0)) {
            // the fold's letter alternates slowly per texel (a long horizontal fold under a steady camera held one
            // letter for 16 s); 10 changes per loop, even, so the loop closes
            const alt = (Math.floor((f.tt * 10) / f.L + ihash(Math.floor(lx * 80), Math.floor(ly * 60), 5) * 10) & 1) === 1;
            f.glyph = Math.abs(lx - 0.05) < 0.035 ? (alt ? GL.dash : GL.under) : lx < 0.05 ? (alt ? GL.back : GL.colon) : alt ? GL.slash : GL.colon;
            const k = 1 - 0.22 * foldK; f.oR *= k; f.oG *= k; f.oB *= k;
          }
        } else if (pleats) {
          const q = (lx + 0.3 * Math.abs(L3[2])) / (sp * 0.9);
          if (fract(q) < 0.18) { f.glyph = f.vGlyph; f.oR *= 0.8; f.oG *= 0.8; f.oB *= 0.8; }
        }
      }
      age(f);
    },
  });
  // the head: hair (curls or crown) above the hairline, the face on the front
  const headMat = (hx: number, hy: number, hz: number, hyaw: number, r: number) => {
    const hc = Math.cos(hyaw), hs = Math.sin(hyaw);
    return mat(al, st.ramp, {
      ...base,
      shade: (f) => {
        loc(f, L3);
        // head-local, units of the head radius: x right (viewer's), y up, z towards the back
        const dx = L3[0] - hx, dz = L3[2] - hz;
        const x = (dx * hc - dz * hs) / r, y = (L3[1] - hy) / r, z = (dx * hs + dz * hc) / r;
        const big = r * H * f.cpm; // head radius in columns
        const hairline = 0.5 - 0.25 * x * x;
        if (y > hairline || z > 0.25) {
          f.oR *= hairK[0]; f.oG *= hairK[1]; f.oB *= hairK[2];
          if (o.hair === 'crown') {
            if (y > hairline && y < hairline + 0.35 && big > 3) {
              const a = Math.atan2(x, -z);
              f.glyph = fract(a * 2.2) < 0.3 ? GL.caret : fract(a * 2.2) < 0.55 ? GL.star : GL.eq;
              f.oR = Math.min(1, f.oR * 1.25); f.oG = Math.min(1, f.oG * 1.2); f.oB = Math.min(1, f.oB * 1.1);
            }
          } else {
            const cs = 0.17; // curl spacing in head radii
            if (cs * big >= 1.5) {
              const a = Math.atan2(x, -z), u = Math.floor(a / (cs * 1.1)), v = Math.floor(y / cs);
              const ph = fract(a / (cs * 1.1)), pv = fract(y / cs);
              f.glyph = (u + v) & 1 ? (pv < 0.5 ? GL.o : GL.at) : ph < 0.5 ? GL.at : GL.o;
              const k = 0.75 + 0.35 * ihash(u, v, 5);
              f.oR *= k; f.oG *= k; f.oB *= k;
            } else if (ihash(Math.floor(L3[0] * H * f.cpm), Math.floor(L3[1] * H * f.cpm * 1.5), 2) < 0.5) f.glyph = GL.o;
          }
          age(f);
          return;
        }
        // the face: only where it faces the viewer side of the head and is big enough to draw features
        if (z < -0.45 && big > 3.2) {
          const ax = Math.abs(x);
          if (ax < 0.07 && Math.abs(y - 0.24) < 0.05 && big > 6) dark(f, GL.dot, 1.25); // urna
          else if (ax > 0.1 && ax < 0.62 && Math.abs(y - (0.2 - 0.25 * (ax - 0.35) * (ax - 0.35) * 4)) < 0.06) dark(f, x < 0 ? (ax < 0.35 ? GL.under : GL.back) : ax < 0.35 ? GL.under : GL.slash, 0.62); // brows
          else if (ax > 0.14 && ax < 0.52 && Math.abs(y - 0.03) < 0.065) dark(f, ax < 0.22 || ax > 0.46 ? GL.tilde : GL.dash, 0.38); // closed, downcast eyes
          else if (ax < 0.08 && y < 0.0 && y > -0.26) { f.glyph = GL.pipe; f.oR = Math.min(1, f.oR * 1.15); f.oG = Math.min(1, f.oG * 1.15); f.oB = Math.min(1, f.oB * 1.12); } // nose bridge
          else if (ax < 0.16 && Math.abs(y + 0.3) < 0.05) dark(f, GL.caret, 0.6); // nostrils
          else if (ax < 0.24 && Math.abs(y + 0.47 - 0.25 * ax * ax) < 0.055) dark(f, ax > 0.17 ? GL.tilde : GL.dash, 0.45); // mouth, faint smile
          else if (y < -0.62 && ax < 0.3) dark(f, GL.under, 0.85); // chin
        }
        age(f);
      },
    });
  };
  function dark(f: Frag, g: number, k: number) {
    // face lines swap between two equivalent letters 10 times a loop, staggered (a face under a steady camera
    // otherwise holds one letter per cell for most of the loop: burn-in)
    if ((Math.floor((f.tt * 10) / f.L + ihash(Math.floor(f.u * 3), Math.floor(f.v * 3), 9) * 10) & 1) === 1) g = g === GL.under ? GL.dash : g === GL.dash ? GL.tilde : g === GL.tilde ? GL.dash : g;
    f.glyph = g; f.oR *= k; f.oG *= k; f.oB *= k;
  }

  const top = [0, 0, 0], head = [0, 0, 0], chest = [0, 0, 0], lap = [0, 0, 0], knees = [0, 0, 0];
  let headR: number;
  if (pose === 'pendant') {
    const sh = o.shoulder ?? 0.17;
    // seat and legs: thighs forward, shins down, feet on the ground; the robe hangs between the knees
    loft(mesh, T, [[0.3, sh * 0.95, 0.14, 0.02], [0.36, sh * 1.0, 0.15, 0.0]], n(16), robe, 1.4, robe);
    for (const sx of [-1, 1]) {
      limb(mesh, T, [sx * 0.1, 0.34, 0.0], [sx * 0.13, 0.355, -0.24], 0.105, 0.098, n(10), robe);
      limb(mesh, T, [sx * 0.133, 0.33, -0.255], [sx * 0.135, 0.07, -0.265], 0.088, 0.075, n(10), robe);
      ell(sx * 0.135, 0.03, -0.32, 0.075, 0.034, 0.11, n(10), 6, skin);
      // toes: a row of small bumps along the front of the foot
      if (dk >= 0.6) for (let k = 0; k < 5; k++) ell(sx * (0.135 + (k - 2) * 0.027 * -sx), 0.03, -0.42 + Math.abs(k - 2) * 0.008, 0.014, 0.016, 0.018, 6, 4, skin);
    }
    // the robe falling between the knees in a curtain of pleats
    mesh.quad(T(0.06, 0.08, -0.3), T(-0.06, 0.08, -0.3), T(-0.06, 0.34, -0.27), T(0.06, 0.34, -0.27), robe);
    mesh.quad(T(-0.06, 0.08, -0.3), T(0.06, 0.08, -0.3), T(0.06, 0.34, -0.27), T(-0.06, 0.34, -0.27), robe);
    // torso from the hips to the shoulders, then neck
    loft(mesh, T, [[0.33, sh * 0.86, 0.14, 0.03], [0.42, sh * 0.84, 0.135, 0.02], [0.52, sh * 0.9, 0.135, 0.015], [0.6, sh * 0.98, 0.13, 0.02], [0.655, sh * 0.96, 0.11, 0.025], [0.685, sh * 0.62, 0.085, 0.03], [0.7, 0.055, 0.055, 0.03]], n(20), robe, 1.7);
    loft(mesh, T, [[0.68, 0.05, 0.048, 0.03], [0.73, 0.047, 0.045, 0.025]], n(10), skin);
    headR = 0.09;
    const hy = 0.8;
    // arms: from the shoulders down to the knees, hands resting on them
    for (const sx of [-1, 1]) {
      limb(mesh, T, [sx * sh * 0.88, 0.62, 0.02], [sx * (sh + 0.025), 0.46, -0.02], 0.066, 0.058, n(10), robe);
      limb(mesh, T, [sx * (sh + 0.025), 0.46, -0.02], [sx * 0.15, 0.44, -0.2], 0.058, 0.046, n(10), robe);
      ell(sx * 0.145, 0.43, -0.25, 0.056, 0.028, 0.08, n(10), 6, skin);
      if (dk >= 0.6) for (let k = 0; k < 4; k++) ell(sx * (0.115 + k * 0.019), 0.415, -0.325, 0.01, 0.022, 0.013, 6, 4, skin);
    }
    head[0] = 0; head[1] = hy; head[2] = 0.015;
    knees[0] = 0; knees[1] = 0.36; knees[2] = -0.26;
    lap[0] = 0; lap[1] = 0.37; lap[2] = -0.12;
  } else {
    const sh = o.shoulder ?? 0.24;
    // the crossed legs: a broad lap with the knees standing out, a sole showing on each thigh
    loft(mesh, T, [[0, 0.37, 0.24, -0.1], [0.06, 0.4, 0.27, -0.11], [0.13, 0.36, 0.24, -0.09], [0.175, 0.26, 0.16, -0.03]], n(24), robe, 1.5, robe);
    for (const sx of [-1, 1]) {
      ell(sx * 0.27, 0.085, -0.2, 0.13, 0.085, 0.13, n(14), 8, robe);
      ell(sx * 0.13, 0.155, -0.24, 0.085, 0.03, 0.05, n(10), 6, skin);
    }
    loft(mesh, T, [[0.13, sh * 0.8, 0.15, 0.0], [0.26, sh * 0.78, 0.14, 0.01], [0.38, sh * 0.86, 0.135, 0.01], [0.47, sh * 0.97, 0.13, 0.015], [0.52, sh, 0.115, 0.02], [0.555, sh * 0.62, 0.085, 0.025], [0.57, 0.06, 0.06, 0.025]], n(22), robe, 1.7);
    loft(mesh, T, [[0.55, 0.062, 0.058, 0.025], [0.61, 0.058, 0.054, 0.02]], n(10), skin);
    headR = 0.09;
    const hy = 0.69;
    head[0] = 0; head[1] = hy; head[2] = 0.01;
    knees[0] = 0; knees[1] = 0.17; knees[2] = -0.28;
    lap[0] = 0; lap[1] = 0.18; lap[2] = -0.18;
    for (const sx of [-1, 1]) {
      const right = sx < 0; // the figure's right is the viewer's left (-x)
      const elbow = [sx * (sh + 0.04), 0.3, -0.03];
      limb(mesh, T, [sx * sh * 0.9, 0.49, 0.02], elbow, 0.06, 0.05, n(10), robe);
      if ((mudra === 'abhaya' && right) || (mudra === 'ruyi' && right)) {
        const hand = mudra === 'abhaya' ? [sx * (sh - 0.01), 0.47, -0.17] : [sx * 0.07, 0.42, -0.16];
        limb(mesh, T, elbow, hand, 0.05, 0.04, n(10), robe);
        if (mudra === 'abhaya') {
          // raised palm facing out, fingers up
          ell(hand[0], hand[1] + 0.06, hand[2] - 0.01, 0.045, 0.07, 0.022, n(10), 6, skin);
          if (dk >= 0.6) for (let k = 0; k < 4; k++) ell(hand[0] + (k - 1.5) * 0.02, hand[1] + 0.135, hand[2] - 0.01, 0.01, 0.03, 0.012, 6, 4, skin);
        } else {
          ell(hand[0], hand[1], hand[2] - 0.02, 0.04, 0.035, 0.035, n(8), 6, skin);
          // the ruyi: a staff across the chest with a cloud-shaped head at the shoulder
          limb(mesh, T, [hand[0] - 0.02, hand[1] - 0.12, -0.2], [hand[0] + 0.16, hand[1] + 0.12, -0.16], 0.012, 0.012, 6, skin, false);
          ell(hand[0] + 0.18, hand[1] + 0.15, -0.16, 0.05, 0.035, 0.02, n(10), 6, skin);
        }
      } else if (mudra === 'offer') {
        // both hands raised before the chest holding up an offering (devas, attendants)
        limb(mesh, T, elbow, [sx * 0.07, 0.46, -0.26], 0.05, 0.04, n(10), robe);
        ell(sx * 0.06, 0.47, -0.28, 0.04, 0.035, 0.04, n(8), 6, skin);
        if (sx > 0) ell(0, 0.53, -0.29, 0.07, 0.05, 0.06, n(10), 6, skin);
      } else if (mudra === 'knees') {
        limb(mesh, T, elbow, [sx * 0.3, 0.18, -0.27], 0.05, 0.04, n(10), robe);
        ell(sx * 0.3, 0.18, -0.3, 0.045, 0.025, 0.065, n(10), 6, skin);
      } else {
        // dhyana / the left hand of abhaya: open on the lap
        const hand = mudra === 'abhaya' ? [sx * 0.15, 0.185, -0.25] : [sx * 0.05, 0.19, -0.24];
        limb(mesh, T, elbow, hand, 0.05, 0.04, n(10), robe);
        ell(hand[0], hand[1], hand[2], 0.075, 0.022, 0.05, n(10), 6, skin);
      }
    }
  }
  // the head(s): the main head with long earlobes and the ushnisha
  const hx = head[0], hy = head[1], hz = head[2];
  headR *= o.head ?? 1;
  const rx = headR, ry = headR * 1.3, rz = headR * 1.12;
  if ((o.heads ?? 1) === 10) {
    // ten-directional: four full faces at the main tier, four smaller ones turned 45 degrees above, two on top
    const tiers: [number, number, number, number, number][] = [];
    for (let k = 0; k < 4; k++) tiers.push([(k * Math.PI) / 2, 0.45, 0, 1, 0]);
    for (let k = 0; k < 4; k++) tiers.push([(k * Math.PI) / 2 + Math.PI / 4, 0.4, 1.55, 0.68, 0]);
    tiers.push([0, 0.0, 2.65, 0.55, 0], [0, 0.0, 3.45, 0.45, 0]);
    for (const [a, off, up, sc] of tiers) {
      const r = rx * sc;
      const cxh = hx + Math.sin(a) * -off * rx, czh = hz + Math.cos(a) * -off * rx;
      const yh = hy + up * rx;
      ell(cxh, yh, czh, r, r * 1.3, r * 1.1, n(sc < 0.9 ? 10 : 14), sc < 0.9 ? 7 : 9, headMat(cxh, yh, czh, a, r));
      for (const sx of [-1, 1]) {
        const ex = cxh + (Math.cos(a) * sx * r * 1.02), ez = czh + (-Math.sin(a) * sx * r * 1.02);
        if (sc >= 0.9) ell(ex, yh - r * 0.35, ez, r * 0.16, r * 0.62, r * 0.2, 6, 5, skin);
      }
    }
    top[0] = hx; top[1] = hy + 3.45 * rx + 0.45 * rx * 1.6; top[2] = hz;
  } else {
    const hm = headMat(hx, hy, hz, 0, rx);
    ell(hx, hy, hz, rx, ry, rz, n(16), 10, hm);
    // ushnisha: the cranial bump, covered in curls like the rest of the hair
    ell(hx, hy + ry * 0.92, hz + rz * 0.05, rx * 0.62, ry * 0.42, rz * 0.6, n(12), 7, hm);
    for (const sx of [-1, 1]) {
      // long earlobes: from the temple down to the jaw line
      ell(hx + sx * rx * 1.02, hy - ry * 0.25, hz + rz * 0.12, rx * 0.17, ry * 0.62, rz * 0.24, 6, 6, skin);
    }
    top[0] = hx; top[1] = hy + ry * 1.32; top[2] = hz;
  }
  const W = (p: number[]) => T(p[0], p[1], p[2]);
  chest[0] = 0; chest[1] = (pose === 'pendant' ? 0.55 : 0.42); chest[2] = -0.12;
  return { top: W(top), head: W(head), chest: W(chest), lap: W(lap), knees: W(knees), faceR: headR * H };
}

export { clamp01, lineGlyph };
