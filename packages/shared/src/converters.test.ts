import { describe, expect, it } from 'vitest';
import { convertComfyUI, convertN8N } from './converters.js';
import type { WorkflowNode } from './types/index.js';

/**
 * Tests for the ComfyUI and n8n importers.
 *
 * Both were at 0% — 335 lines that decide what a user's imported workflow turns
 * into, reached only from the workflow editor. Ids are random UUIDs, so everything
 * here keys off labels or relative structure rather than exact ids.
 */

/** Finds a node by label. Labels are stable; ids are not. */
function byLabel(nodes: WorkflowNode[], label: string): WorkflowNode {
  const node = nodes.find((n) => n.label === label);
  if (!node) throw new Error(`No node labelled "${label}" (have: ${nodes.map((n) => n.label).join(', ')})`);
  return node;
}

/** A ComfyUI node with sensible defaults. */
function comfyNode(classType: string, inputs: Record<string, unknown> = {}, title?: string) {
  return { class_type: classType, inputs, ...(title === undefined ? {} : { _meta: { title } }) };
}

describe('convertComfyUI', () => {
  it('returns null for empty input', () => {
    expect(convertComfyUI({}, 'wf')).toBeNull();
  });

  it('returns null when an entry is not a ComfyUI node', () => {
    // Every value has to carry `class_type`; one that does not means this is not a
    // ComfyUI export, and guessing would produce a garbage graph.
    expect(convertComfyUI({ '1': { inputs: {} } }, 'wf')).toBeNull();
    expect(convertComfyUI({ '1': null }, 'wf')).toBeNull();
    expect(convertComfyUI({ '1': 'KSampler' }, 'wf')).toBeNull();
  });

  it('maps class_type through the table and falls back to `skill`', () => {
    const result = convertComfyUI({ '1': comfyNode('KSampler'), '2': comfyNode('SomeCustomNode') }, 'wf');

    expect(result).not.toBeNull();
    expect(byLabel(result!.nodes, 'KSampler').type).toBe('model.image');
    expect(byLabel(result!.nodes, 'SomeCustomNode').type).toBe('skill');
  });

  it('uses the node title as the label when there is one', () => {
    const result = convertComfyUI({ '1': comfyNode('KSampler', {}, 'My Sampler') }, 'wf');

    expect(result!.nodes[0]!.label).toBe('My Sampler');
  });

  it('keeps the original class type and inputs on the node config', () => {
    // This is what makes a round-trip possible, so it is worth pinning.
    const result = convertComfyUI({ '1': comfyNode('KSampler', { steps: 20, seed: 7 }) }, 'wf');

    expect(byLabel(result!.nodes, 'KSampler').config).toEqual({
      originalClassType: 'KSampler',
      originalInputs: { steps: 20, seed: 7 },
    });
  });

  it('turns an array input into an edge pointing the right way', () => {
    // ComfyUI writes `["4", 0]` on a *consumer* meaning "node 4, output 0". The
    // edge therefore runs from the referenced node to the referencing one.
    const result = convertComfyUI(
      { '1': comfyNode('CheckpointLoaderSimple'), '2': comfyNode('KSampler', { model: ['1', 0] }) },
      'wf',
    );

    expect(result!.edges).toHaveLength(1);
    expect(result!.edges[0]!.from).toBe(byLabel(result!.nodes, 'CheckpointLoaderSimple').id);
    expect(result!.edges[0]!.to).toBe(byLabel(result!.nodes, 'KSampler').id);
  });

  it('ignores inputs that are not edges', () => {
    const result = convertComfyUI(
      {
        '1': comfyNode('KSampler', {
          steps: 20,
          prompt: 'a cat',
          tooShort: ['1'],
          notAString: [1, 0],
        }),
      },
      'wf',
    );

    expect(result!.edges).toEqual([]);
  });

  it('ignores an edge that points at a node which is not in the graph', () => {
    const result = convertComfyUI({ '1': comfyNode('KSampler', { model: ['99', 0] }) }, 'wf');

    expect(result!.edges).toEqual([]);
  });

  it('does not create a self-edge', () => {
    const result = convertComfyUI({ '1': comfyNode('KSampler', { model: ['1', 0] }) }, 'wf');

    expect(result!.edges).toEqual([]);
  });

  it('collapses several inputs from the same source into one edge', () => {
    const result = convertComfyUI(
      { '1': comfyNode('CheckpointLoaderSimple'), '2': comfyNode('KSampler', { model: ['1', 0], clip: ['1', 1] }) },
      'wf',
    );

    expect(result!.edges).toHaveLength(1);
  });

  it('lays the graph out left to right and snaps to the grid', () => {
    const result = convertComfyUI(
      { '1': comfyNode('CheckpointLoaderSimple'), '2': comfyNode('KSampler', { model: ['1', 0] }) },
      'wf',
    );

    const source = byLabel(result!.nodes, 'CheckpointLoaderSimple');
    const consumer = byLabel(result!.nodes, 'KSampler');

    expect(consumer.x).toBeGreaterThan(source.x);
    for (const node of result!.nodes) {
      expect(node.x % 20).toBe(0);
      expect(node.y % 20).toBe(0);
    }
  });

  it('terminates on a cycle instead of looping forever', () => {
    // Two nodes referencing each other have no zero-in-degree layer, so the layout
    // has to break the tie rather than spin.
    const result = convertComfyUI({ '1': comfyNode('A', { x: ['2', 0] }), '2': comfyNode('B', { x: ['1', 0] }) }, 'wf');

    expect(result!.nodes).toHaveLength(2);
    for (const node of result!.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
  });
});

/** One n8n connection entry. */
function conn(node: string, index = 0): { node: string; type: 'main'; index: number } {
  return { node, type: 'main', index };
}

/** An n8n node with sensible defaults. */
function n8nNode(name: string, type: string, position?: [number, number], extra: Record<string, unknown> = {}) {
  return { id: `id-${name}`, name, type, ...(position === undefined ? {} : { position }), ...extra };
}

describe('convertN8N', () => {
  it('returns null when there are no nodes to read', () => {
    expect(convertN8N({}, 'wf')).toBeNull();
    expect(convertN8N({ nodes: 'nope' }, 'wf')).toBeNull();
    expect(convertN8N({ nodes: [] }, 'wf')).toBeNull();
  });

  it('uses the n8n node id as the workflow node id', () => {
    const result = convertN8N({ nodes: [n8nNode('Webhook', 'n8n-nodes-base.webhook', [40, 40])] }, 'wf');

    expect(result!.nodes[0]!.id).toBe('id-Webhook');
  });

  it('generates an id when the n8n node has none', () => {
    const result = convertN8N({ nodes: [{ name: 'Loose', type: 'n8n-nodes-base.set', position: [40, 40] }] }, 'wf');

    expect(result!.nodes[0]!.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('maps the node type through the table and falls back to `skill`', () => {
    const result = convertN8N(
      {
        nodes: [
          n8nNode('Webhook', 'n8n-nodes-base.webhook', [0, 0]),
          n8nNode('Schedule', 'n8n-nodes-base.scheduleTrigger', [200, 0]),
          n8nNode('OpenAI', 'n8n-nodes-base.openAi', [400, 0]),
          n8nNode('Mystery', 'n8n-nodes-base.somethingElse', [600, 0]),
        ],
      },
      'wf',
    );

    expect(byLabel(result!.nodes, 'Webhook').type).toBe('trigger.manual');
    expect(byLabel(result!.nodes, 'Schedule').type).toBe('trigger.schedule');
    expect(byLabel(result!.nodes, 'OpenAI').type).toBe('model.text');
    expect(byLabel(result!.nodes, 'Mystery').type).toBe('skill');
  });

  it('snaps a provided position to the grid', () => {
    const result = convertN8N({ nodes: [n8nNode('Webhook', 'n8n-nodes-base.webhook', [137, 63])] }, 'wf');

    expect(result!.nodes[0]!.x).toBe(140);
    expect(result!.nodes[0]!.y).toBe(60);
  });

  it('lays the graph out itself when no node has a position', () => {
    // `hasPositions` looks at whether any node ended up off-origin, so an import
    // where everything sits at [0,0] gets the same treatment as one with none.
    const result = convertN8N(
      {
        nodes: [n8nNode('Webhook', 'n8n-nodes-base.webhook', [0, 0]), n8nNode('Set', 'n8n-nodes-base.set', [0, 0])],
        connections: { Webhook: { main: [[conn('Set')]] } },
      },
      'wf',
    );

    expect(byLabel(result!.nodes, 'Set').x).toBeGreaterThan(byLabel(result!.nodes, 'Webhook').x);
  });

  it('keeps the original type, version and parameters on the node config', () => {
    const result = convertN8N(
      {
        nodes: [
          n8nNode('Set', 'n8n-nodes-base.set', [40, 40], {
            typeVersion: 3,
            parameters: { mode: 'manual' },
          }),
        ],
      },
      'wf',
    );

    expect(result!.nodes[0]!.config).toEqual({
      originalNodeType: 'n8n-nodes-base.set',
      originalTypeVersion: 3,
      originalParameters: { mode: 'manual' },
    });
  });

  it('defaults the parameters to an empty object', () => {
    const result = convertN8N({ nodes: [n8nNode('Set', 'n8n-nodes-base.set', [40, 40])] }, 'wf');

    expect((result!.nodes[0]!.config as { originalParameters: unknown }).originalParameters).toEqual({});
  });

  it('builds an edge from a connection, source to target', () => {
    const result = convertN8N(
      {
        nodes: [
          n8nNode('Webhook', 'n8n-nodes-base.webhook', [40, 40]),
          n8nNode('Set', 'n8n-nodes-base.set', [300, 40]),
        ],
        connections: { Webhook: { main: [[conn('Set')]] } },
      },
      'wf',
    );

    expect(result!.edges).toHaveLength(1);
    expect(result!.edges[0]!.from).toBe(byLabel(result!.nodes, 'Webhook').id);
    expect(result!.edges[0]!.to).toBe(byLabel(result!.nodes, 'Set').id);
  });

  it('collapses a repeated connection into one edge', () => {
    const result = convertN8N(
      {
        nodes: [
          n8nNode('Webhook', 'n8n-nodes-base.webhook', [40, 40]),
          n8nNode('Set', 'n8n-nodes-base.set', [300, 40]),
        ],
        connections: { Webhook: { main: [[conn('Set', 0), conn('Set', 1)]] } },
      },
      'wf',
    );

    expect(result!.edges).toHaveLength(1);
  });

  it('reads a second output branch', () => {
    // `main` is a list of outputs, each carrying its own connections -- the two
    // levels of array the type used to get wrong.
    const result = convertN8N(
      {
        nodes: [
          n8nNode('If', 'n8n-nodes-base.if', [40, 40]),
          n8nNode('Yes', 'n8n-nodes-base.set', [300, 0]),
          n8nNode('No', 'n8n-nodes-base.set', [300, 200]),
        ],
        connections: { If: { main: [[conn('Yes')], [conn('No')]] } },
      },
      'wf',
    );

    expect(result!.edges).toHaveLength(2);
  });

  it('ignores connections naming a node that is not in the graph', () => {
    const result = convertN8N(
      {
        nodes: [n8nNode('Webhook', 'n8n-nodes-base.webhook', [40, 40])],
        connections: { Webhook: { main: [[conn('Ghost')]] }, Phantom: { main: [[conn('Webhook')]] } },
      },
      'wf',
    );

    expect(result!.edges).toEqual([]);
  });

  it('tolerates malformed connection shapes instead of throwing', () => {
    // This shape comes from a user-supplied export, so the guards have to hold.
    const result = convertN8N(
      {
        nodes: [
          n8nNode('Webhook', 'n8n-nodes-base.webhook', [40, 40]),
          n8nNode('Set', 'n8n-nodes-base.set', [300, 40]),
        ],
        connections: {
          Webhook: { main: ['not-an-output', [null, 'nope', { notNode: true }]] as unknown as never },
        },
      },
      'wf',
    );

    expect(result!.edges).toEqual([]);
  });
});
