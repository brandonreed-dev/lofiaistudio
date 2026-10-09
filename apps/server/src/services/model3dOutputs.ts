import { mkdirSync, writeFileSync } from 'fs';
import { basename, extname, join } from 'path';
import { homedir } from 'os';
import { MODEL_3D_EXTENSIONS } from './outputMimeTypes.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('model3d-outputs');

/**
 * Archives ComfyUI-produced 3D assets into the Studio outputs directory.
 *
 * ComfyUI serves generated meshes from its own `output/` folder, which is
 * temp-ish (users clear it, ComfyUI Desktop moves it between installs). Panel
 * history entries and the Storage panel both need durable URLs, so every
 * generation copies its meshes into
 * `~/.lofiaistudio/outputs/3d/<timestamp>-<seed>/` and returns the
 * Studio-served URL instead of the ComfyUI one.
 */

/** URL prefix served by the `express.static` mount for Studio outputs. */
export const STUDIO_OUTPUT_URL_PREFIX = '/api/files/lofiaistudio';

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
 * `ComfyUI_00007_.glb`), then the URL basename, and always keeps a known 3D
 * extension so the Storage panel can categorise the result.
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
    : `model-${index}`;
  return `${stem || `model-${index}`}${MODEL_3D_EXTENSIONS.has(ext) ? ext : '.glb'}`;
}

export interface PersistModel3DOptions {
  /** Generation seed, folded into the directory name for traceability. */
  seed?: number;
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Injectable for tests; defaults to now. */
  now?: Date;
}

/**
 * Downloads each 3D asset URL into a per-generation Studio output folder and
 * returns the Studio-served URLs.
 *
 * Archival is best-effort: an asset that cannot be downloaded keeps its
 * original ComfyUI URL, so a completed generation is never reported as
 * failed because of a copy error.
 */
export async function persistModel3DOutputs(
  urls: string[],
  options: PersistModel3DOptions = {},
): Promise<string[]> {
  if (urls.length === 0) return [];
  const { seed, fetchImpl = fetch, now = new Date() } = options;
  const folder = seed != null ? `${timestampSlug(now)}-${seed}` : timestampSlug(now);
  const targetDir = join(studioOutputsDir(), '3d', folder);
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
        `${STUDIO_OUTPUT_URL_PREFIX}/3d/${encodeURIComponent(folder)}/${encodeURIComponent(filename)}`,
      );
    } catch (error) {
      log.warn({ err: error }, `Failed to archive 3D output ${url}:`);
      persisted.push(url);
    }
  }
  return persisted;
}
