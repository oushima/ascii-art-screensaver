import { BrowserWindow, MessageChannelMain, UtilityProcess, ipcMain, screen, utilityProcess } from 'electron';
import path from 'node:path';
import { Settings, bool, num, str } from '../shared/settings.js';
import { CanvasPlan, Disp, plan } from './layout.js';

export const rendererFile = (name: string) => path.join(__dirname, '..', 'renderer', name, 'index.html');
export const preloadFile = path.join(__dirname, '..', 'preload', 'preload.js');
const simFile = path.join(__dirname, '..', 'sim', 'sim.js');

/** Development windows. `production` keeps the real window flags (click-through, no focus, capture exclusion, screen-saver level). */
export interface DevOptions { fakeDisplays: number; width: number; height: number; production?: boolean }

/**
 * One simulation process per canvas renders the scene once; each window paints its slice.
 *
 * The windows are built so that an AI agent driving the machine is not obstructed:
 *  - click-through: pointer input reaches the real apps underneath;
 *  - never focusable and shown without activation: the app that was frontmost stays frontmost;
 *  - no native fullscreen and no kiosk: on macOS that would open a new Space and pull the target
 *    app away; a borderless window at the display bounds on the screen-saver level covers the
 *    menu bar and Dock without that;
 *  - excluded from screen capture where the OS supports it, so screenshots show the real desktop.
 * Dismissal comes from the system idle timer, never from events on these windows.
 */
export class SaverSession {
  wins: BrowserWindow[] = [];
  sims: UtilityProcess[] = [];
  captureExcluded = false;
  slowMs = 0;
  private captureSims: Promise<UtilityProcess>[] = [];

  start(settings: Settings, dev?: DevOptions, captureId?: string, mediaPath?: string) {
    const displays: Disp[] = dev
      ? Array.from({ length: dev.fakeDisplays }, (_, i) => ({ id: i + 1, x: (process.env.SS_OFFSCREEN ? -30000 : 40) + i * dev.width, y: 60, w: dev.width, h: dev.height, scale: 1 }))
      : screen.getAllDisplays().map((d) => ({ id: d.id, x: d.bounds.x, y: d.bounds.y, w: d.bounds.width, h: d.bounds.height, scale: d.scaleFactor }));
    const mode = str(settings, 'span') as 'continuous' | 'independent' | 'primary';
    const primaryId = dev ? 1 : screen.getPrimaryDisplay().id;
    const { canvases, blank } = plan(displays, primaryId, mode, num(settings, 'detailRows'));
    for (const d of blank) this.black(d, settings, dev);
    canvases.forEach((c, i) => this.canvas(c, settings, dev, i === 0, captureId, mediaPath));
  }

  private canvas(c: CanvasPlan, settings: Settings, dev: DevOptions | undefined, first: boolean, captureId?: string, mediaPath?: string) {
    const wins = c.windows.map((w, i) => {
      const primary = first && i === 0;
      return this.window(w.display, 'scene', settings, dev, {
        cellW: c.cellW, cellH: c.cellH, phX: w.phaseX, phY: w.phaseY, clock: primary ? 1 : 0,
        ...(mediaPath && primary && !captureId ? { audio: 1 } : {}),
      });
    });
    let captureStarted: ((sim: UtilityProcess) => void) | undefined;
    if (captureId) this.captureSims.push(new Promise((resolve) => { captureStarted = resolve; }));
    let ready = 0;
    const onReady = () => {
      if (++ready < wins.length) return;
      const sim = utilityProcess.fork(simFile, [], { serviceName: 'screensaver-sim', stdio: 'pipe' });
      this.sims.push(sim);
      sim.stderr?.on('data', (d) => console.error('[sim]', String(d)));
      sim.on('message', (m: { type?: string; ms?: number }) => { if (m?.type === 'slow') this.slowMs = m.ms ?? 0; });
      const ports = wins.map((w) => {
        const ch = new MessageChannelMain();
        w.webContents.postMessage('sim-port', null, [ch.port2]);
        return ch.port1;
      });
      sim.postMessage({ type: 'start', cols: c.cols, rows: c.rows, seed: captureId ? 1 : (Math.random() * 2 ** 32) >>> 0, settings, slices: c.windows.map((w) => w.slice), captureId, mediaPath }, ports);
      captureStarted?.(sim);
    };
    wins.forEach((w) => {
      const handler = (e: Electron.IpcMainEvent) => { if (e.sender === w.webContents) { ipcMain.removeListener('saver:ready', handler); onReady(); } };
      ipcMain.on('saver:ready', handler);
      w.once('closed', () => ipcMain.removeListener('saver:ready', handler));
    });
  }

