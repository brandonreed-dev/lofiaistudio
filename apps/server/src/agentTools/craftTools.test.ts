import { describe, expect, it } from 'vitest';
import type { CraftToolInfo } from '@lofiaistudio/shared';
import { buildCraftTools, invokeCraftTool, readOnlyCraftApps } from './craftTools.js';
import type { CraftAgentApp } from '../services/craft/craftRegistry.js';

/**
 * The Craft tool family.
 *
 * Three rules carry it, and each is a way a model could otherwise be handed something it cannot
 * honour: the name must be unique across 17 apps that all ship `doc_new`, the schema must be the
 * app's own (not a re-derivation), and the read-only scope must remove a writing tool **from the
 * list** rather than relying on a prompt to avoid it.
 */

const READ: CraftToolInfo = {
  name: 'doc_inspect',
  title: 'Inspect document',
  description: 'Print the document as JSON.',
  inputSchema: { type: 'object', properties: { index: { type: 'integer' } }, required: [] },
  annotations: { readOnlyHint: true },
};

const WRITE: CraftToolInfo = {
  name: 'command_run',
  title: 'Command run',
  description: 'Run an engine command.',
  inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  annotations: { readOnlyHint: false, destructiveHint: true },
};

function app(overrides: Partial<CraftAgentApp> = {}): CraftAgentApp {
  return { id: 'photocraft', name: 'PhotoCraft', allowedTools: 'read-only', tools: [READ, WRITE], ...overrides };
}

describe('buildCraftTools', () => {
  it('namespaces every tool under its app, so doc_new cannot collide', () => {
    const { tools, toolNameToCraft } = buildCraftTools([
      app({ tools: [READ] }),
      app({ id: 'figcraft', name: 'FigCraft', tools: [READ] }),
    ]);

    const names = tools.map((tool) => (tool as { function: { name: string } }).function.name);
    expect(names).toEqual(['c_photocraft_doc_inspect', 'c_figcraft_doc_inspect']);
    expect(toolNameToCraft.get('c_figcraft_doc_inspect')).toMatchObject({ appId: 'figcraft', appName: 'FigCraft' });
  });

  it('drops a writing tool from a read-only app', () => {
    const { tools, toolNameToCraft } = buildCraftTools([app({ allowedTools: 'read-only' })]);

    expect(tools).toHaveLength(1);
    expect(toolNameToCraft.has('c_photocraft_command_run')).toBe(false);
  });

  it('keeps every tool when the app allows all of them', () => {
    const { tools } = buildCraftTools([app({ allowedTools: 'all' })]);

    expect(tools).toHaveLength(2);
  });

  it('passes the app’s own inputSchema through, unchanged', () => {
    const { tools } = buildCraftTools([app()]);

    const parameters = (tools[0] as { function: { parameters: unknown } }).function.parameters;
    // The same object, not a re-derivation: it is already the shape the tool loop wants.
    expect(parameters).toBe(READ.inputSchema);
  });

  it('falls back to an empty object schema for a tool that declares none', () => {
    const { tools } = buildCraftTools([
      app({ tools: [{ name: 'session_list', annotations: { readOnlyHint: true } }] }),
    ]);

    expect((tools[0] as { function: { parameters: unknown } }).function.parameters).toEqual({
      type: 'object',
      properties: {},
    });
  });

  it('describes a tool with its app, so two doc_inspect tools read differently', () => {
    const { tools } = buildCraftTools([app()]);

    const description = (tools[0] as { function: { description: string } }).function.description;
    expect(description).toContain('PhotoCraft');
    expect(description).toContain('Inspect document');
  });

  it('bounds a very long description instead of sending all of it', () => {
    const verbose: CraftToolInfo = {
      name: 'chatty',
      title: 'Chatty',
      description: 'x'.repeat(2000),
      annotations: { readOnlyHint: true },
    };
    const { tools } = buildCraftTools([app({ tools: [verbose] })]);

    const description = (tools[0] as { function: { description: string } }).function.description;
    expect(description.length).toBeLessThanOrEqual(400);
    expect(description.endsWith('…')).toBe(true);
  });

  it('handles an empty app list', () => {
    expect(buildCraftTools([])).toEqual({ tools: [], toolNameToCraft: new Map() });
  });
});

describe('readOnlyCraftApps', () => {
  it('narrows every app to its reading tools, whatever its stored scope', () => {
    const apps = [
      { id: 'photocraft' as const, name: 'PhotoCraft', allowedTools: 'all' as const, tools: [READ, WRITE] },
      { id: 'figcraft' as const, name: 'FigCraft', allowedTools: 'read-only' as const, tools: [READ] },
    ];

    const narrowed = readOnlyCraftApps(apps);

    expect(narrowed.map((app) => app.allowedTools)).toEqual(['read-only', 'read-only']);
  });

  it('keeps the tools and the names, so the list still builds', () => {
    const narrowed = readOnlyCraftApps([app({ allowedTools: 'all' })]);
    const { tools, toolNameToCraft } = buildCraftTools(narrowed);

    expect(tools).toHaveLength(1);
    expect(toolNameToCraft.has('c_photocraft_doc_inspect')).toBe(true);
    expect(toolNameToCraft.has('c_photocraft_command_run')).toBe(false);
  });

  it('does not mutate the list it was given', () => {
    const original = [app({ allowedTools: 'all' })];

    readOnlyCraftApps(original);

    // The same objects the registry handed over are still unscoped: the caller's list is a cache.
    expect(original[0]?.allowedTools).toBe('all');
  });
});

describe('invokeCraftTool', () => {
  it('calls the app with the tool name and arguments, and shapes the answer', async () => {
    const { toolNameToCraft } = buildCraftTools([app({ allowedTools: 'all' })]);
    const call = toolNameToCraft.get('c_photocraft_command_run');
    if (!call) throw new Error('the tool was not built');

    const seen: unknown[] = [];
    const out = await invokeCraftTool(call, { id: 'layer.delete' }, async (appId, tool, args) => {
      seen.push({ appId, tool, args });
      return { text: '1200x800', isError: false, truncated: false };
    });

    expect(seen).toEqual([{ appId: 'photocraft', tool: 'command_run', args: { id: 'layer.delete' } }]);
    expect(out).toEqual({ app: 'PhotoCraft', tool: 'command_run', text: '1200x800' });
  });

  it('keeps `isError` and `truncated` as distinct facts', async () => {
    const { toolNameToCraft } = buildCraftTools([app()]);
    const call = toolNameToCraft.get('c_photocraft_doc_inspect');
    if (!call) throw new Error('the tool was not built');

    const out = await invokeCraftTool(call, {}, async () => ({ text: '…', isError: true, truncated: true }));

    expect(out).toMatchObject({ isError: true, truncated: true });
  });

  it('lets a failure throw, so the loop records it as a failed call', async () => {
    const { toolNameToCraft } = buildCraftTools([app()]);
    const call = toolNameToCraft.get('c_photocraft_doc_inspect');
    if (!call) throw new Error('the tool was not built');

    await expect(
      invokeCraftTool(call, {}, async () => {
        throw new Error('the app exited with code 2');
      }),
    ).rejects.toThrow('exited with code 2');
  });
});
