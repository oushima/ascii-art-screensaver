// Original scene for this project (not derived from any other work).
// Poses of the giant panda skeleton: walking on all fours, sitting up to eat bamboo, hugging a trunk while it
// climbs, and tucked into a ball for a forward roll. Each fills a PandaPose from a local frame and a few
// phases; all are pure functions of their inputs, so the scene stays a pure function of loop time.
import { Frame, PandaPose } from './panda.js';
import { TAU } from '../kit/core.js';

const tmp = [0, 0, 0];
const norm = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; };

/** Head direction from local yaw (right +) and pitch (up +) in frame fr into p.hf / p.hu. */
function aimHead(p: PandaPose, fr: Frame, yaw: number, pitch: number, baseA = 1, baseB = 0) {
  // base direction (a, b) in the forward-up plane, turned by yaw about U and pitched
  const bl = Math.hypot(baseA, baseB);
  let a = baseA / bl, b = baseB / bl;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const a2 = a * cp - b * sp, b2 = a * sp + b * cp; a = a2; b = b2;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  fr.d(a * cy, b, a * sy, p.hf); norm(p.hf);
  // up: perpendicular to hf, as close to the frame's up as possible
  fr.d(-b * cy, a, -b * sy, p.hu); norm(p.hu);
}

function leg(p: PandaPose, k: number, fr: Frame, ra: number, rb: number, rc: number, ka: number, kb: number, kc: number, pa: number, pb: number, pc: number) {
  const q = k * 9, L = p.legs;
  fr.w(ra, rb, rc, tmp); L[q] = tmp[0]; L[q + 1] = tmp[1]; L[q + 2] = tmp[2];
  fr.w(ka, kb, kc, tmp); L[q + 3] = tmp[0]; L[q + 4] = tmp[1]; L[q + 5] = tmp[2];
  fr.w(pa, pb, pc, tmp); L[q + 6] = tmp[0]; L[q + 7] = tmp[1]; L[q + 8] = tmp[2];
}

/**
 * On all fours. gait: phase in cycles (a lateral walk: LH, LF, RH, RF a quarter apart); stride: metres per
 * cycle; tuck 0..1 pulls the legs in and rounds the back (the roll); k: scale; cub: bigger head, shorter legs.
 */
export function quadPose(p: PandaPose, fr: Frame, k: number, gait: number, stride: number, headYaw: number, headPitch: number, tuck = 0, cub = 0, breath = 0) {
  const legK = 1 - 0.25 * cub;
  const bob = 0.015 * Math.sin(TAU * gait * 2) * (stride > 0.01 ? 1 : 0);
  const body = 0.6 * legK + bob - tuck * 0.22;
  const hipA = -0.44 + tuck * 0.18, shoA = 0.4 - tuck * 0.16;
  fr.w(hipA * k, (body + 0.02) * k, 0, p.hip);
  fr.w(shoA * k, (body + 0.05 + tuck * 0.06) * k, 0, p.sho);
  p.rHip = 0.33 * k; p.rSho = 0.32 * k; p.bulge = (0.06 + 0.04 * tuck + 0.01 * breath) * k;
  fr.d(0, 1, 0, p.back);
  // head hangs low and forward, lifts when it looks around
  const hr = (0.24 + 0.04 * cub) * k;
  p.hr = hr;
  const hx = (0.76 - tuck * 0.32) * k, hy = (body + 0.02 + 0.12 * Math.max(0, headPitch) - tuck * 0.1) * k;
  fr.w(hx + Math.sin(headYaw) * 0.02 * k, hy, Math.sin(headYaw) * 0.12 * k, p.head);
  aimHead(p, fr, headYaw, headPitch - tuck * 0.9, 1, -0.35);
  // legs
  const offs = [0.25, 0.75, 0, 0.5]; // FL, FR, HL, HR
  const swingShare = 0.38;
  for (let i = 0; i < 4; i++) {
    const front = i < 2, side = i & 1 ? 1 : -1;
    let ph = gait + offs[i]; ph -= Math.floor(ph);
    let du: number, lift: number;
    if (ph < 1 - swingShare) { du = 0.5 - ph / (1 - swingShare); lift = 0; }
    else { const w = (ph - (1 - swingShare)) / swingShare; du = -0.5 + w; lift = Math.sin(Math.PI * w); }
    du *= stride; const ly = lift * 0.09 * k * (stride > 0.01 ? 1 : 0);
    const ra = (front ? shoA - 0.02 : hipA + 0.02) * k, rb = (body - 0.08) * k, rc = side * 0.18 * k;
    let pa = ra + du + (front ? 0.06 : 0.02) * k, pb = 0.08 * k + ly, pc = side * 0.21 * k;
    if (tuck > 0) {
      // paws pulled in under the belly
      pa = pa + (front ? -0.12 : 0.18) * k * tuck; pb = pb + (body - 0.25) * k * tuck * 0.8; pc = pc * (1 - 0.3 * tuck);
    }
    const ka = (ra + pa) * 0.5 + (front ? -0.03 : 0.07) * k, kb = (rb + pb) * 0.5 + 0.02 * k, kc = (rc + pc) * 0.5;
    leg(p, i, fr, ra, rb, rc, ka, kb, kc, pa, pb, pc);
  }
  p.legR[0] = 0.13 * k; p.legR[1] = 0.11 * k; p.legR[2] = 0.105 * k;
  fr.w((hipA - 0.33) * k, (body + 0.08) * k, 0, p.tail);
  p.jaw = 0;
}

/**
 * Sitting up on the haunches, hind legs splayed forward, both forepaws holding a bamboo stalk to the mouth.
 * pull 0..1 brings the paws up to the mouth; chew 0..1 opens the jaw; lean tilts the upper body back.
 * The stalk's two ends (held point and leafy top) are written into stalk[0..5].
 */
