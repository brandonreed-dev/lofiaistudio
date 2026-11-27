import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, FileText, Folder, Search, X } from 'lucide-react';
import type { ChatFileReference, StorageFileInfo } from '@lofiaistudio/shared';
import { Input, Select } from '@/components/ui/input';
import { useStorageDirectory, useStorageSources } from '@/lib/queries/storage';

/**
 * Pick files from the Storage sources and reference them by path.
 *
 * This is deliberately **not** the Attach button: attaching copies a file's contents into the
 * transient context slice. A reference sends only `(sourceId, relativePath)` with the turn, and
 * the server reads the file at send time — so a generated asset can be pointed at without being
 * uploaded or duplicated into the store.
 */
export function ChatFileReferenceDialog(props: {
  open: boolean;
  onClose: () => void;
  onAdd: (reference: ChatFileReference) => void;
}) {
  // The body owns the Storage queries; mounting it only while open keeps a closed picker from
  // fetching the source list on every chat render.
  return props.open ? <ChatFileReferenceDialogBody onClose={props.onClose} onAdd={props.onAdd} /> : null;
}

function ChatFileReferenceDialogBody({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (reference: ChatFileReference) => void;
}) {
  const { data: sources = [] } = useStorageSources();
  const [sourceId, setSourceId] = useState('');
  const [path, setPath] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Map<string, ChatFileReference>>(new Map());

  useEffect(() => {
    if (!sourceId && sources.length > 0) setSourceId(sources[0]?.id ?? '');
  }, [sourceId, sources]);

  const { data: directory, isLoading } = useStorageDirectory(sourceId || null, path);
  const files = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (directory?.files ?? []).filter((file) => !needle || file.name.toLowerCase().includes(needle));
  }, [directory, query]);

  const toggle = (file: StorageFileInfo) => {
    const key = `${sourceId}:${file.relativePath}`;
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(key)) next.delete(key);
      else next.set(key, { sourceId, relativePath: file.relativePath, name: file.name });
      return next;
    });
  };

  const changeSource = (next: string) => {
    setSourceId(next);
    setPath('');
    setSelected(new Map());
  };

  const addSelected = () => {
    for (const reference of selected.values()) onAdd(reference);
    setSelected(new Map());
    onClose();
  };

  const segments = path.split('/').filter(Boolean);

  return (
    <Dialog.Root open onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] flex max-h-[min(680px,calc(100vh-32px))] w-[min(680px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-[var(--shadow-lg)]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-[15px] font-semibold">Reference project files</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[var(--text-2)]">
                The server reads the selected text files for this turn. Nothing is copied or uploaded.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close file reference picker"
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-3)]"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>

          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Select
              aria-label="Storage source"
              value={sourceId}
              onChange={(event) => changeSource(event.target.value)}
              className="w-48"
            >
              {sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.label}
                </option>
              ))}
            </Select>
            <div className="relative min-w-0 flex-1">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-3)]"
              />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter this folder…"
                aria-label="Filter files"
                className="pl-8"
              />
            </div>
          </div>

          <div className="mb-2 flex min-h-5 flex-wrap items-center gap-1 text-xs text-[var(--text-3)]">
            <button type="button" onClick={() => setPath('')} className="cursor-pointer hover:text-[var(--text-0)]">
              Root
            </button>
            {segments.map((segment, index) => {
              const target = segments.slice(0, index + 1).join('/');
              return (
                <span key={target} className="flex items-center gap-1">
                  <ChevronRight size={11} />
                  <button
                    type="button"
                    onClick={() => setPath(target)}
                    className="cursor-pointer hover:text-[var(--text-0)]"
                  >
                    {segment}
                  </button>
                </span>
              );
            })}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-[var(--border-c)]">
            {isLoading ? (
              <p className="p-3 text-xs text-[var(--text-3)]">Reading folder…</p>
            ) : directory?.error ? (
              <p className="p-3 text-xs text-[var(--red)]">{directory.error}</p>
            ) : files.length === 0 ? (
              <p className="p-3 text-xs text-[var(--text-3)]">This folder is empty.</p>
            ) : (
              files.map((file) => {
                const isDirectory = file.type === 'directory';
                const readable = !isDirectory && (file.mimeCategory === 'text' || file.mimeCategory === 'json');
                const key = `${sourceId}:${file.relativePath}`;
                const isSelected = selected.has(key);
                return (
                  <button
                    key={file.relativePath}
                    type="button"
                    disabled={!isDirectory && !readable}
                    onClick={() => {
                      if (isDirectory) {
                        setPath(file.relativePath);
                        setQuery('');
                      } else if (readable) {
                        toggle(file);
                      }
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 border-b border-[var(--border-c)] px-3 py-2 text-left text-[13px] last:border-b-0 hover:bg-[var(--bg-2)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isDirectory ? (
                      <Folder size={14} className="shrink-0 text-[var(--accent)]" />
                    ) : (
                      <FileText size={14} className="shrink-0 text-[var(--text-3)]" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{file.name}</span>
                    {!isDirectory && (
                      <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                        {readable ? `${Math.max(1, Math.round(file.size / 1024))} KB` : 'not text'}
                      </span>
                    )}
                    {isSelected && <Check size={14} className="shrink-0 text-[var(--accent)]" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="mt-3 flex items-center justify-end gap-2">
            <span className="mr-auto text-xs text-[var(--text-3)]">{selected.size} selected</span>
            <Dialog.Close asChild>
              <button
                type="button"
                className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 text-[13px] font-semibold"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={selected.size === 0}
              onClick={addSelected}
              className="inline-flex h-8 cursor-pointer items-center rounded-md bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              Add {selected.size || ''} reference{selected.size === 1 ? '' : 's'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
