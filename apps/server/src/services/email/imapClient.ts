/**
 * imapClient.ts
 *
 * The single place that turns an `EmailAccountConfig` into an IMAP connection,
 * so the connection test and the sync path can never drift apart.
 *
 * This replaced `node-imap` deliberately. Now that basic authentication is
 * retired, Exchange advertises `… AUTH=PLAIN AUTH=XOAUTH2 SASL-IR … LOGINDISABLED`
 * in its pre-auth greeting, and node-imap 0.9.x treats `LOGINDISABLED` as a hard
 * stop **before** it looks for a SASL mechanism (`lib/Connection.js:1412` runs
 * ahead of the `AUTH=XOAUTH2` branch at `:1426`). The result was that
 * `AUTHENTICATE XOAUTH2` was never attempted and every Outlook OAuth account
 * failed with the client's own "Logging in is disabled on this server" message.
 *
 * imapflow implements RFC 2595 / RFC 3501 correctly — `LOGINDISABLED` only
 * forbids the plaintext `LOGIN` command, and SASL XOAUTH2 is sent whenever the
 * server advertises `AUTH=OAUTHBEARER`/`AUTH=XOAUTH`/`AUTH=XOAUTH2` — which is
 * exactly what Microsoft documents for IMAP OAuth
 * ("Authenticate an IMAP, POP or SMTP connection using OAuth").
 */

import { ImapFlow } from 'imapflow';
import type { ImapFlowOptions } from 'imapflow';
import type { EmailAccountConfig } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { DEFAULT_IMAP_SSL_PORT, DEFAULT_IMAP_STARTTLS_PORT, hasOAuthToken, tlsOptionsFor } from './emailAuth.js';
import type { ImapMailboxRef } from './imapFolders.js';

/** Subset of the account config needed to open an IMAP connection. */
export type ImapAccountFields = Pick<
  EmailAccountConfig,
  | 'imapHost'
  | 'imapPort'
  | 'imapSecurity'
  | 'imapUsername'
  | 'imapPassword'
  | 'email'
  | 'oauthAccessToken'
  | 'allowInvalidCert'
>;

/** "Test connection" should fail fast; a sync of 100 messages needs more room. */
export const IMAP_TEST_TIMEOUT_MS = 15_000;
export const IMAP_SYNC_TIMEOUT_MS = 60_000;

/** How long an idle live connection waits before it enters IMAP IDLE. */
export const IMAP_IDLE_DELAY_MS = 5_000;

/** Announced through the IMAP `ID` extension, which Exchange logs server-side. */
const IMAP_CLIENT_INFO = { name: 'Local AI Studio', version: '0.1.0', vendor: 'Local AI Studio' };

export interface BuildImapOptionsInput {
  /** Socket/connection budget in ms for this attempt. */
  timeoutMs?: number;
  /**
   * Keep the connection open for live updates: imapflow then enters IMAP IDLE by
   * itself once the mailbox is selected and the connection goes quiet, which is
   * what surfaces `exists` events. One-shot syncs leave this off.
   */
  keepAlive?: boolean;
}

/**
 * Build the imapflow connection options for an account.
 *
 * - `ssl` → implicit TLS on 993
 * - `starttls` → plaintext socket upgraded in place (ports 143/993 as configured)
 * - `none` → cleartext, and STARTTLS is explicitly *not* attempted
 * - OAuth2 accounts pass `auth.accessToken`, which makes imapflow send
 *   `AUTHENTICATE XOAUTH2 <SASL-IR>`; password accounts pass `auth.pass`
 */
export function buildImapClientOptions(
  config: Partial<ImapAccountFields>,
  input: BuildImapOptionsInput = {},
): ImapFlowOptions {
  const security = config.imapSecurity ?? 'ssl';
  const user = config.imapUsername || config.email || '';
  const port = config.imapPort ?? (security === 'ssl' ? DEFAULT_IMAP_SSL_PORT : DEFAULT_IMAP_STARTTLS_PORT);
  const timeoutMs = input.timeoutMs ?? IMAP_TEST_TIMEOUT_MS;

  const options: ImapFlowOptions = {
    host: config.imapHost ?? '',
    port,
    secure: security === 'ssl',
    // `undefined` would let imapflow upgrade "if available", which a `none`
    // account does not want; only `starttls` should negotiate the upgrade.
    doSTARTTLS: security === 'starttls',
    logger: false,
    clientInfo: IMAP_CLIENT_INFO,
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
    // A one-shot sync opens and closes its own connection; a live watch keeps the
    // socket and lets imapflow enter IDLE (which is what reports new mail).
    disableAutoIdle: input.keepAlive !== true,
    autoIdleDelay: input.keepAlive ? IMAP_IDLE_DELAY_MS : undefined,
    auth: hasOAuthToken(config)
      ? { user, accessToken: config.oauthAccessToken as string }
      : { user, pass: config.imapPassword ?? '' },
  };

  const tlsOptions = tlsOptionsFor(config);
  if (tlsOptions) options.tls = tlsOptions;

  return options;
}

/** One message as far as the sync path needs it. */
export interface ImapFetchedMessage {
  uid: number;
  flags?: Set<string>;
  internalDate?: Date;
  source?: Buffer;
}

/** A mailbox as `list()` reports it (defined with the folder mapping it feeds). */
export type { ImapMailboxRef } from './imapFolders.js';

