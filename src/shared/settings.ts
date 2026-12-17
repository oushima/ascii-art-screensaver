import { FLYING_DRAGONS, DRAGON_CYCLE } from './dragons.js';
import { NATURE } from './nature.js';
import { ZODIAC } from './zodiac.js';
import { MEDIA_SCENE } from './media.js';

// Single source of truth for every setting: defaults, validation, persistence and the settings UI
// are all generated from this table. Nothing in the app decides behaviour on its own.

export type Group = 'general' | 'scenes' | 'display' | 'agents' | 'power';

interface Base {
  key: string;
  group: Group;
  label: string;
  help?: string;
  /** Hide this control unless another setting has the given value. */
  when?: { key: string; equals: unknown };
}
export interface BoolDef extends Base { type: 'boolean'; default: boolean }
export interface NumDef extends Base { type: 'number'; default: number; min: number; max: number; step: number; unit?: string }
export interface EnumDef extends Base { type: 'enum'; default: string; options: { value: string; label: string }[] }
export interface ColorDef extends Base { type: 'color'; default: string }
export interface ListDef extends Base { type: 'list'; default: string[]; placeholder?: string }
export interface KeyDef extends Base { type: 'accelerator'; default: string }
export type Def = BoolDef | NumDef | EnumDef | ColorDef | ListDef | KeyDef;

const b = (key: string, group: Group, label: string, def: boolean, help?: string, when?: Base['when']): BoolDef => ({ key, group, label, type: 'boolean', default: def, help, when });
const n = (key: string, group: Group, label: string, def: number, min: number, max: number, step: number, unit?: string, help?: string, when?: Base['when']): NumDef => ({ key, group, label, type: 'number', default: def, min, max, step, unit, help, when });
const e = (key: string, group: Group, label: string, def: string, options: [string, string][], help?: string, when?: Base['when']): EnumDef => ({ key, group, label, type: 'enum', default: def, options: options.map(([value, label]) => ({ value, label })), help, when });

/** Clock faces for the optional large clock. `css` is a font-family stack; `outline` strokes instead of filling. */
export const CLOCK_STYLES: { id: string; label: string; css: string; outline?: boolean }[] = [
  { id: 'standard', label: 'Standard', css: '-apple-system, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif' },
  { id: 'rounded', label: 'Rounded', css: 'ui-rounded, "SF Pro Rounded", "Nunito", "Segoe UI", system-ui, sans-serif' },
  { id: 'serif', label: 'Serif', css: '"New York", "Iowan Old Style", Georgia, "Times New Roman", serif' },
  { id: 'mono', label: 'Mono', css: 'ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace' },
  { id: 'condensed', label: 'Condensed', css: '"Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", sans-serif' },
  { id: 'outline', label: 'Outline', css: '-apple-system, "SF Pro Display", "Segoe UI", system-ui, sans-serif', outline: true },
];

