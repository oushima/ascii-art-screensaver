// Original scene for this project (not derived from any other work).
//
// Gem models as convex polyhedra: a round brilliant (table, star, bezel and upper girdle facets on the
// crown, a girdle band, main and lower girdle facets on the pavilion), an oval brilliant, and step cuts
// (emerald, princess) built from stacked rings. Each model keeps its faces, outward normals, kinds and
// a list of edges with the two faces that share them.

export const K_TABLE = 0, K_CROWN = 1, K_GIRDLE = 2, K_PAVILION = 3;

export interface GemModel {
  name: string;
  v: Float64Array; nv: number;
  fIdx: Int16Array; fStart: Int16Array; fLen: Int8Array; nf: number;
  fn: Float64Array; // outward unit normal per face (object space)
  fc: Float64Array; // face centroid
  kind: Uint8Array;
  edges: Int16Array; ne: number; // a, b, face1, face2
  radius: number; // bounding radius
  pavA: number; crownA: number; sectors: number; // for the inner light paths
}

class Builder {
  v: number[] = [];
  faces: { idx: number[]; kind: number }[] = [];
  add(x: number, y: number, z: number) { this.v.push(x, y, z); return this.v.length / 3 - 1; }
  face(kind: number, ...idx: number[]) { this.faces.push({ idx, kind }); }
  build(name: string, pavA: number, crownA: number, sectors: number): GemModel {
    const nv = this.v.length / 3;
    const v = Float64Array.from(this.v);
    // centre the stone on its bounding box in y
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < nv; i++) { y0 = Math.min(y0, v[i * 3 + 1]); y1 = Math.max(y1, v[i * 3 + 1]); }
    const yc = (y0 + y1) / 2;
    let radius = 0;
    for (let i = 0; i < nv; i++) { v[i * 3 + 1] -= yc; radius = Math.max(radius, Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2])); }
    const nf = this.faces.length;
    const fStart = new Int16Array(nf), fLen = new Int8Array(nf), kind = new Uint8Array(nf);
    const idx: number[] = [];
    const fn = new Float64Array(nf * 3), fc = new Float64Array(nf * 3);
    for (let f = 0; f < nf; f++) {
      let ids = this.faces[f].idx;
      // Newell normal
      const nn = (list: number[]) => {
        let nx = 0, ny = 0, nz = 0;
        for (let i = 0; i < list.length; i++) {
          const a = list[i] * 3, b = list[(i + 1) % list.length] * 3;
          nx += (v[a + 1] - v[b + 1]) * (v[a + 2] + v[b + 2]);
          ny += (v[a + 2] - v[b + 2]) * (v[a] + v[b]);
          nz += (v[a] - v[b]) * (v[a + 1] + v[b + 1]);
        }
        return [nx, ny, nz];
      };
      let [nx, ny, nz] = nn(ids);
      let cx = 0, cy = 0, cz = 0;
      for (const i of ids) { cx += v[i * 3]; cy += v[i * 3 + 1]; cz += v[i * 3 + 2]; }
      cx /= ids.length; cy /= ids.length; cz /= ids.length;
      if (nx * cx + ny * cy + nz * cz < 0) { ids = ids.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
      const l = Math.hypot(nx, ny, nz) || 1;
      fn[f * 3] = nx / l; fn[f * 3 + 1] = ny / l; fn[f * 3 + 2] = nz / l;
      fc[f * 3] = cx; fc[f * 3 + 1] = cy; fc[f * 3 + 2] = cz;
      fStart[f] = idx.length; fLen[f] = ids.length; kind[f] = this.faces[f].kind;
      idx.push(...ids);
    }
    // edges
    const map = new Map<number, number[]>();
    for (let f = 0; f < nf; f++) {
      for (let i = 0; i < fLen[f]; i++) {
        const a = idx[fStart[f] + i], b = idx[fStart[f] + ((i + 1) % fLen[f])];
        const key = Math.min(a, b) * 4096 + Math.max(a, b);
        const e = map.get(key);
        if (e) e.push(f); else map.set(key, [Math.min(a, b), Math.max(a, b), f]);
      }
    }
    const edges: number[] = [];
    for (const e of map.values()) edges.push(e[0], e[1], e[2], e.length > 3 ? e[3] : e[2]);
    return {
      name, v, nv, fIdx: Int16Array.from(idx), fStart, fLen, nf, fn, fc, kind,
      edges: Int16Array.from(edges), ne: edges.length / 4, radius, pavA, crownA, sectors,
    };
  }
}

const DEG = Math.PI / 180;

