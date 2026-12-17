// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Tianmen Mountain, Zhangjiajie, Hunan; facts from Wikipedia "Tianmen Mountain"
// and tourism write-ups of Tianmen Cave, the Heaven's Gate stairway and Tongtian Avenue):
// - A broad limestone massif (summit 1,518.6 m, fetched) whose sheer grey cliff is pierced by Tianmen Cave, the
//   "Heaven's Gate": a natural arch 131.5 m high (fetched); 57 m wide, 60 m deep, floor near 1,260 m are recalled,
//   not fetched. Sky shows straight through it; clouds stream through it.
// - The 999-step "Stairway to Heaven" climbs straight up to the cave floor at about 45 degrees (999 steps and the
//   45 degrees fetched; 182 m of rise on 190 m of run is my estimate) on a spur below the arch; lamps at night.
// - Tongtian Avenue: 11 km of road with 99 bends (fetched) stacked in hairpins on the slope below; cars climb it.
// - The Tianmen cableway (7,455 m, 98 cabins, 1,279 m of ascent: fetched) crosses the slopes beside the cliff on
//   tall pylons; the cliff-edge glass skywalk (recalled) runs along the face near the top; pines on the rim.
// - Viewpoint: the sheet says "from the Tianmen Cave looking up"; the camera looks up at the cave from below and
//   in front of it (the classic view over the stairway), sweeping out over the road's hairpins and back.
// - Moods: sunset raking the cliff, blue hour, a moonlit night with the moon framed in the gate, misty dawn.
//   The camera rises toward the gate on a slow closed loop and sinks back along the other side.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, GL, RAMP, rampGlyph } from '../kit/canvas.js';
import { Camera, LoopPath, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { Mesh, Lights, mat, Material } from '../kit/mesh.js';
import { flock, glowPoint, lightTrail, stroke } from '../kit/cast.js';
import { cloudSea } from '../kit/china-zhangjiajie-cloudsea.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, noise, smooth } from '../kit/core.js';

const L = 120;
const PAINT: PaintStyle = { near: 0.6, far: 0.55, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
// the gate (metres; the cliff face is the plane z ~ 0, the mountain lies at +z, x to the right)
const GATE_Y0 = 1262, GATE_H = 131.5, GATE_W = 57, GATE_D = 60;
const GATE_CY = GATE_Y0 + GATE_H * 0.5;
const STAIR_RUN = 190, STAIR_W = 12;

const NIGHT = { ...MOODS.night, key: [0.46, 0.52, 0.74], amb: [0.11, 0.12, 0.2], rim: [0.6, 0.7, 1.0], fog: [0.05, 0.06, 0.11], fogDensity: 0.0006, exposure: 1.4 };
const GOLDEN = { ...MOODS.golden, sunElev: 9, fogDensity: 0.0008 };
const SUNSET = { ...MOODS.sunset, sunElev: 2, fogDensity: 0.0009 };
const DAWN = { ...MOODS.mist, fogDensity: 0.0014, horizon: [0.24, 0.24, 0.26] };

/** Half width of the gate opening at height y (0 outside its height range); a tall arch with a slight wobble. */
function gateHalf(y: number): number {
  const q = y - GATE_Y0;
  if (q < 0 || q > GATE_H) return 0;
  const shoulder = GATE_H - 34;
  const w = GATE_W * 0.5 * (1 + 0.10 * Math.sin(q * 0.076) + 0.038 * Math.sin(q * 0.21));
  if (q <= shoulder) return w * (1 - 0.06 * (q / shoulder));
  const u = (q - shoulder) / 34;
  return w * 0.94 * Math.sqrt(Math.max(0, 1 - u * u));
}
const gateAxis = (y: number) => { const t = (y - GATE_Y0) / GATE_H; return 9 * t * t - 4.2 * Math.sin(t * Math.PI); };
/** The cliff face: recedes at the wings (a shallow amphitheatre), rough relief away from the gate. */
const faceZ = (x: number, y: number) => 0.0001 * x * x + (38 * (fbm(x / 110, y / 90) - 0.5) + 22 * Math.sin(x / 150 + 1)) * smooth(50, 180, Math.hypot(x, (y - GATE_CY) * 0.8));
// (the wings fall away into wooded shoulders so the face does not end in a cut-off wall)
const cliffTop = (x: number) => Math.max(950, 1440 + 55 * (noise(x / 110 + 3, 1.7) - 0.5)
  + 22 * (noise(x / 35, 5.1) - 0.5) - 0.00155 * x * x - 200 * smooth(240, 660, Math.abs(x)));
const cliffBase = (x: number) => Math.min(1000 + 30 * noise(x / 90, 4.2), cliffTop(x) - 25);
/** The slope below the cliff (forest), with spurs, and the stair spur rising to the gate floor. */
function slopeH(x: number, z: number): number {
  if (z > 25) {
    // behind the face: the summit plateau, cut deep behind the gate so the sky shows through it
    const top = cliffTop(x) - 20;
    return Math.abs(x) < 110 ? 900 : top;
  }
  const base = 230 + 830 * Math.exp((Math.min(0, z) + 30) / 1150);
  const spurs = 110 * (fbm(x / 140, z / 200) - 0.5) + 45 * Math.sin(x / 85 + z / 300);
  let h = base + spurs * smooth(-60, -400, z);
  // the steep apron below the plaza that Tongtian Avenue zigzags up (faces the valley, so the hairpins stack)
  if (z > -760 && z < -150) {
    const ap = 1072 + (Math.min(z, -STAIR_RUN - 40) + STAIR_RUN + 40) * 0.62 - Math.max(0, Math.abs(x) - 330) * 0.9;
    if (ap > h) h = ap;
  }
  // the stair spur: a ridge at 45 degrees from the plaza (z = -STAIR_RUN) up to the gate floor
  if (z > -STAIR_RUN - 60) {
    const zz = Math.min(0, Math.max(-STAIR_RUN, z));
    const crest = GATE_Y0 - 4 + (zz / STAIR_RUN) * 182;
    const sp = crest - Math.max(0, Math.abs(x) - 12) * 2.4;
    if (sp > h) h = sp;
  }
  return h;
}

/**
 * Shadowed rock and forest are stippled: a share of their dim letters is dropped (their background light stays),
 * keyed to the world point under the cell (a grain of about a cell there), so the stipple sticks to the mountain
 * as the camera moves. Keeps the lit share of a frame that is all mountain honest and leaves dark between the
 * letters of the shadows.
 */
function stipple(cv: Canvas, cam: Camera, tags: number, tt: number) {
  const gl = cv.g.glyph, ink = cv.g.ink, Z = cv.z, TG = cv.tag, cols = cv.cols;
  const CA = cam.colA, CB = cam.colB, RY = cam.rowY;
  const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  const k = 12 / cam.f; // metres per column per metre of depth
  for (let i = 0; i < gl.length; i++) {
    if (!gl[i] || !((tags >> TG[i]) & 1)) continue;
    const j = i * 3, m = ink[j] > ink[j + 1] ? (ink[j] > ink[j + 2] ? ink[j] : ink[j + 2]) : ink[j + 1] > ink[j + 2] ? ink[j + 1] : ink[j + 2];
    if (m > 0.55 && TG[i] !== 2) continue;
    const c = i % cols, r = (i - c) / cols, d = Z[i];
    const a = CA[c], b = CB[c], Y = RY[r];
    const px = cam.ex + (rx * a + ux * Y + fx * b) * d, py = cam.ey + (ry * a + uy * Y + fy * b) * d, pz = cam.ez + (rz * a + uz * Y + fz * b) * d;
    const g = Math.pow(2, Math.round(Math.log2(Math.max(0.5, d * k * 1.5))));
    const gx = Math.floor(px / g), gy = Math.floor(py / g), gz = Math.floor(pz / g);
    if (m < 0.55 && ihash(gx, gy, gz) < 0.66 * (1 - m / 0.55)) { gl[i] = 0; continue; }
    // the forest re-picks its leaf letter a dozen times per loop, staggered per grain of ground (keyed to the
    // world point): the slope below the cliff barely crosses a cell while the camera drifts in
    if (TG[i] === 2 && gl[i] !== GL.pipe && gl[i] !== GL.slash && gl[i] !== GL.back) {
      const sh = Math.floor((tt * 12) / L + ihash(gx, gz, 5)) % 12;
      gl[i] = rampGlyph(RAMP.foliage, Math.min(1, m * 1.6), (ihash(gx, gz, 60 + sh) - 0.5) * 1.4);
    }
  }
}

class Tianmen implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: DAWN },
    { at: 0.12, mood: { ...MOODS.morning, fogDensity: 0.0009 } },
    { at: 0.24, mood: GOLDEN },
    { at: 0.38, mood: SUNSET },
    { at: 0.48, mood: MOODS.dusk },
    { at: 0.58, mood: MOODS.blue },
    { at: 0.66, mood: NIGHT },
    { at: 0.88, mood: MOODS.dawn },
  ], L, -110, 200, 24); // the moon stands behind the viewer, so the face is moonlit
  private sky: Sky;
  private hf: Heightfield;
  private cliff = new Mesh();
  private stairs = new Mesh();
  private flora = new Flora();
  private lights = new Lights(8);
  private path: LoopPath;
  private road: number[][] = [];
  private cable: number[][][] = [];
  private pylons: number[][] = [];
  private skywalk: number[][] = [];
  private p = new Float64Array(6);
  private wide: boolean;
  private aimY: number;

  constructor(o: SceneOptions) {
    // (a longer lens from about 1 km out: the arch stays over a fifth of the frame height while the stairway and the
    // road's hairpins below it stay in the same frame)
    this.cam = new Camera(o.cols, o.rows, { vfov: 41, minHFov: 36, minVFov: 39 });
    this.wide = this.cam.cyl;
    this.aimY = byAspect(this.cam.aspect, -17, 0);
    this.sky = new Sky(L, { seed: o.seed, moonSize: 3.2, clouds: [{ alt: 1600, scale: 900, cover: 0.4, drift: 1, gain: 0.7 }] });
    // ---- the cliff with the gate
    const C = this.cliff;
    C.tag = 4; C.loop = L; C.shimmer = 14; C.wave = [0.24, 5, 260, L]; // (a quicker light wave: far rock thins to the same light letter, so its colour must move)
    const rock: Material = mat([0.5, 0.48, 0.45], RAMP.rock, {
      wash: 0.16, dither: 0.55, // (enough dither that the shimmer re-pick can change the letter: burn-in)
      shade: (f) => {
        // the opening: cells of the front face inside the arch are cut out (sky and tunnel show through)
        if (f.z < GATE_D * 0.5 && Math.abs(f.x - gateAxis(f.y)) < gateHalf(f.y) && f.ny < 0.5) { f.discard = true; return; }
        // the letter is re-picked from the rock family a dozen times per loop, staggered by 1.5 m patches of the
        // face itself (keyed to the rock, not the screen): close to the cliff the camera barely moves across a cell
        const shp = Math.floor((f.tt * 12) / f.L + ihash(Math.floor(f.x / 1.5), Math.floor(f.y / 1.5), 2)) % 12;
        f.glyph = rampGlyph(RAMP.rock, f.lum, (ihash(Math.floor(f.x / 1.5), Math.floor(f.y / 1.5), 40 + shp) - 0.5) * 1.3);
        // limestone: rain-stain streaks running down (keyed to x), ochre patches, shrubs on ledges
        const col = Math.floor(f.x / 3.5);
        const st = ihash(col, Math.floor(f.y / 45), 7);
        const big = noise(f.x / 60, f.y / 40 + 2);
        let k = 0.75 + 0.45 * big;
        if (st < 0.08) { k *= 0.55 + 0.1 * Math.sin((TAU * 5 * f.tt) / f.L + f.y * 0.05); if (3.5 * f.cpm > 1.6) f.glyph = GL.bang; }
        // ledges every few tens of metres (horizontal breaks so it is not a dam wall)
        const ledge = fract(f.y / 23 + 0.4 * noise(f.x / 50, 1));
        if (ledge < 0.05 && f.cpm * 23 > 3 && big > 0.58) { f.glyph = GL.dot; k *= 0.76; }
        const och = 1 - big;
        f.oR *= k * (1 + 0.25 * och); f.oG *= k * (1 + 0.1 * och); f.oB *= k * (1 - 0.1 * och);
        const veg = noise(f.x / 22, f.y / 9 + 4) * 0.8 + 0.2 * ihash(Math.floor(f.x / 4), Math.floor(f.y / 3), 3);
        if (veg > 0.62 || (ledge < 0.2 && veg > 0.45)) {
          f.oR *= 0.4; f.oG *= 0.85; f.oB *= 0.42;
          if (f.cpm * 6 > 2) {
            // (re-picked a few times per loop, staggered: far off the patch moves too little across cells to change it)
            const sh = Math.floor((f.tt * 9) / f.L + ihash(Math.floor(f.x / 3), Math.floor(f.y / 3), 1)) % 9;
            const h = ihash(Math.floor(f.x * 0.7), Math.floor(f.y * 0.6), 5 + sh * 31); f.glyph = h < 0.35 ? GL.amp : h < 0.7 ? GL.star : GL.dquote; }
        }
      },
    });
    const inner: Material = mat([0.42, 0.4, 0.38], RAMP.rock, { wash: 0.1, dither: 0.9 });
    const face = (a: number[], b: number[], c: number[], d: number[] | null, m: Material, hx: number, hy: number, hz: number) => {
      const q = d ?? c;
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = q[0] - a[0], vy = q[1] - a[1], vz = q[2] - a[2];
      const nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux;
      if (nx * hx + ny * hy + nz * hz >= 0) C.quad(a, b, c, d, m);
      else if (d) C.quad(b, a, d, c, m); else C.quad(b, a, c, null, m);
    };
    const NX = 84, NY = 20, W = 1000;
    const P = (i: number, j: number) => {
      const x = -W + (2 * W * i) / NX;
      const y0 = cliffBase(x), y1 = cliffTop(x);
      const y = y0 + ((y1 - y0) * j) / NY;
      return [x, y, faceZ(x, y)];
    };
    for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) face(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), rock, 0, 0, -1);
    // the summit rim: a short lip back from the top edge so the crest reads from below
    for (let i = 0; i < NX; i++) {
      const a = P(i, NY), b = P(i + 1, NY);
      face(a, b, [b[0], b[1] + 6, b[2] + 30], [a[0], a[1] + 6, a[2] + 30], rock, 0, 1, -0.3);
    }
    // the tunnel through the cliff: walls around the arch outline, inward facing, and the floor
    const gateFaces = C.nFaces;
    const N = 28;
    const outline: number[][] = [];
    for (let k = 0; k <= N; k++) {
      // up the left side, over the top, down the right side
      const s = k / N;
      const y = s < 0.5 ? GATE_Y0 + GATE_H * Math.min(1, s * 2) : GATE_Y0 + GATE_H * Math.min(1, (1 - s) * 2);
      const side = s < 0.5 ? -1 : 1;
      const yy = Math.min(GATE_Y0 + GATE_H - 0.01, y);
      outline.push([gateAxis(yy) + side * gateHalf(yy), yy]);
    }
    for (let k = 0; k < N; k++) {
      const [x0, y0] = outline[k], [x1, y1] = outline[k + 1];
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      face([x0, y0, -1], [x1, y1, -1], [x1, y1, GATE_D], [x0, y0, GATE_D], inner, -mx, GATE_CY - my, 0);
      // Fractured limestone just outside the aperture catches more light than its recessed walls.
      const rim = (x: number, y: number, side: number) => [
        x + side * (3 + 4 * noise(y / 12, side + 2)), y + 6 * smooth(GATE_CY, GATE_Y0 + GATE_H, y), -2,
      ];
      const a = rim(x0, y0, k < N / 2 ? -1 : 1);
      const b = rim(x1, y1, k + 1 < N / 2 ? -1 : 1);
      face([x0, y0, -2], [x1, y1, -2], b, a, rock, 0, 0, -1);
    }
    const hw0 = gateHalf(GATE_Y0 + 0.01);
    face([-hw0, GATE_Y0, -2], [hw0, GATE_Y0, -2], [hw0, GATE_Y0, GATE_D], [-hw0, GATE_Y0, GATE_D], inner, 0, 1, 0);
    C.tagFacesFrom(gateFaces, 10);
    // ---- the stairway: a straight strip of steps on the spur, with balustrades
    const S = this.stairs;
    S.tag = 5; S.loop = L; S.shimmer = 10;
    const steps: Material = mat([0.9, 0.87, 0.8], RAMP.marble, { emit: [0.05, 0.045, 0.04],
      wash: 0.16,
      shade: (f) => {
        // treads every 0.2 m of rise: too fine to resolve, so bands of 999 / k steps read as flights and landings
        const flight = fract(f.v / 21);
        if (flight < 0.12) { f.glyph = GL.eq; f.oR *= 1.1; f.oG *= 1.1; f.oB *= 1.1; return; }
        f.glyph = f.cpm > 1.5 ? (fract(f.v / 0.6) < 0.5 ? GL.under : GL.eq) : f.uGlyph;
        if (Math.abs(f.u - STAIR_W / 2) > STAIR_W / 2 - 0.9) { f.glyph = f.vGlyph; f.oR *= 0.6; f.oG *= 0.6; f.oB *= 0.6; }
      },
    });
    const sz0 = -STAIR_RUN - 8, sy0 = GATE_Y0 - 182 - 6;
    S.quad([-STAIR_W / 2, sy0 + 1, sz0], [STAIR_W / 2, sy0 + 1, sz0], [STAIR_W / 2, GATE_Y0 + 0.5, -2], [-STAIR_W / 2, GATE_Y0 + 0.5, -2], steps);
    // the plaza at the foot of the stairs
    S.quad([-35, sy0 + 0.8, sz0 - 40], [35, sy0 + 0.8, sz0 - 40], [35, sy0 + 0.8, sz0 + 2], [-35, sy0 + 0.8, sz0 + 2], mat([0.55, 0.53, 0.5], RAMP.stone, { wash: 0.12, shade: (f) => { if (fract(f.u / 5) < 0.12) f.glyph = f.vGlyph; } }));
    // ---- terrain: slopes, spurs, plateau (repeats every 4 km; the camera stays near the middle)
    const hf = new Heightfield(512, 8, -2048, -3400);
    hf.each((x, z) => slopeH(x, z));
    hf.paint([{ ...TERRAIN_MATS.forest, albedo: [0.16, 0.34, 0.15] }, { ...TERRAIN_MATS.limestone, albedo: [0.5, 0.5, 0.48] }, { ...TERRAIN_MATS.forest, albedo: [0.08, 0.2, 0.1] }],
      (x, z, _h, slope) => (slope > 0.9 ? 1 : ihash(Math.floor(x / 24), Math.floor(z / 24)) < 0.4 ? 2 : 0), 0.45);
    this.hf = hf;
    // ---- Tongtian Avenue: hairpins stacked on the slope below the plaza, draped on the ground
    const bends = 14;
    const road: number[][] = [];
    for (let b = 0; b <= bends; b++) {
      const z = -STAIR_RUN - 55 - 34 * (bends - b) - 5 * Math.sin(b * 1.7);
      const halfW = 150 + 140 * ((bends - b) / bends) + 25 * Math.sin(b * 2.3);
      const side = b & 1 ? 1 : -1;
      // each leg runs across the slope; the bend swings round a little further down
      for (let k = 0; k <= 6; k++) {
        const u = k / 6;
        const x = side * halfW * (1 - 2 * u) + (b === bends ? 0 : 0);
        const zz = z - 25 * Math.sin(Math.PI * u) * 0.3;
        road.push([x, slopeH(x, zz) + 1.5, zz]);
      }
    }
    road.push([0, slopeH(0, -STAIR_RUN - 48) + 1.5, -STAIR_RUN - 48]);
    this.road = road;
    // ---- the cableway: from the valley (lower left) up the slopes to the summit (right of the gate)
    const A = [-1900, 420, -3200], B = [760, cliffTop(760) + 10, 120];
    const npy = 6;
    for (let k = 1; k < npy; k++) {
      const u = k / npy;
      const x = A[0] + (B[0] - A[0]) * u, z = A[2] + (B[2] - A[2]) * u;
      const g = slopeH(x, z);
      this.pylons.push([x, g, z, g + 60]);
    }
    // two cables (up and down), sagging between pylons
    for (const off of [-5, 5]) {
      const pts: number[][] = [];
      const anchors = [[A[0], A[1] + 20, A[2]], ...this.pylons.map((p) => [p[0], p[3], p[2]]), [B[0], B[1] + 18, B[2]]];
      for (let s = 0; s + 1 < anchors.length; s++) {
        const a = anchors[s], b = anchors[s + 1];
        for (let k = 0; k < 12; k++) {
          const u = k / 12, sag = 4 * u * (1 - u) * Math.hypot(b[0] - a[0], b[2] - a[2]) * 0.03;
          pts.push([a[0] + (b[0] - a[0]) * u + off * 0.4, a[1] + (b[1] - a[1]) * u - sag, a[2] + (b[2] - a[2]) * u - off]);
        }
      }
      const e = anchors[anchors.length - 1];
      pts.push([e[0] + off * 0.4, e[1], e[2] - off]);
      this.cable.push(pts);
    }
    // ---- the glass skywalk: a ledge path along the face near the top, left of the gate
    for (let x = -820; x <= -260; x += 14) { const y = cliffTop(x) - 55 + 12 * Math.sin(x / 90); this.skywalk.push([x, y, faceZ(x, y) - 2]); }
    // ---- pines on the summit rim and on the spur's flanks
    for (let k = 0; k < 120; k++) {
      const x = -W + ihash(k, 1) * 2 * W;
      if (Math.abs(x) < 50) continue;
      const y = cliffTop(x);
      this.flora.add('pine', x, y + 2, faceZ(x, y) + 6 + ihash(k, 2) * 14, 12 + 10 * ihash(k, 3), (ihash(k, 4) - 0.5) * 6, k);
    }
    for (let k = 0; k < 50; k++) {
      const z = -STAIR_RUN - 30 + ihash(k, 5) * (STAIR_RUN - 70), side = k & 1 ? 1 : -1;
      const x = side * (STAIR_W / 2 + 6 + ihash(k, 6) * 26);
      this.flora.add('pine', x, slopeH(x, z) - 1, z, 7 + 6 * ihash(k, 7), side * 2, 200 + k);
    }
    this.flora.colors = { leaf: [0.12, 0.3, 0.14], leaf2: [0.2, 0.4, 0.18], trunk: [0.25, 0.2, 0.15], flower: [1, 1, 1] };
    this.flora.windK = 0.5;
    // ---- the camera: rises toward the gate on the right, sinks back on the left (a closed loop)
    // the camera: a slow loop that sweeps in close below the gate (looking up at it over the stairway) and drifts
    // back out over the hairpins of the road (a closed loop, so it never rests)
    this.path = new LoopPath([
      [-31, 1210, -385], [-12, 1228, -356], [21, 1225, -344], [34, 1210, -355],
      [19, 1198, -379], [-13, 1197, -392], [-29, 1202, -390],
    ]);
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const ph = tt / L;
    this.path.at(ph, this.p);
    const ex = this.p[0], ey = this.p[1], ez = this.p[2];
    // aim between the gate and the stairway, wandering
    // (near the gate aim at the arch and the top of the stairs; far out, lower, over the road)
    // aim between the gate and the hairpins below it, drifting (a fixed aim leaves static cells)
    cam.lookAt(ex, ey, ez, 14 * sway(tt, L, 2, 5) - ex * 0.12, GATE_Y0 + 61 + this.aimY + 9 * sway(tt, L, 3, 4, 1), 0);
    const n = s.lights;
    this.lights.clear();
    // a warm light inside the gate floor at night (the stair lamps reach the tunnel walls)
    this.lights.add(0, GATE_Y0 + 6, -8, 1.6 * n, 1.0 * n, 0.5 * n, 90);
    const gainC = 1.15 + 0.15 * s.night; // (the moon in front lights the face by itself at night)
    this.cliff.draw(cv, cam, s, tt, this.lights, 0, 0, 0, 0, 0, gainC);
    this.stairs.draw(cv, cam, s, tt, this.lights, 0, 0, 0, 0, 0, 1.7 + 0.8 * s.night);
    // stair lamps along both balustrades, and tiny climbers
    const sy0 = GATE_Y0 - 182;
    for (let k = 0; k <= 24; k++) {
      const u = k / 24, z = -STAIR_RUN + STAIR_RUN * u, y = sy0 + 182 * u + 1.2;
      for (const side of [-1, 1]) {
        const fl = 0.85 + 0.15 * Math.sin((TAU * 7 * tt) / L + k * 1.3 + side);
        glowPoint(cv, cam, side * (STAIR_W / 2 + 0.6), y, z, n > 0.3 ? GL.o : GL.dot, (0.25 + n * 0.85) * fl, (0.2 + n * 0.6) * fl, (0.15 + n * 0.25) * fl, n > 0.2 ? 3 : 0, 0.35 * n);
      }
    }
    for (let k = 0; k < 9; k++) {
      const u = fract(ph * 3 + ihash(k, 11)), z = -STAIR_RUN + STAIR_RUN * u, y = sy0 + 182 * u + 1.6;
      if (cam.project((ihash(k, 12) - 0.5) * 8, y, z)) cv.putF(cam.sx, cam.sy, cam.sd - 0.3, GL.i, 0.18 + 0.3 * s.key[0], 0.15 + 0.25 * s.key[1], 0.14 + 0.2 * s.key[2]);
    }
    this.flora.draw(cv, cam, s, tt, L, 2600, 1);
    drawTerrain(cv, cam, this.hf, s, { tag: 2, gain: 1.2 + 0.1 * s.night, near: 60, far: 3400, grow: 0.02, wave: [0.18, 2, 450, L], tt });
    // the road: pale ribbon draped on the slope (drawn after terrain, just in front of it)
    const rd = this.road, rk = 0.34 + 0.4 * (s.key[0] * 0.5 + s.amb[0] * 1.5);
    // the ribbon is sampled every 3 m along the road: its letter (kerb dashes, crash barrier) and a slow sheen of
    // passing headlights are keyed to the distance along the road, so a long leg never pins one letter to a cell
    cv.curTag = 9;
    let along = 0;
    const sheen = (TAU * 3 * tt) / L;
    for (let k = 0; k + 1 < rd.length; k++) {
      const a = rd[k], b = rd[k + 1];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]), ns = Math.max(1, Math.round(len / 3));
      for (let q = 0; q < ns; q++) {
        const u = q / ns, x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u, z = a[2] + (b[2] - a[2]) * u;
        const sIdx = Math.floor((along + len * u) / 3);
        if (!cam.project(x, y, z)) continue;
        const w = rk * (0.8 + 0.3 * Math.sin(sheen - (along + len * u) / 45));
        const gl = ihash(sIdx, 17) < 0.3 ? GL.eq : ihash(sIdx, 18) < 0.5 ? GL.dash : GL.under;
        cv.putF(cam.sx, cam.sy, cam.sd - 3, gl, w * 1.05, w, w * 0.95);
      }
      along += len;
    }
    // street lamps along the hairpins at night (every 30 m), so the zigzag reads in the dark
    if (n > 0.15) {
      let acc = 0;
      for (let k = 0; k + 1 < rd.length; k++) {
        const a = rd[k], b = rd[k + 1];
        const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
        for (let q = Math.ceil(acc / 30) * 30 - acc; q < len; q += 30) {
          const u = q / len, j = Math.round((acc + q) / 30);
          const fl = 0.85 + 0.15 * Math.sin((TAU * 6 * tt) / L + j * 1.9);
          glowPoint(cv, cam, a[0] + (b[0] - a[0]) * u, a[1] + 3 + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, GL.dot, 1 * n * fl, 0.72 * n * fl, 0.38 * n * fl, 4, 0.35);
        }
        acc += len;
      }
    }
    // cars: headlights up, tail lights down; dim by day
    const day = 0.35 + 0.65 * n;
    lightTrail(cv, cam, tt, L, rd, this.wide ? 44 : 30, 2, [1 * day, 0.95 * day, 0.75 * day], [1 * day, 0.25 * day, 0.12 * day], 3);
    // cableway: pylons, cables, cabins
    const ck = 0.16 + 0.25 * (s.key[0] * 0.4 + s.amb[0]);
    for (const p of this.pylons) {
      stroke(cv, cam, p[0] - 5, p[1], p[2], p[0], p[3], p[2], ck, ck, ck * 1.1);
      stroke(cv, cam, p[0] + 5, p[1], p[2], p[0], p[3], p[2], ck, ck, ck * 1.1);
      stroke(cv, cam, p[0] - 7, p[3], p[2], p[0] + 7, p[3], p[2], ck, ck, ck * 1.1);
    }
    for (let c = 0; c < 2; c++) {
      const pts = this.cable[c];
      for (let k = 0; k + 1 < pts.length; k++) stroke(cv, cam, pts[k][0], pts[k][1], pts[k][2], pts[k + 1][0], pts[k + 1][1], pts[k + 1][2], ck * 0.8, ck * 0.8, ck * 0.9);
      // cabins on this cable, moving up (c = 0) or down (c = 1); a closed belt, one lap per loop
      const nC = 22, m = pts.length - 1;
      for (let k = 0; k < nC; k++) {
        const u = fract((c ? -1 : 1) * ph * 2 + k / nC) * m;
        const i = Math.floor(u), f = u - i, a = pts[i], b = pts[Math.min(m, i + 1)];
        const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f - 4, z = a[2] + (b[2] - a[2]) * f;
        if (!cam.project(x, y, z)) continue;
        const sz = cam.ppm * 3;
        const R = 0.55 + 0.45 * n, G2 = 0.18 + 0.5 * n, B2 = 0.1 + 0.2 * n;
        if (sz < 1.2) cv.putF(cam.sx, cam.sy, cam.sd - 1, n > 0.4 ? GL.o : GL.dot, R * 0.8, G2 * 0.8, B2);
        else { cv.putF(cam.sx - 0.5, cam.sy, cam.sd - 1, GL.lbr, R, G2, B2); cv.putF(cam.sx + 0.5, cam.sy, cam.sd - 1, GL.rbr, R, G2, B2); }
      }
    }
    // the skywalk: a thin pale line on the face, lamps at night
    const sw = this.skywalk;
    for (let k = 0; k + 1 < sw.length; k++) {
      const a = sw[k], b = sw[k + 1];
      stroke(cv, cam, a[0], a[1], a[2], b[0], b[1], b[2], 0.3 + 0.45 * n, 0.32 + 0.35 * n, 0.34 + 0.2 * n, GL.under);
      if (n > 0.3 && k % 3 === 0) glowPoint(cv, cam, a[0], a[1] + 1, a[2], GL.dot, 0.9 * n, 0.75 * n, 0.45 * n, 3, 0.3);
    }
    // clouds below the gate (a low cloud sea in the valley) and mist streaming through the gate
    cloudSea(cv, cam, s, tt, L, { level: 640, scale: 260, cover: 0.36, drift: 1, close: [800, 3000], gain: 0.95, letters: 0.12, billow: 50 });
    const fogO = { density: 1.2, height: 700, base: 200, mist: 0.55, mistLo: 700, mistHi: 980, mistScale: 220, mistDrift: 1, thin: 1.2, drop: 0.72 };
    atmosphere(cv, cam, s, tt, L, fogO, false);
    this.sky.draw(cv, cam, s, tt);
    // the gate: sky light pouring through the opening (only the cells the sky shows through)
    if (cam.project(0, GATE_CY, GATE_D)) {
      // day: bright pale blue sky through the hole; dusk: the orange glow; night: a luminous moonlit opening
      const d = 1 - s.night, warm = clamp01((14 - s.sunElev) / 12) * d;
      const R = 0.22 + 0.42 * d - 0.1 * warm + 0.55 * warm * s.glow[0], G = 0.26 + 0.44 * d - 0.2 * warm + 0.3 * warm * s.glow[1], B = 0.42 + 0.42 * d - 0.35 * warm + 0.1 * warm * s.glow[2];
      const gk = 0.23 + 0.26 * s.night;
      cv.washGlow(cam.sx, cam.sy, Math.max(2, GATE_W * cam.ppm * 0.8), R * gk, G * gk, B * gk, true);
    }
    this.gateMist(cv, cam, s, tt);
    // the sun's shafts from the left at golden hour and the moon's glow in the gate at night
    const sunUp = (1 - s.night) * clamp01((14 - s.sunElev) / 10);
    if (this.sky.lightVis > 0.2) rays(cv, this.sky.lightX, this.sky.lightY, tt, L, 0.2 * (sunUp + s.night * 0.6), s.night > 0.5 ? [0.6, 0.65, 0.8] : s.glow, cv.rows * 0.6);
    const fa = (TAU * 2 * tt) / L;
    const bc = s.night > 0.5 ? [0.45, 0.5, 0.62] : [0.07, 0.07, 0.08];
    flock(cv, cam, tt, L, this.wide ? 14 : 9, 250 * Math.sin(fa), 1150 + 60 * Math.sin(fa * 1.5), -500 + 150 * Math.cos(fa), 50, bc, 5);
    atmosphere(cv, cam, s, tt, L, fogO);
    // (a stronger moonlit rim on the crest and the cliff's edges by night)
    const rg = 0.22 + 0.25 * s.night;
    cv.outline([s.rim[0] * rg + 0.05, s.rim[1] * rg + 0.05, s.rim[2] * rg + 0.07], 1, 1.25, 2, [6, 7]);
    stipple(cv, cam, (1 << 2) | (1 << 4), tt);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 5) | (1 << 10));
  }

  /** Cloud puffs that drift through the gate from behind, spill out over the lip and sink along the face. */
  private gateMist(cv: Canvas, cam: Camera, s: ReturnType<Timeline['at']>, tt: number) {
    const n = 18;
    const cl = s.clouds, kk = 0.5 + 0.5 * (s.key[0] + s.amb[0] * 2);
    for (let k = 0; k < n; k++) {
      const q = fract((tt * 4) / L + k / n + ihash(k, 3) * 0.05);
      const lane = (ihash(k, 1) - 0.5) * GATE_W * 0.7;
      const hy = GATE_Y0 + 20 + ihash(k, 2) * (GATE_H - 40);
      // through the gate (q < 0.45), then out and down the face, spreading
      const z = 140 - q * 520;
      const out = Math.max(0, q - 0.4) / 0.6;
      const x = lane * (1 + out * 3) + (ihash(k, 4) - 0.5) * 160 * out;
      const y = hy - out * out * 160 + 10 * Math.sin((TAU * 3 * tt) / L + k);
      if (!cam.project(x, y, z)) continue;
      const a = Math.sin(Math.PI * q) * (0.5 - 0.25 * s.night);
      const rad = (14 + 30 * out) * cam.ppm * 1.5;
      cv.washGlow(cam.sx, cam.sy, Math.max(1.5, rad), cl[0] * a * 0.22 * kk, cl[1] * a * 0.22 * kk, cl[2] * a * 0.24 * kk);
      const c = Math.floor(cam.sx), r = Math.floor(cam.sy);
      if (c >= 0 && r >= 0 && c < cv.cols && r < cv.rows && cam.sd < cv.z[r * cv.cols + c] + 40) {
        const g2 = a > 0.6 ? GL.tilde : GL.colon;
        cv.putF(cam.sx, cam.sy, cam.sd, g2, cl[0] * a * 0.7 * kk, cl[1] * a * 0.7 * kk, cl[2] * a * 0.75 * kk);
        cv.putF(cam.sx + 1, cam.sy, cam.sd, a > 0.5 ? GL.tilde : GL.dot, cl[0] * a * 0.55 * kk, cl[1] * a * 0.55 * kk, cl[2] * a * 0.6 * kk);
      }
    }
  }
}

export const scene = { id: 'china-tianmen-mountain', name: 'Tianmen Mountain', create: (o: SceneOptions) => new Tianmen(o) } satisfies SceneDef;
