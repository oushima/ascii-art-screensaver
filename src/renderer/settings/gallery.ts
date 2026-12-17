// The scene gallery: live thumbnails in a responsive grid, and a full-window viewer (carousel,
// edge to edge) opened by clicking a tile. Scenes run in one Web Worker; every visible tile is
// painted through one shared WebGL painter and copied into its own canvas.
import { GridPainter } from '../saver/gl.js';
import { SCENE_LIST, Settings, bool } from '../../shared/settings.js';
import { DRAGON_CYCLE } from '../../shared/dragons.js';

const TILE_W = 480, TILE_H = 300, TILE_ROWS = 50;
const VIEW_ROWS = 96;
const HERO_ROWS = 64;

interface Tile { requested: boolean; leftAt: number; id: string; el: HTMLElement; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; visible: boolean; hover: boolean; opened: boolean; pending: boolean; last: number; t0: number; seed: number; frames: number }

export interface GalleryApi {
  getSettings(): Settings;
  setEnabled(id: string, on: boolean): void;
  showOnScreen(id: string): void;
}

export class Gallery {
  readonly root = document.createElement('div');
  /** The preview and the selected scene's row; the page adds its own settings card after it. */
  readonly heroBox = document.createElement('div');
  readonly groupsBox = document.createElement('div');
  private worker: Worker;
  private tiles = new Map<string, Tile>();
  private painter: GridPainter;
  private shared = document.createElement('canvas');
  private io: IntersectionObserver;
  private raf = 0;
  private live = true;
  private viewer: { id: string; canvas: HTMLCanvasElement; painter: GridPainter; overlay: HTMLElement; pending: boolean; t0: number; opened: boolean; last: number; w: number; h: number } | null = null;

  private selected: string = SCENE_LIST[0].id;
  private single?: string;
  private hero!: { canvas: HTMLCanvasElement; painter: GridPainter; title: HTMLElement; source: HTMLElement; toggle: HTMLInputElement; opened: boolean; pending: boolean; last: number; t0: number };
  private groups: { grid: HTMLElement; link: HTMLElement; n: number }[] = [];

  constructor(private api: GalleryApi) {
    this.root.className = 'scenes-page';
    this.root.append(this.heroBox, this.groupsBox);
    this.shared.width = TILE_W; this.shared.height = TILE_H;
    this.painter = new GridPainter(this.shared);
    const cellH = TILE_H / TILE_ROWS;
    this.painter.buildAtlas(cellH * (2 / 3), cellH, []);
    this.worker = new Worker('./preview-worker.js');
    this.worker.onmessage = (e) => this.onFrame(e.data);
    this.io = new IntersectionObserver((entries) => { for (const en of entries) { const t = this.tiles.get((en.target as HTMLElement).dataset.id!); if (!t) continue; t.visible = en.isIntersecting; if (t.visible) { t.leftAt = 0; this.ensureOpen(t); } else t.leftAt = performance.now(); } }, { rootMargin: '120px' });
    try { const sel = localStorage.getItem('scene.selected'); if (sel && SCENE_LIST.some((x) => x.id === sel)) this.selected = sel; } catch { /* no storage */ }
    this.buildHero();
    const order: string[] = [];
    for (const sc of SCENE_LIST) if (!order.includes(sc.group)) order.push(sc.group);
    for (const name of order) this.addGroup(name, SCENE_LIST.filter((x) => x.group === name));
    window.addEventListener('resize', () => this.refreshLinks());
    document.addEventListener('visibilitychange', () => this.kick());
    this.setLive(bool(api.getSettings(), 'previewLive'));
    document.addEventListener('keydown', (e) => this.onKey(e));
    this.single = this.singleScene();
    this.select(this.single ?? this.selected, false);
    requestAnimationFrame(() => this.refreshLinks());
  }

