import { describe, expect, it } from 'vitest';
import type { Agent, Skill } from '@lofiaistudio/shared';
import { AGENT_TEMPLATES } from './agentCatalog';
import {
  AGENT_EDITOR_SECTIONS,
  activeSectionId,
  agentPayloadFromDraft,
  applyTemplate,
  draftAvatar,
  draftFromAgent,
  draftSkillCategories,
  emptyAgentDraft,
  grantedCapabilityLabels,
  isDraftDirty,
  nameProblem,
  namedSelection,
  normalizeCapabilities,
  skillGroups,
  templateAgentName,
  toggleId,
} from './agentEditorHelpers';

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'a1',
    name: 'Scout',
    role: 'Researcher',
    model: 'qwen3:4b',
    systemPrompt: 'You research things.',
    status: 'idle',
    project: 'Clips',
    avatar: 'S',
    colorA: '#14b8a6',
    colorB: '#0ea5e9',
    skillIds: ['sk1'],
    workflowIds: ['wf1'],
    runCount: 0,
    capabilities: {
      skillRead: true,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: true,
      projectWrite: false,
    },
    greeting: 'Ready.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const blankTemplate = AGENT_TEMPLATES.find((template) => template.id === 'blank')!;
const coderTemplate = AGENT_TEMPLATES.find((template) => template.id === 'coder')!;

describe('draftFromAgent', () => {
  it('reads a full row into the draft', () => {
    const draft = draftFromAgent(agent());
    expect(draft.name).toBe('Scout');
    expect(draft.project).toBe('Clips');
    expect(draft.status).toBe('idle');
    expect(draft.skillIds).toEqual(['sk1']);
    expect(draft.capabilities.projectRead).toBe(true);
  });

  it('reads a partial row without throwing', () => {
    // The crash this guards against was a `.some()` on an absent array, so the
    // absent fields are the point of the test.
    const partial = { id: 'a9', name: 'Half', createdAt: '', updatedAt: '' } as unknown as Agent;
    const draft = draftFromAgent(partial);
    expect(draft.skillIds).toEqual([]);
    expect(draft.workflowIds).toEqual([]);
    expect(draft.capabilities).toEqual(normalizeCapabilities(undefined));
    expect(draft.project).toBe('Internal');
    expect(draft.status).toBe('active');
  });

  it('falls back to the older voiceModel for the TTS model', () => {
    const draft = draftFromAgent(agent({ voiceModel: 'Piper', ttsModel: undefined }));
    expect(draft.ttsModel).toBe('Piper');
  });

  it('starts a new agent from the mock defaults', () => {
    const draft = emptyAgentDraft();
    expect(draft.name).toBe('');
    expect(draft.greeting).toBe('Hello! How can I help?');
    expect(draft.model).toBeTruthy();
  });
});