export const SCENE_LIST: { id: string; label: string; group: string }[] = [
  ...NATURE,
  { id: 'butterflies', label: 'Butterflies', group: 'Gardens and seasons' },
  { id: 'goldfish', label: 'Goldfish', group: 'Gardens and seasons' },
  { id: 'clover', label: 'Four-leaf clover', group: 'Gardens and seasons' },
  { id: 'rose', label: 'Rose', group: 'Gardens and seasons' },
  { id: 'snowman', label: 'Snowman in the snow', group: 'Gardens and seasons' },
  { id: 'black-hole', label: 'Black hole', group: 'Sky and night' },
  { id: 'diamond', label: 'Diamond', group: 'Treasures and hearts' },
  { id: 'money-rain', label: 'Money rain', group: 'Treasures and hearts' },
  { id: 'heartbeat', label: 'Heartbeat', group: 'Treasures and hearts' },
  ...ZODIAC.map(({ id, label, animal }) => ({ id, label, group: `Chinese zodiac · ${animal}` })),
  { id: 'china-forbidden-city', label: 'Forbidden City', group: 'Imperial China' },
  { id: 'china-temple-of-heaven', label: 'Temple of Heaven', group: 'Imperial China' },
  { id: 'china-summer-palace', label: 'Summer Palace', group: 'Imperial China' },
  { id: 'china-tiananmen-square', label: 'Tiananmen Square', group: 'Imperial China' },
  { id: 'china-great-wall', label: 'Great Wall', group: 'Imperial China' },
  { id: 'china-xian-city-wall', label: 'Xi\'an City Wall', group: 'Imperial China' },
  { id: 'china-terracotta-army', label: 'Terracotta Army', group: 'Imperial China' },
  { id: 'china-pingyao', label: 'Pingyao Ancient City', group: 'Imperial China' },
  { id: 'china-potala-palace', label: 'Potala Palace', group: 'Imperial China' },
  { id: 'china-mount-tai', label: 'Mount Tai', group: 'Sacred mountains and temples' },
  { id: 'china-mount-hua', label: 'Mount Hua', group: 'Sacred mountains and temples' },
  { id: 'china-mount-emei', label: 'Mount Emei', group: 'Sacred mountains and temples' },
  { id: 'china-huangshan', label: 'Huangshan', group: 'Sacred mountains and temples' },
  { id: 'china-shaolin-temple', label: 'Shaolin Temple', group: 'Sacred mountains and temples' },
  { id: 'china-leshan-buddha', label: 'Leshan Giant Buddha', group: 'Sacred mountains and temples' },
  { id: 'china-tian-tan-buddha', label: 'Tian Tan Buddha', group: 'Sacred mountains and temples' },
  { id: 'china-mogao-caves', label: 'Mogao Caves', group: 'Caves and the Silk Road' },
  { id: 'china-longmen-grottoes', label: 'Longmen Grottoes', group: 'Caves and the Silk Road' },
  { id: 'china-yungang-grottoes', label: 'Yungang Grottoes', group: 'Caves and the Silk Road' },
  { id: 'china-crescent-lake', label: 'Crescent Lake and Mingsha Dunes', group: 'Caves and the Silk Road' },
  { id: 'china-zhangye-danxia', label: 'Zhangye Danxia', group: 'Caves and the Silk Road' },
  { id: 'china-zhangjiajie', label: 'Zhangjiajie', group: 'Mountains, gorges and karst' },
  { id: 'china-tianmen-mountain', label: 'Tianmen Mountain', group: 'Mountains, gorges and karst' },
  { id: 'china-li-river', label: 'Li River', group: 'Mountains, gorges and karst' },
  { id: 'china-three-gorges', label: 'Three Gorges', group: 'Mountains, gorges and karst' },
  { id: 'china-tiger-leaping-gorge', label: 'Tiger Leaping Gorge', group: 'Mountains, gorges and karst' },
  { id: 'china-shilin', label: 'Shilin Stone Forest', group: 'Mountains, gorges and karst' },
  { id: 'china-jiuzhaigou', label: 'Jiuzhaigou', group: 'Mountains, gorges and karst' },
  { id: 'china-huanglong', label: 'Huanglong', group: 'Mountains, gorges and karst' },
  { id: 'china-longji-terraces', label: 'Longji Rice Terraces', group: 'Terraces and villages' },
  { id: 'china-yuanyang-terraces', label: 'Yuanyang Terraces', group: 'Terraces and villages' },
  { id: 'china-fujian-tulou', label: 'Fujian Tulou', group: 'Terraces and villages' },
  { id: 'china-hongcun', label: 'Hongcun', group: 'Terraces and villages' },
  { id: 'china-lijiang', label: 'Lijiang Old Town', group: 'Terraces and villages' },
  { id: 'china-fenghuang', label: 'Fenghuang', group: 'Terraces and villages' },
  { id: 'china-wuzhen', label: 'Wuzhen', group: 'Terraces and villages' },
  { id: 'china-west-lake', label: 'West Lake', group: 'Gardens and lakes' },
  { id: 'china-suzhou-gardens', label: 'Suzhou Gardens', group: 'Gardens and lakes' },
  { id: 'china-yu-garden', label: 'Yu Garden', group: 'Gardens and lakes' },
  { id: 'china-giant-panda-base', label: 'Giant Panda Base', group: 'Gardens and lakes' },
  { id: 'china-the-bund', label: 'The Bund', group: 'Cities at night' },
  { id: 'china-lujiazui', label: 'Lujiazui', group: 'Cities at night' },
  { id: 'china-victoria-harbour', label: 'Victoria Harbour', group: 'Cities at night' },
  { id: 'china-victoria-peak', label: 'Victoria Peak', group: 'Cities at night' },
  { id: 'china-canton-tower', label: 'Canton Tower', group: 'Cities at night' },
  { id: 'china-hongyadong', label: 'Hongyadong', group: 'Cities at night' },
  { id: 'china-macau-st-pauls', label: 'St Paul\'s, Macau', group: 'Cities at night' },
  { id: 'china-shanghai-disneyland', label: 'Shanghai Disneyland', group: 'Cities at night' },
  { id: 'china-gulangyu', label: 'Gulangyu', group: 'Cities at night' },
  { id: 'china-yalong-bay', label: 'Yalong Bay', group: 'Cities at night' },
];

