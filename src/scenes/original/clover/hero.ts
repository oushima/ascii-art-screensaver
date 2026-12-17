// Original scene for this project (not derived from any other work).
//
// A four-leaf clover: a curved stalk rooted in the meadow, a crown of four heart-shaped leaflets that
// sways on a spring driven by the breeze, trembles in gusts, carries dew drops, and now and then has a
// golden glint run along its rims. Also used, smaller, for the rare lucky clovers of a wide meadow.
import { Raster, G } from '../../dragon/raster.js';
import { TAU, clamp, mulberry32, glyphId } from '../../kit/math.js';
import { LeafPainter, HERO_PAL, type LeafPalette } from './plant.js';
import { LOOP, W, SpringSway, gust, since } from './wind.js';

const G_O = glyphId('o'), G_BANG = glyphId('!'), G_COLON = glyphId(':'), G_APOS = glyphId("'"), G_COMMA = glyphId(',');

export interface CloverOpts {
  x: number; z: number; ground: number;
  height: number; // stalk height
  leaf: number; // leaflet length
  leaves: number; // 3 or 4
  seed: number;
  pal?: LeafPalette;
  bright?: number;
  detail?: number;
  hero?: boolean; // dew, rolling drop, golden runs
  nod?: number; // how far the crown faces up
}

/** Roll about z, then nod about x (tips the face up), then yaw about y. */
function rot(cr: number, sr: number, cn: number, sn: number, cyw: number, syw: number, x: number, y: number, z: number, out: Float64Array) {
  const x1 = cr * x - sr * y, y1 = sr * x + cr * y, z1 = z;
  const y2 = cn * y1 - sn * z1, z2 = sn * y1 + cn * z1;
  out[0] = cyw * x1 + syw * z2; out[1] = y2; out[2] = -syw * x1 + cyw * z2;
}

export class Clover {
  private leaf = new LeafPainter();
  private sway: SpringSway;
  private sway2: SpringSway;
  private jit: Float64Array;
  private drops: Float64Array; // leaflet, a, b, size
  private sparkT: Float64Array; // start times of golden runs
  private dropT: number; private dropLeaf: number;
  private bow: number; private tilt: number; private turn: number;
  readonly pal: LeafPalette;
  /** Screen position of the crown (pixels), for the light it throws on its neighbours. */
  crownX = 0; crownY = 0;
  // a firefly lights the leaves
  warmX = 0; warmY = 0; warmK = 0;

  constructor(private o: CloverOpts) {
    const rnd = mulberry32(o.seed);
    this.pal = o.pal ?? HERO_PAL;
    this.sway = new SpringSway(o.x, 2.4 + rnd() * 0.8, 0.22);
    this.sway2 = new SpringSway(o.x + 3.1, 1.3 + rnd() * 0.4, 0.3);
    this.jit = new Float64Array(o.leaves * 3);
    for (let k = 0; k < o.leaves; k++) {
      this.jit[k * 3] = (rnd() - 0.5) * 0.16; // angle
      this.jit[k * 3 + 1] = 0.93 + rnd() * 0.14; // size
      this.jit[k * 3 + 2] = rnd() * TAU; // flutter phase
    }
    this.bow = (rnd() - 0.5) * 0.5;
    this.tilt = 0.5 + rnd() * 0.15;
    this.turn = (rnd() - 0.5) * 0.5;
    const nd = o.hero ? 9 : 0;
    this.drops = new Float64Array(nd * 4);
    for (let i = 0; i < nd; i++) {
      this.drops[i * 4] = i % o.leaves;
      this.drops[i * 4 + 1] = (rnd() - 0.5) * 1.2;
      this.drops[i * 4 + 2] = -0.4 + rnd() * 1.2;
      this.drops[i * 4 + 3] = rnd();
    }
    const ns = o.hero ? 4 : o.leaves === 4 ? 1 : 0;
    this.sparkT = new Float64Array(ns);
    for (let i = 0; i < ns; i++) this.sparkT[i] = ((i + 0.15 + rnd() * 0.5) / ns) * LOOP;
    this.dropT = LOOP * (0.55 + rnd() * 0.1);
    this.dropLeaf = 2;
  }

