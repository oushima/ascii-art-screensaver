import { app, BrowserWindow, Menu, Tray, dialog, globalShortcut, ipcMain, nativeImage, nativeTheme, powerMonitor, protocol, screen, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { appArguments, squirrelAction } from './launch.js';
import { Settings, bool, defOf, num, str, usesImportedMedia } from '../shared/settings.js';
import { MEDIA_AUDIO_SCHEME, MEDIA_SCENE, type MediaImportResult, type MediaInfo } from '../shared/media.js';
import { MEDIA_FPS, MediaArchive } from '../media/archive.js';
import { findFFmpeg, importMedia, MediaImportError } from '../media/import.js';
import { Store } from './store.js';
import { serveMediaAudio } from './media-audio.js';
import { SaverSession, rendererFile, preloadFile, DevOptions } from './saver.js';
import { exactReadback } from './capture.js';
import { AgentWatch } from './agents.js';
import { displayKeptAwake, displayOff, lockScreen, setAutostart } from './system.js';

protocol.registerSchemesAsPrivileged([{ scheme: MEDIA_AUDIO_SCHEME, privileges: { standard: true, secure: true, stream: true } }]);

const argv = appArguments(process.argv, app.isPackaged);
const installer = process.platform === 'win32' && app.isPackaged ? squirrelAction(argv[0], process.execPath) : undefined;
const flag = (f: string) => argv.some((a) => a.toLowerCase() === f);
// Windows screensaver contract: /s run, /c configure, /p <hwnd> preview (ignored).
const winRun = flag('/s') || flag('-s');
const winConfig = argv.some((a) => /^[/-]c(:\d+)?$/i.test(a));
const winPreview = argv.some((a) => /^[/-]p$/i.test(a));
const startNow = winRun || flag('--saver');
const showSettings = winConfig || flag('--settings');
const oneShot = winRun; // launched as a .scr: exit when it ends
// Development: a small window (or N side-by-side windows faking N displays) that quits by itself.
// --dev-window=WxH[xN]  --exit-after=SECONDS  --shots=DIR@T1,T2,...
const arg = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const devSpec = arg('dev-window');
const dev: DevOptions | undefined = devSpec ? (() => { const m = /^(\d+)x(\d+)(?:x(\d+))?$/.exec(devSpec); return m ? { width: +m[1], height: +m[2], fakeDisplays: +(m[3] ?? 1), production: flag('--probe') } : undefined; })() : undefined;
const exitAfter = Number(arg('exit-after') ?? 0);
let devScene = arg('scene'); // development: show only this scene
const shots = arg('shots');
const settingsShot = arg('settings-shot'); // path@seconds: open Settings (group from --settings-group), capture, quit
const settingsGroup = arg('settings-group');
// --capture=id1,id2 --capture-times=4,12 --capture-dir=DIR with --dev-window=WxH: render each scene through the
// real pipeline (simulation process, WebGL painter, bloom) and save PNGs. Never touches a running instance.
const captureIds = arg('capture')?.split(',').filter(Boolean);
const captureExact = flag('--capture-exact');
const captureTimes = (arg('capture-times') ?? '6').split(',').map(Number);
const captureDir = arg('capture-dir') ?? path.join(os.tmpdir(), 'screensaver-capture');
const probe = flag('--probe'); // a small window with the production flags and the real wake logic, quits by itself
const isolated = !!(dev || settingsShot || captureIds || probe);
if (isolated) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'screensaver-dev-')));

if (winPreview || installer === 'quit') app.exit(0);
if (!isolated && !installer && !app.requestSingleInstanceLock({ argv })) app.exit(0);

let store: Store;
let saver: SaverSession;
let agents: AgentWatch;
let tray: Tray | null = null;
let settingsWin: BrowserWindow | null = null;
let active = false;
let startedAt = 0;
let lastIdle = 0;
let lockTimer: NodeJS.Timeout | null = null;
let offTimer: NodeJS.Timeout | null = null;
let ticker: NodeJS.Timeout | null = null;
let locked = false;
let manualSince = 0;
let sceneOverride: string | undefined;
let mediaPath: string;
let mediaInfo: MediaInfo | undefined;
let mediaJob: AbortController | undefined;

const S = (): Settings => store.value;
const sessionSettings = (s: Settings) => sceneOverride ? { ...s, 'scene.mode': 'single', 'scene.single': sceneOverride } : s;

