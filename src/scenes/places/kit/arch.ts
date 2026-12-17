// Original scene for this project (not derived from any other work).
// Places kit: Chinese architecture on top of Mesh. Materials that read as their material (glazed tile with
// channels and round eave ends, vermilion plaster, lattice doors that glow at night, white marble with block
// joints, grey paving, grey brick, painted brackets), and builders with the proportions of the real thing:
// concave hip roofs with upturned corners (single or double eave), hip-and-gable roofs, pyramid and round
// roofs, halls with column rows, Xumizuo terraces with balustrades and stairs, walls with coping or
// crenellations, gates with arched openings, pagoda tiers, arched bridges, pavilions.
// Units are metres; x is along the front of a building, z its depth (front faces -z before yaw), y up.
import { GL, RAMP } from './canvas.js';
import { Frag, Material, Mesh, cylinder, mat, windowGrid } from './mesh.js';
import { ihash } from './core.js';
const TAU2 = Math.PI * 2;

const fr = (x: number) => x - Math.floor(x);
/** True when a pattern of period p metres is large enough on screen to draw (else use the plain ramp). */
const res = (f: Frag, p: number, k = 2) => p * f.cpm >= k;
/** Object-anchored cell coordinates (the face's u, v measured in cells at this depth): use these, never f.c / f.r,
 * to key far-distance patterns, so they move with the object instead of staying put on the screen (burn-in). */
const ucell = (f: Frag) => Math.floor(f.u * f.cpm);
const vcell = (f: Frag) => Math.floor(f.v * f.cpm * 1.5);

// ---- materials ---------------------------------------------------------------------------------------------
export const TILE_COLORS = {
  yellow: [0.95, 0.66, 0.16], green: [0.2, 0.55, 0.32], blue: [0.16, 0.34, 0.72], grey: [0.34, 0.35, 0.37], black: [0.16, 0.17, 0.2],
};

