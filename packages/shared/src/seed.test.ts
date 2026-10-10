import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AGENT_PROMPT,
  JAYNE_AGENT_ID,
  JAYNE_AGENT_MODEL,
  JAYNE_AGENT_NAME,
  JAYNE_AGENT_PROMPT,
} from './seed.js';

/**
 * These are change-detectors, not behaviour tests, and it is worth being honest
 * about that: the module is five constants and there is nothing to compute.
 *
 * They are here because the constants are a *shared contract*. The server seeds an
 * agent with `JAYNE_AGENT_ID` and the web drawer offers the same defaults, so a
 * rename silently orphans already-seeded data rather than failing to compile. That
 * is the bug this module was created to fix: the JAYNE prompt used to exist twice,
 * in `apps/server/src/db/index.ts` and in the web's `constants.ts`, and the copies
 * had already drifted.
 */
describe('seed data', () => {
  it('keeps the seeded agent id stable', () => {
    // Seeded tasks reference this by id, so changing it breaks existing databases.
    expect(JAYNE_AGENT_ID).toBe('agent-jayne');
    expect(JAYNE_AGENT_NAME).toBe('JAYNE');
    expect(JAYNE_AGENT_MODEL).toBe('gemma4:e4b');
  });

  it('keeps the sentence the two old copies disagreed about', () => {
    // The web copy was missing this exact sentence. Pinning it makes the drift
    // that prompted the consolidation a test failure rather than a silent
    // difference between what the server seeds and what the drawer shows.
    expect(JAYNE_AGENT_PROMPT).toContain('Be knowledgeable and helpful.');
  });

  it('has a distinct default prompt for agents that are not JAYNE', () => {
    expect(DEFAULT_AGENT_PROMPT).not.toBe(JAYNE_AGENT_PROMPT);
    expect(DEFAULT_AGENT_PROMPT.length).toBeGreaterThan(0);
  });
});
