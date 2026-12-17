// Original scene for this project (not derived from any other work).
//
// Drawing one gem: its vertices are turned and projected, every facet that faces the camera is filled
// cell by cell (each cell traces its own view ray, so light slides across a facet as it turns), facet
// edges are drawn with the line glyph of their direction, the edges at the back show faintly through
// dark facets, and the brightest cells are reported as glints for the flare.
import { Raster, CW, CH, G, RAMP, lineGlyph } from '../../dragon/raster.js';
import { glyphId } from '../../kit/math.js';
import { type GemModel, K_PAVILION } from './geom.js';
import { Env, shade, type Optic } from './optics.js';

const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
const NR = RAMP_G.length;
const rampGlyph = (l: number) => RAMP_G[Math.floor((1 - (l < 0 ? 0 : l > 1 ? 1 : l)) * (NR - 1) * 0.93)];
const G_DOT = glyphId('.'), G_UNDER = glyphId('_');

const OB = new Float64Array(9);

export class GemInst {
  px = 0; py = 0; pz = 0; scale = 1;
  readonly R = new Float64Array(9); // object -> world
  readonly optic: Optic;
  bright = 1;
  detail = 2; // 2: edges and back edges, 1: edges, 0: fill only
  glints = true;
  /** Lowest tone of a facet (0: dark facets show sparse hatching). */
  minTone = 0;
  /** Colour the body glows with even where it returns no light (a coloured stone shows its colour). */
  readonly body = Float64Array.from([0.035, 0.05, 0.075]);
  constructor(public model: GemModel, ior: number[], tint: number[]) {
    this.optic = { ior: Float64Array.from(ior), tint: Float64Array.from(tint), pavA: model.pavA, crownA: model.crownA, sectors: model.sectors };
    this.R[0] = this.R[4] = this.R[8] = 1;
  }
  /** Orientation from spin about the stone's axis, then a tilt that turns its top towards the viewer, then roll. */
  orient(spin: number, tilt: number, roll: number) {
    const cs = Math.cos(spin), ss = Math.sin(spin), ct = Math.cos(tilt), st = -Math.sin(tilt), cr = Math.cos(roll), sr = Math.sin(roll);
    // Rx(tilt) * Ry(spin), written out (Ry rows: [cs 0 ss], [0 1 0], [-ss 0 cs])
    const b = OB;
    b[0] = cs; b[1] = 0; b[2] = ss;
    b[3] = st * ss; b[4] = ct; b[5] = -st * cs;
    b[6] = -ct * ss; b[7] = st; b[8] = ct * cs;
    // Rz(roll) * b
    const R = this.R;
    R[0] = cr * b[0] - sr * b[3]; R[1] = cr * b[1] - sr * b[4]; R[2] = cr * b[2] - sr * b[5];
    R[3] = sr * b[0] + cr * b[3]; R[4] = sr * b[1] + cr * b[4]; R[5] = sr * b[2] + cr * b[5];
    R[6] = b[6]; R[7] = b[7]; R[8] = b[8];
  }
}

/** Glints found this frame: screen pixel x, y, strength, and rgb. */
export class Glints {
  readonly max = 48;
  x = new Float64Array(48); y = new Float64Array(48); k = new Float64Array(48);
  r = new Float64Array(48); g = new Float64Array(48); b = new Float64Array(48);
  n = 0;
  clear() { this.n = 0; }
  add(x: number, y: number, k: number, r: number, g: number, b: number) {
    let i = this.n;
    if (i >= this.max) {
      // replace the weakest
      let mi = 0;
      for (let j = 1; j < this.max; j++) if (this.k[j] < this.k[mi]) mi = j;
      if (this.k[mi] >= k) return;
      i = mi;
    } else this.n++;
    this.x[i] = x; this.y[i] = y; this.k[i] = k; this.r[i] = r; this.g[i] = g; this.b[i] = b;
  }
}

export class GemPainter {
  private sx = new Float64Array(256); private sy = new Float64Array(256); private sd = new Float64Array(256);
  private wx = new Float64Array(256); private wy = new Float64Array(256); private wz = new Float64Array(256);
  private front = new Uint8Array(256);
  private fcol = new Float64Array(256 * 3); private fdep = new Float64Array(256);
  private env = new Env();
  private res = new Float64Array(3);
  /** Brightness of the gem fill per cell (for edges and glints), and which gem owns the cell. */
  lum: Float32Array = new Float32Array(0);
  own: Int16Array = new Int16Array(0);
  camX = 0; camY = 0;

