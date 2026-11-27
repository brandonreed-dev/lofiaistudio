import * as Dialog from '@radix-ui/react-dialog';
import { Database, X } from 'lucide-react';
import { useVectorCollections } from '@/lib/queries/vectors';

/**
 * Pick the indexed collections Chat retrieves from.
 *
 * Only collections with chunks are selectable: a collection that has never been built would
 * contribute nothing, and a checkbox that silently does nothing is the failure this codebase keeps
 * removing. Building and indexing stay in Storage → Vectors; this dialog only chooses.
 */
export function ChatRagDialog({
  open,
  onClose,
  selected,
  onToggle,
}: {
  open: boolean;
  onClose: () => void;
  selected: string[];
  onToggle: (id: string) => void;
}) {
  return open ? <ChatRagDialogBody onClose={onClose} selected={selected} onToggle={onToggle} /> : null;
}

function ChatRagDialogBody({
  onClose,
  selected,
  onToggle,
}: {
  onClose: () => void;
  selected: string[];
  onToggle: (id: string) => void;
}) {
  const { data: collections = [], isLoading } = useVectorCollections();

  return (
    <Dialog.Root open onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-[var(--shadow-lg)]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-[15px] font-semibold">Knowledge collections</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[var(--text-2)]">
                Chat retrieves the closest excerpts from these indexed collections for each turn.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close knowledge picker"
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-3)]"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>

          {isLoading ? (
            <p className="py-4 text-xs text-[var(--text-3)]">Reading collections…</p>
          ) : collections.length === 0 ? (
            <p className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-3 text-xs text-[var(--text-2)]">
              No vector collections yet. Build one in Storage → Vectors, then it appears here.
            </p>
          ) : (
            <div className="flex max-h-[360px] flex-col gap-1.5 overflow-y-auto">
              {collections.map((collection) => {
                const selectable = collection.chunks > 0 && collection.status !== 'indexing';
                return (
                  <label
                    key={collection.id}
                    className={`flex items-center gap-2 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] ${
                      selectable ? 'cursor-pointer' : 'opacity-55'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(collection.id)}
                      disabled={!selectable}
                      onChange={() => onToggle(collection.id)}
                      aria-label={`Use ${collection.name}`}
                    />
                    <Database size={13} className="shrink-0 text-[var(--text-3)]" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{collection.name}</span>
                    <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                      {collection.status === 'indexing'
                        ? 'indexing…'
                        : collection.chunks === 0
                          ? 'not indexed'
                          : `${collection.chunks} chunks`}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div className="mt-3 flex items-center justify-end gap-2">
            <span className="mr-auto text-xs text-[var(--text-3)]">{selected.length} selected</span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 cursor-pointer items-center rounded-md bg-[var(--accent)] px-3 text-[13px] font-semibold text-white"
            >
              Done
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
