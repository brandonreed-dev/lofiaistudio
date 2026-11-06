import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import { promisify } from 'util';
import type {
  ProjectGitStatus,
  ProjectNode,
  ProjectNodeStatus,
  ProjectNodeStatusState,
  ProjectStatusReport,
} from '@lofiaistudio/shared';
import { serviceById } from '@lofiaistudio/shared';
import type { RuntimeServiceId } from '@lofiaistudio/shared';
import { repositoryRoot } from '../codeWorkspaces.js';
import { createLogger } from '../logger.js';
import { agentRepository, agentRunRepository, workflowRepository } from '../repositories/index.js';
import { listCollections } from '../vectors/vectorRepository.js';

const log = createLogger('project-status');
const execFileAsync = promisify(execFile);

/**
 * What a project's node canvas can say **without inventing anything**.
 *
 * The rule this module exists for (`docs/refactor/15-projects-sprint.md`, Phase 6): a node reports a live
 * figure only when something on this machine measures it, and otherwise reports `declared` — the state the
 * canvas was drawn in. A node whose only truth is "the user typed it" must say so, because a green dot that
 * means nothing is worse than no dot at all.
 *
 * Every reader here is **local and cheap**: a `git` invocation against the repository root, a repository
 * count, the recorded agent runs. Nothing spawns a process, nothing probes a network address (that is
 * `/api/runtimes/probe`, on demand), and nothing reads a secret's value — only the key names the node
 * declares.
 */

