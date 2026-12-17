// Original scene for this project (not derived from any other work).
// Grid -> PNG helper for the zodiac water scenes' look tools.
import sharp from 'sharp';
import type { Grid } from '../src/scenes/scene.ts';
export async function gridPng(g: Grid, out: string) {
  const { cols, rows } = g;
  const CW = 12, CH = 18;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * CW}" height="${rows * CH}"><rect width="100%" height="100%" fill="#000"/>`;
  const esc = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);
  svg += `<g font-family="Menlo, DejaVu Sans Mono, monospace" font-size="19" text-anchor="middle">`;
  const glow: string[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, gl = g.glyph[i];
    if (!gl) continue;
    const col = `rgb(${Math.round(g.ink[i * 3] * 255)},${Math.round(g.ink[i * 3 + 1] * 255)},${Math.round(g.ink[i * 3 + 2] * 255)})`;
    glow.push(`<text x="${c * CW + CW / 2}" y="${r * CH + CH * 0.78}" fill="${col}">${esc(String.fromCharCode(32 + gl))}</text>`);
  }
  svg += `<g filter="url(#b)" opacity="0.7">${glow.join('')}</g><g>${glow.join('')}</g></g></svg>`;
  svg = svg.replace('<rect', '<defs><filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="6"/></filter></defs><rect');
  await sharp(Buffer.from(svg)).png().toFile(out);
}
