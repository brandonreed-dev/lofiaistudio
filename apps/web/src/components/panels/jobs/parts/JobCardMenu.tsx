import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, CopyPlus, MoreHorizontal, Pencil, Play, Power, Trash2, type LucideIcon } from 'lucide-react';

/**
 * A job's ⋯ menu.
 *
 * A Radix dropdown rather than the mock's absolutely-positioned `div` with a document-level
 * click handler (the `IntegrationMenu` precedent), so keyboard navigation, focus return and
 * Escape come for free and the items are real menu items rather than styled buttons.
 *
 * It lists only what this job can do: *Copy expression* needs an expression to copy, and
 * Enable/Disable appears only where a stored flag decides something — a manual job has no
 * switch, because nothing reads one.
 */

export type JobMenuAction = 'run' | 'edit' | 'duplicate' | 'copy-cron' | 'toggle' | 'delete';

export function JobCardMenu({
  name,
  cron,
  enabled,
  canToggle,
  onAction,
}: {
  name: string;
  cron?: string | undefined;
  enabled: boolean;
  /** False for a manual job: it is never fired on its own, so it has no on/off flag. */
  canToggle: boolean;
  onAction: (action: JobMenuAction) => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${name}`}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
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
          <MenuRow icon={Play} label="Run now" onSelect={() => onAction('run')} />
          <MenuRow icon={Pencil} label="Edit" onSelect={() => onAction('edit')} />
          <MenuRow icon={CopyPlus} label="Duplicate" onSelect={() => onAction('duplicate')} />
          {cron ? <MenuRow icon={Copy} label="Copy expression" onSelect={() => onAction('copy-cron')} /> : null}
          {canToggle ? (
            <MenuRow icon={Power} label={enabled ? 'Disable' : 'Enable'} onSelect={() => onAction('toggle')} />
          ) : null}
          <MenuRow icon={Trash2} label="Delete…" danger onSelect={() => onAction('delete')} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function MenuRow({
  icon,
  label,
  onSelect,
  danger,
}: {
  icon: LucideIcon;
  label: string;
  onSelect: () => void;
  danger?: boolean;
}) {
  const RowIcon = icon;
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--bg-3)] ${
        danger ? 'text-[var(--red)]' : 'text-[var(--text-0)]'
      }`}
    >
      <RowIcon size={14} />
      {label}
    </DropdownMenu.Item>
  );
}
