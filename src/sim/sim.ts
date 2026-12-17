// Simulation process (an Electron utilityProcess). It renders the scene once for the whole canvas,
// which spans every display, then cuts the finished grid into one slice per window and sends each
// slice over its own MessagePort. Windows only paint: they cannot drift apart.
//
// Heavy scenes (a pure function of time that costs more than a frame) are rendered by a pool of
// worker threads, several frames at once, and presented in order a few frames late.
import type { MessagePortMain } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { Director } from './director.js';
import { FrameSlice, packRGB } from './frame-packets.js';
import { SCENES } from '../scenes/all.js';
import { mulberry32 } from '../scenes/kit/math.js';
import { clearGrid, makeGrid, type Grid, type PaintStyle, type SceneInstance } from '../scenes/scene.js';
import { usesImportedMedia, type Settings } from '../shared/settings.js';
import { MEDIA_SCENE } from '../shared/media.js';
import { MediaArchive } from '../media/archive.js';
import { MediaPlayback } from '../media/playback.js';
import type { Slice } from '../main/layout.js';

type Start = { type: 'start'; cols: number; rows: number; seed: number; settings: Settings; slices: Slice[]; captureId?: string; mediaPath?: string };
type Msg = Start | { type: 'settings'; settings: Settings } | { type: 'stop' } | { type: 'capture'; time: number };

const parent = (process as unknown as { parentPort: { on(e: 'message', cb: (m: { data: Msg; ports: MessagePortMain[] }) => void): void; postMessage(m: unknown): void } }).parentPort;
let director: Director | null = null;
let ports: MessagePortMain[] = [];
let slices: FrameSlice[] = [];
let inkBuffer: Uint8Array;
let washBuffer: Uint8Array | undefined;
let settings: Settings;
let cols = 0, rows = 0, seed = 1;
let timer: NodeJS.Timeout | null = null;
let last = 0;
let sent = 0, sentAt = 0;
let capture: { scene: string; instance: SceneInstance; grid: Grid } | undefined;
let media: MediaPlayback | undefined;
let startReady: Promise<void> | undefined;

let driftClock = 0;
/** Slow Lissajous drift of the whole picture, in letters (float): integer part moves the grid, the fraction goes to the GPU. */
function drift(): { ix: number; iy: number; fx: number; fy: number } {
  const A = (settings['cellDrift'] as number) ?? 0;
  if (A <= 0) return { ix: 0, iy: 0, fx: 0, fy: 0 };
  const ox = A * Math.sin((driftClock / 97) * Math.PI * 2), oy = A * 0.62 * Math.sin((driftClock / 71) * Math.PI * 2 + 1.1);
  const ix = Math.floor(ox), iy = Math.floor(oy);
  return { ix, iy, fx: ox - ix, fy: oy - iy };
}

/** Cut a finished grid into one message per window and send it. */
function send(glyphFull: Uint8Array, ink8: Uint8Array, wash8: Uint8Array | undefined, fade: number, paint: PaintStyle, scene: string, captureTime?: number, audioTime?: number) {
  sent++;
  if (process.env.SS_DEBUG && performance.now() - sentAt > 2000) { console.error(`[sim] ${scene}: ${(sent / ((performance.now() - sentAt) / 1000)).toFixed(1)} frames/s`); sent = 0; sentAt = performance.now(); }
  const brightness = (settings['maxBrightness'] as number) / 100;
  const dr = drift();
  // Every slice uses the same shift clock, even when its renderer started at a different time.
  const shiftTime = captureTime ?? driftClock;
  for (let k = 0; k < slices.length; k++) {
    const slice = slices[k];
    const planes = slice.read(glyphFull, ink8, wash8, dr.ix, dr.iy);
    const frame = { cols: slice.cols, rows: slice.rows, ...planes, fade: fade * brightness, paint, scene, shift: { x: dr.fx, y: dr.fy }, shiftTime, audioTime };
    ports[k].postMessage(captureTime === undefined ? frame : { ...frame, captureTime });
  }
}

// ---- worker pool for heavy scenes
interface Done { glyph: Uint8Array; ink: Uint8Array; wash?: Uint8Array; fade: number; paint: PaintStyle; scene: string }
class Pool {
  private workers: Worker[] = [];
  private busy: number[] = [];
  private key = '';
  private seq = 0;
  private next = 0; // next sequence number to present
  private results = new Map<number, Done | null>();
  private meta = new Map<number, { fade: number; scene: string }>();
  private inflight = 0;
  readonly size: number;
  constructor() {
    this.size = Math.max(2, Math.min(8, (os.availableParallelism?.() ?? os.cpus().length) - 2));
  }
  private spawn() {
    if (this.workers.length) return;
    const file = path.join(__dirname, 'render-worker.js');
    for (let i = 0; i < this.size; i++) {
      const w = new Worker(file);
      const idx = i;
      this.busy.push(0);
      w.on('message', (m: { type: string; key: string; seq: number; glyph: Uint8Array; ink: Uint8Array; wash?: Uint8Array; paint: PaintStyle }) => {
        if (m.type !== 'frame' && m.type !== 'skip') return;
        if (m.key !== this.key) return; // a frame of an old scene: its counters were reset
        this.busy[idx]--;
        this.inflight--;
        const meta = this.meta.get(m.seq);
        if (m.type === 'frame' && meta) this.results.set(m.seq, { glyph: m.glyph, ink: m.ink, wash: m.wash, fade: meta.fade, paint: m.paint, scene: meta.scene });
        else this.results.set(m.seq, null);
      });
      w.on('error', (e) => console.error('[render-worker]', e));
      this.workers.push(w);
    }
  }
  /** (Re)create the scene in every worker when the configuration changed. */
  ensure(key: string, scene: string) {
    this.spawn();
    if (key === this.key) return;
    this.key = key;
    this.results.clear(); this.meta.clear(); this.inflight = 0; this.busy.fill(0);
    this.next = this.seq;
    for (const w of this.workers) w.postMessage({ type: 'init', key, scene, cols, rows, seed, settings });
  }
  get ready() { return this.inflight < this.size + 2; }
  submit(t: number, fade: number, scene: string, t2: number, mix: number) {
    let best = 0;
    for (let i = 1; i < this.workers.length; i++) if (this.busy[i] < this.busy[best]) best = i;
    const seq = this.seq++;
    this.meta.set(seq, { fade, scene });
    this.busy[best]++; this.inflight++;
    this.workers[best].postMessage({ type: 'render', key: this.key, seq, t, t2, mix });
  }
  /** The next frame in order, if it has been rendered. */
  take(): Done | null {
    while (this.results.has(this.next)) {
      const r = this.results.get(this.next) ?? null;
      this.results.delete(this.next); this.meta.delete(this.next);
      this.next++;
      if (r) return r;
    }
    return null;
  }
  dispose() { for (const w of this.workers) void w.terminate(); this.workers = []; this.busy = []; }
}
let pool: Pool | null = null;
let poolKey = '';

