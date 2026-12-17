// Original scene for this project (not derived from any other work).
// The hall of metal: polished steel poles at several depths with travelling glints and reflections in a
// dark polished floor, bronze chains (the monkey's holds) that swing with it, a gong on a stand that
// rings with a pulse and a spray of sparks and coins when the monkey kicks off it, coins tumbling
// through the air, thin blades of light and a few cold stars. The world repeats every D units in x.
import { Sculpt, rampGlyph, hashi, lineGlyph, CW, CH } from '../zodiac-rabbit/sculpt.js';
import { Route, LOOP } from './route.js';
import { glyphId, mulberry32, clamp, TAU } from '../../kit/math.js';

const W = TAU / LOOP;
const GL = { dot: glyphId('.'), colon: glyphId(':'), star: glyphId('*'), plus: glyphId('+'), o: glyphId('o'), O: glyphId('O'), zero: glyphId('0'), at: glyphId('@'), pipe: glyphId('|'), dash: glyphId('-'), under: glyphId('_'), eq: glyphId('='), one: glyphId('1'), quote: glyphId("'"), lp: glyphId('('), rp: glyphId(')'), bang: glyphId('!') };

export function wrapD(dx: number, D: number) { return dx - D * Math.floor(dx / D + 0.5); }

interface Pole { x: number; z: number; w: number; ph: number }
interface DGong { x: number; z: number; y: number; r: number; ph: number }

export class Hall {
  private poles: Pole[] = [];
  private dg: DGong[] = [];
  private coins: Float32Array; private nCoin: number;
  private shards: Float32Array; private nShard: number;
  private sparks: Float32Array; private nSpark = 60;
  private burst: Float32Array; private nBurst = 26;
  private stars: Float32Array;
  private c3 = new Float64Array(3); private o3 = new Float64Array(3); private c4 = new Float64Array(3);
  private decor: Float32Array; private nDecor: number;
  private kx: number; // floor shimmer wave number that fits the world period (no seam at the loop wrap)

