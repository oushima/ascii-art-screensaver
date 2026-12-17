import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { FrameSlice, packRGB } from '../src/sim/frame-packets.js';
import { makeGrid } from '../src/scenes/scene.js';
import { MediaArchive } from '../src/media/archive.js';
import { findFFmpeg, importMedia, MediaImportError } from '../src/media/import.js';
import { AsciiMediaFrame, mediaFrameAt, MediaPlayback } from '../src/media/playback.js';
import { serveMediaAudio } from '../src/main/media-audio.js';
import { MEDIA_AUDIO_URL } from '../src/shared/media.js';
import { sanitize } from '../src/shared/settings.js';

const exec = promisify(execFile);

test('media raster preserves aspect, uses the colour of lit glyphs, and overwrites the entire grid', () => {
  const width = 4, height = 4, cols = 18, rows = 8, split = 10;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    pixels.set([255, 0, 0, 255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 0, 255], y * width * 4);
  }
  const grid = makeGrid(cols, rows);
  grid.glyph.fill(94);
  grid.ink.fill(1);
  grid.wash = grid.ink.slice();
  new AsciiMediaFrame(width, height, cols, rows).draw(pixels, 0, grid);
  for (let y = 0; y < rows; y++) {
    const row = y * cols;
    assert.deepEqual([...grid.glyph.subarray(row, row + cols)].flatMap((glyph, col) => glyph ? [col] : []),
      [3, 4, 5, 9, 10, 11]);
    assert.ok(grid.ink[(row + 3) * 3] > 0 && grid.ink[(row + 3) * 3 + 2] === 0);
    assert.ok(grid.ink[(row + 10) * 3 + 2] > 0 && grid.ink[(row + 10) * 3] === 0);
  }
  assert.ok(grid.wash.every((value) => value === 0));
  const ink = new Uint8Array(grid.ink.length);
  packRGB(grid.ink, ink);
  const left = new FrameSlice(cols, rows, { c0: 0, c1: split, r0: 0, r1: rows }).read(grid.glyph, ink, undefined, 0, 0);
  const right = new FrameSlice(cols, rows, { c0: split, c1: cols, r0: 0, r1: rows }).read(grid.glyph, ink, undefined, 0, 0);
  for (let row = 0; row < rows; row++) {
    const glyphs = [
      ...left.glyph.subarray(row * split, (row + 1) * split),
      ...right.glyph.subarray(row * (cols - split), (row + 1) * (cols - split)),
    ];
    assert.deepEqual(glyphs, [...grid.glyph.subarray(row * cols, (row + 1) * cols)]);
  }
});

test('media timing wraps on the same frame at the exact duration and accepts out-of-order times', () => {
  assert.equal(mediaFrameAt(219.06666666666666, 6572), 0);
  assert.equal(mediaFrameAt(0.2, 18), 6);
  assert.equal(mediaFrameAt(0, 18), 0);
  assert.equal(mediaFrameAt(-1 / 30, 18), 17);
  assert.equal(mediaFrameAt(0.59999, 18), 17);
});

test('custom colors follow brightness and an animated palette changes color without changing glyphs', () => {
  const pixels = Uint8Array.from([255, 255, 255, 255, 128, 128, 128, 255, 0, 0, 0, 255]);
  const grid = makeGrid(5, 1);
  const frame = new AsciiMediaFrame(3, 1, grid.cols, grid.rows);
  const colors = { first: [1, 0, 0] as const, second: [0, 0, 1] as const, animated: false };
  frame.draw(pixels, 0, grid, colors);
  const glyphs = grid.glyph.slice();
  assert.deepEqual([...grid.ink.slice(0, 3)], [0, 0, 1]);
  assert.ok(grid.ink[6] > 0 && grid.ink[8] > 0);
  assert.equal(grid.glyph.at(-1), 0);
  colors.animated = true;
  frame.draw(pixels, 0, grid, colors, 0);
  const before = grid.ink.slice();
  frame.draw(pixels, 0, grid, colors, 3);
  assert.notDeepEqual(grid.ink, before);
  assert.deepEqual(grid.glyph, glyphs);
  frame.draw(pixels, 0, grid, colors, 0);
  assert.deepEqual(grid.ink, before);
});

