import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { persistAudioOutput, STUDIO_OUTPUT_URL_PREFIX } from './audioOutputs.js';

/**
 * The archiver writes into `LOFIAISTUDIO_CONFIG_DIR/outputs/audio/...`, so each
 * test points that env var at a throwaway directory.
 */
describe('persistAudioOutput', () => {
  let root: string;
  const originalConfigDir = process.env.LOFIAISTUDIO_CONFIG_DIR;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lofiaistudio-audio-'));
    process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  });

  afterEach(() => {
    if (originalConfigDir === undefined) delete process.env.LOFIAISTUDIO_CONFIG_DIR;
    else process.env.LOFIAISTUDIO_CONFIG_DIR = originalConfigDir;
    rmSync(root, { recursive: true, force: true });
  });

  it('writes the clip into a per-generation folder and returns a Studio URL', () => {
    const url = persistAudioOutput(Buffer.from([1, 2, 3, 4]), {
      seed: 42,
      filename: 'unsloth-speech',
      now: new Date(2026, 0, 2, 3, 4, 5),
    });

    expect(url).toBe(`${STUDIO_OUTPUT_URL_PREFIX}/audio/20260102-030405-42/unsloth-speech.wav`);
    const written = join(root, 'outputs', 'audio', '20260102-030405-42', 'unsloth-speech.wav');
    expect(existsSync(written)).toBe(true);
    expect([...readFileSync(written)]).toEqual([1, 2, 3, 4]);
  });

  it('coerces an unknown extension to .wav so the Storage panel categorises it', () => {
    const url = persistAudioOutput(new Uint8Array([0]), { extension: '.bin' });

    expect(url.endsWith('.wav')).toBe(true);
    const folders = readdirSync(join(root, 'outputs', 'audio'));
    expect(readdirSync(join(root, 'outputs', 'audio', folders[0]))).toEqual(['audio.wav']);
  });

  it('sanitises unsafe filenames and keeps a real audio extension', () => {
    const url = persistAudioOutput(new Uint8Array([0]), {
      filename: 'a/b\\c:d',
      extension: '.mp3',
    });

    expect(url.endsWith('a_b_c_d.mp3')).toBe(true);
  });
});
