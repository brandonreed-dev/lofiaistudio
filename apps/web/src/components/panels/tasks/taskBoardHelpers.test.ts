import { describe, expect, it } from 'vitest';
import type { Agent, Task, User } from '@lofiaistudio/shared';
import {
  assigneeOptions,
  boardSummary,
  columnCounts,
  filterTasks,
  formatDueDate,
  isOverdue,
  nextTaskKey,
  planDrop,
  resolveAssignee,
  subtaskProgress,
  tasksByColumn,
  todayIso,
} from './taskBoardHelpers';

/**
 * The board's rules, without a DOM.
 *
 * The interesting ones are the drop planner (a card's new position, and the column
 * renumber that only happens when the midpoint has no room) and the assignee
 * resolution (agent vs person, decided by which collection holds the id).
 */

function task(overrides: Partial<Task> & { id: string }): Task {
  return {
    name: 'A card',
    status: 'todo',
    priority: 'medium',
    labels: [],
    subtasks: [],
    comments: [],
    order: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const agent: Agent = {
  id: 'agent-jayne',
  name: 'JAYNE',
  role: 'assistant',
  model: 'gemma4:e4b',
  systemPrompt: '',
  status: 'active',
  project: 'Internal',
  avatar: 'J',
  colorA: '#0ea5e9',
  colorB: '#6366f1',
  skillIds: [],
  workflowIds: [],
  runCount: 0,
  capabilities: {
    skillRead: false,
    skillCreate: false,
    skillUpdate: false,
    skillDelete: false,
    projectRead: false,
    projectWrite: false,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const user: User = {
  id: 'user-brandon',
  email: 'brandon@example.com',
  name: 'Brandon',
  role: 'owner',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('filterTasks', () => {
  const cards = [
    task({ id: 'a', name: 'Ship the board', key: 'LFS-101', priority: 'urgent', labels: ['Feature'], projectId: 'p1' }),
    task({ id: 'b', name: 'Fix the icon', key: 'LFS-102', description: 'Temporal dead zone', labels: ['Bug'] }),
    task({ id: 'c', name: 'Docs pass', assigneeId: 'agent-jayne', projectId: 'p2' }),
  ];

  it('returns everything when nothing is filtered', () => {
    expect(filterTasks(cards, { query: '', assigneeId: '', priority: 'all', label: 'all' })).toHaveLength(3);
  });

  it('matches the query against the title, the key and the description', () => {
    const filters = { query: '', assigneeId: '', priority: 'all' as const, label: 'all' as const };
    expect(filterTasks(cards, { ...filters, query: 'ship' }).map((c) => c.id)).toEqual(['a']);
    expect(filterTasks(cards, { ...filters, query: 'lfs-102' }).map((c) => c.id)).toEqual(['b']);
    expect(filterTasks(cards, { ...filters, query: 'temporal' }).map((c) => c.id)).toEqual(['b']);
  });

  it('narrows by assignee, priority and label independently', () => {
    const base = { query: '', assigneeId: '', priority: 'all' as const, label: 'all' as const };
    expect(filterTasks(cards, { ...base, assigneeId: 'agent-jayne' }).map((c) => c.id)).toEqual(['c']);
    expect(filterTasks(cards, { ...base, priority: 'urgent' }).map((c) => c.id)).toEqual(['a']);
    expect(filterTasks(cards, { ...base, label: 'Bug' }).map((c) => c.id)).toEqual(['b']);
  });

  it('leaves the project to the Studio-wide scope, not the filter bar', () => {
    // The board used to filter by a project of its own; that is `projectScopeStore` now (one rule
    // for every panel), so a card in another project is not narrowed here.
    const base = { query: '', assigneeId: '', priority: 'all' as const, label: 'all' as const };
    expect(filterTasks(cards, base)).toHaveLength(3);
  });
});

describe('tasksByColumn', () => {
  it('buckets by status and orders each column by order', () => {
    const buckets = tasksByColumn([
      task({ id: 'b', status: 'todo', order: 2 }),
      task({ id: 'a', status: 'todo', order: 1 }),
      task({ id: 'd', status: 'done', order: 0 }),
    ]);

    expect(buckets.todo.map((c) => c.id)).toEqual(['a', 'b']);
    expect(buckets.done.map((c) => c.id)).toEqual(['d']);
    expect(buckets.backlog).toEqual([]);
  });

  it('breaks a tie on order with the creation time, so the sort is never arbitrary', () => {
    const buckets = tasksByColumn([
      task({ id: 'later', status: 'todo', order: 0, createdAt: '2026-02-01T00:00:00.000Z' }),
      task({ id: 'earlier', status: 'todo', order: 0, createdAt: '2026-01-01T00:00:00.000Z' }),
    ]);

    expect(buckets.todo.map((c) => c.id)).toEqual(['earlier', 'later']);
  });

  it('keeps a card with an unknown status on the board instead of hiding it', () => {
    const buckets = tasksByColumn([task({ id: 'odd', status: 'blocked' as never })]);

    expect(buckets.backlog.map((c) => c.id)).toEqual(['odd']);
  });

  it('counts per column', () => {
    const counts = columnCounts([
      task({ id: 'a', status: 'todo' }),
      task({ id: 'b', status: 'todo' }),
      task({ id: 'c', status: 'review' }),
    ]);

    expect(counts.todo).toBe(2);
    expect(counts.review).toBe(1);
    expect(counts.done).toBe(0);
  });
});

describe('nextTaskKey', () => {
  it('starts at the first key on an empty board', () => {
    expect(nextTaskKey([])).toBe('LFS-101');
  });

  it('continues from the highest key, ignoring other prefixes and malformed keys', () => {
    expect(nextTaskKey([task({ id: 'a', key: 'LFS-101' }), task({ id: 'b', key: 'LFS-104' })])).toBe('LFS-105');
    expect(nextTaskKey([task({ id: 'c', key: 'JIRA-9' }), task({ id: 'd', key: 'LFS-abc' })])).toBe('LFS-101');
    expect(nextTaskKey([task({ id: 'e' })])).toBe('LFS-101');
  });
});

describe('planDrop', () => {
  const column = [
    task({ id: 'a', status: 'todo', order: 0 }),
    task({ id: 'b', status: 'todo', order: 1 }),
    task({ id: 'c', status: 'todo', order: 2 }),
  ];

  it('appends when there is nothing to land above', () => {
    expect(planDrop(column, 'todo', null)).toEqual({ order: 3, renumber: [] });
  });

  it('splits the gap between two neighbours', () => {
    // Dropped between a (0) and b (1).
    expect(planDrop(column, 'todo', 'b')).toEqual({ order: 0.5, renumber: [] });
  });

  it('takes the free slot above the first card when there is one', () => {
    const spaced = [task({ id: 'a', status: 'todo', order: 5 })];
    expect(planDrop(spaced, 'todo', 'a')).toEqual({ order: 4, renumber: [] });
  });

  it('renumbers the column when there is no room above the first card', () => {
    // `a` is already at 0, so there is nothing between "above a" and a.
    expect(planDrop(column, 'todo', 'a')).toEqual({
      order: 0,
      renumber: [
        { id: 'a', order: 1 },
        { id: 'b', order: 2 },
        { id: 'c', order: 3 },
      ],
    });
  });

  it('renumbers when two cards share an order (an imported board)', () => {
    const tied = [task({ id: 'a', status: 'todo', order: 1 }), task({ id: 'b', status: 'todo', order: 1 })];

    expect(planDrop(tied, 'todo', 'b')).toEqual({
      order: 1,
      renumber: [
        { id: 'a', order: 0 },
        { id: 'b', order: 2 },
      ],
    });
  });

  it('leaves the moving card out of its own column when reordering', () => {
    // `a` is dragged below `c`: the column it is planned against must not contain it,
    // or the card would be compared with itself.
    expect(planDrop(column, 'todo', null, 'a')).toEqual({ order: 3, renumber: [] });
    expect(planDrop(column, 'todo', 'b', 'c')).toEqual({ order: 0.5, renumber: [] });
  });

  it('appends when the card it was dropped above is not there any more', () => {
    expect(planDrop(column, 'todo', 'gone')).toEqual({ order: 3, renumber: [] });
  });

  it('lands in an empty column at the top', () => {
    expect(planDrop(column, 'done', null)).toEqual({ order: 0, renumber: [] });
  });
});

describe('due dates', () => {
  it('is late when the due day has passed and the card is not done', () => {
    expect(isOverdue(task({ id: 'a', dueDate: '2026-10-01' }), '2026-10-15')).toBe(true);
  });

  it('is not late on the due day itself, when it is done, or with no due date', () => {
    expect(isOverdue(task({ id: 'a', dueDate: '2026-10-15' }), '2026-10-15')).toBe(false);
    expect(isOverdue(task({ id: 'b', dueDate: '2026-10-01', status: 'done' }), '2026-10-15')).toBe(false);
    expect(isOverdue(task({ id: 'c' }), '2026-10-15')).toBe(false);
  });

  it('formats a due date the way the card shows it', () => {
    expect(formatDueDate('2026-10-24')).toBe(
      new Date(2026, 9, 24).toLocaleDateString([], { month: 'short', day: 'numeric' }),
    );
    // A value that is not a date is shown as-is rather than as "Invalid Date".
    expect(formatDueDate('soon')).toBe('soon');
  });

  it('builds today as a local YYYY-MM-DD, padded', () => {
    expect(todayIso(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('progress and summary', () => {
  it('counts ticked subtasks', () => {
    const card = task({
      id: 'a',
      subtasks: [
        { id: 's1', title: 'One', done: true },
        { id: 's2', title: 'Two', done: false },
      ],
    });

    expect(subtaskProgress(card)).toEqual({ done: 1, total: 2 });
    expect(subtaskProgress(task({ id: 'b' }))).toEqual({ done: 0, total: 0 });
  });

  it('states the filter only when something is hidden', () => {
    expect(boardSummary(4, 4)).toBe('4 tasks');
    expect(boardSummary(1, 1)).toBe('1 task');
    expect(boardSummary(12, 3)).toBe('3 of 12 tasks');
  });
});

describe('assignees', () => {
  it('resolves an agent from the agents collection, with its own colour', () => {
    expect(resolveAssignee('agent-jayne', [agent], [user])).toEqual({
      id: 'agent-jayne',
      name: 'JAYNE',
      kind: 'agent',
      color: '#0ea5e9',
      initials: 'J',
    });
  });

  it('resolves a person from the users collection, with a derived colour', () => {
    const view = resolveAssignee('user-brandon', [agent], [user]);

    expect(view?.kind).toBe('user');
    expect(view?.name).toBe('Brandon');
    expect(view?.color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('returns nothing for an unassigned card or an id no collection holds', () => {
    expect(resolveAssignee(undefined, [agent], [user])).toBeNull();
    expect(resolveAssignee('agent-gone', [agent], [user])).toBeNull();
  });

  it('lists agents before people, so an agent-only studio still has options', () => {
    const options = assigneeOptions([agent], [user]);

    expect(options.map((option) => option.id)).toEqual(['agent-jayne', 'user-brandon']);
    expect(assigneeOptions([agent], []).map((option) => option.kind)).toEqual(['agent']);
  });
});
