import { DEFS, Def, Group, Settings, Value, defOf, sanitize, CLOCK_STYLES, usesImportedMedia } from '../../shared/settings.js';
import { MEDIA_SCENE, type MediaInfo } from '../../shared/media.js';
import { dropdown } from './dropdown.js';
import { Gallery } from './gallery.js';


const api = window.screensaver;
document.documentElement.classList.add(api.platform === 'darwin' ? 'mac' : api.platform === 'win32' ? 'win' : 'linux');

const GROUPS: { id: Group; label: string; intro?: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'scenes', label: 'Scenes', intro: undefined },
  { id: 'display', label: 'Display' },
  { id: 'agents', label: 'Computer use', intro: 'How the screensaver behaves while Claude, Codex or another agent is operating this computer. The defaults let agents keep working normally.' },
  { id: 'power', label: 'Power' },
];

let settings: Settings;
let gallery: Gallery | null = null;
let mediaInfo: MediaInfo | undefined;
let mediaBusy = false;
let current: Group = (localStorage.getItem('group') as Group) || 'general';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const fmt = (d: Def, v: Value) => (d.type === 'number' ? `${Number.isInteger(d.step) ? v : (v as number).toFixed(2).replace(/0$/, '')}${d.unit ? ' ' + d.unit : ''}` : '');

const mediaCard = document.createElement('section');
mediaCard.className = 'card media-card';
mediaCard.innerHTML = `
  <div class="row media-summary">
    <div class="l"><b>Import as ASCII</b><small>Use a local video, GIF, or an image such as a JPEG, PNG or WebP.</small></div>
    <div class="ctl"><button id="media-import">Choose file</button><button id="media-cancel" hidden>Cancel</button></div>
  </div>
  <div class="row media-details" hidden>
    <div class="l"><b id="media-name"></b><small id="media-duration"></small></div>
    <div class="ctl">
      <button id="media-preview">Preview ASCII</button>
      <button id="media-use">Use as screensaver</button>
      <button id="media-remove">Remove</button>
    </div>
  </div>
  <div class="row media-audio" hidden>
    <label class="l" for="media-sound">Play sound</label>
    <div class="ctl"><input id="media-sound" class="switch" type="checkbox" role="switch" /></div>
  </div>
  <div class="row media-colors" hidden>
    <label class="l" for="media-colors">Colors</label>
    <div class="ctl" id="media-color-picker"></div>
  </div>
  <div class="row media-palette" hidden>
    <div class="l">Gradient</div>
    <div class="ctl">
      <label for="media-color-a">First color</label><input id="media-color-a" type="color" />
      <label for="media-color-b">Second color</label><input id="media-color-b" type="color" />
    </div>
  </div>
  <p class="media-status" role="status" aria-live="polite"></p>`;

const mediaEl = <T extends HTMLElement>(selector: string) => mediaCard.querySelector<T>(selector)!;
const chooseButton = mediaEl<HTMLButtonElement>('#media-import');
const cancelButton = mediaEl<HTMLButtonElement>('#media-cancel');
const useButton = mediaEl<HTMLButtonElement>('#media-use');
const previewButton = mediaEl<HTMLButtonElement>('#media-preview');
const removeButton = mediaEl<HTMLButtonElement>('#media-remove');
const soundSwitch = mediaEl<HTMLInputElement>('#media-sound');
const colorPicker = mediaEl<HTMLElement>('#media-color-picker');
const firstColor = mediaEl<HTMLInputElement>('#media-color-a');
const secondColor = mediaEl<HTMLInputElement>('#media-color-b');
const mediaStatus = mediaEl<HTMLParagraphElement>('.media-status');
const colorsDef = defOf('media.colors');