export const DEFS: Def[] = [
  // General
  b('enabled', 'general', 'Screensaver enabled', true, 'Turns the idle timer on or off.'),
  n('idleMinutes', 'scenes', 'Start screen saver', 5, 1, 120, 1, 'min', 'After this long without keyboard or mouse input. Never turns the idle timer off.'),
  b('launchAtLogin', 'general', 'Start when I sign in', true, 'Runs quietly in the menu bar or tray and waits for the idle timer.'),
  b('showTrayIcon', 'general', 'Show menu bar / tray icon', true),
  n('wakeGraceSeconds', 'general', 'Ignore input for the first', 2, 0, 10, 0.5, 's', 'Stops a bump of the desk from dismissing it the moment it starts.'),
  e('lockOnWake', 'general', 'Require my password afterwards', 'never', [['never', 'Never (leave it to the system)'], ['immediately', 'Lock the screen when the saver starts'], ['after', 'Lock after the saver has run a while']], 'Uses the system screen lock.'),
  n('lockAfterMinutes', 'general', 'Lock after the saver has run for', 5, 1, 120, 1, 'min', undefined, { key: 'lockOnWake', equals: 'after' }),

  // Scenes
  e('scene.mode', 'scenes', 'Order', 'shuffle', [['shuffle', 'Shuffle'], ['sequence', 'One after another'], ['single', 'Only one scene']], 'Which scene comes next.'),
  e('scene.single', 'scenes', 'The scene', 'clownfish', [...SCENE_LIST.map((x): [string, string] => [x.id, x.label]), [DRAGON_CYCLE, 'All four flying dragons in turn'], [MEDIA_SCENE, 'Imported file']], undefined, { key: 'scene.mode', equals: 'single' }),
  b('media.sound', 'scenes', 'Play sound', false),
  e('media.colors', 'scenes', 'Colors', 'source', [['source', 'Source colors'], ['custom', 'Custom gradient'], ['animated', 'Animated gradient']]),
  { key: 'media.colorA', group: 'scenes', label: 'First color', type: 'color', default: '#22c7ff' },
  { key: 'media.colorB', group: 'scenes', label: 'Second color', type: 'color', default: '#f07cff' },
  n('scene.minutes', 'scenes', 'Change scene every', 10, 1, 240, 1, 'min', 'Also limits how long any one picture stays on screen.', undefined),
  n('scene.fadeSeconds', 'scenes', 'Fade between scenes', 3, 0, 10, 0.5, 's', 'Through black.'),
  ...SCENE_LIST.map((x) => b(`scene.${x.id}.enabled`, 'scenes', x.label, true, undefined, { key: 'scene.mode', equals: 'shuffle' })),
  n('timeScale', 'scenes', 'Animation speed', 100, 25, 200, 5, '%'),
  n('loopBlend', 'scenes', 'Smooth the loop restart', 2, 0, 6, 0.5, 's', 'Blend the ends of non-looping animations. Set this to 0 to turn it off.'),
  b('previewLive', 'scenes', 'Animate the previews in this window', true, 'Previews only run while they are on screen. Turn off to show still frames.'),
  b('fx.touch', 'scenes', 'Clownfish: glowing anemone arms', true, 'The tentacles light up where the fish brushes them.'),
  b('fx.plankton', 'scenes', 'Clownfish: glowing plankton', true),
  b('fx.shafts', 'scenes', 'Clownfish: shafts of light', true),
  b('fx.glint', 'scenes', 'Clownfish: glint on the flank', true),
  b('fx.orbit', 'scenes', 'Clownfish: camera swing', true),
  b('fx.prey', 'scenes', 'Clownfish: drifting food', true),

  b('dragon.clouds', 'scenes', 'Clouds', true),
  b('dragon.stars', 'scenes', 'Drifting leaves, sparks, rain and stars', true),

  // Display
  e('span', 'display', 'Several displays', 'continuous', [['continuous', 'One picture across all displays'], ['independent', 'Each display on its own'], ['primary', 'Main display only']], 'With one picture, the scene flows across the gaps between displays as if they were one wide window.'),
  n('detailRows', 'display', 'Detail', 96, 40, 200, 4, 'rows of letters', 'How many rows of letters fit the screen height. Higher is finer and uses more power.'),
  n('maxBrightness', 'display', 'Brightness ceiling', 85, 10, 100, 1, '%', 'Lower is gentler on OLED panels.'),
  n('glow', 'display', 'Glow', 100, 0, 200, 5, '%', 'The soft halo around bright letters.'),
  n('wash', 'display', 'Background light', 100, 0, 200, 5, '%', 'The soft coloured light behind the letters in scenes that have it.'),
  n('fps', 'display', 'Frame rate', 30, 10, 60, 5, 'fps', 'Lower saves energy. 30 is smooth for this animation.'),
  { key: 'fontFamily', group: 'display', label: 'Font', type: 'list', default: [], placeholder: 'font name (empty = system monospace)', help: 'Optional. The first available name is used. Menlo, Consolas, DejaVu Sans Mono and Courier New are tried otherwise.' },
  b('hideCursor', 'display', 'Hide the cursor', true),
  n('cellDrift', 'display', 'Drift the picture by whole letters', 4, 0, 8, 1, 'letters', 'The whole picture glides a few letters left, right, up and down over minutes, so no letter stays lit in one place. The strongest guard against burn-in. 0 turns it off.'),
  b('pixelShift', 'display', 'Slowly shift the whole picture', true, 'A drift of a few pixels over minutes, an extra guard against burn-in.'),
  n('pixelShiftSeconds', 'display', 'Shift cycle', 90, 10, 600, 10, 's', undefined, { key: 'pixelShift', equals: true }),
  b('clock', 'display', 'Show a large clock', false, 'Dim, and drifting slowly across the screen so no pixel stays lit.'),
  e('clockStyle', 'display', 'Clock style', 'standard', CLOCK_STYLES.map((c) => [c.id, c.label] as [string, string]), undefined, { key: 'clock', equals: true }),
  n('clockWeight', 'display', 'Weight', 300, 100, 900, 50, undefined, undefined, { key: 'clock', equals: true }),
  e('clockFormat', 'display', 'Clock format', 'system', [['system', 'System'], ['12', '12-hour'], ['24', '24-hour']], undefined, { key: 'clock', equals: true }),

  // Computer use / agents
  b('agents.transparent', 'agents', 'Stay out of the way of AI computer use', true, 'The saver is click-through, never takes focus, and (where the system allows) is left out of screenshots, so Claude and Codex keep working while it runs.'),
  b('agents.excludeFromCapture', 'agents', 'Leave the saver out of screenshots and screen recordings', true, 'Agents see the real desktop underneath. Windows and macOS only; Linux has no such switch.', { key: 'agents.transparent', equals: true }),
  b('agents.detect', 'agents', 'Detect active computer use', true, 'Looks for the helper processes and lock files listed below.'),
  e('agents.wakeWhileActive', 'agents', 'While an agent is working, wake on', 'input', [['input', 'Any input (an agent’s own clicks will end the saver)'], ['hotkey', 'The wake shortcut only']], 'An agent’s synthetic clicks and keystrokes look the same as yours to the system. “Shortcut only” keeps the saver up while an agent works but needs the shortcut to leave.'),
  { key: 'agents.wakeHotkey', group: 'agents', label: 'Wake shortcut', type: 'accelerator', default: 'CommandOrControl+Alt+Shift+W' },
  n('agents.quietSeconds', 'agents', 'Treat the agent as finished after', 10, 2, 120, 1, 's without activity'),
  b('agents.startWhileActive', 'agents', 'Start the saver even while an agent is working', true, 'If off, the idle timer waits until the agent is finished.'),
  { key: 'agents.processPatterns', group: 'agents', label: 'Process names that mean “an agent is working”', type: 'list', default: [], placeholder: 'process name', help: 'Only list processes that exist during a session. Installed helpers that always run would hold the saver in agent mode permanently.' },
  { key: 'agents.lockFiles', group: 'agents', label: 'Files whose presence means “an agent is working”', type: 'list', default: [], placeholder: '/path/to/lock' },

  // Power
  b('power.pauseOnBattery', 'power', 'Do not start on battery power', false),
  b('power.respectInhibitors', 'power', 'Do not start while video is playing or the system is kept awake', true, 'Read from the system’s power assertions. macOS only for now; Windows already keeps the display on for these.'),
  n('power.displayOffMinutes', 'power', 'Turn the display off after the saver has run for', 0, 0, 240, 5, 'min (0 = never)', 'Fully off is the best protection for an OLED panel.'),
];

