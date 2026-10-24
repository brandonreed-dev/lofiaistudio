import { describe, expect, it } from 'vitest';
import type { ActivityEvent } from '@lofiaistudio/shared';
import { auditFamilyCounts, auditFamilyFor, auditRows, filterAudit } from './auditHelpers';
import type { AuditFilters } from './types';

function event(type: string, overrides: Partial<ActivityEvent> = {}): ActivityEvent {
  return {
    id: `e-${type}-${overrides.createdAt ?? '1'}`,
    type,
    title: 'Something',
    message: 'A message',
    tone: 'neutral',
    createdAt: '2026-06-01T00:00:00.000Z',
    ...overrides,
  };
}

const FILTERS: AuditFilters = { family: 'all', search: '' };

describe('auditFamilyFor', () => {
  it('classifies each family', () => {
    expect(auditFamilyFor('auth.login.succeeded')).toBe('signin');
    expect(auditFamilyFor('auth.logout')).toBe('signin');
    expect(auditFamilyFor('auth.login.failed')).toBe('failed');
    expect(auditFamilyFor('auth.login.blocked')).toBe('failed');
    expect(auditFamilyFor('roles.updated')).toBe('access');
    expect(auditFamilyFor('security.updated')).toBe('access');
    expect(auditFamilyFor('users.created')).toBe('invite');
    expect(auditFamilyFor('users.sessions.revoked')).toBe('session');
  });

  it('returns `all` for a type no family claims, rather than hiding the row', () => {
    expect(auditFamilyFor('runtime.text.completed')).toBe('all');
    expect(auditFamilyFor('totally.unknown')).toBe('all');
  });
});

describe('auditRows', () => {
  it('labels and classifies each event', () => {
    const rows = auditRows([event('auth.login.succeeded'), event('roles.updated')]);
    expect(rows[0]).toMatchObject({ family: 'signin', label: 'Signed in' });
    expect(rows[1]).toMatchObject({ family: 'access', label: 'Role updated' });
  });
});

describe('auditFamilyCounts', () => {
  it('counts each family, and All is the total', () => {
    const rows = auditRows([
      event('auth.login.succeeded'),
      event('auth.login.failed', { createdAt: '2' }),
      event('roles.updated', { createdAt: '3' }),
      event('runtime.text.completed', { createdAt: '4' }),
    ]);

    expect(auditFamilyCounts(rows)).toEqual({
      all: 4,
      signin: 1,
      failed: 1,
      access: 1,
      invite: 0,
      session: 0,
    });
  });

  it('reports a real zero for a family with no rows', () => {
    expect(auditFamilyCounts([]).all).toBe(0);
  });
});

describe('filterAudit', () => {
  const rows = auditRows([
    event('auth.login.failed', { message: 'Wrong password for ada@example.com' }),
    event('roles.updated', { createdAt: '2', message: 'member updated.' }),
    event('users.created', { createdAt: '3', message: 'Dan was created.' }),
  ]);

  it('filters by family', () => {
    expect(filterAudit(rows, { ...FILTERS, family: 'failed' }).map((row) => row.event.type)).toEqual([
      'auth.login.failed',
    ]);
  });

  it('shows every row under All', () => {
    expect(filterAudit(rows, FILTERS)).toHaveLength(3);
  });

  it('searches the message, the title, the type and the entity', () => {
    expect(filterAudit(rows, { ...FILTERS, search: 'ada@' })).toHaveLength(1);
    expect(filterAudit(rows, { ...FILTERS, search: 'ROLES' })).toHaveLength(1);
    expect(filterAudit(rows, { ...FILTERS, search: 'nobody' })).toHaveLength(0);
  });

  it('applies the family and the search together', () => {
    expect(filterAudit(rows, { family: 'invite', search: 'ada' })).toHaveLength(0);
    expect(filterAudit(rows, { family: 'invite', search: 'dan' })).toHaveLength(1);
  });
});
