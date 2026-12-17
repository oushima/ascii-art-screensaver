// Original scene for this project (not derived from any other work).
// Places kit: the moving cast. Boat meshes (bamboo raft, cruise boat, barge, junk, canopy boat, ferry) with
// wakes, tiny people and cormorants as unreadable silhouettes, bird flocks, lanterns (hanging and floating),
// car lights along roads, fireworks, drone light shows, kites, smoke and steam, rain, snow and falling
// leaves or petals. Everything is a function of loop time tt and of a seed; nothing keeps state between frames.
import { Canvas, GL, RAMP } from './canvas.js';
import { Camera } from './camera.js';
import { Tod } from './tod.js';
import { Lights, Mesh, mat } from './mesh.js';
import { Rings, addRing } from './water.js';
import { blob, glowPoint, line, stroke } from './draw.js';
import { TAU, clamp01, fract, ihash, noiseP } from './core.js';

// ---- boats ---------------------------------------------------------------------------------------------------
// Boat meshes are built along +z (bow at +z), centred at x = 0, waterline at y = 0. Draw with Mesh.draw and a yaw.

/** Bamboo raft: a row of 8-9 poles with an upturned bow (Li River). Length l metres. */
export function raftMesh(l = 9, poles = 9): Mesh {
  const m = new Mesh();
  const bam = mat([0.62, 0.55, 0.3], RAMP.timber, { wash: 0.1, shade: (f) => { f.glyph = f.uGlyph === GL.pipe ? GL.pipe : GL.eq; } });
  const pw = 0.13;
  for (let i = 0; i < poles; i++) {
    const x = (i - (poles - 1) / 2) * pw;
    // flat part and the raised bow
    m.quad([x - pw / 2, 0.15, -l / 2], [x + pw / 2, 0.15, -l / 2], [x + pw / 2, 0.15, l * 0.3], [x - pw / 2, 0.15, l * 0.3], bam);
    m.quad([x - pw / 2, 0.15, l * 0.3], [x + pw / 2, 0.15, l * 0.3], [x + pw / 2, 0.75, l / 2], [x - pw / 2, 0.75, l / 2], bam);
  }
  m.box(0, 0, 0, poles * pw, 0.15, l * 0.8, bam, 0, null);
  return m;
}
/** A river cruise boat: white hull, two decks with a band of windows and a canopy (lit at night). */
export function cruiseMesh(l = 40, w = 7, hullCol = [0.85, 0.85, 0.82], trim = [0.7, 0.15, 0.12]): Mesh {
  const m = new Mesh();
  const hull = mat(hullCol, RAMP.plaster, { wash: 0.12 });
  const trimM = mat(trim, RAMP.plaster, { shade: (f) => { f.glyph = f.uGlyph; } });
  const deck = mat([0.8, 0.8, 0.78], RAMP.plaster, {
    shade: (f) => {
      const a = fract(f.u / 2.2), b = f.v;
      if (b > 0.5 && b < 1.8 && a > 0.2 && a < 0.85) {
        const on = f.lights > 0.2 ? f.lights : 0;
        f.glyph = on ? GL.hash : GL.colon;
        if (on) { f.oR = Math.min(1, f.oR + 0.95 * on); f.oG = Math.min(1, f.oG + 0.8 * on); f.oB = Math.min(1, f.oB + 0.5 * on); f.wash = 0.4; }
      }
    },
  });
  m.box(0, 0, 0, w, 1.4, l, hull);
  m.box(0, 1.4, 0, w, 0.3, l, trimM, 0, null);
  m.box(0, 1.7, -l * 0.05, w * 0.92, 2.4, l * 0.78, deck);
  m.box(0, 4.1, -l * 0.1, w * 0.85, 2.2, l * 0.55, deck);
  m.box(0, 6.3, -l * 0.1, w * 0.95, 0.2, l * 0.6, trimM);
  return m;
}
/** A river barge: long dark hull with a low wheelhouse at the stern (Huangpu, Yangtze). */
export function bargeMesh(l = 60, w = 10): Mesh {
  const m = new Mesh();
  const hull = mat([0.2, 0.2, 0.22], RAMP.stone, { wash: 0.08 });
  const cargo = mat([0.3, 0.27, 0.22], RAMP.stone, { shade: (f) => { if (fract(f.u / 4) < 0.15) f.glyph = f.vGlyph; } });
  const house = mat([0.7, 0.7, 0.68], RAMP.plaster, { shade: (f) => { if (f.v > 1 && f.v < 2 && fract(f.u) < 0.6 && f.lights > 0.2) { f.glyph = GL.hash; f.oR = 1; f.oG = 0.85; f.oB = 0.55; f.wash = 0.4; } } });
  m.box(0, 0, 0, w, 1.6, l, hull);
  m.box(0, 1.6, l * 0.05, w * 0.85, 1.2, l * 0.75, cargo);
  m.box(0, 1.6, -l * 0.42, w * 0.7, 3.6, l * 0.1, house);
  return m;
}
/** A junk: curved wooden hull and battened sails in red (Victoria Harbour, Three Gorges). */
export function junkMesh(l = 24, sail = [0.75, 0.16, 0.1]): Mesh {
  const m = new Mesh();
  const wood = mat([0.36, 0.2, 0.1], RAMP.timber, { wash: 0.1 });
  const sailM = mat(sail, RAMP.plaster, { twoSided: true, wash: 0.2, shade: (f) => { if (fract(f.v / 1.6) < 0.18) f.glyph = f.uGlyph; else if (fract(f.u / 3) < 0.08) f.glyph = f.vGlyph; } });
  m.box(0, 0, 0, l * 0.26, 2, l * 0.8, wood);
  m.box(0, 2, -l * 0.38, l * 0.24, 1.6, l * 0.16, wood);
  for (const [z, h, w] of [[-l * 0.18, l * 0.62, l * 0.34], [l * 0.12, l * 0.75, l * 0.4], [l * 0.33, l * 0.45, l * 0.24]]) {
    m.quad([0, 3, z - w / 2], [0, 3, z + w / 2], [0, 3 + h, z + w * 0.3], [0, 3 + h * 0.92, z - w * 0.55], sailM);
  }
  return m;
}
/** A canopy boat (wupeng): low hull with a dark arched mat roof (water towns, West Lake). */
export function canopyBoatMesh(l = 7): Mesh {
  const m = new Mesh();
  const wood = mat([0.3, 0.18, 0.1], RAMP.timber, { wash: 0.1 });
  const roof = mat([0.14, 0.13, 0.12], RAMP.tile, { wash: 0.06, shade: (f) => { f.glyph = fract(f.u / 0.4) < 0.4 ? f.vGlyph : GL.colon; } });
  m.box(0, 0, 0, 1.5, 0.6, l, wood);
  for (let k = 0; k < 6; k++) {
    const a0 = (Math.PI * k) / 6, a1 = (Math.PI * (k + 1)) / 6;
    const P = (a: number, z: number) => [Math.cos(a) * 0.75, 0.6 + Math.sin(a) * 0.9, z];
    m.quad(P(a1, -l * 0.15), P(a0, -l * 0.15), P(a0, l * 0.2), P(a1, l * 0.2), roof);
  }
  return m;
}
/** A double-ended ferry in green and white (Star Ferry style). */
export function ferryMesh(l = 34, w = 9): Mesh {
  const m = new Mesh();
  const green = mat([0.1, 0.42, 0.24], RAMP.plaster, { wash: 0.1 });
  const white = mat([0.86, 0.86, 0.84], RAMP.plaster, { shade: (f) => { if (f.v > 0.6 && f.v < 1.6 && fract(f.u / 1.6) < 0.6 && f.lights > 0.2) { f.glyph = GL.hash; f.oR = 1; f.oG = 0.9; f.oB = 0.62; f.wash = 0.35; } } });
  m.box(0, 0, 0, w, 1.8, l, green);
  m.box(0, 1.8, 0, w * 0.9, 2.2, l * 0.85, white);
  m.box(0, 4, 0, w * 0.6, 1.6, l * 0.4, green);
  return m;
}

