export const MEDIA_SCENE = 'imported-media';
export const MEDIA_AUDIO_SCHEME = 'screensaver-media';
export const MEDIA_AUDIO_URL = `${MEDIA_AUDIO_SCHEME}://audio/track.m4a`;

export interface MediaInfo {
  name: string;
  seconds: number;
  animated: boolean;
  hasAudio: boolean;
}

export type MediaImportResult =
  | { status: 'imported'; media: MediaInfo }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };
