import { readdirSync, readFileSync } from 'fs';
import { basename, join, relative } from 'path';
import type { Skill, Workflow, WorkflowEdge, WorkflowNode } from '@lofiaistudio/shared';
import { defined, isWorkflowNodeType } from '@lofiaistudio/shared';
import { bundleDir, bundleSubdir } from '../services/bundleDir.js';
import { createLogger } from '../services/logger.js';
import { validateSkill } from '../services/skills/skillValidator.js';

const log = createLogger('bundle');

/**
 * Read the shipped default content — **parse and validate only**, no writes.
 *
 * Splitting it this way is what makes the loader testable without a store, and it keeps the one
 * interesting decision (what to do with a row that already exists) in the reconciler rather than
 * spread across a boot path.
 *
 * Three rules, each because the alternative is a silent surprise:
 *
 * 1. **A file the loader cannot trust is skipped, with a reason.** A bundle is optional content; a
 *    malformed one must never stop the server, and it must never half-load either. Every outcome is
 *    reported, so the caller can turn the issues into an activity row and a status entry.
 * 2. **The id is the filename, and must start with `seed.`.** The prefix makes it impossible for a
 *    bundle file to overwrite a row a user created; matching the filename keeps the directory
 *    readable and catches the copy-paste id drift that would otherwise resurrect a deleted default
 *    under a second name.
 * 3. **Nothing is repaired.** A missing coordinate or an unknown node type is reported, not
 *    defaulted — a silently repaired default is a file whose behaviour does not match its text.
 */

/** Every id a bundle file may claim. */
export const SEED_ID_PREFIX = 'seed.';

/** One file's outcome, when it was not loaded. */
export interface BundleIssue {
  /** Path relative to the bundle root, so a message reads `skills/seed.x.json`. */
  file: string;
  message: string;
}

export interface BundleContent {
  /** The bundle root, or `null` when there is none. */
  dir: string | null;
  skills: Skill[];
  workflows: Workflow[];
  /** Every file that was skipped, with its reason. */
  issues: BundleIssue[];
}

type Read = { record: Record<string, unknown> } | { error: string };

/** Parse one file as a JSON object, or explain why it is not one. */
function readJsonObject(path: string): Read {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    return { error: `could not be read (${error instanceof Error ? error.message : String(error)})` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { error: `is not valid JSON (${error instanceof Error ? error.message : String(error)})` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { error: 'must hold a JSON object' };
  }
  return { record: parsed as Record<string, unknown> };
}

/** The `*.json` files in a folder, sorted so two runs report the same order. Dotfiles are skipped. */
function jsonFiles(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && !entry.name.startsWith('.'))
      .map((entry) => join(dir, entry.name))
      .sort();
  } catch {
    // A bundle with no `skills/` folder is a bundle with no default skills.
    return [];
  }
}

/**
 * The id a file claims: its own name, without the extension.
 */