  beginFrame(cols: number, rows: number) {
    const n = cols * rows;
    if (this.lum.length !== n) { this.lum = new Float32Array(n); this.own = new Int16Array(n); }
    this.lum.fill(0); this.own.fill(0);
  }

  draw(r: Raster, gem: GemInst, id: number, glints: Glints) {
    const m = gem.model, R = gem.R, s = gem.scale;
    const g = r.g, cols = g.cols, rows = g.rows;
    const W = cols * CW, H = rows * CH;
    // cull a gem entirely off screen
    r.project(gem.px, gem.py, gem.pz, this.camX, this.camY, 0);
    const shrink0 = r.scale * r.camD / (r.camD + gem.pz);
    const rad = m.radius * s * shrink0;
    if (r.out[0] + rad < 0 || r.out[0] - rad > W || r.out[1] + rad < 0 || r.out[1] - rad > H) return;
    // vertices to world and screen
    for (let i = 0; i < m.nv; i++) {
      const x = m.v[i * 3] * s, y = m.v[i * 3 + 1] * s, z = m.v[i * 3 + 2] * s;
      const X = gem.px + R[0] * x + R[1] * y + R[2] * z;
      const Y = gem.py + R[3] * x + R[4] * y + R[5] * z;
      const Z = gem.pz + R[6] * x + R[7] * y + R[8] * z;
      this.wx[i] = X; this.wy[i] = Y; this.wz[i] = Z;
      r.project(X, Y, Z, this.camX, this.camY, 0);
      this.sx[i] = r.out[0]; this.sy[i] = r.out[1]; this.sd[i] = r.out[2];
    }
    this.env.setFrame(R);
    const camD = r.camD, midX = r.midX, midY = r.midY, sc = r.scale;
    const bright = gem.bright;
    const res = this.res;
    // facets
    for (let f = 0; f < m.nf; f++) {
      const st = m.fStart[f], len = m.fLen[f];
      const nx = R[0] * m.fn[f * 3] + R[1] * m.fn[f * 3 + 1] + R[2] * m.fn[f * 3 + 2];
      const ny = R[3] * m.fn[f * 3] + R[4] * m.fn[f * 3 + 1] + R[5] * m.fn[f * 3 + 2];
      const nz = R[6] * m.fn[f * 3] + R[7] * m.fn[f * 3 + 1] + R[8] * m.fn[f * 3 + 2];
      // centroid in world, view from the camera at (camX, camY, -camD)
      let cx = 0, cy = 0, cz = 0, dep = 0;
      for (let i = 0; i < len; i++) { const vi = m.fIdx[st + i]; cx += this.wx[vi]; cy += this.wy[vi]; cz += this.wz[vi]; dep += this.sd[vi]; }
      cx /= len; cy /= len; cz /= len; dep /= len;
      const vx = cx - this.camX, vy = cy - this.camY, vz = cz + camD;
      const fr = nx * vx + ny * vy + nz * vz < 0;
      this.front[f] = fr ? 1 : 0;
      this.fdep[f] = dep;
      if (!fr) continue;
      const top = m.kind[f] !== K_PAVILION;
      const fnx = m.fn[f * 3], fny = m.fn[f * 3 + 1], fnz = m.fn[f * 3 + 2];
      // facet colour at its centre (for edges)
      {
        const l = Math.hypot(vx, vy, vz);
        const ox = (R[0] * vx + R[3] * vy + R[6] * vz) / l, oy = (R[1] * vx + R[4] * vy + R[7] * vz) / l, oz = (R[2] * vx + R[5] * vy + R[8] * vz) / l;
        shade(this.env, gem.optic, ox, oy, oz, fnx, fny, fnz, top, res);
        this.fcol[f * 3] = res[0]; this.fcol[f * 3 + 1] = res[1]; this.fcol[f * 3 + 2] = res[2];
      }
      // the facet's own tone and colour (unit brightness), for its flat fill
      const fmx = Math.max(this.fcol[f * 3], this.fcol[f * 3 + 1], this.fcol[f * 3 + 2]);
      const fLum = (1 - Math.exp(-2.6 * fmx * Math.sqrt(fmx))) * bright;
      const fR = fmx > 1e-6 ? this.fcol[f * 3] / fmx : 0, fG = fmx > 1e-6 ? this.fcol[f * 3 + 1] / fmx : 0, fB = fmx > 1e-6 ? this.fcol[f * 3 + 2] / fmx : 0;
      // screen polygon
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, area = 0;
      for (let i = 0; i < len; i++) {
        const a = m.fIdx[st + i], b = m.fIdx[st + ((i + 1) % len)];
        const ax = this.sx[a], ay = this.sy[a];
        if (ax < x0) x0 = ax; if (ax > x1) x1 = ax; if (ay < y0) y0 = ay; if (ay > y1) y1 = ay;
        area += ax * this.sy[b] - this.sx[b] * ay;
      }
      const sg = area > 0 ? 1 : -1;
      const c0 = Math.max(0, Math.floor(x0 / CW)), c1 = Math.min(cols - 1, Math.floor(x1 / CW));
      const r0 = Math.max(0, Math.floor(y0 / CH)), r1 = Math.min(rows - 1, Math.floor(y1 / CH));
      // a hatch direction along the facet's first edge, for the dark cells
      const ea = m.fIdx[st], eb = m.fIdx[st + 1];
      const hatch = lineGlyph(this.sx[eb] - this.sx[ea], this.sy[eb] - this.sy[ea]);
      // hatch lines run parallel to that edge, anchored to the facet so they travel with it
      const hdx = this.sx[eb] - this.sx[ea], hdy = this.sy[eb] - this.sy[ea];
      const hl = Math.hypot(hdx / CW, hdy / CH) || 1;
      const hnx = -hdy / CH / hl, hny = hdx / CW / hl; // unit normal in cell units
      const hax = this.sx[ea] / CW, hay = this.sy[ea] / CH;
      for (let rr = r0; rr <= r1; rr++) {
        const py = (rr + 0.5) * CH;
        for (let cc = c0; cc <= c1; cc++) {
          const px = (cc + 0.5) * CW;
          let inside = true;
          for (let i = 0; i < len; i++) {
            const a = m.fIdx[st + i], b = m.fIdx[st + ((i + 1) % len)];
            const e = (this.sx[b] - this.sx[a]) * (py - this.sy[a]) - (this.sy[b] - this.sy[a]) * (px - this.sx[a]);
            if (e * sg < 0) { inside = false; break; }
          }
          if (!inside) continue;
          const ci = rr * cols + cc;
          if (dep >= r.z[ci]) continue;
          // the view ray of this cell, into object space
          const qx = (px - midX) / sc, qy = -(py - midY) / sc;
          const ql = Math.sqrt(qx * qx + qy * qy + camD * camD);
          const wx = qx / ql, wy = qy / ql, wz = camD / ql;
          const ox = R[0] * wx + R[3] * wy + R[6] * wz, oy = R[1] * wx + R[4] * wy + R[7] * wz, oz = R[2] * wx + R[5] * wy + R[8] * wz;
          shade(this.env, gem.optic, ox, oy, oz, fnx, fny, fnz, top, res);
          const mx = Math.max(res[0], res[1], res[2]);
          const lum = (1 - Math.exp(-2.6 * mx * Math.sqrt(mx))) * bright; // a steeper curve: dark facets, bright flashes
          let cr: number, cg: number, cb: number, tone: number;
          if (lum > 0.86) {
            // a glint: the cell keeps its own (rainbow) colour
            const k = mx > 1e-6 ? lum / mx : 0;
            tone = lum; cr = res[0] * k; cg = res[1] * k; cb = res[2] * k;
          } else {
            // a cut gem's facet is flat: the cell takes one of three tones of its facet (its centre
            // tone, one step lighter or darker), in the facet's colour
            let band = Math.round((lum - fLum) / 0.2);
            band = band < -1 ? -1 : band > 1 ? 1 : band;
            tone = fLum + band * 0.2;
            tone = tone < 0 ? 0 : tone > 0.85 ? 0.85 : tone;
            cr = fR * tone; cg = fG * tone; cb = fB * tone;
          }
          // small stones are filled solid (a lowest tone), so they read as coloured gems, not outlines
          if (tone < gem.minTone) { const kk = gem.minTone / Math.max(tone, 0.05); tone = gem.minTone; cr = Math.min(1, cr * kk + 0.02); cg = Math.min(1, cg * kk + 0.02); cb = Math.min(1, cb * kk + 0.02); }
          // a faint body so the stone reads even where it returns no light
          cr += gem.body[0] * bright; cg += gem.body[1] * bright; cb += gem.body[2] * bright;
          let gl: number;
          if (tone < 0.16) {
            // dark facets: sparse glassy hatching that turns with the facet, black between
            let hd = ((cc + 0.5 - hax) * hnx + (rr + 0.5 - hay) * hny) / 2.6;
            hd -= Math.floor(hd);
            const on = hd < 0.4;
            gl = on ? (tone < 0.07 && ((cc + rr) & 1) ? G_DOT : hatch) : 0;
            cr += 0.02 * bright; cg += 0.04 * bright; cb += 0.07 * bright;
          } else gl = rampGlyph(tone * 1.08);
          r.z[ci] = dep;
          g.glyph[ci] = gl;
          g.ink[ci * 3] = cr > 1 ? 1 : cr; g.ink[ci * 3 + 1] = cg > 1 ? 1 : cg; g.ink[ci * 3 + 2] = cb > 1 ? 1 : cb;
          this.lum[ci] = tone; this.own[ci] = id;
          if (gem.glints && lum > 0.8) glints.add(px, py, lum, cr, cg, cb);
        }
      }
    }
    if (gem.detail < 1) return;
    // edges: crisp facet outlines, brighter on the silhouette; back edges faintly through dark facets
    for (let e = 0; e < m.ne; e++) {
      const a = m.edges[e * 4], b = m.edges[e * 4 + 1], f1 = m.edges[e * 4 + 2], f2 = m.edges[e * 4 + 3];
      const fr1 = this.front[f1], fr2 = this.front[f2];
      const nfront = fr1 + fr2;
      if (nfront === 0 && gem.detail < 2) continue;
      let er: number, eg: number, eb: number, minLum: number, dep: number;
      if (nfront === 2) {
        // between two lit facets: a line only where the facets differ (the change of tone already
        // shows the rest), in the brighter facet's colour, dimmed
        const l1 = Math.max(this.fcol[f1 * 3], this.fcol[f1 * 3 + 1], this.fcol[f1 * 3 + 2]);
        const l2 = Math.max(this.fcol[f2 * 3], this.fcol[f2 * 3 + 1], this.fcol[f2 * 3 + 2]);
        if (Math.abs(l1 - l2) < 0.12 || Math.max(l1, l2) < 0.08) continue;
        const k = 0.55;
        er = Math.max(this.fcol[f1 * 3], this.fcol[f2 * 3]) * k + 0.05;
        eg = Math.max(this.fcol[f1 * 3 + 1], this.fcol[f2 * 3 + 1]) * k + 0.07;
        eb = Math.max(this.fcol[f1 * 3 + 2], this.fcol[f2 * 3 + 2]) * k + 0.1;
        minLum = 0.75; dep = Math.min(this.fdep[f1], this.fdep[f2]) - 0.001;
      } else if (nfront === 1) {
        // silhouette: an icy rim
        er = 0.42; eg = 0.62; eb = 0.85; minLum = 0.9; dep = (fr1 ? this.fdep[f1] : this.fdep[f2]) - 0.002;
      } else {
        // the far side, seen through the stone
        er = 0.07; eg = 0.11; eb = 0.17; minLum = 0.16; dep = -1e9;
      }
      er *= bright; eg *= bright; eb *= bright;
      const ax = this.sx[a], ay = this.sy[a], bx = this.sx[b], by = this.sy[b];
      const dx = bx - ax, dy = by - ay;
      const n = Math.min(200, Math.max(1, Math.ceil(Math.max(Math.abs(dx) / CW, Math.abs(dy) / CH) * 1.5)));
      const gl = lineGlyph(dx, dy);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const cc = Math.floor((ax + dx * t) / CW), rr = Math.floor((ay + dy * t) / CH);
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
        const ci = rr * cols + cc;
        if (nfront === 0) {
          // only inside this stone: a faint line over dark facets; over lit ones the far facets show
          // as a slightly darker letter, the way the pavilion shows through the table
          if (this.own[ci] !== id) continue;
          const L = this.lum[ci];
          if (L > minLum) {
            g.glyph[ci] = rampGlyph(L * 0.7);
            g.ink[ci * 3] *= 0.78; g.ink[ci * 3 + 1] *= 0.8; g.ink[ci * 3 + 2] *= 0.85;
            continue;
          }
        } else {
          if (this.own[ci] === id && this.lum[ci] > minLum) continue;
          if (dep >= r.z[ci] && this.own[ci] !== id) continue;
          r.z[ci] = Math.min(r.z[ci], dep);
        }
        // a flat edge low in its cell is drawn as an underscore: finer placement, and the glyph changes
        // as the edge drifts through the cell
        let gg = gl;
        if (gl === G.dash) { const fy = (ay + dy * t) / CH - rr; if (fy > 0.7) gg = G_UNDER; }
        g.glyph[ci] = gg;
        g.ink[ci * 3] = er > 1 ? 1 : er; g.ink[ci * 3 + 1] = eg > 1 ? 1 : eg; g.ink[ci * 3 + 2] = eb > 1 ? 1 : eb;
        if (nfront === 1) this.own[ci] = id;
      }
    }
  }
}