  constructor(readonly D: number, readonly route: Route, seed: number, cols: number, rows: number) {
    const rnd = mulberry32((seed | 0) ^ 0x6e7a1);
    this.kx = (TAU * Math.max(1, Math.round((2.1 * D) / TAU))) / D;
    // poles: a far row and a nearer, sparser row; none in front of the hero's plane
    const addRow = (z0: number, spacing: number, w: number) => {
      const n = Math.max(2, Math.round(D / spacing));
      for (let i = 0; i < n; i++) this.poles.push({ x: ((i + 0.15 + 0.7 * rnd()) * D) / n, z: z0 + rnd() * 1.2, w: w * (0.8 + 0.4 * rnd()), ph: rnd() * TAU });
    };
    addRow(5.5, 1.3, 0.09);
    addRow(2.4, 2.6, 0.08);
    // background gongs hanging in the far row
    const ng = Math.max(1, Math.round(D / 5));
    for (let i = 0; i < ng; i++) this.dg.push({ x: ((i + 0.3 + 0.4 * rnd()) * D) / ng, z: 3.5 + rnd() * 2, y: 1.6 + rnd() * 1.2, r: 0.35 + 0.25 * rnd(), ph: rnd() * TAU });
    // decorative chains between the poles, swaying
    this.nDecor = Math.max(2, Math.round(D / 3.2));
    this.decor = new Float32Array(this.nDecor * 5);
    for (let i = 0; i < this.nDecor; i++) { const d = this.decor; d[i * 5] = rnd() * D; d[i * 5 + 1] = 1.0 + rnd() * 3; d[i * 5 + 2] = 1.2 + rnd() * 1.6; d[i * 5 + 3] = rnd() * TAU; d[i * 5 + 4] = 1 + Math.floor(rnd() * 3); }
    // coins tumbling through the air (periodic paths)
    this.nCoin = Math.max(14, Math.round(D * 4.5));
    this.coins = new Float32Array(this.nCoin * 7);
    for (let i = 0; i < this.nCoin; i++) {
      const c = this.coins;
      c[i * 7] = rnd() * D; c[i * 7 + 1] = -1.2 + rnd() * 6; c[i * 7 + 2] = 2 + Math.floor(rnd() * 4); c[i * 7 + 3] = rnd(); c[i * 7 + 4] = rnd() * TAU; c[i * 7 + 5] = 4 + Math.floor(rnd() * 10); c[i * 7 + 6] = rnd();
    }
    // blades of light: fast diagonal streaks
    this.nShard = Math.max(3, Math.round(D * 0.8));
    this.shards = new Float32Array(this.nShard * 5);
    for (let i = 0; i < this.nShard; i++) { const s = this.shards; s[i * 5] = rnd() * D; s[i * 5 + 1] = rnd() * LOOP; s[i * 5 + 2] = 0.5 + rnd() * 2.8; s[i * 5 + 3] = -1 + rnd() * 5; s[i * 5 + 4] = rnd() < 0.5 ? -1 : 1; }
    this.sparks = new Float32Array(this.nSpark * 4);
    for (let i = 0; i < this.nSpark; i++) { const s = this.sparks; const a = Math.PI * (0.1 + 0.8 * rnd()); const v = 1.5 + 3.2 * rnd(); s[i * 4] = Math.cos(a) * v; s[i * 4 + 1] = Math.sin(a) * v; s[i * 4 + 2] = (rnd() - 0.5) * 1.5; s[i * 4 + 3] = 0.6 + 0.8 * rnd(); }
    this.burst = new Float32Array(this.nBurst * 5);
    for (let i = 0; i < this.nBurst; i++) { const b = this.burst; const a = Math.PI * (0.15 + 0.7 * rnd()); const v = 1.2 + 2.2 * rnd(); b[i * 5] = Math.cos(a) * v; b[i * 5 + 1] = Math.sin(a) * v; b[i * 5 + 2] = (rnd() - 0.5) * 2; b[i * 5 + 3] = 6 + rnd() * 14; b[i * 5 + 4] = rnd(); }
    const ns = Math.round((cols * rows) / 220);
    this.stars = new Float32Array(ns * 3);
    for (let i = 0; i < ns; i++) { this.stars[i * 3] = rnd(); this.stars[i * 3 + 1] = rnd() * 0.6; this.stars[i * 3 + 2] = rnd(); }
  }

  /** Time since the gong was struck (loop time), or -1. */
  sinceHit(tt: number) { const d = tt - this.route.gong.hit; return d >= 0 && d < 8 ? d : -1; }

  // ---------------------------------------------------------------- chains
  /** A chain of links from a world anchor to an end point; face-on links alternate with edge-on ones. */
  private chain(sc: Sculpt, x0: number, y0: number, x1: number, y1: number, z: number, t: number, bright: number, held: number, key: number) {
    const c3 = this.c3, o = this.o3, r = sc.r;
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    void len;
    const n0 = Math.ceil(Math.max(Math.abs(dx) * sc.scale / CW, Math.abs(dy) * sc.scale / CH) * 1.1);
    const n = Math.max(2, Math.min(400, n0));
    sc.toCam(x0, y0, z, c3);
    if (!sc.scr(c3[0], c3[1], c3[2], o)) return;
    const ax = o[0], ay = o[1];
    sc.toCam(x1, y1, z, c3);
    if (!sc.scr(c3[0], c3[1], c3[2], o)) return;
    const bx = o[0], by = o[1], bz = c3[2];
    const edge = lineGlyph(bx - ax, by - ay);
    const pxLen = Math.hypot(bx - ax, by - ay);
    const stepPx = pxLen / n;
    const glintPos = ((t * W * 3 + key * 0.7) / TAU) % 1;
    for (let i = 0; i <= n; i++) {
      const q = i / n;
      const px = ax + (bx - ax) * q, py = ay + (by - ay) * q;
      const face = (i % 3) === 0;
      let lum = (0.45 + 0.25 * Math.sin(q * 9 + t * W * 6 + key)) * bright;
      const gd = Math.abs(q - glintPos);
      const glint = gd < 0.06 ? (1 - gd / 0.06) : 0;
      lum += glint * 0.8 * bright;
      let gl = face ? GL.zero : edge;
      void stepPx;
      if (glint > 0.6) gl = GL.star;
      r.put(px, py, bz, gl, (0.95 * lum + 0.3 * glint), (0.72 * lum + 0.3 * glint), (0.45 * lum + 0.35 * glint));
    }
    // the grip ring at the end
    r.put(bx, by + CH * 0.6, bz - 0.001, GL.O, 1.0 * bright * (0.7 + 0.3 * held), 0.85 * bright, 0.55 * bright);
  }

