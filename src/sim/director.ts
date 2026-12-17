// Chooses which scene is on screen, runs its clock, and fades between scenes through black.
// Pure logic: no Electron, no DOM. The simulation process owns one Director for the whole canvas.
import { Grid, PaintStyle, SceneDef, SceneInstance, makeGrid, clearGrid } from '../scenes/scene.js';
import { loopPlan, mixInto } from './mix.js';
import { DRAGON_CYCLE, FLYING_DRAGONS } from '../shared/dragons.js';
import { Settings, bool, num, str } from '../shared/settings.js';

export interface FrameInfo {
  /** True when the scene is rendered by the worker pool: `grid` was not filled, use `t`. */
  heavy: boolean;
  /** Scene time in seconds. */
  t: number;
  /** When the loop restart is being dissolved: the time of the second frame and its weight. */
  t2: number;
  mix: number;
  /** Changes every time a scene is (re)created. */
  generation: number;
  paint: PaintStyle;
  /** 0..1 multiplier for the whole picture (scene fades). */
  fade: number;
  sceneId: string;
  /** The scene's own frame-rate cap, if it has one. */
  maxFps?: number;
}

export class Director {
  readonly grid: Grid;
  private grid2: Grid;
  private scene: SceneInstance | null = null;
  generation = 0;
  private current: SceneDef | null = null;
  private lastPaint: PaintStyle = { near: 0.6, far: 0.5, rays: 0.05, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
  get currentDef() { return this.current; }
  private sceneId = '';
  private sceneClock = 0; // seconds of scene time
  private sceneAge = 0; // real seconds since the scene was put on
  private order: SceneDef[] = [];
  private index = -1;
  private rng: () => number;
  private nextSwitchAt = 0;
  private switching = false;
  private pending: SceneDef | null = null;

  constructor(
    readonly cols: number,
    readonly rows: number,
    private seed: number,
    private settings: Settings,
    private defs: SceneDef[],
    rng: () => number,
  ) {
    this.grid = makeGrid(cols, rows);
    this.grid2 = makeGrid(cols, rows);
    this.rng = rng;
    this.rebuildOrder();
    this.put(this.pickNext());
  }

  setSettings(s: Settings) {
    const old = this.settings;
    this.settings = s;
    const flying = FLYING_DRAGONS.some(d => d.id === this.sceneId);
    const fxChanged = Object.keys(s).some(k => (k.startsWith('fx.') || (flying && k.startsWith('dragon.'))) && s[k] !== old[k]);
    const modeChanged = s['scene.mode'] !== old['scene.mode'] || s['scene.single'] !== old['scene.single'] || this.defs.some((d) => s[`scene.${d.id}.enabled`] !== old[`scene.${d.id}.enabled`]);
    this.rebuildOrder();
    if (modeChanged && !this.order.some((d) => d.id === this.sceneId)) this.put(this.pickNext());
    else if (fxChanged) this.put(this.defs.find((d) => d.id === this.sceneId)!);
  }

  /** Scenes allowed by the settings, in play order. */
  private rebuildOrder() {
    const s = this.settings;
    const mode = str(s, 'scene.mode');
    let list = this.defs.filter((d) => bool(s, `scene.${d.id}.enabled`));
    if (mode === 'single') {
      const selected = str(s, 'scene.single');
      list = selected === DRAGON_CYCLE
        ? FLYING_DRAGONS.flatMap(f => this.defs.filter(d => d.id === f.id))
        : this.defs.filter(d => d.id === selected);
    }
    if (list.length === 0) list = [this.defs[0]];
    this.order = list;
  }

  private pickNext(): SceneDef {
    const mode = str(this.settings, 'scene.mode');
    if (this.order.length === 1) return this.order[0];
    if (mode === 'sequence' || (mode === 'single' && this.settings['scene.single'] === DRAGON_CYCLE)) {
      this.index = (this.index + 1) % this.order.length;
      return this.order[this.index];
    }
    const others = this.order.filter((d) => d.id !== this.sceneId);
    return others[Math.floor(this.rng() * others.length)];
  }

  private put(def: SceneDef) {
    this.scene = def.heavy ? null : def.create({ cols: this.cols, rows: this.rows, seed: this.seed, settings: this.settings as never });
    this.current = def;
    this.generation++;
    this.sceneId = def.id;
    this.sceneClock = 0;
    this.sceneAge = 0;
    this.switching = false;
    this.pending = null;
    this.nextSwitchAt = num(this.settings, 'scene.minutes') * 60;
  }

  /** Advance by dt real seconds and render into `grid`. */
  frame(dt: number, renderLocal = true): FrameInfo {
    const s = this.settings;
    dt = Math.min(dt, 0.25);
    this.sceneClock += dt * (num(s, 'timeScale') / 100);
    this.sceneAge += dt;
    const fadeLen = Math.max(0.001, num(s, 'scene.fadeSeconds'));
    const hasChoice = this.order.length > 1 || (this.order.length === 1 && this.order[0].id !== this.sceneId);
    if (!this.switching && this.sceneAge >= this.nextSwitchAt && hasChoice) {
      this.switching = true;
      this.pending = this.pickNext();
      this.nextSwitchAt = this.sceneAge + fadeLen; // fade-out ends here
    }
    let fade = Math.min(1, this.sceneAge / fadeLen); // fade in at the start of a scene
    if (this.switching) {
      const left = this.nextSwitchAt - this.sceneAge;
      fade = Math.min(fade, Math.max(0, left / fadeLen));
      if (left <= 0 && this.pending) this.put(this.pending);
    }
    const ease = fade * fade * (3 - 2 * fade);
    let t = this.sceneClock, t2 = 0, mix = 0;
    const cur = this.current;
    const L = this.scene?.loopSeconds ?? cur?.loop ?? 0;
    if (cur?.seam && L > 0 && num(s, 'loopBlend') > 0) ({ t, t2, w: mix } = loopPlan(this.sceneClock, L, num(s, 'loopBlend')));
    if (this.scene && renderLocal) {
      clearGrid(this.grid);
      this.scene.render(t, this.grid);
      if (mix > 0) {
        clearGrid(this.grid2);
        this.scene.render(t2, this.grid2);
        mixInto(this.grid, this.grid, this.grid2, mix); // in place: reads a cell then writes it
      }
      this.lastPaint = this.scene.paint;
    }
    return { paint: this.scene?.paint ?? this.lastPaint, fade: ease, sceneId: this.sceneId, maxFps: this.scene?.maxFps, heavy: this.current?.heavy === true, t, t2, mix, generation: this.generation };
  }
}
