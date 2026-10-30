import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, Skill } from '@lofiaistudio/shared';
import { MGMT_SKILL_CREATE, MGMT_SKILL_DELETE, MGMT_SKILL_READ, MGMT_SKILL_UPDATE } from './constants.js';

/**
 * Tests for the skill-management tools.
 *
 * This file was at 0%. It is the natural-language front door for skill
 * management: the model cannot call Ollama function tools for these, so the user's
 * message is pattern-matched here and turned into a tool result before the model
 * ever sees it. That makes the patterns load-bearing, and the *negative* cases --
 * a missing capability, an unknown skill, nothing updatable in the request --
 * matter as much as the happy paths.
 *
 * The repository is stubbed rather than seeded: these tests are about intent
 * matching and the tool results, not about storage.
 */
const mocks = vi.hoisted(() => ({
  skills: [] as Skill[],
  added: [] as Skill[],
  updated: [] as Array<{ id: string; patch: Record<string, unknown> }>,
}));

vi.mock('../services/repositories/index.js', () => ({
  skillRepository: {
    list: () => mocks.skills,
    add: (item: Skill) => {
      mocks.added.push(item);
      mocks.skills.push(item);
      return item;
    },
    update: (id: string, patch: Record<string, unknown>) => {
      mocks.updated.push({ id, patch });
      return undefined;
    },
    remove: (id: string) => {
      const index = mocks.skills.findIndex((s) => s.id === id);
      if (index === -1) return false;
      mocks.skills.splice(index, 1);
      return true;
    },
  },
}));

import {
  buildManagementTools,
  handleUserMgmtIntent,
  managementIntentToolName,
  safeBuildManagementTools,
} from './managementTools.js';

/** A skill with sensible defaults. */
function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'skill-1',
    name: 'Summarise',
    category: 'Text',
    description: '',
    usedBy: 0,
    runs7d: 0,
    avgLatency: '—',
    cost: 'Free',
    enabled: true,
    executionType: 'internal',
    ...overrides,
  } as Skill;
}

/** An agent whose capabilities default to off, so each test opts in. */
function agent(capabilities: Record<string, boolean> = {}): Agent {
  return {
    id: 'a1',
    name: 'Alpha',
    capabilities: { skillRead: false, skillCreate: false, skillUpdate: false, skillDelete: false, ...capabilities },
  } as unknown as Agent;
}

const ALL_CAPS = { skillRead: true, skillCreate: true, skillUpdate: true, skillDelete: true };

/** The parsed tool result, for readability in assertions. */
function content(result: { toolContent: string } | null): Record<string, unknown> {
  if (!result) throw new Error('Expected a tool result');
  return JSON.parse(result.toolContent) as Record<string, unknown>;
}

beforeEach(() => {
  mocks.skills = [];
  mocks.added = [];
  mocks.updated = [];
});