  /** Wait until each window has painted the requested scene time before taking screenshots. */
  async captureFrame(time: number) {
    const waiting = new Set(this.wins.map((w) => w.webContents));
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        clearTimeout(deadline);
        ipcMain.removeListener('saver:capture-painted', onPaint);
        if (error) reject(error);
        else resolve();
      };
      const onPaint = (event: Electron.IpcMainEvent, t: number) => {
        if (t === time && waiting.delete(event.sender) && !waiting.size) finish();
      };
      ipcMain.on('saver:capture-painted', onPaint);
      const deadline = setTimeout(() => finish(new Error(`Capture at scene time ${time}s did not paint`)), 45_000);
      void Promise.all(this.captureSims).then((sims) => {
        for (const sim of sims) sim.postMessage({ type: 'capture', time });
      }).catch(finish);
    });
  }

  private black(d: Disp, settings: Settings, dev?: DevOptions) {
    this.window(d, 'black', settings, dev, {});
  }

  private window(d: Disp, role: 'scene' | 'black', s: Settings, dev: DevOptions | undefined, extra: Record<string, number>): BrowserWindow {
    const real = !dev || dev.production === true; // production flags (probe mode keeps them in a small window)
    const transparent = bool(s, 'agents.transparent') && real;
    const win = new BrowserWindow({
      x: d.x, y: d.y, width: d.w, height: d.h,
      show: false, frame: false, resizable: !real, movable: !real, minimizable: false, maximizable: false, closable: true,
      fullscreenable: false, hasShadow: false, skipTaskbar: real, focusable: !real, alwaysOnTop: real,
      backgroundColor: '#000000', enableLargerThanScreen: true,
      ...(process.platform === 'darwin' && real ? { type: 'panel' as const } : {}),
      webPreferences: {
        preload: preloadFile, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false,
        ...(extra.audio ? { autoplayPolicy: 'no-user-gesture-required' as const } : {}),
      },
    });
    win.setMenuBarVisibility(false);
    if (real) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    }
    if (transparent) win.setIgnoreMouseEvents(true);
    if (transparent && bool(s, 'agents.excludeFromCapture')) {
      win.setContentProtection(true); // right after construction: Electron ignores it when set later from browser-window-created on Windows
      this.captureExcluded = process.platform === 'darwin' || process.platform === 'win32';
    }
    win.once('ready-to-show', () => { win.setBounds({ x: d.x, y: d.y, width: d.w, height: d.h }); win.showInactive(); });
    const query: Record<string, string> = { role };
    for (const [k, v] of Object.entries(extra)) query[k] = String(v);
    void win.loadFile(rendererFile('saver'), { query });
    this.wins.push(win);
    return win;
  }

  broadcast(channel: string, payload: unknown) { for (const w of this.wins) if (!w.isDestroyed()) w.webContents.send(channel, payload); }
  updateSettings(s: Settings) { for (const p of this.sims) p.postMessage({ type: 'settings', settings: s }); }
  stop() {
    for (const p of this.sims) { try { p.postMessage({ type: 'stop' }); setTimeout(() => p.kill(), 500); } catch { /* already gone */ } }
    this.sims = [];
    this.captureSims = [];
    for (const w of this.wins) if (!w.isDestroyed()) w.destroy();
    this.wins = [];
  }
  get running() { return this.wins.length > 0; }
}