  drawChains(sc: Sculpt, t: number, camX: number) {
    const R = this.route;
    const h2 = this.c4;
    const vis = ((sc.r.g.cols * CW) / 2 / sc.scale) + 1.5;
    for (let i = 0; i < R.n; i++) {
      const hd = R.holds[i];
      const x = camX + wrapD(hd.ax - camX, this.D);
      if (Math.abs(x - camX) > vis) continue;
      const ph = R.chainAngle(i, t);
      h2[0] = x + Math.sin(ph) * hd.len; h2[1] = hd.ay - Math.cos(ph) * hd.len;
      this.chain(sc, x, hd.ay, h2[0], h2[1], hd.z + 0.02, t, 1.0, 1, hd.ax);
    }
    // decorative chains further back
    for (let i = 0; i < this.nDecor; i++) {
      const d = this.decor;
      const z = d[i * 5 + 1];
      const x = camX + wrapD(d[i * 5] - camX, this.D);
      if (Math.abs(x - camX) > vis * (1 + z / 7)) continue;
      const L = d[i * 5 + 2];
      const sw = 0.12 * Math.sin(W * d[i * 5 + 4] * 3 * t + d[i * 5 + 3]);
      this.chain(sc, x, 5.2, x + Math.sin(sw) * L, 5.2 - Math.cos(sw) * L, z, t, clamp(0.7 - z * 0.1, 0.25, 0.6), 0, d[i * 5]);
    }
  }

  // ---------------------------------------------------------------- poles, floor
  /** A vertical polished pole in screen space: dark body, a hard specular stripe, a travelling glint. */
  private pole(sc: Sculpt, x: number, z: number, w: number, ph: number, t: number, bright: number, y0: number, y1: number) {
    const c3 = this.c3, o = this.o3, r = sc.r;
    sc.toCam(x, y1, z, c3);
    const k = sc.scr(c3[0], c3[1], c3[2], o);
    if (!k) return;
    const tx = o[0], ty = o[1], tz = c3[2];
    sc.toCam(x, y0, z, c3);
    sc.scr(c3[0], c3[1], c3[2], o);
    const bx = o[0], by = o[1];
    const half = Math.max(CW * 0.5, w * k);
    if (tx + half < -CW || tx - half > r.g.cols * CW + CW) return;
    const c0 = Math.floor((tx - half) / CW), c1 = Math.floor((tx + half) / CW);
    const r0 = Math.max(0, Math.floor(Math.min(ty, by) / CH)), r1 = Math.min(r.g.rows - 1, Math.floor(Math.max(ty, by) / CH));
    const gy = 0.5 + 0.5 * Math.sin(W * 2 * t + ph); // the glint travels up and down
    const glintRow = r0 + (r1 - r0) * gy;
    for (let rr = r0; rr <= r1; rr++) {
      const gdist = Math.abs(rr - glintRow);
      const glint = gdist < 3 ? 1 - gdist / 3 : 0;
      for (let c = c0; c <= c1; c++) {
        if (c < 0 || c >= r.g.cols) continue;
        const s = c1 === c0 ? 0 : ((c - c0) / (c1 - c0)) * 2 - 1;
        // the highlight sits on one whole column, so even a two-cell pole carries a crisp stripe
        const hc = c0 + Math.round((c1 - c0) * 0.3);
        const spec = c === hc ? 1 : Math.abs(c - hc) === 1 ? 0.3 : 0;
        const rim = s > 0.7 ? 0.35 : 0;
        let lum = (0.12 + 0.75 * spec + rim + glint * 0.6 * (spec + 0.3)) * bright;
        // polished steel: line glyphs only, heavier where the highlight runs
        let gl = spec > 0.6 ? GL.pipe : Math.abs(s) > 0.75 ? GL.pipe : lum > 0.2 ? GL.colon : GL.dot;
        if (spec > 0.85 && lum > 0.6) gl = GL.bang;
        if (glint > 0.7 && spec > 0.5) gl = GL.star;
        lum = clamp(lum, 0, 1.2);
        r.put((c + 0.5) * CW, (rr + 0.5) * CH, tz + Math.abs(s) * 0.01, gl, (0.55 + 0.3 * spec) * lum, (0.66 + 0.3 * spec) * lum, (0.85 + 0.15 * spec) * lum);
      }
    }
  }