function syncMediaCard() {
  const inUse = !!mediaInfo && usesImportedMedia(settings);
  mediaEl<HTMLElement>('.media-details').hidden = !mediaInfo;
  mediaEl<HTMLElement>('.media-audio').hidden = !mediaInfo?.hasAudio;
  mediaEl<HTMLElement>('.media-colors').hidden = !mediaInfo;
  mediaEl<HTMLElement>('.media-palette').hidden = !mediaInfo || settings['media.colors'] === 'source';
  mediaEl('#media-name').textContent = mediaInfo?.name ?? '';
  const seconds = Math.max(1, Math.round(mediaInfo?.seconds ?? 0));
  const duration = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  mediaEl('#media-duration').textContent = mediaInfo?.animated ? `${duration} · Loops` : 'Still image';
  chooseButton.textContent = mediaInfo ? 'Replace file' : 'Choose file';
  useButton.textContent = inUse ? 'In use' : 'Use as screensaver';
  chooseButton.disabled = previewButton.disabled = removeButton.disabled = mediaBusy;
  useButton.disabled = mediaBusy || inUse;
  soundSwitch.checked = settings['media.sound'] === true;
  colorPicker.replaceChildren();
  if (mediaInfo && colorsDef?.type === 'enum') {
    dropdown(colorPicker, 'media-colors', colorsDef.label, colorsDef.options, String(settings['media.colors']),
      value => void api.setSettings({ 'media.colors': value }));
  }
  firstColor.value = String(settings['media.colorA']);
  secondColor.value = String(settings['media.colorB']);
}

chooseButton.onclick = async () => {
  mediaBusy = true;
  cancelButton.hidden = false;
  cancelButton.disabled = false;
  mediaStatus.textContent = 'Converting file';
  syncMediaCard();
  try {
    const result = await api.importMedia();
    if (result.status === 'imported') {
      mediaInfo = result.media;
      mediaStatus.textContent = 'ASCII file ready to preview.';
    } else {
      mediaStatus.textContent = result.status === 'error' ? result.message : '';
    }
  } catch {
    mediaStatus.textContent = 'The import could not be completed.';
  } finally {
    mediaBusy = false;
    cancelButton.hidden = true;
    render();
    if (current === 'scenes') chooseButton.focus();
  }
};
cancelButton.onclick = () => {
  cancelButton.disabled = true;
  void api.cancelMediaImport();
};
previewButton.onclick = () => { void api.preview(MEDIA_SCENE); };
useButton.onclick = () => { void api.setSettings({ 'scene.mode': 'single', 'scene.single': MEDIA_SCENE }); };
function saveMediaSetting(control: HTMLElement, key: string, value: Value) {
  void api.setSettings({ [key]: value }).then((next) => {
    settings = next;
    if (current === 'scenes') control.focus();
  });
}
soundSwitch.onchange = () => saveMediaSetting(soundSwitch, 'media.sound', soundSwitch.checked);
firstColor.onchange = () => saveMediaSetting(firstColor, 'media.colorA', firstColor.value);
secondColor.onchange = () => saveMediaSetting(secondColor, 'media.colorB', secondColor.value);
removeButton.onclick = async () => {
  mediaBusy = true;
  syncMediaCard();
  try {
    if (await api.removeMedia()) {
      mediaInfo = undefined;
      mediaStatus.textContent = 'Imported file removed.';
    } else {
      mediaStatus.textContent = 'The imported file could not be removed.';
    }
  } catch {
    mediaStatus.textContent = 'The imported file could not be removed.';
  } finally {
    mediaBusy = false;
    render();
    if (!mediaInfo && current === 'scenes') chooseButton.focus();
  }
};

