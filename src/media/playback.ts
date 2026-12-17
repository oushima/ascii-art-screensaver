import { CELL_ASPECT } from '../main/layout.js';
import { clearGrid, type Grid, type SceneDef } from '../scenes/scene.js';
import { MEDIA_SCENE } from '../shared/media.js';
import { str, type Settings } from '../shared/settings.js';
import { FRAMES_PER_CHUNK, MEDIA_FPS, type MediaArchive } from './archive.js';

const RAMP = Uint8Array.from(' .:-=+*#%@', (letter) => letter.charCodeAt(0) - 32);
const PAINT = { near: 0.22, far: 0.08, rays: 0, nearRadius: 0.73, farRadius: 3, rayLength: 0 };
const CYCLE_SECONDS = 12;
type RGB = readonly [number, number, number];
export interface MediaColors { first: RGB; second: RGB; animated: boolean }

function rgb(hex: string): RGB {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function mediaFrameAt(time: number, frames: number): number {
  const frame = Math.floor(time * MEDIA_FPS + 1e-9);
  return ((frame % frames) + frames) % frames;
}

/** Run the aspect fit against the whole canvas so each screen sees part of the same picture. */
export class AsciiMediaFrame {
  private readonly x: Int32Array;
  private readonly y: Int32Array;
  private readonly wave: Float32Array;
  private readonly left: number;
  private readonly top: number;

  constructor(width: number, height: number, cols: number, rows: number) {
    const cellsWide = width / height / CELL_ASPECT;
    const fittedWidth = Math.min(cols, Math.max(1, Math.round(rows * cellsWide)));
    const fittedHeight = Math.min(rows, Math.max(1, Math.round(cols / cellsWide)));
    this.left = Math.floor((cols - fittedWidth) / 2);
    this.top = Math.floor((rows - fittedHeight) / 2);
    this.x = Int32Array.from({ length: fittedWidth }, (_, x) => Math.floor((x + 0.5) * width / fittedWidth) * 4);
    this.y = Int32Array.from({ length: fittedHeight }, (_, y) => Math.floor((y + 0.5) * height / fittedHeight) * width * 4);
    this.wave = new Float32Array(fittedWidth);
  }

  draw(pixels: Uint8Array, offset: number, grid: Grid, colors?: MediaColors, time = 0) {
    clearGrid(grid);
    const { x, y, left, top, wave } = this;
    if (colors?.animated) {
      const phase = time / CYCLE_SECONDS;
      for (let col = 0; col < x.length; col++) wave[col] = 0.5 + 0.5 * Math.sin(2 * Math.PI * (col / x.length - phase));
    }
    for (let row = 0; row < y.length; row++) {
      const source = offset + y[row];
      let cell = (top + row) * grid.cols + left;
      for (let col = 0; col < x.length; col++, cell++) {
        const p = source + x[col];
        const r = pixels[p], g = pixels[p + 1], b = pixels[p + 2];
        const alpha = pixels[p + 3] / 255;
        const peak = Math.max(r, g, b);
        const light = (0.65 * (0.2126 * r + 0.7152 * g + 0.0722 * b) + 0.35 * peak) * alpha / 255;
        const glyph = RAMP[Math.round(light * (RAMP.length - 1))];
        if (!glyph) continue;
        grid.glyph[cell] = glyph;
        const level = 0.7 + light * 0.3;
        const ink = cell * 3;
        if (colors) {
          const second = colors.animated ? 0.8 * wave[col] + 0.2 * light : light;
          const first = 1 - second;
          grid.ink[ink] = (colors.first[0] * first + colors.second[0] * second) * level;
          grid.ink[ink + 1] = (colors.first[1] * first + colors.second[1] * second) * level;
          grid.ink[ink + 2] = (colors.first[2] * first + colors.second[2] * second) * level;
        } else {
          const gain = level / peak;
          grid.ink[ink] = r * gain;
          grid.ink[ink + 1] = g * gain;
          grid.ink[ink + 2] = b * gain;
        }
      }
    }
  }
}

/** Keep only the current and nearby chunks decompressed, regardless of source duration. */
export class MediaPlayback {
  private readonly chunks = new Map<number, Buffer>();
  private readonly loading = new Map<number, Promise<void>>();
  private lastPixels?: Buffer;
  private lastOffset = 0;
  private wanted = -1;
  private colors?: MediaColors;
  failed = false;

  constructor(private readonly archive: MediaArchive) {}

  setColors(settings: Settings) {
    const mode = str(settings, 'media.colors');
    this.colors = mode === 'source' ? undefined : {
      first: rgb(str(settings, 'media.colorA')),
      second: rgb(str(settings, 'media.colorB')),
      animated: mode === 'animated',
    };
  }

  audioTime(time: number): number | undefined {
    if (this.archive.index.audioBytes) return time % (this.archive.index.frames / MEDIA_FPS);
  }

  private load(chunk: number): Promise<void> {
    if (this.chunks.has(chunk)) return Promise.resolve();
    const pending = this.loading.get(chunk);
    if (pending) return pending;
    const request = this.archive.readChunk(chunk).then((pixels) => {
      this.chunks.set(chunk, pixels);
      while (this.chunks.size > 4) {
        const oldest = [...this.chunks.keys()].find((key) => key !== this.wanted)!;
        this.chunks.delete(oldest);
      }
    }).finally(() => this.loading.delete(chunk));
    this.loading.set(chunk, request);
    return request;
  }

  prepare(time: number): Promise<void> {
    const frame = mediaFrameAt(time, this.archive.index.frames);
    return this.load(Math.floor(frame / FRAMES_PER_CHUNK));
  }

  get scene(): SceneDef {
    const { width, height, frames, ends, name } = this.archive.index;
    const frameBytes = width * height * 4;
    return {
      id: MEDIA_SCENE,
      name,
      create: ({ cols, rows }) => {
        const ascii = new AsciiMediaFrame(width, height, cols, rows);
        return {
          loopSeconds: frames / MEDIA_FPS,
          paint: PAINT,
          // Higher speed settings may consume more than one source frame between paints.
          maxFps: frames === 1 ? 12 : undefined,
          render: (time, grid) => {
            const frame = mediaFrameAt(time, frames);
            const chunk = Math.floor(frame / FRAMES_PER_CHUNK);
            if (chunk !== this.wanted && !this.failed) {
              this.wanted = chunk;
              const next = (chunk + 1) % ends.length;
              if (!this.chunks.has(chunk) || !this.chunks.has(next)) {
                void Promise.all([this.load(chunk), this.load(next)]).catch(() => { this.failed = true; });
              }
            }
            const pixels = this.chunks.get(chunk);
            if (pixels) {
              this.lastPixels = pixels;
              this.lastOffset = (frame % FRAMES_PER_CHUNK) * frameBytes;
            }
            if (this.lastPixels) ascii.draw(this.lastPixels, this.lastOffset, grid, this.colors, time);
            else clearGrid(grid);
          },
        };
      },
    };
  }
}
