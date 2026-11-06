import { mkdirSync, mkdtempSync, rmSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Where Unsloth Desktop keeps its generated media.
 *
 * The Storage panel's `unsloth` source browses `<studio root>`, and a wrong root is an empty
 * gallery rather than an error. Two details are worth pinning: an override counts **only when it
 * exists** (a stale env var must not hide a working install), and a directory is recognised as a
 * studio root by the presence of any of `images`/`videos`/`audio` — not by its name.
 */
const ORIGINAL_ENV = { ...process.env };

let scratch: string | null = null;

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  if (scratch) {
    rmSync(scratch, { recursive: true, force: true });
    scratch = null;
  }
});

function tempDir(): string {
  scratch ??= mkdtempSync(join(tmpdir(), 'lofi-unsloth-paths-'));
  return scratch;
}

/** A fresh import, so the module re-reads the environment. */
async function paths() {
  vi.resetModules();
  return import('./unslothPaths.js');
}

describe('resolveUnslothStudioRoot', () => {
  it('takes an env override that exists', async () => {
    const root = join(tempDir(), 'studio');
    mkdirSync(root, { recursive: true });
    process.env.UNSLOTH_STUDIO_ROOT = root;

    const { resolveUnslothStudioRoot } = await paths();

    expect(resolveUnslothStudioRoot()).toBe(root);
  });

  it('accepts the legacy UNSLOTH_ROOT spelling', async () => {
    const root = join(tempDir(), 'legacy-studio');
    mkdirSync(root, { recursive: true });
    delete process.env.UNSLOTH_STUDIO_ROOT;
    process.env.UNSLOTH_ROOT = root;

    const { resolveUnslothStudioRoot } = await paths();

    expect(resolveUnslothStudioRoot()).toBe(root);
  });

  it('ignores an override that does not exist, and answers the default root', async () => {
    process.env.UNSLOTH_STUDIO_ROOT = join(tempDir(), 'absent');
    delete process.env.UNSLOTH_ROOT;

    const { resolveUnslothStudioRoot } = await paths();

    // `~/.unsloth/studio` is the documented default, and is answered even when nothing is there
    // yet — the panel says "not written yet" rather than pointing at an empty string.
    expect(resolveUnslothStudioRoot()).toBe(join(homedir(), '.unsloth', 'studio'));
  });

  it('re-exports dirname so callers can build sibling paths', async () => {
    const { dirname } = await paths();

    expect(typeof dirname).toBe('function');
  });
});
