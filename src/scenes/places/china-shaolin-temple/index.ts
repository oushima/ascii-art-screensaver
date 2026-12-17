// Original scene for this project (not derived from any other work).
//
// What this scene shows and why (Shaolin Monastery, Dengfeng, Henan; facts from Wikipedia en/zh "Shaolin
// Monastery", "Pagoda Forest at Shaolin Temple", the UNESCO listing "Historic Monuments of Dengfeng"):
// - The monastery stands at the foot of Wuru Peak of Shaoshi Mountain (Mount Song): halls on a north-south axis
//   (Mountain Gate, Heavenly Kings, Mahavira, Dharma, Thousand Buddha halls) with grey tile hip-and-gable roofs
//   and upturned eaves over red-brown walls, inside an enclosure wall; a bell tower by the gate.
// - The Pagoda Forest lies about 300 m west of the monastery (so it cannot share a courtyard with the halls, as
//   the sheet suggests): about 230-240 brick and stone tomb stupas (791-1803), most under 15 m, with 1 to 7
//   storeys (odd counts), square or hexagonal, dense corbelled eaves, bell or gourd finials.
// - The view is from the open stone-paved ground at the east edge of the Pagoda Forest, where monks practise:
//   stupas all round, the monastery roofs to the east, the jagged Shaoshi ridges behind.
// - Monks are faceless silhouettes in ochre robes doing a staff form in rows; a bronze incense burner smokes;
//   ginkgo leaves fall; the bell rings once per loop at sunrise; light from dawn mist through sunrise and day
//   to dusk, a lantern-lit night and blue hour.
import type { Grid, PaintStyle, SceneDef, SceneInstance, SceneOptions } from '../../scene.js';
import { Canvas, FAR, GL, RAMP } from '../kit/canvas.js';
import { Camera, byAspect, sway } from '../kit/camera.js';
import { MOODS, Timeline } from '../kit/tod.js';
import { Sky, atmosphere, rays } from '../kit/sky.js';
import { Heightfield, TERRAIN_MATS, drawTerrain } from '../kit/terrain.js';
import { Flora } from '../kit/flora.js';
import { Lights, Material, Mesh, cylinder, mat } from '../kit/mesh.js';
import { TILE_COLORS, glazedTile, hall, pavilion, wall } from '../kit/arch.js';
import { blob, flock, lantern, precip, smoke, stroke } from '../kit/cast.js';
import { TAU, clamp01, fbm, fract, ihash, loopTime, rng, smooth } from '../kit/core.js';

