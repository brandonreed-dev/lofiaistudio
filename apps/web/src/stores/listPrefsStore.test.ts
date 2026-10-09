import { describe, it, expect, beforeEach, vi } from 'vitest';
import { installMemoryStorage } from './shared/testStorage';

installMemoryStorage();

import { useAgentListPrefs, useSkillListPrefs } from './listPrefsStore';

describe('list prefs stores', () => {
  beforeEach(() => {
    localStorage.clear();
    useAgentListPrefs.setState({ tags: {}, starredIds: new Set() });
    useSkillListPrefs.setState({ tags: {}, starredIds: new Set() });
  });

  // The panels used to persist through `useStarredIds('agents')` / `useItemTags('agents')`
  // and their `skills` equivalents. These keys are load-bearing: users already have
  // data stored under them, so the slice migration must not change them.
  it('persists agents under the legacy localStorage keys', () => {
    useAgentListPrefs.getState().toggleStar('agent-1');
    useAgentListPrefs.getState().addTag('agent-1', 'research');

    expect(JSON.parse(localStorage.getItem('localai-agents-starredIds')!)).toEqual(['agent-1']);
    expect(JSON.parse(localStorage.getItem('localai-agents-tags')!)).toEqual({ 'agent-1': ['research'] });
  });

  it('persists skills under the legacy localStorage keys', () => {
    useSkillListPrefs.getState().toggleStar('skill-1');
    useSkillListPrefs.getState().addTag('skill-1', 'http');

    expect(JSON.parse(localStorage.getItem('localai-skills-starredIds')!)).toEqual(['skill-1']);
    expect(JSON.parse(localStorage.getItem('localai-skills-tags')!)).toEqual({ 'skill-1': ['http'] });
  });

  it('keeps the two kinds independent', () => {
    useAgentListPrefs.getState().toggleStar('shared-id');
    expect(useAgentListPrefs.getState().isStarred('shared-id')).toBe(true);
    expect(useSkillListPrefs.getState().isStarred('shared-id')).toBe(false);
  });

  it('loads previously persisted values at store-creation time', async () => {
    localStorage.setItem('localai-agents-starredIds', JSON.stringify(['persisted']));
    localStorage.setItem('localai-skills-tags', JSON.stringify({ 'skill-9': ['legacy'] }));
    vi.resetModules();
    const fresh = await import('./listPrefsStore');

    expect(fresh.useAgentListPrefs.getState().isStarred('persisted')).toBe(true);
    expect(fresh.useSkillListPrefs.getState().getTags('skill-9')).toEqual(['legacy']);
  });
});
