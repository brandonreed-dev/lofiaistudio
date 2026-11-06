import { describe, expect, it } from 'vitest';
import {
  MAX_TOOL_ROUNDS,
  MGMT_MUTATION_TOOL_IDS,
  MGMT_PROJECT_ADD_NODE,
  MGMT_PROJECT_CONNECT_NODES,
  MGMT_PROJECT_READ,
  MGMT_PROJECT_READ_NODES,
  MGMT_PROJECT_UPDATE_NODE,
  MGMT_SKILL_CREATE,
  MGMT_SKILL_DELETE,
  MGMT_SKILL_READ,
  MGMT_SKILL_UPDATE,
} from './constants.js';

/**
 * The tool-name contract.
 *
 * Two things depend on these strings and neither can check them at compile time:
 *
 * - **`toolPolicy`** decides what needs a human's approval. It recognises a management tool by its
 *   `_mgmt_` prefix and asks `MGMT_MUTATION_TOOL_IDS` whether the call writes — so a *read* tool
 *   that drifted into that set would demand approval, and a *write* tool that drifted out of it
 *   would run unattended.
 * - **The assistant's approval card** names the action; a rename here changes what a user reads.
 *
 * So the suite pins the set's *membership*, not just its contents.
 */
describe('agent tool constants', () => {
  it('gives the model a bounded number of rounds', () => {
    expect(MAX_TOOL_ROUNDS).toBeGreaterThan(0);
    // A loop that cannot terminate is a hung run; the cap is the only thing that bounds it.
    expect(MAX_TOOL_ROUNDS).toBeLessThanOrEqual(16);
  });

  it('treats every skill write as a mutation and every skill read as not one', () => {
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_SKILL_CREATE)).toBe(true);
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_SKILL_UPDATE)).toBe(true);
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_SKILL_DELETE)).toBe(true);
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_SKILL_READ)).toBe(false);
  });

  it('treats every project write as a mutation and every project read as not one', () => {
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_PROJECT_ADD_NODE)).toBe(true);
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_PROJECT_UPDATE_NODE)).toBe(true);
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_PROJECT_CONNECT_NODES)).toBe(true);
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_PROJECT_READ)).toBe(false);
    expect(MGMT_MUTATION_TOOL_IDS.has(MGMT_PROJECT_READ_NODES)).toBe(false);
  });

  it('prefixes every id, which is how the policy recognises a management tool', () => {
    for (const id of MGMT_MUTATION_TOOL_IDS) {
      expect(id.startsWith('_mgmt_')).toBe(true);
    }
    for (const id of [MGMT_SKILL_READ, MGMT_PROJECT_READ, MGMT_PROJECT_READ_NODES]) {
      expect(id.startsWith('_mgmt_')).toBe(true);
    }
  });

  it('holds exactly the six mutating tools — no more, no fewer', () => {
    // Deliberately exact: a seventh entry is a new write path, and it needs its own approval story.
    expect([...MGMT_MUTATION_TOOL_IDS].sort()).toEqual(
      [
        MGMT_SKILL_CREATE,
        MGMT_SKILL_UPDATE,
        MGMT_SKILL_DELETE,
        MGMT_PROJECT_ADD_NODE,
        MGMT_PROJECT_UPDATE_NODE,
        MGMT_PROJECT_CONNECT_NODES,
      ].sort(),
    );
  });
});