function control(d: Def): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'ctl';
  const v = settings[d.key];
  const commit = (val: Value) => { void api.setSettings({ [d.key]: val }).then((s) => { settings = s; refreshVisibility(); }); };
  // "Start after": a popup with presets and Never, like the system's own screen saver sheet.
  if (d.key === 'idleMinutes') {
    const presets = [1, 2, 3, 5, 10, 15, 20, 30, 60, 90, 120];
    const cur = v as number;
    const list = presets.includes(cur) ? presets : [...presets, cur].sort((a, b) => a - b);
    const label = (m: number) => (m < 60 ? `After ${m} minute${m === 1 ? '' : 's'}` : m % 60 === 0 ? `After ${m / 60} hour${m === 60 ? '' : 's'}` : `After ${Math.floor(m / 60)} hour${m >= 120 ? 's' : ''}, ${m % 60} minutes`);
    const choices = list.map(m => ({ value: String(m), label: label(m) }));
    choices.push({ value: 'never', label: 'Never' });
    dropdown(wrap, 'c_idleMinutes', d.label, choices, settings['enabled'] === false ? 'never' : String(cur),
      value => void api.setSettings(value === 'never' ? { enabled: false } : { enabled: true, idleMinutes: Number(value) }));
    return wrap;
  }
  // Order: radio buttons.
  if (d.type === 'enum' && d.key === 'scene.mode') {
    const group = document.createElement('div'); group.className = 'radios'; group.setAttribute('role', 'radiogroup');
    for (const o of d.options) {
      const lab = document.createElement('label'); lab.className = 'radio';
      const r = document.createElement('input'); r.type = 'radio'; r.name = d.key; r.value = o.value; r.checked = v === o.value;
      r.onchange = () => { if (r.checked) commit(o.value); };
      lab.append(r, document.createTextNode(o.label)); group.append(lab);
    }
    wrap.append(group);
    return wrap;
  }
  // Clock face: tiles showing "12" in each style.
  if (d.type === 'enum' && d.key === 'clockStyle') {
    const group = document.createElement('div'); group.className = 'faces'; group.setAttribute('role', 'radiogroup');
    for (const c of CLOCK_STYLES) {
      const b = document.createElement('button');
      b.className = 'face'; b.textContent = '12'; b.title = c.label; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(v === c.id)); b.setAttribute('aria-label', c.label);
      b.style.fontFamily = c.css; b.style.fontWeight = String(settings['clockWeight'] ?? 300);
      if (c.outline) { b.style.color = 'transparent'; b.style.webkitTextStroke = '1.2px var(--text)'; }
      b.onclick = () => { commit(c.id); for (const o of group.children) o.setAttribute('aria-checked', String(o === b)); };
      group.append(b);
    }
    wrap.append(group);
    return wrap;
  }
  switch (d.type) {
    case 'boolean': {
      const i = document.createElement('input'); i.type = 'checkbox'; i.className = 'switch'; i.checked = v as boolean; i.setAttribute('role', 'switch');
      i.onchange = () => commit(i.checked); wrap.append(i); break;
    }
    case 'number': {
      const i = document.createElement('input'); i.type = 'range'; i.min = String(d.min); i.max = String(d.max); i.step = String(d.step); i.value = String(v);
      const out = document.createElement('span'); out.className = 'val'; out.textContent = fmt(d, v);
      i.oninput = () => { out.textContent = fmt(d, Number(i.value)); };
      i.onchange = () => commit(Number(i.value)); wrap.append(i, out); break;
    }
    case 'enum': {
      const choices = d.options.filter(o => o.value !== MEDIA_SCENE || mediaInfo);
      dropdown(wrap, 'c_' + d.key, d.label, choices, String(v), commit);
      break;
    }
    case 'color': {
      const i = document.createElement('input'); i.type = 'color'; i.value = v as string; i.onchange = () => commit(i.value); wrap.append(i); break;
    }
    case 'accelerator': {
      const i = document.createElement('input'); i.type = 'text'; i.value = v as string; i.spellcheck = false;
      i.placeholder = 'CommandOrControl+Alt+Shift+W'; i.onchange = () => commit(i.value.trim()); wrap.append(i); break;
    }
    case 'list': {
      const box = document.createElement('div'); box.className = 'list';
      const render = () => {
        box.replaceChildren();
        const items = [...((settings[d.key] as string[]) ?? [])];
        items.forEach((it, idx) => {
          const row = document.createElement('div');
          const t = document.createElement('input'); t.type = 'text'; t.value = it; t.spellcheck = false;
          t.onchange = () => { items[idx] = t.value.trim(); commit(items.filter(Boolean)); };
          const rm = document.createElement('button'); rm.textContent = 'Remove'; rm.onclick = () => { items.splice(idx, 1); commit(items); setTimeout(render, 30); };
          row.append(t, rm); box.append(row);
        });
        const add = document.createElement('button'); add.textContent = 'Add'; add.onclick = () => { items.push(''); settings[d.key] = items; render(); (box.querySelector('div:last-of-type input') as HTMLInputElement | null)?.focus(); };
        box.append(add);
      };
      render(); wrap.append(box); break;
    }
  }
  return wrap;
}

