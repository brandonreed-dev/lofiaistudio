import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

/**
 * Archives runtime-produced audio into the Studio outputs directory.
 *
 * External runtimes (Qwen3 wrapper, Unsloth) return audio bytes or temp URLs
 * that are not durable; panel history and the Storage panel both need stable
 * Studio-served URLs, so every synthesis copies its clip into
 * `~/.lofiaistudio/outputs/audio/<timestamp>-<seed>/` and returns that URL.
 *
 * Mirrors `imageOutputs.ts`/`videoOutputs.ts` — the only differences are the
 * target folder and the accepted audio extensions.
 */

/** URL prefix served by the `express.static` mount for Studio outputs. */
export const STUDIO_OUTPUT_URL_PREFIX = '/api/files/lofiaistudio';

/** Audio extensions the archiver recognises (lower-case, dot-prefixed). */
const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.ogg', '.flac', '.m4a']);

/** Studio outputs root, honouring the config-dir override used elsewhere. */
function studioOutputsDir(): string {
  const configDir =
    process.env.LOFIAISTUDIO_CONFIG_DIR ?? join(homedir(), '.lofiaistudio');
  return join(configDir, 'outputs');
}

/** `20260919-143012` — sortable and human readable in the Storage panel. */
function timestampSlug(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

export interface PersistAudioOptions {
  /** Generation seed, folded into the directory name for traceability. */
  seed?: number;
  /** File extension (dot-prefixed); unknown values fall back to `.wav`. */
  extension?: string;
  /** Base filename without extension (sanitised); defaults to `audio`. */
  filename?: string;
  /** Injectable for tests; defaults to now. */
  now?: Date;
}

/**
 * Writes one audio clip (already in memory) into a per-generation Studio
 * output folder and returns the Studio-served URL.
 */
export function persistAudioOutput(
  bytes: Buffer | Uint8Array,
  options: PersistAudioOptions = {},
): string {
  const { seed, extension = '.wav', filename = 'audio', now = new Date() } = options;
  const folder = seed != null ? `${timestampSlug(now)}-${seed}` : timestampSlug(now);
  const targetDir = join(studioOutputsDir(), 'audio', folder);
  const ext = AUDIO_EXTENSIONS.has(extension.toLowerCase()) ? extension.toLowerCase() : '.wav';
  const stem = filename.replace(/[^a-zA-Z0-9._ -]/g, '_') || 'audio';
  const name = `${stem}${ext}`;

  mkdirSync(targetDir, { recursive: true });
  writeFileSync(join(targetDir, name), bytes);

  return `${STUDIO_OUTPUT_URL_PREFIX}/audio/${encodeURIComponent(folder)}/${encodeURIComponent(name)}`;
}
