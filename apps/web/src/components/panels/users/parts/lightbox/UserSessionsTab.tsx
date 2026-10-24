import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import type { SessionSummary } from '@lofiaistudio/shared';

/**
 * The sessions tab.
 *
 * Real, revocable sessions from `GET /api/users/:id/sessions` — the token hash never
 * leaves the server, and the caller's own session is marked "this device". The
 * **tokens** half of the mock's title is absent, with the reason stated, because
 * there is no API-token subsystem to list.
 */
export function UserSessionsTab({
  sessions,
  loading,
  currentSessionId,
  busy,
  onRevoke,
  onRevokeAll,
}: {
  sessions: readonly SessionSummary[];
  loading: boolean;
  currentSessionId?: string | undefined;
  busy: boolean;
  onRevoke: (sessionId: string) => void;
  onRevokeAll: () => void;
}) {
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

      <p className="mt-3 text-xs text-[var(--text-3)]">
        API tokens are not implemented, so there is nothing to list here.
      </p>
    </div>
  );
}
