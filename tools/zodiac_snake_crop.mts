// Original scene for this project (not derived from any other work).
// Crop a region of a still for a close look: node --import tsx tools/zodiac_snake_crop.mts in.png out.png x y w h
import sharp from 'sharp';
const [i, o, x, y, w, h] = process.argv.slice(2);
await sharp(i).extract({ left: +x, top: +y, width: +w, height: +h }).toFile(o);
