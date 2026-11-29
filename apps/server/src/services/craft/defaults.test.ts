import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { craftDefaultRoot } from './defaults.js';

/**
 * The Craft default grant root: the Studio's configured outputs folder.
 */
let root: string;
const previousConfig = process.env['LOFIAISTUDIO_CONFIG_DIR'];
const previousData = process.env['LOFIAISTUDIO_DATA_DIR'];

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'lofi-craft-defaults-'));
  // The media root wins over the master override, so clear it to make the test's root authoritative.
  delete process.env['LOFIAISTUDIO_DATA_DIR'];
  process.env['LOFIAISTUDIO_CONFIG_DIR'] = root;
});

afterAll(async () => {
  if (previousConfig === undefined) delete process.env['LOFIAISTUDIO_CONFIG_DIR'];
  else process.env['LOFIAISTUDIO_CONFIG_DIR'] = previousConfig;
  if (previousData === undefined) delete process.env['LOFIAISTUDIO_DATA_DIR'];
  else process.env['LOFIAISTUDIO_DATA_DIR'] = previousData;
  await cleanupIsolatedStore(root);
});

describe('craftDefaultRoot', () => {
  it('uses the configured outputs folder', () => {
    expect(craftDefaultRoot('wordcraft')).toBe(join(root, 'outputs'));
    expect(craftDefaultRoot('photocraft')).toBe(join(root, 'outputs'));
  });

  it('returns nothing for an app whose contract takes no folder grant', () => {
    // CADCraft's contract is `grants: { kind: 'none' }`; Craft Anything takes a working folder.
    expect(craftDefaultRoot('cadcraft')).toBeUndefined();
  });
});