export function sitPose(p: PandaPose, fr: Frame, k: number, pull: number, chew: number, headYaw: number, headPitch: number, lean: number, stalk: number[]) {
  fr.w(0, 0.33 * k, 0, p.hip);
  fr.w((-0.1 - lean * 0.12) * k, 0.98 * k, 0, p.sho);
  p.rHip = 0.39 * k; p.rSho = 0.29 * k; p.bulge = 0.07 * k;
  fr.d(-1, 0.15, 0, p.back); norm(p.back);
  const hr = 0.27 * k; p.hr = hr;
  fr.w((0.08 - lean * 0.12 + 0.03 * pull) * k, (1.27 - 0.03 * pull) * k, headYaw * 0.06 * k, p.head);
  aimHead(p, fr, headYaw, headPitch, 1, -0.02 - 0.2 * pull);
  // hind legs out in front, soles towards the viewer
  leg(p, 2, fr, 0.08 * k, 0.26 * k, -0.22 * k, 0.36 * k, 0.33 * k, -0.33 * k, 0.6 * k, 0.12 * k, -0.36 * k);
  leg(p, 3, fr, 0.08 * k, 0.26 * k, 0.22 * k, 0.36 * k, 0.33 * k, 0.33 * k, 0.6 * k, 0.12 * k, 0.36 * k);
  // left forepaw rests on the belly holding the stalk low; right forepaw brings it up beside the mouth,
  // so the face (eye patches, nose) stays clear
  const my = 1.02 + 0.14 * pull;
  leg(p, 0, fr, -0.02 * k, 0.84 * k, -0.24 * k, 0.2 * k, 0.6 * k, -0.34 * k, 0.42 * k, 0.5 * k, 0.02 * k);
  leg(p, 1, fr, -0.02 * k, 0.84 * k, 0.24 * k, 0.24 * k, (0.66 + 0.06 * pull) * k, 0.4 * k, 0.36 * k, my * k, (0.27 - 0.05 * pull) * k);
  p.legR[0] = 0.14 * k; p.legR[1] = 0.12 * k; p.legR[2] = 0.11 * k;
  fr.w(-0.35 * k, 0.12 * k, 0, p.tail);
  p.jaw = chew;
  // the stalk: from the lower paw, past the upper paw beside the mouth, the leafy end up and out
  fr.w(0.46 * k, 0.42 * k, 0.12 * k, stalk, 0);
  fr.w((0.3 - 0.15 * pull) * k, (2.0 - 0.25 * pull) * k, (0.75 + 0.1 * pull) * k, stalk, 3);
}

/**
 * Hugging a vertical trunk: fr.F points at the trunk, fr.U is world up; y is the hip height above fr.o; climb
 * is the climbing phase in cycles (diagonal limbs move together), stride its height per cycle; rest 0..1
 * settles the animal into a fork (body leans back, hind legs on the branch).
 */
export function climbPose(p: PandaPose, fr: Frame, k: number, y: number, climb: number, stride: number, headYaw: number, headPitch: number, trunkR: number, rest: number) {
  const gap = trunkR + 0.28 * k; // distance from the spine to the trunk axis
  const lean = 0.1 + 0.25 * rest;
  fr.w(-gap, y, 0, p.hip);
  fr.w(-gap + (0.16 - lean * 0.4) * k, y + 0.82 * k, 0, p.sho);
  p.rHip = 0.33 * k; p.rSho = 0.31 * k; p.bulge = 0.06 * k;
  fr.d(-1, 0, 0, p.back);
  p.hr = 0.24 * k;
  fr.w(-gap + (0.2 - lean * 0.5) * k, y + 1.08 * k, headYaw * 0.08 * k, p.head);
  aimHead(p, fr, headYaw, headPitch, 0.75, 0.66);
  const offs = [0, 0.5, 0.5, 0]; // FL with HR, FR with HL
  for (let i = 0; i < 4; i++) {
    const front = i < 2, side = i & 1 ? 1 : -1;
    let ph = climb + offs[i]; ph -= Math.floor(ph);
    // stance: the paw grips and slides down relative to the body; reach: it moves up again, off the bark
    let dv: number, off: number;
    if (ph < 0.6) { dv = 0.5 - ph / 0.6; off = 0; } else { const w = (ph - 0.6) / 0.4; dv = -0.5 + w; off = Math.sin(Math.PI * w); }
    dv *= stride * (1 - rest);
    const ra = -gap + (front ? 0.12 : 0.04) * k, rb = y + (front ? 0.72 : 0.06) * k, rc = side * 0.19 * k;
    // paws around the trunk: on its sides, a little in front of the axis
    const ang = side * (1.15 - 0.25 * off);
    const pa = -trunkR * Math.cos(ang) * 0.9 + 0.02, pc = trunkR * Math.sin(Math.abs(ang)) * side * 1.05 + side * 0.04 * k;
    let pb = rb + (front ? 0.2 : -0.12) * k + dv;
    if (!front && rest > 0) pb = rb - 0.12 * k * (1 - rest) + 0.05 * rest;
    const ka = (ra + pa) * 0.5 - 0.1 * k, kb = (rb + pb) * 0.5 + (front ? -0.06 : 0.06) * k, kc = (rc + pc) * 0.5 + side * 0.12 * k;
    leg(p, i, fr, ra, rb, rc, ka, kb, kc, pa - off * 0.06 * k, pb, pc);
  }
  p.legR[0] = 0.13 * k; p.legR[1] = 0.11 * k; p.legR[2] = 0.105 * k;
  fr.w(-gap - 0.3 * k, y - 0.1 * k, 0, p.tail);
  p.jaw = 0;
}
