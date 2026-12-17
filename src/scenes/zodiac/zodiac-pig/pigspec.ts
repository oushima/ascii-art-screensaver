// Original scene for this project (not derived from any other work).
// The shape and colours of the water pig: a round barrel body, short legs with dark hooves, a big
// flat snout disc with nostrils, tusk hints, floppy ears and a corkscrew tail. Moonlit lavender-pink
// with indigo shadows and moon-white rims, so it sits inside the water palette.
import type { BeastSpec, Mat } from '../zodiac-rat/beast.js';

const fur: Mat = { dark: [0.1, 0.033, 0.09], mid: [0.54, 0.32, 0.43], light: [0.96, 0.76, 0.80], rim: [0.76, 0.9, 1.0], hatch: 0.12, gain: 0.95 };
const belly: Mat = { dark: [0.06, 0.04, 0.15], mid: [0.5, 0.38, 0.64], light: [1.0, 0.86, 0.98], rim: [0.72, 0.9, 1.0], hatch: 0.08, gain: 0.95 };
const face: Mat = { dark: [0.06, 0.03, 0.13], mid: [0.5, 0.33, 0.6], light: [1.0, 0.82, 0.97], rim: [0.75, 0.92, 1.0], hatch: 0.06, gain: 0.95 };
const inner: Mat = { dark: [0.12, 0.03, 0.12], mid: [0.62, 0.3, 0.55], light: [1.0, 0.7, 0.88], rim: [0.8, 0.8, 1.0], hatch: 0, gain: 1.05 };
const snout: Mat = { dark: [0.30, 0.09, 0.17], mid: [0.84, 0.43, 0.56], light: [1.0, 0.78, 0.87], rim: [1, 0.92, 1], hatch: 0, gain: 1.2 };
const hoof: Mat = { dark: [0.02, 0.02, 0.06], mid: [0.12, 0.12, 0.24], light: [0.45, 0.5, 0.7], rim: [0.6, 0.7, 0.9], hatch: 0, gain: 0.9 };

export const PIG: BeastSpec = {
  rump: 0.34, len: 0.95, neck: 0.18, head: 0.56, arch: 0.05, rumpDrop: 0.75,
  pu: [0, 0.04, 0.12, 0.25, 0.4, 0.55, 0.66, 0.74, 0.8, 0.88, 0.95, 1],
  pw: [0.06, 0.33, 0.46, 0.5, 0.5, 0.46, 0.34, 0.27, 0.29, 0.22, 0.172, 0.173],
  ph: [0.06, 0.31, 0.43, 0.47, 0.48, 0.44, 0.33, 0.27, 0.28, 0.2, 0.13, 0.13],
  pdy: [0, 0, 0, -0.02, -0.04, -0.03, 0, 0.02, 0.02, 0, -0.03, -0.04],
  hind: { u: 0.2, down: 0.5, side: 0.55, up: 0.27, low: 0.25, foot: 0.11, footH: 0.04, r0: 0.17, r1: 0.1, r2: 0.07, bend: 1, fwd: 0.03, footSide: 0.24 },
  front: { u: 0.6, down: 0.55, side: 0.5, up: 0.25, low: 0.23, foot: 0.09, footH: 0.03, r0: 0.15, r1: 0.09, r2: 0.065, bend: -1, fwd: 0.04, footSide: 0.22 },
  ear: { u: 0.75, side: 0.55, up: 0.8, len: 0.36, wid: 0.62, floppy: true },
  eye: { u: 0.865, side: 0.6, up: 0.42, r: 0.028 },
  tail: { len: 0.32, r0: 0.03, r1: 0.02, n: 12, curl: true },
  snoutDisc: true, whiskers: 0, whiskerLen: 0, tusks: true,
  fur, belly, face, skin: fur, inner, hoof,
  eyeCol: [0.8, 0.95, 1.0], whiskerCol: [0.6, 0.7, 0.85], noseCol: snout,
};

// Round cheeks, soft ears and a pink muzzle keep the adult and piglet
// recognisably related under the coloured light.
const blush: Mat = {
  dark: [0.89, 0.28, 0.46], mid: [1, 0.42, 0.56], light: [1, 0.53, 0.69],
  rim: [0.48, 0.14, 0.2], hatch: 0, gain: 1.1,
};
export const FAMILY_PIG: BeastSpec = {
  ...PIG, tusks: false,
  fur: { ...fur, mid: [0.8, 0.31, 0.4], light: [1, 0.67, 0.76] },
  face: { ...face, mid: [0.86, 0.34, 0.42], light: [1, 0.7, 0.77] },
  pw: [...PIG.pw.slice(0, -2), 0.188, 0.204],
  ph: [...PIG.ph.slice(0, -2), 0.141, 0.156],
  ear: { ...PIG.ear, len: 0.305, wid: 0.73 },
  noseCol: blush, inner: blush,
};
