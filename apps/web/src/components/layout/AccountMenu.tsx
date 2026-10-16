import { useState, type ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogIn, LogOut, RefreshCw, UserPlus, Users, X } from 'lucide-react';
import { useAppStore } from '@/stores';
import { useAuthStore } from '@/stores/authStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { pathForView } from '@/routes/routePaths';
import { ChangePasswordCard } from '@/components/panels/auth/parts/ChangePasswordCard';
import { cn } from '@/lib/utils';

/**
 * The sidebar's studio tile, as a menu.
 *
 * The tile used to be inert except for a sign-out icon, so "who am I signed in
 * as" and "what can I do with this account" were only answerable from the Users
 * panel. It now opens the account actions, and it is honest about what this
 * build can do: **switching users signs out first and asks for the password
 * again**, because a session is a bearer token for exactly one user — there is
 * no password-less switch to offer.
 *
 * Menu shape by state:
 *  - signed in  → Switch user · Users & Roles · Change password · Sign out
 *  - signed out → Create account · Sign in · Users & Roles
 */
export function AccountMenu({ collapsed }: { collapsed: boolean }) {
  const navigate = useNavigate();
  const { executionMode } = useAppStore();
  const { pushToast } = useOrchestrationStore();
  const { user, knownAccounts, logout } = useAuthStore();
  const [passwordOpen, setPasswordOpen] = useState(false);

  const displayName = user ? user.name : "Brandon's Studio";
  const initial = user ? user.name.trim().charAt(0).toUpperCase() || 'B' : 'B';
  // Admin surfaces are hidden for non-admin roles once auth is set up.
  const isAdmin = user ? user.role === 'owner' || user.role === 'admin' : true;

  const signOut = async (then?: () => void) => {
    await logout();
    if (then) then();
    else navigate('/login', { replace: true });
  };

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`Account menu — ${displayName}`}
            className={cn(
              'm-3 flex cursor-pointer items-center gap-2.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-3)]',
              collapsed ? 'justify-center p-1.5' : 'px-3 py-2.5',
            )}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#ec4899] to-[#f59e0b] text-[13px] font-bold text-white">
              {initial}
            </span>
            <span className={cn('min-w-0 flex-1', collapsed && 'hidden')}>
              <span className="block truncate text-left text-[13px] font-semibold">{displayName}</span>
              <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--green)] before:h-1.5 before:w-1.5 before:rounded-full before:bg-[var(--green)] before:shadow-[0_0_6px_var(--green)] before:content-['']">
                {executionMode === 'local' ? 'Local Only' : 'Cloud Enabled'}
              </span>
            </span>
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={6}
            className="z-[130] min-w-[236px] rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[var(--shadow-lg)]"
          >
            <DropdownMenu.Label className="px-2.5 py-2">
              <span className="block truncate text-[13px] font-semibold text-[var(--text-0)]">{displayName}</span>
              <span className="block truncate text-[11.5px] text-[var(--text-2)]">
                {user ? user.email : 'No account — this Studio is open'}
              </span>
            </DropdownMenu.Label>
            <DropdownMenu.Separator className="my-1 h-px bg-[var(--border-c)]" />
            {user ? (
              <SignedInItems
                isAdmin={isAdmin}
                hasPassword={!!user.hasPassword}
                hasKnownAccounts={knownAccounts.length > 0}
                onSwitch={() => {
                  // Honest about the cost: this session ends before another begins.
                  pushToast('Signed out — choose an account to continue');
                  void signOut(() => navigate('/login?switch=1', { replace: true }));
                }}
                onUsers={() => navigate(pathForView('users'))}
                onChangePassword={() => setPasswordOpen(true)}
                onSignOut={() => void signOut()}
              />
            ) : (
              <SignedOutItems
                isAdmin={isAdmin}
                onCreateAccount={() => navigate('/login')}
                onSignIn={() => navigate('/login')}
                onUsers={() => navigate(pathForView('users'))}
              />
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} email={user?.email} />
    </>
  );
}

/** The actions available once an account is signed in. */
function SignedInItems({
  isAdmin,
  hasPassword,
  hasKnownAccounts,
  onSwitch,
  onUsers,
  onChangePassword,
  onSignOut,
}: {
  isAdmin: boolean;
  hasPassword: boolean;
  hasKnownAccounts: boolean;
  onSwitch: () => void;
  onUsers: () => void;
  onChangePassword: () => void;
  onSignOut: () => void;
}) {
  return (
    <>
      <MenuItem
        icon={<RefreshCw size={14} />}
        label="Switch user…"
        hint={hasKnownAccounts ? 'Signs out first, then asks for the password' : 'No other account remembered yet'}
        onSelect={onSwitch}
      />
      {isAdmin && <MenuItem icon={<Users size={14} />} label="Users & Roles" onSelect={onUsers} />}
      {hasPassword && <MenuItem icon={<KeyRound size={14} />} label="Change password…" onSelect={onChangePassword} />}
      <DropdownMenu.Separator className="my-1 h-px bg-[var(--border-c)]" />
      <MenuItem icon={<LogOut size={14} />} label="Sign out" onSelect={onSignOut} />
    </>
  );
}

/** The actions available when no account is signed in (auth off, or signed out). */
function SignedOutItems({
  isAdmin,
  onCreateAccount,
  onSignIn,
  onUsers,
}: {
  isAdmin: boolean;
  onCreateAccount: () => void;
  onSignIn: () => void;
  onUsers: () => void;
}) {
  return (
    <>
      <MenuItem
        icon={<UserPlus size={14} />}
        label="Create account"
        hint="Turns sign-in on for this Studio"
        onSelect={onCreateAccount}
      />
      <MenuItem icon={<LogIn size={14} />} label="Sign in" onSelect={onSignIn} />
      {isAdmin && <MenuItem icon={<Users size={14} />} label="Users & Roles" onSelect={onUsers} />}
    </>
  );
}

/**
 * The change-password dialog.
 *
 * Rendered here rather than on a route so the user keeps their place. Radix owns
 * the focus trap and Escape; on success `authStore` clears the session (the
 * server revokes every session on a password change) and the auth gate sends the
 * user to the sign-in page with an explanatory notice.
 */
function ChangePasswordDialog({
  open,
  onOpenChange,
  email,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  email?: string | undefined;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[140] bg-black/50 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[150] w-[420px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)] focus:outline-none">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <KeyRound size={14} />
              Change password
            </div>
            <Dialog.Close asChild>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                aria-label="Close"
              >
                <X size={12} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Title className="sr-only">Change password</Dialog.Title>
          <Dialog.Description className="sr-only">Set a new password for {email ?? 'this account'}.</Dialog.Description>
          <div className="p-4">
            <ChangePasswordCard onDone={() => onOpenChange(false)} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** One row in the account menu. */
function MenuItem({
  icon,
  label,
  hint,
  onSelect,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  onSelect: () => void;
}) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium text-[var(--text-1)] outline-none transition-colors data-[highlighted]:bg-[var(--bg-3)] data-[highlighted]:text-[var(--text-0)] [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0 [&>svg]:text-[var(--text-2)]"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint && <span className="block truncate text-[11px] text-[var(--text-3)]">{hint}</span>}
      </span>
    </DropdownMenu.Item>
  );
}
