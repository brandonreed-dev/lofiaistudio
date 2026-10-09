import { existsSync, mkdtempSync, rmSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { configDir, dbPath, defaultModelsDir, ensureDir, outputsDir } from './paths.js';

/**
 * `services/paths.ts` becomes the single source of truth for every on-disk
 * directory. The override is load-bearing (the test harness and operators rely
 * on it), and resolution must stay lazy so the `env-paths` default + migration
 * can be swapped in later without touching call sites.
 */
describe('services/paths', () => {
  const originalConfigDir = process.env.LOFIAISTUDIO_CONFIG_DIR;

  afterEach(() => {
    if (originalConfigDir === undefined) delete process.env.LOFIAISTUDIO_CONFIG_DIR;
    else process.env.LOFIAISTUDIO_CONFIG_DIR = originalConfigDir;
  });

  it('prefers LOFIAISTUDIO_CONFIG_DIR and derives every sub-path from it', () => {
    const override = join(tmpdir(), 'lofiai-paths-override');
    process.env.LOFIAISTUDIO_CONFIG_DIR = override;

    expect(configDir()).toBe(override);
    expect(dbPath()).toBe(join(override, 'lofiaistudio.json'));
    expect(outputsDir()).toBe(join(override, 'outputs'));
    expect(defaultModelsDir('text')).toBe(join(override, 'models', 'text'));
    expect(defaultModelsDir('audio')).toBe(join(override, 'models', 'audio'));
  });

  it('falls back to ~/.lofiaistudio', () => {
    delete process.env.LOFIAISTUDIO_CONFIG_DIR;
    expect(configDir()).toBe(join(homedir(), '.lofiaistudio'));
  });

  it('ignores an empty or whitespace-only override', () => {
    process.env.LOFIAISTUDIO_CONFIG_DIR = '   ';
    expect(configDir()).toBe(join(homedir(), '.lofiaistudio'));
  });

  it('re-reads the env var on every call (lazy resolution)', () => {
    process.env.LOFIAISTUDIO_CONFIG_DIR = join(tmpdir(), 'lofiai-paths-first');
    expect(configDir()).toBe(join(tmpdir(), 'lofiai-paths-first'));

    process.env.LOFIAISTUDIO_CONFIG_DIR = join(tmpdir(), 'lofiai-paths-second');
    expect(configDir()).toBe(join(tmpdir(), 'lofiai-paths-second'));
  });

  it('ensureDir creates missing directories recursively and is idempotent', () => {
    const root = mkdtempSync(join(tmpdir(), 'lofiai-paths-'));
    const nested = join(root, 'nested', 'deeper');

    expect(existsSync(nested)).toBe(false);
    expect(ensureDir(nested)).toBe(nested);
    expect(existsSync(nested)).toBe(true);
    // A second call must not throw.
    expect(ensureDir(nested)).toBe(nested);

    rmSync(root, { recursive: true, force: true });
  });
});
