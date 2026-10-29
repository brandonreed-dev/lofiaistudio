import { join } from 'path';
import { defaultModelsRoot } from './paths.js';
import { bundleSubdir } from './bundleDir.js';
import { appSettingsRepository } from './repositories/index.js';

/**
 * Where managed model weights live.
 *
 * The models root is the one directory that is worth moving on its own: it can
 * hold many GB of weights while the rest of the install stays small. It is
 * resolved in this order:
 *
 *  1. `LOFIAISTUDIO_MODELS_DIR` — operator/CI override.
 *  2. the `modelsDir` app setting — what the Settings panel writes.
 *  3. `<media root>/models` — the default (`~/.lofiaistudio/models`).
 *
 * Unlike the store location this *can* be a stored setting, because the store no
 * longer lives inside the models tree.
 *
 * Resolution is lazy (evaluated per call), so changing the setting takes effect
 * for the next download without a restart. The built-in engines (llama.cpp,
 * transformers.js) capture their directory when the adapter registry is built,
 * so they pick up a change on the next server start.
 */

/** Env var that pins the models root. */
export const MODELS_DIR_ENV = 'LOFIAISTUDIO_MODELS_DIR';

/** The effective models root, without any modality subdirectory. */
export function modelsRoot(): string {
  const override = process.env[MODELS_DIR_ENV]?.trim();
  if (override) return override;

  const configured = appSettingsRepository.get()?.modelsDir?.trim();
  if (configured) return configured;

  return defaultModelsRoot();
}

/** The effective directory for one modality's weights (e.g. `text`, `audio`). */
export function modelsDirFor(modality: string): string {
  return join(modelsRoot(), modality);
}

/**
 * Every directory a modality's weights may live in, **primary first**.
 *
 * The second entry is the shipped bundle's `models/<modality>` (`defaults/models/text`), when there
 * is a bundle at all. The built-in engines scan both and let the primary win on a name collision, so
 * a default model works on a fresh install while a copy somebody downloaded still shadows it.
 *
 * A second root rather than a copy or a link: weights are gigabytes, copying them doubles the disk
 * cost on every boot, and linking them needs privileges on Windows.
 */
export function modelsRootsFor(modality: string): string[] {
  const primary = modelsDirFor(modality);
  const bundledRoot = bundleSubdir('models');
  if (!bundledRoot) return [primary];
  const bundled = join(bundledRoot, modality);
  // A bundle that *is* the primary (an operator pointing both at one tree) must not be scanned twice.
  return bundled === primary ? [primary] : [primary, bundled];
}