/**
 * Wake: rings left behind a moving boat. posAt(time, out) -> out = [x, z]; n rings, one dropped every `every`
 * seconds (L / every must be a whole number so the loop closes). Each ring ages continuously and fades out
 * before it is retired, so nothing jumps.
 */
export function wake(rings: Rings, posAt: (t: number, out: number[]) => void, tt: number, n = 8, every = 1.2, amp = 0.8, tmp: number[] = [0, 0]) {
  const f = fract(tt / every);
  for (let k = 0; k < n; k++) {
    const age = (k + f) * every;
    const fade = Math.min(1, age / 0.4) * (1 - (k + f) / n);
    if (fade <= 0) continue;
    posAt(tt - age, tmp);
    addRing(rings, tmp[0], tmp[1], age, amp * fade);
  }
}

// ---- figures -------------------------------------------------------------------------------------------------
/**
 * A tiny standing person (no face, a silhouette of strokes): height h m at x,y,z, facing sideways. `pose` 0..1
 * swings arms and legs (walking), `hat` draws a conical hat, `pole` a long pole held diagonally (raft men).
 */
export function figure(cv: Canvas, cam: Camera, s: Tod, x: number, y: number, z: number, h: number, col: number[], pose = 0, hat = false, pole = 0) {
  const k = 0.7 + 0.5 * (s.amb[0] + s.key[0] * 0.5);
  const R = col[0] * k, G = col[1] * k, B = col[2] * k;
  const sw = Math.sin(pose * TAU) * 0.18 * h;
  const hip = y + h * 0.5, sh = y + h * 0.82;
  if (!cam.project(x, y + h, z)) return;
  if (cam.ppm * h < 2.2) {
    // too small for limbs: a two-cell mark
    cv.putF(cam.sx, cam.sy + 0.4, cam.sd, GL.i, R, G, B);
    if (pole) stroke(cv, cam, x - pole * 0.3, y + h * 0.9, z, x + pole * 0.7, y - pole * 0.3, z, R * 0.8, G * 0.8, B * 0.8);
    return;
  }
  stroke(cv, cam, x, hip, z, x - sw * 0.5 - h * 0.06, y, z, R, G, B);
  stroke(cv, cam, x, hip, z, x + sw * 0.5 + h * 0.06, y, z, R, G, B);
  // the body: a solid dark wedge (shoulders to hips) so the figure reads as a person, not a stick
  blob(cv, cam, s, x, y + h * 0.66, z, h * 0.17, [col[0] * 0.8, col[1] * 0.8, col[2] * 0.8], RAMP.stone, 5, 1.5, 0.1, 1, 0);
  stroke(cv, cam, x, sh, z, x + sw + h * 0.12, hip + h * 0.05, z, R, G, B);
  blob(cv, cam, s, x, y + h * 0.9, z, h * 0.07, col, RAMP.stone, 3, 1, 0, 1.2, 0);
  if (hat) {
    // a wide conical hat: a low triangle over the head
    stroke(cv, cam, x - h * 0.2, y + h * 0.9, z, x, y + h * 1.02, z, R * 1.3, G * 1.25, B * 1.1);
    stroke(cv, cam, x, y + h * 1.02, z, x + h * 0.2, y + h * 0.9, z, R * 1.3, G * 1.25, B * 1.1);
  }
  if (pole) stroke(cv, cam, x - pole * 0.3, y + h * 0.95, z, x + pole * 0.7, y - pole * 0.25, z, R * 0.85, G * 0.8, B * 0.7);
}

