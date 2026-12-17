// Original artwork. Distances are in hundredths of the landscape frame height.
import { TAU, clamp } from '../kit/math.js';

export const LOOP = 90;
export const W = TAU / LOOP;
export type Element = 'wood' | 'fire' | 'water' | 'metal';
export interface DragonStyle {
  element: Element;
  skin: number; shade: number; rim: number; belly: number;
  locks: number; tips: number; horn: number; eye: number;
  sky: number; mist: number; pearl: number;
  beats: number; waves: number; drive: number; mass: number; offset: number;
}
export const STYLES: Record<Element, DragonStyle> = {
  wood: {
    element: 'wood', skin: 0x18e48a, shade: 0x014638, rim: 0xb6ffa1, belly: 0xffca57,
    locks: 0xf34422, tips: 0xffae34, horn: 0xffd484, eye: 0xffb21c,
    sky: 0x147277, mist: 0x61d8af, pearl: 0xffb238,
    beats: 8, waves: 1.48, drive: 0.21, mass: 1, offset: 0.3,
  },
  fire: {
    element: 'fire', skin: 0xff3622, shade: 0x68102a, rim: 0xffae46, belly: 0xffad39,
    locks: 0xff680a, tips: 0xffed72, horn: 0xffad65, eye: 0xffe98a,
    sky: 0x911631, mist: 0xff6821, pearl: 0xff6812,
    beats: 11, waves: 1.64, drive: 0.5, mass: 0.94, offset: 2.25,
  },
  water: {
    element: 'water', skin: 0x2384ff, shade: 0x061d5c, rim: 0x49fffe, belly: 0x82e0ff,
    locks: 0x00bcd8, tips: 0xd1ffff, horn: 0xb6f8ff, eye: 0xff932d,
    sky: 0x143c97, mist: 0x239edf, pearl: 0x39e5ff,
    beats: 7, waves: 1.36, drive: 0.13, mass: 0.88, offset: 3.65,
  },
  metal: {
    element: 'metal', skin: 0xe9f3ff, shade: 0x343760, rim: 0xffffff, belly: 0xfbc266,
    locks: 0xd99538, tips: 0xffedac, horn: 0xffdb73, eye: 0x41efff,
    sky: 0x51437d, mist: 0xcacbff, pearl: 0xffcd6c,
    beats: 6, waves: 1.42, drive: 0.38, mass: 1.12, offset: 5.2,
  },
};

export function blend(a: number, b: number, weight: number) {
  const w = clamp(weight, 0, 1), v = 1 - w;
  return (((a >> 16) * v + (b >> 16) * w) << 16)
    | ((((a >> 8) & 255) * v + ((b >> 8) & 255) * w) << 8)
    | ((a & 255) * v + (b & 255) * w) | 0;
}