  // ---- hero card: the selected scene, large and live
  private buildHero() {
    const card = document.createElement('section');
    card.className = 'hero';
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 400;
    canvas.title = 'Open large';
    canvas.onclick = () => this.openViewer(this.selected);
    const row = document.createElement('div'); row.className = 'selrow card-row';
    const info = document.createElement('div');
    const title = document.createElement('div'); title.className = 'name';
    const source = document.createElement('div'); source.className = 'src';
    info.append(title, source);
    const ctl = document.createElement('div'); ctl.className = 'ctl';
    const incl = document.createElement('label'); incl.className = 'incl';
    const span = document.createElement('span'); span.textContent = 'In rotation';
    const toggle = document.createElement('input'); toggle.type = 'checkbox'; toggle.className = 'switch'; toggle.setAttribute('role', 'switch');
    toggle.onchange = () => this.api.setEnabled(this.selected, toggle.checked);
    incl.append(span, toggle);
    const mk = (t: string, fn: () => void) => { const b = document.createElement('button'); b.textContent = t; b.onclick = fn; return b; };
    ctl.append(incl, mk('Show on screen', () => this.api.showOnScreen(this.selected)), mk('Open large', () => this.openViewer(this.selected)));
    row.append(info, ctl);
    card.append(canvas, row);
    this.heroBox.append(card);
    const painter = new GridPainter(canvas);
    painter.buildAtlas((400 / HERO_ROWS) * (2 / 3), 400 / HERO_ROWS, []);
    this.hero = { canvas, painter, title, source, toggle, opened: false, pending: false, last: 0, t0: performance.now() };
  }

  private select(id: string, persist = true) {
    this.selected = id;
    if (persist) try { localStorage.setItem('scene.selected', id); } catch { /* no storage */ }
    const sc = SCENE_LIST.find((x) => x.id === id)!;
    this.hero.title.textContent = sc.label;
    this.hero.source.textContent = sc.group;
    this.hero.toggle.checked = bool(this.api.getSettings(), `scene.${id}.enabled`);
    for (const t of this.tiles.values()) t.el.classList.toggle('selected', t.id === id);
    const cols = Math.round((640 / (400 / HERO_ROWS)) / (2 / 3));
    this.hero.opened = false; this.hero.pending = false; this.hero.t0 = performance.now();
    this.worker.postMessage({ type: 'open', chan: 'hero', scene: id, cols, rows: HERO_ROWS, seed: 11, settings: this.api.getSettings() });
  }

  private addGroup(name: string, items: { id: string; label: string }[]) {
    const sec = document.createElement('section');
    sec.className = 'group';
    const head = document.createElement('div'); head.className = 'ghead';
    const h = document.createElement('h3'); h.textContent = name;
    const link = document.createElement('button'); link.className = 'link'; link.textContent = `Show All (${items.length})`;
    head.append(h, link);
    const grid = document.createElement('div'); grid.className = 'grid collapsed';
    link.onclick = () => { const open = grid.classList.toggle('collapsed') === false; link.textContent = open ? 'Show Fewer' : `Show All (${items.length})`; };
    for (const it of items) grid.append(this.addTile(it.id, it.label));
    sec.append(head, grid);
    this.groupsBox.append(sec);
    this.groups.push({ grid, link, n: items.length });
  }

  /** Hide “Show All” when everything already fits in one row. */
  private refreshLinks() {
    for (const g of this.groups) {
      const cols = getComputedStyle(g.grid).gridTemplateColumns.split(' ').length;
      g.link.style.visibility = g.n > cols || !g.grid.classList.contains('collapsed') ? 'visible' : 'hidden';
    }
  }