/** Glazed roof tile: channels running down the slope (v), round tile ends on the eave row, a glaze glint. */
export function glazedTile(color: number[], pitch = 0.5): Material {
  return mat(color, RAMP.tile, {
    gloss: 0.5, wash: 0.16,
    shade: (f) => {
      const a = fr(f.u / pitch);
      if (!res(f, pitch, 1.6)) { // far: channels merge into a slope hatch
        if (ihash(ucell(f), vcell(f), 5) < 0.4) f.glyph = f.vGlyph;
        return;
      }
      if (f.v < 0.45) { // eave row: round tile ends
        f.glyph = a < 0.5 ? GL.o : GL.dash;
        f.oR *= 1.1; f.oG *= 1.1; f.oB *= 1.1;
      } else if (a < 0.36) {
        f.glyph = f.vGlyph; // the raised channel catches light
        f.oR = Math.min(1, f.oR * 1.18); f.oG = Math.min(1, f.oG * 1.18); f.oB = Math.min(1, f.oB * 1.18);
      } else if (fr(f.v / 1.6) < 0.1) f.glyph = f.uGlyph;
    },
  });
}
/** Ridge tiles (main and hip ridges, chiwen): a glazed band with a rhythm of tile joints along it. */
export function ridgeTile(color: number[]): Material {
  return mat(color, RAMP.tile, { gloss: 0.4, wash: 0.16, shade: (f) => { const a = fr(f.u / 0.9); f.glyph = a < 0.3 ? GL.o : a < 0.6 ? GL.eq : f.uGlyph; } });
}
/** Vermilion plaster walls. */
export const vermilion = (k = 1): Material => mat([0.62 * k, 0.1 * k, 0.07 * k], RAMP.plaster, {
  wash: 0.2,
  // painted wall panels between posts: a seam every 3.2 m (or a seam column at the cell scale when far)
  shade: (f) => { if (res(f, 3.2, 3) ? fr(f.u / 3.2) < 0.08 : (ucell(f) % 5) === 0) f.glyph = f.vGlyph; },
});
/** Vermilion columns: vertical grain glyphs. */
export const columnRed = (): Material => mat([0.66, 0.12, 0.08], RAMP.timber, { wash: 0.18, shade: (f) => { if (fr(f.u / 0.6) < 0.3) f.glyph = f.vGlyph; } });
/** Lattice doors and windows: a grid of bars; warm light glows through at night. */
export function lattice(albedo = [0.55, 0.12, 0.08], glow = [1.0, 0.62, 0.28], cell = 0.32): Material {
  return mat(albedo, RAMP.timber, {
    wash: 0.15,
    shade: (f) => {
      const on = f.lights * (0.75 + 0.25 * Math.sin((f.tt * 10 * TAU2) / f.L + f.u * 0.3));
      if (!res(f, cell, 1.5)) {
        // too fine to draw bar by bar: a vertical-line texture with a soft glow at night
        f.glyph = (ucell(f) & 1) === 0 ? f.vGlyph : on > 0.3 ? GL.colon : GL.dot;
        if (on > 0.2) { const k = on * 0.45; f.oR = Math.min(1, f.oR + glow[0] * k); f.oG = Math.min(1, f.oG + glow[1] * k); f.oB = Math.min(1, f.oB + glow[2] * k); f.wash = 0.4; }
        return;
      }
      const a = fr(f.u / cell), b = fr(f.v / cell);
      const bar = a < 0.25 || b < 0.25;
      if (bar) { f.glyph = a < 0.25 && b < 0.25 ? GL.plus : a < 0.25 ? f.vGlyph : f.uGlyph; }
      else if (on > 0.2) {
        const k = on * (0.7 + 0.3 * Math.sin((f.tt * 20 * TAU2) / f.L + f.u));
        f.glyph = GL.hash; f.oR = Math.min(1, f.oR + glow[0] * k); f.oG = Math.min(1, f.oG + glow[1] * k); f.oB = Math.min(1, f.oB + glow[2] * k); f.wash = 0.45;
      } else f.glyph = GL.colon;
    },
  });
}
/** White marble: smooth with block joints (courses every `course` m, blocks every `block` m). */
export function marble(course = 0.6, block = 1.4, albedo = [0.86, 0.85, 0.8]): Material {
  return mat(albedo, RAMP.marble, {
    wash: 0.18, dither: 1.5, // stone grain: neighbouring letters mix, so moving faces never hold one letter
    shade: (f) => {
      const cv = fr(f.v / course);
      const row = Math.floor(f.v / course);
      const bu = fr(f.u / block + (row & 1) * 0.5);
      if (res(f, course, 1.2) && cv < 0.12) f.glyph = f.uGlyph === GL.pipe ? GL.pipe : GL.under;
      else if (res(f, block, 2.5) && bu < 0.06) f.glyph = f.vGlyph;
    },
  });
}
/** Balustrade rail and posts: marble with a vertical rhythm. */
export const balustrade = (albedo = [0.9, 0.88, 0.82]): Material => mat(albedo, RAMP.marble, { wash: 0.15, twoSided: true, emit: [0.04, 0.04, 0.04], shade: (f) => { if (!res(f, 1.3, 1.5)) { const uc = ucell(f); f.glyph = ((uc + Math.floor((f.tt * 12) / f.L + ihash(uc, vcell(f), 3))) & 1) ? GL.pipe : GL.colon; return; } const a = fr(f.u / 1.3); f.glyph = a < 0.18 ? GL.pipe : f.v > 0.85 ? (fr(f.u / 0.7) < 0.5 ? GL.eq : GL.dash) : a < 0.6 ? GL.colon : GL.dot; } });
/** Stone paving in a diagonal herringbone of grey bricks (palace courtyards). */
export function paving(albedo = [0.42, 0.4, 0.37], size = 1.1): Material {
  return mat(albedo, RAMP.stone, {
    wash: 0.1, dither: 0.4,
    shade: (f) => {
      const a = fr((f.u + f.v) / size), b = fr((f.u - f.v) / size);
      if (!res(f, size, 3)) { const uc = ucell(f), vc = vcell(f); const st = Math.floor((f.tt * 40) / f.L + ihash(uc, vc, 2)) % 40; f.glyph = ihash(uc, vc, 9 + st) < 0.5 ? GL.dot : f.lum > 0.3 ? GL.comma : 0; return; }
      if (a < 0.08) f.glyph = GL.slash;
      else if (b < 0.08) f.glyph = GL.back;
      else if (f.lum < 0.25) f.glyph = ihash(Math.floor(f.u), Math.floor(f.v)) < 0.5 ? GL.dot : GL.comma;
    },
  });
}
/** Grey brick in running bond. */
export function greyBrick(albedo = [0.38, 0.38, 0.37], course = 0.12 * 4): Material {
  return mat(albedo, RAMP.brick, {
    wash: 0.12,
    shade: (f) => {
      const row = Math.floor(f.v / course), cvv = fr(f.v / course), bu = fr(f.u / (course * 2.2) + (row & 1) * 0.5);
      if (!res(f, course, 1.2)) return;
      if (cvv < 0.18) f.glyph = GL.under; else if (bu < 0.1) f.glyph = GL.pipe;
    },
  });
}
/** Painted bracket sets (dougong) under the eaves: blue-green with gold, a dense rhythm. */
export function brackets(a = [0.12, 0.42, 0.38], b = [0.2, 0.3, 0.62]): Material {
  return mat(a, RAMP.metal, {
    wash: 0.12,
    shade: (f) => {
      const k = Math.floor(f.u / 0.9), q = fr(f.u / 0.9);
      if (!res(f, 0.9, 1.5)) { const uc = ucell(f); f.glyph = (uc & 1) ? GL.hash : GL.pipe; if ((uc & 3) < 2) { f.oR *= b[0] / Math.max(0.05, a[0]); f.oG *= b[1] / Math.max(0.05, a[1]); f.oB *= b[2] / Math.max(0.05, a[2]); } return; }
      if ((k & 1) === 1) { f.oR = f.oR / Math.max(0.05, a[0]) * b[0]; f.oG = f.oG / Math.max(0.05, a[1]) * b[1]; f.oB = f.oB / Math.max(0.05, a[2]) * b[2]; }
      f.glyph = q < 0.2 ? GL.pipe : f.v > 0.6 ? GL.T : q > 0.6 ? GL.Y : GL.hash;
    },
  });
}
/** Timber (stained), vertical grain. */
export const timber = (albedo = [0.36, 0.2, 0.11]): Material => mat(albedo, RAMP.timber, { wash: 0.1, shade: (f) => { if (fr(f.u / 0.35) < 0.25) f.glyph = f.vGlyph; } });
/** Whitewashed wall (Huizhou, Suzhou): soft and pale with the odd stain. */
export const whitewash = (albedo = [0.82, 0.82, 0.78]): Material => mat(albedo, RAMP.plaster, { wash: 0.2, dither: 0.5 });
/** Concrete or stone cladding of modern towers. */
export const concrete = (albedo = [0.45, 0.46, 0.48]): Material => mat(albedo, RAMP.stone, { wash: 0.1 });
/** Brushed metal (spires, cladding fins): sharp glints. */
export const metal = (albedo = [0.6, 0.62, 0.66]): Material => mat(albedo, RAMP.metal, { gloss: 0.9, wash: 0.1 });
/**
 * Glass curtain wall: floors every `floor` m, mullions every `bay` m; dark glass reflecting the sky with lit
 * offices at night (share `on`).
 */
export function curtainWall(albedo = [0.18, 0.24, 0.32], floor = 4.2, bay = 3, on = 0.45, lightCol = [0.95, 0.88, 0.7]): Material {
  return mat(albedo, RAMP.glass, {
    gloss: 0.8, wash: 0.1,
    shade: (f) => {
      if (windowGrid(f, bay, floor, on, lightCol, 0.2)) return;
      if (!res(f, floor, 1.4)) { if (ihash(ucell(f), vcell(f), 4) < 0.35) f.glyph = f.vGlyph; return; }
      const a = fr(f.u / bay), b = fr(f.v / floor);
      if (b < 0.12) f.glyph = f.uGlyph; else if (a < 0.1) f.glyph = f.vGlyph; else if (f.lum < 0.3) f.glyph = GL.colon;
    },
  });
}
/** Lit window helper for traditional houses: re-export. */
export { windowGrid };

