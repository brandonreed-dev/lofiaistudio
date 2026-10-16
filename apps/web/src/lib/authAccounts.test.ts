import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_KNOWN_ACCOUNTS,
  clearKnownAccounts,
  mergeKnownAccount,
  parseKnownAccounts,
  readKnownAccounts,
  rememberAccount,
  type KnownAccount,
} from './authAccounts';
import { installMemoryStorage } from '@/stores/shared/testStorage';

installMemoryStorage();

const T1 = '2026-01-01T00:00:00.000Z';
const T2 = '2026-02-01T00:00:00.000Z';

function account(email: string, name = email.split('@')[0]!): KnownAccount {
  return { email, name, lastUsedAt: T1 };
}

describe('mergeKnownAccount', () => {
  it('adds a new account at the front', () => {
    const next = mergeKnownAccount([account('a@x.test')], { email: 'b@x.test', name: 'Bee' }, T2);
    expect(next.map((entry) => entry.email)).toEqual(['b@x.test', 'a@x.test']);
  });

  it('moves an existing account to the front and refreshes its name', () => {
    const next = mergeKnownAccount([account('b@x.test'), account('a@x.test')], { email: 'a@x.test', name: 'Ada' }, T2);
    expect(next.map((entry) => entry.email)).toEqual(['a@x.test', 'b@x.test']);
    expect(next[0]).toMatchObject({ name: 'Ada', lastUsedAt: T2 });
  });

  it('normalises case so one address is one entry', () => {
    const next = mergeKnownAccount([account('ada@x.test')], { email: '  ADA@X.test ', name: 'Ada' }, T2);
    expect(next).toHaveLength(1);
    expect(next[0]?.email).toBe('ada@x.test');
  });

  it('caps the list so the menu cannot grow without bound', () => {
    let list: KnownAccount[] = [];
    for (let index = 0; index < MAX_KNOWN_ACCOUNTS + 3; index += 1) {
      list = mergeKnownAccount(list, { email: `user${index}@x.test`, name: `User ${index}` }, T2);
    }
    expect(list).toHaveLength(MAX_KNOWN_ACCOUNTS);
    expect(list[0]?.email).toBe(`user${MAX_KNOWN_ACCOUNTS + 2}@x.test`);
  });

  it('ignores an empty address', () => {
    expect(mergeKnownAccount([account('a@x.test')], { email: '   ', name: 'Nobody' }, T2)).toHaveLength(1);
  });
});

describe('parseKnownAccounts', () => {
  it('reads a well-formed blob', () => {
    expect(parseKnownAccounts(JSON.stringify([account('a@x.test')]))).toHaveLength(1);
  });

  it('returns nothing for missing, malformed or non-array data', () => {
    expect(parseKnownAccounts(null)).toEqual([]);
    expect(parseKnownAccounts('not json')).toEqual([]);
    expect(parseKnownAccounts('{"email":"a@x.test"}')).toEqual([]);
  });

  it('drops entries missing a required field', () => {
    const mixed = JSON.stringify([account('a@x.test'), { email: 'b@x.test' }, null]);
    expect(parseKnownAccounts(mixed).map((entry) => entry.email)).toEqual(['a@x.test']);
  });
});

describe('rememberAccount / readKnownAccounts', () => {
  beforeEach(() => {
    clearKnownAccounts();
  });

  it('round-trips through storage', () => {
    rememberAccount({ email: 'ada@x.test', name: 'Ada' }, T1);
    expect(readKnownAccounts().map((entry) => entry.email)).toEqual(['ada@x.test']);
  });

  it('starts empty and never stores a password', () => {
    expect(readKnownAccounts()).toEqual([]);
    rememberAccount({ email: 'ada@x.test', name: 'Ada' }, T1);
    const raw = window.localStorage.getItem('localai-auth-known-accounts') ?? '';
    expect(raw).not.toMatch(/password/i);
    expect(Object.keys(readKnownAccounts()[0]!).sort()).toEqual(['email', 'lastUsedAt', 'name']);
  });

  it('forgets everything on clear', () => {
    rememberAccount({ email: 'ada@x.test', name: 'Ada' }, T1);
    clearKnownAccounts();
    expect(readKnownAccounts()).toEqual([]);
  });
});
