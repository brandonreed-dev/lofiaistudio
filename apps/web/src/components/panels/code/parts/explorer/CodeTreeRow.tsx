import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { CodeFileNode } from '@/stores/codeStore';
import { formatBytes } from '@/components/ui/feedback';
import { iconColorForEntry, iconForEntry } from './codeIcons';

interface CodeTreeRowProps {
  entry: CodeFileNode;
  depth: number;
  expanded: boolean;
  /** The file the editor is showing. */
  active: boolean;
  /** A modified buffer for this path, if there is one. */
  dirty: boolean;
  /** True while a filter is active — folders render open and cannot be collapsed. */
  forceOpen: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onDelete: () => void;
  onCreateFile: (dir: string) => void;
}

/**
 * One explorer row.
 *
 * A folder row is a button that expands, and carries two affordances: create a file
 * inside it, and delete it. A file row is a button that opens it — the file is never
 * nested inside another interactive element, which is what keeps the tree
 * keyboard-reachable and axe-clean.
 *
 * The row's controls are always in the DOM and only *visually* hidden until the row is
 * hovered or focused (`group-hover` / `focus-visible`). Rendering them on hover state
 * would take them out of the tab order entirely, which is how a hover-only control
 * becomes unreachable by keyboard.
 */
export function CodeTreeRow({
  entry,
  depth,
  expanded,
  active,
  dirty,
  forceOpen,
  onToggle,
  onOpen,
  onDelete,
  onCreateFile,
}: CodeTreeRowProps) {
  const isDir = entry.type === 'dir';
  const Icon = iconForEntry(entry);
  const open = isDir && (expanded || forceOpen);

  const hoverButton =
    'inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-3)] opacity-0 transition-[color,opacity] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] group-hover:opacity-100 focus-visible:opacity-100';

  return (
    <div
      className={`group flex items-center gap-1 py-[3px] pr-2 text-[13px] ${active ? 'bg-[var(--accent-glow)]' : ''}`}
      style={{ paddingLeft: 6 + depth * 14 }}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
        onClick={() => (isDir ? onToggle() : onOpen())}
        title={entry.path}
        aria-expanded={isDir ? open : undefined}
      >
        {isDir ? (
          open ? (
            <ChevronDown size={12} className="shrink-0 text-[var(--text-3)]" />
          ) : (
            <ChevronRight size={12} className="shrink-0 text-[var(--text-3)]" />
          )
        ) : (
          <span className="w-3 shrink-0" />
        )}
        <Icon size={13} className="shrink-0" style={{ color: iconColorForEntry(entry) }} />
        <span className={`min-w-0 flex-1 truncate ${active ? 'font-semibold text-[var(--text-0)]' : ''}`}>
          {entry.name}
        </span>
        {dirty ? (
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" aria-label="Unsaved changes" />
        ) : (
          entry.type === 'file' &&
          entry.size != null && (
            <span className="shrink-0 text-[10px] text-[var(--text-3)]">{formatBytes(entry.size)}</span>
          )
        )}
      </button>

      <span className="flex shrink-0 items-center gap-0.5">
        {isDir && (
          <button
            type="button"
            className={hoverButton}
            onClick={() => onCreateFile(entry.path)}
            title={`New file in ${entry.name}`}
            aria-label={`New file in ${entry.name}`}
          >
            <Plus size={11} />
          </button>
        )}
        {entry.type === 'file' && (
          <button
            type="button"
            className={hoverButton}
            onClick={onDelete}
            title={`Delete ${entry.name}`}
            aria-label={`Delete ${entry.name}`}
          >
            <Trash2 size={11} />
          </button>
        )}
      </span>
    </div>
  );
}