// ---- roofs ---------------------------------------------------------------------------------------------------
export interface RoofSpec {
  cx: number; cz: number; yaw?: number;
  /** Eave rectangle (m) and the eave height at the middle of the eave. */
  w: number; d: number; eaveY: number;
  /** Ridge height and ridge length (along x). */
  ridgeY: number; ridge: number;
  /** Concavity: 1 straight, 1.4..2 the Chinese sweep (flat eaves, steep near the ridge). */
  sweep?: number;
  /** How much the corners lift (m) and how far in from the corner the lift starts (share of the side). */
  upturn?: number;
  tile: Material;
  /** Ridge material (ridge tiles) and the size of the ridge-end ornaments (m, 0 = none). */
  ridgeMat?: Material; chiwen?: number;
  /** Little beasts on each hip near the eave (count). */
  beasts?: number;
  /** Strips across and up each slope (tessellation). */
  nu?: number; nv?: number;
}

const rot = (cx: number, cz: number, yaw: number) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (x: number, y: number, z: number) => [cx + x * c + z * s, y, cz - x * s + z * c];
};

/**
 * A hip roof (wudian: four slopes, a level ridge) with concave slopes and upturned corners. Hip-and-gable
 * (xieshan) with `gable` 0.3..0.6: the side slopes stop at that share of the height and a vertical gable rises
 * to the ridge. Pyramid roofs: ridge 0.
 */
export function hipRoof(mesh: Mesh, o: RoofSpec, gable = 0) {
  const P = rot(o.cx, o.cz, o.yaw ?? 0);
  const W = o.w / 2, D = o.d / 2, H = o.ridgeY - o.eaveY;
  const Rl = Math.max(0, Math.min(o.ridge, o.w - 0.01)) / 2;
  const sweep = o.sweep ?? 1.6, up = o.upturn ?? 0.08 * o.d;
  const nu = o.nu ?? 8, nv = o.nv ?? 6;
  const qg = gable > 0 ? gable : 1;
  const Rg = gable > 0 ? Math.max(0.5, W - D * qg) : Rl; // half-length of the ridge
  const curve = (q: number) => Math.pow(q, sweep);
  // eave lift towards the corners: a = 0..1 along the eave
  const lift = (a: number, q: number) => up * Math.pow(Math.abs(2 * a - 1), 5) * (1 - q) * (1 - q);
  // half-width of the front slope at height share q: follows the hip, then (hip-and-gable) the gable line
  const half = (q: number) => (gable > 0 ? W - D * Math.min(q, qg) : W - (W - Rl) * q);
  // the row boundaries in q, with the gable line as one of them
  const qs: number[] = [];
  for (let j = 0; j <= nv; j++) qs.push(j / nv);
  if (gable > 0 && !qs.some((q) => Math.abs(q - qg) < 1e-3)) { qs.push(qg); qs.sort((x, y) => x - y); }
  const slopeLen = Math.hypot(D, H);
  for (const side of [-1, 1]) {
    const pt = (a: number, q: number) => {
      const h = half(q);
      const x = (-h + 2 * h * a) * -side; // walk the eave left to right as seen from outside
      return P(x, o.eaveY + H * curve(q) + lift(a, q), side * D * (1 - q));
    };
    const ua = (a: number, q: number) => (-1 + 2 * a) * half(q) + W;
    for (let j = 0; j + 1 < qs.length; j++) for (let i = 0; i < nu; i++) {
      const a0 = i / nu, a1 = (i + 1) / nu, q0 = qs[j], q1 = qs[j + 1];
      const A = pt(a0, q0), B = pt(a1, q0), C = pt(a1, q1), Dd = pt(a0, q1);
      mesh.quad(A, B, C, null, o.tile, 0, [ua(a0, q0), q0 * slopeLen, ua(a1, q0), q0 * slopeLen, ua(a1, q1), q1 * slopeLen]);
      mesh.quad(A, C, Dd, null, o.tile, 0, [ua(a0, q0), q0 * slopeLen, ua(a1, q1), q1 * slopeLen, ua(a0, q1), q1 * slopeLen]);
    }
  }
  // side slopes: hips (to the ridge end) or, for hip-and-gable, up to the gable line
  const runX = (qq: number) => (gable > 0 ? W - D * qq : W - (W - Rl) * qq);
  const ns = Math.max(2, Math.round((nu * o.d) / o.w));
  const nvs = Math.max(2, Math.round(nv * qg));
  for (const side of [-1, 1]) {
    const pt = (a: number, q: number) => {
      const qq = q * qg, hz = D * (1 - qq);
      return P(side * runX(qq), o.eaveY + H * curve(qq) + lift(a, qq), (-hz + 2 * hz * a) * side);
    };
    const ua = (a: number, q: number) => (-1 + 2 * a) * D * (1 - q * qg) + D;
    const vq = (q: number) => q * qg * slopeLen;
    for (let j = 0; j < nvs; j++) for (let i = 0; i < ns; i++) {
      const a0 = i / ns, a1 = (i + 1) / ns, q0 = j / nvs, q1 = (j + 1) / nvs;
      const A = pt(a0, q0), B = pt(a1, q0), C = pt(a1, q1), Dd = pt(a0, q1);
      mesh.quad(A, B, C, null, o.tile, 0, [ua(a0, q0), vq(q0), ua(a1, q0), vq(q0), ua(a1, q1), vq(q1)]);
      mesh.quad(A, C, Dd, null, o.tile, 0, [ua(a0, q0), vq(q0), ua(a1, q1), vq(q1), ua(a0, q1), vq(q1)]);
    }
    if (gable > 0) {
      // vertical gable (plastered) from the gable line up to the ridge
      const yg = o.eaveY + H * curve(qg), hz = D * (1 - qg), xg = side * Rg;
      const g0 = P(xg, yg, -hz * side), g1 = P(xg, yg, hz * side), g2 = P(xg, o.ridgeY, 0);
      mesh.quad(g0, g1, g2, null, o.ridgeMat ?? o.tile);
    }
  }
  // ridge: a raised band along the top, ridge-end ornaments, hip ridges with beasts
  const rm = o.ridgeMat ?? o.tile;
  const rh = Math.max(0.5, o.d * 0.035);
  if (Rg > 0.2) {
    const a = P(-Rg, o.ridgeY - rh * 0.3, 0), b = P(Rg, o.ridgeY - rh * 0.3, 0), c = P(Rg, o.ridgeY + rh, 0), d = P(-Rg, o.ridgeY + rh, 0);
    mesh.quad(a, b, c, d, rm); mesh.quad(b, a, d, c, rm);
    const cw = o.chiwen ?? 0;
    if (cw > 0) for (const sx of [-1, 1]) {
      // chiwen: a tall ornament curling inwards at each ridge end, drawn as a plate facing both ways
      const x0 = sx * Rg;
      const p0 = P(x0 - sx * cw * 0.7, o.ridgeY, 0), p1 = P(x0, o.ridgeY, 0), p2 = P(x0 + sx * cw * 0.12, o.ridgeY + cw * 0.85, 0), p3 = P(x0 - sx * cw * 0.55, o.ridgeY + cw, 0);
      mesh.quad(p0, p1, p2, p3, rm); mesh.quad(p1, p0, p3, p2, rm);
    }
  }
  const nb = o.beasts ?? 0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const corner = (q: number) => {
      const qq = q * qg;
      return P(sx * runX(qq), o.eaveY + H * curve(qq) + lift(1, qq) + rh * 0.3, sz * D * (1 - qq));
    };
    for (let k = 0; k < 5; k++) {
      const a = corner(k / 5), b = corner((k + 1) / 5);
      const c = [b[0], b[1] + rh * 0.8, b[2]], d = [a[0], a[1] + rh * 0.8, a[2]];
      mesh.quad(a, b, c, d, rm); mesh.quad(b, a, d, c, rm);
    }
    for (let k = 0; k < nb; k++) {
      const p = corner(0.04 + (k / Math.max(1, nb)) * 0.3), sz2 = rh * 0.9;
      mesh.quad([p[0] - sz2 * 0.3, p[1], p[2]], [p[0] + sz2 * 0.3, p[1], p[2]], [p[0], p[1] + sz2 * 1.4, p[2]], null, rm);
      mesh.quad([p[0], p[1], p[2] - sz2 * 0.3], [p[0], p[1], p[2] + sz2 * 0.3], [p[0], p[1] + sz2 * 1.4, p[2]], null, rm);
    }
  }
}