function sendGrid(g: Grid, fade: number, paint: PaintStyle, scene: string, captureTime?: number, audioTime?: number) {
  packRGB(g.ink, inkBuffer);
  if (g.wash) {
    washBuffer ??= new Uint8Array(g.wash.length);
    packRGB(g.wash, washBuffer);
  }
  send(g.glyph, inkBuffer, g.wash ? washBuffer : undefined, fade, paint, scene, captureTime, audioTime);
}

function loop() {
  if (!director) return;
  const now = performance.now();
  const dt = last ? (now - last) / 1000 : 1 / 30;
  last = now;
  driftClock += Math.min(dt, 0.25);
  const t0 = performance.now();
  const info = director.frame(dt); // renders in place for light scenes, only advances the clock for heavy ones
  if (info.heavy) {
    pool ??= new Pool();
    const key = `${info.generation}`;
    if (key !== poolKey) { poolKey = key; pool.ensure(key, info.sceneId); }
    if (pool.ready) pool.submit(info.t, info.fade, info.sceneId, info.t2, info.mix);
    const r = pool.take();
    if (r) send(r.glyph, r.ink, r.wash, r.fade, r.paint, r.scene);
  } else {
    const audioTime = info.sceneId === MEDIA_SCENE && settings['media.sound'] ? media?.audioTime(info.t) : undefined;
    sendGrid(director.grid, info.fade, info.paint, info.sceneId, undefined, audioTime);
  }
  const spent = performance.now() - t0;
  const budget = 1000 / Math.min(settings['fps'] as number, info.maxFps ?? 1000);
  timer = setTimeout(loop, Math.max(1, budget - spent));
  if (spent > budget * 0.9) parent.postMessage({ type: 'slow', ms: spent });
}

async function start(data: Start, p: MessagePortMain[]) {
  settings = data.settings;
  ports = p;
  cols = data.cols; rows = data.rows; seed = data.seed;
  // KEEP: buffers live for the display layout. Allocating them per washed 768×96 frame
  // used 974,592 bytes of typed-array payload before the port's own structured clone.
  slices = data.slices.map((slice) => new FrameSlice(cols, rows, slice));
  inkBuffer = new Uint8Array(cols * rows * 3);
  washBuffer = undefined;
  for (const port of ports) port.start();
  if (data.mediaPath && (data.captureId === MEDIA_SCENE || usesImportedMedia(settings))) {
    try {
      const archive = await MediaArchive.open(data.mediaPath);
      media = new MediaPlayback(archive);
      try {
        await media.prepare(0);
      } catch (error) {
        media = undefined;
        await archive.close();
        throw error;
      }
    } catch (error) {
      console.error('[media playback]', error);
    }
  }
  const defs = media ? [...SCENES, media.scene] : SCENES;
  media?.setColors(settings);
  if (data.captureId) {
    const def = defs.find((s) => s.id === data.captureId);
    if (!def) throw new Error(`Unknown capture scene ${data.captureId}`);
    capture = { scene: def.id, instance: def.create({ cols, rows, seed, settings: settings as never }), grid: makeGrid(cols, rows) };
    return;
  }
  director = new Director(cols, rows, seed, settings, defs, mulberry32(seed ^ 0x9e3779b9));
  last = 0;
  loop();
}

parent.on('message', async ({ data, ports: p }) => {
  if (data.type === 'start') {
    startReady = start(data, p);
    await startReady;
  } else if (data.type === 'capture') {
    await startReady;
    if (!capture) return;
    if (capture.scene === MEDIA_SCENE) await media?.prepare(data.time);
    driftClock = data.time * 100 / (settings['timeScale'] as number);
    clearGrid(capture.grid);
    capture.instance.render(data.time, capture.grid);
    sendGrid(capture.grid, 1, capture.instance.paint, capture.scene, data.time);
  } else if (data.type === 'settings') {
    if (settings?.['media.colors'] !== data.settings['media.colors'] ||
        settings?.['media.colorA'] !== data.settings['media.colorA'] ||
        settings?.['media.colorB'] !== data.settings['media.colorB']) media?.setColors(data.settings);
    settings = data.settings;
    director?.setSettings(settings);
  } else if (data.type === 'stop') {
    if (timer) clearTimeout(timer);
    pool?.dispose();
    for (const port of ports) port.close();
    process.exit(0);
  }
});