function startSession(s: Settings) {
  saver.start(s, dev, undefined, usesImportedMedia(s) ? mediaPath : undefined);
}

function idleSeconds() { return powerMonitor.getSystemIdleTime(); }

async function mayStart(): Promise<boolean> {
  const s = S();
  if (!bool(s, 'enabled') || locked) return false;
  if (bool(s, 'power.pauseOnBattery') && powerMonitor.isOnBatteryPower()) return false;
  if (!bool(s, 'agents.startWhileActive') && agents.active) return false;
  if (bool(s, 'power.respectInhibitors') && (await displayKeptAwake())) return false;
  return true;
}

function startSaver(manual = false, onlyScene?: string) {
  if (active) return;
  if (process.env.SS_DEBUG) console.log('[main] saver started');
  active = true;
  startedAt = Date.now();
  manualSince = manual ? Date.now() : 0;
  lastIdle = idleSeconds();
  sceneOverride = onlyScene ?? devScene;
  const s = sessionSettings(S());
  startSession(s);
  registerWakeKey();
  const lockMode = str(s, 'lockOnWake');
  if (lockMode === 'immediately') lockTimer = setTimeout(lockScreen, 1500);
  else if (lockMode === 'after') lockTimer = setTimeout(lockScreen, num(s, 'lockAfterMinutes') * 60_000);
  const off = num(s, 'power.displayOffMinutes');
  if (off > 0) offTimer = setTimeout(displayOff, off * 60_000);
  rescheduleTicker();
  pushStatus();
}

function stopSaver() {
  if (!active) return;
  if (process.env.SS_DEBUG) console.log('[main] saver stopped');
  active = false;
  if (lockTimer) clearTimeout(lockTimer);
  if (offTimer) clearTimeout(offTimer);
  lockTimer = offTimer = null;
  globalShortcut.unregisterAll();
  saver.stop();
  sceneOverride = undefined;
  rescheduleTicker();
  pushStatus();
  if (oneShot) app.quit();
}

function registerWakeKey() {
  globalShortcut.unregisterAll();
  try { globalShortcut.register(str(S(), 'agents.wakeHotkey'), stopSaver); } catch { /* invalid accelerator: input wake still works */ }
}

/** One loop; fast while the saver runs, slow while waiting. */
function rescheduleTicker() {
  if (ticker) clearInterval(ticker);
  // KEEP: exact captures own the windows. The idle timer started a second saver after
  // five minutes idle and stalled the four-dragon paint check in ascii:quality.
  if (dev && captureIds && captureExact) return;
  ticker = setInterval(() => void tick(), active ? 250 : 2000);
}

let agentPollAt = 0;
async function tick() {
  const s = S();
  const idle = idleSeconds();
  if (active) {
    // Last real input happened at now - idle. Wake when it is later than start + grace. (A decrease
    // of the idle counter would miss someone who keeps moving from the moment the saver appears.)
    const graceMs = num(s, 'wakeGraceSeconds') * 1000;
    if (Date.now() - agentPollAt > 1500) { agentPollAt = Date.now(); void agents.poll(); }
    if (dev && !probe) return; // development windows never end on input (a probe keeps the real wake logic)
    const lastInput = Date.now() - idle * 1000;
    if (lastInput < startedAt + graceMs) return;
    const agentBusy = bool(s, 'agents.transparent') && agents.active && str(s, 'agents.wakeWhileActive') === 'hotkey';
    if (agentBusy) return; // synthetic input from an agent looks like yours; only the wake shortcut ends the saver
    stopSaver();
    return;
  }
  // Waiting: look for agents only as the threshold nears (a cheap process listing).
  const need = num(s, 'idleMinutes') * 60;
  if (!bool(s, 'enabled')) return;
  if (idle >= need * 0.5 && Date.now() - agentPollAt > 5000) { agentPollAt = Date.now(); await agents.poll(); }
  if (idle >= need && (await mayStart())) startSaver();
}

function pushStatus() {
  const payload = status();
  for (const w of [settingsWin]) if (w && !w.isDestroyed()) w.webContents.send('app:status', payload);
  updateTray();
}
function status() {
  return { platform: process.platform, agentActive: agents?.active ?? false, version: app.getVersion(), captureExcluded: saver?.captureExcluded ?? false, running: active };
}

