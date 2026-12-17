// Original scene for this project (not derived from any other work).
// Giant pandas for the Chengdu panda base scene: a skeleton (spine from hip to shoulder, head with muzzle, cheeks
// and ears, four two-segment limbs, tail) posed by the scene each frame, skinned with spheres and drawn as lit
// sphere impostors into the places canvas (depth-tested, so the parts merge into one body). The coat is decided
// per cell from the surface point in the animal's own frame: white body and head; black ears, eye patches,
// nose, legs and the band over the shoulders; so the pattern sticks to the body as it eats, climbs and rolls.
import { Canvas, GL, rampGlyph } from '../kit/canvas.js';
import { Camera } from '../kit/camera.js';
import { Tod } from '../kit/tod.js';
import { glyphOf, ihash } from '../kit/core.js';

const ids = (s: string) => Uint8Array.from([...s].map(glyphOf));
/** White fur from shadow to light: soft round marks, no letters that spell. */
const FUR_W = ids(".,:;+*o%#@");
/** Black fur: dense marks drawn dim, so the patches read as solid dark masses next to the white. */
const FUR_B = ids(":;+*%#&@");

export const PART = { TORSO: 0, HEAD: 1, MUZZLE: 2, EAR: 3, LEG: 4, TAIL: 5, CHEEK: 6, ARM: 7 } as const;

/** A local frame: origin and three unit axes (F forward, U up, S right). Local (a, b, c) = o + F a + U b + S c. */
export class Frame {
  o = [0, 0, 0]; F = [0, 0, 1]; U = [0, 1, 0]; S = [1, 0, 0];
  /** Upright frame at a ground point facing yaw (0 = +z). */
  set(x: number, y: number, z: number, yaw: number) {
    this.o[0] = x; this.o[1] = y; this.o[2] = z;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    this.F[0] = s; this.F[1] = 0; this.F[2] = c;
    this.U[0] = 0; this.U[1] = 1; this.U[2] = 0;
    this.S[0] = c; this.S[1] = 0; this.S[2] = -s;
    return this;
  }
  /** Pitch the frame forward by angle a about S around local point (0, pivotB, 0) (a forward roll for a > 0). */
  roll(a: number, pivotB: number) {
    const c = Math.cos(a), s = Math.sin(a);
    const F = this.F, U = this.U;
    // pivot in world
    const px = this.o[0] + U[0] * pivotB, py = this.o[1] + U[1] * pivotB, pz = this.o[2] + U[2] * pivotB;
    const f0 = F[0], f1 = F[1], f2 = F[2], u0 = U[0], u1 = U[1], u2 = U[2];
    // forward roll: forward tips down
    F[0] = f0 * c - u0 * s; F[1] = f1 * c - u1 * s; F[2] = f2 * c - u2 * s;
    U[0] = u0 * c + f0 * s; U[1] = u1 * c + f1 * s; U[2] = u2 * c + f2 * s;
    this.o[0] = px - U[0] * pivotB; this.o[1] = py - U[1] * pivotB; this.o[2] = pz - U[2] * pivotB;
  }
  w(a: number, b: number, c: number, out: number[], k = 0) {
    out[k] = this.o[0] + this.F[0] * a + this.U[0] * b + this.S[0] * c;
    out[k + 1] = this.o[1] + this.F[1] * a + this.U[1] * b + this.S[1] * c;
    out[k + 2] = this.o[2] + this.F[2] * a + this.U[2] * b + this.S[2] * c;
  }
  /** Direction (no origin). */
  d(a: number, b: number, c: number, out: number[], k = 0) {
    out[k] = this.F[0] * a + this.U[0] * b + this.S[0] * c;
    out[k + 1] = this.F[1] * a + this.U[1] * b + this.S[1] * c;
    out[k + 2] = this.F[2] * a + this.U[2] * b + this.S[2] * c;
  }
}

