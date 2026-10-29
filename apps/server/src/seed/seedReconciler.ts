import { createHash } from 'node:crypto';
import type { Skill, Workflow } from '@lofiaistudio/shared';
import { defined, type Patch } from '@lofiaistudio/shared';
import { createLogger } from '../services/logger.js';
import { settingsRepository, skillRepository, workflowRepository } from '../services/repositories/index.js';
import type { BundleContent, BundleIssue } from './bundleLoader.js';

const log = createLogger('bundle');

/**
 * Decide what each default file does to the store — and remember what it decided.
 *
 * The problem this solves is that a bundle file and the panel can both write the same collection.
 * The rule that keeps them from fighting is a **content hash per entity**, recorded when the loader
 * wrote the row:
 *
 * | id in the store | recorded hash | what happens |
 * | --- | --- | --- |
 * | absent | absent | **imported** — the file creates it |
 * | absent | present | **removed-locally** — we wrote it once and it was deleted, so it stays deleted |
 * | present | equal to the row | **updated** when the file changed, otherwise **unchanged** |
 * | present | different | **kept-local-edits** — somebody edited it, so the bundle stops managing it |
 *
 * The recorded hash doubles as the **tombstone**: it is the only way to tell "never imported" from
 * "imported and then deleted by the user", and re-creating a row somebody deleted is the one thing a
 * default must never do.
 *
 * Why a hash and not `updatedAt`: `collectionRepository.update` does not stamp that field — the
 * caller does — so it is not a reliable "has anyone touched this" signal. Why a hash and not the
 * file's mtime: a checkout touches every file without changing any.
 */

/** What the reconciler did with one entity. */
export type SeedOutcome = 'imported' | 'updated' | 'unchanged' | 'kept-local-edits' | 'removed-locally';

export interface SeedResult {
  kind: 'skill' | 'workflow';
  id: string;
  outcome: SeedOutcome;
}

/** The persisted record: the hashes we wrote, and the last report so a route can serve it. */
export interface SeedState {
  hashes: Record<string, string>;
  lastRun?: { at: string; dir: string | null; results: SeedResult[]; issues: BundleIssue[] };
}

export interface SeedReport {
  at: string;
  dir: string | null;
  results: SeedResult[];
  issues: BundleIssue[];
  /** `false` when the bundle was already in step, so the caller can stay quiet. */
  changed: boolean;
}

const SEED_STATE_KEY = 'seed';

/** The stored seed state, or an empty one. Internal state, so a keyed setting rather than `AppSettings`. */
export function readSeedState(): SeedState {
  const stored = settingsRepository.get<Partial<SeedState>>(SEED_STATE_KEY);
  return { hashes: stored?.hashes ?? {}, ...(stored?.lastRun ? { lastRun: stored.lastRun } : {}) };
}

function writeSeedState(state: SeedState): void {
  settingsRepository.set(SEED_STATE_KEY, state);
}

/** JSON with sorted keys, so the same content always hashes the same. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** A stable fingerprint of an entity's content. */
export function contentHash(entity: unknown): string {
  return createHash('sha256').update(stableJson(entity)).digest('hex').slice(0, 32);
}

/** The fields a skill's hash covers: everything a bundle file can set, and nothing it cannot. */
function skillFingerprint(skill: Skill): string {
  return contentHash({
    id: skill.id,
    name: skill.name,
    category: skill.category,
    description: skill.description,
    cost: skill.cost,
    enabled: skill.enabled,
    executionType: skill.executionType ?? 'internal',
    operation: skill.operation ?? '',
    endpoint: skill.endpoint ?? '',
    method: skill.method ?? '',
    workflowId: skill.workflowId ?? '',
    requires: skill.requires ?? '',
    configSchema: skill.configSchema ?? {},
    runInputDefaults: skill.runInputDefaults ?? {},
  });
}

function workflowFingerprint(workflow: Workflow): string {
  return contentHash({
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    project: workflow.project,
    category: workflow.category,
    enabled: workflow.enabled,
    nodes: workflow.nodes,
    edges: workflow.edges,
  });
}

