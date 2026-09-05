import { describe, it, expect } from 'vitest';
import { filterAgents, parseMention } from './chatInputHelpers';
import type { Agent } from '@lofiaistudio/shared';

const agents: Agent[] = [
  { id: '1', name: 'Alpha', role: 'writer', model: 'gpt-4' },
  { id: '2', name: 'Beta', role: 'coder', model: 'claude-3' },
  { id: '3', name: 'Gamma', role: 'researcher', model: 'gpt-4' },
];

describe('filterAgents', () => {
  it('returns all agents when query is empty', () => {
    expect(filterAgents(agents, '')).toEqual(agents);
  });

  it('filters by name (case-insensitive)', () => {
    expect(filterAgents(agents, 'ALPHA')).toEqual([agents[0]]);
  });

  it('filters by role', () => {
    expect(filterAgents(agents, 'coder')).toEqual([agents[1]]);
  });

  it('filters by model', () => {
    const result = filterAgents(agents, 'gpt-4');
    expect(result).toEqual([agents[0], agents[2]]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(filterAgents(agents, 'zzz')).toEqual([]);
  });
});

describe('parseMention', () => {
  it('returns null when there is no @', () => {
    expect(parseMention('hello world', 11)).toBeNull();
  });

  it('detects an active mention from cursor position', () => {
    const value = 'hi @al';
    expect(parseMention(value, value.length)).toEqual({ query: 'al' });
  });

    it('cancels the mention when a space follows the @', () => {
    const value = 'hi @ al';
    // cursor right after the space following the @, so the segment reads '@ '
    expect(parseMention(value, 5)).toBeNull();
  });

  it('only considers the @ before the cursor', () => {
    const value = 'hi @al @be';
    // cursor in the first mention
    expect(parseMention(value, 6)).toEqual({ query: 'al' });
  });

  it('returns an empty query right after @', () => {
    const value = 'say @';
    expect(parseMention(value, value.length)).toEqual({ query: '' });
  });
});