const L = 100;
const PAINT: PaintStyle = { near: 0.58, far: 0.5, rays: 0.1, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
const fr = (x: number) => x - Math.floor(x);
const ids = (s: string) => Uint8Array.from([...s].map((ch) => ch.charCodeAt(0) - 32));
const BRICK = ids('.,:;=+#%');
const SLAB = ids(' .,:;-=+#');
/** Practice ground half sizes (m) and the temple's west wall line. */
const GX = 20, GZ = 15, TEMPLE_X = 180, TEMPLE_Y = 16;

const brick = (albedo: number[]): Material => mat(albedo, BRICK, {
  wash: 0.26, dither: 0.7, emit: [0.035, 0.03, 0.026],
  shade: (f) => {
    const age = 0.8 + 0.3 * fbm(f.u * 0.4 + f.seed * 3.1 + f.face * 0.11, f.v * 0.3);
    // lamplight and moonlight keep the stupa field readable after dark
    if (f.night > 0.05) { const nk = f.night * (0.16 + 0.3 * Math.max(0, 1 - f.v / 8)); f.oR += nk; f.oG += nk * 0.72; f.oB += nk * 0.5; f.wash = Math.max(f.wash, 0.32); }
    f.oR *= age; f.oG *= age; f.oB *= age;
  },
});
const eaveM = mat([0.88, 0.84, 0.78], BRICK, { wash: 0.14, shade: (f) => { if (f.ny < 0.5) f.glyph = f.uGlyph; } });

/** A brick tomb stupa: plinth, a tall first storey, `tiers - 1` dense corbelled eaves shrinking upwards, finial. */
function stupa(m: Mesh, x: number, z: number, y0: number, h: number, tiers: number, sides: number, body: Material) {
  const r0 = h * (tiers > 1 ? 0.12 : 0.16);
  cylinder(m, x, z, y0, y0 + h * 0.09, r0 * 1.45, r0 * 1.4, sides, eaveM, eaveM);
  let y = y0 + h * 0.09;
  if (tiers === 1) {
    // Tang-style single storey: a tall body, one wide eave, a bell-shaped dome and a spire
    cylinder(m, x, z, y, y + h * 0.42, r0, r0, sides, body, null); y += h * 0.42;
    cylinder(m, x, z, y, y + h * 0.06, r0 * 1.55, r0 * 1.5, sides, eaveM, eaveM); y += h * 0.06;
    cylinder(m, x, z, y, y + h * 0.16, r0 * 1.05, r0 * 0.55, sides, body, null); y += h * 0.16;
    cylinder(m, x, z, y, y + h * 0.27, r0 * 0.28, 0.03, sides, eaveM, null);
    return;
  }
  // dense-eave stupa: a tall first storey, then closely stacked corbelled eaves on a bullet-shaped profile
  const first = h * 0.3;
  cylinder(m, x, z, y, y + first, r0, r0 * 0.98, sides, body, null);
  y += first;
  const n = tiers, rest = h * 0.5, step = rest / n;
  for (let k = 0; k < n; k++) {
    const q = k / n, rk = r0 * (1 - 0.45 * q * q);
    cylinder(m, x, z, y, y + step * 0.42, rk * 1.5, rk * 1.38, sides, eaveM, eaveM);
    y += step * 0.42;
    cylinder(m, x, z, y, y + step * 0.58, rk * 0.98, rk * 0.94, sides, body, null);
    y += step * 0.58;
  }
  const rt = r0 * 0.55;
  cylinder(m, x, z, y, y + h * 0.06, rt * 1.2, rt * 0.6, sides, eaveM, null);
  cylinder(m, x, z, y + h * 0.06, y + h * 0.13, rt * 0.6, rt * 0.6, sides, body, null);
  cylinder(m, x, z, y + h * 0.13, y + h * 0.2, rt * 0.5, 0.03, sides, eaveM, null);
}

/** Monk pose at loop time u for monk k: staff angle, stance, jump, facing. Synchronised, rippling along the rows. */
interface Pose { th: number; crouch: number; jump: number; lean: number; arm: number; face: number; kick: number }

class Shaolin implements SceneInstance {
  readonly loopSeconds = L;
  readonly paint = PAINT;
  readonly cv = new Canvas(PAINT);
  private cam: Camera;
  private tod = new Timeline([
    { at: 0.0, mood: { ...MOODS.dawn, fogDensity: 0.0015, fog: [0.32, 0.27, 0.3], key: [1.25, 0.82, 0.55], amb: [0.28, 0.24, 0.28], exposure: 1.45 } },
    { at: 0.1, mood: { ...MOODS.golden, sunElev: 6, fogDensity: 0.0018, exposure: 1.15 } },
    { at: 0.22, mood: { ...MOODS.morning, fogDensity: 0.0014 } },
    { at: 0.36, mood: MOODS.golden },
    { at: 0.46, mood: MOODS.sunset },
    { at: 0.55, mood: MOODS.dusk },
    { at: 0.64, mood: { ...MOODS.night, key: [0.4, 0.44, 0.6], amb: [0.07, 0.08, 0.13], exposure: 1.45 } },
    { at: 0.86, mood: { ...MOODS.blue, exposure: 1.25 } },
  ], L, 95, 200, 36);
  private sky: Sky;
  private hf: Heightfield;
  private forest = new Mesh();
  private temple = new Mesh();
  private ground = new Mesh();
  private ginkgo = new Flora();
  private cypress = new Flora();
  private lights = new Lights(40);
  private monks: number[][] = [];
  private lanternPos: number[][] = [];
  private bell = [TEMPLE_X + 22, 9 + TEMPLE_Y, -40];
  private pose: Pose = { th: 0, crouch: 0, jump: 0, lean: 0, arm: 0, face: 1, kick: 0 };
  private dist: number; private aimK: number;

  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 27, minHFov: 44 });
    this.aimK = byAspect(this.cam.aspect, 0, 1);
    this.dist = byAspect(this.cam.aspect, 8.5, 9.5);
    this.sky = new Sky(L, { seed: o.seed, clouds: [{ alt: 900, scale: 600, cover: 0.38, drift: 1, gain: 0.7 }], moonSize: 2.3 });
    const r = rng(o.seed * 41 + 9);
    // ---- terrain: level ground round the monastery, Shaoshi's jagged ridges to the south and west, Wuru Peak north
    const hf = new Heightfield(512, 8, -2048, -2048);
    this.hf = hf;
    hf.each((x, z) => {
      const d = Math.hypot(x - 120, z);
      let h = 0.02 * z * smooth(0, 400, z);
      // the monastery's terrace on the slope to the east
      h += TEMPLE_Y * smooth(115, 170, x) * (1 - smooth(420, 470, x)) * (1 - smooth(150, 210, Math.abs(z - 40)));
      const m = smooth(650, 1500, d);
      // ridged noise for the cliffs of Shaoshi, layered, highest to the south-west
      const ridge = 1 - Math.abs(fbm(x * 0.0032 + 7, z * 0.0032) * 2 - 1);
      const big = 320 + 460 * fbm(x * 0.0011 + 2, z * 0.0011 + 5);
      h += m * big * (0.45 + 0.55 * ridge * ridge);
      // Wuru Peak behind the temple (north)
      const wx = x - 260, wz = z - 1300;
      h += 420 * Math.exp(-(wx * wx) / (2 * 300 * 300) - (wz * wz) / (2 * 240 * 240));
      return h;
    });
    hf.paint([{ ...TERRAIN_MATS.forest, ramp: ids('   .,:;"*%&@') }, { ...TERRAIN_MATS.rock, albedo: [0.5, 0.47, 0.42], hatch: 0.45, ramp: ids('  .,:;!/\\|%#&') }, { ...TERRAIN_MATS.earth, albedo: [0.4, 0.34, 0.26], ramp: BRICK }, { ...TERRAIN_MATS.forest, albedo: [0.12, 0.24, 0.14], ramp: ids('    .,:;*%') }],
      (x, z, h, sl) => (h < 4 ? 2 : sl > 0.5 ? 1 : ihash(Math.floor(x / 60), Math.floor(z / 60)) < 0.5 ? 0 : 3), 0.25);
    // ---- the practice ground: stone slabs worn into hollows where generations stamped the same steps
    const G = this.ground;
    G.tag = 5; G.loop = L; G.shimmer = 20; G.wave = [0.25, 5, 30, L];
    const slabs = mat([0.6, 0.54, 0.46], SLAB, {
      wash: 0.17, dither: 0.6, emit: [0.036, 0.027, 0.019],
      shade: (f) => {
        // warm lamplight on the stone at night (never a cold, water-like sheen)
        if (f.night > 0.05) { const nk = f.night * 0.1; f.oR = f.oR * 0.8 + nk; f.oG = f.oG * 0.8 + nk * 0.72; f.oB = f.oB * 0.7 + nk * 0.5; }
        const su = fr(f.u / 1.6), sv = fr(f.v / 1.1 + (Math.floor(f.u / 1.6) & 1) * 0.5);
        if (f.cpm > 2 && (su < 0.07 || sv < 0.1)) { f.glyph = su < 0.07 ? f.vGlyph : f.uGlyph; f.oR *= 0.6; f.oG *= 0.6; f.oB *= 0.6; return; }
        // worn hollows in rows (the "footprint" pits): darker, polished
        const pu = fr((f.u - 3) / 3.2), pv = fr((f.v - 2) / 4);
        const dd = (pu - 0.5) ** 2 + ((pv - 0.5) * 1.3) ** 2;
        if (dd < 0.05) { f.oR *= 0.62; f.oG *= 0.6; f.oB *= 0.58; f.glyph = dd < 0.02 ? GL.o : GL.colon; }
      },
    });
    G.quad([-GX, 0.04, -GZ], [GX, 0.04, -GZ], [GX, 0.04, GZ], [-GX, 0.04, GZ], slabs);
    // the paved path east to the monastery
    G.quad([GX, 0.03, -3], [TEMPLE_X, 0.03, -3], [TEMPLE_X, 0.03, 3], [GX, 0.03, 3], mat([0.44, 0.42, 0.38], SLAB, { wash: 0.08, shade: (f) => { if (f.cpm > 1.5 && fr(f.u / 1.4) < 0.1) f.glyph = f.vGlyph; } }));
    // the bronze incense burner at the ground's north edge
    const bronze = mat([0.36, 0.3, 0.2], RAMP.metal, { gloss: 0.6, wash: 0.1 });
    cylinder(G, 0, GZ - 3, 0, 0.5, 0.9, 1.1, 8, bronze, null);
    cylinder(G, 0, GZ - 3, 0.5, 1.5, 1.2, 1.4, 8, bronze, bronze);
    cylinder(G, 0, GZ - 3, 1.5, 2.3, 0.5, 0.25, 6, bronze, null);
    // ---- the Pagoda Forest: stupas all round the ground except the path east
    const F = this.forest;
    F.tag = 4; F.loop = L; F.shimmer = 16; F.wave = [0.24, 4, 50, L];
    const bodies = [brick([0.66, 0.6, 0.52]), brick([0.6, 0.52, 0.42]), brick([0.72, 0.66, 0.58]), brick([0.56, 0.48, 0.4])];
    const placed: number[][] = [];
    for (let k = 0; k < 2600 && placed.length < 110; k++) {
      const x = -150 + r() * 220, z = -90 + r() * 200;
      if (Math.hypot(x, z) < 14) continue;
      if (x > 70) continue;
      const near = Math.hypot(x, z) < 45;
      const h = near ? 8.4 + Math.pow(r(), 1.1) * 10.6 : 4 + Math.pow(r(), 1.6) * 11;
      const tiers = [1, 1, 3, 5, 5, 7][Math.floor(r() * 6)];
      const rad = h * 0.22 + 1.2;
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2] + rad)) continue;
      placed.push([x, z, rad]);
      stupa(F, x, z, hf.height(x, z), h * (tiers === 1 ? 0.8 : 1), tiers, r() < 0.55 ? 6 : 4, bodies[Math.floor(r() * 4)]);
    }
    // The staggered eaves between the clearing and the old grove give the
    // night view depth while leaving the generated grove and trees in place.
    for (const [x, z, h, tiers] of [[-9, -7, 7.4, 7], [-3, -12, 6.5, 5], [7, -10, 6.9, 3]]) {
      if (!placed.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < pr + 0.18 * h)) {
        stupa(F, x, z, hf.height(x, z), h, tiers, 6, bodies[2]);
      }
    }
    // ---- the monastery to the east: enclosure wall, halls on the north-south axis, the bell tower by the gate
    const T = this.temple;
    T.tag = 4; T.loop = L; T.shimmer = 14; T.wave = [0.2, 3, 80, L];
    const tile = glazedTile(TILE_COLORS.grey, 0.5);
    const redWall = mat([0.48, 0.2, 0.14], RAMP.plaster, { wash: 0.16, shade: (f) => { if (fr(f.u / 3.2) < 0.06) f.glyph = f.vGlyph; } });
    const cx = TEMPLE_X + 60;
    for (const [z, bays, colH, roofH, eaves] of [[-50, 5, 5.5, 4.5, 1], [-10, 5, 6, 5, 1], [40, 7, 7.5, 6.5, 2], [90, 5, 6.5, 5.5, 1], [140, 7, 7, 6, 1]] as const) {
      hall(T, { cx, cz: z, y0: 0.8 + z * 0.02, yaw: 0, bays, bayW: 4.2, depth: 13, colH, roof: 'hipGable', eaves: eaves as 1 | 2, roofH, tile, ridgeMat: tile, wall: redWall, upturn: 1.3, sweep: 1.7, chiwen: 1.2 });
      T.box(cx, 0, z, bays * 4.2 + 6, 0.8 + z * 0.02, 19, mat([0.55, 0.53, 0.5], BRICK, { wash: 0.1 }), 0);
    }
    // side halls along the courtyards
    for (const sx of [-1, 1]) for (const z of [-30, 15, 65, 115]) hall(T, { cx: cx + sx * 34, cz: z, y0: 0.6, yaw: sx > 0 ? -Math.PI / 2 : Math.PI / 2, bays: 5, bayW: 3.6, depth: 9, colH: 4.4, roof: 'hipGable', roofH: 3.6, tile, wall: redWall, upturn: 0.8 });
    // the enclosure wall (red with grey tile coping)
    wall(T, TEMPLE_X, -75, TEMPLE_X, 170, 0, 5.5, 1.2, redWall, tile, 0);
    wall(T, TEMPLE_X, -75, cx - 12, -75, 0, 5.5, 1.2, redWall, tile, 0);
    wall(T, cx + 12, -75, cx + 60, -75, 0, 5.5, 1.2, redWall, tile, 0);
    // a side gate in the west wall where the path arrives
    hall(T, { cx: TEMPLE_X, cz: 0, y0: 0, yaw: Math.PI / 2, bays: 3, bayW: 3.4, depth: 6, colH: 4.6, roof: 'hipGable', roofH: 3.4, tile, wall: redWall, upturn: 0.9, doors: 1 });
    // the bell tower: a two-storey square pavilion on a brick base
    const [bx, , bz] = this.bell;
    T.box(bx, 0, bz, 9, 4.5, 9, mat([0.5, 0.48, 0.44], BRICK, { wash: 0.1 }), 0);
    hall(T, { cx: bx, cz: bz, y0: 4.5, bays: 3, bayW: 2.6, depth: 7.8, colH: 4, roof: 'hipGable', eaves: 2, roofH: 4, tile, wall: redWall, upturn: 1.1 });
    pavilion(T, cx, -88, 0, 5, 3.6, tile, mat([0.5, 0.18, 0.12], RAMP.timber));
    // ---- trees: old ginkgo (gold) round the ground and in the courtyards; dark cypress among the stupas
    const groveTrees: number[][] = [];
    for (let k = 0; k < 6; k++) {
      const a = r() * TAU, d = 18 + r() * 24;
      const dx = Math.cos(a), dz = Math.sin(a);
      let x = dx * d, z = dz * d;
      if (x > 20 && Math.abs(z) < 10) continue;
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2] + 2)) continue;
      const height = 10 + r() * 6;
      // KEEP: keep the southwest path into the Pagoda Forest open. Two near
      // ginkgo crowns hid more than 7,000 cells of this view after dark.
      if (x < 0 && z < 0 && d < 27) {
        let distance = 50;
        do {
          x = dx * distance;
          z = dz * distance;
          distance += 5;
        } while (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2] + 2)
          || groveTrees.some((p) => Math.hypot(p[0] - x, p[1] - z) < 12));
      }
      this.ginkgo.add('broadleaf', x, hf.height(x, z), z, height, 0, k);
      groveTrees.push([x, z]);
    }
    for (let k = 0; k < 10; k++) this.ginkgo.add('broadleaf', cx + (r() - 0.5) * 50, 0.6, -60 + r() * 220, 14 + r() * 8, 0, 40 + k);
    for (let k = 0; k < 70; k++) {
      const x = -180 + r() * 230, z = -120 + r() * 260;
      if (Math.hypot(x, z) < 15) continue;
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2] + 1.5)) continue;
      this.cypress.add(r() < 0.6 ? 'cypress' : 'pine', x, hf.height(x, z), z, 7 + r() * 8, 0, 100 + k);
    }
    for (let k = 0; k < 80; k++) {
      // forest on the lower slopes
      const a = r() * TAU, d = 450 + r() * 500;
      const x = 120 + Math.cos(a) * d, z = Math.sin(a) * d;
      this.cypress.add('pine', x, hf.height(x, z), z, 12 + r() * 8, 0, 300 + k);
    }
    this.ginkgo.colors = { leaf: [0.86, 0.66, 0.16], leaf2: [0.98, 0.8, 0.28], trunk: [0.3, 0.24, 0.18], flower: [1, 0.8, 0.3] };
    this.cypress.colors = { leaf: [0.12, 0.28, 0.16], leaf2: [0.2, 0.36, 0.2], trunk: [0.26, 0.2, 0.15], flower: [1, 0.8, 0.3] };
    // ---- the monks: four rows of five on the ground, facing south-west
    // five monks scattered in the clearing between the stupas, each on its own count
    this.monks.push([0, 0, 0, 0], [-2.4, -1.7, 1, 9], [2.5, -1.3, 2, 18]);
    for (let k = 3; k < 5; k++) { const a = TAU * (k / 5 + 0.07 * ihash(k, 3)), d = 3.5 + 6 * ihash(k, 5); this.monks.push([Math.cos(a) * d, Math.sin(a) * d, k, k * 9]); }
    // lanterns along the monastery wall and at the side gate; two on posts at the ground's corners
    for (let k = 0; k < 7; k++) this.lanternPos.push([TEMPLE_X - 1.2, 4.4 + TEMPLE_Y, -60 + k * 30]);
    this.lanternPos.push([GX, 3.2, -GZ], [GX, 3.2, GZ], [-GX, 3.2, GZ], [-GX, 3.2, -GZ]);
    for (const q of this.lanternPos.slice(-4)) G.box(q[0], 0, q[2], 0.3, 3.0, 0.3, mat([0.3, 0.22, 0.16], RAMP.timber), 0, null);
  }

  /** The staff form: an 8-count cycle of 12.5 s, eight times per loop, rippling back through the rows. */
  private poseAt(tt: number, row: number, c: number) {
    const P = this.pose;
    const u = tt - row * 0.22 - c * 0.04;
    const ph = fract((u * 8) / L);
    // spin the staff (whole turns per loop), with a fast double spin in the middle of each count
    P.th = (TAU * 24 * u) / L + 1.4 * Math.sin(TAU * ph * 2);
    P.crouch = 0.25 + 0.2 * Math.sin(TAU * ph * 4) * (ph < 0.6 ? 1 : 0.3);
    // a leap with a strike at the end of each count (every monk together: the memorable beat)
    P.jump = ph > 0.72 && ph < 0.86 ? Math.sin(((ph - 0.72) / 0.14) * Math.PI) * 0.9 : 0;
    P.lean = 0.25 * Math.sin(TAU * ph * 2 + 0.7);
    P.arm = 0.5 + 0.5 * Math.sin(TAU * ph * 4);
    P.face = Math.sin(TAU * ph) > -0.3 ? 1 : -1;
    // a high side kick in the middle of each count
    P.kick = ph > 0.44 && ph < 0.62 ? Math.sin(((ph - 0.44) / 0.18) * Math.PI) : 0;
    return P;
  }

  private drawMonk(cv: Canvas, cam: Camera, s: ReturnType<Timeline['at']>, x: number, z: number, P: Pose, robe: number[]) {
    // a flat silhouette facing the camera (lateral axis = the camera's right), so the form always reads
    const lx = cam.rx, lz = cam.rz, ll = Math.hypot(lx, lz) || 1;
    const ux = lx / ll, uz = lz / ll;
    const W = (o: number) => o; void W;
    const h = 1.72, foot = 0.06 + P.jump, y = foot - P.crouch * 0.25;
    // a warm key that never falls below lamplight, plus a cool rim on the outer edge: the monks read in every frame
    const k = Math.max(0.95, 0.55 + 0.75 * (s.amb[0] + s.key[0] * 0.6));
    const R = robe[0] * k, Gc = robe[1] * k, B = robe[2] * k;
    const rim = [Math.min(1, R * 0.7 + s.rim[0] * 0.3 + 0.15), Math.min(1, Gc * 0.7 + s.rim[1] * 0.3 + 0.12), Math.min(1, B * 0.7 + s.rim[2] * 0.3 + 0.1)];
    const f = P.face, lean = P.lean * 0.18 * f;
    const at = (o: number) => [x + ux * o, z + uz * o];
    const seg = (o0: number, y0: number, o1: number, y1: number, r: number, gg: number, b: number, gl = -1) => {
      const p = at(o0), q = at(o1);
      stroke(cv, cam, p[0], y0, p[1], q[0], y1, q[1], r, gg, b, gl);
    };
    // a thick limb: three parallel strokes
    const limb = (o0: number, y0: number, o1: number, y1: number, w: number, kk: number) => {
      for (const d of [-w, 0, w]) seg(o0 + d, y0, o1 + d, y1, R * kk, Gc * kk, B * kk);
    };
    // legs: hip, knee, foot on each side of a wide stance; the leading leg kicks out at hip height
    const sp = 0.3 + P.crouch * 0.32, hipY = y + h * 0.5;
    for (const sd of [-1, 1]) {
      if (sd === f && P.kick > 0.05) {
        const kx = sd * (0.3 + 0.55 * P.kick), ky = hipY + 0.05 * P.kick;
        limb(sd * 0.08, hipY, kx, ky - 0.05, 0.04, 0.8);
        limb(kx, ky - 0.05, sd * (0.35 + 0.75 * P.kick), hipY + 0.25 * P.kick, 0.04, 0.7);
        continue;
      }
      const kx = sd * sp * 0.75, ky = y + h * 0.27 - P.crouch * 0.1;
      limb(sd * 0.08, hipY, kx, ky, 0.04, 0.75);
      limb(kx, ky, sd * sp, foot, 0.035, 0.62);
    }
    // the tunic: a trapezoid from the shoulders (narrow) to the hem (wide), filled densely, rim-lit at its edges
    const yS = y + h * 0.8, yH = y + h * 0.42, n = 18;
    for (let i = 0; i <= n; i++) {
      const q = i / n, yy = yS + (yH - yS) * q, hw = 0.2 + 0.14 * q, o = lean * (1 - q);
      const sh = 0.85 + 0.3 * (1 - q) * (f > 0 ? 1 : 0.75);
      seg(o - hw, yy, o + hw, yy, R * sh, Gc * sh, B * sh, q < 0.12 ? GL.pct : q > 0.9 ? GL.eq : GL.hash);
      const e = at(o + f * hw); stroke(cv, cam, e[0], yy, e[1], e[0], yy, e[1], rim[0], rim[1], rim[2], GL.pipe);
    }
    // sash at the waist
    seg(lean * 0.4 - 0.24, y + h * 0.56, lean * 0.4 + 0.24, y + h * 0.56, 0.55 * k, 0.24 * k, 0.1 * k, GL.eq);
    // the head: a small disc (shaven head, no face)
    const hp = at(lean * 1.2);
    blob(cv, cam, s, hp[0], y + h * 0.91, hp[1], h * 0.1, [0.9, 0.7, 0.54], RAMP.marble, 3, 1, 0, 1.7 + 2.5 * s.night, 0);
    // arms out to the hands on the staff, the staff turning in the figure's plane
    const hx = f * (0.24 + 0.16 * P.arm) + lean, hy = yS - 0.3 + 0.4 * P.arm;
    limb(lean - 0.17 * f, yS, hx, hy, 0.03, 0.9);
    limb(lean + 0.17 * f, yS, hx - f * 0.12, hy - 0.06, 0.03, 0.8);
    const half = 1.05, ca = Math.cos(P.th), sa = Math.sin(P.th);
    for (const d of [-0.025, 0.025]) seg(hx - ca * half + d, hy - sa * half, hx + ca * half + d, hy + sa * half, 0.9, 0.68, 0.38);
  }

  /** Expanding rings of the bell's sound in the wash around the bell tower. */
  private bellRing(cv: Canvas, cam: Camera, age: number, s: ReturnType<Timeline['at']>) {
    if (age < 0 || age > 6) return;
    const [bx, by, bz] = this.bell;
    if (!cam.project(bx, by + 3, bz)) return;
    const cx = cam.sx, cy = cam.sy;
    const fade = (1 - age / 6) * (1 - age / 6);
    const col = s.night > 0.5 ? [0.5, 0.55, 0.8] : [1, 0.78, 0.45];
    for (let ring = 0; ring < 3; ring++) {
      const R = (age - ring * 0.5) * 22;
      if (R <= 0) continue;
      const c0 = Math.max(0, Math.floor(cx - R * 1.6 - 2)), c1 = Math.min(cv.cols - 1, Math.ceil(cx + R * 1.6 + 2));
      const r0 = Math.max(0, Math.floor(cy - R - 2)), r1 = Math.min(cv.rows - 1, Math.ceil(cy + R + 2));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const dx = (c + 0.5 - cx) / 1.5, dy = r + 0.5 - cy;
        const e = Math.abs(Math.sqrt(dx * dx + dy * dy) - R);
        if (e > 1.6) continue;
        const w = (1 - e / 1.6) * fade * 0.16;
        cv.washAdd(r * cv.cols + c, col[0] * w, col[1] * w, col[2] * w);
      }
    }
  }

  render(t: number, g: Grid) {
    const tt = loopTime(t, L);
    const cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    // a slow orbit round the practice ground (one turn per loop), rising and sinking, aimed at the monks with a sway
    const a = (TAU * tt) / L + 0.9;
    const eastEntry = smooth(0.42, 0.73, Math.sin(a)) * smooth(0.24, 0.5, Math.cos(a));
    const trainingView = this.cam.cyl ? 0 : 1 - eastEntry;
    const southEntry = smooth(0.3, 0.85, Math.sin(a)) * smooth(0.12, 0.82, -Math.cos(a));
    const rad = this.dist + 1.2 * Math.sin((TAU * 3 * tt) / L) + 1.2 * southEntry;
    const ex = Math.sin(a) * rad, ez = Math.cos(a) * rad;
    const ey = 2.95 + 0.75 * Math.sin((TAU * 2 * tt) / L + 1);
    const northStudy = smooth(0.65, 0.92, Math.cos(a)) * (1 - smooth(0.2, 0.65, Math.sin(a)));
    const drift = 1 - 0.55 * northStudy;
    const tx = 4 * drift * sway(tt, L, 2, 3, 0.2), tz = 3 * drift * sway(tt, L, 3, 4, 1.4);
    const swing = sway(tt, L, 2, 5, 2);
    const targetY = 3.15 + 0.65 * swing + 0.65 * southEntry - (1.1 + 0.2 * swing + 0.18 * northStudy) * trainingView;
    cam.lookAt(ex, ey, ez, tx, targetY + 1.2 * (1 - this.aimK), tz);
    const night = s.lights;
    this.lights.clear();
    // Cross-light the stupa bases so the paved gaps remain visible at night.
    const stoneLight = night * (0.72 + 0.13 * Math.sin((TAU * 7 * tt) / L));
    this.lights.add(-14.5, 2.2, -1.5, stoneLight * 1.27, stoneLight * 1.11, stoneLight * 0.87, 27);
    this.lights.add(-1.5, 2.8, 9, stoneLight * 1.16, stoneLight, stoneLight * 0.72, 25);
    for (let k = 0; k < this.lanternPos.length; k++) {
      const q = this.lanternPos[k];
      lantern(cv, cam, s, this.lights, q[0], q[1], q[2], 0.6, night, [1, 0.24, 0.1], 0.05 * Math.sin((TAU * (4 + (k % 3)) * tt) / L + k), k);
    }
    this.ground.draw(cv, cam, s, tt, this.lights);
    this.forest.draw(cv, cam, s, tt, this.lights);
    this.temple.draw(cv, cam, s, tt, this.lights, 0, TEMPLE_Y, 0, 0);
    // the monks (their own tag: the outline pass leaves them solid)
    for (let i = 0; i < this.monks.length; i++) {
      const students = i < 3;
      cv.curTag = students ? 10 : 9;
      const m = this.monks[i];
      const P = this.poseAt(tt, m[2], m[3]);
      // The three students in the clearing keep their footing and practise a
      // low sweep while the two behind repeat the full spinning form.
      if (students) {
        P.jump = P.kick = 0;
        P.th = 0.53 * Math.sin((TAU * 8 * tt) / L + i * 0.9);
      }
      const robe = i === 0 ? [0.9, 0.54, 0.18] : [0.98, 0.62, 0.16];
      this.drawMonk(cv, cam, s, m[0], m[1], P, robe);
    }
    this.ginkgo.draw(cv, cam, s, tt, L, 600, 1);
    this.cypress.draw(cv, cam, s, tt, L, 1400, 1);
    drawTerrain(cv, cam, this.hf, s, { far: 3200, grow: 0.016, wave: [0.25, 3, 300, L], tt });
    const fogO = { density: 0.42, mist: 0.75, mistLo: 0, mistHi: 12, mistScale: 60, mistDrift: 1, height: 260, thin: 0.6, drop: 0.85 };
    this.sky.draw(cv, cam, s, tt);
    // sun shafts through the morning mist
    const dawn = clamp01(1 - Math.abs(tt / L - 0.08) * 6);
    if (dawn > 0.02 && this.sky.lightVis > 0) rays(cv, this.sky.lightX, this.sky.lightY, tt, L, 0.22 * dawn, [1, 0.72, 0.4], 70);
    // incense smoke from the burner, all loop long
    smoke(cv, cam, tt, L, 0, 2.4, GZ - 3, 9, [0.75, 0.72, 0.68], 12, 4);
    // crows over the stupas at dusk, pale at night
    const fa = (TAU * 2 * tt) / L;
    flock(cv, cam, tt, L, this.cam.cyl ? 12 : 8, -60 + 70 * Math.sin(fa), 40 + 8 * Math.sin(fa * 1.5), 30 * Math.cos(fa), 16, s.night > 0.5 ? [0.45, 0.48, 0.58] : [0.05, 0.05, 0.06], 6);
    atmosphere(cv, cam, s, tt, L, fogO);
    // the bell: one strike at sunrise, rings spreading over the roofs
    this.bellRing(cv, cam, tt - 0.11 * L, s);
    cv.outline([s.rim[0] * 0.25 + 0.05, s.rim[1] * 0.22 + 0.05, s.rim[2] * 0.2 + 0.05], 1, 1.15, 4, [6, 9, 10]);
    cv.shiftGrain(cam, tt, L, (1 << 2) | (1 << 4) | (1 << 5));
    // ginkgo leaves drifting down
    precip(cv, cam, tt, L, 'leaves', Math.round(60 * (cv.cols * cv.rows) / 20000), 26, [0.95, 0.72, 0.2], 4, 13, 0.4);
    void FAR;
  }
}

export const scene = { id: 'china-shaolin-temple', name: 'Shaolin Temple', create: (o: SceneOptions) => new Shaolin(o) } satisfies SceneDef;