/**
 * The slice of imapflow the services use. Kept as a narrow interface so the
 * sync/test code can be driven by a fake in tests (see
 * `inbox.integration.test.ts`) without pulling in the whole client type.
 */
export interface ImapSession {
  /** Connect and authenticate. */
  connect(): Promise<void>;
  /** Mailbox list — the connection test's proof that the account really works. */
  list(): Promise<ImapMailboxRef[]>;
  /** Select a mailbox and hold it; release the lock when done. */
  getMailboxLock(path: string): Promise<{ release(): void }>;
  /** Message count in the currently selected mailbox. */
  mailboxExists(): number;
  /** Stream messages for a sequence range such as `1:*`. */
  fetch(range: string, options: Record<string, unknown>): AsyncIterable<ImapFetchedMessage>;
  /** Fetch a single message by UID from the selected mailbox (attachment download). */
  fetchByUid(uid: number, options: Record<string, unknown>): Promise<ImapFetchedMessage | undefined>;
  /** Add flags such as `\Seen` / `\Flagged` to one message. */
  messageFlagsAdd(uid: number, flags: string[]): Promise<boolean>;
  /** Remove flags from one message. */
  messageFlagsRemove(uid: number, flags: string[]): Promise<boolean>;
  /** Move one message to another mailbox (MOVE). */
  messageMove(uid: number, destination: string): Promise<boolean>;
  /** Copy one message to another mailbox (the fallback for servers without MOVE). */
  messageCopy(uid: number, destination: string): Promise<boolean>;
  /** Delete one message from the selected mailbox. */
  messageDelete(uid: number): Promise<boolean>;
  /** Capabilities the server advertised, as far as we know them by now. */
  capabilities(): string[];
  /** True when the server advertised a capability. */
  hasCapability(name: string): boolean;
  /** Log out and drop the socket; never throws. */
  close(): Promise<void>;
}

/** Create a session for an account. */
export function createImapSession(config: Partial<ImapAccountFields>, input: BuildImapOptionsInput = {}): ImapSession {
  const client = new ImapFlow(buildImapClientOptions(config, input));
  const byUid = { uid: true } as const;

  return {
    connect: () => client.connect(),
    list: async () =>
      (await client.list()).map((mailbox) => ({
        path: mailbox.path,
        ...defined('specialUse', mailbox.specialUse),
      })),
    getMailboxLock: (path) => client.getMailboxLock(path),
    mailboxExists: () => (typeof client.mailbox === 'object' && client.mailbox ? client.mailbox.exists : 0),
    fetch: (range, options) => client.fetch(range, options as never) as unknown as AsyncIterable<ImapFetchedMessage>,
    fetchByUid: async (uid, options) => {
      const message = await client.fetchOne(uid, options as never, byUid);
      return (message || undefined) as ImapFetchedMessage | undefined;
    },
    messageFlagsAdd: (uid, flags) => client.messageFlagsAdd(uid, flags, byUid),
    messageFlagsRemove: (uid, flags) => client.messageFlagsRemove(uid, flags, byUid),
    messageMove: async (uid, destination) => Boolean(await client.messageMove(uid, destination, byUid)),
    messageCopy: async (uid, destination) => Boolean(await client.messageCopy(uid, destination, byUid)),
    messageDelete: (uid) => client.messageDelete(uid, byUid),
    capabilities: () => [...(client.capabilities?.keys() ?? [])],
    hasCapability: (name) => client.capabilities?.has(name) === true,
    close: async () => {
      try {
        await client.logout();
      } catch {
        // Already closed (or never connected): make sure the socket is gone.
        try {
          client.close();
        } catch {
          /* nothing left to close */
        }
      }
    },
  };
}

/**
 * Extract the most useful text from an error thrown by imapflow.
 *
 * imapflow keeps the server's own reply separate from its own message
 * (`responseText` / `response`, plus the decoded SASL `oauthError`), and the
 * server's wording is what the error rules match on — e.g. Exchange's
 * "User is authenticated but not connected." never appears in the generic
 * message the client throws.
 */
export function describeImapFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error);

  const enriched = error as Error & {
    responseText?: string;
    response?: string | false;
    oauthError?: unknown;
  };
  const serverText =
    typeof enriched.responseText === 'string' && enriched.responseText
      ? enriched.responseText
      : typeof enriched.response === 'string'
        ? enriched.response
        : undefined;

  const parts = [error.message];
  if (serverText && !error.message.includes(serverText)) parts.push(serverText);
  if (enriched.oauthError) parts.push(`oauth: ${JSON.stringify(enriched.oauthError)}`);
  return parts.join(' — ');
}

/**
 * Capability facts for the diagnostics block. Recorded even when the attempt
 * failed, because that is exactly when "what does this server even support"
 * matters (a missing `AUTH=XOAUTH2` and an advertised `LOGINDISABLED` explain
 * two completely different failures).
 */
export function describeCapabilities(capabilities: string[] | undefined): {
  capabilities?: string[];
  logindisabledAdvertised?: boolean;
  serverSupportsXoauth2?: boolean;
} {
  if (!capabilities || capabilities.length === 0) return {};
  return {
    capabilities,
    logindisabledAdvertised: capabilities.includes('LOGINDISABLED'),
    serverSupportsXoauth2: capabilities.includes('AUTH=XOAUTH2') || capabilities.includes('AUTH=XOAUTH'),
  };
}
