import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Copy,
  MoreHorizontal,
  Pencil,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { IntegrationActionId, IntegrationRow } from '../types';

/**
 * The row's ⋯ menu.
 *
 * A Radix dropdown rather than the mock's absolutely-positioned `div` with a
 * document-level click handler: this gets keyboard navigation, focus return and
 * Escape for free, and the items are real menu items rather than styled buttons.
 *
 * It only lists what the row can do — `row.capabilities` decides — so a runtime
 * offers no removal, and a cloud provider with no key offers no validation.
 */

const PRIMARY_ITEMS: Partial<Record<IntegrationActionId, { label: string; icon: LucideIcon }>> = {
  validate: { label: 'Validate key', icon: ShieldCheck },
  reconnect: { label: 'Reconnect runtimes', icon: RefreshCw },
  sync: { label: 'Sync now', icon: RefreshCw },
  test: { label: 'Test relay', icon: Zap },
};

export function IntegrationMenu({
  row,
  onAction,
  busy,
}: {
  row: IntegrationRow;
  onAction: (action: IntegrationActionId) => void;
  busy?: boolean | undefined;
}) {
  const primaryId = row.capabilities.primary;
  const primary = primaryId ? PRIMARY_ITEMS[primaryId] : undefined;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${row.name}`}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          <MoreHorizontal size={16} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-[95] min-w-[190px] rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[var(--shadow-lg)]"
        >
          {primary && primaryId && (
            <MenuRow icon={primary.icon} label={primary.label} disabled={busy} onSelect={() => onAction(primaryId)} />
          )}
          {row.kind === 'channel' && (
            <MenuRow icon={Zap} label="Discover chat" disabled={busy} onSelect={() => onAction('discover')} />
          )}
          <MenuRow icon={Pencil} label="Configure" onSelect={() => onAction('configure')} />
          <MenuRow icon={Copy} label="Copy config JSON" onSelect={() => onAction('copy')} />
          {row.capabilities.toggle && row.toggle && (
            <MenuRow
              icon={Power}
              label={row.toggle.checked ? 'Disable' : 'Enable'}
              onSelect={() => onAction('toggle')}
            />
          )}
          {row.capabilities.remove && (
            <MenuRow icon={Trash2} label="Remove…" danger onSelect={() => onAction('remove')} />
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function MenuRow({
  icon,
  label,
  onSelect,
  disabled,
  danger,
}: {
  icon: LucideIcon;
  label: string;
  onSelect: () => void;
  disabled?: boolean | undefined;
  danger?: boolean;
}) {
  const RowIcon = icon;
  return (
    <DropdownMenu.Item
      disabled={disabled === true}
      onSelect={onSelect}
      className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--bg-3)] ${
        danger ? 'text-[var(--red)]' : 'text-[var(--text-0)]'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <RowIcon size={14} />
      {label}
    </DropdownMenu.Item>
  );
}
