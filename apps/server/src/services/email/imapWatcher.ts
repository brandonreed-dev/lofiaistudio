/**
 * imapWatcher.ts
 *
 * Live mail: one long-lived IMAP connection per account, so new messages are
 * fetched as they arrive instead of waiting for the next poll.
 *
 * imapflow enters IMAP IDLE by itself once a mailbox is selected and the
 * connection goes quiet (`autoIdleDelay`), and emits `exists` whenever the
 * message count changes. That event is turned into a sync call here — debounced
 * (a busy mailbox reports every arrival separately) and never overlapping a sync
 * that is already running.
 *
 * The periodic poll stays in place as the fallback
 * (`EmailSyncService.startPeriodicSync`), so an account whose IDLE connection
 * cannot be held — a server without IDLE, a flaky network, a sleeping laptop —
 * still gets synced on schedule. Because both paths can trigger a sync, the
 * debounce and the in-flight guard here are what keep it to one at a time.
 *
 * Reconnection is deliberately boring: every attempt builds a fresh client and
 * asks for a fresh bearer token, backoff doubles up to a cap, and an account that
 * needs a new sign-in stops instead of hammering the server.
 */

import { ImapFlow } from 'imapflow';
import { defined, isEmailProvider } from '@lofiaistudio/shared';
import type { EmailAccountConfig, EmailWatchPhase, EmailWatchStatus } from '@lofiaistudio/shared';
import { emailOAuthService } from './emailOAuth.js';
import { emailSyncService } from './EmailSyncService.js';
import { IMAP_SYNC_TIMEOUT_MS, buildImapClientOptions } from './imapClient.js';

/** Payload imapflow sends with an `exists` event. */
export interface ImapExistsEvent {
  path: string;
  count: number;
  prevCount: number;
}

/**
 * The slice of imapflow the watcher drives. Narrow on purpose so tests can supply
 * a fake, and so the watcher never reaches for more of the client than it needs.
 */
export interface WatchableClient {
  connect(): Promise<void>;
  /** Select the mailbox so IDLE can report changes to it. */
  mailboxOpen(path: string): Promise<unknown>;
  logout(): Promise<void>;
  close(): void;
  onExists(handler: (event: ImapExistsEvent) => void): void;
  /** Connection ended: a clean `close` or a socket `error`. */
  onEnd(handler: (error?: Error) => void): void;
}

/** Everything the watcher needs from the rest of the email services. */
export interface WatcherHost {
  getAccount(accountId: string): EmailAccountConfig | null;
  ensureFreshToken(account: EmailAccountConfig): Promise<{ account: EmailAccountConfig; refreshed: boolean }>;
  saveEmailAccount(account: EmailAccountConfig): void;
  /** Run a sync. The watcher starts no other sync until this resolves. */
  syncAccount(accountId: string): Promise<{ errors: string[] }>;
}

export interface WatcherOptions {
  /** Gap between IDLE-triggered syncs — arrivals inside it are coalesced. */
  debounceMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /** Mailbox watched for new mail. */
  mailbox?: string;
  createClient?: (account: EmailAccountConfig) => WatchableClient;
}

const DEFAULT_DEBOUNCE_MS = 15_000;
const DEFAULT_BASE_BACKOFF_MS = 5_000;
const DEFAULT_MAX_BACKOFF_MS = 10 * 60 * 1000;
const DEFAULT_MAILBOX = 'INBOX';

interface WatchEntry {
  accountId: string;
  phase: EmailWatchPhase;
  attempts: number;
  /** Set once `stop()` was called: no new connection, no retries, no syncs. */
  stopped: boolean;
  client?: WatchableClient;
  retryTimer?: NodeJS.Timeout;
  syncTimer?: NodeJS.Timeout;
  syncInFlight: boolean;
  /** Another `exists` arrived while a sync was running. */
  syncAgain: boolean;
  lastError?: string;
  watchingSince?: string;
  lastMailAt?: string;
  nextRetryAt?: string;
}

export class ImapWatcher {
  private readonly watches = new Map<string, WatchEntry>();
  private readonly debounceMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly mailbox: string;
  private readonly createClient: (account: EmailAccountConfig) => WatchableClient;

  constructor(
    private readonly host: WatcherHost,
    options: WatcherOptions = {},
  ) {
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    this.mailbox = options.mailbox ?? DEFAULT_MAILBOX;
    this.createClient = options.createClient ?? defaultClientFactory;
  }

  /**
   * Start watching an account.
   *
   * Idempotent for a live watch; a watch that gave up (e.g. the sign-in was
   * rejected) is re-armed, which is what a re-save after signing in again does.
   */
  watch(accountId: string): void {
    const existing = this.watches.get(accountId);
    if (existing && !existing.stopped && existing.phase !== 'stopped') return;
    if (existing) this.clearTimers(existing);
    void this.connect(this.newEntry(accountId));
  }