  drawPoles(sc: Sculpt, t: number, camX: number, floorRow: number) {
    const vis = (sc.r.g.cols * CW) / 2 / sc.scale + 0.5;
    for (const p of this.poles) {
      const x = camX + wrapD(p.x - camX, this.D);
      if (Math.abs(x - camX) > vis * (sc.camD + p.z) / sc.camD + 0.3) continue;
      const br = clamp(1.05 - p.z * 0.1, 0.4, 0.85);
      this.pole(sc, x, p.z, p.w, p.ph, t, br, 0, 6);
      // reflection in the floor: the same pole mirrored, dim and broken by ripples
      this.reflection(sc, x, p.z, p.w, t, br * 0.3, floorRow);
    }
    // background gongs
    for (const g of this.dg) {
      const x = camX + wrapD(g.x - camX, this.D);
      if (Math.abs(x - camX) > vis * (sc.camD + g.z) / sc.camD + 1) continue;
      const sw = 0.15 * Math.sin(W * 2 * t + g.ph);
      this.gong(sc, x, g.y, g.z, g.r, t, 0.38, -1, sw, g.ph);
    }
  }

  private reflection(sc: Sculpt, x: number, z: number, w: number, t: number, bright: number, floorRow: number) {
    const c3 = this.c3, o = this.o3, r = sc.r;
    sc.toCam(x, 0, z, c3);
    const k = sc.scr(c3[0], c3[1], c3[2], o);
    if (!k) return;
    const fx = o[0], fy = o[1], fz = c3[2];
    sc.toCam(x, -1.4, z, c3);
    sc.scr(c3[0], c3[1], c3[2], o);
    const ey = o[1];
    const half = Math.max(CW * 0.5, w * k);
    const r0 = Math.max(floorRow, Math.floor(fy / CH)), r1 = Math.min(r.g.rows - 1, Math.floor(ey / CH));
    for (let rr = r0; rr <= r1; rr++) {
      const fade = 1 - (rr - r0) / Math.max(1, r1 - r0);
      const wob = Math.sin(rr * 1.7 + W * 9 * t) * 0.6 * CW;
      const c = Math.floor((fx + wob) / CW);
      const tick = Math.floor(t * 3 + hashi(c, rr)) % (LOOP * 3);
      if (hashi(c * 3 + rr, tick) < 0.3) continue;
      const k2 = bright * fade;
      for (let cc = Math.floor((fx + wob - half) / CW); cc <= Math.floor((fx + wob + half) / CW); cc++) r.put((cc + 0.5) * CW, (rr + 0.5) * CH, fz + 50, cc === c ? GL.pipe : GL.colon, 0.6 * k2, 0.75 * k2, 1.0 * k2);
    }
  }