/** A cormorant perched upright: dark body, long neck (or diving: gone, leaving a ring). */
export function cormorant(cv: Canvas, cam: Camera, s: Tod, x: number, y: number, z: number, h = 0.7, bob = 0) {
  const k = 0.5 + 0.4 * (s.amb[1] + s.key[1] * 0.5);
  stroke(cv, cam, x, y, z, x, y + h * 0.6, z, 0.12 * k, 0.12 * k, 0.12 * k);
  stroke(cv, cam, x, y + h * 0.6, z, x + 0.12 + bob * 0.1, y + h, z, 0.2 * k, 0.2 * k, 0.18 * k);
}

// ---- birds ---------------------------------------------------------------------------------------------------
/**
 * A flock: n birds around a centre that the scene moves (cx, cy, cz), spread s metres, flapping. Each bird has
 * its own slow orbit inside the flock so the shape breathes. Silhouette colour `col` (dark on bright sky, pale
 * on dark sky).
 */
export function flock(cv: Canvas, cam: Camera, tt: number, L: number, n: number, cx: number, cy: number, cz: number, spread: number, col: number[], seed = 1) {
  for (let i = 0; i < n; i++) {
    const a = ihash(i, seed), b = ihash(i, seed, 2), c = ihash(i, seed, 3);
    const k = 3 + (i % 4);
    const ph = (TAU * k * tt) / L + a * TAU;
    const x = cx + (a - 0.5) * spread * 2 + Math.cos(ph) * spread * 0.15;
    const y = cy + (b - 0.5) * spread * 0.5 + Math.sin(ph * 2 + 1) * spread * 0.08 /* whole cycles per loop, so the flock closes the loop */;
    const z = cz + (c - 0.5) * spread + Math.sin(ph) * spread * 0.15;
    if (!cam.project(x, y, z)) continue;
    const flap = Math.sin((TAU * Math.round(L * (1.6 + a))) * tt / L + b * 9);
    const size = cam.ppm * 0.8; // rows for a 0.8 m wingspan
    const sx = cam.sx, sy = cam.sy, d = cam.sd;
    if (size > 1.6) {
      const w = size * 1.5;
      line(cv, sx - w, sy - flap * size * 0.6, d, sx, sy, d, col[0], col[1], col[2]);
      line(cv, sx, sy, d, sx + w, sy - flap * size * 0.6, d, col[0], col[1], col[2]);
    } else cv.putF(sx, sy, d, flap > 0.3 ? GL.v : flap < -0.3 ? GL.caret : GL.tilde, col[0], col[1], col[2]);
  }
}

