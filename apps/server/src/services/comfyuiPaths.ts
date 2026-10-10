import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { homedir } from 'os';

/**
 * Locates the local ComfyUI installation root.
 *
 * The Studio talks to ComfyUI over HTTP for generation, but two features need
 * the filesystem directly: the Storage panel (output directory) and the
 * ComfyUI workflow library (saved workflow JSONs under
 * `user/default/workflows/`). Common install layouts are probed in order —
 * Windows paths first, matching this machine's setup.
 */

/** Common ComfyUI root directories, most-likely first. */
const COMFYUI_ROOT_CANDIDATES = [
  join(homedir(), 'AppData', 'Local', 'Comfy-Desktop', 'ComfyUI-Shared'),
  join(homedir(), 'Documents', 'ComfyUI'),
  join(homedir(), 'ComfyUI'),
  join(homedir(), 'AppData', 'Local', 'ComfyUI'),
] as const;

/** An env override wins (some users run portable/custom installs). */
function rootFromEnv(): string | null {
  const override = process.env.COMFYUI_ROOT ?? process.env.COMFYUI_PATH;
  return override && existsSync(override) ? override : null;
}

/**
 * The ComfyUI installation root (the directory that contains `output/`,
 * `user/`, `models/`, …), or the first candidate when none exists yet.
 */
export function resolveComfyUIRoot(): string {
  const override = rootFromEnv();
  if (override) return override;
  const found = COMFYUI_ROOT_CANDIDATES.find((p) => existsSync(join(p, 'output')));
  return found ?? COMFYUI_ROOT_CANDIDATES[0];
}

/** Directory ComfyUI writes generated assets to (the Storage panel source). */
export function resolveComfyUIOutputDir(): string {
  return join(resolveComfyUIRoot(), 'output');
}

/** Directory where ComfyUI persists user-saved workflow JSONs. */
export function resolveComfyUIUserWorkflowsDir(): string {
  return join(resolveComfyUIRoot(), 'user', 'default', 'workflows');
}

/** Kept for the historical import in storage.ts (output-dir based probe). */
export const COMFYUI_OUTPUT_ALTERNATES = COMFYUI_ROOT_CANDIDATES.map((root) => join(root, 'output'));

/** Re-exported so callers can build sibling paths (e.g. `dirname(output)`). */
export { dirname };