  /** The polished floor: sparse cold streaks that slide as the camera moves. */
  drawFloor(sc: Sculpt, t: number, camX: number, camY: number, pitch: number) {
    const g = sc.r.g, z = sc.r.z;
    const cols = g.cols, rows = g.rows;
    const cxp = Math.cos(pitch), sxp = Math.sin(pitch);
    const k = sc.scale * sc.camD;
    const horizonY = -sxp / cxp;
    for (let rr = 0; rr < rows; rr++) {
      const Y = (sc.midY - (rr + 0.5) * CH) / k;
      const den = cxp * Y + sxp;
      if (Y >= horizonY - 1e-4 || den >= -1e-6) continue;
      const depth = (sxp * sc.camD - camY) / den;
      if (depth <= 0.2) continue;
      const zw = -sxp * Y * depth + cxp * (depth - sc.camD);
      if (zw > 10) continue;
      const fade = clamp(1 - (zw + 1) / 11, 0, 1);
      const colW = (CW * depth) / k;
      const nx = Math.max(8, Math.round(this.D / (colW * 1.5)));
      const gx = this.D / nx;
      const zq = Math.round(zw * 9);
      for (let c = 0; c < cols; c++) {
        const i = rr * cols + c;
        if (z[i] < 1e8) continue;
        const X = ((c + 0.5) * CW - sc.midX) / k;
        const xw = X * depth + camX;
        const fxx = xw / gx;
        const xi0 = Math.floor(fxx);
        const xi = ((xi0 % nx) + nx) % nx;
        const h = hashi(xi, zq);
        if (h > 0.09 * fade + 0.01) continue;
        const sh = 0.5 + 0.5 * Math.sin(W * 5 * t + xw * this.kx + zw * 1.3);
        const lum = (0.1 + 0.35 * sh) * fade;
        g.glyph[i] = sh > 0.85 ? GL.eq : h < 0.05 ? GL.under : GL.dash;
        g.ink[i * 3] = 0.5 * lum; g.ink[i * 3 + 1] = 0.62 * lum; g.ink[i * 3 + 2] = 0.95 * lum;
        z[i] = 1e7;
      }
    }
  }