  // per-frame crown frame
  private e1 = new Float64Array(3); private e2 = new Float64Array(3); private nn = new Float64Array(3);
  private c = new Float64Array(3);

  draw(r: Raster, t: number, camX: number, camY: number, cellWorld: number) {
    const o = this.o;
    const sc = o.leaf / 0.78;
    // sway: spring response to the breeze plus the gust that is passing
    const gu = gust(o.x, t - 0.45);
    const sw = this.sway.at(t) + 0.75 * gu;
    const sw2 = this.sway2.at(t);
    const dx = (0.2 * sw + 0.05) * Math.max(o.height / 2.4, 0.4) * 1.1; // small clovers sway visibly too
    const dz = 0.07 * sw2 * (o.height / 2.4);
    const bx = o.x, by = o.ground - (o.hero ? 0.6 : 0), bz = o.z; // the hero's root is out of sight below the frame
    const cx = bx + dx + this.bow * 0.15 * o.height / 2.4, cy = o.ground + o.height - Math.abs(dx) * 0.25, cz = bz + dz;
    this.c[0] = cx; this.c[1] = cy; this.c[2] = cz;
    // crown frame: faces the viewer, tilted up; rolls with the lean, nods with the second mode
    const roll = -0.32 * sw - 0.05 + 0.04 * Math.sin(7 * W * t + o.seed);
    const nod = (o.nod ?? this.tilt) + 0.12 * sw2 + 0.05 * gu;
    const yaw = this.turn + 0.1 * Math.sin(2 * W * t + o.seed * 0.3) + 0.08 * sw2;
    const cr = Math.cos(roll), sr = Math.sin(roll), cn = Math.cos(nod), sn = Math.sin(nod), cyw = Math.cos(yaw), syw = Math.sin(yaw);
    // E1 = right, E2 = up in the crown plane, N = towards the viewer
    rot(cr, sr, cn, sn, cyw, syw, 1, 0, 0, this.e1); rot(cr, sr, cn, sn, cyw, syw, 0, 1, 0, this.e2); rot(cr, sr, cn, sn, cyw, syw, 0, 0, -1, this.nn);
    // stalk: a quadratic curve from the root to the back of the crown
    const tx = cx - this.nn[0] * 0.04 * sc, ty = cy - this.nn[1] * 0.04 * sc, tz = cz - this.nn[2] * 0.04 * sc;
    const mx = bx + dx * 0.6 + 0.05 * sw2 * sc + this.bow * 0.3 * sc, my = by + (o.height + (o.hero ? 0.6 : 0)) * 0.5, mz = bz + dz * 0.3;
    this.drawStalk(r, t, bx, by, bz, mx, my, mz, tx, ty, tz, 0.032 * Math.max(0.5, sc), camX, camY, cellWorld);
    // leaflets
    const lp = this.leaf;
    lp.camX = camX; lp.camY = camY; lp.pal = this.pal; lp.bright = o.bright ?? 1; lp.detail = o.detail ?? 2;
    lp.nLeaves = o.leaves; lp.cloudPh = -4 * W * t; lp.warmX = this.warmX; lp.warmY = this.warmY; lp.warmK = this.warmK;
    // golden run
    lp.sparkHead = -1; lp.sparkAmp = 0;
    for (let i = 0; i < this.sparkT.length; i++) {
      const d = since(t, this.sparkT[i]);
      const dur = 6.5;
      if (d < dur) {
        lp.sparkHead = (d / dur) * (o.leaves + 0.6) - 0.3;
        lp.sparkAmp = clamp(d / 0.6, 0, 1) * clamp((dur - d) / 1.2, 0, 1);
        lp.sparkSeed = i;
      }
    }
    const n = o.leaves;
    const e1 = this.e1, e2 = this.e2, nn = this.nn;
    const step = cellWorld * 0.5 * ((7 + cz) / 7);
    for (let k = 0; k < n; k++) {
      const th = (n === 4 ? Math.PI / 4 : Math.PI / 2) + (k * TAU) / n + this.jit[k * 3];
      const flutter = 0.05 * Math.sin(11 * W * t + this.jit[k * 3 + 2]) + 0.04 * Math.sin(17 * W * t + 2 * this.jit[k * 3 + 2])
        + 0.1 * gu * Math.sin(150 * W * t + k * 1.9);
      const lift = 0.28 + flutter;
      const c0 = Math.cos(th), s0 = Math.sin(th), cl = Math.cos(lift), sl = Math.sin(lift);
      // in-plane out and side
      const ox = c0 * e1[0] + s0 * e2[0], oy = c0 * e1[1] + s0 * e2[1], oz = c0 * e1[2] + s0 * e2[2];
      lp.sx = -s0 * e1[0] + c0 * e2[0]; lp.sy = -s0 * e1[1] + c0 * e2[1]; lp.sz = -s0 * e1[2] + c0 * e2[2];
      // lift the leaflet out of the plane, towards the viewer
      lp.ox = ox * cl + nn[0] * sl; lp.oy = oy * cl + nn[1] * sl; lp.oz = oz * cl + nn[2] * sl;
      lp.ux = nn[0] * cl - ox * sl; lp.uy = nn[1] * cl - oy * sl; lp.uz = nn[2] * cl - oz * sl;
      const L = o.leaf * this.jit[k * 3 + 1];
      lp.L = L; lp.Wd = L * 0.36;
      lp.fold = 0.1 + 0.05 * Math.sin(5 * W * t + k); lp.droop = -0.14;
      lp.cx = cx + lp.ox * 0.025 * sc; lp.cy = cy + lp.oy * 0.025 * sc; lp.cz = cz + lp.oz * 0.025 * sc;
      lp.leafIndex = k;
      lp.draw(r, step);
      if (o.hero) this.drawDrops(r, t, k, camX, camY);
    }
    // the knot where the leaflets meet
    r.project(cx, cy, cz, camX, camY, 0);
    this.crownX = r.out[0]; this.crownY = r.out[1];
    r.put(r.out[0], r.out[1], r.out[2] - 0.03, G.at, 0.25 * (o.bright ?? 1), 0.55 * (o.bright ?? 1), 0.25 * (o.bright ?? 1));
  }

