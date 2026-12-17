import { Readable } from 'node:stream';
import { MediaArchive } from '../media/archive.js';
import { MEDIA_AUDIO_URL } from '../shared/media.js';

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return;
  const suffix = !match[1];
  const first = suffix ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  const last = !suffix && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (first <= last && first < size) return { first, last };
}

export async function serveMediaAudio(request: Request, filename: string): Promise<Response> {
  if (request.url !== MEDIA_AUDIO_URL || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 });
  let archive: MediaArchive;
  try {
    archive = await MediaArchive.open(filename);
  } catch {
    return new Response(null, { status: 404 });
  }
  const size = archive.index.audioBytes ?? 0;
  if (!size) {
    await archive.close();
    return new Response(null, { status: 404 });
  }
  const range = request.headers.get('range');
  const bounds = range ? byteRange(range, size) : { first: 0, last: size - 1 };
  if (!bounds) {
    await archive.close();
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  }
  const { first, last } = bounds;
  const headers = new Headers({
    'accept-ranges': 'bytes',
    'content-type': 'audio/mp4',
    'content-length': String(last - first + 1),
    'cache-control': 'no-store',
  });
  if (range) headers.set('content-range', `bytes ${first}-${last}/${size}`);
  if (request.method === 'HEAD') {
    await archive.close();
    return new Response(null, { status: range ? 206 : 200, headers });
  }
  const stream = archive.streamAudio(first, last);
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: range ? 206 : 200, headers });
}
