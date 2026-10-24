import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, Download, ExternalLink, Eye, MoreHorizontal, Trash2, type LucideIcon } from 'lucide-react';
import type { StorageFileInfo } from '@lofiaistudio/shared';
import type { StorageEntryCapabilities } from '../../types';

/**
 * The entry's ⋯ menu.
 *
 * A Radix dropdown rather than the mock's absolutely-positioned `div` with a
 * document-level click handler, which is the substitution the Integrations pass made
 * for the same reasons: keyboard navigation, focus return and Escape come for free,
 * and the items are real menu items rather than styled buttons.
 *
 * It only lists what the entry can do — `capabilities` decides — so a folder offers
 * no download and a `.safetensors` offers no panel to open it in.
 */
export function StorageMenu({
  file,
  capabilities,
  onInspect,
  onOpenFolder,
  onDownload,
  onCopyPath,
  onHandoff,
  onDelete,
}: {
  file: StorageFileInfo;
  capabilities: StorageEntryCapabilities;
  onInspect: () => void;
  onOpenFolder: () => void;
  onDownload: () => void;
  onCopyPath: () => void;
  onHandoff: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${file.name}`}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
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
          {capabilities.openFolder && <MenuRow icon={ExternalLink} label="Open folder" onSelect={onOpenFolder} />}
          {capabilities.inspect && <MenuRow icon={Eye} label="Inspect" onSelect={onInspect} />}
          {capabilities.download && <MenuRow icon={Download} label="Download" onSelect={onDownload} />}
          <MenuRow icon={Copy} label="Copy path" onSelect={onCopyPath} />
          {capabilities.handoff && (
            <MenuRow icon={ExternalLink} label={`Open in ${capabilities.handoff.label}`} onSelect={onHandoff} />
          )}
          <MenuRow icon={Trash2} label="Delete…" danger onSelect={onDelete} />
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