/** A round conical roof (Temple of Heaven): eave radius, eave and apex heights, sweep, `seg` sectors. */
export function roundRoof(mesh: Mesh, cx: number, cz: number, r: number, eaveY: number, apexY: number, tile: Material, sweep = 1.5, seg = 24, nv = 6) {
  for (let i = 0; i < seg; i++) for (let j = 0; j < nv; j++) {
    const a0 = (2 * Math.PI * i) / seg, a1 = (2 * Math.PI * (i + 1)) / seg, q0 = j / nv, q1 = (j + 1) / nv;
    const P = (a: number, q: number) => [cx + Math.sin(a) * r * (1 - q), eaveY + (apexY - eaveY) * Math.pow(q, sweep), cz + Math.cos(a) * r * (1 - q)];
    const A = P(a1, q0), B = P(a0, q0), C = P(a0, q1), D = P(a1, q1);
    const U = (a: number, q: number) => a * r * (1 - q);
    mesh.quad(A, B, C, null, tile, 0, [U(a1, q0), q0 * r, U(a0, q0), q0 * r, U(a0, q1), q1 * r]);
    if (j < nv - 1) mesh.quad(A, C, D, null, tile, 0, [U(a1, q0), q0 * r, U(a0, q1), q1 * r, U(a1, q1), q1 * r]);
  }
}

/** A band of bracket sets (dougong) under an eave: a box ring from y0 to y1 around a w x d plan. */
export function bracketBand(mesh: Mesh, cx: number, cz: number, w: number, d: number, y0: number, y1: number, m: Material, yaw = 0) {
  mesh.box(cx, y0, cz, w, y1 - y0, d, m, yaw, null);
}

// ---- building bodies -----------------------------------------------------------------------------------
export interface HallSpec {
  cx: number; cz: number; y0: number; yaw?: number;
  bays: number; bayW: number; depth: number;
  /** Column height (floor to the bracket band). */
  colH: number;
  /** Roof: 'hip' (wudian), 'hipGable' (xieshan), 'pyramid'; eaves 1 or 2. */
  roof?: 'hip' | 'hipGable' | 'pyramid'; eaves?: 1 | 2;
  /** Roof height above the top of the brackets, eave overhang (m). */
  roofH?: number; overhang?: number;
  tile: Material; wall?: Material; column?: Material; door?: Material; bracket?: Material; ridgeMat?: Material;
  chiwen?: number; beasts?: number; sweep?: number; upturn?: number;
  /** Which bays (from the middle) are doors; the rest are lattice windows over a low wall. */
  doors?: number;
  /**
   * Depth of the front porch (m): how far the doors sit behind the column row. Default 0.8. Great halls have
   * a deep porch (2-3 m): the doors fall into shadow and the columns read as a colonnade, which is what tells a
   * hall from a gate tower on a solid base.
   */
  porch?: number;
}

/**
 * A timber hall: a row of columns on the front with lattice doors between them, walls on the other sides, a
 * band of brackets, then one or two eaves of the chosen roof. Proportions after the Yingzao Fashi: the roof is
 * about as tall as the columns, the eaves overhang by about a third of the column height. Returns the ridge height.
 */