describe('handleUserMgmtIntent', () => {
  it('returns null without an agent or without capabilities', () => {
    expect(handleUserMgmtIntent('list skills', undefined)).toBeNull();
    expect(handleUserMgmtIntent('list skills', { id: 'a1' } as Agent)).toBeNull();
  });

  it('returns null when the intent needs a capability the agent does not have', () => {
    mocks.skills = [skill()];

    expect(handleUserMgmtIntent('delete skill "Summarise"', agent({ skillRead: true }))).toBeNull();
  });

  it('returns null for a message that is not a management intent', () => {
    expect(handleUserMgmtIntent('hello there', agent(ALL_CAPS))).toBeNull();
  });

  describe('delete', () => {
    it('finds a skill by name when the quoted name is not an id', () => {
      mocks.skills = [skill()];

      const result = handleUserMgmtIntent('delete skill "Summarise"', agent(ALL_CAPS));

      expect(result?.toolName).toBe(MGMT_SKILL_DELETE);
      expect(content(result)).toEqual({ success: true, deleted: 'Summarise' });
      expect(mocks.skills).toEqual([]);
    });

    it('removes directly when the name given is the id', () => {
      mocks.skills = [skill()];

      handleUserMgmtIntent('delete skill skill-1', agent(ALL_CAPS));

      expect(mocks.skills).toEqual([]);
    });

    it('accepts "remove" as well as "delete"', () => {
      mocks.skills = [skill()];

      expect(handleUserMgmtIntent('remove skill "Summarise"', agent(ALL_CAPS))?.toolName).toBe(MGMT_SKILL_DELETE);
    });

    it('lists the available skills when nothing matched', () => {
      mocks.skills = [skill({ name: 'Translate' })];

      const result = handleUserMgmtIntent('delete skill "Ghost"', agent(ALL_CAPS));

      expect(content(result)).toEqual({ error: 'Skill "Ghost" not found.', availableSkills: ['Translate'] });
      expect(mocks.skills).toHaveLength(1);
    });
  });

  describe('create', () => {
    it('creates a skill with the default category and internal execution', () => {
      const result = handleUserMgmtIntent('create skill "My Skill"', agent(ALL_CAPS));

      expect(result?.toolName).toBe(MGMT_SKILL_CREATE);
      expect(mocks.added).toHaveLength(1);
      expect(mocks.added[0]).toMatchObject({
        name: 'My Skill',
        category: 'Custom',
        executionType: 'internal',
        enabled: true,
      });
      expect(String(mocks.added[0]!.id)).toMatch(/^skill-/);
    });

    it('reads the execution type out of the message', () => {
      handleUserMgmtIntent('create skill "Fetcher" http', agent(ALL_CAPS));

      expect(mocks.added[0]!.executionType).toBe('http');
    });

    it('accepts "make" as well as "create"', () => {
      handleUserMgmtIntent('make a skill named "Maker"', agent(ALL_CAPS));

      expect(mocks.added).toHaveLength(1);
    });

    it('does nothing when the name is missing', () => {
      const result = handleUserMgmtIntent('create skill', agent(ALL_CAPS));

      expect(result).toBeNull();
      expect(mocks.added).toEqual([]);
    });

    it('picks up a description from the message', () => {
      handleUserMgmtIntent('create skill "Fetcher" description of pulls the feed', agent(ALL_CAPS));

      expect(mocks.added[0]!.description).toBe('pulls the feed');
    });

    it('reads the workflow execution type too', () => {
      handleUserMgmtIntent('create skill "Runner" workflow', agent(ALL_CAPS));

      expect(mocks.added[0]!.executionType).toBe('workflow');
    });

    it('says internal when the message says internal', () => {
      handleUserMgmtIntent('create skill "Local" internal', agent(ALL_CAPS));

      expect(mocks.added[0]!.executionType).toBe('internal');
    });
  });

  describe('update', () => {
    it('applies a category found in the message', () => {
      mocks.skills = [skill()];

      const result = handleUserMgmtIntent('update skill "Summarise" category of Text Tools', agent(ALL_CAPS));

      expect(result?.toolName).toBe(MGMT_SKILL_UPDATE);
      expect(mocks.updated).toHaveLength(1);
      expect(mocks.updated[0]!.patch).toMatchObject({ category: 'Text Tools' });
    });

    it('turns a mention of disabled into enabled: false', () => {
      mocks.skills = [skill()];

      handleUserMgmtIntent('update skill "Summarise" to be disabled', agent(ALL_CAPS));

      expect(mocks.updated[0]!.patch).toMatchObject({ enabled: false });
    });

    it('ignores an execution type that is not one of the three', () => {
      mocks.skills = [skill()];

      const result = handleUserMgmtIntent('update skill "Summarise" execution of telepathy', agent(ALL_CAPS));

      // The bad value is dropped, which leaves nothing updatable.
      expect(mocks.updated).toEqual([]);
      expect(String(content(result)!.error)).toContain('No updatable fields');
    });

    it('says so when the message names no updatable field', () => {
      mocks.skills = [skill()];

      const result = handleUserMgmtIntent('update skill "Summarise"', agent(ALL_CAPS));

      expect(String(content(result)!.error)).toContain('No updatable fields');
      expect(mocks.updated).toEqual([]);
    });

    it('reports an unknown skill rather than updating the wrong one', () => {
      mocks.skills = [skill()];

      const result = handleUserMgmtIntent('update skill "Ghost" category of X', agent(ALL_CAPS));

      expect(content(result)).toEqual({ error: 'Skill "Ghost" not found.' });
      expect(mocks.updated).toEqual([]);
    });

    it('applies a description from the message', () => {
      mocks.skills = [skill()];

      handleUserMgmtIntent('update skill "Summarise" description of a better one', agent(ALL_CAPS));

      expect(mocks.updated[0]!.patch).toMatchObject({ description: 'a better one' });
    });

    it('applies a valid execution type', () => {
      mocks.skills = [skill()];

      handleUserMgmtIntent('update skill "Summarise" execution type of http', agent(ALL_CAPS));

      expect(mocks.updated[0]!.patch).toMatchObject({ executionType: 'http' });
    });

    it('turns a mention of enabled into enabled: true', () => {
      mocks.skills = [skill({ enabled: false })];

      handleUserMgmtIntent('update skill "Summarise" to be enabled', agent(ALL_CAPS));

      expect(mocks.updated[0]!.patch).toMatchObject({ enabled: true });
    });
  });

  describe('read', () => {
    it('lists the installed skills with a projected shape', () => {
      mocks.skills = [skill({ name: 'Translate', category: 'Text' })];

      const result = handleUserMgmtIntent('list skills', agent(ALL_CAPS));

      expect(result?.toolName).toBe(MGMT_SKILL_READ);
      expect(content(result)).toEqual({
        skills: [
          {
            id: 'skill-1',
            name: 'Translate',
            category: 'Text',
            executionType: 'internal',
            enabled: true,
            description: '',
          },
        ],
      });
    });

    it('returns one skill when the message names it', () => {
      mocks.skills = [skill()];

      const result = handleUserMgmtIntent('do you see skill "Summarise"', agent(ALL_CAPS));

      expect(content(result)).toHaveProperty('skill');
    });

    it('reports an unknown skill by name', () => {
      mocks.skills = [skill()];

      const result = handleUserMgmtIntent('find skill "Ghost"', agent(ALL_CAPS));

      expect(content(result)).toEqual({ error: 'Skill "Ghost" not found.' });
    });

    it('ignores a named-skill question that is not quoted', () => {
      // Without quotes there is no name to look up, and guessing one would be worse
      // than doing nothing.
      mocks.skills = [skill()];

      expect(handleUserMgmtIntent('do you see skill Summarise', agent(ALL_CAPS))).toBeNull();
    });
  });
});