/** Everything the drawer needs, in world coordinates. The scene fills it from a pose function. */
export class PandaPose {
  hip = [0, 0, 0]; sho = [0, 0, 0];
  rHip = 0.34; rSho = 0.32; bulge = 0.05;
  /** Unit vector from the spine towards the back (dorsal side): the shoulder band is narrower there. */
  back = [0, 1, 0];
  head = [0, 0, 0]; hf = [0, 0, 1]; hu = [0, 1, 0]; hr = 0.21;
  /** Limbs 0 FL, 1 FR, 2 HL, 3 HR: root, knee, paw (9 numbers each). */
  legs = new Float64Array(36);
  legR = [0.13, 0.11, 0.105];
  tail = [0, 0, 0];
  jaw = 0;
  /** Ear twitch offset (radians-ish, small). */
  ear = 0;
  /** Light on this animal (dapple, 0.4..1.2). */
  light = 1;
  id = 1;
}

const MAXS = 90;

export class PandaDrawer {
  private sp = new Float64Array(MAXS * 6); // x y z r part u
  private n = 0;
  private hr = [0, 0, 0]; // head right
  private t3 = [0, 0, 0];
  tag = 9;

  private push(x: number, y: number, z: number, r: number, part: number, u = 0) {
    if (this.n >= MAXS) return;
    const k = this.n * 6, s = this.sp;
    s[k] = x; s[k + 1] = y; s[k + 2] = z; s[k + 3] = r; s[k + 4] = part; s[k + 5] = u;
    this.n++;
  }
  private capsule(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number, part: number) {
    const L = Math.hypot(bx - ax, by - ay, bz - az);
    const m = Math.max(1, Math.ceil(L / (Math.min(ra, rb) * 0.7)));
    for (let i = 0; i <= m; i++) {
      const t = i / m;
      this.push(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, ra + (rb - ra) * t, part, t);
    }
  }

  draw(cv: Canvas, cam: Camera, s: Tod, p: PandaPose) {
    this.n = 0;
    const h = p.hip, o = p.sho;
    // the body: a soft capsule from the hips to the shoulders with a fuller middle
    const L = Math.hypot(o[0] - h[0], o[1] - h[1], o[2] - h[2]);
    const m = Math.max(3, Math.ceil(L / (Math.min(p.rHip, p.rSho) * 0.45)));
    for (let i = 0; i <= m; i++) {
      const t = i / m;
      const r = p.rHip + (p.rSho - p.rHip) * t + p.bulge * Math.sin(Math.PI * t);
      this.push(h[0] + (o[0] - h[0]) * t, h[1] + (o[1] - h[1]) * t, h[2] + (o[2] - h[2]) * t, r, PART.TORSO, t);
    }
    // limbs
    const lg = p.legs, R = p.legR;
    for (let k = 0; k < 4; k++) {
      const q = k * 9;
      const part = k < 2 ? PART.ARM : PART.LEG;
      this.capsule(lg[q], lg[q + 1], lg[q + 2], lg[q + 3], lg[q + 4], lg[q + 5], R[0], R[1], part);
      this.capsule(lg[q + 3], lg[q + 4], lg[q + 5], lg[q + 6], lg[q + 7], lg[q + 8], R[1], R[2], part);
      this.push(lg[q + 6], lg[q + 7], lg[q + 8], R[2] * 1.12, part, 1);
    }
    // head: skull, cheeks (a broad round face), muzzle, ears
    const hc = p.head, F = p.hf, U = p.hu, hr = p.hr;
    const S = this.hr;
    S[0] = U[1] * F[2] - U[2] * F[1]; S[1] = U[2] * F[0] - U[0] * F[2]; S[2] = U[0] * F[1] - U[1] * F[0];
    this.push(hc[0], hc[1], hc[2], hr, PART.HEAD);
    for (const sg of [-1, 1]) {
      const a = -0.05, b = -0.28, c = 0.42 * sg;
      this.push(hc[0] + (F[0] * a + U[0] * b + S[0] * c) * hr, hc[1] + (F[1] * a + U[1] * b + S[1] * c) * hr, hc[2] + (F[2] * a + U[2] * b + S[2] * c) * hr, hr * 0.72, PART.CHEEK);
      const ea = -0.12, eb = 0.76, ec = 0.68 * sg + p.ear * 0.1 * sg;
      this.push(hc[0] + (F[0] * ea + U[0] * eb + S[0] * ec) * hr, hc[1] + (F[1] * ea + U[1] * eb + S[1] * ec) * hr, hc[2] + (F[2] * ea + U[2] * eb + S[2] * ec) * hr, hr * 0.4, PART.EAR);
    }
    {
      const a = 0.72, b = -0.4 - p.jaw * 0.06;
      this.push(hc[0] + (F[0] * a + U[0] * b) * hr, hc[1] + (F[1] * a + U[1] * b) * hr, hc[2] + (F[2] * a + U[2] * b) * hr, hr * 0.4, PART.MUZZLE);
    }
    this.push(p.tail[0], p.tail[1], p.tail[2], p.rHip * 0.28, PART.TAIL);
    this.raster(cv, cam, s, p);
  }

