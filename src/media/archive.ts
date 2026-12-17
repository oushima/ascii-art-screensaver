import { open, type FileHandle } from 'node:fs/promises';
import { promisify } from 'node:util';
import { deflateRaw, inflateRaw } from 'node:zlib';

export const MEDIA_FPS = 30;
export const FRAMES_PER_CHUNK = 15;
export const MAX_WIDTH = 240;
export const MAX_HEIGHT = 144;
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_INDEX_BYTES = 2 * 1024 * 1024;
const MAGIC = Buffer.from('ASCII01\n');
const FOOTER_BYTES = 4 + MAGIC.length;
const inflate = promisify(inflateRaw);
export const compressFrames = promisify(deflateRaw);

export interface MediaIndex {
  name: string;
  width: number;
  height: number;
  frames: number;
  /** Byte offset after each compressed chunk. The first starts at byte zero. */
  ends: number[];
  audioBytes?: number;
}

export function encodeIndex(index: MediaIndex): Buffer {
  const json = Buffer.from(JSON.stringify(index));
  if (json.length > MAX_INDEX_BYTES) throw new Error('Media index is too large');
  const footer = Buffer.alloc(FOOTER_BYTES);
  footer.writeUInt32LE(json.length);
  MAGIC.copy(footer, 4);
  return Buffer.concat([json, footer]);
}

function validateIndex(i: MediaIndex, dataBytes: number): void {
  const { name, width, height, frames, ends, audioBytes = 0 } = i;
  if (typeof name !== 'string' || !name || !Number.isInteger(width) || width < 1 || width > MAX_WIDTH ||
      !Number.isInteger(height) || height < 1 || height > MAX_HEIGHT ||
      !Number.isSafeInteger(frames) || frames < 1 || !Array.isArray(ends) ||
      !Number.isSafeInteger(audioBytes) || audioBytes < 0 || audioBytes >= dataBytes ||
      ends.length !== Math.ceil(frames / FRAMES_PER_CHUNK) || ends.at(-1) !== dataBytes - audioBytes ||
      ends.some((end, idx) => !Number.isSafeInteger(end) || end <= (ends[idx - 1] ?? 0) ||
        end - (ends[idx - 1] ?? 0) > (width * height * 4 * FRAMES_PER_CHUNK + 4096))) {
    throw new Error('Invalid media index');
  }
}

async function readAt(file: FileHandle, offset: number, length: number): Promise<Buffer> {
  const bytes = Buffer.allocUnsafe(length);
  let read = 0;
  while (read < length) {
    const { bytesRead } = await file.read(bytes, read, length - read, offset + read);
    if (bytesRead === 0) throw new Error('Incomplete media archive');
    read += bytesRead;
  }
  return bytes;
}

export class MediaArchive {
  private constructor(private readonly file: FileHandle, readonly index: MediaIndex) {}

  static async open(filename: string): Promise<MediaArchive> {
    const file = await open(filename, 'r');
    try {
      const { size } = await file.stat();
      if (size <= FOOTER_BYTES || size > MAX_ARCHIVE_BYTES + MAX_INDEX_BYTES + FOOTER_BYTES) {
        throw new Error('Invalid media archive size');
      }
      const footer = await readAt(file, size - FOOTER_BYTES, FOOTER_BYTES);
      const length = footer.readUInt32LE();
      const offset = size - FOOTER_BYTES - length;
      if (!footer.subarray(4).equals(MAGIC) || length > MAX_INDEX_BYTES || offset < 1) {
        throw new Error('Invalid media archive footer');
      }
      const index: MediaIndex = JSON.parse((await readAt(file, offset, length)).toString('utf8'));
      validateIndex(index, offset);
      return new MediaArchive(file, index);
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  async readChunk(chunk: number): Promise<Buffer> {
    const { ends, frames, width, height } = this.index;
    const offset = ends[chunk - 1] ?? 0;
    const bytes = await readAt(this.file, offset, ends[chunk] - offset);
    const expected = width * height * 4 * Math.min(FRAMES_PER_CHUNK, frames - chunk * FRAMES_PER_CHUNK);
    const decoded = await inflate(bytes, { maxOutputLength: expected });
    if (decoded.length !== expected) throw new Error('Incomplete media frames');
    return decoded;
  }

  close(): Promise<void> {
    return this.file.close();
  }

  /** Offsets are relative to the track. The returned stream owns the open archive handle. */
  streamAudio(first: number, last: number) {
    const offset = this.index.ends.at(-1)!;
    return this.file.createReadStream({ start: offset + first, end: offset + last, autoClose: true });
  }
}
