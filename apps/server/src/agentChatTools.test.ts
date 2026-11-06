import { describe, expect, it } from 'vitest';
import * as facade from './agentChatTools.js';

/**
 * The agent-chat tool façade.
 *
 * It exists so two importers (`websocket/chatHandler` and `agentTools/runner`'s callers) can reach
 * the tool builders through one module instead of five. That makes it a *barrel with a contract*:
 * a rename inside `agentTools/*` must not silently remove a name a caller imports, and the barrel is
 * excluded from coverage because it holds no logic — so this list is the only thing standing between
 * a rename and a `TypeError` at run time.
 */
const EXPECTED_EXPORTS = [
  // management tools
  'buildManagementTools',
  'handleUserMgmtIntent',
  'safeBuildManagementTools',
  // skills
  'buildOllamaToolsFromSkills',
  'invokeSkillForAgentChat',
  'loadEnabledAgentSkills',
  // workflows
  'buildOllamaToolsFromWorkflows',
  'invokeWorkflowForAgentChat',
  'loadEnabledAgentWorkflows',
  // projects
  'buildProjectTools',
  'safeBuildProjectTools',
  // the loop
  'runAgentToolChat',
];

describe('agentChatTools façade', () => {
  it('exports every function its callers import', () => {
    for (const name of EXPECTED_EXPORTS) {
      expect(typeof (facade as Record<string, unknown>)[name], name).toBe('function');
    }
  });

  it('exports nothing else, so the surface stays the one callers know', () => {
    // A new export belongs in the module that owns it; adding one here is how a barrel starts
    // to look like an API.
    expect(Object.keys(facade).sort()).toEqual([...EXPECTED_EXPORTS].sort());
  });
});
