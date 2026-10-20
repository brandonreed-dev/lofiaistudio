import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useMemo, useState } from 'react';
import { useCodeStore } from '@/stores/codeStore';
import { flattenFiles } from '../../codeTreeHelpers';
import { iconForEntry } from '../explorer/codeIcons';

/**
 * `⌕ Quick open` (Ctrl+P).
 *
 * Searches the **loaded tree**, which is the whole workspace in one request (the server
 * caps it, and the explorer surfaces that cap) plus any open buffer — so it finds files
 * the user has never expanded. Radix Dialog supplies the focus trap, the portal and
 * Escape, and the list is keyboard-driven with the same Up/Down/Enter the mock's does.
 */
export function CodeQuickOpen({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tree = useCodeStore((s) => s.tree);
  const buffers = useCodeStore((s) => s.buffers);
  const openFile = useCodeStore((s) => s.openFile);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);

  const candidates = useMemo(() => {
    const files = flattenFiles(tree);
    // Buffers can include a file the capped tree left out, so they are merged in.
    const known = new Set(files.map((file) => file.path));
    const extra = buffers
      .filter((buffer) => !known.has(buffer.path))
      .map((buffer) => ({ name: buffer.name, path: buffer.path, category: buffer.category }));
    return [...files, ...extra];
  }, [tree, buffers]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = needle
      ? candidates.filter(
          (file) => file.name.toLowerCase().includes(needle) || file.path.toLowerCase().includes(needle),
        )
      : candidates;
    return list.slice(0, 50);
  }, [candidates, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlight(0);
    }
  }, [open]);

  const choose = (path: string) => {
    void openFile(path);
    onClose();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-[14vh] z-50 w-[min(520px,92vw)] -translate-x-1/2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-2xl focus:outline-none">
          <Dialog.Title className="sr-only">Go to file</Dialog.Title>
          <Dialog.Description className="sr-only">Search the workspace by file name or path</Dialog.Description>
          <input
            className="w-full border-0 border-b border-[var(--border)] bg-transparent px-3.5 py-3 text-[13.5px] text-[var(--text-0)] outline-none placeholder:text-[var(--text-3)]"
            placeholder="Go to file…"
            aria-label="Go to file"
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlight(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setHighlight((current) => Math.min(current + 1, matches.length - 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setHighlight((current) => Math.max(current - 1, 0));
              } else if (event.key === 'Enter') {
                const chosen = matches[highlight];
                if (chosen) choose(chosen.path);
              }
            }}
          />
          <div className="max-h-[320px] overflow-auto py-1" role="listbox" aria-label="Files">
            {matches.length === 0 && <div className="px-3.5 py-3 text-xs text-[var(--text-3)]">No matches</div>}
            {matches.map((file, index) => {
              const Icon = iconForEntry({ type: 'file', category: file.category, name: file.name });
              return (
                <button
                  key={file.path}
                  type="button"
                  role="option"
                  aria-selected={index === highlight}
                  className={`flex w-full cursor-pointer items-center gap-2 px-3.5 py-1.5 text-left text-[13px] ${
                    index === highlight ? 'bg-[var(--accent-glow)]' : ''
                  }`}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => choose(file.path)}
                >
                  <Icon size={13} className="shrink-0 text-[var(--text-3)]" />
                  <span className="shrink-0">{file.name}</span>
                  <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-3)]">{file.path}</span>
                </button>
              );
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
