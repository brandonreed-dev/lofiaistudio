import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import type {
  ActivityEvent,
  Organization,
  OrganizationMember,
  ApiTokenScope,
  ApiTokenSummary,
  RoleDefinition,
  SessionSummary,
  User,
} from '@lofiaistudio/shared';
import { userInitials } from '../../usersHelpers';
import { InvitationBadge, RoleBadge, StatusBadge } from '../shared/UserBadges';
import { UserProfileTab } from './UserProfileTab';
import { UserAccessTab } from './UserAccessTab';
import { UserSessionsTab } from './UserSessionsTab';
import { UserActivityTab } from './UserActivityTab';
import type { UserDraft } from '../../types';

/**
 * The account editor.
 *
 * Four tabs, and each is honest about its scope:
 *
 * | Tab | Content |
 * | --- | --- |
 * | Profile | name, email, role, status and organizations — all real writes |
 * | Access | the permissions the role grants, **read-only** |
 * | Sessions & tokens | the live sessions, with revoke and "sign out everywhere" |
 * | Activity | the rows this account appears in (`GET /api/activity?userId=`) |
 *
 * **Access has no per-user overrides** and no project access: `User` has neither
 * field and nothing in the app would enforce an override, so a checkbox would be a
 * setting with no effect. **Tokens are absent** too: there is no API-token
 * subsystem. Both are recorded in `docs/context/users.md`.
 */
export type UserLightboxTab = 'profile' | 'access' | 'sessions' | 'activity';

export function UserLightbox({
  open,
  row,
  draft,
  roles,
  organizations,
  memberships,
  sessions,
  sessionsLoading,
  currentSessionId,
  activity,
  busy,
  canEdit,
  onChange,
  onSave,
  onClose,
  onToggleStatus,
  onRemove,
  onRevokeSession,
  onRevokeAll,
  tokens,
  tokensLoading,
  onCreateToken,
  onRevokeToken,
}: {
  open: boolean;
  row: { user: User; isSelf: boolean; isLastActiveAdmin: boolean; invitationExpired: boolean } | null;
  draft: UserDraft | null;
  roles: readonly RoleDefinition[];
  organizations: readonly Organization[];
  memberships: readonly OrganizationMember[];
  sessions: readonly SessionSummary[];
  sessionsLoading: boolean;
  currentSessionId?: string | undefined;
  activity: readonly ActivityEvent[];
  busy: boolean;
  canEdit: boolean;
  onChange: (patch: Partial<UserDraft>) => void;
  onSave: () => void;
  onClose: () => void;
  onToggleStatus: () => void;
  onRemove: () => void;
  onRevokeSession: (sessionId: string) => void;
  onRevokeAll: () => void;
  tokens: readonly ApiTokenSummary[];
  tokensLoading: boolean;
  onCreateToken: (input: { name: string; scopes: ApiTokenScope[] }) => Promise<string | null>;
  onRevokeToken: (tokenId: string) => void;
}) {
  const [tab, setTab] = useState<UserLightboxTab>('profile');

  // Reset to Profile whenever a different account is opened.
  useEffect(() => setTab('profile'), [row?.user.id]);

  if (!row) return null;
  const { user } = row;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[880px] max-w-[96vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[18px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-lg focus:outline-none">
          <div className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-3.5">
            <Avatar label={userInitials(user.name)} size={44} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Dialog.Title className="text-[15px] font-semibold">{user.name}</Dialog.Title>
                <StatusBadge status={user.status} />
                <RoleBadge role={user.role} />
                {row.isSelf && (
                  <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--text-2)]">
                    you
                  </span>
                )}
                {user.status === 'invited' && <InvitationBadge expired={row.invitationExpired} />}
              </div>
              <div className="truncate text-xs text-[var(--text-2)]">{user.email}</div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="cursor-pointer rounded-md px-2 py-1 text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)]"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>

          <div className="flex gap-0.5 border-b border-[var(--border-c)] px-3" role="tablist">
            {(
              [
                ['profile', 'Profile'],
                ['access', 'Access'],
                ['sessions', 'Sessions & tokens'],
                ['activity', 'Activity'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                className={`cursor-pointer border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors ${
                  tab === value
                    ? 'border-[var(--accent)] text-[var(--text-0)]'
                    : 'border-transparent text-[var(--text-2)] hover:text-[var(--text-0)]'
                }`}
                onClick={() => setTab(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4">
            {tab === 'profile' && draft && (
              <UserProfileTab
                user={user}
                draft={draft}
                organizations={organizations}
                memberships={memberships}
                isSelf={row.isSelf}
                isLastActiveAdmin={row.isLastActiveAdmin}
                onChange={onChange}
              />
            )}
            {tab === 'access' && <UserAccessTab user={user} roles={roles} />}
            {tab === 'sessions' && (
              <UserSessionsTab
                sessions={sessions}
                loading={sessionsLoading}
                currentSessionId={currentSessionId}
                busy={busy}
                onRevoke={onRevokeSession}
                onRevokeAll={onRevokeAll}
                tokens={tokens}
                tokensLoading={tokensLoading}
                onCreateToken={onCreateToken}
                onRevokeToken={onRevokeToken}
              />
            )}
            {tab === 'activity' && <UserActivityTab activity={activity} />}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] px-5 py-3">
            <Button
              variant="destructive"
              disabled={busy || row.isSelf || row.isLastActiveAdmin}
              title={
                row.isSelf
                  ? 'You cannot remove your own account.'
                  : row.isLastActiveAdmin
                    ? 'That is the last active owner or admin.'
                    : undefined
              }
              onClick={onRemove}
            >
              Remove user
            </Button>
            <Button variant="outline" disabled={busy || row.isSelf} onClick={onToggleStatus}>
              {user.status === 'disabled' ? 'Enable' : 'Disable'}
            </Button>
            <span className="flex-1" />
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button disabled={busy || !canEdit} onClick={onSave}>
              Save changes
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
