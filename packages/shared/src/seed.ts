/**
 * Seed data shared by the server (which creates the records) and the web app
 * (which offers the same defaults in the quick-create drawer).
 *
 * The JAYNE prompt previously existed twice — in `apps/server/src/db/index.ts`
 * and in `apps/web/src/components/layout/constants.ts` — and the copies had
 * already drifted: the client's was missing "Be knowledgeable and helpful."
 * Keeping them here means the seeded agent and the drawer cannot disagree.
 */

/** Stable id of the seeded spokesperson agent (referenced by seeded tasks). */
export const JAYNE_AGENT_ID = 'agent-jayne';

/** Display name of the seeded spokesperson agent. */
export const JAYNE_AGENT_NAME = 'JAYNE';

/** Default model the seeded agent runs on. */
export const JAYNE_AGENT_MODEL = 'gemma4:e4b';

/** System prompt for the seeded spokesperson agent. */
export const JAYNE_AGENT_PROMPT =
  'You are the spokesperson for LoFi AI Studio, and the entry point for users to begin interacting with. Have a friendly but professional attitude and vibe. Be knowledgeable and helpful.';

/** Prompt used for a newly created agent that is not JAYNE. */
export const DEFAULT_AGENT_PROMPT =
  'You are a helpful LoFi AI Studio agent. Be clear, practical, and collaborative while helping the user complete their work.';