  // ---------------------------------------------------------------- gong
  /** A gong disc facing the viewer: engraved rings, a centre boss, a sweeping highlight; struck: flash and shimmer. */
  gong(sc: Sculpt, x: number, y: number, z: number, R: number, t: number, bright: number, since: number, swing: number, ph: number) {
    const c3 = this.c3, o = this.o3, r = sc.r;
    sc.toCam(x, y, z, c3);
    const k = sc.scr(c3[0], c3[1], c3[2], o);
    if (!k) return;
    const cx = o[0], cy = o[1], cz = c3[2];
    const rx = R * k, ry = R * k * Math.max(0.2, Math.cos(swing));
    const c0 = Math.floor((cx - rx) / CW), c1 = Math.floor((cx + rx) / CW);
    const r0 = Math.floor((cy - ry) / CH), r1 = Math.floor((cy + ry) / CH);
    if (c1 < 0 || c0 >= r.g.cols || r1 < 0 || r0 >= r.g.rows) return;
    const hl = W * 4 * t + ph; // the highlight sweeps around
    const struck = since >= 0 ? Math.exp(-2.2 * since) : 0;
    const shim = since >= 0 ? Math.exp(-0.9 * since) : 0;
    for (let rr = Math.max(0, r0); rr <= Math.min(r.g.rows - 1, r1); rr++) {
      const vy = ((rr + 0.5) * CH - cy) / ry;
      for (let c = Math.max(0, c0); c <= Math.min(r.g.cols - 1, c1); c++) {
        const vx = ((c + 0.5) * CW - cx) / rx;
        const u2 = vx * vx + vy * vy;
        if (u2 > 1) continue;
        const u = Math.sqrt(u2);
        const ang = Math.atan2(vy, vx);
        // a polished disc: three engraved rings, a raised boss, a bright rim and a highlight that sweeps round
        const wob = shim * 0.04 * Math.sin(ang * 6 + since * 40);
        const ringD = Math.min(Math.abs(u - 0.36 - wob), Math.abs(u - 0.62 - wob), Math.abs(u - 0.82 - wob));
        const onRing = ringD < 0.55 / Math.max(3, ry / CH);
        const boss = u < 0.2 ? 1 - u / 0.2 : 0;
        const sweep = Math.pow(Math.max(0, Math.cos(ang - hl)), 6) * (u > 0.22 && u < 0.95 ? 1 : 0);
        const shade = 0.5 - 0.25 * (vx * 0.5 + vy * 0.8); // lit from the upper left
        let lum = 0.42 + 0.32 * shade + 0.45 * boss + 0.5 * sweep + 0.75 * struck * (1 - u * 0.5) - 0.12 * u * u;
        lum *= bright;
        let gl: number;
        if (u > 1 - 0.9 / Math.max(3, ry / CH)) gl = lineGlyph(-vy * ry, vx * rx);
        else if (onRing) { gl = lineGlyph(-vy * ry, vx * rx); lum *= 1.25; }
        else if (u < 0.08) gl = GL.O;
        else gl = rampGlyph(clamp(0.35 + lum * 0.65, 0, 0.97));
        const lc = clamp(lum, 0, 1.3);
        const white = clamp(sweep * 0.8 + struck * 0.8 + boss * 0.4, 0, 1);
        r.put((c + 0.5) * CW, (rr + 0.5) * CH, cz + u * 0.001, gl, (1.0 - 0.1 * white) * lc + 0.2 * white, (0.78 + 0.15 * white) * lc, (0.45 + 0.5 * white) * lc);
      }
    }
  }

