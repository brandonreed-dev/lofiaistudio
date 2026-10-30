import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { tmpdir } from 'os';
import { afterEach, describe, expect, it } from 'vitest';
import { STUDIO_OPERATION_ORDER } from '@lofiaistudio/shared';
import { BUNDLE_DIR_ENV } from '../services/bundleDir.js';
import { readBundle } from './bundleLoader.js';

/**
 * The bundle loader.
 *
 * Parse-and-validate only, so every rule here is about **what is refused** rather than what is
 * stored: a default that cannot be written by the panel must not be written by a file either, and a
 * file that cannot be trusted is skipped with a reason instead of half-loading.
 */

const NOW = '2026-10-29T12:00:00.000Z';
const tempDirs: string[] = [];
const original = process.env[BUNDLE_DIR_ENV];

/** A bundle directory holding the marker plus the given files, keyed by relative path. */
function bundle(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'lofiai-bundle-'));
  tempDirs.push(dir);
  writeFileSync(join(dir, 'bundle.json'), JSON.stringify({ name: 'test bundle', version: 1 }));

  for (const [relPath, content] of Object.entries(files)) {
    const target = join(dir, relPath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, typeof content === 'string' ? content : JSON.stringify(content));
  }

  process.env[BUNDLE_DIR_ENV] = dir;
  return dir;
}

/** A minimal valid skill file body. */
function skillFile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'text.summarize',
    category: 'Text & language',
    description: 'Summarise text.',
    cost: 'Free',
    executionType: 'studio',
    operation: 'text.complete',
    ...overrides,
  };
}

/** A minimal valid workflow: one trigger and one note, connected. */
function workflowFile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Runtime Health Check',
    description: 'Records a readiness check.',
    category: 'General',
    nodes: [
      { id: 'n1', type: 'trigger.manual', label: 'Manual', x: 80, y: 120, config: {} },
      { id: 'n2', type: 'output.note', label: 'Note', x: 380, y: 120, config: { note: 'ok' } },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
    ...overrides,
  };
}

