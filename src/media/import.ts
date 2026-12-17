import { execFile, spawn } from 'node:child_process';
import { constants, createReadStream } from 'node:fs';
import { access, mkdir, open, rename, rm, stat, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  compressFrames, encodeIndex, FRAMES_PER_CHUNK, MAX_ARCHIVE_BYTES, MAX_HEIGHT, MAX_WIDTH, MEDIA_FPS,
} from './archive.js';
import type { MediaInfo } from '../shared/media.js';

// Allow self-contained visual formats. Playlists and manifests can open other files on their own.
const FORMATS = [
  'mov', 'matroska', 'webm', 'avi', 'asf', 'flv', 'mpeg', 'mpegts', 'mpegvideo', 'ogg', 'rm', 'ivf',
  'h264', 'hevc', 'av1', 'obu', 'm4v', 'dv', 'mxf', 'nut', 'yuv4mpegpipe', 'mpjpeg', 'flic',
  'gif', 'apng', 'webp_anim', 'webp_pipe', 'png_pipe', 'jpeg_pipe', 'jpegls_pipe', 'jpegxl_pipe',
  'bmp_pipe', 'tiff_pipe', 'avif', 'ico', 'dds_pipe', 'exr_pipe', 'targa_pipe', 'qoi_pipe',
  'pam_pipe', 'pbm_pipe', 'pgm_pipe', 'ppm_pipe', 'psd_pipe',
].join(',');
const INPUT = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-xerror', '-threads', '2', '-max_pixels', '40000000',
  '-protocol_whitelist', 'file', '-format_whitelist', FORMATS, '-i'];
const run = promisify(execFile);

export class MediaImportError extends Error {}

export async function findFFmpeg(): Promise<string | undefined> {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  if (process.platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin');
  const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  for (const dir of new Set(dirs)) {
    const candidate = path.join(dir, name);
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch { /* try the next installation directory */ }
  }
}

interface PixelFrame { width: number; height: number; pixels: Buffer }

/** PAM carries the aspect-correct dimensions in-band, with fixed-size, unencoded RGBA data. */
async function* pixelFrames(stream: AsyncIterable<Buffer>): AsyncGenerator<PixelFrame> {
  let pending: Buffer = Buffer.alloc(0);
  let width = 0, height = 0, size = 0;
  for await (const chunk of stream) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length) {
      if (!size) {
        const end = pending.indexOf('ENDHDR\n');
        if (end < 0 && pending.length < 160) break;
        const header = pending.subarray(0, end + 7).toString('ascii');
        const match = /^P7\nWIDTH (\d+)\nHEIGHT (\d+)\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n$/.exec(header);
        width = Number(match?.[1]); height = Number(match?.[2]);
        if (!match || width < 1 || width > MAX_WIDTH || height < 1 || height > MAX_HEIGHT) {
          throw new MediaImportError('The decoder returned an invalid picture.');
        }
        size = width * height * 4;
        pending = pending.subarray(end + 7);
      }
      if (pending.length < size) break;
      yield { width, height, pixels: pending.subarray(0, size) };
      pending = pending.subarray(size);
      size = 0;
    }
  }
  if (size || pending.length) throw new MediaImportError('The picture data ended early.');
}

async function write(file: FileHandle, data: Buffer, position: number) {
  let offset = 0;
  while (offset < data.length) {
    const { bytesWritten } = await file.write(data, offset, data.length - offset, position + offset);
    if (!bytesWritten) throw new Error('Media archive write made no progress');
    offset += bytesWritten;
  }
}

async function encodeAudio(ffmpeg: string, source: string, temporaryAudio: string, seconds: number, signal: AbortSignal) {
  try {
    await run(ffmpeg, [
      ...INPUT, source, '-map', '0:a:0', '-vn', '-sn', '-dn', '-t', String(seconds),
      '-af', 'aresample=async=1:first_pts=0', '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart', '-fs', String(MAX_ARCHIVE_BYTES), '-f', 'mp4', temporaryAudio,
    ], { windowsHide: true, maxBuffer: 8192, signal });
  } catch (error) {
    signal.throwIfAborted();
    const diagnostic = (error as { stderr?: string }).stderr ?? '';
    if (!diagnostic.includes('matches no streams')) console.error('[media audio decoder]', diagnostic.trim() || error);
    return 0;
  }
  return (await stat(temporaryAudio)).size;
}

