// Original scene for this project (not derived from any other work).
// Render frames of the zodiac-dog scene to one PNG (stacked), scaled down for viewing. Usage:
//   node --import tsx tools/zodiac_dog_still.mts <t1,t2,...> <cols> <rows> <out.png> [width] [crop x0,y0,x1,y1 in cells]
import { scene as SC } from '../src/scenes/zodiac/zodiac-dog/index.ts';
import { stills } from './zodiac_tiger_still.mts';

await stills(SC, process.argv.slice(2));
