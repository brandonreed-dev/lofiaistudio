import type { Skill } from '@lofiaistudio/shared';
import { defined, resolveProjectId } from '@lofiaistudio/shared';
import { executeHttpSkillRequest } from '../httpSkillExecutor.js';
import { measureSkillRun, recordSkillRun } from '../services/skills/skillRunRecorder.js';
import { executeStudioSkill } from '../services/skills/studioSkillExecutor.js';
import { agentRepository, projectRepository, skillRepository } from '../services/repositories/index.js';

function toolFnNameForSkill(skill: Skill): string {
  return `s_${skill.id.replace(/[^a-zA-Z0-9]/g, '_')}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function buildToolParameters(skill: Skill): Record<string, unknown> {
  if (skill.configSchema && typeof skill.configSchema === 'object' && 'type' in skill.configSchema) {
    return skill.configSchema as Record<string, unknown>;
  }
  const defaults = skill.runInputDefaults ?? {};
  const properties: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(defaults)) {
    properties[k] = {
      type: typeof v === 'number' ? 'number' : 'string',
      description: k,
    };
  }
  if (Object.keys(properties).length === 0) {
    return {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Arguments as JSON string hints' },
      },
    };
  }
  return { type: 'object', properties, required: Object.keys(properties) };
}

export function buildOllamaToolsFromSkills(skills: Skill[]): {
  tools: unknown[];
  toolNameToSkillId: Map<string, string>;
} {
  const toolNameToSkillId = new Map<string, string>();
  const tools = skills.map((skill) => {
    const name = toolFnNameForSkill(skill);
    toolNameToSkillId.set(name, skill.id);
    return {
      type: 'function',
      function: {
        name,
        description: `${skill.name}. ${skill.description || ''}`.trim(),
        parameters: buildToolParameters(skill),
      },
    };
  });
  return { tools, toolNameToSkillId };
}

/** Who is calling the skill, for the run log. Both are absent when nothing knows them. */
export interface SkillRunOrigin {
  agentId?: string;
  sessionId?: string;
  /** The project the run belongs to; resolved from the agent when the caller omits it. */
  projectId?: string;
}

/**
 * Invoke one skill as an agent tool, recording the run.
 *
 * The record is written here rather than by each caller because this is the single
 * choke point every agent surface goes through — chat, a group room, a scheduled task —
 * and a run that went unrecorded on one of them would make the Skills panel's figures
 * quietly incomplete.
 */
export async function invokeSkillForAgentChat(
  skill: Skill,
  rawArgs: Record<string, unknown>,
  apiBaseUrl: string,
  origin: SkillRunOrigin = {},
): Promise<unknown> {
  // `defined` rather than `{ agentId: origin.agentId }`: `exactOptionalPropertyTypes`
  // separates an absent key from one set to `undefined`, so the key has to stay out.
  const runMeta = {
    skillId: skill.id,
    skillName: skill.name,
    trigger: 'agent' as const,
    ...defined('agentId', origin.agentId),
    ...defined('sessionId', origin.sessionId),
    // The agent's project at call time, so a skills panel filtered to a project can see its own runs.
    projectId:
      origin.projectId ??
      resolveProjectId(
        agentRepository.list().find((agent) => agent.id === origin.agentId) ?? {},
        projectRepository.list(),
      ),
  };

  if (skill.executionType === 'http' && skill.endpoint) {
    const { status, result } = await measureSkillRun(
      { ...runMeta, httpStatus: (out: { status: number }) => out.status },
      () => executeHttpSkillRequest(skill, rawArgs, {}),
    );
    return { httpStatus: status, result };
  }
  if (skill.executionType === 'workflow' && skill.workflowId) {
    try {
      const res = await fetch(
        `${apiBaseUrl.replace(/\/$/, '')}/api/workflows/${encodeURIComponent(skill.workflowId)}/run`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trigger: 'manual', input: rawArgs }),
        },
      );
      const data = (await res.json()) as { success?: boolean; error?: string; data?: unknown };
      if (!data.success) {
        throw new Error(data.error ?? `Workflow run failed (${res.status})`);
      }
      // No duration: the nested run carries its own in `workflowRuns`, and the trigger's
      // latency is not what a reader means by this skill's latency. All three execution
      // paths follow this rule so one skill's average is never a mix of two clocks.
      recordSkillRun({ ...runMeta, status: 'completed' });
      return data.data;
    } catch (error) {
      recordSkillRun({ ...runMeta, status: 'failed', error: errorMessage(error) });
      throw error;
    }
  }
  if (skill.executionType === 'studio') {
    // A studio skill does its work in-process, so it is timed here — the one execution path that
    // can report a real duration for *this* skill (`docs/skills.md`).
    const outcome = await measureSkillRun(runMeta, () => executeStudioSkill(skill, rawArgs));
    return { operation: outcome.operation, label: outcome.label, result: outcome.result };
  }
  // An internal skill has no executor here — the answer below says so, and the run log
  // records a **skip** rather than a completion so the panel never counts work that did
  // not happen.
  recordSkillRun({ ...runMeta, status: 'skipped' });
  return { note: 'Internal skill — no automatic execution in chat', skillName: skill.name };
}

export function loadEnabledAgentSkills(agentId: string | undefined): Skill[] {
  if (!agentId) return [];
  const agent = agentRepository.list().find((a) => a.id === agentId);
  if (!agent?.skillIds?.length) return [];
  const all = skillRepository.list();
  return agent.skillIds.map((id) => all.find((s) => s.id === id)).filter((s): s is Skill => Boolean(s && s.enabled));
}
