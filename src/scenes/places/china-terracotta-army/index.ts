// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Pit 1 of the Mausoleum of the First Qin Emperor, Lintong, Xi'an; facts from
// Wikipedia "Terracotta Army", UNESCO "Mausoleum of the First Qin Emperor" and museum descriptions):
// - Pit 1 is about 230 m long (east-west) and 62 m wide, dug about 5 m below the ground; eleven parallel
//   corridors about 3 m wide, paved with small bricks, are separated by ten rammed-earth partition walls that
//   once carried the timber roof.
// - The main army faces east: a vanguard of three rows of archers across the whole east end, then the
//   infantry in files of four down the corridors (the outer files face outwards as flank guards), with teams
//   of four horses where wooden chariots stood (the chariots have rotted away).
// - The figures are life size (about 1.8-2 m, officers taller), grey-brown fired clay, in robes and plated
//   armour, hair tied in a topknot on the right side of the head; the restored ranks stand at the east end,
//   further west lie broken and half-unearthed figures in the excavation trenches.
// - The pit is covered by a long arched steel hangar with a skylight along its crown; visitors look down
//   from galleries round the rim. Light: dusty amber work lights and slanting daylight from the roof.
// The figures are statues with plain unmodelled heads: no faces, no portraits.
// Viewpoint: a crane-and-dolly move over the east end, down a corridor at head height and back.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, FAR, GL, RAMP, Ramp, rampGlyph } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline, Tod } from '../kit/tod.js';
import { atmosphere } from '../kit/sky.js';
import { Lights, Mesh, mat } from '../kit/mesh.js';
import { figure } from '../kit/cast.js';
import { stroke } from '../kit/draw.js';
import { TAU, clamp01, fract, ihash, loopTime, noiseP, rng, smooth } from '../kit/core.js';

