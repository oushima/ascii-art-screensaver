// Original scene for this project (not derived from any other work).
// The shape and colours of the water rat: a sleek body, a pointed snout, big round cupped ears,
// bead eyes, whiskers and a long tail. Colours keep to the water palette: indigo shadows, slate
// blue fur, moon-white rims, with a soft lilac-pink on ears, nose, paws and tail as the accent.
import type { BeastSpec, Mat } from './beast.js';

const fur: Mat = { dark: [0.042, 0.064, 0.115], mid: [0.24, 0.34, 0.47], light: [0.55, 0.68, 0.83], rim: [0.72, 0.9, 1.0], hatch: 0.12, gain: 1 };
const belly: Mat = { dark: [0.04, 0.05, 0.15], mid: [0.32, 0.4, 0.62], light: [0.84, 0.9, 1.0], rim: [0.7, 0.88, 1.0], hatch: 0.18, gain: 1.05 };
const face: Mat = { dark: [0.09, 0.12, 0.17], mid: [0.36, 0.46, 0.6], light: [0.62, 0.73, 0.88], rim: [0.75, 0.9, 1.0], hatch: 0.1, gain: 1.24 };
const skin: Mat = { dark: [0.34, 0.12, 0.18], mid: [0.78, 0.39, 0.46], light: [1.0, 0.73, 0.82], rim: [0.98, 0.81, 0.89], hatch: 0, gain: 1.18 };
const inner: Mat = { dark: [0.1, 0.03, 0.12], mid: [0.55, 0.26, 0.52], light: [1.0, 0.7, 0.9], rim: [0.8, 0.8, 1.0], hatch: 0, gain: 1.1 };
const nose: Mat = { dark: [0.15, 0.05, 0.14], mid: [0.7, 0.35, 0.6], light: [1.0, 0.75, 0.92], rim: [1, 0.9, 1], hatch: 0, gain: 1.2 };

export const RAT: BeastSpec = {
  rump: 0.4, len: 0.99, neck: 0.28, head: 0.82, arch: 0.05, rumpDrop: 0.5,
  pu: [0, 0.04, 0.12, 0.25, 0.4, 0.55, 0.66, 0.74, 0.8, 0.88, 0.95, 1],
  pw: [0.03, 0.18, 0.26, 0.275, 0.267, 0.24, 0.215, 0.225, 0.235, 0.17, 0.088, 0.029],
  ph: [0.03, 0.19, 0.29, 0.31, 0.3, 0.28, 0.23, 0.215, 0.23, 0.155, 0.085, 0.035],
  pdy: [0, -0.02, 0, 0, -0.02, -0.02, 0, 0.02, 0.03, 0.01, -0.012, -0.02],
  hind: { u: 0.2, down: 0.32, side: 0.62, up: 0.3, low: 0.3, foot: 0.3, footH: 0.06, r0: 0.17, r1: 0.075, r2: 0.04, bend: 1, fwd: 0.04, footSide: 0.22 },
  front: { u: 0.57, down: 0.5, side: 0.55, up: 0.2, low: 0.19, foot: 0.11, footH: 0.035, r0: 0.1, r1: 0.05, r2: 0.032, bend: -1, fwd: 0.06, footSide: 0.15 },
  ear: { u: 0.765, side: 0.52, up: 0.76, len: 0.132, wid: 1.15, floppy: false },
  eye: { u: 0.875, side: 0.78, up: 0.3, r: 0.03 },
  tail: { len: 2.05, r0: 0.076, r1: 0.025, n: 34, curl: false },
  snoutDisc: false, whiskers: 4, whiskerLen: 0.52, tusks: false,
  fur, belly, face, skin, inner, hoof: skin,
  eyeCol: [0.75, 0.95, 1.0], whiskerCol: [0.91, 0.96, 1.0], noseCol: nose,
};
