import { mkdirSync, writeFileSync } from 'fs';
import { basename, extname, join } from 'path';
import { homedir } from 'os';
import { VIDEO_ASSET_EXTENSIONS } from './comfyOutputs.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('video-outputs');

/**
 * Archives ComfyUI-produced videos into the Studio outputs directory.
 *
 * ComfyUI serves rendered clips from its own `output/` folder, which is
 * temp-ish (users clear it, ComfyUI Desktop moves it between installs). Panel
 * history entries, the Storage panel, and the Storage → Video panel deep link
 * all need durable URLs, so every generation copies its clips into
 * `~/.lofiaistudio/outputs/videos/<timestamp>-<seed>/` and returns the
 * Studio-served URL instead of the ComfyUI one.
 *
 * Mirrors `imageOutputs.ts`/`model3dOutputs.ts` — the only differences are the
 * target folder and the accepted video extensions.
 */

/** URL prefix served by the `express.static` mount for Studio outputs. */
export const STUDIO_OUTPUT_URL_PREFIX = '/api/files/lofiaistudio';

/** Video extensions the archiver recognises (lower-case, dot-prefixed). */
const VIDEO_EXTENSIONS = new Set([...VIDEO_ASSET_EXTENSIONS, '.gif']);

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

/**
 * Picks a safe local filename for a ComfyUI asset URL. Prefers the
 * `filename` query parameter (which carries ComfyUI's own naming, e.g.
 * `LoFi_AI_Studio_00007_.mp4`), then the URL basename, and always keeps a
 * known video extension so the Storage panel can categorise the result.
 */
function filenameFor(url: string, index: number): string {
  let candidate = '';
  try {
    const parsed = new URL(url);
    candidate = parsed.searchParams.get('filename') ?? basename(parsed.pathname);
  } catch {
    // Not an absolute URL — fall back to the raw string.
    candidate = basename(url.split('?')[0]);
  }
  const ext = extname(candidate).toLowerCase();
  const stem = candidate
    ? basename(candidate, extname(candidate)).replace(/[^a-zA-Z0-9._ -]/g, '_')
    : `video-${index}`;
  return `${stem || `video-${index}`}${VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4'}`;
}

export interface PersistVideoOptions {
  /** Generation seed, folded into the directory name for traceability. */
  seed?: number;
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Injectable for tests; defaults to now. */
  now?: Date;
}

/**
 * Downloads each video asset URL into a per-generation Studio output folder
 * and returns the Studio-served URLs.
 *
 * Archival is best-effort: an asset that cannot be downloaded keeps its
 * original ComfyUI URL, so a completed generation is never reported as
 * failed because of a copy error.
 */
export async function persistVideoOutputs(
  urls: string[],
  options: PersistVideoOptions = {},
): Promise<string[]> {
  if (urls.length === 0) return [];
  const { seed, fetchImpl = fetch, now = new Date() } = options;
  const folder = seed != null ? `${timestampSlug(now)}-${seed}` : timestampSlug(now);
  const targetDir = join(studioOutputsDir(), 'videos', folder);
  let created = false;

  const persisted: string[] = [];
  for (const [index, url] of urls.entries()) {
    try {
      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      const filename = filenameFor(url, index);
      if (!created) {
        mkdirSync(targetDir, { recursive: true });
        created = true;
      }
      writeFileSync(join(targetDir, filename), buffer);
      persisted.push(
        `${STUDIO_OUTPUT_URL_PREFIX}/videos/${encodeURIComponent(folder)}/${encodeURIComponent(filename)}`,
      );
    } catch (error) {
      log.warn({ err: error }, `Failed to archive video output ${url}:`);
      persisted.push(url);
    }
  }
  return persisted;
}
