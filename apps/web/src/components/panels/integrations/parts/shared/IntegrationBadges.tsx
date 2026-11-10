import { CalendarDays, Cloud, Cpu, Mail, Megaphone, Palette, Plug, Send, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { KIND_META, STATUS_META, type IntegrationIcon } from '../../integrationCatalog';
import type { IntegrationKind, IntegrationRow, IntegrationStatus } from '../../types';

/**
 * The three small shared pieces every row renders: the icon tile, the status chip
 * and the kind chip.
 *
 * Kept together so the grid card, the list row, the ⋯ menu and the editor's header
 * cannot drift — a status that reads "Needs attention" in one place and "Error" in
 * another is how a directory starts lying.
 */

const ICONS: Record<IntegrationIcon, LucideIcon> = {
  cloud: Cloud,
  cpu: Cpu,
  mail: Mail,
  calendar: CalendarDays,
  send: Send,
  // A social account broadcasts; `Megaphone` reads as that where `Send` already means a relay.
  megaphone: Megaphone,
  // The Craft suite is creative software, so it reads as a palette rather than a plug.
  craft: Palette,
  plug: Plug,
};

/** The tile's icon, or `Plug` for an unknown name — a missing icon must not blank a row. */
function iconFor(icon: IntegrationIcon): LucideIcon {
  return ICONS[icon] ?? Plug;
}

/** The square icon tile. `colour` is the row's swatch (a brand colour where there is one). */
export function IntegrationIconTile({
  icon,
  colour,
  size = 40,
  className,
}: {
  icon: IntegrationIcon;
  colour: string;
  size?: number;
  className?: string;
}) {
  const Icon = iconFor(icon);
  return (
    <span
      aria-hidden="true"
      className={cn('grid flex-none place-items-center rounded-xl text-white', className)}
      style={{ width: size, height: size, background: colour }}
    >
      <Icon size={Math.round(size * 0.45)} />
    </span>
  );
}

const TONE_CLASS: Record<IntegrationStatus, string> = {
  connected: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  attention: 'border-[rgba(239,68,68,0.25)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]',
  unconfigured: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--amber)]',
  disabled: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-2)]',
};

/**
 * The row's status, in the source's own words (`Live`, `Key stored`, `Needs
 * sign-in`) rather than a generic label — the tone comes from the derived status,
 * so the chip and the filter can never disagree.
 */
export function IntegrationStatusChip({ status, label }: { status: IntegrationStatus; label?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2 py-0.5 text-[11px] font-semibold',
        TONE_CLASS[status],
      )}
    >
      {STATUS_META[status].tone === 'ok' && <span aria-hidden="true">●</span>}
      {label ?? STATUS_META[status].label}
    </span>
  );
}

/** The kind, as a chip. Used by the list row, where there is no subtitle to carry it. */
export function IntegrationKindChip({ kind }: { kind: IntegrationKind }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-2)]">
      {KIND_META[kind].label}
    </span>
  );
}

/** The status chip for a row, with its derived label. */
export function IntegrationRowStatus({ row }: { row: IntegrationRow }) {
  return <IntegrationStatusChip status={row.status} label={row.statusLabel} />;
}
