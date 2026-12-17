import type { Settings } from './settings.js';
import type { MediaImportResult, MediaInfo } from './media.js';

export interface ScreensaverApi {
  role: 'scene' | 'black';
  platform: string;
  getSettings(): Promise<Settings>;
  onSettings(cb: (s: Settings) => void): void;
  setSettings(p: Partial<Settings>): Promise<Settings>;
  resetSettings(): Promise<Settings>;
  onPause(cb: (paused: boolean) => void): void;
  preview(sceneId?: string): Promise<void>;
  getMedia(): Promise<MediaInfo | undefined>;
  importMedia(): Promise<MediaImportResult>;
  cancelMediaImport(): Promise<void>;
  removeMedia(): Promise<boolean>;
  status(): Promise<{ platform: string; agentActive: boolean; version: string; captureExcluded: boolean }>;
  onStatus(cb: (s: unknown) => void): void;
  ready(): void;
  capturePainted(time: number): void;
}
declare global {
  interface Window { screensaver: ScreensaverApi }
}