// ---- lights and lanterns ---------------------------------------------------------------------------------------
/**
 * A red paper lantern: a lit oval body with a dark cap and tassel, a warm glow in the wash, and a point light
 * for nearby surfaces. `on` 0..1 (night). Sway: pendulum offset in metres.
 */
export function lantern(cv: Canvas, cam: Camera, s: Tod, lights: Lights | null, x: number, y: number, z: number, size: number, on: number, col = [1.0, 0.22, 0.1], sway = 0, id = 1) {
  const fl = 0.9 + 0.1 * Math.sin(id * 7.1 + x);
  const k = 0.25 + on * 1.1 * fl;
  const body = [col[0] * k, col[1] * k + on * 0.12, col[2] * k];
  if (!cam.project(x + sway, y, z)) return;
  if (cam.ppm * size < 1.2) {
    cv.putF(cam.sx, cam.sy, cam.sd - 0.05, on > 0.3 ? GL.o : GL.dot, body[0], body[1], body[2]);
    if (on > 0.05) cv.washGlow(cam.sx, cam.sy, Math.max(1.5, size * cam.ppm * 4), col[0] * on * 0.25, col[1] * on * 0.2, col[2] * on * 0.15);
  } else {
    blob(cv, cam, s, x + sway, y, z, size * 0.5, body, RAMP.marble, id, 1.1, 0.05, 1 + on * 1.5, 0.3);
    stroke(cv, cam, x + sway, y - size * 0.6, z, x + sway, y - size * 0.95, z, 0.9 * k, 0.7 * k, 0.2 * k);
    if (on > 0.05) cv.washGlow(cam.sx, cam.sy, Math.max(2, size * cam.ppm * 3.5), col[0] * on * 0.35, col[1] * on * 0.28, col[2] * on * 0.2);
  }
  if (lights && on > 0.05) lights.add(x + sway, y, z, col[0] * on * 2, (col[1] + 0.25) * on * 2, col[2] * on * 2, size * 12);
}