/** The patch that brings a stored skill in line with a file — content fields only. */
function skillPatch(incoming: Skill): Patch<Skill> {
  return {
    name: incoming.name,
    category: incoming.category,
    description: incoming.description,
    cost: incoming.cost,
    enabled: incoming.enabled,
    // `defined` rather than a bare key: an absent optional field must stay absent, and
    // `exactOptionalPropertyTypes` separates that from a field set to `undefined`.
    ...defined('executionType', incoming.executionType),
    ...defined('operation', incoming.operation),
    ...defined('endpoint', incoming.endpoint),
    ...defined('method', incoming.method),
    ...defined('workflowId', incoming.workflowId),
    ...defined('requires', incoming.requires),
    ...defined('configSchema', incoming.configSchema),
    ...defined('runInputDefaults', incoming.runInputDefaults),
    updatedAt: incoming.updatedAt,
  };
}

function workflowPatch(incoming: Workflow): Partial<Workflow> {
  return {
    name: incoming.name,
    description: incoming.description,
    project: incoming.project,
    category: incoming.category,
    enabled: incoming.enabled,
    nodes: incoming.nodes,
    edges: incoming.edges,
    updatedAt: incoming.updatedAt,
  };
}

/** One entity's outcome, given what the store holds and what we last wrote. */
function decide(stored: boolean, recordedHash: string | undefined, fingerprintMatches: () => boolean): SeedOutcome {
  if (!stored) return recordedHash ? 'removed-locally' : 'imported';
  // A row we never wrote is somebody else's: it is not ours to rewrite.
  if (!recordedHash) return 'kept-local-edits';
  return fingerprintMatches() ? 'updated' : 'kept-local-edits';
}

/**
 * Apply a bundle's content to the store and record what happened.
 *
 * Never throws for content: an entity that cannot be written is reported and the rest continue. A
 * default that fails to seed must not stop the Studio from booting.
 */
export function reconcileBundle(content: BundleContent, now: string): SeedReport {
  const state = readSeedState();
  const hashes = { ...state.hashes };
  const results: SeedResult[] = [];

  for (const incoming of content.skills) {
    try {
      const stored = skillRepository.list().find((skill) => skill.id === incoming.id);
      const incomingHash = skillFingerprint(incoming);
      const recorded = state.hashes[incoming.id];
      let outcome = decide(Boolean(stored), recorded, () => Boolean(stored) && skillFingerprint(stored!) === recorded);

      if (outcome === 'imported') {
        skillRepository.add(incoming);
      } else if (outcome === 'updated') {
        // Already in step with the file? Then "updated" would be a write that changes nothing.
        if (recorded === incomingHash) outcome = 'unchanged';
        else skillRepository.update(incoming.id, skillPatch(incoming));
      }
      if (outcome === 'imported' || outcome === 'updated') hashes[incoming.id] = incomingHash;
      results.push({ kind: 'skill', id: incoming.id, outcome });
    } catch (error) {
      log.warn(`seeding skill ${incoming.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  for (const incoming of content.workflows) {
    try {
      const stored = workflowRepository.list().find((workflow) => workflow.id === incoming.id);
      const incomingHash = workflowFingerprint(incoming);
      const recorded = state.hashes[incoming.id];
      let outcome = decide(
        Boolean(stored),
        recorded,
        () => Boolean(stored) && workflowFingerprint(stored!) === recorded,
      );

      if (outcome === 'imported') {
        workflowRepository.add(incoming);
      } else if (outcome === 'updated') {
        if (recorded === incomingHash) outcome = 'unchanged';
        else workflowRepository.update(incoming.id, workflowPatch(incoming));
      }
      if (outcome === 'imported' || outcome === 'updated') hashes[incoming.id] = incomingHash;
      results.push({ kind: 'workflow', id: incoming.id, outcome });
    } catch (error) {
      log.warn(`seeding workflow ${incoming.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const report: SeedReport = {
    at: now,
    dir: content.dir,
    results,
    issues: content.issues,
    changed: results.some((result) => result.outcome === 'imported' || result.outcome === 'updated'),
  };

  writeSeedState({
    hashes,
    lastRun: { at: report.at, dir: report.dir, results: report.results, issues: report.issues },
  });

  return report;
}
