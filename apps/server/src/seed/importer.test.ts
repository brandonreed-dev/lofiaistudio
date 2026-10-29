import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { tmpdir } from 'os';
import express from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { apiRequest } from '../test-utils/transportAuth.js';

/**
 * The boot pass, and the read that reports it.
 *
 * What is worth pinning here is the **visible** half: that a bundle change leaves one activity row a
 * person can find, that a skipped file leaves one naming the file, that an install with no bundle
 * writes nothing at all on every boot — and that `GET /api/seed` serves exactly what the pass wrote.
 * The route is a read of the importer's own state, so it is tested beside it rather than in a second
 * suite with a second isolated store.
 */

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-seed-import-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { closeDatabase, dbOperations, initializeDatabase } = await import('../db/index.js');
const { importSeedBundle } = await import('./importer.js');
const { BUNDLE_DIR_ENV } = await import('../services/bundleDir.js');
const { createSeedRouter } = await import('../routes/api/seed.js');

const NOW = '2026-10-29T12:00:00.000Z';
const bundleDirs: string[] = [];
const originalBundle = process.env[BUNDLE_DIR_ENV];

/** A bundle with the given files. */
function bundle(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'lofiai-seed-bundle-'));
  bundleDirs.push(dir);
  writeFileSync(join(dir, 'bundle.json'), JSON.stringify({ name: 'test', version: 1 }));
  for (const [relPath, content] of Object.entries(files)) {
    const target = join(dir, relPath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(content));
  }
  process.env[BUNDLE_DIR_ENV] = dir;
  return dir;
}

const activity = () => dbOperations.getCollection<Record<string, unknown>>('activity');

beforeEach(() => {
  initializeDatabase();
  dbOperations.setCollection('activity', []);
  dbOperations.setCollection('skills', []);
  dbOperations.setCollection('workflows', []);
  dbOperations.setSetting('seed', { hashes: {} });
});

afterAll(() => {
  if (originalBundle === undefined) delete process.env[BUNDLE_DIR_ENV];
  else process.env[BUNDLE_DIR_ENV] = originalBundle;
  for (const dir of bundleDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  closeDatabase();
  rmSync(configDir, { recursive: true, force: true });
});

describe('importSeedBundle', () => {
  it('writes nothing at all when there is no bundle', () => {
    process.env[BUNDLE_DIR_ENV] = '';

    const report = importSeedBundle(NOW);

    expect(report).toEqual({ at: NOW, dir: null, results: [], issues: [], changed: false });
    expect(activity()).toHaveLength(0);
    expect(dbOperations.getCollection('skills')).toHaveLength(0);
  });

  it('imports the defaults and leaves one activity row saying what happened', () => {
    bundle({
      'skills/seed.text.summarize.json': {
        name: 'text.summarize',
        category: 'Text & language',
        description: 'Summarise text.',
        executionType: 'studio',
        operation: 'text.complete',
      },
    });

    const report = importSeedBundle(NOW);

    expect(report.changed).toBe(true);
    expect(dbOperations.getCollection('skills')).toHaveLength(1);
    expect(activity()).toHaveLength(1);
    expect(activity()[0]).toMatchObject({
      type: 'seed.bundle.applied',
      status: 'info',
      title: 'Default skills and workflows updated',
      entityType: 'workspace',
    });
    // The message counts what really happened rather than restating the request.
    expect(String(activity()[0]?.message)).toContain('1 imported');
  });

  it('says nothing on a boot that changed nothing', () => {
    bundle({
      'skills/seed.text.summarize.json': {
        name: 'text.summarize',
        category: 'Text & language',
        description: 'Summarise text.',
        executionType: 'studio',
        operation: 'text.complete',
      },
    });
    importSeedBundle(NOW);
    dbOperations.setCollection('activity', []);

    const report = importSeedBundle(NOW);

    expect(report.changed).toBe(false);
    expect(activity()).toHaveLength(0);
  });

  it('reports a skipped file by name, so a broken default is not invisible', () => {
    bundle({ 'skills/seed.broken.json': { category: 'Text' } });

    const report = importSeedBundle(NOW);

    expect(report.issues[0]).toMatchObject({ file: 'skills/seed.broken.json', message: 'needs a name' });
    expect(activity()).toHaveLength(1);
    expect(activity()[0]).toMatchObject({ type: 'seed.file.invalid', status: 'warning', tone: 'amber' });
    expect(String(activity()[0]?.message)).toContain('skills/seed.broken.json');
  });

  it('counts updates and skipped files in the same message', () => {
    // The summary line is the only place a person sees what the bundle did, so it names every
    // outcome rather than only the happy one.
    bundle({
      'skills/seed.text.summarize.json': {
        name: 'text.summarize',
        category: 'Text & language',
        description: 'Summarise text.',
        executionType: 'studio',
        operation: 'text.complete',
      },
    });
    importSeedBundle(NOW);
    dbOperations.setCollection('activity', []);

    bundle({
      'skills/seed.text.summarize.json': {
        name: 'text.summarize',
        category: 'Text & language',
        description: 'Summarise text in five bullets.',
        executionType: 'studio',
        operation: 'text.complete',
      },
      'skills/seed.broken.json': { category: 'Text' },
    });
    const report = importSeedBundle(NOW);

    expect(report.results[0]?.outcome).toBe('updated');
    const summary = activity().find((row) => row.type === 'seed.bundle.applied');
    expect(String(summary?.message)).toContain('1 updated');
    expect(String(summary?.message)).toContain('1 skipped');
  });
});

describe('GET /api/seed', () => {
  const app = express();
  app.use('/api/seed', createSeedRouter());

  const skillFile = {
    name: 'text.summarize',
    category: 'Text & language',
    description: 'Summarise text.',
    executionType: 'studio',
    operation: 'text.complete',
  };

  it('says bundling is off when there is no bundle, rather than showing an empty report', async () => {
    process.env[BUNDLE_DIR_ENV] = '';

    const res = await apiRequest(app).get('/api/seed').expect(200);

    expect(res.body.data).toMatchObject({ enabled: false, dir: null, report: null });
  });

  it('serves the last run once a bundle has been applied', async () => {
    const dir = bundle({ 'skills/seed.text.summarize.json': skillFile });

    importSeedBundle(NOW);
    const res = await apiRequest(app).get('/api/seed').expect(200);

    expect(res.body.data.enabled).toBe(true);
    expect(res.body.data.dir).toBe(dir);
    expect(res.body.data.report.results).toEqual([{ kind: 'skill', id: 'seed.text.summarize', outcome: 'imported' }]);
  });
});