/** Lights moving along a closed polyline (cars at night, a light train): n lights, `laps` laps per loop. */
export function lightTrail(cv: Canvas, cam: Camera, tt: number, L: number, pts: number[][], n: number, laps: number, front: number[], back: number[], seed = 1) {
  const m = pts.length;
  let total = 0;
  for (let i = 0; i < m; i++) { const a = pts[i], b = pts[(i + 1) % m]; total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); }
  for (let k = 0; k < n; k++) {
    const dir = k & 1 ? -1 : 1;
    let u = fract((dir * laps * tt) / L + ihash(k, seed)) * total;
    // walk the polyline to distance u (no per-call arrays)
    let i = 0, seg = 0;
    for (; i < m; i++) { const a = pts[i], b = pts[(i + 1) % m]; seg = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (u <= seg || i === m - 1) break; u -= seg; }
    const a = pts[i], b = pts[(i + 1) % m], f = seg > 0 ? Math.min(1, u / seg) : 0;
    const c = dir > 0 ? front : back;
    glowPoint(cv, cam, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, GL.dot, c[0], c[1], c[2], 1.5, 0.4);
  }
}

// ---- fireworks, drones, kites ----------------------------------------------------------------------------------
/**
 * Fireworks: `bursts` shells per loop at hashed times, around (cx, cy, cz) within `spread` metres; each a ring
 * of sparks that falls and fades over ~4 s with a flash in the wash. Colours picked from `palette`.
 */
export function fireworks(cv: Canvas, cam: Camera, tt: number, L: number, bursts: number, cx: number, cy: number, cz: number, spread: number, palette: number[][], seed = 1, sparks = 36) {
  for (let b = 0; b < bursts; b++) {
    const t0 = ((b + ihash(b, seed) * 0.8) / bursts) * L;
    let age = tt - t0; if (age < 0) age += L;
    if (age > 4.5) continue;
    const bx = cx + (ihash(b, seed, 1) - 0.5) * spread * 2, by = cy + ihash(b, seed, 2) * spread * 0.6, bz = cz + (ihash(b, seed, 3) - 0.5) * spread * 0.5;
    const col = palette[Math.floor(ihash(b, seed, 4) * palette.length)];
    const R = 18 + 14 * ihash(b, seed, 5);
    const fade = clamp01(1 - age / 4.5);
    if (age < 0.9) { // the rising shell
      const q = age / 0.9;
      glowPoint(cv, cam, bx, by - (1 - q) * 60, bz, GL.dot, 1, 0.85, 0.6, 2, 0.3);
      continue;
    }
    const a2 = age - 0.9;
    const rad = R * (1 - Math.exp(-a2 * 1.6));
    if (cam.project(bx, by, bz) && a2 < 0.6) cv.washGlow(cam.sx, cam.sy, R * cam.ppm * 2.5, col[0] * 0.25 * (1 - a2 / 0.6), col[1] * 0.25 * (1 - a2 / 0.6), col[2] * 0.25 * (1 - a2 / 0.6));
    for (let k = 0; k < sparks; k++) {
      const th = ihash(k, b, seed) * TAU, ph = Math.acos(2 * ihash(k, b, seed + 1) - 1);
      const dx = Math.sin(ph) * Math.cos(th), dy = Math.cos(ph), dz = Math.sin(ph) * Math.sin(th);
      const x = bx + dx * rad, y = by + dy * rad - 2.2 * a2 * a2, z = bz + dz * rad;
      const tw = ihash(k, Math.floor(age * 12), b) < 0.75 ? 1 : 0.4;
      const kk = fade * tw * 1.2;
      glowPoint(cv, cam, x, y, z, a2 < 1.2 ? GL.star : a2 < 2.5 ? GL.plus : GL.dot, col[0] * kk, col[1] * kk, col[2] * kk);
      // short trail
      if (a2 < 2) stroke(cv, cam, x, y, z, x - dx * 2.5, y - dy * 2.5 + 0.6, z - dz * 2.5, col[0] * kk * 0.4, col[1] * kk * 0.4, col[2] * kk * 0.4);
    }
  }
}