function trayImage() {
  const dir = path.join(__dirname, '..', '..', 'assets', 'icons');
  if (process.platform === 'darwin') { const img = nativeImage.createFromPath(path.join(dir, 'trayTemplate.png')); img.setTemplateImage(true); return img; }
  return nativeImage.createFromPath(path.join(dir, nativeTheme.shouldUseDarkColors ? 'tray-light.png' : 'tray-dark.png'));
}
function updateTray() {
  if (isolated) return; // development windows never create a tray icon
  if (!bool(S(), 'showTrayIcon')) { tray?.destroy(); tray = null; return; }
  if (!tray) { tray = new Tray(trayImage()); tray.setToolTip('Screensaver'); }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: active ? 'Stop screensaver' : 'Start screensaver now', click: () => (active ? stopSaver() : startSaver(true)) },
    { type: 'separator' },
    { label: 'Enabled', type: 'checkbox', checked: bool(S(), 'enabled'), click: (i) => applyPatch({ enabled: i.checked }) },
    { label: 'Settings…', accelerator: 'CommandOrControl+,', click: openSettings },
    { type: 'separator' },
    { label: 'Quit Screensaver', role: 'quit' },
  ]));
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  const mac = process.platform === 'darwin', win = process.platform === 'win32';
  settingsWin = new BrowserWindow({
    width: settingsShot ? 1500 : 860, height: settingsShot ? 1700 : 640, minWidth: 700, minHeight: 480, title: 'Screensaver Settings', show: false,
    ...(mac ? { titleBarStyle: 'hiddenInset' as const, vibrancy: 'sidebar' as const, visualEffectState: 'followWindow' as const, trafficLightPosition: { x: 18, y: 18 } } : {}),
    ...(win ? { backgroundMaterial: 'mica' as const } : {}),
    backgroundColor: mac || win ? undefined : nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#f6f6f6',
    webPreferences: { preload: preloadFile, contextIsolation: true, sandbox: true },
  });
  if (!mac) settingsWin.removeMenu();
  settingsWin.once('ready-to-show', () => settingsWin?.show());
  settingsWin.webContents.setWindowOpenHandler(({ url }) => {
    const profile = 'https://www.instagram.com/cameradesuyo/';
    if (url === profile) void shell.openExternal(profile);
    return { action: 'deny' };
  });
  void settingsWin.loadFile(rendererFile('settings'));
  if (mac) app.dock?.show().catch(() => undefined); // a visible window needs a Dock icon while it is open
  settingsWin.on('closed', () => { settingsWin = null; if (mac && !startNow) app.dock?.hide(); });
}

function applyPatch(p: Partial<Settings>): Settings {
  const wasMedia = usesImportedMedia(sessionSettings(S()));
  const s = store.patch(p);
  afterChange(s, Object.keys(p), wasMedia);
  return s;
}
function afterChange(s: Settings, keys: string[], wasMedia: boolean) {
  if (!isolated && (keys.includes('launchAtLogin') || keys.length === 0)) setAutostart(bool(s, 'launchAtLogin'));
  saver.broadcast('settings:changed', s);
  const session = sessionSettings(s);
  if (active && wasMedia !== usesImportedMedia(session)) {
    saver.stop();
    startSession(session);
  } else {
    saver.updateSettings(session);
  }
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('settings:changed', s);
  if (active) registerWakeKey();
  updateTray();
}

app.on('second-instance', (_e, args) => {
  void ready.then(() => {
    const a = args.map((x) => x.toLowerCase());
    if (a.includes('/s') || a.includes('-s') || a.includes('--saver')) startSaver(true);
    else if (a.some((x) => /^[/-]c/.test(x)) || a.includes('--settings') || a.length <= 1) openSettings();
  });
});
app.on('window-all-closed', () => { /* stay alive in the tray */ });
app.on('before-quit', () => { mediaJob?.abort(); store?.flush(); globalShortcut.unregisterAll(); });