afterEach(() => {
  if (original === undefined) delete process.env[BUNDLE_DIR_ENV];
  else process.env[BUNDLE_DIR_ENV] = original;
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('readBundle', () => {
  it('reads a skill file into a seeded skill', () => {
    bundle({ 'skills/seed.text.summarize.json': skillFile() });

    const content = readBundle(NOW);

    expect(content.issues).toEqual([]);
    expect(content.skills).toHaveLength(1);
    expect(content.skills[0]).toMatchObject({
      id: 'seed.text.summarize',
      name: 'text.summarize',
      category: 'Text & language',
      executionType: 'studio',
      operation: 'text.complete',
      enabled: true,
      // Written by the loader, never by the file.
      source: 'seed',
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('reads a workflow file with its nodes and edges', () => {
    bundle({ 'workflows/seed.workflow.health.json': workflowFile() });

    const content = readBundle(NOW);

    expect(content.issues).toEqual([]);
    expect(content.workflows[0]).toMatchObject({ id: 'seed.workflow.health', name: 'Runtime Health Check' });
    expect(content.workflows[0]?.nodes).toHaveLength(2);
    expect(content.workflows[0]?.edges).toEqual([{ id: 'e1', from: 'n1', to: 'n2' }]);
  });

  it('is the empty answer when there is no bundle at all', () => {
    process.env[BUNDLE_DIR_ENV] = '';

    expect(readBundle(NOW)).toEqual({ dir: null, skills: [], workflows: [], issues: [] });
  });

  it('refuses a file whose id is not in the seed namespace', () => {
    // The prefix is the safety property: a bundle file cannot name a row a user created.
    bundle({ 'skills/text.summarize.json': skillFile() });

    const content = readBundle(NOW);

    expect(content.skills).toEqual([]);
    expect(content.issues[0]).toMatchObject({ file: 'skills/text.summarize.json' });
    expect(content.issues[0]?.message).toContain('must start with "seed."');
  });

  it('applies the route validator, so a default cannot be saved that a user could not be', () => {
    bundle({ 'skills/seed.broken.json': skillFile({ executionType: 'studio', operation: undefined }) });

    const content = readBundle(NOW);

    expect(content.skills).toEqual([]);
    expect(content.issues[0]?.message).toBe(
      'a studio skill needs an operation (one of: text.complete, image.generate, audio.transcribe, voice.speak, board.create_task, board.update_task, calendar.create_event, calendar.list, inbox.recent, channel.post_message, knowledge.search, knowledge.index_folder, studio.runtime_status, studio.storage_report, studio.search_activity, studio.run_workflow)',
    );
  });

  it('refuses an id claimed by two files', () => {
    bundle({
      'skills/seed.dup.json': skillFile(),
      'workflows/seed.dup.json': workflowFile(),
    });

    const content = readBundle(NOW);

    expect(content.skills).toHaveLength(1);
    expect(content.issues).toEqual([{ file: 'workflows/seed.dup.json', message: 'duplicate id "seed.dup"' }]);
  });

  it('skips a file that is not valid JSON', () => {
    bundle({ 'skills/seed.bad.json': '{ "name": ' });

    expect(readBundle(NOW).issues[0]?.message).toContain('is not valid JSON');
  });

  it('refuses a workflow node type this build cannot draw', () => {
    bundle({
      'workflows/seed.workflow.bad.json': workflowFile({
        nodes: [{ id: 'n1', type: 'model.hologram', label: 'Nope', x: 0, y: 0, config: {} }],
        edges: [],
      }),
    });

    expect(readBundle(NOW).issues[0]?.message).toBe('node n1 has an unknown type "model.hologram"');
  });

  it('refuses a workflow edge that names a node which does not exist', () => {
    bundle({
      'workflows/seed.workflow.dangling.json': workflowFile({
        edges: [{ id: 'e1', from: 'n1', to: 'ghost' }],
      }),
    });

    expect(readBundle(NOW).issues[0]?.message).toBe('edge 0 ends at unknown node "ghost"');
  });

  it('refuses a workflow with no nodes, and one whose nodes have no coordinates', () => {
    // A node without x/y renders stacked at the origin, so the file is refused rather than repaired.
    bundle({ 'workflows/seed.workflow.empty.json': workflowFile({ nodes: [], edges: [] }) });
    expect(readBundle(NOW).issues[0]?.message).toBe('needs at least one node');
  });

  it('reports every file it skipped, not just the first', () => {
    bundle({
      'skills/seed.ok.json': skillFile(),
      'skills/seed.no-name.json': skillFile({ name: '' }),
      'skills/seed.no-category.json': skillFile({ category: '' }),
    });

    const content = readBundle(NOW);

    expect(content.skills).toHaveLength(1);
    expect(content.issues.map((issue) => issue.file).sort()).toEqual([
      'skills/seed.no-category.json',
      'skills/seed.no-name.json',
    ]);
  });

  it('is empty, not broken, when the bundle has no skills or workflows folder', () => {
    // A bundle that ships nothing yet is a normal state: the folders are created by the author.
    bundle({ 'README.md': '# nothing yet' });

    expect(readBundle(NOW)).toEqual({ dir: expect.any(String), skills: [], workflows: [], issues: [] });
  });

  it('refuses a file that holds an array instead of an object', () => {
    bundle({ 'skills/seed.array.json': [{ name: 'x' }] });

    expect(readBundle(NOW).issues[0]?.message).toBe('must hold a JSON object');
  });

  it('refuses a workflow whose edges are not a list, and a node without an id', () => {
    bundle({ 'workflows/seed.workflow.bad-edges.json': workflowFile({ edges: 'nope' }) });
    expect(readBundle(NOW).issues[0]?.message).toBe('edges must be an array');
  });

  it('refuses a node with no id, and one with no coordinates', () => {
    bundle({
      'workflows/seed.workflow.no-id.json': workflowFile({
        nodes: [{ type: 'trigger.manual', x: 0, y: 0 }],
        edges: [],
      }),
    });
    expect(readBundle(NOW).issues[0]?.message).toBe('node 0 has no id');

    // A node with no x/y would render stacked at the origin, so it is refused rather than repaired.
    bundle({
      'workflows/seed.workflow.no-coords.json': workflowFile({
        nodes: [{ id: 'n1', type: 'trigger.manual' }],
        edges: [],
      }),
    });
    expect(readBundle(NOW).issues[0]?.message).toBe('node n1 needs numeric x/y coordinates');
  });

  it('refuses a skill node that points outside the bundle', () => {
    // A default workflow may only use a default skill: anything else is a node that records a skip
    // on every run, which looks wired up and does nothing.
    bundle({
      'workflows/seed.workflow.dangling-skill.json': workflowFile({
        nodes: [{ id: 'n1', type: 'skill', label: 'Status', x: 0, y: 0, config: { skillId: 'skill-from-a-panel' } }],
        edges: [],
      }),
    });

    expect(readBundle(NOW).issues[0]?.message).toBe(
      'node n1 points at skill "skill-from-a-panel", which is not in this bundle',
    );
  });

  it('accepts a skill node that points at a skill in the same bundle', () => {
    bundle({
      'skills/seed.studio.runtime-status.json': skillFile({
        name: 'studio.runtime_status',
        category: 'Studio',
        operation: 'studio.runtime_status',
      }),
      'workflows/seed.workflow.health.json': workflowFile({
        nodes: [
          { id: 'n1', type: 'trigger.manual', label: 'Manual', x: 0, y: 0, config: {} },
          { id: 'n2', type: 'skill', label: 'Status', x: 100, y: 0, config: { skillId: 'seed.studio.runtime-status' } },
        ],
        edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
      }),
    });

    const content = readBundle(NOW);

    expect(content.issues).toEqual([]);
    expect(content.workflows[0]?.nodes[1]?.config).toEqual({ skillId: 'seed.studio.runtime-status' });
  });
});

describe('the bundle this repository ships', () => {
  it('parses with no issues, and carries the defaults a new install gets', () => {
    // The one test that fails when a shipped default file has a typo: every file here is authored by
    // hand, and a skipped one is invisible in the app except as an Activity row.
    delete process.env[BUNDLE_DIR_ENV];

    const content = readBundle(NOW);

    expect(content.issues).toEqual([]);
    expect(content.skills.length).toBeGreaterThanOrEqual(10);
    expect(content.workflows.length).toBeGreaterThanOrEqual(1);
    // Every id is in the seed namespace, so none of them can collide with a row a user made.
    for (const entity of [...content.skills, ...content.workflows]) {
      expect(entity.id.startsWith('seed.')).toBe(true);
    }
  });

  it('ships a skill for every studio operation that can stand alone', () => {
    // The invariant the bundle exists to keep: the server's operation table and the shipped content
    // describe the same feature set. `text.complete` is the exception because it is the raw prompt
    // operation — it is reached through the skills built on it (`ai.ask`, `text.summarize`, …), so a
    // skill of its own would be a skill that only says "send a prompt".
    delete process.env[BUNDLE_DIR_ENV];

    const content = readBundle(NOW);
    const covered = new Set(content.skills.map((skill) => skill.operation).filter(Boolean));
    const missing = STUDIO_OPERATION_ORDER.filter(
      (operation) => operation !== 'text.complete' && !covered.has(operation),
    );

    expect(missing).toEqual([]);
  });
});