  private drawStalk(r: Raster, t: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, rad: number, camX: number, camY: number, cellWorld: number) {
    // a thin stalk reads best as lines: a lit edge on the key-light side, a dim one in shadow, and
    // (when it is wide enough on screen) a body between them
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0) + Math.hypot(x2 - x1, y2 - y1, z2 - z1);
    const segs = clamp(Math.ceil(len / (cellWorld * 3)), 4, 40);
    const bright = this.o.bright ?? 1;
    const wide = (2 * rad) / cellWorld; // width in rows
    let px = x0, py = y0, pz = z0;
    for (let i = 1; i <= segs; i++) {
      const u = i / segs, v = 1 - u;
      const nx = v * v * x0 + 2 * u * v * x1 + u * u * x2;
      const ny = v * v * y0 + 2 * u * v * y1 + u * u * y2;
      const nz = v * v * z0 + 2 * u * v * z1 + u * u * z2;
      const up = 0.45 + 0.55 * u; // darker near the ground
      const rr = rad * (1 - 0.2 * u);
      const k = bright * up;
      if (wide > 1.2) {
        r.stroke(px - rr, py, pz, nx - rr, ny, nz, 0.3 * k, 0.75 * k, 0.32 * k, camX, camY, 0);
        r.stroke(px + rr, py, pz + 0.001, nx + rr, ny, nz + 0.001, 0.05 * k, 0.28 * k, 0.12 * k, camX, camY, 0);
        if (wide > 2.4) r.stroke(px, py, pz + 0.002, nx, ny, nz + 0.002, 0.1 * k, 0.45 * k, 0.18 * k, camX, camY, 0);
      } else {
        r.stroke(px, py, pz, nx, ny, nz, 0.2 * k, 0.62 * k, 0.26 * k, camX, camY, 0);
      }
      px = nx; py = ny; pz = nz;
    }
    // moonlight glints sliding up the stalk as it sways (three of them, two climbs each per loop)
    if (this.o.hero) {
      for (let j = 0; j < 3; j++) {
        let u = j / 3 + (6 * t) / LOOP; u -= Math.floor(u);
        const v = 1 - u;
        const gx = v * v * x0 + 2 * u * v * x1 + u * u * x2 - rad * 0.8;
        const gy = v * v * y0 + 2 * u * v * y1 + u * u * y2;
        const gz = v * v * z0 + 2 * u * v * z1 + u * u * z2;
        if (r.project(gx, gy, gz, camX, camY, 0) === 0) continue;
        const k = bright * (0.5 + 0.5 * u);
        r.put(r.out[0], r.out[1], r.out[2] - 0.01, G_BANG, 0.5 * k, 0.95 * k, 0.75 * k);
        r.put(r.out[0], r.out[1] + 18, r.out[2] - 0.01, G_COLON, 0.25 * k, 0.6 * k, 0.45 * k);
      }
    }
  }

  /** Dew on leaflet k; one drop a loop rolls off the lower left leaflet and falls into the grass. */
  private drawDrops(r: Raster, t: number, k: number, camX: number, camY: number) {
    const lp = this.leaf;
    const nd = this.drops.length / 4;
    for (let i = 0; i < nd; i++) {
      if (this.drops[i * 4] !== k) continue;
      lp.point(this.drops[i * 4 + 1], this.drops[i * 4 + 2]);
      this.putDrop(r, t, lp.p[0] + lp.ux * 0.012, lp.p[1] + lp.uy * 0.012, lp.p[2] + lp.uz * 0.012, this.drops[i * 4 + 3], camX, camY);
    }
    if (k !== this.dropLeaf) return;
    const d = since(t, this.dropT);
    const roll = 3.2, fall = 1.6;
    if (d < roll) {
      const q = d / roll;
      const b = 0.15 + 1.0 * q * q * q; // starts slowly, speeds up
      lp.point(0.06 * Math.sin(q * 5), b);
      this.putDrop(r, t, lp.p[0] + lp.ux * 0.014, lp.p[1] + lp.uy * 0.014, lp.p[2] + lp.uz * 0.014, 0.9, camX, camY);
    } else if (d < roll + fall) {
      const f = d - roll;
      lp.point(0, 1.15);
      const x = lp.p[0] + f * 0.1, y = lp.p[1] - 4.9 * f * f * 0.5 - 0.3 * f, z = lp.p[2];
      if (r.project(x, y, z, camX, camY, 0) === 0) return;
      // a streak while it falls
      const sy0 = r.out[1];
      const gl = f < 0.12 ? G_O : G.pipe;
      r.put(r.out[0], sy0, r.out[2] - 0.05, gl, 0.7, 0.92, 1);
      if (f > 0.12) r.put(r.out[0], sy0 - 18, r.out[2] - 0.05, G_APOS, 0.3, 0.45, 0.55);
    } else if (d < roll + fall + 0.5) {
      // splash on the grass below: a few specks that fly out and fade
      const f = d - roll - fall;
      lp.point(0, 1.15);
      const x = lp.p[0] + fall * 0.1, y = lp.p[1] - 4.9 * fall * fall * 0.5 - 0.3 * fall, z = lp.p[2];
      for (let s = -1; s <= 1; s += 2) {
        if (r.project(x + s * f * 0.25, y + f * 0.3 - f * f * 1.2, z, camX, camY, 0) === 0) continue;
        r.put(r.out[0], r.out[1], r.out[2] - 0.05, f < 0.25 ? G_APOS : G_COMMA, 0.6 * (1 - f * 2), 0.8 * (1 - f * 2), 0.9 * (1 - f * 2));
      }
    }
  }

  private putDrop(r: Raster, t: number, x: number, y: number, z: number, ph: number, camX: number, camY: number) {
    if (r.project(x, y, z, camX, camY, 0) === 0) return;
    // a twinkle when the facet of the drop catches the key light as the leaf sways
    const tw = 0.5 + 0.5 * Math.sin(9 * W * t + ph * 40 + x * 6);
    const bright = tw > 0.93;
    r.put(r.out[0], r.out[1], r.out[2] - 0.03, bright ? G.star : G_O, 0.62 + 0.38 * tw, 0.86 + 0.14 * tw, 1.0);
  }
}