  /** Stop watching and tear the connection down (delete, disable, shutdown). */
  stop(accountId: string): void {
    const entry = this.watches.get(accountId);
    if (!entry) return;
    this.watches.delete(accountId);
    entry.stopped = true;
    this.clearTimers(entry);
    this.dropClient(entry);
  }

  /** Restart with the account's current settings (used after an update). */
  restart(accountId: string): void {
    this.stop(accountId);
    this.watch(accountId);
  }

  stopAll(): void {
    for (const accountId of [...this.watches.keys()]) this.stop(accountId);
  }

  /** Current state of every watched account. */
  statuses(): EmailWatchStatus[] {
    return [...this.watches.values()].map((entry) => this.describe(entry));
  }

  status(accountId: string): EmailWatchStatus | undefined {
    const entry = this.watches.get(accountId);
    return entry ? this.describe(entry) : undefined;
  }

  // ── Internals ──

  private newEntry(accountId: string): WatchEntry {
    const entry: WatchEntry = {
      accountId,
      phase: 'connecting',
      attempts: 0,
      stopped: false,
      syncInFlight: false,
      syncAgain: false,
    };
    this.watches.set(accountId, entry);
    return entry;
  }

  private describe(entry: WatchEntry): EmailWatchStatus {
    return {
      accountId: entry.accountId,
      phase: entry.phase,
      attempts: entry.attempts,
      mailbox: this.mailbox,
      ...defined('lastError', entry.lastError),
      ...defined('watchingSince', entry.watchingSince),
      ...defined('lastMailAt', entry.lastMailAt),
      ...defined('nextRetryAt', entry.nextRetryAt),
    };
  }

  /**
   * Connect (or reconnect) one account.
   *
   * A fresh client and a fresh token every time: tokens expire, and reusing a
   * client that has already failed tends to reproduce the failure.
   */
  private async connect(entry: WatchEntry): Promise<void> {
    if (entry.stopped) return;
    this.clearTimers(entry);
    entry.phase = 'connecting';

    const account = this.host.getAccount(entry.accountId);
    if (!account) {
      // Deleted while we were waiting: nothing left to watch.
      this.stop(entry.accountId);
      return;
    }
    if (account.syncEnabled === false) {
      entry.lastError = 'Sync is disabled for this account.';
      this.stop(entry.accountId);
      return;
    }

    try {
      const { account: fresh, refreshed } = await this.host.ensureFreshToken(account);
      if (entry.stopped) return;
      if (refreshed) this.host.saveEmailAccount(fresh);
      if (fresh.status === 'needs_auth') {
        // A new connection cannot fix a rejected sign-in: stop and let the user
        // sign in again, which restarts the watch through the save route.
        entry.phase = 'stopped';
        entry.lastError = fresh.lastError ?? 'The saved sign-in is no longer valid.';
        this.dropClient(entry);
        return;
      }

      const client = this.createClient(fresh);
      entry.client = client;
      client.onExists((event) => this.handleExists(entry, event));
      client.onEnd((error) => this.handleEnd(entry, error));

      await client.connect();
      if (entry.stopped) return;
      await client.mailboxOpen(this.mailbox);
      if (entry.stopped) return;

      entry.phase = 'watching';
      entry.attempts = 0;
      delete entry.lastError;
      delete entry.nextRetryAt;
      entry.watchingSince = new Date().toISOString();
    } catch (error) {
      if (entry.stopped) return;
      this.dropClient(entry);
      this.scheduleRetry(entry, error);
    }
  }

  /** The mailbox changed: new mail means a sync, deletions wait for the poll. */
  private handleExists(entry: WatchEntry, event: ImapExistsEvent): void {
    if (entry.stopped) return;
    if (event.count <= event.prevCount) return;

    entry.lastMailAt = new Date().toISOString();
    // Arrivals inside the debounce window collapse into one sync.
    if (entry.syncTimer) clearTimeout(entry.syncTimer);
    entry.syncTimer = this.unref(setTimeout(() => void this.runSync(entry), this.debounceMs));
  }

  /** The connection ended: retry with backoff unless it was a deliberate stop. */
  private handleEnd(entry: WatchEntry, error?: Error): void {
    if (entry.stopped) return;
    delete entry.client;
    if (entry.phase === 'watching') entry.attempts = 0;
    this.scheduleRetry(entry, error ?? new Error('The IMAP connection to the mailbox was closed.'));
  }

