import type { RuntimeServiceId, VectorMetric } from '@lofiaistudio/shared';
import type { FileFilter, StorageSort } from '@/stores/storageStore';
import type { StorageCategoryMeta } from './types';

/**
 * The Storage panel's tables.
 *
 * Pure data, no JSX: the icons live in `parts/shared/storageIcons.tsx`, so this
 * module stays importable by a test that only wants to assert a table.
 */

/**
 * The category pills, in the order they render.
 *
 * `other` is a real category — it is what the server's classifier returns for
 * anything without a preview (`.safetensors`, `.bin`, `.onnx`). The mock's single
 * "Code & Tensors" pill is deliberately split into `text` and `other`, because it
 * conflated two different things: source code the panel can show you, and a binary
 * blob it can only hand you.
 */
export const STORAGE_CATEGORY_ORDER: readonly FileFilter[] = [
  'all',
  'image',
  'video',
  'audio',
  'model3d',
  'json',
  'text',
  'other',
];

export const STORAGE_CATEGORY_META: Record<FileFilter, StorageCategoryMeta> = {
  all: { label: 'All', short: 'All', tone: 'accent' },
  image: { label: 'Images', short: 'Img', tone: 'accent' },
  video: { label: 'Video', short: 'Vid', tone: 'blue' },
  audio: { label: 'Audio', short: 'Aud', tone: 'amber' },
  model3d: { label: '3D', short: '3D', tone: 'green' },
  json: { label: 'JSON', short: 'JSON', tone: 'accent' },
  text: { label: 'Text & code', short: 'Txt', tone: 'muted' },
  other: { label: 'Other', short: 'Other', tone: 'muted' },
};

export const STORAGE_SORT_OPTIONS: readonly { value: StorageSort; label: string }[] = [
  { value: 'date-desc', label: 'Sort: Modified (newest)' },
  { value: 'date-asc', label: 'Sort: Modified (oldest)' },
  { value: 'name-asc', label: 'Sort: Name (A–Z)' },
  { value: 'size-desc', label: 'Sort: File size (largest)' },
];

/**
 * Which runtime *writes* a source.
 *
 * Studio's own outputs are produced by the built-in runtimes (llama.cpp,
 * transformers.js) and by the archiver, so they have no external service to be
 * online or offline — `null` says so rather than inventing a status. The other two
 * are the services the Servers panel supervises (`RUNTIME_SERVICES`), which is why
 * this is typed against `RuntimeServiceId`: a typo here is a compile error.
 */
export const SOURCE_SERVICE: Record<string, RuntimeServiceId | null> = {
  lofiaistudio: null,
  comfyui: 'comfyui',
  unsloth: 'unsloth',
};

/**
 * Where a file can be handed over, per category.
 *
 * These are the three existing cross-panel contracts (`previewImageUrl`,
 * `previewVideoUrl`, `previewModelUrl` router state) — the panels that own those
 * media types. Audio has no such contract, which is why it is absent rather than
 * offered as a button that would open a panel with nothing to show.
 */
export const HANDOFF_FOR_CATEGORY: Partial<Record<string, { view: 'image' | 'video' | '3d'; label: string }>> = {
  image: { view: 'image', label: 'Image Studio' },
  video: { view: 'video', label: 'Video Studio' },
  model3d: { view: '3d', label: '3D Studio' },
};

/** A KPI tone's theme token. */
export const KPI_TONE_COLOUR: Record<string, string> = {
  accent: 'var(--accent)',
  green: 'var(--green)',
  blue: 'var(--blue)',
  amber: 'var(--amber)',
  muted: 'var(--text-3)',
};

/**
 * How each metric reads.
 *
 * `direction` is not decoration: an L2 result is a **distance**, so a smaller number is a better
 * match, while the two similarities sort the other way. The playground prints the metric's own
 * name and which way to read it rather than presenting three numbers as if they were one scale.
 */
export const VECTOR_METRIC_META: Record<VectorMetric, { label: string; direction: 'closer' | 'higher' }> = {
  cosine: { label: 'Cosine similarity', direction: 'higher' },
  l2: { label: 'L2 distance', direction: 'closer' },
  inner: { label: 'Inner product', direction: 'higher' },
};

/** The metric choices a new collection can be built with. */
export const VECTOR_METRIC_ORDER: readonly VectorMetric[] = ['cosine', 'l2', 'inner'];

/** The chunking defaults a new collection starts with, shown as the form's initial values. */
export const VECTOR_CHUNK_DEFAULTS = {
  chunkChars: 1000,
  chunkOverlap: 100,
} as const;