/**
 * Drone light show: n lights morphing between formations. `shapes` are arrays of points (x, y in metres, in a
 * vertical plane facing -z at cz); each shape holds for a share of the loop then flows into the next.
 */
export function drones(cv: Canvas, cam: Camera, tt: number, L: number, cx: number, cy: number, cz: number, shapes: number[][][], n: number, col: number[], on = 1) {
  if (on <= 0.01 || shapes.length === 0) return;
  const m = shapes.length;
  const p = (tt / L) * m, i0 = Math.floor(p) % m, i1 = (i0 + 1) % m, f = p - Math.floor(p);
  const w = f < 0.65 ? 0 : (f - 0.65) / 0.35;
  const e = w * w * (3 - 2 * w);
  for (let k = 0; k < n; k++) {
    const a = shapes[i0][k % shapes[i0].length], b = shapes[i1][k % shapes[i1].length];
    const x = cx + a[0] + (b[0] - a[0]) * e, y = cy + a[1] + (b[1] - a[1]) * e + Math.sin(TAU * 7 * tt / L + k) * 0.4;
    const tw = 0.8 + 0.2 * Math.sin(TAU * 13 * tt / L + k * 2.1);
    glowPoint(cv, cam, x, y, cz, GL.dot, col[0] * on * tw, col[1] * on * tw, col[2] * on * tw, 1, 0.5);
  }
}

/** A kite on a string that sways (diamond and tail). */
export function kite(cv: Canvas, cam: Camera, tt: number, L: number, ax: number, ay: number, az: number, len: number, col: number[], seed = 1) {
  const sw = Math.sin(TAU * 3 * tt / L + seed) * 0.12 + Math.sin(TAU * 7 * tt / L + seed * 2) * 0.05;
  const kx = ax + len * (0.4 + sw), ky = ay + len * 0.8, kz = az;
  stroke(cv, cam, ax, ay, az, kx, ky, kz, 0.4, 0.4, 0.4);
  if (cam.project(kx, ky, kz)) {
    cv.putF(cam.sx, cam.sy, cam.sd - 0.1, GL.lt, col[0], col[1], col[2]);
    cv.putF(cam.sx + 1, cam.sy, cam.sd - 0.1, GL.gt, col[0], col[1], col[2]);
  }
  stroke(cv, cam, kx, ky - 1, kz, kx - 2 + sw * 8, ky - 6, kz, col[0] * 0.6, col[1] * 0.6, col[2] * 0.6);
}

// ---- smoke, steam, rain, snow, leaves ----------------------------------------------------------------------
/** A rising plume of smoke or steam or incense from (x, y, z): puffs that rise, widen and fade. */
export function smoke(cv: Canvas, cam: Camera, tt: number, L: number, x: number, y: number, z: number, height: number, col: number[], puffs = 10, seed = 1) {
  for (let k = 0; k < puffs; k++) {
    const q = fract((tt * 5) / L + k / puffs + ihash(k, seed) * 0.1);
    const drift = (noiseP((tt / L) * 8 + k * 1.3, q * 4, 8) - 0.5) * height * 0.5 + q * height * 0.25;
    const px = x + drift, py = y + q * height, pz = z;
    if (!cam.project(px, py, pz)) continue;
    const a = Math.sin(Math.PI * q) * (1 - q * 0.5);
    const R = col[0] * a, G = col[1] * a, B = col[2] * a;
    const g = q < 0.3 ? GL.lpar : q < 0.6 ? GL.tilde : GL.dot;
    cv.putF(cam.sx, cam.sy, cam.sd, ihash(k, seed, 7) < 0.5 ? g : GL.rpar, R, G, B);
    cv.washGlow(cam.sx, cam.sy, 1 + q * height * cam.ppm * 0.3, R * 0.12, G * 0.12, B * 0.12);
  }
}

