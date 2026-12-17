import { contextBridge, ipcRenderer } from 'electron';
import type { Settings } from '../shared/settings.js';

const params = new URLSearchParams(location.search);

// The simulation process hands each window its own MessagePort; pass it into the page.
ipcRenderer.on('sim-port', (e) => { window.postMessage('sim-port', '*', e.ports); });

contextBridge.exposeInMainWorld('screensaver', {
  /** Which window this is: the animated scene or a plain black window. */
  role: (params.get('role') ?? 'scene') as 'scene' | 'black',
  getSettings: (): Promise<Settings> => ipcRenderer.invoke('settings:get'),
  onSettings: (cb: (s: Settings) => void) => {
    ipcRenderer.on('settings:changed', (_e, s: Settings) => cb(s));
  },
  setSettings: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('settings:set', patch),
  resetSettings: (): Promise<Settings> => ipcRenderer.invoke('settings:reset'),
  onPause: (cb: (paused: boolean) => void) => {
    ipcRenderer.on('saver:pause', (_e, p: boolean) => cb(p));
  },
  preview: (sceneId?: string) => ipcRenderer.invoke('saver:preview', sceneId),
  getMedia: () => ipcRenderer.invoke('media:get'),
  importMedia: () => ipcRenderer.invoke('media:import'),
  cancelMediaImport: () => ipcRenderer.invoke('media:cancel'),
  removeMedia: () => ipcRenderer.invoke('media:remove'),
  status: (): Promise<{ platform: string; agentActive: boolean; version: string; captureExcluded: boolean }> => ipcRenderer.invoke('app:status'),
  onStatus: (cb: (s: unknown) => void) => {
    ipcRenderer.on('app:status', (_e, s) => cb(s));
  },
  ready: () => ipcRenderer.send('saver:ready'),
  capturePainted: (time: number) => ipcRenderer.send('saver:capture-painted', time),
  platform: process.platform,
});