describe('normalizeCapabilities', () => {
  it('treats a missing flag as off rather than undefined', () => {
    expect(normalizeCapabilities({ skillRead: true })).toEqual({
      skillRead: true,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: false,
      projectWrite: false,
    });
  });
});
describe('agentPayloadFromDraft', () => {
  it('writes every capability the runner honours', () => {
    // The regression: the shared drawer's builder returned four of the six, and an
    // update merges the patch, so `projectRead`/`projectWrite` were erased on save.
    const payload = agentPayloadFromDraft(draftFromAgent(agent()), agent());
    expect(payload.capabilities).toEqual({
      skillRead: true,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: true,
      projectWrite: false,
    });
  });

  it('round-trips the context length and clears it with null', () => {
    const stored = draftFromAgent(agent({ contextLength: 65536 }));
    expect(stored.contextLength).toBe(65536);
    expect(agentPayloadFromDraft(stored, agent()).contextLength).toBe(65536);

    // `null` (Auto) must be *written*, not omitted: the PUT merges, so an omitted key would keep
    // the previously configured window for ever.
    const cleared = { ...stored, contextLength: null };
    expect(agentPayloadFromDraft(cleared, agent()).contextLength).toBeNull();

    expect(emptyAgentDraft().contextLength).toBeNull();
    expect(draftFromAgent(agent()).contextLength).toBeNull();
  });

  it('round-trips the Craft app allow-list and marks it dirty', () => {
    const draft = { ...draftFromAgent(agent()), craftAppIds: ['photocraft'] };

    expect(agentPayloadFromDraft(draft, agent()).craftAppIds).toEqual(['photocraft']);
    expect(isDraftDirty(draft, agent())).toBe(true);
    expect(draftFromAgent({ ...agent(), craftAppIds: ['photocraft'] }).craftAppIds).toEqual(['photocraft']);
  });

  it('round-trips the MCP server allow-list and marks it dirty', () => {
    const draft = { ...draftFromAgent(agent()), mcpServerIds: ['unity'] };

    expect(agentPayloadFromDraft(draft, agent()).mcpServerIds).toEqual(['unity']);
    expect(isDraftDirty(draft, agent())).toBe(true);
    expect(draftFromAgent({ ...agent(), mcpServerIds: ['unity'] }).mcpServerIds).toEqual(['unity']);
  });

  it('does not turn a legacy absent grant into "none" on an untouched save', () => {
    // Absent means "every ready app"/"every enabled server". A rename must not silently revoke it.
    const legacy = agent();
    const draft = draftFromAgent(legacy);

    const payload = agentPayloadFromDraft(draft, legacy);

    expect(payload.craftAppIds).toBeUndefined();
    expect(payload.mcpServerIds).toBeUndefined();
    expect(isDraftDirty(draft, legacy)).toBe(false);
  });

  it('writes a grant added to a legacy draft, even before the sentinel is cleared', () => {
    const legacy = agent();
    const draft = { ...draftFromAgent(legacy), craftAppIds: ['wordcraft'] };

    expect(agentPayloadFromDraft(draft, legacy).craftAppIds).toEqual(['wordcraft']);
    expect(isDraftDirty(draft, legacy)).toBe(true);
  });

  it('round-trips the subagent allow-list and marks it dirty', () => {
    const draft = { ...draftFromAgent(agent()), subagentIds: ['agent-2'] };

    expect(agentPayloadFromDraft(draft, agent()).subagentIds).toEqual(['agent-2']);
    expect(isDraftDirty(draft, agent())).toBe(true);
    expect(draftFromAgent({ ...agent(), subagentIds: ['agent-2'] }).subagentIds).toEqual(['agent-2']);
  });

  it('keeps a newly granted project write', () => {
    const draft = draftFromAgent(agent());
    draft.capabilities.projectWrite = true;
    expect(agentPayloadFromDraft(draft, agent()).capabilities?.projectWrite).toBe(true);
  });

  it('names an unnamed agent rather than saving an empty name', () => {
    const draft = { ...emptyAgentDraft(), name: '   ' };
    expect(agentPayloadFromDraft(draft).name).toBe('Untitled');
    expect(nameProblem(draft)).toBe('Give the agent a name first.');
  });

  it('derives the avatar initial for a new agent and keeps a stored one', () => {
    expect(agentPayloadFromDraft({ ...emptyAgentDraft(), name: 'scout' }).avatar).toBe('S');
    expect(agentPayloadFromDraft({ ...draftFromAgent(agent()), name: 'Renamed' }, agent()).avatar).toBe('S');
  });

  it('writes the project id and the scope, so the editor no longer saves a bare name', () => {
    // `P-3`: the field used to be free text, which meant a new agent carried no `projectId` at all and the
    // scope filters could not see it.
    const draft = { ...emptyAgentDraft(), name: 'Scout', project: 'AI Clips', projectId: 'project-aiclip' };
    expect(agentPayloadFromDraft(draft)).toMatchObject({
      project: 'AI Clips',
      projectId: 'project-aiclip',
      scope: 'project',
    });
  });

  it('writes global explicitly, and clears it explicitly', () => {
    const base = { ...emptyAgentDraft(), name: 'Scout', project: 'AI Clips', projectId: 'project-aiclip' };

    expect(agentPayloadFromDraft({ ...base, global: true }).scope).toBe('global');
    // Written on every save: a PUT merges, so leaving the key out would leave a once-global agent global.
    expect(agentPayloadFromDraft({ ...base, global: false }).scope).toBe('project');
  });

  it('reads the stored id and scope back into the draft', () => {
    const stored = { ...agent(), projectId: 'project-aiclip', scope: 'global' as const };
    expect(draftFromAgent(stored)).toMatchObject({ projectId: 'project-aiclip', global: true });
    // An agent stored before scoping has no id; the select resolves its name instead of moving it.
    expect(draftFromAgent({ ...agent(), projectId: undefined })).toMatchObject({ projectId: '', global: false });
  });

  it('only seeds runCount for a new agent', () => {
    expect(agentPayloadFromDraft(emptyAgentDraft()).runCount).toBe(0);
    expect(agentPayloadFromDraft(draftFromAgent(agent()), agent()).runCount).toBeUndefined();
  });

  it('keeps voiceModel in step with the TTS model', () => {
    const draft = { ...draftFromAgent(agent()), ttsModel: 'Kokoro' };
    const payload = agentPayloadFromDraft(draft, agent());
    expect(payload.ttsModel).toBe('Kokoro');
    expect(payload.voiceModel).toBe('Kokoro');
  });
});

