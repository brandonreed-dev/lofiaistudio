import { describe, expect, it } from 'vitest';
import type { NavBadgeCounts } from '@/components/layout/navBadges';
import { pageContextFor, pageContextPrompt } from './pageContext';

/**
 * Page context.
 *
 * The suite's job is to pin the two promises the strip makes: every figure comes from a count the
 * shell already took (and names the read it came from), and a page with nothing measured says nothing
 * instead of showing a zero.
 */

const counts: NavBadgeCounts = {
  unreadMessages: 4,
  socialUnread: 2,
  calendarItemsToday: 1,
  agents: 3,
  workflows: 5,
  skills: 6,
  taskSchedules: 3,
  openTasks: 7,
  pendingApprovals: 0,
  projects: 2,
  runningRuntimes: 3,
  totalRuntimes: 7,
  models: 19,
};

describe('pageContextFor', () => {
  it('names the page and the reads behind its summary', () => {
    const context = pageContextFor('jobs', counts);

    expect(context.label).toBe('Jobs');
    expect(context.summary).toBe('3 scheduled jobs');
    expect(context.sources).toEqual(['task schedules collection']);
  });

  it('uses the singular for one', () => {
    expect(pageContextFor('jobs', { ...counts, taskSchedules: 1 }).summary).toBe('1 scheduled job');
    expect(pageContextFor('agents', { ...counts, agents: 1 }).summary).toBe('1 agent');
    expect(pageContextFor('inbox', { ...counts, unreadMessages: 1 }).summary).toBe('1 unread message');
  });

  it('mixes two measured figures where the page shows both', () => {
    expect(pageContextFor('dashboard', counts).summary).toBe('3/7 runtimes connected · 19 models installed');
    // …and names both reads, so the disclosure can be checked.
    expect(pageContextFor('dashboard', counts).sources).toEqual(['runtime status', 'installed models']);
  });

  it('falls back to the page name while the shell has not read anything yet', () => {
    const context = pageContextFor('jobs', null);

    // `null`, not `0`: "nothing is scheduled" and "nothing has been read" are different claims.
    expect(context.summary).toBeNull();
    expect(context.sources).toEqual([]);
    expect(context.label).toBe('Jobs');
  });

  it('says nothing measured for a page the shell does not count', () => {
    const context = pageContextFor('storage', counts);

    expect(context.summary).toBeNull();
    expect(context.sources).toEqual([]);
    expect(context.suggestions.length).toBeGreaterThan(0);
  });

  it('treats the Chat page as measured only when drafts are waiting', () => {
    expect(pageContextFor('text', counts).summary).toBeNull();
    expect(pageContextFor('text', { ...counts, pendingApprovals: 2 }).summary).toBe('2 drafts awaiting approval');
  });

  it('handles a dock opened outside a routed page', () => {
    const context = pageContextFor(null, counts);

    expect(context.label).toBe('this page');
    expect(context.summary).toBeNull();
    expect(context.suggestions).toEqual(['What can you do here?', 'Where do I start?']);
  });

  it('names the figure each measured page shows, and nothing for the rest', () => {
    // One row per page: the sentence and the read it came from. A new measured page has to be added
    // here with its source, which is what keeps the disclosure honest.
    const rows: Array<[Parameters<typeof pageContextFor>[0], string, string]> = [
      ['dashboard', '3/7 runtimes connected · 19 models installed', 'runtime status'],
      ['servers', '3 of 7 runtimes connected', 'runtime status'],
      ['models', '19 models installed across every modality', 'installed models'],
      ['agents', '3 agents', 'agents collection'],
      ['workflows', '5 workflows', 'workflows collection'],
      ['skills', '6 skills', 'skills collection'],
      ['jobs', '3 scheduled jobs', 'task schedules collection'],
      ['tasks', '7 cards in flight', 'board cards not in Done'],
      ['calendar', '1 item today', 'calendar events'],
      ['inbox', '4 unread messages', 'inbox summary'],
      ['socials', '2 unread inbound items', 'social summary'],
      ['projects', '2 projects', 'projects collection'],
    ];

    for (const [view, summary, source] of rows) {
      const context = pageContextFor(view, counts);
      expect(context.summary, `${view} summary`).toBe(summary);
      expect(context.sources, `${view} sources`).toContain(source);
    }

    // The pages the shell does not count stay silent rather than borrowing a neighbour's figure.
    for (const view of ['storage', 'integrations', 'users', 'settings', 'license', 'code', 'image'] as const) {
      expect(pageContextFor(view, counts).summary, `${view} summary`).toBeNull();
    }
  });
});

describe('pageContextPrompt', () => {
  it('states the page and its measured summary', () => {
    const prompt = pageContextPrompt(pageContextFor('jobs', counts));

    expect(prompt).toContain('"Jobs" page');
    expect(prompt).toContain('What that page currently shows: 3 scheduled jobs.');
    expect(prompt.endsWith('\n\n')).toBe(true);
  });

  it('tells the model to ask when nothing is measured', () => {
    const prompt = pageContextPrompt(pageContextFor('storage', counts));

    expect(prompt).toContain('"Storage" page');
    expect(prompt).toContain('No figures from that page are available');
  });

  describe('the project scope', () => {
    it('names the scoped project and what the scope does not cover', () => {
      // The counts are studio-wide while the panels are scoped, so the sentence has to say both — a model
      // told only "7 cards" would answer for a board showing two.
      const prompt = pageContextPrompt(pageContextFor('tasks', counts, { scopeLabel: 'LoFi AI Studio' }));

      expect(prompt).toContain('scoped to the project "LoFi AI Studio"');
      expect(prompt).toContain('only that project');
      expect(prompt).toContain('Studio-wide');
    });

    it('says nothing about scope under All projects', () => {
      const prompt = pageContextPrompt(pageContextFor('tasks', counts, { scopeLabel: null }));

      expect(prompt).not.toContain('scoped to the project');
    });

    it('keeps the scope sentence even when the page measures nothing', () => {
      // "Storage shows no figures" and "Storage is scoped to AI Clips" are both true and both useful.
      const prompt = pageContextPrompt(pageContextFor('storage', counts, { scopeLabel: 'AI Clips' }));

      expect(prompt).toContain('No figures from that page');
      expect(prompt).toContain('AI Clips');
    });
  });
});