export type Value = boolean | number | string | string[];
export type Settings = Record<string, Value>;

const byKey = new Map(DEFS.map((d) => [d.key, d]));
export const defOf = (key: string) => byKey.get(key);

export function defaults(): Settings {
  const s: Settings = {};
  for (const d of DEFS) s[d.key] = Array.isArray(d.default) ? [...d.default] : d.default;
  return s;
}

/** Coerce arbitrary stored data into a valid settings object. Unknown keys are dropped. */
export function sanitize(input: unknown): Settings {
  const out = defaults();
  if (typeof input !== 'object' || input === null) return out;
  const src = input as Record<string, unknown>;
  for (const d of DEFS) {
    const v = src[d.key];
    if (v === undefined) continue;
    switch (d.type) {
      case 'boolean': if (typeof v === 'boolean') out[d.key] = v; break;
      case 'number': if (typeof v === 'number' && Number.isFinite(v)) out[d.key] = Math.min(d.max, Math.max(d.min, v)); break;
      case 'enum': if (typeof v === 'string' && d.options.some((o) => o.value === v)) out[d.key] = v; break;
      case 'color': if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) out[d.key] = v.toLowerCase(); break;
      case 'accelerator': if (typeof v === 'string' && v.length > 0 && v.length < 80) out[d.key] = v; break;
      case 'list': if (Array.isArray(v) && v.every((x) => typeof x === 'string')) out[d.key] = v.slice(0, 50).map((x) => x.slice(0, 300)); break;
    }
  }
  for (const { id, baseId, native, flying } of ZODIAC) {
    if (native || flying) continue;
    const key = `scene.${id}.enabled`;
    if (src[key] === undefined && src[`scene.${baseId}.enabled`] === false) out[key] = false;
  }
  // Migrate the former colour selector once. A disabled dragon stays out of the rotation.
  const variant = src['dragon.variant'];
  const old = FLYING_DRAGONS.find(d => d.former === variant);
  if (old || variant === 'cycle' || src['scene.dragon.enabled'] === false) {
    if (out['scene.single'] === 'dragon' && (old || variant === 'cycle')) out['scene.single'] = old?.id ?? DRAGON_CYCLE;
    for (const { id } of FLYING_DRAGONS) {
      const key = `scene.${id}.enabled`;
      if (src[key] === undefined || (id === 'dragon' && old)) {
        out[key] = src['scene.dragon.enabled'] !== false && (!old || old.id === id);
      }
    }
  }
  return out;
}

export const num = (s: Settings, k: string) => s[k] as number;
export const bool = (s: Settings, k: string) => s[k] as boolean;
export const str = (s: Settings, k: string) => s[k] as string;
export const usesImportedMedia = (s: Settings) => str(s, 'scene.mode') === 'single' && str(s, 'scene.single') === MEDIA_SCENE;
