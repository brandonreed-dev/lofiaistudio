import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '@lofiaistudio/shared';
import { planSync, sameContent, type ProviderEvent } from './calendarSyncPlan';

const SYNCED_AT = '2026-10-15T10:00:00.000Z';

function local(overrides: Partial<CalendarEvent> & { id: string }): CalendarEvent {
  return {
    name: 'Standup',
    date: '2026-10-15',
    startMinutes: 540,
    endMinutes: 570,
    calendarId: 'acc-1',
    sourceAccountId: 'acc-1',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-14T00:00:00.000Z',
    ...overrides,
  };
}

function remote(overrides: Partial<ProviderEvent> = {}): ProviderEvent {
  return {
    uid: 'uid1',
    name: 'Standup',
    date: '2026-10-15',
    startMinutes: 540,
    endMinutes: 570,
    ref: { id: 'uid1', etag: '"etag-1"' },
    ...overrides,
  };
}

describe('planSync', () => {
  it('pushes a local-only event', () => {
    const plan = planSync([local({ id: 'a' })], [], SYNCED_AT);

    expect(plan.push.map((entry) => entry.local.id)).toEqual(['a']);
    expect(plan.insert).toEqual([]);
  });

  it('inserts a remote event with no local counterpart', () => {
    const plan = planSync([], [remote()], SYNCED_AT);

    expect(plan.insert.map((event) => event.uid)).toEqual(['uid1']);
  });

  it('leaves an unchanged pair alone', () => {
    const plan = planSync(
      [local({ id: 'a', providerEventId: 'uid1', providerEtag: '"etag-1"' })],
      [remote()],
      SYNCED_AT,
    );

    expect(plan).toEqual({ insert: [], pull: [], push: [], remove: [] });
  });

  it('pulls when the remote copy changed', () => {
    const plan = planSync(
      [local({ id: 'a', providerEventId: 'uid1', providerEtag: '"etag-1"' })],
      [remote({ name: 'Renamed on the phone' })],
      SYNCED_AT,
    );

    expect(plan.pull).toHaveLength(1);
    expect(plan.pull[0]!.remote.name).toBe('Renamed on the phone');
    expect(plan.push).toEqual([]);
  });

  it('pulls when only the etag changed', () => {
    const plan = planSync([local({ id: 'a', providerEventId: 'uid1', providerEtag: '"old"' })], [remote()], SYNCED_AT);

    expect(plan.pull).toHaveLength(1);
  });

  it('pushes a local edit made since the last sync', () => {
    const plan = planSync(
      [
        local({
          id: 'a',
          name: 'Renamed here',
          providerEventId: 'uid1',
          providerEtag: '"etag-1"',
          updatedAt: '2026-10-15T12:00:00.000Z',
        }),
      ],
      [remote()],
      SYNCED_AT,
    );

    expect(plan.push).toHaveLength(1);
    expect(plan.push[0]!.ref?.id).toBe('uid1');
    expect(plan.pull).toEqual([]);
  });

  it('does not push a local edit that matches the remote already', () => {
    const plan = planSync(
      [local({ id: 'a', providerEventId: 'uid1', providerEtag: '"etag-1"', updatedAt: '2026-10-15T12:00:00.000Z' })],
      [remote()],
      SYNCED_AT,
    );

    expect(plan.push).toEqual([]);
  });

  it('removes a local event deleted on the provider', () => {
    const plan = planSync([local({ id: 'a', providerEventId: 'uid1' })], [], SYNCED_AT);

    expect(plan.remove.map((event) => event.id)).toEqual(['a']);
  });

  it('recreates remotely instead of deleting when the local copy was edited', () => {
    const plan = planSync(
      [local({ id: 'a', providerEventId: 'uid1', updatedAt: '2026-10-15T12:00:00.000Z' })],
      [],
      SYNCED_AT,
    );

    expect(plan.remove).toEqual([]);
    expect(plan.push).toHaveLength(1);
  });

  it('treats everything as locally edited before the first sync', () => {
    const plan = planSync([local({ id: 'a', providerEventId: 'uid1' })], [remote({ name: 'Remote' })]);

    expect(plan.push).toHaveLength(1);
    expect(plan.pull).toEqual([]);
  });
});

describe('sameContent', () => {
  it('ignores the provider identity', () => {
    expect(sameContent(local({ id: 'a', notes: 'x' }), remote({ notes: 'x' }))).toBe(true);
    expect(sameContent(local({ id: 'a' }), remote({ notes: 'x' }))).toBe(false);
  });
});
