// Numeric primitives shared by the scene renderers. Coordinates are scalar doubles.
export const TAU = 2 * Math.PI;

export function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

export function ease(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value * (3 - 2 * value) * value;
}

export function lerp(start: number, end: number, fraction: number): number {
  return start + fraction * (end - start);
}

const firstPrintable = ' '.charCodeAt(0);
export function glyphId(symbol: string): number {
  return symbol.charCodeAt(0) - firstPrintable;
}

// Standard Mulberry32 recurrence. Integer overflow is part of the seeded sequence.
export function mulberry32(initial: number): () => number {
  let state = initial >>> 0;
  function sample() {
    state = (state + 1831565813) >>> 0;
    const a = Math.imul(1 | state, (state >>> 15) ^ state);
    const b = (a + Math.imul(61 | a, (a >>> 7) ^ a)) ^ a;
    return (((b >>> 14) ^ b) >>> 0) * (2 ** -32);
  }
  return sample;
}