function render() {
  const g = GROUPS.find((x) => x.id === current)!;
  $('title').textContent = g.label;
  const nav = $('nav');
  nav.replaceChildren(...GROUPS.map((x) => {
    const b = document.createElement('button'); b.textContent = x.label; b.setAttribute('aria-current', String(x.id === current));
    b.onclick = () => { current = x.id; localStorage.setItem('group', x.id); render(); }; return b;
  }));
  const content = $('content');
  content.replaceChildren();
  if (current === 'scenes') {
    gallery ??= new Gallery({ getSettings: () => settings, setEnabled: (id, on) => { void api.setSettings({ [`scene.${id}.enabled`]: on }).then((s) => { settings = s; }); }, showOnScreen: (id) => void api.preview(id) });
    syncMediaCard();
    content.append(mediaCard, gallery.heroBox);
  }
  if (g.intro) { const p = document.createElement('p'); p.textContent = g.intro; p.style.color = 'var(--dim)'; content.append(p); }
  const defs = DEFS.filter((d) => d.group === current && !/^scene\.[a-z0-9-]+\.enabled$/.test(d.key) && d.key !== 'enabled');
  const cards: { title?: string; defs: Def[] }[] = current === 'scenes'
    ? [{ defs: defs.filter((d) => d.key === 'idleMinutes' || d.key.startsWith('scene.')) }, { title: 'Timing', defs: defs.filter((d) => d.key === 'timeScale') }, { title: 'Clownfish effects', defs: defs.filter((d) => d.key.startsWith('fx.')) }, { title: 'Flying dragons', defs: defs.filter((d) => d.key.startsWith('dragon.')) }]
    : [{ defs }];
  const afterFirst = current === 'scenes' && gallery ? gallery.groupsBox : null;
  for (const c of cards) {
    if (c.title) { const h = document.createElement('h2'); h.textContent = c.title; h.style.cssText = 'font-size:12px;font-weight:600;color:var(--dim);margin:22px 4px -4px'; content.append(h); }
    const card = document.createElement('section'); card.className = 'card';
    for (const d of c.defs) {
      const row = document.createElement('div'); row.className = 'row'; row.dataset.key = d.key;
      const id = `c_${d.key}`;
      const l = document.createElement('div'); l.className = 'l';
      const b = document.createElement('b'); b.textContent = d.label; l.append(b);
      if (d.help) { const s = document.createElement('small'); s.textContent = d.help; l.append(s); }
      const ctl = control(d);
      const first = ctl.querySelector('input,[role=combobox]'); if (first) { first.id = id; b.setAttribute('aria-hidden', 'true'); (first as HTMLElement).setAttribute('aria-label', d.label); }
      row.append(l, ctl); card.append(row);
    }
    content.append(card);
    if (afterFirst && c === cards[0]) content.append(afterFirst);
  }
  refreshVisibility();
}

function refreshVisibility() {
  for (const row of document.querySelectorAll<HTMLElement>('.row[data-key]')) {
    const d = DEFS.find((x) => x.key === row.dataset.key)!;
    row.hidden = !!d.when && settings[d.when.key] !== d.when.equals;
  }
}

function banner(s: { agentActive: boolean; captureExcluded: boolean }) {
  const b = $('banner');
  b.hidden = !s.agentActive;
  b.textContent = s.agentActive ? 'An AI agent is operating this computer right now.' : '';
}

void (async () => {
  const [stored, imported] = await Promise.all([api.getSettings(), api.getMedia()]);
  settings = sanitize(stored);
  mediaInfo = imported;
  api.onSettings((s) => {
    const focus = document.activeElement?.id;
    settings = s;
    render();
    gallery?.syncSettings();
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  });
  $('preview').onclick = () => void api.preview();
  $('reset').onclick = () => { if (confirm('Restore every setting to its default?')) void api.resetSettings().then((s) => { settings = s; render(); }); };
  const st = await api.status();
  $('ver').textContent = `Version ${st.version}`;
  banner(st);
  api.onStatus((s) => banner(s as { agentActive: boolean; captureExcluded: boolean }));
  render();
})();
