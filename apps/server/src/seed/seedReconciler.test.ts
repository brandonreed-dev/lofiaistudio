import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Skill } from '@lofiaistudio/shared';

/**
 * The reconciliation rules.
 *
 * This is the part of the bundle that can destroy a person's work if it is wrong, so each outcome is
 * pinned against a **real** store: imported, unchanged, updated, kept-local-edits, removed-locally.
 * The store is isolated per file, the same way `db/index.test.ts` isolates it.
 */

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-seed-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
// No real bundle: this suite supplies its content directly.
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const { closeDatabase, dbOperations, initializeDatabase } = await import('../db/index.js');
const { readSeedState, reconcileBundle } = await import('./seedReconciler.js');
const { skillRepository } = await import('../services/repositories/index.js');

const NOW = '2026-10-29T12:00:00.000Z';

function seedSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'seed.text.summarize',
    name: 'text.summarize',
    category: 'Text & language',
    description: 'Summarise text.',
    cost: 'Free',
    enabled: true,
    executionType: 'studio',
    operation: 'text.complete',
    source: 'seed',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** A bundle holding one skill (and optionally one workflow). */
function content(skill: Skill = seedSkill(), issues: Array<{ file: string; message: string }> = []) {
  return { dir: '/bundle', skills: [skill], workflows: [], issues };
}

beforeAll(() => {
  initializeDatabase();
});

beforeEach(() => {
  dbOperations.setCollection('skills', []);
  dbOperations.setCollection('workflows', []);
  dbOperations.setSetting('seed', { hashes: {} });
});

afterAll(() => {
  closeDatabase();
  rmSync(configDir, { recursive: true, force: true });
});

describe('reconcileBundle', () => {
  it('imports a default that is not in the store and records its hash', () => {
    const report = reconcileBundle(content() as never, NOW);

    expect(report.results).toEqual([{ kind: 'skill', id: 'seed.text.summarize', outcome: 'imported' }]);
    expect(report.changed).toBe(true);
    expect(skillRepository.list()).toHaveLength(1);
    expect(readSeedState().hashes['seed.text.summarize']).toBeDefined();
  });

  it('does nothing on the second boot with the same file', () => {
    reconcileBundle(content() as never, NOW);

    const report = reconcileBundle(content() as never, NOW);

    expect(report.results[0]?.outcome).toBe('unchanged');
    expect(report.changed).toBe(false);
    expect(skillRepository.list()).toHaveLength(1);
  });

  it('updates the row when the file changed, because nobody has touched it', () => {
    reconcileBundle(content() as never, NOW);

    const report = reconcileBundle(content(seedSkill({ description: 'Summarise in five bullets.' })) as never, NOW);

    expect(report.results[0]?.outcome).toBe('updated');
    expect(skillRepository.list()[0]?.description).toBe('Summarise in five bullets.');
  });

  it('leaves a row the user edited alone, and says so', () => {
    reconcileBundle(content() as never, NOW);
    // The panel's own write path: the stored row no longer matches what the loader wrote.
    skillRepository.update('seed.text.summarize', { description: 'Mine, thanks.' });

    const report = reconcileBundle(content(seedSkill({ description: 'Summarise in five bullets.' })) as never, NOW);

    expect(report.results[0]?.outcome).toBe('kept-local-edits');
    expect(skillRepository.list()[0]?.description).toBe('Mine, thanks.');
  });

  it('does not resurrect a default the user deleted', () => {
    // The recorded hash is the tombstone: without it "never imported" and "deleted" look identical.
    reconcileBundle(content() as never, NOW);
    skillRepository.remove('seed.text.summarize');

    const report = reconcileBundle(content() as never, NOW);

    expect(report.results[0]?.outcome).toBe('removed-locally');
    expect(skillRepository.list()).toHaveLength(0);
  });

  it('carries the loader’s issues into the report and still applies the rest', () => {
    const report = reconcileBundle(
      content(seedSkill(), [{ file: 'skills/seed.bad.json', message: 'nope' }]) as never,
      NOW,
    );

    expect(report.issues).toEqual([{ file: 'skills/seed.bad.json', message: 'nope' }]);
    expect(skillRepository.list()).toHaveLength(1);
  });

  it('fingerprints content, not timestamps, so a re-read is not a change', () => {
    reconcileBundle(content() as never, NOW);

    // The same skill with different timestamps: nothing a person edited, so nothing to rewrite.
    const later = seedSkill({ createdAt: '2030-01-01T00:00:00.000Z', updatedAt: '2030-01-01T00:00:00.000Z' });
    const report = reconcileBundle(content(later) as never, NOW);

    expect(report.results[0]?.outcome).toBe('unchanged');
  });
});
