import { GridPainter } from './gl.js';
import type { PaintStyle } from '../../scenes/scene.js';
import type { Settings } from '../../shared/settings.js';
import { bool, num, str, CLOCK_STYLES } from '../../shared/settings.js';
import { MEDIA_AUDIO_URL } from '../../shared/media.js';
void str;

const api = window.screensaver;
const PAD_CELLS = 5; // matches MARGIN in main/layout.ts (6 cells of slice margin; the canvas pad stays one cell smaller)
const q = new URLSearchParams(location.search);
const cellDipW = Number(q.get('cellW') ?? 8);
const cellDipH = Number(q.get('cellH') ?? 12);
const phaseDipX = Number(q.get('phX') ?? 0);
const phaseDipY = Number(q.get('phY') ?? 0);
const audioLeader = q.get('audio') === '1';

const canvas = document.getElementById('c') as HTMLCanvasElement;
let settings: Settings;
let painter: GridPainter | null = null;
let atlasKey = '';
let dpr = 1;
let started = 0;

type Frame = { shift?: { x: number; y: number }; shiftTime: number; captureTime?: number; audioTime?: number; cols: number; rows: number; glyph: Uint8Array; ink: Uint8Array; wash?: Uint8Array; fade: number; paint: PaintStyle };
let latest: Frame | null = null;
let dirty = false;
let track: HTMLAudioElement | undefined;
let playPending = false;
let playRejected = false;

function syncAudio(time?: number) {
  if (time === undefined || !bool(settings, 'media.sound')) {
    if (track) {
      track.pause();
      track.removeAttribute('src');
      track.load();
      track.remove();
      track = undefined;
    }
    playPending = playRejected = false;
    return;
  }
  if (!track) {
    track = document.createElement('audio');
    track.preload = 'auto';
    track.src = MEDIA_AUDIO_URL;
    document.body.append(track);
  }
  const audio = track;
  if (audio.readyState < HTMLMediaElement.HAVE_METADATA || playRejected) return;
  if (time >= audio.duration) {
    audio.pause();
    return;
  }
  const rate = num(settings, 'timeScale') / 100;
  if (audio.playbackRate !== rate) audio.playbackRate = rate;
  // Resynchronise on loop wraps and after stalls while leaving normal playback to Chromium's clock.
  if (!audio.seeking && Math.abs(audio.currentTime - time) > 0.15) audio.currentTime = time;
  if (audio.paused && !playPending) {
    playPending = true;
    void audio.play().catch(() => { if (track === audio) playRejected = true; })
      .finally(() => { if (track === audio) playPending = false; });
  }
}

function ensureAtlas() {
  dpr = window.devicePixelRatio || 1;
  const fam = (settings['fontFamily'] as string[]) ?? [];
  const key = `${dpr}|${cellDipW}|${cellDipH}|${fam.join(',')}`;
  if (key === atlasKey || !painter) return;
  atlasKey = key;
  painter.buildAtlas(cellDipW * dpr, cellDipH * dpr, fam);
}

function draw() {
  requestAnimationFrame(draw);
  if (!painter || !latest) return;
  if (dirty) { painter.setGrid(latest.cols, latest.rows, latest.glyph, latest.ink, latest.wash); dirty = false; }
  else return; // nothing new: do not redraw (saves power)
  const t = latest.shiftTime;
  const T = num(settings, 'pixelShiftSeconds');
  const shift = bool(settings, 'pixelShift') ? [Math.sin((t / T) * Math.PI * 2) * 9, Math.cos((t / T) * Math.PI * 1.46) * 9] : [0, 0];
  const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
  painter.paint({
    w, h, cellW: cellDipW * dpr, cellH: cellDipH * dpr, phaseX: phaseDipX * dpr, phaseY: phaseDipY * dpr,
    fade: latest.fade, style: latest.paint, padX: Math.ceil(PAD_CELLS * cellDipW * dpr), padY: Math.ceil(PAD_CELLS * cellDipH * dpr), glow: num(settings, 'glow') / 100, washGain: num(settings, 'wash') / 100, bg: [0, 0, 0], shiftX: (shift[0] + (latest.shift?.x ?? 0) * cellDipW) * dpr, shiftY: (shift[1] + (latest.shift?.y ?? 0) * cellDipH) * dpr,
  });
  const captureTime = latest.captureTime;
  if (audioLeader) syncAudio(latest.audioTime);
  if (captureTime !== undefined) requestAnimationFrame(() => api.capturePainted(captureTime));
}

function drawClock() {
  const el = document.getElementById('clock');
  if (!el) return;
  if (!bool(settings, 'clock') || !q.get('clock')) { el.style.display = 'none'; return; }
  const fmt = str(settings, 'clockFormat');
  el.style.display = 'block';
  const cs = CLOCK_STYLES.find((c) => c.id === str(settings, 'clockStyle')) ?? CLOCK_STYLES[0];
  el.style.fontFamily = cs.css;
  el.style.fontWeight = String(num(settings, 'clockWeight'));
  el.style.color = cs.outline ? 'transparent' : '#fff';
  el.style.webkitTextStroke = cs.outline ? '1.5px #fff' : '0';
  el.textContent = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: fmt === 'system' ? undefined : fmt === '12' });
  const t = (performance.now() - started) / 1000;
  el.style.left = `${50 + 38 * Math.sin(t / 97)}%`;
  el.style.top = `${50 + 38 * Math.sin(t / 61 + 1.3)}%`;
  el.style.opacity = String(0.28 * (num(settings, 'maxBrightness') / 100));
}

async function boot() {
  settings = await api.getSettings();
  document.body.style.cursor = bool(settings, 'hideCursor') ? 'none' : 'default';
  api.onSettings((s) => {
    settings = s;
    if (audioLeader && !bool(s, 'media.sound')) syncAudio();
    document.body.style.cursor = bool(s, 'hideCursor') ? 'none' : 'default';
    ensureAtlas();
  });
  if (api.role === 'black') { canvas.remove(); api.ready(); return; }
  painter = new GridPainter(canvas);
  ensureAtlas();
  started = performance.now();
  window.addEventListener('message', (e) => {
    if (e.data !== 'sim-port' || !e.ports[0]) return;
    const port = e.ports[0];
    port.onmessage = (m) => { latest = m.data as Frame; dirty = true; };
  });
  window.addEventListener('resize', ensureAtlas);
  setInterval(drawClock, 1000);
  requestAnimationFrame(draw);
  api.ready();
}
void boot();
