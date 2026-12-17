// Project and depth-test a coloured glyph for each visible surface sample.
import type { Grid } from '../scene.js';
import { glyphId } from '../kit/math.js';

/** Letters from heaviest (brightest) to lightest. */
export const RAMP = '$QB%8&0#@oauenjzt[]{}<>rcvx+=1il!;:,';
const RAMP_G = Uint8Array.from([...RAMP].map(glyphId));
export const G = { pipe: glyphId('|'), dash: glyphId('-'), slash: glyphId('/'), back: glyphId('\\'), dot: glyphId('.'), plus: glyphId('+'), star: glyphId('*'), at: glyphId('@') };

/** Virtual pixel size of a cell. Only the 2:3 proportion matters. */
export const CW = 12;
export const CH = 18;

export class Raster {
  z: Float32Array = new Float32Array(0);
  tag = new Uint8Array(0);
  curTag = 0;
  g!: Grid;
  // camera
  scale = 600;
  midX = 0;
  midY = 0;
  camD = 7;
  private cy = 1; private sy_ = 0; private cx = 1; private sx_ = 0; private cz = 1; private sz_ = 0;
  readonly out = new Float64Array(3);

  constructor(private readonly trackTags = false) {}

  begin(g: Grid, scale: number, yaw: number, pitch: number, roll: number) {
    this.g = g;
    if (this.z.length !== g.cols * g.rows) this.z = new Float32Array(g.cols * g.rows);
    if (this.trackTags) {
      if (this.tag.length !== this.z.length) this.tag = new Uint8Array(this.z.length);
      this.tag.fill(0);
      this.curTag = 0;
    }
    this.scale = scale;
    this.midX = (this.g.cols * CW) / 2;
    this.midY = (this.g.rows * CH) / 2;
    this.cy = Math.cos(yaw); this.sy_ = Math.sin(yaw);
    this.cx = Math.cos(pitch); this.sx_ = Math.sin(pitch);
    this.cz = Math.cos(roll); this.sz_ = Math.sin(roll);
    this.z.fill(1e9);
  }

  /** World point -> screen pixel (virtual) in out[0], out[1]; out[2] = depth (smaller is nearer). Returns shrink factor. */
  project(x: number, y: number, z: number, cx = 0, cy = 0, cz = 0): number {
    x -= cx; y -= cy; z -= cz;
    // yaw (about y), pitch (about x), roll (about z)
    let x1 = this.cy * x + this.sy_ * z;
    let z1 = -this.sy_ * x + this.cy * z;
    const y1 = this.cx * y - this.sx_ * z1;
    const z2 = this.sx_ * y + this.cx * z1;
    const x2 = this.cz * x1 - this.sz_ * y1;
    const y2 = this.sz_ * x1 + this.cz * y1;
    x1 = x2;
    const depth = this.camD + z2;
    const shrink = depth > 0.2 ? (this.scale * this.camD) / depth : 0;
    this.out[0] = this.midX + shrink * x1;
    this.out[1] = this.midY - shrink * y2;
    this.out[2] = z2;
    return shrink;
  }

  viewNormalZ(nx: number, ny: number, nz: number) {
    return this.cx * (this.cy * nz - this.sy_ * nx) + this.sx_ * ny;
  }

  /** Put one letter at a screen pixel if it is nearer than what is there. */
  put(px: number, py: number, depth: number, glyph: number, r: number, gr: number, b: number): boolean {
    const c = Math.floor(px / CW), rr = Math.floor(py / CH);
    const g = this.g;
    if (c < 0 || rr < 0 || c >= g.cols || rr >= g.rows) return false;
    const i = rr * g.cols + c;
    if (depth >= this.z[i]) return false;
    this.z[i] = depth;
    if (this.trackTags) this.tag[i] = this.curTag;
    g.glyph[i] = glyph;
    g.ink[i * 3] = r < 1 ? r : 1; g.ink[i * 3 + 1] = gr < 1 ? gr : 1; g.ink[i * 3 + 2] = b < 1 ? b : 1;
    return true;
  }

  /** Splat a lit surface point: brightness picks the letter, colour is scaled by brightness. */
  splat(x: number, y: number, z: number, lum: number, r: number, gr: number, b: number, cx = 0, cy = 0, cz = 0) {
    const sh = this.project(x, y, z, cx, cy, cz);
    if (sh === 0) return;
    const l = lum < 0 ? 0 : lum > 1 ? 1 : lum;
    const gi = this.surfaceGlyph(l);
    const k = 0.30 + 0.78 * l;
    this.put(this.out[0], this.out[1], this.out[2], gi, r * k, gr * k, b * k);
  }

  protected surfaceGlyph(lum: number) {
    return RAMP_G[Math.floor((1 - lum) * (RAMP_G.length - 1) * 0.92)];
  }

  /** A stroke between two world points, drawn with the slash that follows its direction on the screen. */
  stroke(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, gr: number, b: number, cx = 0, cy = 0, cz = 0, glyph = -1) {
    const s0 = this.project(x0, y0, z0, cx, cy, cz);
    const ax = this.out[0], ay = this.out[1], az = this.out[2];
    const s1 = this.project(x1, y1, z1, cx, cy, cz);
    if (s0 === 0 || s1 === 0) return;
    const bx = this.out[0], by = this.out[1], bz = this.out[2];
    const dx = bx - ax, dy = by - ay;
    const n = Math.min(160, Math.max(1, Math.ceil(Math.max(Math.abs(dx) / CW, Math.abs(dy) / CH) * 1.5)));
    const gl = glyph >= 0 ? glyph : lineGlyph(dx, dy);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.put(ax + dx * t, ay + dy * t, az + (bz - az) * t - 0.02, gl, r, gr, b);
    }
  }
}

/** Which of | - / \ lies closest to a direction on the screen (judged in cells, not pixels). */
export function lineGlyph(dx: number, dy: number): number {
  dx /= CW; dy /= CH;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ay > 2 * ax) return G.pipe;
  if (ax > 2 * ay) return G.dash;
  return dx * dy < 0 ? G.slash : G.back;
}