export function hall(mesh: Mesh, o: HallSpec): number {
  const yaw = o.yaw ?? 0;
  const P = rot(o.cx, o.cz, yaw);
  const W = o.bays * o.bayW, D = o.depth;
  const colH = o.colH, y0 = o.y0;
  const wallM = o.wall ?? vermilion(), colM = o.column ?? columnRed(), doorM = o.door ?? lattice(), brM = o.bracket ?? brackets();
  const porchM = mat([0.08, 0.1, 0.12], RAMP.timber, { twoSided: true, wash: 0.04 });
  // body: recessed walls (front is lattice set back half a column), columns standing proud
  const inset = o.porch ?? 0.8;
  const zf = -D / 2 + inset;
  const doors = o.doors ?? o.bays;
  for (let b = 0; b < o.bays; b++) {
    const x0 = -W / 2 + b * o.bayW, x1 = x0 + o.bayW;
    const mid = Math.abs(b - (o.bays - 1) / 2) < doors / 2;
    mesh.quad(P(x0, y0, zf), P(x1, y0, zf), P(x1, y0 + colH, zf), P(x0, y0 + colH, zf), mid ? doorM : wallM);
    // the porch ceiling: a dark band under the eave between the columns and the doors
    if (inset > 1.2) mesh.quad(P(x0, y0 + colH, -D / 2), P(x1, y0 + colH, -D / 2), P(x1, y0 + colH, zf), P(x0, y0 + colH, zf), porchM);
    if (!mid) mesh.quad(P(x0, y0 + colH * 0.32, zf - 0.02), P(x1, y0 + colH * 0.32, zf - 0.02), P(x1, y0 + colH * 0.85, zf - 0.02), P(x0, y0 + colH * 0.85, zf - 0.02), doorM);
  }
  mesh.quad(P(W / 2, y0, zf), P(W / 2, y0, D / 2 - inset), P(W / 2, y0 + colH, D / 2 - inset), P(W / 2, y0 + colH, zf), wallM);
  mesh.quad(P(-W / 2, y0, D / 2 - inset), P(-W / 2, y0, zf), P(-W / 2, y0 + colH, zf), P(-W / 2, y0 + colH, D / 2 - inset), wallM);
  mesh.quad(P(W / 2, y0, D / 2 - inset), P(-W / 2, y0, D / 2 - inset), P(-W / 2, y0 + colH, D / 2 - inset), P(W / 2, y0 + colH, D / 2 - inset), wallM);
  // front columns (square-ish posts read better than thin cylinders at letter size)
  const cr = Math.max(0.35, o.bayW * 0.09);
  for (let b = 0; b <= o.bays; b++) {
    const x = -W / 2 + b * o.bayW;
    const c = P(x, y0, -D / 2 + cr);
    mesh.box(c[0], y0, c[2], cr * 2, colH, cr * 2, colM, yaw, null);
  }
  // bracket band and roof(s)
  const bh = colH * 0.18;
  const ov = o.overhang ?? colH * 0.38;
  const roofH = o.roofH ?? colH * 0.95;
  const kind = o.roof ?? 'hip';
  const gable = kind === 'hipGable' ? 0.45 : 0;
  bracketBand(mesh, o.cx, o.cz, W + 0.6, D + 0.6, y0 + colH, y0 + colH + bh, brM, yaw);
  let top = y0 + colH + bh;
  if ((o.eaves ?? 1) === 2) {
    // double eave (chongyan): the lower eave is a skirt roof round the body; above it a short upper storey with
    // its own brackets carries the main roof. Shares after the Hall of Supreme Harmony: skirt rise ~0.4, upper
    // wall ~0.2, main roof 1.0 of roofH.
    const lw = W + ov * 2, ld = D + ov * 2;
    const uw = W * 0.9, ud = D * 0.82;
    const sk0 = top - bh * 0.2, sk1 = top + roofH * 0.42;
    skirt(mesh, o.cx, o.cz, yaw, lw, ld, uw, ud, sk0, sk1, o.tile, o.ridgeMat ?? o.tile, o.upturn ?? ld * 0.05, o.sweep ?? 1.5);
    const wy = sk1 - 0.5, wh = roofH * 0.2;
    mesh.box(o.cx, wy, o.cz, uw, wh, ud, wallM, yaw, null);
    const bh2 = bh * 0.8;
    bracketBand(mesh, o.cx, o.cz, uw + 0.4, ud + 0.4, wy + wh, wy + wh + bh2, brM, yaw);
    top = wy + wh + bh2;
    hipRoof(mesh, { cx: o.cx, cz: o.cz, yaw, w: uw + ov * 1.7, d: ud + ov * 1.7, eaveY: top - bh2 * 0.3, ridgeY: top + roofH, ridge: kind === 'pyramid' ? 0 : (uw - ud) + ov * 0.6, tile: o.tile, ridgeMat: o.ridgeMat, chiwen: o.chiwen, beasts: o.beasts, sweep: o.sweep, upturn: o.upturn }, gable);
    return top + roofH;
  }
  hipRoof(mesh, { cx: o.cx, cz: o.cz, yaw, w: W + ov * 2, d: D + ov * 2, eaveY: top - bh * 0.2, ridgeY: top + roofH, ridge: kind === 'pyramid' ? 0 : (W - D) + ov, tile: o.tile, ridgeMat: o.ridgeMat, chiwen: o.chiwen, beasts: o.beasts, sweep: o.sweep, upturn: o.upturn }, gable);
  return top + roofH;
}

/**
 * A skirt roof (the lower eave of a double-eave hall or the tiers of a pagoda): a sloped ring from the outer
 * eave rectangle (w x d at y0) up to the inner rectangle (iw x id at y1), corners upturned.
 */
export function skirt(mesh: Mesh, cx: number, cz: number, yaw: number, w: number, d: number, iw: number, id: number, y0: number, y1: number, tile: Material, ridgeMat: Material, upturn = 0.5, sweep = 1.5, n = 8) {
  const P = rot(cx, cz, yaw);
  const sides: [number, number, number, number, number][] = [
    // (outer half along, outer half across, inner half along, inner half across, axis) for front/right/back/left
    [w / 2, d / 2, iw / 2, id / 2, 0], [d / 2, w / 2, id / 2, iw / 2, 1], [w / 2, d / 2, iw / 2, id / 2, 2], [d / 2, w / 2, id / 2, iw / 2, 3],
  ];
  for (const [oa, oc, ia, ic, ax] of sides) {
    const map = (x: number, z: number): [number, number] => (ax === 0 ? [x, -z] : ax === 1 ? [z, x] : ax === 2 ? [-x, z] : [-z, -x]);
    const pt = (a: number, q: number) => {
      const half = oa + (ia - oa) * q, across = oc + (ic - oc) * q;
      const [x, z] = map(-half + 2 * half * a, across);
      const lift = upturn * Math.pow(Math.abs(2 * a - 1), 5) * (1 - q) * (1 - q);
      return P(x, y0 + (y1 - y0) * Math.pow(q, sweep) + lift, z);
    };
    const nv = 3;
    for (let i = 0; i < n; i++) for (let j = 0; j < nv; j++) {
      const a0 = i / n, a1 = (i + 1) / n, q0 = j / nv, q1 = (j + 1) / nv;
      const A = pt(a0, q0), B = pt(a1, q0), C = pt(a1, q1), Dd = pt(a0, q1);
      const U = (a: number, q: number) => (-1 + 2 * a) * (oa + (ia - oa) * q) + oa;
      const V = (q: number) => q * Math.hypot(oc - ic, y1 - y0);
      mesh.quad(A, B, C, null, tile, 0, [U(a0, q0), V(q0), U(a1, q0), V(q0), U(a1, q1), V(q1)]);
      mesh.quad(A, C, Dd, null, tile, 0, [U(a0, q0), V(q0), U(a1, q1), V(q1), U(a0, q1), V(q1)]);
    }
  }
  void ridgeMat;
}