export type Precip = 'rain' | 'snow' | 'petals' | 'leaves';
/**
 * Rain, snow, petals or falling leaves in a box of `box` metres around the camera (world-anchored: they do not
 * slide with the camera), n particles, fall cycles per loop `k` (integer). Colour col.
 */
export function precip(cv: Canvas, cam: Camera, tt: number, L: number, kind: Precip, n: number, box: number, col: number[], k = 6, seed = 3, wind = 0) {
  const fall = kind === 'rain' ? 1 : 0;
  for (let i = 0; i < n; i++) {
    const a = ihash(i, seed), b = ihash(i, seed, 1), c = ihash(i, seed, 2);
    const kk = kind === 'rain' ? k * 4 : k + (i % 3);
    const q = fract((kk * tt) / L + a);
    const H = box * 0.6;
    const sway = kind === 'rain' ? 0 : Math.sin(TAU * (3 + (i % 4)) * tt / L + b * 9) * (kind === 'snow' ? 0.6 : 1.4);
    // world-anchored: each particle has a fixed place in a lattice of boxes, wrapped to the box around the eye
    let x = (b - 0.5) * box * 2 + sway + wind * q * 4, z = (c - 0.5) * box * 2;
    x += Math.round((cam.ex - x) / (box * 2)) * box * 2;
    z += Math.round((cam.ez - z) / (box * 2)) * box * 2;
    const y = cam.ey + H * 0.5 - q * H;
    if (!cam.project(x, y, z)) continue;
    const dd = cam.sd;
    const near = clamp01(1.2 - dd / box);
    if (near <= 0.05) continue;
    const R = col[0] * near, G = col[1] * near, B = col[2] * near;
    if (fall) {
      const sx = cam.sx, sy = cam.sy;
      line(cv, sx, sy, dd, sx + wind * 0.2, sy + 1 + cam.ppm * 0.6, dd, R, G, B, wind > 0.5 ? GL.back : GL.pipe);
    } else {
      const spin = Math.sin(TAU * 5 * tt / L + i);
      const g = kind === 'snow' ? (near > 0.7 ? GL.star : GL.dot) : kind === 'petals' ? (spin > 0 ? GL.comma : GL.quote) : (spin > 0.3 ? GL.lt : spin < -0.3 ? GL.gt : GL.tilde);
      cv.putF(cam.sx, cam.sy, dd, g, R, G, B);
    }
  }
}

/** A glow of blobs (moon disc, sun, round lamp tops) is in draw.ts; re-exported here for convenience. */
export { blob, glowPoint, stroke, line };

/** An aircraft warning beacon: a red light that blinks `k` times per loop (integer), with a glow. */
export function beacon(cv: Canvas, cam: Camera, tt: number, L: number, x: number, y: number, z: number, k = 40, ph = 0, col = [1, 0.12, 0.08]) {
  const u = fract((tt * k) / L + ph);
  const on = u < 0.35 ? 1 : 0.15;
  glowPoint(cv, cam, x, y, z, on > 0.5 ? GL.star : GL.dot, col[0] * on, col[1] * on, col[2] * on, on > 0.5 ? 6 : 0, 0.5);
}

/**
 * Traffic lights at a crossing: a head that cycles green, amber, red `k` times per loop (integer); `ph` offsets
 * the cycle (the crossing street runs opposite). Returns 0 green, 1 amber, 2 red (to stop the cars).
 */
export function trafficLight(cv: Canvas, cam: Camera, tt: number, L: number, x: number, y: number, z: number, k = 6, ph = 0): number {
  const u = fract((tt * k) / L + ph);
  const st = u < 0.45 ? 0 : u < 0.55 ? 1 : 2;
  const col = st === 0 ? [0.2, 1, 0.45] : st === 1 ? [1, 0.75, 0.1] : [1, 0.15, 0.1];
  stroke(cv, cam, x, 0, z, x, y - 0.6, z, 0.25, 0.25, 0.28);
  glowPoint(cv, cam, x, y, z, GL.o, col[0], col[1], col[2], 2, 0.5);
  return st;
}
