import { mkdirSync, writeFileSync } from 'fs';
import { basename, extname, join } from 'path';
import { MODEL_3D_EXTENSIONS } from './outputMimeTypes.js';
import { VIDEO_ASSET_EXTENSIONS } from './comfyOutputs.js';
import { createLogger } from './logger.js';
import { outputsDir } from './paths.js';

const log = createLogger('outputs');

/**
 * Called once per generation, with every file that generation wrote.
 *
 * The seam a *source* hangs off, so this module keeps knowing nothing about job events: the Jobs
 * panel's `output.created` is one listener. It is also why the emit is here rather than at the nine
 * adapter call sites — this file is the single place a generation's bytes become a Studio URL, so
 * one hook covers ComfyUI, Unsloth and anything added later.
 *
 * Per *generation*, not per file: a batch of four images is one thing happening, and four events
 * would fan a listening job out four times.
 */
export type OutputCreatedListener = (output: { kind: OutputKind; files: string[] }) => void;

const outputListeners = new Set<OutputCreatedListener>();

/** Subscribe to completed generations. The returned function unsubscribes. */
export function onOutputCreated(listener: OutputCreatedListener): () => void {
  outputListeners.add(listener);
  return () => {
    outputListeners.delete(listener);
  };
}

/** Tell the listeners. One that throws must not fail a generation that already succeeded. */
function announceOutputs(kind: OutputKind, files: string[]): void {
  if (files.length === 0) return;
  for (const listener of outputListeners) {
    try {
      listener({ kind, files });
    } catch (error) {
      log.warn(`An output listener threw for ${kind}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/**
 * The one archiver for everything a generation produces.
 *
 * External runtimes hand back bytes or temp URLs that are not durable — ComfyUI serves
 * from its own `output/` folder, which users clear and ComfyUI Desktop moves between
 * installs; Qwen3 and Unsloth synthesize into memory. Panel history entries and the
 * Storage panel both need stable Studio-served URLs, so every generation is copied into
 * `~/.lofiaistudio/outputs/<kind>/<timestamp>-<seed>/` and the Studio URL is returned
 * instead of the runtime's.
 *
 * This was four near-identical modules (`imageOutputs`, `videoOutputs`, `model3dOutputs`,
 * `audioOutputs`) that differed only in a folder name, an extension set and a fallback
 * extension — and had drifted: only some of them sanitised path separators out of the
 * filename, only some skipped creating the folder when nothing was downloaded. The kind
 * table below is that difference, made explicit.
 */

/** URL prefix served by the `express.static` mount for Studio outputs. */
export const STUDIO_OUTPUT_URL_PREFIX = '/api/files/lofiaistudio';

/** Output categories; each is a folder under `~/.lofiaistudio/outputs`. */
export type OutputKind = 'images' | 'videos' | 'audio' | '3d';

interface OutputKindSpec {
  /** Accepted extensions, lower-case and dot-prefixed. */
  extensions: Set<string>;
  /** Extension used when an asset carries an unrecognised one. */
  fallbackExtension: string;
  /** Filename stem used when nothing better is available. */
  fallbackStem: string;
}

const OUTPUT_KINDS: Record<OutputKind, OutputKindSpec> = {
  images: {
    extensions: new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']),
    fallbackExtension: '.png',
    fallbackStem: 'image',
  },
  videos: {
    // `VIDEO_ASSET_EXTENSIONS` plus GIF: VHS-style nodes emit animated GIFs that the
    // video panel plays.
    extensions: new Set([...VIDEO_ASSET_EXTENSIONS, '.gif']),
    fallbackExtension: '.mp4',
    fallbackStem: 'video',
  },
  audio: {
    extensions: new Set(['.wav', '.mp3', '.ogg', '.flac', '.m4a']),
    fallbackExtension: '.wav',
    fallbackStem: 'audio',
  },
  '3d': {
    extensions: new Set(MODEL_3D_EXTENSIONS),
    fallbackExtension: '.glb',
    fallbackStem: 'model',
  },
};

/**
 * Studio outputs root.
 *
 * Delegates to `paths.outputsDir()` — the same resolver the static
 * `/api/files/lofiaistudio` mount and the Code workspace use — because these two
 * *must* agree: the URL this module returns for an archived asset is served from
 * that mount, so a different root means every generated asset 404s.
 *
 * This used to resolve `LOFIAISTUDIO_CONFIG_DIR` on its own, which ignored
 * `LOFIAISTUDIO_DATA_DIR`. With only the data dir set, outputs were written to
 * `~/.lofiaistudio/outputs` while the mount served `$LOFIAISTUDIO_DATA_DIR/outputs`.
 */
export function studioOutputsDir(): string {
  return outputsDir();
}

/** `20260919-143012` — sortable and human readable in the Storage panel. */
export function timestampSlug(date: Date): string {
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

/** One folder per generation, so a batch's files stay together. */
function generationFolder(now: Date, seed?: number): string {
  return seed != null ? `${timestampSlug(now)}-${seed}` : timestampSlug(now);
}

/**
 * Sanitise a filename stem.
 *
 * Everything outside `[a-zA-Z0-9._ -]` becomes `_`, which is what stops an asset URL
 * whose `filename` parameter is `../../evil.glb` from writing outside the output folder.
 */
function safeStem(candidate: string, fallback: string): string {
  return candidate.replace(/[^a-zA-Z0-9._ -]/g, '_') || fallback;
}

/**
 * Picks a safe local filename for an asset URL. Prefers the `filename` query parameter
 * (which carries the runtime's own naming, e.g. `LoFi_AI_Studio_00007_.png`), then the
 * URL basename, and always keeps a known extension so the Storage panel can categorise
 * the result.
 */
function filenameForAsset(url: string, index: number, spec: OutputKindSpec): string {
  let candidate = '';
  try {
    const parsed = new URL(url);
    candidate = parsed.searchParams.get('filename') ?? basename(parsed.pathname);
  } catch {
    // Not an absolute URL — fall back to the raw string.
    candidate = basename(url.split('?')[0] ?? url);
  }

  const ext = extname(candidate).toLowerCase();
  const stem = safeStem(candidate ? basename(candidate, extname(candidate)) : '', `${spec.fallbackStem}-${index}`);
  return `${stem}${spec.extensions.has(ext) ? ext : spec.fallbackExtension}`;
}

/** Studio-served URL for a file written under `outputs/<kind>/<folder>/`. */
function outputUrl(kind: OutputKind, folder: string, filename: string): string {
  return `${STUDIO_OUTPUT_URL_PREFIX}/${kind}/${encodeURIComponent(folder)}/${encodeURIComponent(filename)}`;
}

export interface PersistOutputsOptions {
  /** Generation seed, folded into the directory name for traceability. */
  seed?: number;
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Injectable for tests; defaults to now. */
  now?: Date;
}

/**
 * Downloads each asset URL into a per-generation Studio output folder for `kind` and
 * returns the Studio-served URLs.
 *
 * Archival is best-effort: an asset that cannot be downloaded keeps its original URL, so
 * a completed generation is never reported as failed because of a copy error.
 */
export async function persistOutputs(
  kind: OutputKind,
  urls: string[],
  options: PersistOutputsOptions = {},
): Promise<string[]> {
  if (urls.length === 0) return [];
  const spec = OUTPUT_KINDS[kind];
  const { seed, fetchImpl = fetch, now = new Date() } = options;
  const folder = generationFolder(now, seed);
  const targetDir = join(studioOutputsDir(), kind, folder);
  let created = false;

  const persisted: string[] = [];
  /** Only the files actually written — an asset that failed to download created nothing. */
  const archived: string[] = [];
  for (const [index, url] of urls.entries()) {
    try {
      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      const filename = filenameForAsset(url, index, spec);
      // Created on the first successful download, so a generation whose assets all fail
      // leaves no empty folder behind.
      if (!created) {
        mkdirSync(targetDir, { recursive: true });
        created = true;
      }
      writeFileSync(join(targetDir, filename), buffer);
      const studioUrl = outputUrl(kind, folder, filename);
      persisted.push(studioUrl);
      archived.push(studioUrl);
    } catch (error) {
      log.warn({ err: error }, `Failed to archive ${kind} output ${url}:`);
      persisted.push(url);
    }
  }

  announceOutputs(kind, archived);
  return persisted;
}

export interface PersistBytesOptions {
  /** Generation seed, folded into the directory name for traceability. */
  seed?: number;
  /** File extension (dot-prefixed); unknown values fall back to the kind's default. */
  extension?: string;
  /** Base filename without extension (sanitised); defaults to the kind's stem. */
  filename?: string;
  /** Injectable for tests; defaults to now. */
  now?: Date;
}

/**
 * Writes one asset that is already in memory into a per-generation Studio output folder
 * and returns the Studio-served URL.
 *
 * Runtimes that synthesize locally (Qwen3, Unsloth) return bytes rather than a URL, so
 * they take this path instead of {@link persistOutputs}.
 */
export function persistOutputBytes(
  kind: OutputKind,
  bytes: Buffer | Uint8Array,
  options: PersistBytesOptions = {},
): string {
  const spec = OUTPUT_KINDS[kind];
  const { seed, now = new Date(), filename, extension } = options;
  const folder = generationFolder(now, seed);
  const targetDir = join(studioOutputsDir(), kind, folder);
  const ext =
    extension && spec.extensions.has(extension.toLowerCase()) ? extension.toLowerCase() : spec.fallbackExtension;
  const name = `${safeStem(filename ?? spec.fallbackStem, spec.fallbackStem)}${ext}`;

  mkdirSync(targetDir, { recursive: true });
  writeFileSync(join(targetDir, name), bytes);

  const url = outputUrl(kind, folder, name);
  announceOutputs(kind, [url]);
  return url;
}