  private addTile(id: string, label: string): HTMLElement {
    const el = document.createElement('article');
    el.className = 'tile';
    el.dataset.id = id;
    const frame = document.createElement('div'); frame.className = 'frame';
    const canvas = document.createElement('canvas');
    canvas.width = TILE_W; canvas.height = TILE_H;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `${label} preview`);
    const badge = document.createElement('span'); badge.className = 'badge'; badge.textContent = '▶'; badge.setAttribute('aria-hidden', 'true');
    const off = document.createElement('span'); off.className = 'off'; off.textContent = 'Not in rotation';
    frame.append(canvas, badge, off);
    const name = document.createElement('div'); name.className = 'label'; name.textContent = label;
    el.append(frame, name);
    el.tabIndex = 0;
    el.onclick = () => this.select(id);
    el.ondblclick = () => this.openViewer(id);
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.select(id); } };
    el.onmouseenter = () => (tile.hover = true);
    el.onmouseleave = () => (tile.hover = false);
    const tile: Tile = { requested: false, leftAt: 0, id, el, canvas, ctx: canvas.getContext('2d')!, visible: false, hover: false, opened: false, pending: false, last: 0, t0: performance.now(), seed: 1 + SCENE_LIST.findIndex((x) => x.id === id), frames: 0 };
    tile.ctx.fillStyle = '#000'; tile.ctx.fillRect(0, 0, TILE_W, TILE_H);
    this.tiles.set(id, tile);
    this.io.observe(el);
    el.classList.toggle('excluded', !bool(this.api.getSettings(), `scene.${id}.enabled`));
    return el;
  }

  /** Scenes are created in the worker only when a tile first comes into view, and dropped again after it has been out of view a while (50+ scenes would otherwise all live in memory). */
  private ensureOpen(t: Tile) {
    if (t.requested) return;
    t.requested = true; t.opened = false; t.frames = 0;
    const cols = Math.round((TILE_W / (TILE_H / TILE_ROWS)) / (2 / 3));
    this.worker.postMessage({ type: 'open', chan: `t:${t.id}`, scene: t.id, cols, rows: TILE_ROWS, seed: t.seed, settings: this.api.getSettings() });
  }

  private singleScene() {
    const settings = this.api.getSettings();
    if (settings['scene.mode'] !== 'single') return;
    const id = settings['scene.single'];
    if (id === DRAGON_CYCLE) return 'dragon';
    if (typeof id === 'string' && this.tiles.has(id)) return id;
  }

  /** Reflect settings changes (toggles, fx) into the tiles. */
  syncSettings() {
    const s = this.api.getSettings();
    const next = this.singleScene();
    if (next && this.single !== next && next !== this.selected) this.select(next);
    this.single = next;
    for (const [id, t] of this.tiles) t.el.classList.toggle('excluded', !bool(s, `scene.${id}.enabled`));
    this.hero.toggle.checked = bool(s, `scene.${this.selected}.enabled`);
    this.setLive(bool(s, 'previewLive'));
  }

  setLive(on: boolean) { this.live = on; this.kick(); }

  private kick() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((n) => this.loop(n));
  }

  private loop(now: number) {
    this.raf = requestAnimationFrame((n) => this.loop(n));
    if (document.hidden) return;
    for (const t of this.tiles.values()) if (t.requested && !t.visible && t.leftAt && now - t.leftAt > 15000 && !t.pending) { this.worker.postMessage({ type: 'close', chan: `t:${t.id}` }); t.requested = false; t.opened = false; t.leftAt = 0; }
    const interval = (hover: boolean) => (hover ? 1000 / 30 : 1000 / 10);
    let busy = 0;
    for (const t of this.tiles.values()) { if (t.pending) busy++; }
    for (const t of this.tiles.values()) {
      if (!t.visible || !t.opened || t.pending || this.viewer) continue;
      const still = !this.live && t.frames > 0 && !t.hover;
      if (still) continue;
      if (busy >= 3) break; // never queue more than three tiles at once: the worker stays responsive
      if (now - t.last < interval(t.hover)) continue;
      t.pending = true; busy++; t.last = now;
      this.worker.postMessage({ type: 'frame', chan: `t:${t.id}`, t: (!this.live && t.frames === 0 ? 9 : (now - t.t0) / 1000) });
    }
    const h = this.hero;
    if (!this.viewer && h.opened && !h.pending && now - h.last >= 1000 / 24 && (this.live || h.last === 0)) {
      h.pending = true; h.last = now;
      this.worker.postMessage({ type: 'frame', chan: 'hero', t: this.live ? (now - h.t0) / 1000 : 9 });
    }
    const v = this.viewer;
    if (v && v.opened && !v.pending && now - v.last >= 1000 / 30) {
      v.pending = true; v.last = now;
      this.worker.postMessage({ type: 'frame', chan: 'viewer', t: (now - v.t0) / 1000 });
    }
  }

  private onFrame(m: { type: string; chan: string; cols: number; rows: number; glyph: Uint8Array; ink: Uint8Array; wash?: Uint8Array; paint: import('../../scenes/scene.js').PaintStyle; message?: string }) {
    if (m.type === 'opened') {
      if (m.chan === 'hero') this.hero.opened = true;
      else if (m.chan === 'viewer' && this.viewer) this.viewer.opened = true;
      else { const t = this.tiles.get(m.chan.slice(2)); if (t) t.opened = true; }
      return;
    }
    if (m.type === 'error') { console.error('preview', m.chan, m.message); const t = this.tiles.get(m.chan.slice(2)); if (t) t.pending = false; if (m.chan === 'hero') this.hero.pending = false; return; }
    if (m.type !== 'frame') return;
    if (m.chan === 'hero') {
      this.hero.pending = false;
      this.hero.painter.setGrid(m.cols, m.rows, m.glyph, m.ink, m.wash);
      const hh = 400 / HERO_ROWS;
      this.hero.painter.paint({ w: 640, h: 400, cellW: hh * (2 / 3), cellH: hh, phaseX: 0, phaseY: 0, fade: 0.95, style: m.paint, glow: 1, bg: [0, 0, 0], shiftX: 0, shiftY: 0 });
      return;
    }
    if (m.chan === 'viewer') {
      const v = this.viewer;
      if (!v) return;
      v.pending = false;
      v.painter.setGrid(m.cols, m.rows, m.glyph, m.ink, m.wash);
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(v.canvas.clientWidth * dpr), h = Math.round(v.canvas.clientHeight * dpr);
      const cellH = h / VIEW_ROWS;
      v.painter.paint({ w, h, cellW: cellH * (2 / 3), cellH, phaseX: 0, phaseY: 0, fade: 0.9, style: m.paint, glow: 1, bg: [0, 0, 0], shiftX: 0, shiftY: 0 });
      return;
    }
    const t = this.tiles.get(m.chan.slice(2));
    if (!t) return;
    t.pending = false;
    t.frames++;
    this.painter.setGrid(m.cols, m.rows, m.glyph, m.ink, m.wash);
    const cellH = TILE_H / TILE_ROWS;
    this.painter.paint({ w: TILE_W, h: TILE_H, cellW: cellH * (2 / 3), cellH, phaseX: 0, phaseY: 0, fade: 0.9, style: m.paint, glow: 1, bg: [0, 0, 0], shiftX: 0, shiftY: 0 });
    t.ctx.drawImage(this.shared, 0, 0);
  }

  // ---- viewer: one scene edge to edge, left/right to move between scenes
  openViewer(id: string) {
    this.closeViewer();
    const overlay = document.createElement('div');
    overlay.className = 'viewer';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const canvas = document.createElement('canvas');
    const bar = document.createElement('div');
    bar.className = 'bar';
    const label = document.createElement('div');
    const mk = (text: string, cls: string, fn: () => void) => { const b = document.createElement('button'); b.textContent = text; b.className = cls; b.onclick = fn; return b; };
    const prev = mk('‹', 'nav prev', () => this.step(-1));
    const next = mk('›', 'nav next', () => this.step(1));
    prev.setAttribute('aria-label', 'Previous scene'); next.setAttribute('aria-label', 'Next scene');
    const show = mk('Show on screen', 'primary', () => this.api.showOnScreen(this.viewer!.id));
    const close = mk('Close', '', () => this.closeViewer());
    bar.append(label, show, close);
    overlay.append(canvas, prev, next, bar);
    document.body.append(overlay);
    const painter = new GridPainter(canvas);
    const dpr = window.devicePixelRatio || 1;
    const cellH = (canvas.clientHeight * dpr) / VIEW_ROWS;
    painter.buildAtlas(cellH * (2 / 3), cellH, []);
    this.viewer = { id, canvas, painter, overlay, pending: false, t0: performance.now(), opened: false, last: 0, w: 0, h: 0 };
    this.openChannel(label);
    close.focus();
  }

  private openChannel(label?: HTMLElement) {
    const v = this.viewer!;
    const sc = SCENE_LIST.find((x) => x.id === v.id)!;
    const el = label ?? (v.overlay.querySelector('.bar > div') as HTMLElement);
    el.textContent = '';
    const b = document.createElement('b'); b.textContent = sc.label;
    const s = document.createElement('small'); s.textContent = sc.group;
    el.append(b, s);
    const aspect = v.canvas.clientWidth / Math.max(1, v.canvas.clientHeight);
    const cols = Math.round(VIEW_ROWS * aspect * 1.5); // cell 2:3
    v.opened = false; v.pending = false; v.t0 = performance.now();
    this.worker.postMessage({ type: 'open', chan: 'viewer', scene: v.id, cols, rows: VIEW_ROWS, seed: 7, settings: this.api.getSettings() });
  }

  private step(d: number) {
    const v = this.viewer;
    if (!v) return;
    const i = SCENE_LIST.findIndex((x) => x.id === v.id);
    v.id = SCENE_LIST[(i + d + SCENE_LIST.length) % SCENE_LIST.length].id;
    this.openChannel();
  }

  closeViewer() {
    const v = this.viewer;
    if (!v) return;
    if (v.id !== this.selected) this.select(v.id);
    this.worker.postMessage({ type: 'close', chan: 'viewer' });
    v.overlay.remove();
    this.viewer = null;
  }

  private onKey(e: KeyboardEvent) {
    if (!this.viewer) return;
    if (e.key === 'Escape') this.closeViewer();
    else if (e.key === 'ArrowRight') this.step(1);
    else if (e.key === 'ArrowLeft') this.step(-1);
  }
}