describe('isDraftDirty', () => {
  it('is clean for an untouched existing agent', () => {
    expect(isDraftDirty(draftFromAgent(agent()), agent())).toBe(false);
  });

  it('is clean for a fresh draft of a new agent', () => {
    expect(isDraftDirty(emptyAgentDraft())).toBe(false);
  });

  it('ignores whitespace-only edits', () => {
    expect(isDraftDirty({ ...draftFromAgent(agent()), name: ' Scout ' }, agent())).toBe(false);
  });

  it('ignores the order of the selected ids', () => {
    const two = agent({ skillIds: ['sk1', 'sk2'] });
    expect(isDraftDirty({ ...draftFromAgent(two), skillIds: ['sk2', 'sk1'] }, two)).toBe(false);
  });

  it.each([
    ['name', { name: 'Renamed' }],
    ['project', { project: 'Other' }],
    ['model', { model: 'gemma3:4b' }],
    ['prompt', { systemPrompt: 'Different.' }],
    ['greeting', { greeting: 'Hi!' }],
    ['skills', { skillIds: ['sk1', 'sk2'] }],
    ['workflows', { workflowIds: [] }],
    ['colours', { colorA: '#000000' }],
    ['voice', { ttsModel: 'Kokoro' }],
  ])('detects a change to %s', (_label, patch) => {
    expect(isDraftDirty({ ...draftFromAgent(agent()), ...patch }, agent())).toBe(true);
  });

  it('detects a capability change, including the two that used to be dropped', () => {
    const draft = draftFromAgent(agent());
    draft.capabilities.projectWrite = true;
    expect(isDraftDirty(draft, agent())).toBe(true);
  });
});

describe('templates', () => {
  it('leaves the name empty for the blank persona', () => {
    const draft = applyTemplate(emptyAgentDraft(), blankTemplate);
    expect(draft.name).toBe('');
    expect(templateAgentName(blankTemplate)).toBe('');
  });

  it('seeds the persona role and prompt', () => {
    const draft = applyTemplate(emptyAgentDraft(), coderTemplate);
    expect(draft.name).toBe('Coder');
    expect(draft.role).toBe(coderTemplate.role);
    expect(draft.systemPrompt).toBe(coderTemplate.systemPrompt);
  });
});

describe('toggleId', () => {
  it('adds and removes without mutating the input', () => {
    const ids = ['a'];
    expect(toggleId(ids, 'b')).toEqual(['a', 'b']);
    expect(toggleId(ids, 'a')).toEqual([]);
    expect(ids).toEqual(['a']);
  });
});

describe('selection helpers', () => {
  const skills = [
    { id: 'sk1', name: 'Triage', category: 'Email' },
    { id: 'sk2', name: 'Summarise', category: 'Email' },
    { id: 'sk3', name: 'Screenshot', category: 'Media' },
    { id: 'sk4', name: 'Odd one', category: undefined },
  ] as unknown as Skill[];

  it('groups skills by category and names the uncategorised ones', () => {
    const groups = skillGroups(skills);
    expect(groups.map((group) => group.category)).toEqual(['Email', 'Media', 'Uncategorised']);
    expect(groups[0]!.skills.map((skill) => skill.name)).toEqual(['Triage', 'Summarise']);
  });

  it('names a selection in catalogue order and skips unknown ids', () => {
    expect(namedSelection(['sk3', 'sk1', 'gone'], skills)).toEqual(['Triage', 'Screenshot']);
  });

  it('reports the draft tool categories from the skills it selects', () => {
    const draft = { ...emptyAgentDraft(), skillIds: ['sk2', 'sk3'] };
    expect(draftSkillCategories(draft, skills)).toEqual(['Email', 'Media']);
  });

  it('labels the granted capabilities', () => {
    const draft = draftFromAgent(agent());
    draft.capabilities.projectWrite = true;
    expect(grantedCapabilityLabels(draft)).toEqual(['Read skills', 'Read project files', 'Write project files']);
  });

  it('derives the avatar letter from the name', () => {
    expect(draftAvatar({ ...emptyAgentDraft(), name: 'scout' })).toBe('S');
    expect(draftAvatar(emptyAgentDraft())).toBe('A');
  });
});

describe('activeSectionId', () => {
  const tops = AGENT_EDITOR_SECTIONS.map((section, index) => ({ id: section.id, top: index * 200 }));

  it('is the first section at the top of the list', () => {
    expect(activeSectionId(tops, 0)).toBe('identity');
  });

  it('follows the scroll position', () => {
    expect(activeSectionId(tops, 210)).toBe('brain');
    expect(activeSectionId(tops, 620)).toBe('skills');
    expect(activeSectionId(tops, 820)).toBe('integrations');
    expect(activeSectionId(tops, 1020)).toBe('permissions');
    // Scrolled past everything, the last section is the one being read.
    expect(activeSectionId(tops, 9999)).toBe('triggers');
  });

  it('has nothing to report before the sections are measured', () => {
    expect(activeSectionId([], 0)).toBeNull();
  });
});