/** Read-only git facts for one checkout, or `null` when there is no checkout here. */
export async function gitStatus(cwd?: string): Promise<ProjectGitStatus | null> {
  const root = cwd ?? repositoryRoot();
  if (!root || !existsSync(join(root, '.git'))) return null;

  try {
    const [branch, status, upstream] = await Promise.all([
      execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, timeout: 4_000 }),
      execFileAsync('git', ['status', '--porcelain'], { cwd: root, timeout: 4_000 }),
      // Ahead/behind needs an upstream; a branch without one is a real answer, not an error.
      execFileAsync('git', ['rev-list', '--left-right', '--count', '@{upstream}...HEAD'], {
        cwd: root,
        timeout: 4_000,
      }).catch(() => null),
    ]);

    const counts =
      upstream?.stdout
        .trim()
        .split(/\s+/)
        .map((value) => Number.parseInt(value, 10)) ?? [];
    const changed = status.stdout.split('\n').filter((line) => line.trim().length > 0).length;
    const behind = counts[0];
    const ahead = counts[1];

    return {
      root,
      branch: branch.stdout.trim() || '(detached)',
      dirty: changed > 0,
      changedFiles: changed,
      ...(Number.isFinite(behind) && Number.isFinite(ahead) ? { behind: behind!, ahead: ahead! } : {}),
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    // `git` missing from PATH is a normal install state, not a fault: the canvas says "not readable".
    log.warn(`Could not read git status in ${root}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** The state a node can be measured into, or `null` when it has no live source. */
function liveState(node: ProjectNode, git: ProjectGitStatus | null): ProjectNodeStatusState | null {
  // Only a `repo` node has a local checkout to read, and only the one Studio runs from.
  if (node.type === 'repo') return git ? (git.dirty ? 'attention' : 'ok') : null;
  return null;
}

/** Whether this node type has *any* live source on this build, so "quiet" is distinguishable from "unmeasured". */
function isMeasured(node: ProjectNode, git: ProjectGitStatus | null): boolean {
  if (node.type === 'repo') return git !== null;
  return ['agent.ref', 'workflow.ref', 'vector.store', 'secrets'].includes(node.type);
}

/** One sentence per node, from the measurement — never a restatement of the label. */
function detailFor(node: ProjectNode, git: ProjectGitStatus | null): string {
  switch (node.type) {
    case 'repo':
      if (!git) return 'No local checkout to read — the repository URL is declared only.';
      return `${git.branch}${git.dirty ? `, ${git.changedFiles} changed` : ', clean'}${
        git.ahead || git.behind ? ` · ${git.ahead ?? 0} ahead, ${git.behind ?? 0} behind` : ''
      }`;
    case 'agent.ref': {
      const agentId = typeof node.config.agentId === 'string' ? node.config.agentId : '';
      const agent = agentId ? agentRepository.list().find((candidate) => candidate.id === agentId) : undefined;
      if (!agent) return 'Declared only — no agent in the collection matches this node.';
      const runs = agentRunRepository.list().filter((run) => run.agentId === agent.id).length;
      return `${agent.name} · ${runs} recorded run${runs === 1 ? '' : 's'}`;
    }
    case 'workflow.ref': {
      const workflowId = typeof node.config.workflowId === 'string' ? node.config.workflowId : '';
      const workflow = workflowId
        ? workflowRepository.list().find((candidate) => candidate.id === workflowId)
        : undefined;
      return workflow
        ? `${workflow.name} · ${workflow.category}`
        : 'Declared only — no workflow in the collection matches this node.';
    }
    case 'vector.store': {
      const collections = listCollections().length;
      return `${collections} collection${collections === 1 ? '' : 's'} in the vector index`;
    }
    case 'secrets': {
      // Key names only: this route never reads a value, and the sentence says so.
      const keys = Array.isArray(node.config.keys)
        ? node.config.keys.filter((key): key is string => typeof key === 'string')
        : [];
      return keys.length
        ? `${keys.length} key name${keys.length === 1 ? '' : 's'} declared — ${keys.join(', ')}`
        : 'No key names declared.';
    }
    case 'environment.dev':
    case 'environment.staging':
    case 'environment.prod':
      return 'Declared — Studio does not run environments it cannot supervise.';
    default:
      return 'Declared — nothing on this machine measures this node.';
  }
}

/**
 * The canvas's state, node by node.
 *
 * `declared` is the honest default: a project graph is largely a *plan*, and until something measures a node
 * it is a plan. `git` is included once so the web layer can show the branch in its run bar without a second
 * request — and omitted entirely when there is nothing to read, rather than sent as an empty object.
 */
export async function projectStatus(project: { id: string; nodes: ProjectNode[] }): Promise<ProjectStatusReport> {
  const git = await gitStatus();

  const nodes: ProjectNodeStatus[] = project.nodes.map((node) => ({
    nodeId: node.id,
    type: node.type,
    label: node.label,
    state: liveState(node, git) ?? 'declared',
    measured: isMeasured(node, git),
    detail: detailFor(node, git),
  }));

  return {
    projectId: project.id,
    nodes,
    ...(git ? { git } : {}),
    checkedAt: new Date().toISOString(),
  };
}

/** A supervised runtime service a node names, or `null` when it names none. */
function supervisedService(node: ProjectNode): RuntimeServiceId | null {
  const declared = typeof node.config.service === 'string' ? node.config.service.trim() : '';
  // `serviceById` is the one table that decides what a service id is, so the canvas cannot invent one.
  return declared && serviceById(declared) ? (declared as RuntimeServiceId) : null;
}

/**
 * The services a project's environment would start.
 *
 * A node joins the stack only when it **names a service Studio can actually supervise**
 * (`config.service: 'comfyui'`). There is no guessing from a port, a label or a health-check URL: a run
 * button that inferred targets from a free-text label would start the wrong process and call it success.
 *
 * `skipped` names the other nodes, so the panel can say why the stack is smaller than the graph — and
 * `startable: []` is what the route turns into a refusal rather than an empty success.
 */
export function stackPlan(
  project: { nodes: ProjectNode[]; edges: { from: string; to: string }[] },
  environment: string,
) {
  const envNode = project.nodes.find((node) => node.type === (`environment.${environment}` as ProjectNode['type']));
  if (!envNode) return null;

  // A node belongs to the environment when an edge runs env → node, or when it names the env as its parent.
  const inEnvironment = new Set(
    project.nodes
      .filter(
        (node) =>
          node.parentId === envNode.id || project.edges.some((edge) => edge.from === envNode.id && edge.to === node.id),
      )
      .map((node) => node.id),
  );

  const members = project.nodes.filter((node) => inEnvironment.has(node.id));
  const startable = [...new Set(members.map(supervisedService).filter((id): id is RuntimeServiceId => id !== null))];
  const skipped = members
    .filter((node) => supervisedService(node) === null)
    .map((node) => ({ nodeId: node.id, label: node.label, reason: 'Names no supervised runtime service.' }));

  return { environmentNodeId: envNode.id, startable, skipped };
}