function idFromFile(path: string): string {
  return basename(path, '.json');
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** An optional string field: present only when the file set one. */
function optional(value: unknown): string | undefined {
  const trimmed = text(value);
  return trimmed || undefined;
}

/** An optional object field, for `configSchema` and `runInputDefaults`. */
function optionalObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** A skill from one file, or the reason it cannot be one. */
function skillFrom(
  record: Record<string, unknown>,
  id: string,
  now: string,
  _skillIds: ReadonlySet<string>,
): Skill | string {
  const name = text(record.name);
  if (!name) return 'needs a name';
  const category = text(record.category);
  if (!category) return 'needs a category';

  const skill: Skill = {
    id,
    name,
    category,
    description: text(record.description),
    // A declared cost note, and empty when the file declares none — never a guessed "Free".
    cost: text(record.cost),
    enabled: record.enabled !== false,
    ...defined('executionType', optional(record.executionType) as Skill['executionType'] | undefined),
    ...defined('operation', optional(record.operation) as Skill['operation'] | undefined),
    ...defined('endpoint', optional(record.endpoint)),
    ...defined('method', optional(record.method) as Skill['method'] | undefined),
    ...defined('workflowId', optional(record.workflowId)),
    ...defined('requires', optional(record.requires)),
    ...defined('configSchema', optionalObject(record.configSchema)),
    ...defined('runInputDefaults', optionalObject(record.runInputDefaults)),
    // Provenance is the loader's to write, not the file's.
    source: 'seed',
    createdAt: now,
    updatedAt: now,
  };

  // The route's own rule, so a default cannot exist that a user could not have saved.
  const problem = validateSkill(skill as unknown as Record<string, unknown>);
  return problem ?? skill;
}

/** A workflow from one file, or the reason it cannot be one. */
function workflowFrom(
  record: Record<string, unknown>,
  id: string,
  now: string,
  skillIds: ReadonlySet<string>,
): Workflow | string {
  const name = text(record.name);
  if (!name) return 'needs a name';
  if (!Array.isArray(record.nodes) || record.nodes.length === 0) return 'needs at least one node';

  const nodes: WorkflowNode[] = [];
  for (const [index, entry] of record.nodes.entries()) {
    const node = optionalObject(entry);
    if (!node) return `node ${index} is not an object`;
    const nodeId = text(node.id);
    const type = text(node.type);
    if (!nodeId) return `node ${index} has no id`;
    if (!isWorkflowNodeType(type)) return `node ${nodeId} has an unknown type "${type}"`;
    if (typeof node.x !== 'number' || typeof node.y !== 'number') {
      return `node ${nodeId} needs numeric x/y coordinates`;
    }
    nodes.push({
      id: nodeId,
      type,
      label: text(node.label) || type,
      x: node.x,
      y: node.y,
      config: optionalObject(node.config) ?? {},
    });
  }

  const rawEdges = record.edges ?? [];
  if (!Array.isArray(rawEdges)) return 'edges must be an array';
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: WorkflowEdge[] = [];
  for (const [index, entry] of rawEdges.entries()) {
    const edge = optionalObject(entry);
    if (!edge) return `edge ${index} is not an object`;
    const from = text(edge.from);
    const to = text(edge.to);
    if (!nodeIds.has(from)) return `edge ${index} starts at unknown node "${from}"`;
    if (!nodeIds.has(to)) return `edge ${index} ends at unknown node "${to}"`;
    edges.push({ id: text(edge.id) || `${from}->${to}`, from, to });
  }

  /**
   * A skill node may only point at a skill **in this bundle**.
   *
   * The store is not visible here, so the alternative to this rule is a node that points at a skill
   * that may not exist — and a skill node whose skill is missing records a skip on every run, which
   * is a default that looks wired up and does nothing.
   */
  for (const node of nodes) {
    if (node.type !== 'skill') continue;
    const skillId = text(node.config.skillId);
    if (!skillId) return `node ${node.id} is a skill node with no skillId`;
    if (!skillIds.has(skillId)) {
      return `node ${node.id} points at skill "${skillId}", which is not in this bundle`;
    }
  }

  return {
    id,
    name,
    description: text(record.description),
    project: text(record.project),
    category: text(record.category) || 'General',
    enabled: record.enabled !== false,
    nodes,
    edges,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Read, validate and return the bundle's content.
 *
 * `now` is a parameter so a test can pin the timestamps the rows are stamped with.
 */
export function readBundle(now = new Date().toISOString()): BundleContent {
  const dir = bundleDir();
  if (!dir) return { dir: null, skills: [], workflows: [], issues: [] };

  const issues: BundleIssue[] = [];
  const skills: Skill[] = [];
  const workflows: Workflow[] = [];
  const seen = new Set<string>();
  const skillIds = new Set<string>();

  for (const [folder, load] of [
    ['skills', skillFrom],
    ['workflows', workflowFrom],
  ] as const) {
    const subdir = bundleSubdir(folder);
    for (const file of subdir ? jsonFiles(subdir) : []) {
      const where = relative(dir, file).split('\\').join('/');
      const id = idFromFile(file);
      if (!id.startsWith(SEED_ID_PREFIX)) {
        issues.push({ file: where, message: `the id must start with "${SEED_ID_PREFIX}" — rename the file` });
        continue;
      }
      if (seen.has(id)) {
        issues.push({ file: where, message: `duplicate id "${id}"` });
        continue;
      }
      const read = readJsonObject(file);
      if ('error' in read) {
        issues.push({ file: where, message: read.error });
        continue;
      }
      const parsed = load(read.record, id, now, skillIds);
      if (typeof parsed === 'string') {
        issues.push({ file: where, message: parsed });
        continue;
      }
      seen.add(id);
      if (folder === 'skills') {
        skills.push(parsed as Skill);
        skillIds.add(id);
      } else workflows.push(parsed as Workflow);
    }
  }

  for (const issue of issues) log.warn(`bundle ${issue.file}: ${issue.message}`);
  return { dir, skills, workflows, issues };
}
