import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Settings, defaults, sanitize } from '../shared/settings.js';

export class Store {
  private file = path.join(app.getPath('userData'), 'settings.json');
  private timer: NodeJS.Timeout | null = null;
  value: Settings;
  constructor() {
    let raw: unknown = null;
    try { raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run or unreadable: defaults */ }
    this.value = sanitize(raw);
  }
  patch(p: Partial<Settings>): Settings {
    this.value = sanitize({ ...this.value, ...p });
    this.scheduleSave();
    return this.value;
  }
  reset(): Settings {
    this.value = defaults();
    this.scheduleSave();
    return this.value;
  }
  private scheduleSave() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }
  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.value, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) { console.error('settings save failed', e); }
  }
}
