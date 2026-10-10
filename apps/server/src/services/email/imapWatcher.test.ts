// Must be first: pins the store to a tmp dir before the module under test (and thus
// `db/index.ts`) resolves any path. Without it this file opened the developer's real
// store, and a full parallel run could collide with another worker doing the same.
import { isolatedStoreDir } from '../../test-utils/isolatedStore.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailAccountConfig } from '@lofiaistudio/shared';
import { ImapWatcher } from './imapWatcher.js';
import type { ImapExistsEvent, WatchableClient, WatcherHost } from './imapWatcher.js';

/**
 * The live-sync plumbing: IDLE events must turn into one sync at a time, a
 * dropped connection must come back with growing backoff, and a dead sign-in
 * must stop instead of retrying forever.
 */
const account = (overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig =>
  ({
    id: 'acc-1',
    provider: 'outlook',
    label: 'Work',
    email: 'brandon@contoso.com',
    imapHost: 'outlook.office365.com',
    imapPort: 993,
    imapSecurity: 'ssl',
    imapUsername: 'brandon@contoso.com',
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
    smtpUsername: 'brandon@contoso.com',
    oauthAccessToken: 'token-1',
    authMethod: 'oauth2',
    syncEnabled: true,
    syncIntervalMinutes: 5,
    status: 'connected',
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  }) as EmailAccountConfig;

class FakeClient implements WatchableClient {
  connected = false;
  opened?: string;
  loggedOut = false;
  closed = false;
  private existsHandler?: (event: ImapExistsEvent) => void;
  private endHandler?: (error?: Error) => void;

  constructor(private readonly connectError?: Error) {}

  async connect(): Promise<void> {
    if (this.connectError) throw this.connectError;
    this.connected = true;
  }

  async mailboxOpen(path: string): Promise<unknown> {
    this.opened = path;
    return {};
  }

  async logout(): Promise<void> {
    this.loggedOut = true;
  }

  close(): void {
    this.closed = true;
  }

  onExists(handler: (event: ImapExistsEvent) => void): void {
    this.existsHandler = handler;
  }

  onEnd(handler: (error?: Error) => void): void {
    this.endHandler = handler;
  }

  /** Simulate a mailbox change reported by the server. */
  emitExists(count: number, prevCount: number): void {
    this.existsHandler?.({ path: 'INBOX', count, prevCount });
  }

  /** Simulate the connection going away. */
  emitEnd(error?: Error): void {
    this.endHandler?.(error);
  }
}

const createHost = (current: EmailAccountConfig | null = account()) => {
  const host: WatcherHost & { syncAccount: ReturnType<typeof vi.fn> } = {
    getAccount: vi.fn(() => current),
    ensureFreshToken: vi.fn(async (value: EmailAccountConfig) => ({ account: value, refreshed: false })),
    saveEmailAccount: vi.fn(),
    syncAccount: vi.fn(async () => ({ errors: [] })),
  };
  return host;
};

/** Connect involves a few awaited steps; let them settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ImapWatcher', () => {
  it('opens the mailbox and reports a watching phase once connected', async () => {
    const host = createHost();
    const client = new FakeClient();
    const watcher = new ImapWatcher(host, { createClient: () => client });

    watcher.watch('acc-1');
    await settle();

    expect(host.ensureFreshToken).toHaveBeenCalledTimes(1);
    expect(client.connected).toBe(true);
    expect(client.opened).toBe('INBOX');
    expect(watcher.status('acc-1')).toMatchObject({ phase: 'watching', attempts: 0, mailbox: 'INBOX' });
    watcher.stopAll();
  });

  it('turns new mail into one debounced sync', async () => {
    const host = createHost();
    const client = new FakeClient();
    const watcher = new ImapWatcher(host, { createClient: () => client, debounceMs: 1_000 });

    watcher.watch('acc-1');
    await settle();

    client.emitExists(5, 4);
    client.emitExists(6, 5);
    client.emitExists(7, 6);
    await vi.advanceTimersByTimeAsync(1_000);

    // Three arrivals inside the window collapse into a single sync.
    expect(host.syncAccount).toHaveBeenCalledTimes(1);
    expect(host.syncAccount).toHaveBeenCalledWith('acc-1');
    expect(watcher.status('acc-1')?.lastMailAt).toBeTruthy();
    watcher.stopAll();
  });

  it('ignores deletions and does not sync for them', async () => {
    const host = createHost();
    const client = new FakeClient();
    const watcher = new ImapWatcher(host, { createClient: () => client, debounceMs: 1_000 });

    watcher.watch('acc-1');
    await settle();
    client.emitExists(3, 5);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(host.syncAccount).not.toHaveBeenCalled();
    watcher.stopAll();
  });

  it('never runs two syncs for one mailbox at the same time', async () => {
    const host = createHost();
    let release: (() => void) | undefined;
    host.syncAccount.mockImplementation(
      () =>
        new Promise<{ errors: string[] }>((resolve) => {
          release = () => resolve({ errors: [] });
        }),
    );
    const client = new FakeClient();
    const watcher = new ImapWatcher(host, { createClient: () => client, debounceMs: 100 });

    watcher.watch('acc-1');
    await settle();

    client.emitExists(2, 1);
    await vi.advanceTimersByTimeAsync(100);
    expect(host.syncAccount).toHaveBeenCalledTimes(1);

    // A second arrival while the first sync is still running waits its turn.
    client.emitExists(3, 2);
    await vi.advanceTimersByTimeAsync(100);
    expect(host.syncAccount).toHaveBeenCalledTimes(1);

    release?.();
    await settle();
    expect(host.syncAccount).toHaveBeenCalledTimes(2);
    watcher.stopAll();
  });

  it('reconnects with growing backoff when the connection fails', async () => {
    const host = createHost();
    const clients: FakeClient[] = [];
    const watcher = new ImapWatcher(host, {
      createClient: () => {
        const client = new FakeClient(new Error('Authentication failed'));
        clients.push(client);
        return client;
      },
      baseBackoffMs: 100,
      maxBackoffMs: 1_000,
    });

    watcher.watch('acc-1');
    await settle();

    expect(watcher.status('acc-1')).toMatchObject({ phase: 'retrying', attempts: 1 });
    expect(watcher.status('acc-1')?.nextRetryAt).toBeTruthy();
    expect(clients).toHaveLength(1);

    // Jitter keeps the delay inside 0.8–1.2× the ceiling: 200ms always lands.
    await vi.advanceTimersByTimeAsync(200);
    expect(clients).toHaveLength(2);
    expect(watcher.status('acc-1')?.attempts).toBe(2);
    watcher.stopAll();
  });

  it('reconnects after an established connection drops', async () => {
    const host = createHost();
    const client = new FakeClient();
    const watcher = new ImapWatcher(host, {
      createClient: () => client,
      baseBackoffMs: 100,
      maxBackoffMs: 1_000,
    });

    watcher.watch('acc-1');
    await settle();
    client.emitEnd(new Error('socket closed'));
    await settle();

    expect(watcher.status('acc-1')).toMatchObject({ phase: 'retrying', attempts: 1 });
    await vi.advanceTimersByTimeAsync(200);
    // A successful reconnect resets the attempt counter.
    expect(watcher.status('acc-1')).toMatchObject({ phase: 'watching', attempts: 0 });
    watcher.stopAll();
  });

  it('stops retrying when the saved sign-in is no longer valid', async () => {
    const host = createHost();
    host.ensureFreshToken.mockResolvedValue({
      account: account({ status: 'needs_auth', lastError: 'The saved sign-in is no longer valid.' }),
      refreshed: false,
    });
    const createClient = vi.fn(() => new FakeClient());
    const watcher = new ImapWatcher(host, { createClient });

    watcher.watch('acc-1');
    await settle();

    expect(createClient).not.toHaveBeenCalled();
    expect(watcher.status('acc-1')).toMatchObject({
      phase: 'stopped',
      lastError: 'The saved sign-in is no longer valid.',
    });

    // Nothing is scheduled: a long wait changes nothing.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(createClient).not.toHaveBeenCalled();

    // Signing in again re-arms the same watch instead of leaving it dead.
    host.getAccount.mockReturnValue(account());
    host.ensureFreshToken.mockImplementation(async (value: EmailAccountConfig) => ({
      account: value,
      refreshed: false,
    }));
    watcher.watch('acc-1');
    await settle();

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(watcher.status('acc-1')?.phase).toBe('watching');
  });

  it('does not watch an account with sync disabled or one that was deleted', async () => {
    const disabled = createHost(account({ syncEnabled: false }));
    const watcher = new ImapWatcher(disabled, { createClient: () => new FakeClient() });
    watcher.watch('acc-1');
    await settle();
    expect(watcher.statuses()).toEqual([]);

    const removed = createHost(null);
    const watcher2 = new ImapWatcher(removed, { createClient: () => new FakeClient() });
    watcher2.watch('acc-1');
    await settle();
    expect(watcher2.statuses()).toEqual([]);
  });

  it('closes the connection on stop and stops syncing', async () => {
    const host = createHost();
    const client = new FakeClient();
    const watcher = new ImapWatcher(host, { createClient: () => client, debounceMs: 100 });

    watcher.watch('acc-1');
    await settle();
    watcher.stop('acc-1');
    await settle();

    expect(client.loggedOut).toBe(true);
    expect(watcher.statuses()).toEqual([]);

    client.emitExists(9, 1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(host.syncAccount).not.toHaveBeenCalled();
  });

  it('only watches an account once, however often it is asked', async () => {
    const host = createHost();
    const createClient = vi.fn(() => new FakeClient());
    const watcher = new ImapWatcher(host, { createClient });

    watcher.watch('acc-1');
    await settle();
    watcher.watch('acc-1');
    watcher.watch('acc-1');
    await settle();

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(host.ensureFreshToken).toHaveBeenCalledTimes(1);
    watcher.stopAll();
  });

  it('saves a refreshed token before connecting with it', async () => {
    const host = createHost();
    const refreshed = account({ oauthAccessToken: 'token-2' });
    host.ensureFreshToken.mockResolvedValue({ account: refreshed, refreshed: true });
    const watcher = new ImapWatcher(host, { createClient: () => new FakeClient() });

    watcher.watch('acc-1');
    await settle();

    expect(host.saveEmailAccount).toHaveBeenCalledWith(refreshed);
    watcher.stopAll();
  });
});