  private raster(cv: Canvas, cam: Camera, s: Tod, p: PandaPose) {
    const sp = this.sp, n = this.n;
    const kx = s.keyDir[0], ky = s.keyDir[1], kz = s.keyDir[2];
    const Rx = cam.rx, Ry = cam.ry, Rz = cam.rz, Ux = cam.ux, Uy = cam.uy, Uz = cam.uz, Fx = cam.fx, Fy = cam.fy, Fz = cam.fz;
    const K = s.key, A = s.amb, RM = s.rim;
    const lk = p.light;
    // spine axis and back for the shoulder band
    const ax = p.sho[0] - p.hip[0], ay = p.sho[1] - p.hip[1], az = p.sho[2] - p.hip[2];
    const aL2 = ax * ax + ay * ay + az * az || 1;
    const bk = p.back, HF = p.hf, HU = p.hu, HS = this.hr;
    const cols = cv.cols, rows = cv.rows;
    const prevTag = cv.curTag;
    cv.curTag = this.tag;
    const night = s.night;
    for (let i = 0; i < n; i++) {
      const k = i * 6;
      const x = sp[k], y = sp[k + 1], z = sp[k + 2], r = sp[k + 3], part = sp[k + 4];
      if (!cam.project(x, y, z)) continue;
      const cx = cam.sx, cy = cam.sy, d = cam.sd;
      const rc = r * cam.ppm * 1.5, rr = r * cam.ppm;
      if (rc < 0.3) {
        // tiny and far: one cell in the part's colour
        const white = part === PART.TORSO || part === PART.HEAD || part === PART.MUZZLE || part === PART.CHEEK || part === PART.TAIL;
        const v = white ? 0.75 : 0.12;
        cv.tone(v * (K[0] * 0.6 + A[0] * 2) * lk, v * (K[1] * 0.6 + A[1] * 2) * lk, v * (K[2] * 0.6 + A[2] * 2) * lk, s.exposure);
        cv.putF(cx, cy, d, white ? GL.o : GL.hash, cv.tr, cv.tg, cv.tb);
        continue;
      }
      const c0 = Math.max(0, Math.floor(cx - rc)), c1 = Math.min(cols - 1, Math.ceil(cx + rc));
      const r0 = Math.max(0, Math.floor(cy - rr)), r1 = Math.min(rows - 1, Math.ceil(cy + rr));
      for (let row = r0; row <= r1; row++) {
        const v = (row + 0.5 - cy) / rr;
        for (let col = c0; col <= c1; col++) {
          const u = (col + 0.5 - cx) / rc;
          const q = u * u + v * v;
          if (q > 1) continue;
          const nz = Math.sqrt(1 - q);
          const dep = d - r * nz;
          const idx = row * cols + col;
          if (dep >= cv.z[idx]) continue;
          // world normal
          const wx = Rx * u - Ux * v - Fx * nz, wy = Ry * u - Uy * v - Fy * nz, wz = Rz * u - Uz * v - Fz * nz;
          // coat: 0 white, 1 black, 2 eye glint
          let coat = 0;
          switch (part) {
            case PART.TORSO: {
              const px = x + wx * r - p.hip[0], py = y + wy * r - p.hip[1], pz = z + wz * r - p.hip[2];
              const t = (px * ax + py * ay + pz * az) / aL2;
              const dors = wx * bk[0] + wy * bk[1] + wz * bk[2]; // +1 on the back, -1 on the belly
              // the band: wide over the chest and forelegs, narrowing to a strip across the back
              const b0 = 0.62 + 0.12 * Math.max(0, dors);
              if (t > b0 && t < 0.92 - 0.04 * Math.max(0, dors)) coat = 1;
              // the black of the hind legs climbs a little onto the haunches, low on the sides
              if (t < 0.18 && dors < -0.25) coat = 1;
              break;
            }
            case PART.HEAD: {
              const a = wx * HF[0] + wy * HF[1] + wz * HF[2];
              const b = wx * HS[0] + wy * HS[1] + wz * HS[2];
              const c = wx * HU[0] + wy * HU[1] + wz * HU[2];
              if (a > 0.1) {
                // eye patches: slanted ovals, lower ends turned outwards
                const db = Math.abs(b) - 0.36, dc = c + 0.0;
                const xr = db * 0.82 - dc * 0.57, yr = db * 0.57 + dc * 0.82;
                if ((xr * xr) / 0.06 + (yr * yr) / 0.14 < 1) {
                  coat = 1;
                  const eb = Math.abs(b) - 0.33, ec = c - 0.08;
                  if (eb * eb + ec * ec < 0.0065 && a > 0.4) coat = 2;
                }
              }
              break;
            }
            case PART.MUZZLE: {
              const a = wx * HF[0] + wy * HF[1] + wz * HF[2];
              const c = wx * HU[0] + wy * HU[1] + wz * HU[2];
              if (a > 0.5 && c > 0.15) coat = 1; // the nose
              else if (a > 0.3 && c < -0.25 && c > -0.5 - p.jaw * 0.2) coat = 1; // the mouth line
              break;
            }
            case PART.EAR: case PART.LEG: case PART.ARM: coat = 1; break;
            default: coat = 0;
          }
          const nl = wx * kx + wy * ky + wz * kz;
          const dif = nl > 0 ? nl : 0;
          const rimq = 1 - nz;
          const rim = rimq * rimq * rimq * Math.max(0.15, -(wx * kx + wz * kz)) * 1.2;
          const amb = 0.6 + 0.4 * wy;
          let Rr: number, Gg: number, Bb: number, g: number;
          const dh = ihash(Math.round(wx * 6), Math.round(wy * 6) * 17 + Math.round(wz * 6), p.id + i) - 0.5;
          if (coat === 0) {
            // white fur, slightly cream, warm in the key light and cool in the shade
            const al0 = 0.9, al1 = 0.88, al2 = 0.8;
            Rr = al0 * (K[0] * dif * lk + A[0] * amb * 1.6) + RM[0] * rim * 0.5;
            Gg = al1 * (K[1] * dif * lk + A[1] * amb * 1.6) + RM[1] * rim * 0.5;
            Bb = al2 * (K[2] * dif * lk + A[2] * amb * 1.6) + RM[2] * rim * 0.5;
            // moonlit fur stays readable (the darkest moment still shows the animal)
            Rr += 0.05 * night; Gg += 0.06 * night; Bb += 0.09 * night;
            cv.tone(Rr, Gg, Bb, s.exposure);
            g = rampGlyph(FUR_W, cv.tl, dh * 0.8);
            // fur tufts break the edge
            if (q > 0.8 && dh > 0.25) g = u * v > 0 ? GL.back : GL.slash;
          } else if (coat === 1) {
            // black fur: very dark with a cool sheen where the light grazes it
            const sh = Math.pow(dif, 3) * 0.6;
            Rr = 0.07 * (K[0] * dif * lk + A[0] * amb * 1.4) + (K[0] * sh * lk + RM[0] * rim) * 0.16 + 0.012;
            Gg = 0.07 * (K[1] * dif * lk + A[1] * amb * 1.4) + (K[1] * sh * lk + RM[1] * rim) * 0.16 + 0.013;
            Bb = 0.08 * (K[2] * dif * lk + A[2] * amb * 1.4) + (K[2] * sh * lk + RM[2] * rim) * 0.18 + 0.018;
            cv.tone(Rr, Gg, Bb, s.exposure);
            g = rampGlyph(FUR_B, 0.3 + cv.tl * 3, dh);
          } else {
            cv.tone(0.5 * K[0] + 0.3, 0.5 * K[1] + 0.3, 0.5 * K[2] + 0.3, s.exposure);
            g = GL.dot;
          }
          cv.z[idx] = dep; cv.tag[idx] = this.tag;
          cv.set(idx, g, cv.tr, cv.tg, cv.tb);
          if (coat === 0) cv.washSet(idx, cv.tr * 0.16, cv.tg * 0.16, cv.tb * 0.16);
          else cv.washSet(idx, 0, 0, 0);
        }
      }
    }
    cv.curTag = prevTag;
  }
}