async function chooseMedia(window: BrowserWindow): Promise<MediaImportResult> {
  if (mediaJob) return { status: 'error', message: 'A file change is already in progress.' };
  const job = new AbortController();
  mediaJob = job;
  try {
    const ffmpeg = await findFFmpeg();
    if (!ffmpeg) return { status: 'error', message: 'Install a recent version of FFmpeg and try again. Screensaver looks for FFmpeg on your system PATH.' };
    const { canceled, filePaths } = await dialog.showOpenDialog(window, { title: 'Import a video or image', properties: ['openFile'] });
    if (canceled || job.signal.aborted) return { status: 'cancelled' };
    mediaInfo = await importMedia(ffmpeg, filePaths[0], mediaPath, job.signal);
    const session = sessionSettings(S());
    if (active && usesImportedMedia(session)) {
      saver.stop();
      startSession(session);
    }
    return { status: 'imported', media: mediaInfo };
  } catch (error) {
    if (job.signal.aborted) return { status: 'cancelled' };
    if (error instanceof MediaImportError) return { status: 'error', message: error.message };
    console.error('[media import]', error);
    return { status: 'error', message: 'The file could not be imported. Check that it is readable and there is free storage.' };
  } finally {
    mediaJob = undefined;
  }
}

const ready = app.whenReady().then(async () => {
  if (installer) {
    if (installer !== 'quit') {
      await promisify(execFile)(installer.updater, installer.args, { windowsHide: true, timeout: 10_000 });
    }
    app.quit();
    return;
  }
  if (process.platform === 'darwin') { app.setActivationPolicy('accessory'); app.dock?.hide(); }
  store = new Store();
  mediaPath = path.join(app.getPath('userData'), 'media', 'screensaver.ascii');
  protocol.handle(MEDIA_AUDIO_SCHEME, (request) => serveMediaAudio(request, mediaPath));
  try {
    await Promise.all([
      fs.promises.rm(`${mediaPath}.importing`, { force: true }),
      fs.promises.rm(`${mediaPath}.importing.m4a`, { force: true }),
    ]);
    const archive = await MediaArchive.open(mediaPath);
    const { name, frames, audioBytes } = archive.index;
    await archive.close();
    mediaInfo = { name, seconds: frames / MEDIA_FPS, animated: frames > 1, hasAudio: !!audioBytes };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('[media library]', error);
  }
  // Isolated development captures import a fixture through the same converter as the file picker.
  const mediaFixture = isolated ? arg('media-file') : undefined;
  if (mediaFixture) {
    const ffmpeg = await findFFmpeg();
    if (!ffmpeg) throw new Error('FFmpeg is required for the media fixture');
    const job = new AbortController();
    mediaJob = job;
    try {
      mediaInfo = await importMedia(ffmpeg, path.resolve(mediaFixture), mediaPath, job.signal);
    } finally {
      mediaJob = undefined;
    }
  }
  const setArg = arg('set'); // development: --set=key=value,key=value (numbers, true/false or text)
  if (isolated && setArg) {
    const patch: Settings = {};
    for (const kv of setArg.split(',')) { const [k, v] = kv.split('='); patch[k] = v === 'true' ? true : v === 'false' ? false : v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v; }
    store.patch(patch);
  }
  if (!mediaInfo && str(S(), 'scene.single') === MEDIA_SCENE) store.patch({ 'scene.single': defOf('scene.single')!.default });
  saver = new SaverSession();
  agents = new AgentWatch(S, () => pushStatus());

  ipcMain.handle('settings:get', () => S());
  ipcMain.handle('settings:set', (_e, p: Partial<Settings>) => applyPatch(p));
  ipcMain.handle('settings:reset', () => {
    const wasMedia = usesImportedMedia(sessionSettings(S()));
    const s = store.reset();
    afterChange(s, [], wasMedia);
    return s;
  });
  ipcMain.handle('saver:preview', (_e, id?: string) => {
    if (id === MEDIA_SCENE && !mediaInfo) return;
    if (active) stopSaver();
    startSaver(true, typeof id === 'string' ? id : undefined);
  });
  ipcMain.handle('media:get', (event) => event.sender === settingsWin?.webContents ? mediaInfo : undefined);
  ipcMain.handle('media:import', (event) => event.sender === settingsWin?.webContents && settingsWin
    ? chooseMedia(settingsWin) : { status: 'cancelled' });
  ipcMain.handle('media:cancel', (event) => { if (event.sender === settingsWin?.webContents) mediaJob?.abort(); });
  ipcMain.handle('media:remove', async (event) => {
    if (event.sender !== settingsWin?.webContents || mediaJob) return false;
    mediaJob = new AbortController();
    try {
      await fs.promises.rm(mediaPath, { force: true });
      mediaInfo = undefined;
      if (active && sceneOverride === MEDIA_SCENE) stopSaver();
      if (str(S(), 'scene.single') === MEDIA_SCENE) applyPatch({ 'scene.single': defOf('scene.single')!.default });
      return true;
    } catch (error) {
      console.error('[media remove]', error);
      return false;
    } finally {
      mediaJob = undefined;
    }
  });
  ipcMain.handle('app:status', () => status());

  powerMonitor.on('lock-screen', () => { locked = true; stopSaver(); });
  powerMonitor.on('unlock-screen', () => { locked = false; });
  powerMonitor.on('suspend', () => stopSaver());
  const relayout = () => { if (active && !dev) { saver.stop(); startSession(sessionSettings(S())); } };
  screen.on('display-added', relayout);
  screen.on('display-removed', relayout);
  nativeTheme.on('updated', () => { if (tray && process.platform !== 'darwin') tray.setImage(trayImage()); });

  if (!isolated) setAutostart(bool(S(), 'launchAtLogin'));
  updateTray();
  rescheduleTicker();
  if (showSettings || (!startNow && !dev && !argv.includes('--background'))) openSettings();
  if ((startNow || dev) && !captureIds) startSaver(true);
  if (exitAfter > 0) setTimeout(() => app.quit(), exitAfter * 1000);
  if (captureIds && dev) {
    void (async () => {
      fs.mkdirSync(captureDir, { recursive: true });
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      for (const id of captureIds) {
        if (captureExact) {
          saver.stop();
          saver.start(S(), dev, id, id === MEDIA_SCENE ? mediaPath : undefined);
        } else {
          devScene = id;
          if (active) stopSaver();
          startSaver(true);
        }
        let waited = 0;
        for (const t of captureTimes) {
          // KEEP: exact capture preserves the tool's 200% clock convention. Two independently
          // captured Fujian Tulou moments had byte-identical PNGs with the paint acknowledgement.
          const output = (i: number) => path.join(captureDir, `${id}-t${t}${saver.wins.length > 1 ? `-w${i}` : ''}.png`);
          const time = t * num(S(), 'timeScale') / 100;
          const paint = async () => {
            if (captureExact) await saver.captureFrame(time);
            else { await sleep((t - waited) * 1000); waited = t; }
          };
          const read = () => Promise.all(saver.wins.map(w => w.webContents.capturePage()));
          const frames = captureExact && id !== MEDIA_SCENE
            ? await exactReadback(paint, read, (frame, i) => {
              console.warn('Blank capture, repainting', output(i));
              fs.writeFileSync(output(i) + '.blank', frame.toPNG());
            })
            : await paint().then(read);
          frames.forEach((frame, i) => fs.writeFileSync(output(i), frame.toPNG()));
        }
      }
      app.quit();
    })().catch((error) => { console.error(error); app.exit(1); });
  }
  if (settingsShot) {
    const [file, sec] = settingsShot.split('@');
    openSettings();
    setTimeout(async () => {
      if (settingsGroup) await settingsWin?.webContents.executeJavaScript(`localStorage.setItem('group', ${JSON.stringify(settingsGroup)}); location.reload();`);
    }, 1500);
    setTimeout(async () => {
      if (!settingsWin) return app.quit();
      await settingsWin.webContents.executeJavaScript("document.getElementById('content').scrollTop = 0");
      await new Promise((r) => setTimeout(r, 400));
      const fs = await import('node:fs');
      fs.writeFileSync(file, (await settingsWin.webContents.capturePage()).toPNG());
      app.quit();
    }, Number(sec ?? 8) * 1000);
  }
  if (shots && dev) {
    const [dir, times] = shots.split('@');
    for (const sec of (times ?? '5').split(',').map(Number)) {
      setTimeout(async () => {
        const fs = await import('node:fs');
        fs.mkdirSync(dir, { recursive: true });
        await Promise.all(saver.wins.map(async (w, i) => { if (!w.isDestroyed()) fs.writeFileSync(path.join(dir, `t${sec}-w${i}.png`), (await w.webContents.capturePage()).toPNG()); }));
      }, sec * 1000);
    }
  }
}).catch((error) => { console.error(error); app.exit(1); });