/** Round brilliant, girdle radius 1. `sx`, `sz` stretch it into an oval. */
export function brilliant(sx = 1, sz = 1, name = 'round'): GemModel {
  const B = new Builder();
  const tableF = 0.56, starF = 0.78, lowerF = 0.2;
  const g = 0.035; // girdle thickness
  const hc = 0.3; // crown height
  const hp = 0.86; // pavilion depth
  const P = (a: number, f: number, y: number) => B.add(Math.cos(a) * f * sx, y, Math.sin(a) * f * sz);
  const crownY = (f: number) => g / 2 + (hc * (1 - f)) / (1 - tableF);
  const pavY = (f: number) => -g / 2 - hp * (1 - f);
  const T: number[] = [], S: number[] = [], GT: number[] = [], GB: number[] = [], H: number[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    T.push(P(a, tableF, crownY(tableF)));
    S.push(P(a + Math.PI / 8, starF, crownY(starF) + 0.012));
    H.push(P(a + Math.PI / 8, lowerF, pavY(lowerF)));
  }
  for (let j = 0; j < 16; j++) {
    const a = (j * Math.PI) / 8;
    GT.push(P(a, 1, g / 2)); GB.push(P(a, 1, -g / 2));
  }
  const C = B.add(0, pavY(0), 0);
  B.face(K_TABLE, ...T);
  for (let k = 0; k < 8; k++) {
    const k1 = (k + 1) % 8, km = (k + 7) % 8;
    B.face(K_CROWN, T[k], T[k1], S[k]); // star
    B.face(K_CROWN, T[k], S[k], GT[2 * k], S[km]); // bezel (kite)
    B.face(K_CROWN, S[k], GT[2 * k], GT[2 * k + 1]); // upper girdle
    B.face(K_CROWN, S[k], GT[2 * k + 1], GT[(2 * k + 2) % 16]);
    B.face(K_PAVILION, GB[2 * k], H[k], C, H[km]); // pavilion main (kite)
    B.face(K_PAVILION, GB[2 * k], GB[2 * k + 1], H[k]); // lower girdle
    B.face(K_PAVILION, GB[2 * k + 1], GB[(2 * k + 2) % 16], H[k]);
  }
  for (let j = 0; j < 16; j++) B.face(K_GIRDLE, GT[j], GT[(j + 1) % 16], GB[(j + 1) % 16], GB[j]);
  return B.build(name, 40.8 * DEG, 34.5 * DEG, 16);
}

/**
 * Step cut from an outline polygon (x, z pairs, convex, radius about 1): rings stepping in to the
 * table above and down to a small culet below.
 */
function stepCut(name: string, outline: number[], crown: [number, number][], pav: [number, number][], apex: boolean): GemModel {
  const B = new Builder();
  const n = outline.length / 2;
  const ringAt = (s: number, y: number) => {
    const r: number[] = [];
    for (let i = 0; i < n; i++) r.push(B.add(outline[i * 2] * s, y, outline[i * 2 + 1] * s));
    return r;
  };
  // crown rings from the girdle up, then pavilion rings from the girdle down
  const up = crown.map(([s, y]) => ringAt(s, y));
  const dn = pav.map(([s, y]) => ringAt(s, y));
  for (let k = 0; k + 1 < up.length; k++) for (let i = 0; i < n; i++) {
    const i1 = (i + 1) % n;
    B.face(K_CROWN, up[k][i], up[k][i1], up[k + 1][i1], up[k + 1][i]);
  }
  B.face(K_TABLE, ...up[up.length - 1]);
  // girdle band
  for (let i = 0; i < n; i++) { const i1 = (i + 1) % n; B.face(K_GIRDLE, up[0][i], up[0][i1], dn[0][i1], dn[0][i]); }
  for (let k = 0; k + 1 < dn.length; k++) for (let i = 0; i < n; i++) {
    const i1 = (i + 1) % n;
    B.face(K_PAVILION, dn[k][i], dn[k][i1], dn[k + 1][i1], dn[k + 1][i]);
  }
  const last = dn[dn.length - 1];
  if (apex) {
    const c = B.add(0, pav[pav.length - 1][1] - 0.18, 0);
    for (let i = 0; i < n; i++) B.face(K_PAVILION, last[i], last[(i + 1) % n], c);
  } else B.face(K_PAVILION, ...last.slice().reverse());
  return B.build(name, 43 * DEG, 36 * DEG, n);
}

/** Emerald cut: a rectangle with cut corners, three steps on the crown and the pavilion. */
export function emerald(): GemModel {
  const w = 1, h = 0.68, c = 0.2;
  const o = [w, h - c, w - c, h, -(w - c), h, -w, h - c, -w, -(h - c), -(w - c), -h, w - c, -h, w, -(h - c)];
  return stepCut('emerald', o, [[1, 0.02], [0.9, 0.12], [0.8, 0.2], [0.7, 0.25]], [[1, -0.02], [0.72, -0.3], [0.46, -0.52], [0.2, -0.68]], false);
}

/** Princess: square outline, a short crown, a deep pavilion of chevrons to a point. */
export function princess(): GemModel {
  const s = 0.78;
  const o = [s, s, -s, s, -s, -s, s, -s];
  return stepCut('princess', o, [[1, 0.02], [0.84, 0.14], [0.72, 0.2]], [[1, -0.02], [0.66, -0.36], [0.3, -0.62]], true);
}

/** Hexagonal step cut (a cut of rarer stones). */
export function hexagon(): GemModel {
  const o: number[] = [];
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; o.push(Math.cos(a), Math.sin(a) * 0.95); }
  return stepCut('hexagon', o, [[1, 0.02], [0.86, 0.15], [0.68, 0.24]], [[1, -0.02], [0.6, -0.38], [0.25, -0.6]], true);
}
