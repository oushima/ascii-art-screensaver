// Small per-OS helpers: locking, display sleep, power assertions, autostart.
import { app } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = (cmd: string, args: string[], timeout = 4000) =>
  new Promise<string>((resolve) => execFile(cmd, args, { timeout, windowsHide: true }, (_e, out) => resolve(String(out ?? ''))));

export function lockScreen() {
  if (process.platform === 'darwin') void run('/usr/bin/pmset', ['displaysleepnow']); // the system's “require password” setting then applies
  else if (process.platform === 'win32') void run('rundll32.exe', ['user32.dll,LockWorkStation']);
  else void run('loginctl', ['lock-session']);
}

export function displayOff() {
  if (process.platform === 'darwin') void run('/usr/bin/pmset', ['displaysleepnow']);
  else if (process.platform === 'win32')
    void run('powershell.exe', ['-NoProfile', '-Command', "(Add-Type '[DllImport(\"user32.dll\")] public static extern int SendMessage(int hWnd,int hMsg,int wParam,int lParam);' -Name a -Pas)::SendMessage(-1,0x0112,0xF170,2)"]);
  else void run('xset', ['dpms', 'force', 'off']);
}

/** True when something (a video player, a call, caffeinate) is keeping the display awake. */
export async function displayKeptAwake(): Promise<boolean> {
  if (process.platform !== 'darwin') return false;
  const out = await run('/usr/bin/pmset', ['-g', 'assertions']);
  return /PreventUserIdleDisplaySleep\s+1/.test(out);
}

export async function processNames(): Promise<string> {
  if (process.platform === 'win32') return run('tasklist.exe', ['/fo', 'csv', '/nh'], 6000);
  return run('/bin/ps', ['-axo', 'comm=']);
}

export function setAutostart(on: boolean) {
  if (process.platform === 'linux') {
    const dir = path.join(os.homedir(), '.config', 'autostart');
    const file = path.join(dir, 'screensaver.desktop');
    try {
      if (on) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Screensaver\nExec="${process.execPath}" --background\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\n`);
      } else fs.rmSync(file, { force: true });
    } catch (e) { console.error('autostart', e); }
    return;
  }
  if (!app.isPackaged) return; // never register the dev electron binary as a login item
  app.setLoginItemSettings({ openAtLogin: on, args: ['--background'] });
}
