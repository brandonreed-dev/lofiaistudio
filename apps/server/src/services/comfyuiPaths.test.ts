import { mkdirSync, mkdtempSync, rmSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Where ComfyUI lives on this machine.
 *
 * Three features read the filesystem rather than the HTTP surface — the Storage panel's output
 * source, the workflow library's saved JSONs, and the 3D/video runners' bundled graphs — so a wrong
 * root is not a cosmetic bug: it is an empty gallery and a workflow that cannot load.
 *
 * The rule is env override → first candidate with an `output/` directory → first candidate. The
 * "override wins *only if it exists*" detail is what stops a stale `COMFYUI_ROOT` from hiding a
 * working install.
 */
const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.resetModules();
});

let scratch: string | null = null;

/** A temp directory that the suite owns. */
function tempDir(): string {
  scratch ??= mkdtempSync(join(tmpdir(), 'lofi-comfy-paths-'));
  return scratch;
}

afterEach(() => {
  if (scratch) {
    rmSync(scratch, { recursive: true, force: true });
    scratch = null;
  }
});

/** A fresh import, so the module re-reads the environment. */
async function paths() {
  vi.resetModules();
  return import('./comfyuiPaths.js');
}

describe('resolveComfyUIRoot', () => {
  it('takes an env override that exists', async () => {
    const root = join(tempDir(), 'portable-comfy');
    mkdirSync(join(root, 'output'), { recursive: true });
    process.env.COMFYUI_ROOT = root;

    const { resolveComfyUIRoot, resolveComfyUIOutputDir } = await paths();

    expect(resolveComfyUIRoot()).toBe(root);
    expect(resolveComfyUIOutputDir()).toBe(join(root, 'output'));
  });

  it('accepts the legacy COMFYUI_PATH spelling', async () => {
    const root = join(tempDir(), 'legacy-comfy');
    mkdirSync(join(root, 'output'), { recursive: true });
    delete process.env.COMFYUI_ROOT;
    process.env.COMFYUI_PATH = root;

    const { resolveComfyUIRoot } = await paths();

    expect(resolveComfyUIRoot()).toBe(root);
  });

  it('ignores an override that does not exist, and falls back to the first candidate', async () => {
    // A stale env var must not hide a real install — and with no install at all, the first
    // candidate is answered rather than an empty string, so the panel has somewhere to point.
    process.env.COMFYUI_ROOT = join(tempDir(), 'nope');
    delete process.env.COMFYUI_PATH;

    const { resolveComfyUIRoot } = await paths();

    expect(resolveComfyUIRoot()).toBe(join(homedir(), 'AppData', 'Local', 'Comfy-Desktop', 'ComfyUI-Shared'));
  });

  it('builds the workflow-library directory beside the output directory', async () => {
    const root = join(tempDir(), 'comfy');
    mkdirSync(join(root, 'output'), { recursive: true });
    process.env.COMFYUI_ROOT = root;

    const { resolveComfyUIUserWorkflowsDir } = await paths();

    expect(resolveComfyUIUserWorkflowsDir()).toBe(join(root, 'user', 'default', 'workflows'));
  });

  it('exports an output candidate per root, in the same order', async () => {
    const { COMFYUI_OUTPUT_ALTERNATES, resolveComfyUIRoot } = await paths();

    expect(COMFYUI_OUTPUT_ALTERNATES).toHaveLength(4);
    // Each alternate is its root plus `output`; the first root is the fallback answer above.
    expect(COMFYUI_OUTPUT_ALTERNATES[0]).toBe(join(resolveComfyUIRoot(), 'output'));
  });
});