test('real decoder imports still and animated formats by content and preserves the prior file on failure', async (t) => {
  const ffmpeg = await findFFmpeg();
  if (!ffmpeg) return t.skip('FFmpeg is unavailable');
  const { stdout: filters } = await exec(ffmpeg, ['-hide_banner', '-h', 'filter=scale']);
  if (!filters.includes('reset_sar')) return t.skip('FFmpeg lacks aspect-correct scaling');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'screensaver-media-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const destination = path.join(dir, 'selected.ascii');
  const importFile = async (name: string, signal = new AbortController().signal) => {
    return importMedia(ffmpeg, path.join(dir, name), destination, signal);
  };
  const width = 16, height = 12, stride = width * height * 4;
  const raw = Buffer.alloc(stride * 2);
  for (let p = 0; p < stride; p += 4) {
    raw.set([255, 0, 0, 255], p);
    raw.set([0, 0, 255, 255], p + stride);
  }
  const animation = sharp(raw, { raw: { width, height: height * 2, channels: 4, pageHeight: height } });
  const frames = { delay: [200, 400], loop: 0 };
  await animation.clone().gif(frames).toFile(path.join(dir, 'motion.gif'));
  await animation.clone().webp({ ...frames, lossless: true }).toFile(path.join(dir, 'motion.webp'));
  const photo = sharp(raw.subarray(0, stride), { raw: { width, height, channels: 4 } });
  for (const format of ['png', 'jpeg', 'webp', 'avif'] as const) {
    await t.test(`${format.toUpperCase()} is reported as a single still frame`, async () => {
      const name = `still.${format}`;
      await photo.clone().toFormat(format).toFile(path.join(dir, name));
      assert.deepEqual(await importFile(name), { name, animated: false, seconds: 1 / 30, hasAudio: false });
      assert.equal((await serveMediaAudio(new Request(MEDIA_AUDIO_URL), destination)).status, 404);
    });
  }

  await t.test('an imported still image can animate its colors while its glyphs stay fixed', async () => {
    await importFile('still.png');
    const archive = await MediaArchive.open(destination);
    try {
      const playback = new MediaPlayback(archive);
      playback.setColors(sanitize({ 'media.colors': 'animated' }));
      const grid = makeGrid(18, 9);
      const scene = playback.scene.create({ cols: grid.cols, rows: grid.rows, seed: 1, settings: {} });
      await playback.prepare(0);
      scene.render(0, grid);
      const glyphs = grid.glyph.slice();
      const ink = grid.ink.slice();
      scene.render(3, grid);
      assert.ok(glyphs.some(Boolean));
      assert.deepEqual(grid.glyph, glyphs);
      assert.notDeepEqual(grid.ink, ink);
    } finally {
      await archive.close();
    }
  });

  async function checkAnimation(name: string) {
    assert.deepEqual(await importFile(name), { name, animated: true, seconds: 0.6, hasAudio: false });
    const archive = await MediaArchive.open(destination);
    try {
      const playback = new MediaPlayback(archive);
      const target = makeGrid(18, 9);
      const scene = playback.scene.create({ cols: target.cols, rows: target.rows, seed: 1, settings: {} });
      for (const [time, channel] of [[0.5, 2], [0, 0], [0.6, 0], [0.3, 2]]) {
        await playback.prepare(time);
        scene.render(time, target);
        const pixel = (4 * target.cols + 8) * 3;
        assert.ok(target.ink[pixel + channel] > 0.5);
        assert.equal(target.ink[pixel + (2 - channel)], 0);
      }
    } finally {
      await archive.close();
    }
  }

  await t.test('GIF preserves both frames and their unequal delays', () => checkAnimation('motion.gif'));
  await t.test('animated WebP works with an unrecognized extension', async (subtest) => {
    const { stdout } = await exec(ffmpeg, ['-hide_banner', '-demuxers']);
    if (!stdout.includes('webp_anim')) return subtest.skip('FFmpeg lacks animated WebP support');
    await writeFile(path.join(dir, 'motion.unknown'), await readFile(path.join(dir, 'motion.webp')));
    await checkAnimation('motion.unknown');
  });

  await t.test('audio is retained even on a short clip with no visible motion and supports seeking', async () => {
    await exec(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=white:s=32x32:r=30:d=0.3',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=0.3',
      '-c:v', 'ffv1', '-c:a', 'pcm_s16le', '-shortest', path.join(dir, 'tone.mkv')]);
    assert.deepEqual(await importFile('tone.mkv'), { name: 'tone.mkv', animated: true, seconds: 0.3, hasAudio: true });
    const head = await serveMediaAudio(new Request(MEDIA_AUDIO_URL, { method: 'HEAD' }), destination);
    const size = Number(head.headers.get('content-length'));
    assert.ok(size > 12);
    const range = await serveMediaAudio(new Request(MEDIA_AUDIO_URL, { headers: { range: 'bytes=0-11' } }), destination);
    assert.equal(range.status, 206);
    assert.equal(range.headers.get('content-range'), `bytes 0-11/${size}`);
    assert.equal(Buffer.from(await range.arrayBuffer()).subarray(4, 8).toString(), 'ftyp');
    const invalid = await serveMediaAudio(new Request(MEDIA_AUDIO_URL, { headers: { range: `bytes=${size}-` } }), destination);
    assert.equal(invalid.status, 416);
    const track = await serveMediaAudio(new Request(MEDIA_AUDIO_URL), destination);
    await writeFile(path.join(dir, 'track.m4a'), Buffer.from(await track.arrayBuffer()));
    await exec(ffmpeg, ['-v', 'error', '-xerror', '-i', path.join(dir, 'track.m4a'), '-map', '0:a:0', '-f', 'null', '-']);
  });

  await t.test('failed or cancelled replacement leaves the imported copy intact', async () => {
    const before = await readFile(destination);
    await writeFile(path.join(dir, 'not-a-video.mp4'), 'invalid media');
    await assert.rejects(importFile('not-a-video.mp4'), MediaImportError);
    await assert.rejects(importFile('motion.gif', AbortSignal.abort()), { name: 'AbortError' });
    assert.ok((await readFile(destination)).equals(before));
    assert.ok(!(await readdir(dir)).some((name) => name.endsWith('.importing')));
  });
});
