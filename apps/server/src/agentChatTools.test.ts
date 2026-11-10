import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from './test-utils/cleanupStore.js';

/**
 * The agent-chat tool façade.
 *
 * It exists so two importers (`websocket/chatHandler` and `agentTools/runner`'s callers) can reach
 * the tool builders through one module instead of five. That makes it a *barrel with a contract*:
 * a rename inside `agentTools/*` must not silently remove a name a caller imports, and the barrel is
 * excluded from coverage because it holds no logic — so this list is the only thing standing between
 * a rename and a `TypeError` at run time.
 *
 * **The store is isolated before the import.** The façade reaches `agentTools/runner`, which imports
 * the repositories, which open SQLite **at import** — so a static import here opened the user's real
 * store and raced every other suite that did the same (`disk I/O error` under load). That is the B-9
 * shape from `docs/refactor/16-security-audit.md`, and the fix is its: point the config directory at
 * a throwaway folder first, then import dynamically.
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

let facade: typeof import('./agentChatTools.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-agent-chat-tools-'));
  process.env['LOFIAISTUDIO_CONFIG_DIR'] = root;
  facade = await import('./agentChatTools.js');
});

afterAll(async () => {
  delete process.env['LOFIAISTUDIO_CONFIG_DIR'];
  await cleanupIsolatedStore(root);
});

describe('agentChatTools façade', () => {
  it('exports every function its callers import', () => {
    for (const name of EXPECTED_EXPORTS) {
      expect(typeof (facade as unknown as Record<string, unknown>)[name], name).toBe('function');
    }
  });

  it('exports nothing else, so the surface stays the one callers know', () => {
    // A new export belongs in the module that owns it; adding one here is how a barrel starts
    // to look like an API.
    expect(Object.keys(facade).sort()).toEqual([...EXPECTED_EXPORTS].sort());
  });
});
