import { cn } from '@/lib/utils';
import { ROLE_META, USER_STATUS_META, type Tone } from '../../usersCatalog';

/**
 * The Users console's chips.
 *
 * One place decides what a role, a status or a provider looks like, so the table,
 * the lightbox and the organizations grid cannot colour the same fact differently.
 */

/** The chip shape, shared by every badge here. */
const CHIP = 'inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-0.5 text-[11px] font-semibold';

const TONE_CLASS: Record<Tone, string> = {
  accent: 'border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]',
  green: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  amber: 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]',
  red: 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]',
  blue: 'border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]',
  purple: 'border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]',
  muted: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]',
};

/** A chip in one of the panel's tones. */
export function Chip({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cn(CHIP, TONE_CLASS[tone], className)}>{children}</span>;
}

/** An account's role. */
export function RoleBadge({ role }: { role: string }) {
  const meta = ROLE_META[role as keyof typeof ROLE_META];
  return <Chip tone={meta?.tone ?? 'muted'}>{meta?.label ?? role}</Chip>;
}

/** An account's state. */
export function StatusBadge({ status }: { status: string }) {
  const meta = USER_STATUS_META[status as keyof typeof USER_STATUS_META];
  return <Chip tone={meta?.tone ?? 'muted'}>{meta?.label ?? status}</Chip>;
}

/** An organization's state. */
export function OrganizationStatusBadge({ status }: { status: string }) {
  const tone: Tone = status === 'active' ? 'green' : status === 'suspended' ? 'amber' : 'muted';
  return <Chip tone={tone}>{status}</Chip>;
}

/** A plain "pending" / "expired" marker for an invitation. */
export function InvitationBadge({ expired }: { expired: boolean }) {
  return <Chip tone={expired ? 'red' : 'purple'}>{expired ? 'Invitation expired' : 'Invitation pending'}</Chip>;
}