async function convert(ffmpeg: string, source: string, file: FileHandle, temporaryAudio: string, signal: AbortSignal): Promise<MediaInfo> {
  const child = spawn(ffmpeg, [
    '-filter_threads', '1', ...INPUT, source,
    '-map', '0:V:0', '-an', '-sn', '-dn',
    '-vf', `fps=${MEDIA_FPS}:start_time=0:eof_action=pass,scale=${MAX_WIDTH}:${MAX_HEIGHT}:force_original_aspect_ratio=decrease:reset_sar=1`,
    '-threads', '1', '-c:v', 'pam', '-pix_fmt', 'rgba', '-f', 'image2pipe', 'pipe:1',
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], signal });
  let failure: Error | undefined;
  let diagnostic = '';
  child.on('error', (error) => { failure = error; });
  child.stderr.setEncoding('utf8').on('data', (data: string) => { diagnostic = (diagnostic + data).slice(-2048); });
  const exited = new Promise<number | null>((resolve) => child.once('close', resolve));
  let width = 0, height = 0, count = 0, bytes = 0;
  let stillFrame: Buffer | undefined;
  const ends: number[] = [];
  const frames: Buffer[] = [];
  const flush = async () => {
    const compressed = await compressFrames(Buffer.concat(frames), { level: 1 });
    const end = bytes + compressed.length;
    if (end > MAX_ARCHIVE_BYTES) throw new MediaImportError('The converted file exceeds the 512 MB storage limit. Try a shorter clip.');
    await write(file, compressed, bytes);
    bytes = end;
    ends.push(bytes);
    frames.length = 0;
  };
  try {
    for await (const frame of pixelFrames(child.stdout)) {
      signal.throwIfAborted();
      if (!count) {
        width = frame.width;
        height = frame.height;
        stillFrame = frame.pixels;
      } else if (stillFrame && !stillFrame.equals(frame.pixels)) {
        stillFrame = undefined;
      }
      if (width !== frame.width || height !== frame.height) {
        throw new MediaImportError('The picture size changes during the file. Try a clip with a fixed size.');
      }
      frames.push(frame.pixels);
      count++;
      if (frames.length === FRAMES_PER_CHUNK) await flush();
    }
    const code = await exited;
    signal.throwIfAborted();
    if (failure) throw failure;
    if (code !== 0 || !count) {
      console.error('[media decoder]', diagnostic.trim());
      throw new MediaImportError('This file could not be decoded. Try another video or image, or update FFmpeg.');
    }
    const audioBytes = await encodeAudio(ffmpeg, source, temporaryAudio, count / MEDIA_FPS, signal);
    // KEEP: FFmpeg can emit two identical samples for a PNG or a full second for AVIF and HEIC.
    // Keep one frame for stills while preserving stationary clips with sound. Covered by the
    // PNG, AVIF and MKV tone import tests.
    if (!audioBytes && stillFrame && count > 1) {
      await file.truncate(0);
      bytes = 0;
      ends.length = 0;
      frames.splice(0, frames.length, stillFrame);
      count = 1;
    }
    if (frames.length) await flush();
    if (bytes + audioBytes > MAX_ARCHIVE_BYTES) throw new MediaImportError('The converted file exceeds the 512 MB storage limit. Try a shorter clip.');
    if (audioBytes) {
      for await (const chunk of createReadStream(temporaryAudio, { signal })) {
        await write(file, chunk, bytes);
        bytes += chunk.length;
      }
    }
    const seconds = count / MEDIA_FPS;
    const name = path.basename(source);
    await write(file, encodeIndex({ name, width, height, frames: count, ends, audioBytes }), bytes);
    return { name, seconds, animated: count > 1, hasAudio: audioBytes > 0 };
  } finally {
    if (child.exitCode === null && child.signalCode === null && child.pid) child.kill();
    await exited;
  }
}

/** Replace the prior import only after a complete, independently playable archive has been written. */
export async function importMedia(ffmpeg: string, source: string, destination: string, signal: AbortSignal): Promise<MediaInfo> {
  signal.throwIfAborted();
  if (!(await stat(source)).isFile()) throw new MediaImportError('Choose a local video or image file.');
  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.importing`;
  const temporaryAudio = `${temporary}.m4a`;
  const file = await open(temporary, 'wx', 0o600);
  try {
    let info: MediaInfo;
    try {
      info = await convert(ffmpeg, path.resolve(source), file, temporaryAudio, signal);
    } finally {
      await file.close();
    }
    signal.throwIfAborted();
    await rename(temporary, destination);
    return info;
  } finally {
    await Promise.all([rm(temporary, { force: true }), rm(temporaryAudio, { force: true })]);
  }
}