const L = 90;
const PAINT: PaintStyle = { near: 0.6, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
// pit geometry (m): x runs west (negative) from the east end at x = 0, z across, the floor at y = 0
const PIT_W = 62, PIT_L = 230, DEPTH = 5;
const COR_W = 3.3, WALL_W = 2.25, WALL_H = 2.55;
const VAN_X0 = -12, VAN_X1 = -20; // the vanguard across the east end (an open, excavated strip lies east of it)
const RESTORED = -78, BROKEN = -128; // restored ranks to here, broken figures to there, then unexcavated
// the hangar vault: springs at ground level at z = +-37, crown 24 m above the pit floor
const V_HALF = 37, V_CROWN = 24, V_R = (V_HALF * V_HALF + (V_CROWN - DEPTH) ** 2) / (2 * (V_CROWN - DEPTH)), V_YC = V_CROWN - V_R;
const CLAY_RAMP = Uint8Array.from([...'.,:;=+*x%#'].map((c) => c.charCodeAt(0) - 32));
const ARMOR_RAMP = Uint8Array.from([...'.:;-==+##%'].map((c) => c.charCodeAt(0) - 32));

/** Corridor k (0..10) centre z. */
const corZ = (k: number) => -PIT_W / 2 + 1.6 + COR_W / 2 + k * (COR_W + WALL_W);

// moods: daylight through the skylight by day, only the work lights at night (key from above)
const INSIDE = { ...MOODS.day, sunElev: 62, key: [0.2, 0.19, 0.17], amb: [0.07, 0.07, 0.08], rim: [0.3, 0.25, 0.18], fog: [0.17, 0.13, 0.09], fogDensity: 0.0032, exposure: 1.1, lights: 0.65 };
const EVENING = { ...MOODS.golden, sunElev: 55, key: [0.22, 0.15, 0.08], amb: [0.06, 0.05, 0.05], rim: [0.4, 0.24, 0.12], fog: [0.2, 0.12, 0.06], fogDensity: 0.0035, exposure: 1.1, lights: 0.85 };
const NIGHT = { ...MOODS.night, sunElev: 60, key: [0.06, 0.06, 0.08], amb: [0.025, 0.025, 0.035], rim: [0.25, 0.16, 0.08], fog: [0.12, 0.08, 0.04], fogDensity: 0.0038, exposure: 1.2, lights: 1 };

interface Soldier { x: number; z: number; face: number; h: number; kind: number; seed: number; lr: number; lg: number; lb: number }

class TerracottaArmy implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: INSIDE }, { at: 0.3, mood: EVENING }, { at: 0.48, mood: NIGHT }, { at: 0.8, mood: NIGHT }, { at: 0.92, mood: EVENING },
  ], L, 230, 120, 60);
  private s!: Tod;
  private mesh = new Mesh();
  private lights = new Lights(64);
  private path: LoopPath;
  private p = new Float64Array(6);
  private sol: Soldier[] = [];
  private horses: number[][] = [];
  private lamps: number[][] = [];
  private floods: number[][] = [];
  private motes: number[][] = [];
  private visitors: number[][] = [];
  private scan = [0, 0, 0, 0]; // x, z, strength, corridor
  private ld = [0, 0, 0]; private lc = [0, 0, 0];

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 46, minHFov: 36, minVFov: 46 });
    const r = rng(o.seed * 101 + 9);
    // ---- the pit: floor, partition walls, perimeter, the gallery floor round the rim --------------------------
    const m = this.mesh;
    m.tag = 4; m.loop = L; m.shimmer = 16; m.wave = [0.12, 3, 40, L];
    const earth = mat([0.55, 0.42, 0.3], RAMP.plaster, {
      wash: 0.16, emit: [0.045, 0.033, 0.022], dither: 0.9,
      // rammed earth: soft and even (so the figures stand out against it), thin courses only where they resolve
      shade: (f) => {
        if (0.16 * f.cpm * 1.5 > 2 && fract(f.v / 0.16) < 0.2) { f.glyph = f.uGlyph; return; }
        // big even faces: each patch alternates between the two letters around its brightness 16 times per loop
        // (staggered, keyed to the face's own coordinates), so no cell holds one letter for long (burn-in)
        const iu = Math.floor(f.u * 1.3), iv = Math.floor(f.v * 1.3);
        const alt = Math.floor((f.tt * 16) / f.L + ihash(iu, iv, f.face) * 16) & 1;
        f.glyph = rampGlyph(RAMP.plaster, f.lum, (alt ? 0.5 : -0.5) + (ihash(iu, iv, 5) - 0.5) * 0.3);
      },
    });
    const earthEnd = { ...earth, albedo: [0.7, 0.54, 0.38], emit: [0.16, 0.11, 0.07] };
    const brick = mat([0.15, 0.13, 0.12], RAMP.stone, { wash: 0.05, shade: (f) => { if (0.3 * f.cpm > 2 && (fract(f.u / 0.3) < 0.15 || fract(f.v / 0.14 + (Math.floor(f.u / 0.3) & 1) * 0.5) < 0.2)) f.glyph = f.uGlyph === GL.dash ? GL.dash : GL.colon; } });
    const unexc = mat([0.44, 0.34, 0.25], RAMP.rock, { wash: 0.1 });
    const deck = mat([0.36, 0.34, 0.32], RAMP.stone, { wash: 0.06, emit: [0.03, 0.028, 0.026], shade: (f) => { if (fract(f.u / 1.2) < 0.08 && 1.2 * f.cpm > 2) f.glyph = f.vGlyph; } });
    m.quad([-PIT_L, 0, -PIT_W / 2], [0, 0, -PIT_W / 2], [0, 0, PIT_W / 2], [-PIT_L, 0, PIT_W / 2], brick);
    for (let k = 0; k < 10; k++) {
      const z = corZ(k) + COR_W / 2 + WALL_W / 2;
      // only the faces that can be seen (top and the two long sides): big faces cost their screen area
      const z0 = z - WALL_W / 2, z1 = z + WALL_W / 2, xa = -PIT_L, xb = VAN_X1;
      m.quad([xa, WALL_H, z0], [xb, WALL_H, z0], [xb, WALL_H, z1], [xa, WALL_H, z1], earth);
      m.quad([xa, 0, z0], [xb, 0, z0], [xb, WALL_H, z0], [xa, WALL_H, z0], earth);
      m.quad([xb, 0, z1], [xa, 0, z1], [xa, WALL_H, z1], [xb, WALL_H, z1], earth);
      // the cut east end of each wall faces the floodlights: a lighter, freshly cut face
      m.quad([VAN_X1 + 0.02, 0, z - WALL_W / 2], [VAN_X1 + 0.02, 0, z + WALL_W / 2], [VAN_X1 + 0.02, WALL_H, z + WALL_W / 2], [VAN_X1 + 0.02, WALL_H, z - WALL_W / 2], earthEnd);
    }
    // the unexcavated west part: the earth still fills the corridors up to the wall tops
    {
      const hU = WALL_H * 0.92, xU = BROKEN - 6, zA = -PIT_W / 2, zB = PIT_W / 2;
      m.quad([-PIT_L, hU, zA], [xU, hU, zA], [xU, hU, zB], [-PIT_L, hU, zB], unexc);
      m.quad([xU, 0, zA], [xU, 0, zB], [xU, hU, zB], [xU, hU, zA], unexc);
    }
    // perimeter walls up to the ground, and the gallery floor at ground level
    m.quad([0, 0, -PIT_W / 2], [-PIT_L, 0, -PIT_W / 2], [-PIT_L, DEPTH, -PIT_W / 2], [0, DEPTH, -PIT_W / 2], earth);
    m.quad([-PIT_L, 0, PIT_W / 2], [0, 0, PIT_W / 2], [0, DEPTH, PIT_W / 2], [-PIT_L, DEPTH, PIT_W / 2], earth);
    m.quad([-PIT_L, 0, -PIT_W / 2], [-PIT_L, 0, PIT_W / 2], [-PIT_L, DEPTH, PIT_W / 2], [-PIT_L, DEPTH, -PIT_W / 2], earth);
    m.quad([0, 0, PIT_W / 2], [0, 0, -PIT_W / 2], [0, DEPTH, -PIT_W / 2], [0, DEPTH, PIT_W / 2], earth);
    // the gallery floor round the rim (corners counter-clockwise seen from above: up-facing)
    for (const [za, zb] of [[-V_HALF, -PIT_W / 2], [PIT_W / 2, V_HALF]]) m.quad([-PIT_L, DEPTH, za], [20, DEPTH, za], [20, DEPTH, zb], [-PIT_L, DEPTH, zb], deck, 5);
    m.quad([0, DEPTH, -PIT_W / 2], [20, DEPTH, -PIT_W / 2], [20, DEPTH, PIT_W / 2], [0, DEPTH, PIT_W / 2], deck, 5);
    // ---- the army -------------------------------------------------------------------------------------------
    const add = (x: number, z: number, face: number, kind: number) => {
      const off = kind === 1 ? 0.08 : 0.05;
      this.sol.push({ x: x + (r() - 0.5) * off, z: z + (r() - 0.5) * off, face, h: (kind === 3 ? 1.98 : 1.8) + (r() - 0.5) * 0.12, kind, seed: Math.floor(r() * 1e6), lr: 0, lg: 0, lb: 0 });
    };
    // vanguard: three rows across the east end facing east
    for (let row = 0; row < 3; row++) for (let k = 0; k < 68; k++) add(VAN_X0 - 1.0 - row * 1.25, -PIT_W / 2 + 2.2 + (k * (PIT_W - 4.4)) / 67, 0, 0);
    // corridors: files of four, chariot teams in some corridors
    const chariot = new Set(['3:2', '7:2', '5:6', '2:9', '8:9', '5:16', '3:20', '7:20']);
    for (let k = 0; k < 11; k++) {
      const zc = corZ(k);
      const outer = k === 0 || k === 10;
      for (let row = 0; ; row++) {
        const x = VAN_X1 - 1.2 - row * 1.3;
        if (x < BROKEN) break;
        if (chariot.has(`${k}:${row}`)) {
          this.horses.push([x - 0.8, zc]);
          row += 3;
          continue;
        }
        if (x < RESTORED) {
          // the broken rear: some figures still stand (headless or not), most lie in pieces
          if (r() < 0.45) continue;
          const kind = r() < 0.35 ? 4 : r() < 0.5 ? 5 : 2;
          for (let f = 0; f < 4; f++) if (r() < 0.6) add(x + (r() - 0.5) * 0.6, zc - 1.2 + f * 0.8 + (r() - 0.5) * 0.3, outer ? (k === 0 ? -1 : 1) : 0, kind);
          continue;
        }
        for (let f = 0; f < 4; f++) {
          const face = outer && f === (k === 0 ? 0 : 3) ? (k === 0 ? -1 : 1) : 0;
          add(x, zc - 1.2 + f * 0.8, face, row % 7 === 3 && f === 1 ? 3 : 2);
        }
      }
    }
    // ---- lights: work lamps hanging in two lines along the pit, and their static light on every figure ----------
    for (let x = -6; x > -150; x -= 13) for (const z of [-13, 13]) this.lamps.push([x + (z > 0 ? 6 : 0), 12, z]);
    // floodlights on the east gallery shine west onto the vanguard
    for (const z of [-24, -12, 0, 12, 24]) this.floods.push([0.5, 2.4, z]); // floodlights on the pit floor against the east wall, behind the viewer
    for (const q of this.sol) {
      let R = 0, G = 0, B = 0;
      for (const l of this.lamps) {
        const d = Math.hypot(l[0] - q.x, l[1] - 1.3, l[2] - q.z);
        const w = Math.max(0, 1 - d / 26);
        R += w * w * 1.0; G += w * w * 0.84; B += w * w * 0.64;
      }
      for (const l of this.floods) {
        const d = Math.hypot(l[0] - q.x, l[1] - 1.3, l[2] - q.z);
        const w = Math.max(0, 1 - d / 28);
        R += w * w * 2.3; G += w * w * 2.0; B += w * w * 1.6;
      }
      q.lr = R; q.lg = G; q.lb = B;
    }
    // dust motes: fixed homes in the air over the near part of the pit
    for (let k = 0; k < 520; k++) this.motes.push([-r() * 70 + 4, 0.5 + r() * 10, (r() - 0.5) * PIT_W, r()]);
    for (let k = 0; k < 26; k++) this.visitors.push([4 - r() * 140, (r() < 0.5 ? -1 : 1) * (PIT_W / 2 + 1.2 + r() * 1.5), r()]);
    // ---- the camera: low in the open east strip of the pit, 8-15 m from the front rank, tracking slowly along it
    // and pushing in and out (eye 2.6-3.8 m above the pit floor); portrait stays a little further back and higher
    const P: number[][] = [];
    for (let k = 0; k < 8; k++) {
      const a = (TAU * k) / 8;
      P.push([-8.4 - 0.95 * Math.cos(2 * a), 1.55 + 0.35 * Math.sin(3 * a), byAspect(this.cam.aspect, 6, 13) * Math.sin(a) + 2 * Math.sin(2 * a)]);
    }
    this.path = new LoopPath(P);
  }

  /** The light that reaches a point: the lamps (static, baked per figure), the moving scan light, daylight. */
  private scanLight(tt: number) {
    // the scan light sweeps down one corridor after another, east to west, fading in and out at the ends
    const n = 6, ph = (tt / L) * n, k = Math.floor(ph) % n, f = ph - Math.floor(ph);
    const cor = [4, 6, 2, 8, 5, 3][k];
    this.scan[0] = VAN_X1 + 4 - f * 64; this.scan[1] = corZ(cor); this.scan[2] = Math.sin(Math.PI * f) ** 0.6; this.scan[3] = cor;
  }

  /** A lit clay ellipsoid impostor (like kit blob, but lit by the given light direction and colours). */
  private clay(x: number, y: number, z: number, r: number, squash: number, al: number[], ramp: Ramp, id: number, LR: number, LG: number, LB: number, AR: number, AG: number, AB: number, wide = 1) {
    const cv = this.cv, cam = this.cam, s = this.s;
    if (!cam.project(x, y, z)) return;
    const cx = cam.sx, cy = cam.sy, d = cam.sd;
    const rc = r * cam.ppm * 1.5 * wide, rr = r * cam.ppm * squash;
    if (cx + rc < -1 || cx - rc > cv.cols + 1 || cy + rr < -1 || cy - rr > cv.rows + 1) return;
    const ldx = this.ld[0], ldy = this.ld[1], ldz = this.ld[2];
    if (rc < 0.6 && rr < 0.6) {
      cv.tone(al[0] * (LR * 0.6 + AR), al[1] * (LG * 0.6 + AG), al[2] * (LB * 0.6 + AB), s.exposure);
      cv.putF(cx, cy, d, rampGlyph(ramp, cv.tl, ihash(id, 3) - 0.5), cv.tr, cv.tg, cv.tb);
      return;
    }
    const c0 = Math.max(0, Math.floor(cx - rc)), c1 = Math.min(cv.cols - 1, Math.ceil(cx + rc));
    const r0 = Math.max(0, Math.floor(cy - rr)), r1 = Math.min(cv.rows - 1, Math.ceil(cy + rr));
    const Rx = cam.rx, Ry = cam.ry, Rz = cam.rz, Ux = cam.ux, Uy = cam.uy, Uz = cam.uz, Fx = cam.fx, Fy = cam.fy, Fz = cam.fz;
    for (let row = r0; row <= r1; row++) {
      const v = (row + 0.5 - cy) / rr;
      for (let col = c0; col <= c1; col++) {
        const u = (col + 0.5 - cx) / rc;
        const q = u * u + v * v;
        if (q > 1) continue;
        const nz = Math.sqrt(1 - q);
        const wx = Rx * u - Ux * v - Fx * nz, wy = Ry * u - Uy * v - Fy * nz, wz = Rz * u - Uz * v - Fz * nz;
        const nl = wx * ldx + wy * ldy + wz * ldz;
        const dif = nl > 0 ? nl : 0;
        const rim = (1 - nz) ** 3 * 0.5;
        const amb = 0.5 + 0.5 * wy;
        cv.tone(al[0] * (LR * dif + AR * amb) + s.rim[0] * rim * 0.4, al[1] * (LG * dif + AG * amb) + s.rim[1] * rim * 0.4, al[2] * (LB * dif + AB * amb) + s.rim[2] * rim * 0.4, s.exposure);
        const g = rampGlyph(ramp, cv.tl, ihash(Math.round(u * 3), Math.round(v * 3), id) - 0.5);
        if (cv.put(col, row, d - r * nz, g, cv.tr, cv.tg, cv.tb)) cv.washSet(row * cv.cols + col, cv.tr * 0.12, cv.tg * 0.12, cv.tb * 0.12);
      }
    }
  }

  /** One warrior: legs, robe and armour, arms, a plain head with the topknot on its right side. */
  private soldier(q: Soldier, tt: number) {
    const cam = this.cam, cv = this.cv, s = this.s;
    const dx = q.x - cam.ex, dz = q.z - cam.ez;
    const dist2 = dx * dx + dz * dz;
    if (dist2 > 170 * 170) return;
    if (!cam.cyl && dx * cam.fx + dz * cam.fz < -1) return;
    if (!cam.project(q.x, 1.1, q.z)) return;
    const hr = q.h * cam.ppm;
    if (cam.sx < -hr || cam.sx > cv.cols + hr || cam.sy - hr > cv.rows || cam.sy + hr < 0) return;
    // light at this figure: baked lamps (night-weighted), the scan light (wakes it), daylight from the roof
    const lampK = 0.25 + 0.75 * s.lights;
    const sd = Math.hypot(q.x - this.scan[0], q.z - this.scan[1]);
    const sw = this.scan[2] * Math.max(0, 1 - sd / 7) ** 2 * (Math.abs(q.z - this.scan[1]) < 2 ? 1 : 0.35);
    const day = 1 - s.night;
    const LR = q.lr * lampK * 1.15 + sw * 1.8 + s.key[0] * 2.2 * day, LG = q.lg * lampK * 1.15 + sw * 1.4 + s.key[1] * 2.2 * day, LB = q.lb * lampK * 1.15 + sw * 0.9 + s.key[2] * 2.3 * day;
    const AR = s.amb[0] * 2 + q.lr * 0.08 * lampK, AG = s.amb[1] * 2 + q.lg * 0.08 * lampK, AB = s.amb[2] * 2 + q.lb * 0.08 * lampK;
    // the key comes from above and a little from the east (the lamps hang over the aisles)
    this.ld[0] = q.x > -45 ? 0.8 : 0.35; this.ld[1] = q.x > -45 ? 0.55 : 0.85; this.ld[2] = (q.z > 0 ? -0.2 : 0.2); // the front ranks face the work lights { const l = Math.hypot(this.ld[0], this.ld[1], this.ld[2]); this.ld[0] /= l; this.ld[1] /= l; this.ld[2] /= l; }
    const h = q.h, id = q.seed;
    const clay = [0.5 + 0.05 * ihash(id, 1), 0.41 + 0.04 * ihash(id, 2), 0.31 + 0.03 * ihash(id, 4)]; // grey fired clay with ochre traces
    const dark = [clay[0] * 0.72, clay[1] * 0.7, clay[2] * 0.7];
    // across: the figure's side axis (z when facing east, x when facing north/south)
    const ax = q.face === 0 ? 0 : 1, az = q.face === 0 ? 1 : 0;
    const fx = q.face === 0 ? 1 : 0, fz = q.face;
    if (hr < 3) {
      // far: a body letter and (when there is room) a head letter above it, lit flat
      const sy = cam.sy, sx = cam.sx, d = cam.sd;
      cv.tone(clay[0] * (LR * 0.55 + AR), clay[1] * (LG * 0.55 + AG), clay[2] * (LB * 0.55 + AB), s.exposure);
      const tr = cv.tr, tg = cv.tg, tb = cv.tb, tl = cv.tl;
      cv.putF(sx, sy, d, rampGlyph(ARMOR_RAMP, tl, ihash(id, 3) - 0.5), tr, tg, tb);
      if (hr > 1.6 && q.kind !== 4) cv.putF(sx, sy - hr * 0.45, d, tl > 0.35 ? GL.o : GL.dot, Math.min(1, tr * 1.2), Math.min(1, tg * 1.2), Math.min(1, tb * 1.2));
      return;
    }
    if (q.kind === 5) {
      // a fallen figure lying in pieces along the corridor
      this.clay(q.x, 0.3, q.z, 0.55, 0.45, dark, CLAY_RAMP, id, LR, LG, LB, AR, AG, AB, 1.6);
      this.clay(q.x - 0.8 * fx + 0.4 * ax, 0.15, q.z + 0.4 * az, 0.13, 1, clay, CLAY_RAMP, id + 2, LR, LG, LB, AR, AG, AB);
      this.clay(q.x + 0.6, 0.12, q.z - 0.3, 0.2, 0.6, dark, CLAY_RAMP, id + 3, LR, LG, LB, AR, AG, AB);
      return;
    }
    const k = 0.5 + 0.5 * clamp01((LR + LG) * 0.5);
    const legC = [dark[0] * k, dark[1] * k, dark[2] * k];
    if (hr < 7 && q.kind !== 5) {
      // middle distance: robe and torso as one body, the legs as one stroke, the head
      stroke(cv, cam, q.x, 0.55, q.z, q.x, 0.05, q.z, legC[0] * (LR + 0.3), legC[1] * (LG + 0.3), legC[2] * (LB + 0.3));
      this.clay(q.x, h * 0.55, q.z, 0.3, 1.4, clay, ARMOR_RAMP, id + 5, LR, LG, LB, AR, AG, AB, 0.8);
      if (q.kind !== 4) this.clay(q.x, h * 0.94, q.z, 0.13, 1.1, clay, CLAY_RAMP, id + 7, LR * 1.35, LG * 1.35, LB * 1.35, AR, AG, AB);
      return;
    }
    // near: a life-size statue built from lit clay volumes (no face: the head is a plain modelled shape)
    const C = (sx: number, y: number, fw: number, r: number, squash: number, wide: number, col: number[], ramp: Ramp, idk: number, kL = 1) =>
      this.clay(q.x + sx * ax + fw * fx, y * (h / 1.8), q.z + sx * az + fw * fz, r, squash, col, ramp, id + idk, LR * kL, LG * kL, LB * kL, AR, AG, AB, wide);
    C(0, 0.04, 0, 0.04, 1, 7.5, dark, CLAY_RAMP, 1, 0.6); // the low plinth
    C(-0.1, 0.33, 0, 0.07, 4.2, 1, dark, CLAY_RAMP, 2, 0.7); C(0.1, 0.33, 0, 0.07, 4.2, 1, dark, CLAY_RAMP, 3, 0.7); // wrapped legs
    C(0, 0.8, 0.02, 0.18, 1, 1.55, clay, CLAY_RAMP, 4, 0.75); // the robe skirt below the armour
    C(0, 1.2, 0.03, 0.22, 1.12, 1, clay, ARMOR_RAMP, 5); // the plated armour
    stroke(cv, cam, q.x - 0.22 * ax + 0.12 * fx, 0.97 * (h / 1.8), q.z - 0.22 * az + 0.12 * fz, q.x + 0.22 * ax + 0.12 * fx, 0.97 * (h / 1.8), q.z + 0.22 * az + 0.12 * fz, legC[0] * 0.8, legC[1] * 0.8, legC[2] * 0.8, GL.eq); // the belt
    C(-0.24, 1.4, 0, 0.085, 1, 1, clay, ARMOR_RAMP, 6); C(0.24, 1.4, 0, 0.085, 1, 1, clay, ARMOR_RAMP, 7); // shoulders
    C(-0.28, 1.2, 0.02, 0.06, 2.7, 1, clay, CLAY_RAMP, 8); C(0.28, 1.2, 0.02, 0.06, 2.7, 1, clay, CLAY_RAMP, 9); // upper arms
    const aR = clay[0] * (LR + 0.25), aG = clay[1] * (LG + 0.25), aB = clay[2] * (LB + 0.25);
    for (const sd2 of [-1, 1]) stroke(cv, cam, q.x + sd2 * 0.28 * ax + 0.04 * fx, 1.04 * (h / 1.8), q.z + sd2 * 0.28 * az + 0.04 * fz, q.x + sd2 * 0.1 * ax + 0.2 * fx, 0.98 * (h / 1.8), q.z + sd2 * 0.1 * az + 0.2 * fz, aR, aG, aB); // forearms
    C(0, 0.98, 0.21, 0.055, 1, 1.6, clay, CLAY_RAMP, 10, 1.15); // the hands, held as if gripping a weapon
    if (q.kind === 4) return; // headless
    C(0, 1.47, 0.01, 0.045, 1.0, 1, dark, CLAY_RAMP, 11, 0.4); // neck (dark: it separates the head from the shoulders)
    C(0, 1.63, 0.02, 0.1, 1.25, 1, clay, CLAY_RAMP, 12, 1.7); // the head (it catches the most light)
    const side = q.face === 0 ? 1 : q.face;
    C(0.05 * side, 1.75, -0.01, 0.045, 1, 1, dark, CLAY_RAMP, 13); // the topknot on the right
    if (q.kind === 3) C(0, 1.76, 0, 0.07, 0.5, 1.6, dark, CLAY_RAMP, 14); // an officer's flat cap
  }

  /** A terracotta horse of a chariot team (facing east), and the dark trace of the rotted chariot behind. */
  private horse(x: number, z: number, k: number) {
    const cv = this.cv, cam = this.cam, s = this.s;
    if (!cam.project(x, 1.2, z)) return;
    if (cam.sx < -20 || cam.sx > cv.cols + 20) return;
    const lampK = 0.25 + 0.75 * s.lights;
    const LR = 0.8 * lampK + s.key[0] * 2 * (1 - s.night), LG = 0.5 * lampK + s.key[1] * 2 * (1 - s.night), LB = 0.25 * lampK + s.key[2] * 2 * (1 - s.night);
    const al = [0.5, 0.4, 0.32];
    this.ld[0] = 0.3; this.ld[1] = 0.9; this.ld[2] = 0.3;
    const AR = s.amb[0] * 2, AG = s.amb[1] * 2, AB = s.amb[2] * 2;
    // body along x (the horse faces east, towards +x), neck up, head forward
    this.clay(x - 0.4, 1.15, z, 0.42, 0.75, al, CLAY_RAMP, k * 31, LR, LG, LB, AR, AG, AB, 1.2);
    this.clay(x + 0.35, 1.2, z, 0.4, 0.8, al, CLAY_RAMP, k * 31 + 1, LR, LG, LB, AR, AG, AB, 1.1);
    stroke(cv, cam, x + 0.7, 1.35, z, x + 1.0, 1.85, z, al[0] * (LR + 0.2), al[1] * (LG + 0.2), al[2] * (LB + 0.2));
    this.clay(x + 1.15, 1.8, z, 0.17, 0.8, al, CLAY_RAMP, k * 31 + 2, LR, LG, LB, AR, AG, AB, 1.4);
    for (const lx of [-0.65, 0.55]) for (const lz of [-0.12, 0.12]) stroke(cv, cam, x + lx, 0.85, z + lz, x + lx, 0.05, z + lz, al[0] * (LR * 0.6 + 0.1), al[1] * (LG * 0.6 + 0.1), al[2] * (LB * 0.6 + 0.1));
  }

  /** The hangar: a steel-ribbed barrel vault with the skylight along its crown, drawn in the cells left empty. */
  private vault(tt: number) {
    const cv = this.cv, cam = this.cam, s = this.s;
    const { cols, rows } = cv;
    const Z = cv.z, CA = cam.colA, CB = cam.colB, RY = cam.rowY;
    const ey = cam.ey - V_YC, ez = cam.ez;
    const day = 1 - s.night;
    const sky = [s.horizon[0] * 0.7 + 0.03 * day, s.horizon[1] * 0.7 + 0.03 * day, s.horizon[2] * 0.75 + 0.04 * day];
    const lampK = 0.25 + 0.75 * s.lights;
    for (let r = 0; r < rows; r++) {
      const Y = RY[r];
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (Z[i] < FAR) continue;
        const a = CA[c], b = CB[c];
        const dx = cam.rx * a + cam.ux * Y + cam.fx * b, dy = cam.ry * a + cam.uy * Y + cam.fy * b, dz = cam.rz * a + cam.uz * Y + cam.fz * b;
        // inside the cylinder (axis along x): |(ey + t dy, ez + t dz)| = R, far root
        const A = dy * dy + dz * dz, B = ey * dy + ez * dz, C = ey * ey + ez * ez - V_R * V_R;
        const disc = B * B - A * C;
        if (A < 1e-9 || disc < 0) continue;
        let t = (-B + Math.sqrt(disc)) / A;
        let x = cam.ex + dx * t;
        const y = cam.ey + dy * t, z = cam.ez + dz * t;
        let endWall = false;
        if (x < -PIT_L - 6 || x > 22) { const xw = x < -PIT_L - 6 ? -PIT_L - 6 : 22; t = (xw - cam.ex) / dx; x = xw; endWall = true; }
        if (y < DEPTH - 0.2 && !endWall) continue;
        const depth = t;
        if (depth <= 0.05) continue;
        let R: number, G: number, B2: number, g = 0;
        if (endWall) {
          // the gable walls at both ends: dark, with a band of high windows
          const yy = cam.ey + dy * t, zz = cam.ez + dz * t;
          const win = yy > 14 && yy < 18 && fract(zz / 4) < 0.7;
          R = win ? sky[0] * 0.8 : 0.03; G = win ? sky[1] * 0.8 : 0.03; B2 = win ? sky[2] * 0.8 : 0.035;
          g = win ? GL.eq : 0;
        } else {
          const ang = Math.atan2(z, y - V_YC); // 0 at the crown
          const rib = fract(x / 8) < 0.05;
          const purlin = fract((ang * V_R) / 3.2) < 0.12;
          const light = Math.abs(ang * V_R) < 3.5;
          // the underside of the roof: faint lamp glow from below, sky through the skylight strip
          const glow = lampK * 0.05 * (1 - Math.abs(ang) * 0.6);
          if (light) { R = sky[0] * 0.45; G = sky[1] * 0.45; B2 = sky[2] * 0.45; }
          else { R = 0.025 + glow * 1.1; G = 0.022 + glow * 0.75; B2 = 0.024 + glow * 0.45; }
          const pc = depth * 0.0 + 1 / Math.max(1, cam.f / 12 / depth);
          const ribVis = 8 * (cam.f / 12 / depth) > 2;
          // the steel ribs: only a faint line of light in the background glow (no letters: they read as cables)
          if (rib && ribVis) { R += 0.015; G += 0.014; B2 += 0.013; }
          void purlin;
        }
        Z[i] = depth; cv.tag[i] = 8;
        cv.washSet(i, R, G, B2);
        if (g) cv.set(i, g, R * 0.55, G * 0.55, B2 * 0.55);
      }
    }
    void tt;
  }

  /** Lamps hanging from the ribs, their cones of light in the dusty air, and dust motes drifting in them. */
  private lampsAndDust(tt: number) {
    const cv = this.cv, cam = this.cam, s = this.s;
    const on = 0.3 + 0.7 * s.lights;
    for (let k = 0; k < this.lamps.length; k++) {
      const q = this.lamps[k];
      if (!cam.project(q[0], q[1], q[2])) continue;
      const sx = cam.sx, sy = cam.sy, d = cam.sd;
      if (sx < -30 || sx > cv.cols + 30) continue;
      // dim lamps: a small point and a faint halo (no cones or shafts: the army is the subject)
      cv.putF(sx, sy, d, GL.dot, 0.5 * on, 0.45 * on, 0.36 * on);
      cv.washGlow(sx, sy, Math.max(1.5, 0.8 * cam.ppm * 1.5), 0.08 * on, 0.07 * on, 0.05 * on);
    }
    // dust motes: they float on slow loops and catch the light near the lamps and the scan light
    for (let k = 0; k < this.motes.length; k++) {
      const q = this.motes[k];
      const ph = (TAU * (2 + (k % 3)) * tt) / L + q[3] * 20;
      const x = q[0] + 0.8 * Math.sin(ph), y = q[1] + 0.5 * Math.sin(ph * 0.5 + 1), z = q[2] + 0.8 * Math.cos(ph);
      let lit = 0;
      // the lamps stand on a 13 m grid: only the nearest column of lamps can light a mote
      for (let j = 0; j < this.lamps.length; j++) { const l = this.lamps[j]; const ddx = l[0] - x; if (ddx > 3 || ddx < -3) continue; const dd = ddx * ddx + (l[2] - z) ** 2; if (dd < 9) lit = Math.max(lit, (1 - dd / 9) * on); }
      const sd = Math.hypot(x - this.scan[0], z - this.scan[1]);
      lit = Math.max(lit, this.scan[2] * Math.max(0, 1 - sd / 5));
      if (lit < 0.1) continue;
      if (!cam.project(x, y, z)) continue;
      const tw = 0.6 + 0.4 * Math.sin((TAU * (7 + (k % 5)) * tt) / L + k);
      const b = lit * tw * clamp01(1.5 - cam.sd / 40);
      if (b < 0.08) continue;
      cv.putF(cam.sx, cam.sy, cam.sd - 0.1, GL.dot, 0.8 * b, 0.74 * b, 0.6 * b);
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    this.s = s;
    this.path.at(tt / L, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    // look west down the corridors, the aim wandering across the ranks and a little up and down
    cam.lookAt(ex, ey, ez, ex - 40, 1.12 + 0.36 * sway(tt, L, 2, 3, 0.5), ez * 0.65 + 5 * sway(tt, L, 1, 3, 1.3));
    this.scanLight(tt);
    // mesh lights: the lamps (stronger at night) and the scan light
    this.lights.clear();
    const lampK = 0.25 + 0.75 * s.lights;
    for (const l of this.lamps) this.lights.add(l[0], 7, l[2], 0.6 * lampK, 0.5 * lampK, 0.36 * lampK, 30);
    for (const l of this.floods) this.lights.add(l[0], l[1], l[2], 1.2 * lampK, 1.1 * lampK, 0.95 * lampK, 28);
    this.lights.add(this.scan[0], 3, this.scan[1], 2.0 * this.scan[2], 1.4 * this.scan[2], 0.7 * this.scan[2], 9);
    cv.curTag = 9;
    for (const q of this.sol) this.soldier(q, tt);
    for (let k = 0; k < this.horses.length; k++) {
      const h = this.horses[k];
      for (let j = 0; j < 4; j++) this.horse(h[0], h[1] - 1.2 + j * 0.8, k * 4 + j);
    }
    cv.curTag = 6;
    // visitors on the galleries along the rim: tiny faceless silhouettes walking
    for (let k = 0; k < this.visitors.length; k++) {
      const v = this.visitors[k];
      const x = v[0] + 3 * Math.sin((TAU * (1 + (k % 2)) * tt) / L + v[2] * 9);
      figure(cv, cam, s, x, DEPTH, v[1], 1.7, [0.16 + 0.2 * s.lights, 0.13 + 0.14 * s.lights, 0.12 + 0.08 * s.lights], fract((tt * 9) / L + v[2]));
    }
    this.mesh.draw(cv, cam, s, tt, this.lights);
    this.vault(tt);
    atmosphere(cv, cam, s, tt, L, { density: 1, height: 30, mist: 0.25, mistLo: 0, mistHi: 6, mistScale: 30, mistDrift: 1, drop: 0.9, mistGlyphs: false });
    this.lampsAndDust(tt);
    // the scan light's own glow where it passes
    if (this.scan[2] > 0.05 && cam.project(this.scan[0], 2.6, this.scan[1])) cv.washGlow(cam.sx, cam.sy, Math.max(3, 4 * cam.ppm * 1.5), 0.3 * this.scan[2], 0.2 * this.scan[2], 0.08 * this.scan[2]);
    cv.outline([s.rim[0] * 0.3 + 0.05, s.rim[1] * 0.25 + 0.04, s.rim[2] * 0.2 + 0.03], 1, 1.12, 4, [5, 8, 9]);
    void noiseP; void smooth;
  }
}

export const scene = { id: 'china-terracotta-army', name: 'Terracotta Army', create: (o: SceneOptions) => new TerracottaArmy(o) } satisfies SceneDef;
