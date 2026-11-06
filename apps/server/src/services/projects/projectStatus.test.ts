import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectNode } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The canvas measurement.
 *
 * The rule these pin is the one the whole phase exists for: a node reports a live figure **only** when
 * something local measures it, and otherwise says `declared` — with `measured: false` distinguishing
 * "nothing measures this" from "the source is quiet".
 *
 * The git half runs against a real repository this suite creates, because the thing worth proving is that
 * the reader works on a checkout (and answers `null` where there is not one), not that a mock returns a
 * shape.
 */
let status: typeof import('./projectStatus.js');
let repos: typeof import('../repositories/index.js');
let root: string;
let repoDir: string;
let bareDir: string;

function node(overrides: Partial<ProjectNode> = {}): ProjectNode {
  return { id: 'n1', type: 'service', label: 'Web', x: 0, y: 0, config: {}, ...overrides };
}

function git(cwd: string, args: string[]) {
  execFileSync('git', args, { cwd, stdio: 'ignore' });
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-project-status-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  status = await import('./projectStatus.js');
  repos = await import('../repositories/index.js');

  repoDir = mkdtempSync(join(tmpdir(), 'lofi-git-repo-'));
  git(repoDir, ['init', '-q']);
  git(repoDir, ['config', 'user.email', 'test@example.com']);
  git(repoDir, ['config', 'user.name', 'Test']);
  git(repoDir, ['commit', '-q', '--allow-empty', '-m', 'init']);

  bareDir = mkdtempSync(join(tmpdir(), 'lofi-no-repo-'));
  mkdirSync(join(bareDir, 'src'), { recursive: true });
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
  rmSync(repoDir, { recursive: true, force: true });
  rmSync(bareDir, { recursive: true, force: true });
});

beforeEach(() => {
  repos.agentRepository.replace([]);
  repos.agentRunRepository.replace([]);
  repos.workflowRepository.replace([]);
});

describe('gitStatus', () => {
  it('reads the branch and cleanliness of a real checkout', async () => {
    const result = await status.gitStatus(repoDir);

    expect(result?.root).toBe(repoDir);
    expect(result?.branch).toMatch(/^(main|master)$/);
    expect(result?.dirty).toBe(false);
    expect(result?.changedFiles).toBe(0);
    // No upstream on a fresh repository: absent, not zero — a zero would claim "in sync with origin".
    expect(result?.ahead).toBeUndefined();
    expect(result?.behind).toBeUndefined();
  });

  it('counts an untracked file as dirty', async () => {
    writeFileSync(join(repoDir, 'notes.md'), '# notes\n');

    const result = await status.gitStatus(repoDir);

    expect(result?.dirty).toBe(true);
    expect(result?.changedFiles).toBe(1);
    rmSync(join(repoDir, 'notes.md'));
  });

  it('answers null where there is no checkout', async () => {
    expect(await status.gitStatus(bareDir)).toBeNull();
  });
});

describe('projectStatus', () => {
  it('reports declared for a node nothing measures, and says so in the detail', async () => {
    const report = await status.projectStatus({ id: 'p1', nodes: [node()] });

    expect(report.projectId).toBe('p1');
    expect(report.nodes[0]).toMatchObject({ nodeId: 'n1', state: 'declared', measured: false });
    expect(report.nodes[0]!.detail).toContain('Declared');
    // No checkout above this test store, so there is nothing to attach rather than an empty object.
    expect(report.git).toBeUndefined();
  });

  it('measures an agent node from the collection and its recorded runs', async () => {
    repos.agentRepository.add({ id: 'agent-1', name: 'JAYNE', status: 'active' } as never);
    repos.agentRunRepository.add({ id: 'run-1', agentId: 'agent-1', status: 'completed' } as never);
    repos.agentRunRepository.add({ id: 'run-2', agentId: 'agent-1', status: 'failed' } as never);

    const report = await status.projectStatus({
      id: 'p1',
      nodes: [node({ id: 'a', type: 'agent.ref', config: { agentId: 'agent-1' } })],
    });

    expect(report.nodes[0]!.measured).toBe(true);
    expect(report.nodes[0]!.detail).toContain('JAYNE');
    expect(report.nodes[0]!.detail).toContain('2 recorded runs');
  });

  it('names a missing agent or workflow rather than pretending the node is fine', async () => {
    const report = await status.projectStatus({
      id: 'p1',
      nodes: [
        node({ id: 'a', type: 'agent.ref', config: { agentId: 'gone' } }),
        node({ id: 'w', type: 'workflow.ref', config: { workflowId: 'gone' } }),
      ],
    });

    expect(report.nodes[0]!.detail).toContain('no agent in the collection matches');
    expect(report.nodes[1]!.detail).toContain('no workflow in the collection matches');
  });

  it('lists a secrets node by key name only', async () => {
    const report = await status.projectStatus({
      id: 'p1',
      nodes: [node({ id: 's', type: 'secrets', config: { keys: ['OPENAI_KEY', 'HF_TOKEN'] } })],
    });

    expect(report.nodes[0]!.detail).toContain('OPENAI_KEY');
    expect(report.nodes[0]!.measured).toBe(true);

    const empty = await status.projectStatus({ id: 'p1', nodes: [node({ id: 's', type: 'secrets' })] });
    expect(empty.nodes[0]!.detail).toContain('No key names declared');
  });

  it('says an environment is declared, because Studio does not run one', async () => {
    const report = await status.projectStatus({ id: 'p1', nodes: [node({ id: 'e', type: 'environment.prod' })] });

    expect(report.nodes[0]!.detail).toContain('does not run environments');
  });

  it('counts the vector index collections for a vector store node', async () => {
    const report = await status.projectStatus({ id: 'p1', nodes: [node({ id: 'v', type: 'vector.store' })] });

    expect(report.nodes[0]!.measured).toBe(true);
    expect(report.nodes[0]!.detail).toMatch(/collection/);
  });
});

describe('stackPlan', () => {
  const envNode = node({ id: 'env', type: 'environment.dev', label: 'Dev' });

  it('answers null for an environment the graph does not have', () => {
    expect(status.stackPlan({ nodes: [envNode], edges: [] }, 'prod')).toBeNull();
  });

  it('collects the declared services, de-duplicated, and names what it skipped', () => {
    const plan = status.stackPlan(
      {
        nodes: [
          envNode,
          node({ id: 'a', config: { service: 'comfyui' } }),
          node({ id: 'b', config: { service: 'comfyui' } }),
          node({ id: 'c', config: { service: 'ollama' } }),
          node({ id: 'd', config: { port: 5173 } }),
        ],
        edges: [
          { from: 'env', to: 'a' },
          { from: 'env', to: 'b' },
          { from: 'env', to: 'c' },
          { from: 'env', to: 'd' },
        ],
      },
      'dev',
    );

    // One entry per service, not per node: starting comfyui twice is not two processes.
    expect(plan?.startable).toEqual(['comfyui', 'ollama']);
    expect(plan?.skipped.map((entry) => entry.nodeId)).toEqual(['d']);
  });

  it('counts a node that names the environment as its parent, with no edge at all', () => {
    const plan = status.stackPlan(
      { nodes: [envNode, node({ id: 'a', parentId: 'env', config: { service: 'unsloth' } })], edges: [] },
      'dev',
    );

    expect(plan?.startable).toEqual(['unsloth']);
  });
});
