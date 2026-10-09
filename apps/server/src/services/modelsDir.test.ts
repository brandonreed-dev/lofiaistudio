import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';

/**
 * `services/modelsDir.ts` resolves the models root. It is the one directory
 * worth relocating on its own (multi-GB weights), so precedence matters:
 * env var -> `modelsDir` setting -> `<media root>/models`.
 */

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-models-dir-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { MODELS_DIR_ENV, modelsDirFor, modelsRoot } = await import('./modelsDir.js');
const { defaultModelsRoot } = await import('./paths.js');
const { dbOperations } = await import('../db/index.js');

const ENV_KEY = 'LOFIAISTUDIO_MODELS_DIR';
const setConfiguredRoot = (value?: string) =>
  dbOperations.setSetting('app', value === undefined ? {} : { modelsDir: value });

describe('services/modelsDir', () => {
  const originalEnv = process.env[ENV_KEY];

  afterEach(() => {
    if (originalEnv === undefined) delete process.env[ENV_KEY];
    else process.env[ENV_KEY] = originalEnv;
    setConfiguredRoot(undefined);
  });

  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  it('exports the env var name it honours', () => {
    expect(MODELS_DIR_ENV).toBe(ENV_KEY);
  });

  it('defaults to <media root>/models', () => {
    delete process.env[ENV_KEY];
    setConfiguredRoot(undefined);

    expect(modelsRoot()).toBe(defaultModelsRoot());
    expect(modelsRoot()).toBe(join(configDir, 'models'));
  });

  it('appends the modality to the resolved root', () => {
    delete process.env[ENV_KEY];
    setConfiguredRoot(undefined);

    expect(modelsDirFor('text')).toBe(join(configDir, 'models', 'text'));
    expect(modelsDirFor('audio')).toBe(join(configDir, 'models', 'audio'));
  });

  it('uses the modelsDir setting when no env var is set', () => {
    delete process.env[ENV_KEY];
    const configured = join(tmpdir(), 'lofiai-models-configured');
    setConfiguredRoot(configured);

    expect(modelsRoot()).toBe(configured);
    expect(modelsDirFor('text')).toBe(join(configured, 'text'));
  });

  it('lets the env var win over the setting', () => {
    const fromEnv = join(tmpdir(), 'lofiai-models-env');
    process.env[ENV_KEY] = fromEnv;
    setConfiguredRoot(join(tmpdir(), 'lofiai-models-configured'));

    expect(modelsRoot()).toBe(fromEnv);
  });

  it('ignores blank env and setting values', () => {
    process.env[ENV_KEY] = '   ';
    setConfiguredRoot('  ');

    expect(modelsRoot()).toBe(defaultModelsRoot());
  });

  it('picks up a setting change without restarting (lazy resolution)', () => {
    delete process.env[ENV_KEY];
    const first = join(tmpdir(), 'lofiai-models-first');
    const second = join(tmpdir(), 'lofiai-models-second');

    setConfiguredRoot(first);
    expect(modelsRoot()).toBe(first);

    setConfiguredRoot(second);
    expect(modelsRoot()).toBe(second);
  });
});