  /** The hero gong on its stand, with the ring pulse, sparks and coins when struck. */
  drawGong(sc: Sculpt, t: number, camX: number) {
    const R = this.route, g = R.gong;
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const x = camX + wrapD(g.x - camX, this.D);
    const vis = (sc.r.g.cols * CW) / 2 / sc.scale + 2.5;
    if (Math.abs(x - camX) > vis) return;
    const since = this.sinceHit(tt);
    const swing = since >= 0 ? 0.55 * Math.exp(-1.1 * since) * Math.sin(5.5 * since) : 0.04 * Math.sin(W * 3 * t);
    this.gong(sc, x, g.y, g.z, g.r, t, 1.0, since, swing, 0);
    // hung from two long chains that run up out of the frame
    for (const sd of [-1, 1]) {
      const a = sd * 0.95;
      this.chain(sc, x + sd * 0.55, g.y + 3.6, x + Math.sin(a) * g.r, g.y + Math.cos(a) * g.r * Math.cos(swing), g.z + 0.01, t, 0.85, 0, sd);
    }
    if (since < 0) return;
    const c3 = this.c3, o = this.o3, r = sc.r;
    // ring pulses: two expanding rings in screen space
    sc.toCam(x, g.y, g.z, c3);
    const k = sc.scr(c3[0], c3[1], c3[2], o);
    if (k) {
      const cx = o[0], cy = o[1];
      for (let ring = 0; ring < 2; ring++) {
        const d = since - ring * 0.22;
        if (d < 0 || d > 1.8) continue;
        const rad = g.r * k * (1.05 + 2.6 * d);
        const fade = (1 - d / 1.8) * (1 - ring * 0.25);
        const nseg = Math.ceil((TAU * rad) / (CW * 0.7));
        for (let s = 0; s < nseg; s++) {
          const a = (s / nseg) * TAU;
          const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
          if (hashi(s, ring * 7 + Math.floor(d * 10)) < 0.35) continue;
          const gl = hashi(s, ring * 3 + 1) < 0.12 ? GL.star : lineGlyph(-Math.sin(a), Math.cos(a));
          r.put(px, py, c3[2] + 0.4, gl, 0.85 * fade, 0.9 * fade, 1.0 * fade);
        }
      }
    }
    // sparks from the contact point on the rim
    const sx = x, sy = g.y + g.r, sz = g.z - 0.05;
    for (let i = 0; i < this.nSpark; i++) {
      const s = this.sparks;
      const life = s[i * 4 + 3];
      if (since > life) continue;
      const vx = s[i * 4], vy = s[i * 4 + 1], vz = s[i * 4 + 2];
      const dr = (1 - Math.exp(-2.2 * since)) / 2.2;
      const px = sx + vx * dr, py = sy + vy * dr - 3.2 * since * since, pz = sz + vz * dr;
      sc.toCam(px, py, pz, c3);
      if (!sc.scr(c3[0], c3[1], c3[2], o)) continue;
      const cvx = vx * Math.exp(-2.2 * since), cvy = vy * Math.exp(-2.2 * since) - 6.4 * since;
      const f = 1 - since / life;
      const gl = Math.hypot(cvx, cvy) > 1.2 ? lineGlyph(cvx, -cvy) : f > 0.5 ? GL.star : GL.dot;
      r.put(o[0], o[1], c3[2] - 0.1, gl, 1.0 * f + 0.1, (0.9 * f + 0.05), (0.6 * f * f + 0.2 * f));
    }
    // coins thrown up by the hit
    for (let i = 0; i < this.nBurst; i++) {
      const b = this.burst;
      if (since > 2.6) break;
      const dr = (1 - Math.exp(-1.2 * since)) / 1.2;
      const px = sx + b[i * 5] * dr, py = sy + b[i * 5 + 1] * dr - 2.0 * since * since, pz = sz + b[i * 5 + 2] * dr;
      sc.toCam(px, py, pz, c3);
      if (!sc.scr(c3[0], c3[1], c3[2], o)) continue;
      this.coinGlyph(sc, o[0], o[1], c3[2] - 0.1, b[i * 5 + 3] * since + i, 1 - since / 2.6, b[i * 5 + 4]);
    }
  }

  private bar(sc: Sculpt, x0: number, x1: number, y: number, z: number, t: number) {
    const c3 = this.c3, o = this.o3, r = sc.r;
    sc.toCam(x0, y, z, c3);
    if (!sc.scr(c3[0], c3[1], c3[2], o)) return;
    const ax = o[0], ay = o[1], az = c3[2];
    sc.toCam(x1, y, z, c3);
    sc.scr(c3[0], c3[1], c3[2], o);
    const n = Math.ceil(Math.abs(o[0] - ax) / CW);
    const gx = ((W * 3 * t) / TAU) % 1;
    for (let i = 0; i <= n; i++) {
      const q = i / n;
      const gl = Math.abs(q - gx) < 0.05 ? 1 : 0;
      const lum = 0.55 + 0.4 * gl;
      r.put(ax + (o[0] - ax) * q, ay, az, gl ? GL.star : GL.eq, 0.7 * lum, 0.8 * lum, 1.0 * lum);
    }
  }

  // ---------------------------------------------------------------- coins, blades, stars
  /** A coin seen at spin phase s: face-on it is a bright O, edge-on a thin bar; gold or silver. */
  private coinGlyph(sc: Sculpt, px: number, py: number, pz: number, s: number, f: number, hue: number) {
    const c = Math.cos(s);
    const a = Math.abs(c);
    let gl: number, k: number;
    if (a > 0.92) { gl = GL.O; k = 1.0; } else if (a > 0.6) { gl = GL.zero; k = 0.8; } else if (a > 0.3) { gl = c > 0 ? GL.lp : GL.rp; k = 0.6; } else { gl = GL.pipe; k = 0.75; }
    const flash = a > 0.97 ? 0.4 : 0;
    k *= f;
    if (hue > 0.6) sc.r.put(px, py, pz, gl, (1.0 * k + flash), (0.85 * k + flash), (0.5 * k + flash));
    else sc.r.put(px, py, pz, gl, (0.82 * k + flash), (0.88 * k + flash), (1.0 * k + flash));
  }