export interface TerraceSpec {
  cx: number; cz: number; yaw?: number; y0?: number;
  /** Tiers from the bottom: width, depth, height of each. */
  tiers: { w: number; d: number; h: number }[];
  stone: Material; rail?: Material;
  /** Balustrade height (m) and post spacing (m); 0 = none. */
  railH?: number;
  /** Central stair on the front: width of the whole flight and of the carved ramp in its middle. */
  stairW?: number; rampW?: number; stairMat?: Material; rampMat?: Material;
}

/** A Xumizuo terrace of stacked tiers with balustrades and a front stairway with a carved ramp in the middle. */
export function terrace(mesh: Mesh, o: TerraceSpec) {
  const yaw = o.yaw ?? 0;
  const P = rot(o.cx, o.cz, yaw);
  let y = o.y0 ?? 0;
  const railH = o.railH ?? 1.1;
  const rail = o.rail ?? balustrade();
  const stairM = o.stairMat ?? marble(0.16, 3);
  const rampM = o.rampMat ?? marble(0.5, 0.5, [0.9, 0.88, 0.82]);
  const sw = o.stairW ?? 0;
  for (const t of o.tiers) {
    const c = P(0, 0, 0);
    mesh.box(c[0], y, c[2], t.w, t.h, t.d, o.stone, yaw);
    if (railH > 0) {
      const hw = t.w / 2, hd = t.d / 2, yt = y + t.h;
      // rails on four sides, interrupted at the stair on the front
      const seg = (x0: number, z0: number, x1: number, z1: number) => {
        mesh.quad(P(x0, yt, z0), P(x1, yt, z1), P(x1, yt + railH, z1), P(x0, yt + railH, z0), rail);
      };
      if (sw > 0) { seg(-hw, -hd, -sw / 2, -hd); seg(sw / 2, -hd, hw, -hd); } else seg(-hw, -hd, hw, -hd);
      seg(hw, -hd, hw, hd); seg(hw, hd, -hw, hd); seg(-hw, hd, -hw, -hd);
    }
    // the stair for this tier: runs forward from the tier's front edge down to the tier below
    if (sw > 0) {
      const run = t.h * 1.8, zf = -t.d / 2;
      mesh.quad(P(-sw / 2, y, zf - run), P(sw / 2, y, zf - run), P(sw / 2, y + t.h, zf), P(-sw / 2, y + t.h, zf), stairM, 0, [0, 0, sw, 0, sw, Math.hypot(run, t.h)]);
      const rw = o.rampW ?? sw * 0.3;
      mesh.quad(P(-rw / 2, y + 0.06, zf - run), P(rw / 2, y + 0.06, zf - run), P(rw / 2, y + t.h + 0.06, zf), P(-rw / 2, y + t.h + 0.06, zf), rampM);
      for (const sx of [-1, 1]) {
        const x = sx * sw / 2;
        // stair side walls with their own sloping rail
        const a = P(x, y, zf - run), b = P(x, y + t.h, zf), bb = P(x, y + t.h + railH, zf), aa = P(x, y + railH, zf - run);
        if (sx > 0) mesh.quad(a, b, bb, aa, rail); else mesh.quad(b, a, aa, bb, rail);
      }
    }
    y += t.h;
  }
  return y;
}

/** A wall from (x0,z0) to (x1,z1): height h, thickness th, a tiled coping on top; `merlons` m apart (0 = none). */
export function wall(mesh: Mesh, x0: number, z0: number, x1: number, z1: number, y0: number, h: number, th: number, body: Material, coping: Material | null, merlons = 0) {
  const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz);
  const yaw = Math.atan2(dz, -dx) + Math.PI / 2; // so the box's front faces the left side of the wall direction
  mesh.box((x0 + x1) / 2, y0, (z0 + z1) / 2, l, h, th, body, Math.atan2(-dz, dx), coping ? null : body);
  void yaw;
  if (coping) {
    const c = Math.cos(Math.atan2(-dz, dx)), s = Math.sin(Math.atan2(-dz, dx));
    const P = (x: number, y: number, z: number) => [(x0 + x1) / 2 + x * c + z * s, y, (z0 + z1) / 2 - x * s + z * c];
    const hl = l / 2, o = th * 0.5 + 0.3;
    const yt = y0 + h, yr = yt + th * 0.35 + 0.3;
    mesh.quad(P(-hl, yt, -o), P(hl, yt, -o), P(hl, yr, 0), P(-hl, yr, 0), coping, 0, [0, 0, l, 0, l, o + 0.3]);
    mesh.quad(P(hl, yt, o), P(-hl, yt, o), P(-hl, yr, 0), P(hl, yr, 0), coping, 0, [0, 0, l, 0, l, o + 0.3]);
  }
  if (merlons > 0) {
    const n = Math.floor(l / merlons);
    const ang = Math.atan2(-dz, dx);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      mesh.box(x0 + dx * f, y0 + h, z0 + dz * f, merlons * 0.55, h * 0.18 + 0.6, th * 0.35, body, ang);
    }
  }
}

