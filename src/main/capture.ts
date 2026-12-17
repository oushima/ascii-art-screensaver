// KEEP: a 5760×1080 Metal Ox capture was opaque black after a paint acknowledgement.
// Check the colour channels before accepting a readback. See test/capture.test.ts.
export function hasColour(bitmap: Uint8Array): boolean {
  for (let i = 0; i + 3 < bitmap.length; i += 4) {
    if (bitmap[i] || bitmap[i + 1] || bitmap[i + 2]) return true;
  }
  return false;
}

export async function exactReadback<T extends { toBitmap(): Uint8Array }>(
  paint: () => Promise<void>, read: () => Promise<T[]>, onBlank: (frame: T, index: number) => void,
): Promise<T[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    await paint();
    const frames = await read();
    const blank = frames.findIndex(frame => !hasColour(frame.toBitmap()));
    if (blank === -1 && frames.length) return frames;
    if (attempt === 0 && blank !== -1) onBlank(frames[blank], blank);
  }
  throw new Error('Empty exact capture after repainting the same scene time');
}