describe('buildManagementTools', () => {
  it('only builds tools for the capabilities the agent has', () => {
    const { tools, handlers } = buildManagementTools(agent({ skillRead: true }));

    expect(tools).toHaveLength(1);
    expect(handlers.has(MGMT_SKILL_READ)).toBe(true);
    expect(handlers.has(MGMT_SKILL_CREATE)).toBe(false);
  });

  it('builds all four when the agent has every capability', () => {
    const { handlers } = buildManagementTools(agent(ALL_CAPS));

    expect([...handlers.keys()].sort()).toEqual(
      [MGMT_SKILL_CREATE, MGMT_SKILL_DELETE, MGMT_SKILL_READ, MGMT_SKILL_UPDATE].sort(),
    );
  });

  it('lists skills through the read handler', async () => {
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillRead: true }));

    await expect(handlers.get(MGMT_SKILL_READ)!({})).resolves.toEqual({
      skills: [expect.objectContaining({ id: 'skill-1' })],
    });
  });

  it('returns one skill through the read handler when filtered by name', async () => {
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillRead: true }));

    await expect(handlers.get(MGMT_SKILL_READ)!({ skillName: 'Summarise' })).resolves.toHaveProperty('skill');
  });

  it('reports an unknown skill through the read handler', async () => {
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillRead: true }));

    await expect(handlers.get(MGMT_SKILL_READ)!({ skillName: 'Ghost' })).resolves.toEqual({
      error: 'Skill "Ghost" not found.',
    });
  });

  it('deletes through the delete handler once confirmed', async () => {
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillDelete: true }));

    await expect(handlers.get(MGMT_SKILL_DELETE)!({ skillName: 'Summarise', confirm: true })).resolves.toEqual({
      success: true,
      deleted: 'Summarise',
    });
  });

  it('refuses to delete without explicit confirmation', async () => {
    // The gate is the point: the model asks, the user confirms, the model calls
    // again with `confirm`. Deleting on the first call would make the tool
    // destructive on a misread message.
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillDelete: true }));

    const result = (await handlers.get(MGMT_SKILL_DELETE)!({ skillName: 'Summarise' })) as { message?: string };

    expect(result.message).toContain('requires explicit confirmation');
    expect(mocks.skills).toHaveLength(1);
  });

  it('reports an unknown skill through the delete handler', async () => {
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillDelete: true }));

    await expect(handlers.get(MGMT_SKILL_DELETE)!({ skillName: 'Ghost', confirm: true })).resolves.toEqual({
      error: 'Skill "Ghost" not found.',
    });
  });

  it('creates through the create handler', async () => {
    const { handlers } = buildManagementTools(agent({ skillCreate: true }));

    await expect(handlers.get(MGMT_SKILL_CREATE)!({ name: 'Fetcher', category: 'Web' })).resolves.toMatchObject({
      success: true,
      skill: { name: 'Fetcher' },
    });
    expect(mocks.added[0]).toMatchObject({
      name: 'Fetcher',
      category: 'Web',
      enabled: true,
      executionType: 'internal',
      // Provenance, and nothing else: the retired `usedBy`/`runs7d` counters are gone, and an
      // agent-created skill is a user-authored one.
      source: 'user',
    });
    // The old fabricated counters must not come back through this path.
    expect('usedBy' in (mocks.added[0] ?? {})).toBe(false);
    expect('runs7d' in (mocks.added[0] ?? {})).toBe(false);
    expect('avgLatency' in (mocks.added[0] ?? {})).toBe(false);
  });

  it('defaults the category to Custom and the method to POST', async () => {
    const { handlers } = buildManagementTools(agent({ skillCreate: true }));

    await handlers.get(MGMT_SKILL_CREATE)!({ name: 'X' });

    expect(mocks.added[0]).toMatchObject({ category: 'Custom', method: 'POST' });
  });

  it('refuses to create a skill with no name', async () => {
    const { handlers } = buildManagementTools(agent({ skillCreate: true }));

    await expect(handlers.get(MGMT_SKILL_CREATE)!({})).resolves.toEqual({
      error: 'Skill name is required. You must provide a name for the skill.',
    });
    // Whitespace is not a name either.
    await expect(handlers.get(MGMT_SKILL_CREATE)!({ name: '   ' })).resolves.toHaveProperty('error');
    expect(mocks.added).toEqual([]);
  });

  it('updates through the update handler, applying only the known keys', async () => {
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillUpdate: true }));

    await expect(
      handlers.get(MGMT_SKILL_UPDATE)!({ identifier: 'Summarise', category: 'New', runs7d: 99 }),
    ).resolves.toMatchObject({ success: true });

    // `runs7d` is not in the updatable set, so it is dropped rather than written --
    // this tool edits definitions, not usage counters.
    expect(mocks.updated).toEqual([{ id: 'skill-1', patch: { category: 'New' } }]);
  });

  it('falls back to the name when the identifier is missing', async () => {
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillUpdate: true }));

    await expect(handlers.get(MGMT_SKILL_UPDATE)!({ name: 'Summarise', category: 'New' })).resolves.toMatchObject({
      success: true,
    });
  });

  it('refuses an update with no skill named at all', async () => {
    const { handlers } = buildManagementTools(agent({ skillUpdate: true }));

    await expect(handlers.get(MGMT_SKILL_UPDATE)!({})).resolves.toHaveProperty('error');
    expect(mocks.updated).toEqual([]);
  });

  it('reports an unknown skill through the update handler', async () => {
    mocks.skills = [skill()];
    const { handlers } = buildManagementTools(agent({ skillUpdate: true }));

    await expect(handlers.get(MGMT_SKILL_UPDATE)!({ identifier: 'Ghost' })).resolves.toEqual({
      error: 'Skill "Ghost" not found.',
    });
  });

  it('refuses a delete with no skill named', async () => {
    const { handlers } = buildManagementTools(agent({ skillDelete: true }));

    await expect(handlers.get(MGMT_SKILL_DELETE)!({ confirm: true })).resolves.toHaveProperty('error');
    expect(mocks.skills).toEqual([]);
  });
});