/** A gate block (city gate, palace gate base): a solid box with `n` arched passages on the front face. */
export function gateBase(mesh: Mesh, cx: number, cz: number, w: number, h: number, d: number, n: number, archW: number, archH: number, body: Material, dark: Material, yaw = 0) {
  mesh.box(cx, 0, cz, w, h, d, body, yaw);
  const P = rot(cx, cz, yaw);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (w * (i + 0.5)) / n;
    const segs = 6;
    // the dark opening: a rectangle plus a half-round top, set just in front of the face
    const z = -d / 2 - 0.05;
    mesh.quad(P(x - archW / 2, 0, z), P(x + archW / 2, 0, z), P(x + archW / 2, archH - archW / 2, z), P(x - archW / 2, archH - archW / 2, z), dark);
    for (let k = 0; k < segs; k++) {
      const a0 = Math.PI * (k / segs), a1 = Math.PI * ((k + 1) / segs);
      const yb = archH - archW / 2;
      mesh.quad(P(x, yb, z), P(x + Math.cos(a0) * archW / 2, yb + Math.sin(a0) * archW / 2, z), P(x + Math.cos(a1) * archW / 2, yb + Math.sin(a1) * archW / 2, z), null, dark);
    }
  }
}

/** A pagoda: `tiers` storeys with skirt roofs, shrinking upwards, a top roof and a finial. Square or octagonal-ish. */
export function pagoda(mesh: Mesh, cx: number, cz: number, y0: number, base: number, storeyH: number, tiers: number, shrink: number, body: Material, tile: Material, yaw = 0) {
  let y = y0, w = base;
  for (let i = 0; i < tiers; i++) {
    mesh.box(cx, y, cz, w, storeyH, w, body, yaw, null);
    const ov = w * 0.28;
    skirt(mesh, cx, cz, yaw, w + ov * 2, w + ov * 2, w * 0.95, w * 0.95, y + storeyH * 0.9, y + storeyH * 1.15, tile, tile, ov * 0.35);
    y += storeyH * 1.12;
    w *= shrink;
  }
  hipRoof(mesh, { cx, cz, yaw, w: w * 1.6, d: w * 1.6, eaveY: y, ridgeY: y + w * 0.9, ridge: 0, tile, upturn: w * 0.2 });
  mesh.box(cx, y + w * 0.9, cz, w * 0.12, w * 0.9, w * 0.12, metal([0.8, 0.65, 0.3]), yaw);
}

/** An arched stone bridge across x from x0 to x1 at z, deck width bw, rise h, with `n` arches; parapets. */
export function archBridge(mesh: Mesh, x0: number, x1: number, z: number, y0: number, bw: number, rise: number, n: number, stone: Material, rail: Material | null) {
  const segs = 16 * n, L = x1 - x0;
  const deck = (f: number) => y0 + rise * Math.sin(Math.PI * f);
  for (let i = 0; i < segs; i++) {
    const f0 = i / segs, f1 = (i + 1) / segs;
    const xa = x0 + L * f0, xb = x0 + L * f1;
    const ya = deck(f0), yb = deck(f1);
    // deck surface
    mesh.quad([xa, ya, z - bw / 2], [xb, yb, z - bw / 2], [xb, yb, z + bw / 2], [xa, ya, z + bw / 2], stone);
    // spandrel walls with the arch openings cut by the intrados
    const arch = (f: number) => { const k = (f * n) % 1; return y0 - 0.1 + (rise * 0.9) * Math.sin(Math.PI * k) * 0.92; };
    const ia = Math.min(ya - 0.5, arch(f0)), ib = Math.min(yb - 0.5, arch(f1));
    for (const s of [-1, 1]) {
      const zz = z + s * bw / 2;
      const p = s < 0 ? [[xa, ia, zz], [xb, ib, zz], [xb, yb, zz], [xa, ya, zz]] : [[xb, ib, zz], [xa, ia, zz], [xa, ya, zz], [xb, yb, zz]];
      mesh.quad(p[0], p[1], p[2], p[3], stone);
      if (rail) {
        const q = s < 0 ? [[xa, ya, zz], [xb, yb, zz], [xb, yb + 1, zz], [xa, ya + 1, zz]] : [[xb, yb, zz], [xa, ya, zz], [xa, ya + 1, zz], [xb, yb + 1, zz]];
        mesh.quad(q[0], q[1], q[2], q[3], rail);
      }
    }
  }
}

/** A round moon gate: a wall panel w x h with a circular hole of radius r centred at height cy (u, v in metres). */
export function moonGateWall(albedo = [0.82, 0.82, 0.78], r = 1.6, cx = 2.5, cy = 1.9): Material {
  return mat(albedo, RAMP.plaster, {
    wash: 0.18,
    shade: (f: Frag) => {
      const dx = f.u - cx, dy = f.v - cy;
      const q = Math.sqrt(dx * dx + dy * dy);
      if (q < r) { f.discard = true; return; }
      if (q < r + 0.25) { f.glyph = GL.O; f.oR *= 0.6; f.oG *= 0.6; f.oB *= 0.6; }
    },
  });
}

/** A pavilion: four or more posts, a pyramid or hip roof (garden pavilions, the Mid-Lake teahouse). */
export function pavilion(mesh: Mesh, cx: number, cz: number, y0: number, w: number, h: number, tile: Material, post: Material, yaw = 0, roofH = w * 0.7) {
  const P = rot(cx, cz, yaw);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const c = P(sx * w * 0.42, 0, sz * w * 0.42); mesh.box(c[0], y0, c[2], 0.35, h, 0.35, post, yaw, null); }
  hipRoof(mesh, { cx, cz, yaw, w: w * 1.5, d: w * 1.5, eaveY: y0 + h, ridgeY: y0 + h + roofH, ridge: 0, tile, upturn: w * 0.18, sweep: 1.7 });
}

/**
 * A gable roof (two slopes, used on houses, corridors, water-town and Huizhou buildings): eave rectangle w x d
 * at eaveY (ridge along x), ridge at ridgeY, `overhang` past the gable walls, a light sweep and upturned ridge
 * ends (`upturn`, Lijiang / southern style), gable end walls (body) and optionally stepped horse-head walls
 * rising above the roof at both ends (`horseHead` steps, Huizhou / Hongcun / Wuzhen).
 */