  private scheduleRetry(entry: WatchEntry, error: unknown): void {
    if (entry.stopped) return;

    entry.phase = 'retrying';
    entry.attempts += 1;
    entry.lastError = error instanceof Error ? error.message : String(error);

    // Exponential backoff with a little jitter, so a server restart does not get
    // every account reconnecting in the same second.
    const ceiling = Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** (entry.attempts - 1));
    const delay = Math.round(ceiling * (0.8 + Math.random() * 0.4));
    entry.nextRetryAt = new Date(Date.now() + delay).toISOString();
    entry.retryTimer = this.unref(setTimeout(() => void this.connect(entry), delay));
  }

  /** One sync at a time per account; anything that arrives meanwhile runs after. */
  private async runSync(entry: WatchEntry): Promise<void> {
    if (entry.stopped) return;
    if (entry.syncInFlight) {
      entry.syncAgain = true;
      return;
    }

    entry.syncInFlight = true;
    try {
      await this.host.syncAccount(entry.accountId);
    } catch (error) {
      // `syncAccount` reports its own failures; this is a safety net only.
      entry.lastError = error instanceof Error ? error.message : String(error);
    } finally {
      entry.syncInFlight = false;
      if (entry.syncAgain && !entry.stopped) {
        entry.syncAgain = false;
        void this.runSync(entry);
      }
    }
  }

  private clearTimers(entry: WatchEntry): void {
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    if (entry.syncTimer) clearTimeout(entry.syncTimer);
    delete entry.retryTimer;
    delete entry.syncTimer;
  }

  private dropClient(entry: WatchEntry): void {
    const client = entry.client;
    delete entry.client;
    if (!client) return;
    // Log out politely when the socket still works, and hard-close otherwise.
    void client.logout().catch(() => {
      try {
        client.close();
      } catch {
        /* already gone */
      }
    });
  }

  /**
   * Background timers must not keep the process alive: vitest would hang after
   * the suite and Ctrl+C on the dev server would need a second signal.
   */
  private unref(timer: NodeJS.Timeout): NodeJS.Timeout {
    timer.unref?.();
    return timer;
  }
}

// ── Wiring ──

/** Adapt imapflow to the narrow `WatchableClient` surface the watcher drives. */
function defaultClientFactory(account: EmailAccountConfig): WatchableClient {
  const client = new ImapFlow(buildImapClientOptions(account, { timeoutMs: IMAP_SYNC_TIMEOUT_MS, keepAlive: true }));

  return {
    connect: () => client.connect(),
    mailboxOpen: (path) => client.mailboxOpen(path),
    logout: async () => {
      await client.logout();
    },
    close: () => client.close(),
    // imapflow enters IDLE on its own once the mailbox is selected and the
    // connection goes quiet, and reports message-count changes as `exists`.
    onExists: (handler) => {
      client.on('exists', (event) => handler({ path: event.path, count: event.count, prevCount: event.prevCount }));
    },
    onEnd: (handler) => {
      client.on('close', () => handler());
      client.on('error', (error) => handler(error));
    },
  };
}

/** Live sync plus the polling fallback, as one lifecycle. */
export const emailWatcher = new ImapWatcher({
  getAccount: (accountId) => emailSyncService.getEmailAccount(accountId),
  ensureFreshToken: (account) => emailOAuthService.ensureFreshToken(account),
  saveEmailAccount: (account) => emailSyncService.saveEmailAccount(account),
  syncAccount: (accountId) => emailSyncService.syncAccount(accountId),
});

/**
 * Live updates for an account, with `syncIntervalMinutes` polling kept as the
 * fallback for mailboxes whose IDLE connection cannot be held.
 */
export function startAccountSync(accountId: string): void {
  emailSyncService.startPeriodicSync(accountId);
  emailWatcher.watch(accountId);
}

/** Re-apply an account's (possibly changed) settings to both sync paths. */
export function restartAccountSync(account: EmailAccountConfig): void {
  if (account.syncEnabled === false) {
    stopAccountSync(account.id);
    return;
  }
  emailSyncService.stopPeriodicSync(account.id);
  emailSyncService.startPeriodicSync(account.id);
  emailWatcher.restart(account.id);
}

export function stopAccountSync(accountId: string): void {
  emailSyncService.stopPeriodicSync(accountId);
  emailWatcher.stop(accountId);
}

/** Watch every saved mailbox. Called once when the server starts. */
export function startAllAccountSync(): void {
  for (const account of emailSyncService.getEmailAccounts()) {
    if (!isEmailProvider(account.provider)) continue;
    if (account.syncEnabled === false) continue;
    startAccountSync(account.id);
  }
}

/** Tear everything down: timers, watchers and the sockets they hold. */
export function stopAllAccountSync(): void {
  emailSyncService.stopAllPeriodicSync();
  emailWatcher.stopAll();
}