describe('safeBuildManagementTools', () => {
  it('returns nothing for an undefined agent', () => {
    expect(safeBuildManagementTools(undefined)).toEqual({ tools: [], handlers: new Map() });
  });

  it('returns nothing for an agent without capabilities', () => {
    expect(safeBuildManagementTools({ id: 'a1' } as Agent)).toEqual({ tools: [], handlers: new Map() });
  });

  it('delegates once there are capabilities to read', () => {
    expect(safeBuildManagementTools(agent({ skillRead: true })).tools).toHaveLength(1);
  });
});

describe('managementIntentToolName (the dry run the gate asks)', () => {
  it('names the tool an interception would run, and runs nothing', () => {
    mocks.skills = [{ id: 'skill-1', name: 'Summarise', category: 'Text', enabled: true } as Skill];

    expect(managementIntentToolName('delete skill "Summarise"', agent(ALL_CAPS))).toBe(MGMT_SKILL_DELETE);
    expect(managementIntentToolName('create skill "Digest"', agent(ALL_CAPS))).toBe(MGMT_SKILL_CREATE);
    expect(managementIntentToolName('update skill "Summarise" description "New"', agent(ALL_CAPS))).toBe(
      MGMT_SKILL_UPDATE,
    );

    // Nothing was touched: a dry run reports what it would do, never an outcome.
    expect(mocks.skills).toHaveLength(1);
    expect(mocks.added).toEqual([]);
    expect(mocks.updated).toEqual([]);
  });

  it('reports a read, so the gate can let it through', () => {
    mocks.skills = [{ id: 'skill-1', name: 'Summarise', category: 'Text', enabled: true } as Skill];

    expect(managementIntentToolName('list skills', agent(ALL_CAPS))).toBe(MGMT_SKILL_READ);
  });

  it('reports nothing when there is no intent, no agent, or no capability', () => {
    expect(managementIntentToolName('hello there', agent(ALL_CAPS))).toBeNull();
    expect(managementIntentToolName('list skills', undefined)).toBeNull();
    expect(managementIntentToolName('delete skill "x"', agent({ skillRead: true }))).toBeNull();
  });

  it('reports the intent for a delete it could not carry out, which is still a decision to hold', () => {
    // The named skill does not exist: the interception would answer "not found", and the gate should
    // still have asked — the call *would* have been a deletion if it had matched.
    expect(managementIntentToolName('delete skill "Ghost"', agent(ALL_CAPS))).toBe(MGMT_SKILL_DELETE);
  });
});