  drawAir(sc: Sculpt, t: number, camX: number) {
    const tt = ((t % LOOP) + LOOP) % LOOP;
    const c3 = this.c3, o = this.o3, r = sc.r;
    const vis = (r.g.cols * CW) / 2 / sc.scale + 0.5;
    for (let i = 0; i < this.nCoin; i++) {
      const c = this.coins;
      const k = c[i * 7 + 2], P = LOOP / k;
      const ph = (tt / P + c[i * 7 + 3]) % 1;
      const z = c[i * 7 + 1];
      // drift down and sideways in a slow arc
      const y = 4.4 - 5.2 * ph + 0.25 * Math.sin(ph * TAU * 2 + c[i * 7 + 4]);
      const x0 = c[i * 7] + 0.6 * Math.sin(ph * TAU + c[i * 7 + 4]) + ph * 0.8;
      const x = camX + wrapD(x0 - camX, this.D);
      if (Math.abs(x - camX) > vis * (sc.camD + z) / sc.camD + 0.3) continue;
      sc.toCam(x, y, z, c3);
      if (!sc.scr(c3[0], c3[1], c3[2], o)) continue;
      const depthK = clamp(1.05 - z * 0.12, 0.25, 1);
      this.coinGlyph(sc, o[0], o[1], c3[2], W * c[i * 7 + 5] * 3 * t + c[i * 7 + 4], depthK * (y < 0 ? 0.3 : 0.85), c[i * 7 + 6]);
    }
    // blades of light: a bright head and a fading tail, crossing quickly
    for (let i = 0; i < this.nShard; i++) {
      const s = this.shards;
      const d = ((tt - s[i * 5 + 1]) % LOOP + LOOP) % LOOP;
      if (d > 1.2) continue;
      const dir = s[i * 5 + 4];
      const z = s[i * 5 + 3];
      const hx = s[i * 5] + dir * (d * 4.5 - 2.7), hy = s[i * 5 + 2] + 1.2 - d * 2.2;
      const x = camX + wrapD(hx - camX, this.D);
      for (let j = 0; j < 7; j++) {
        const px = x - dir * j * 0.07, py = hy + j * 0.034;
        sc.toCam(px, py, z, c3);
        if (!sc.scr(c3[0], c3[1], c3[2], o)) continue;
        const f = (1 - j / 7) * (1 - d / 1.2) * clamp(1.1 - z * 0.12, 0.3, 1);
        r.put(o[0], o[1], c3[2], j === 0 ? GL.star : dir > 0 ? glyphId('\\') : glyphId('/'), 0.85 * f + 0.1, 0.92 * f + 0.1, 1.0 * f + 0.15);
      }
    }
  }

  drawStars(sc: Sculpt, t: number) {
    const g = sc.r.g, z = sc.r.z;
    const st = this.stars;
    for (let s = 0; s < st.length; s += 3) {
      const x = (st[s] + 0.012 * Math.sin(2 * W * t + st[s + 2] * 40) + 2) % 1;
      const c = Math.floor(x * g.cols), rr = Math.floor(st[s + 1] * g.rows);
      const i = rr * g.cols + c;
      if (z[i] < 1e8) continue;
      const tw = 0.5 + 0.5 * Math.sin(t * W * (5 + Math.floor(st[s + 2] * 9)) + st[s + 2] * 40);
      g.glyph[i] = tw > 0.9 ? GL.plus : GL.dot;
      const k = 0.1 + 0.3 * tw;
      g.ink[i * 3] = 0.7 * k; g.ink[i * 3 + 1] = 0.8 * k; g.ink[i * 3 + 2] = 1.0 * k;
    }
  }
}