export function gableRoof(mesh: Mesh, cx: number, cz: number, yaw: number, w: number, d: number, eaveY: number, ridgeY: number, tile: Material, body: Material | null, overhang = 0.4, sweep = 1.3, upturn = 0, horseHead = 0) {
  const P = rot(cx, cz, yaw);
  const W = w / 2 + overhang, D = d / 2, H = ridgeY - eaveY;
  const nv = 4, nu = 6;
  const lift = (a: number) => upturn * Math.pow(Math.abs(2 * a - 1), 4);
  for (const side of [-1, 1]) {
    const pt = (a: number, q: number) => P((-W + 2 * W * a) * -side, eaveY + H * Math.pow(q, sweep) + lift(a) * (0.3 + 0.7 * q), side * D * (1 - q));
    const len = Math.hypot(D, H);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a0 = i / nu, a1 = (i + 1) / nu, q0 = j / nv, q1 = (j + 1) / nv;
      const A = pt(a0, q0), B = pt(a1, q0), C = pt(a1, q1), Dd = pt(a0, q1);
      const U = (a: number) => 2 * W * a;
      mesh.quad(A, B, C, null, tile, 0, [U(a0), q0 * len, U(a1), q0 * len, U(a1), q1 * len]);
      mesh.quad(A, C, Dd, null, tile, 0, [U(a0), q0 * len, U(a1), q1 * len, U(a0), q1 * len]);
    }
  }
  if (body) for (const sx of [-1, 1]) {
    // the gable triangle closing each end
    const x = sx * (w / 2);
    const a = P(x, eaveY, -D * sx), b = P(x, eaveY, D * sx), c = P(x, ridgeY, 0);
    mesh.quad(a, b, c, null, body);
    if (horseHead > 0) {
      // stepped fire walls: each step a little box rising above the roof line, capped with tile
      const steps = horseHead;
      for (let k = 0; k < steps; k++) {
        const z0 = -D + (2 * D * k) / steps, z1 = z0 + (2 * D) / steps;
        const zm = (z0 + z1) / 2;
        const yTop = eaveY + H * (1 - Math.abs(zm) / D) + 1.2;
        const c0 = P(x, 0, zm);
        mesh.box(c0[0], eaveY, c0[2], 0.4, yTop - eaveY, z1 - z0, body, yaw, tile);
      }
    }
  }
}

/**
 * A house (water towns, old towns, villages): walls w x d x h, a gable roof, lit windows at night. `style`:
 * 'south' (white walls, black tiles, horse-head gables), 'north' (grey brick, grey tiles), 'timber'
 * (stilt and wooden houses, Fenghuang / Lijiang, upturned ridge ends).
 */
export function house(mesh: Mesh, cx: number, cz: number, y0: number, w: number, d: number, h: number, yaw = 0, style: 'south' | 'north' | 'timber' = 'south', seed = 0) {
  const wallM = style === 'south' ? houseWall(whitewash(), seed) : style === 'north' ? houseWall(greyBrick(), seed) : houseWall(timber([0.4, 0.24, 0.14]), seed);
  const tile = glazedTile(style === 'south' ? TILE_COLORS.black : TILE_COLORS.grey, 0.4);
  mesh.box(cx, y0, cz, w, h, d, wallM, yaw, null);
  gableRoof(mesh, cx, cz, yaw, w, d + 1.2, y0 + h, y0 + h + d * 0.38, tile, wallM, 0.5, style === 'timber' ? 1.4 : 1.2, style === 'timber' ? 0.6 : 0.15, style === 'south' ? 3 : 0);
}
/** Wall material with small lit windows at night (two per storey and bay). */
function houseWall(base: Material, seed: number): Material {
  const sub = base.shade;
  return { ...base, shade: (f, cv) => { if (sub) sub(f, cv); if (f.v > 1 && windowGrid(f, 2.6, 3, 0.55, [1, 0.72, 0.38], 0.35, 1)) return; void seed; } };
}

/** A polygonal roof ring (octagonal pagoda tiers, hexagonal pavilions): outer radius at y0 to inner at y1. */
export function polyRoofRing(mesh: Mesh, cx: number, cz: number, rOut: number, rIn: number, y0: number, y1: number, sides: number, tile: Material, upturn = 0.5, sweep = 1.4) {
  const nv = 3;
  for (let i = 0; i < sides; i++) for (let j = 0; j < nv; j++) {
    const a0 = (2 * Math.PI * i) / sides + Math.PI / sides, a1 = (2 * Math.PI * (i + 1)) / sides + Math.PI / sides;
    const q0 = j / nv, q1 = (j + 1) / nv;
    const P = (a: number, q: number, corner: number) => {
      const r = rOut + (rIn - rOut) * q;
      return [cx + Math.sin(a) * r, y0 + (y1 - y0) * Math.pow(q, sweep) + corner * upturn * (1 - q) * (1 - q), cz + Math.cos(a) * r];
    };
    const A = P(a1, q0, 1), B = P(a0, q0, 1), C = P(a0, q1, 1), D = P(a1, q1, 1);
    const side = 2 * rOut * Math.sin(Math.PI / sides);
    mesh.quad(A, B, C, D, tile, 0, [0, q0 * (rOut - rIn), side, q0 * (rOut - rIn), side * (rIn / rOut), q1 * (rOut - rIn)]);
  }
}

/** An octagonal (or any n-sided) pagoda: storeys shrinking upwards with a roof ring each, a spire on top. */
export function pagodaN(mesh: Mesh, cx: number, cz: number, y0: number, radius: number, storeyH: number, tiers: number, shrink: number, sides: number, body: Material, tile: Material, finial: Material = metal([0.8, 0.65, 0.3])) {
  let y = y0, r = radius;
  for (let i = 0; i < tiers; i++) {
    cylinder(mesh, cx, cz, y, y + storeyH, r, r * 0.97, sides, body, null);
    polyRoofRing(mesh, cx, cz, r * 1.45, r * 0.9, y + storeyH * 0.92, y + storeyH * 1.12, sides, tile, r * 0.12);
    y += storeyH * 1.12; r *= shrink;
  }
  polyRoofRing(mesh, cx, cz, r * 1.5, 0.01, y, y + r * 1.4, sides, tile, r * 0.15);
  cylinder(mesh, cx, cz, y + r * 1.2, y + r * 1.2 + storeyH * 1.2, r * 0.12, 0.02, 6, finial, null);
}
