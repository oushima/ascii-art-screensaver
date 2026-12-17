// Detects AI computer-use sessions (Claude, Codex) so the saver can keep out of their way.
//
// Computer use drives the real screen with synthetic input. To the operating system that input is
// indistinguishable from yours: it resets the idle timer exactly as a keypress does (measured on
// macOS: a posted CGEvent resets HIDIdleTime to 0.04 s). So when an agent is working, the idle timer
// cannot be trusted as “the person came back”. This detector tells the saver when to stop trusting it.
import fs from 'node:fs';
import { Settings, bool, num } from '../shared/settings.js';
import { processNames } from './system.js';

/**
 * Default process names that mean a computer-use session is running right now. Empty on purpose.
 * Measured on macOS: Codex's `SkyComputerUseService` is a long-lived helper that is running whether
 * or not any agent is driving the machine, so matching it would hold the saver in agent mode for
 * good. Nothing has been found yet that exists only during a session; users can add names in
 * Settings > Computer use.
 */
export const DEFAULT_AGENT_PROCESSES: string[] = [];

export class AgentWatch {
  active = false;
  private lastSeen = 0;
  private busy = false;
  constructor(private getSettings: () => Settings, private onChange: (active: boolean) => void) {}

  async poll(now = Date.now()) {
    const s = this.getSettings();
    if (!bool(s, 'agents.detect') || this.busy) {
      if (!bool(s, 'agents.detect') && this.active) this.set(false);
      return;
    }
    this.busy = true;
    try {
      let hit = false;
      for (const f of (s['agents.lockFiles'] as string[]).filter(Boolean)) if (fs.existsSync(f)) hit = true;
      const patterns = [...DEFAULT_AGENT_PROCESSES, ...(s['agents.processPatterns'] as string[])].map((p) => p.toLowerCase()).filter(Boolean);
      if (!hit && patterns.length) {
        const names = (await processNames()).toLowerCase();
        hit = patterns.some((p) => names.includes(p));
      }
      if (hit) this.lastSeen = now;
      const quiet = num(s, 'agents.quietSeconds') * 1000;
      this.set(hit || now - this.lastSeen < quiet);
    } finally {
      this.busy = false;
    }
  }
  private set(v: boolean) {
    if (v !== this.active) { this.active = v; this.onChange(v); }
  }
}
