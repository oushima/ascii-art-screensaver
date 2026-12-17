// The contract every scene implements. Scenes are pure TypeScript with no DOM and no Electron, so
// they run in the simulation process and under plain Node for tests.

/** A character grid. Cell (r, c) is at index r * cols + c. */
export interface Grid {
  cols: number;
  rows: number;
  /** Glyph id = char code - 32 (0 is a blank). Range 0..94. */
  glyph: Uint8Array;
  /** Colour of each glyph as linear-ish 0..1 floats: r, g, b interleaved (rows * cols * 3). */
  ink: Float32Array;
  /**
   * Optional soft light behind the letters (rgb 0..1 per cell, same layout as ink). The display draws it
   * under the glyphs with bilinear filtering, so smooth gradients (haze, glow fields, dawn light) that
   * a single letter per cell cannot express survive. Allocate lazily: `g.wash ??= new Float32Array(cols * rows * 3)`.
   */
  wash?: Float32Array;
}

export function makeGrid(cols: number, rows: number): Grid {
  return { cols, rows, glyph: new Uint8Array(cols * rows), ink: new Float32Array(cols * rows * 3) };
}
export function clearGrid(g: Grid) {
  g.glyph.fill(0);
  g.ink.fill(0);
  g.wash?.fill(0);
}

/** Bloom gains and radii in character cells. */
export interface PaintStyle {
  near: number;
  far: number;
  rays: number;
  nearRadius: number;
  farRadius: number;
  rayLength: number;
}

/** Compensate for all three additive blurs on the background light. */
export const washScale = (p: PaintStyle) => 1 / (1 + p.near + p.far + p.rays);

export interface SceneOptions {
  cols: number;
  rows: number;
  /** Deterministic seed for anything the scene may randomise (decor placement on wide canvases etc). */
  seed: number;
  /** Per-scene user settings, already validated. */
  settings: Record<string, number | boolean | string>;
}

export interface SceneInstance {
  /** Seconds after which the animation repeats exactly. */
  readonly loopSeconds: number;
  readonly paint: PaintStyle;
  /** Optional cap on the frame rate for scenes that are expensive to draw. The simulation runs at most this fast. */
  readonly maxFps?: number;
  /**
   * Draw the whole grid at absolute time t (seconds, increases monotonically in use but any t must be
   * valid). Must overwrite every cell. Must not allocate per call beyond small temporaries.
   */
  render(t: number, g: Grid): void;
}

export interface SceneDef {
  id: string;
  name: string;
  /**
   * Expensive but a pure function of t: the simulation renders several frames at once on worker
   * threads and presents them in order. Set only for scenes whose render(t) does not depend on history.
   */
  heavy?: boolean;
  /** The host can dissolve the ends of a nonperiodic animation. */
  seam?: boolean;
  /** Loop length, needed by the host for heavy scenes that are not created in its own process. */
  loop?: number;
  create(o: SceneOptions): SceneInstance;
}
