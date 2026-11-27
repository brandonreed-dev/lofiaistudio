import { useMemo, useState } from 'react';
import { FilePlus, RefreshCw } from 'lucide-react';
import { useCodeStore } from '@/stores/codeStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useWheelScroll } from '@/lib/useWheelScroll';
import { formatBytes } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { filterTree, treeStats } from '../../codeTreeHelpers';
import type { CodeBufferActions } from '../../hooks/useCodeBuffers';
import { CodeTree } from './CodeTree';

interface CodeExplorerProps {
  actions: CodeBufferActions;
  /** Re-reads the whole workspace. */
  onReload: () => void;
}

/**
 * The workspace explorer: filter, tree, and the inline "new file" field.
 *
 * New files are created **in the folder you asked from** — the header button targets
 * the root, a folder row's `+` targets that folder — which is why the create target is
 * part of this component's state rather than a single panel-wide "current folder".
 */
export function CodeExplorer({ actions, onReload }: CodeExplorerProps) {
  const tree = useCodeStore((s) => s.tree);
  const treeTruncated = useCodeStore((s) => s.treeTruncated);
  const openFile = useCodeStore((s) => s.openFile);
  const newFile = useCodeStore((s) => s.newFile);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const [filter, setFilter] = useState('');
  const [creating, setCreating] = useState<{ dir: string } | null>(null);
  const [name, setName] = useState('');
  const treeScrollRef = useWheelScroll<HTMLDivElement>('y');

  const filtered = useMemo(() => filterTree(tree, filter), [tree, filter]);
  const stats = useMemo(() => treeStats(tree), [tree]);
  const filtering = filter.trim().length > 0;

  const startCreating = (dir: string) => {
    setCreating({ dir });
    setName('');
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed.includes('/')) {
      pushToast('Enter a valid file name (no folders)');
      return;
    }
    const path = creating?.dir ? `${creating.dir}/${trimmed}` : trimmed;
    if (useCodeStore.getState().buffers.some((b) => b.path === path)) {
      pushToast(`Already open: ${trimmed}`);
      return;
    }
    await newFile(path);
    setName('');
    setCreating(null);
  };

  const iconButton =
    'inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]';

  return (
    <aside
      aria-label="Workspace files"
      className="flex min-h-0 w-[250px] shrink-0 flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
    >
      <div className="flex items-center gap-1 border-b border-[var(--border)] px-2.5 py-2">
        <b className="flex-1 text-[13px] font-semibold">Files</b>
        <button
          type="button"
          className={iconButton}
          onClick={() => startCreating('')}
          title="New file in the workspace root"
          aria-label="New file"
        >
          <FilePlus size={13} />
        </button>
        <button
          type="button"
          className={iconButton}
          onClick={onReload}
          title="Reload the workspace"
          aria-label="Reload workspace"
        >
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="px-2.5 pb-2 pt-2">
        <Input
          className="h-7 py-0 text-[12.5px]"
          placeholder="Filter files…"
          aria-label="Filter files"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </div>

      {creating && (
        <div className="flex items-center gap-1.5 border-y border-[var(--border)] bg-[var(--bg-2)] px-2.5 py-2">
          <div className="min-w-0 flex-1">
            {creating.dir && <div className="truncate text-[11px] text-[var(--text-3)]">in {creating.dir}/</div>}
            <Input
              className="h-7 py-0 text-[12.5px]"
              placeholder="name.ts"
              aria-label="New file name"
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit();
                if (event.key === 'Escape') {
                  setCreating(null);
                  setName('');
                }
              }}
            />
          </div>
          <button
            type="button"
            className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => void submit()}
            disabled={!name.trim()}
          >
            Create
          </button>
        </div>
      )}

      <div ref={treeScrollRef} className="min-h-0 flex-1 overflow-auto overscroll-contain py-1">
        {filtered.length === 0 ? (
          <div className="px-3 py-4 text-xs text-[var(--text-3)]">
            {filtering ? `No files match “${filter.trim()}”.` : 'This workspace is empty.'}
          </div>
        ) : (
          <CodeTree
            entries={filtered}
            forceOpen={filtering}
            onOpen={(path) => void openFile(path)}
            onDelete={(path, fileName) => void actions.requestDelete(path, fileName)}
            onCreateFile={startCreating}
          />
        )}
      </div>

      <div className="border-t border-[var(--border)] px-2.5 py-1.5 text-[11px] text-[var(--text-3)]">
        {stats.files} file{stats.files === 1 ? '' : 's'} · {formatBytes(stats.bytes)}
        {treeTruncated && ' · showing the first entries only'}
      </div>
    </aside>
  );
}
