import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import type { ApiTokenScope, ApiTokenSummary, SessionSummary } from '@lofiaistudio/shared';

/**
 * The sessions tab, and the tokens that are not sessions.
 *
 * Sessions come from `GET /api/users/:id/sessions`; tokens from `GET /api/users/:id/tokens`. The
 * token hash never leaves the server, and neither does the raw value after creation — the panel
 * shows it once, in the reveal box, and the list can only ever show its prefix.
 */
export function UserSessionsTab({
  sessions,
  loading,
  currentSessionId,
  busy,
  onRevoke,
  onRevokeAll,
  tokens,
  tokensLoading,
  onCreateToken,
  onRevokeToken,
}: {
  sessions: readonly SessionSummary[];
  loading: boolean;
  currentSessionId?: string | undefined;
  busy: boolean;
  onRevoke: (sessionId: string) => void;
  onRevokeAll: () => void;
  tokens: readonly ApiTokenSummary[];
  tokensLoading: boolean;
  /** Resolves the raw token, which is the only time it exists outside the server. */
  onCreateToken: (input: { name: string; scopes: ApiTokenScope[] }) => Promise<string | null>;
  onRevokeToken: (tokenId: string) => void;
}) {
  const [name, setName] = useState('');
  const [writeScope, setWriteScope] = useState(false);
  const [creating, setCreating] = useState(false);
  /** The raw value of the token just minted. Cleared as soon as the user dismisses it. */
  const [revealed, setRevealed] = useState<string | null>(null);

  async function create() {
    if (!name.trim() || creating) return;
    setCreating(true);
    try {
      const token = await onCreateToken({ name: name.trim(), scopes: writeScope ? ['read', 'write'] : ['read'] });
      setRevealed(token);
      setName('');
      setWriteScope(false);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <b className="flex-1 text-[13px]">Active sessions</b>
        <Button variant="outline" disabled={busy || sessions.length === 0} onClick={onRevokeAll}>
          Sign out everywhere
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-[var(--text-2)]">Reading sessions…</p>
      ) : sessions.length === 0 ? (
        <EmptyState title="No active sessions" subtitle="Nobody is signed in as this account right now." />
      ) : (
        <ul className="flex flex-col">
          {sessions.map((session) => (
            <li
              key={session.id}
              className="flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] py-2 text-[13px] first:border-t-0"
            >
              <span className="min-w-0 flex-1">
                <b>Session</b>{' '}
                <span className="text-xs text-[var(--text-2)]">
                  created {new Date(session.createdAt).toLocaleString()} · last active{' '}
                  {new Date(session.lastActiveAt).toLocaleString()} · expires{' '}
                  {new Date(session.expiresAt).toLocaleDateString()}
                </span>
                {session.id === currentSessionId && (
                  <span className="ml-1.5 rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--text-2)]">
                    this device
                  </span>
                )}
              </span>
              <Button variant="ghost" disabled={busy} onClick={() => onRevoke(session.id)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 mb-2 flex items-center gap-2">
        <b className="flex-1 text-[13px]">API tokens</b>
      </div>

      {revealed && (
        <div className="mb-3 rounded-xl border border-[var(--accent)] bg-[var(--bg-2)] p-3">
          <p className="mb-1 text-xs font-semibold">Copy this token now — it is not shown again.</p>
          <code className="block overflow-x-auto rounded-lg bg-[var(--bg-3)] p-2 text-[12px] break-all">
            {revealed}
          </code>
          <div className="mt-2 flex gap-2">
            <Button variant="outline" onClick={() => void navigator.clipboard?.writeText(revealed)}>
              Copy
            </Button>
            <Button variant="ghost" onClick={() => setRevealed(null)}>
              I have copied it
            </Button>
          </div>
        </div>
      )}

      {tokensLoading ? (
        <p className="text-xs text-[var(--text-2)]">Reading tokens…</p>
      ) : tokens.length === 0 ? (
        <EmptyState title="No API tokens" subtitle="Scripts and integrations authenticate with one of these." />
      ) : (
        <ul className="flex flex-col">
          {tokens.map((token) => (
            <li
              key={token.id}
              className="flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] py-2 text-[13px] first:border-t-0"
            >
              <span className="min-w-0 flex-1">
                <b>{token.name}</b>{' '}
                <span className="text-xs text-[var(--text-2)]">
                  <code>{token.prefix}…</code> · {token.scopes.join(', ')} ·{' '}
                  {token.lastUsedAt ? `last used ${new Date(token.lastUsedAt).toLocaleString()}` : 'never used'}
                  {token.expiresAt ? ` · expires ${new Date(token.expiresAt).toLocaleDateString()}` : ''}
                </span>
              </span>
              <Button variant="ghost" onClick={() => onRevokeToken(token.id)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          aria-label="New token name"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] px-2 py-1.5 text-[13px]"
          placeholder="Token name (e.g. CI pipeline)"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-2)]">
          <input type="checkbox" checked={writeScope} onChange={(event) => setWriteScope(event.target.checked)} />
          allow writes
        </label>
        <Button variant="outline" disabled={creating || !name.trim()} onClick={() => void create()}>
          {creating ? 'Creating…' : 'Create token'}
        </Button>
      </div>
      <p className="mt-2 text-xs text-[var(--text-3)]">
        A read token may call any GET endpoint; a write token may also change things. Both stop working once revoked,
        and a password reset revokes every one of them.
      </p>
    </div>
  );
}
