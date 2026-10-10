import { useAppDialog } from '@/components/ui/dialog';
import { EmptyState, formatBytes } from '@/components/ui/feedback';
import { useEffect, useState } from 'react';
import { FileText, Folder, FolderOpen, FileInput, Save, Trash2, X, RefreshCw } from 'lucide-react';
import { useCodeStore, getOpenBufferPaths } from '@/stores/codeStore';
import type { CodeFileNode } from '@/stores/codeStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { CodeEditor } from './CodeEditor';
import { languageLabelForPath } from '@/lib/editor/languages';
import { useIsDark } from '@/lib/editor/useIsDark';
import { Input } from '@/components/ui/input';

function EntryRow({
  entry,
  cwd,
  onDir,
  onFile,
}: {
  entry: CodeFileNode;
  cwd: string;
  onDir: () => void;
  onFile: () => void;
}) {
  const Icon = entry.type === 'dir' ? (entry.name === cwd ? FolderOpen : Folder) : FileText;
  return (
    <div
      className="flex items-center gap-1.5 py-1 pl-6 pr-2 text-[13px]"
      onDoubleClick={entry.type === 'dir' ? onDir : undefined}
      title={entry.path}
    >
      {/* Files also get an explicit open control, so the row itself is a button. */}
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
        onClick={() => (entry.type === 'dir' ? onDir() : onFile())}
      >
        <Icon size={13} style={{ color: entry.type === 'dir' ? 'var(--amber)' : 'var(--text-2)' }} />
        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
        {entry.type === 'file' && entry.size != null && (
          <span className="text-[10px] text-[var(--text-3)]">{formatBytes(entry.size)}</span>
        )}
      </button>
      {entry.type === 'file' && (
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => onFile()}
          title="Open"
        >
          <FileText size={11} />
        </button>
      )}
    </div>
  );
}

export function CodePanel() {
  const store = useCodeStore();
  const {
    connected,
    root,
    cwd,
    entries,
    buffers,
    activeBufferId,
    cursor,
    lastError,
    loadWorkspace,
    setWorkspace,
    openFile,
    newFile,
    updateBuffer,
    saveBuffer,
    saveAll,
    closeBuffer,
    deleteFile,
    setActiveBuffer,
    setCursor,
  } = store;
  const { pushToast } = useOrchestrationStore();
  const dialog = useAppDialog();
  const isDark = useIsDark();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const activeBuffer = buffers.find((b) => b.id === activeBufferId) ?? null;
  const hasDirty = buffers.some((b) => b.modified);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);
  useEffect(() => {
    if (!connected) return;
    // Restore previously opened buffers after a hard refresh.
    const open = new Set(useCodeStore.getState().buffers.map((b) => b.path));
    for (const path of getOpenBufferPaths()) {
      if (!open.has(path)) void openFile(path);
    }
  }, [connected, openFile]);
  const handleSaveActive = async () => {
    if (!activeBuffer || !activeBuffer.modified) return;
    try {
      await saveBuffer(activeBuffer.id);
      pushToast(`Saved ${activeBuffer.name}`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handleSaveAll = async () => {
    const dirty = buffers.filter((b) => b.modified);
    await saveAll();
    pushToast(dirty.length ? `Saved ${dirty.length} file(s)` : 'All saved');
  };
  const handleDelete = async () => {
    if (!activeBuffer) return;
    const confirmed = await dialog.confirm({
      title: 'Delete file',
      message: `Delete "${activeBuffer.name}" from the workspace? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    await deleteFile(activeBuffer.path);
    pushToast(`Deleted ${activeBuffer.name}`);
  };

  const handleCreate = async () => {
    const name = newName.trim();

    if (!name || name.includes('/')) {
      pushToast('Enter a valid file name (no folders)');
      return;
    }

    const nextPath = cwd ? `${cwd}/${name}` : name;

    if (buffers.some((b) => b.path === nextPath)) {
      pushToast(`Already open: ${name}`);
      return;
    }

    await newFile(nextPath);

    setNewName('');

    setCreating(false);
  };

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[22px] flex items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Code Editor</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            {connected ? (root ?? 'Workspace') : 'Connecting to workspace…'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {connected && !creating && (
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => setCreating(true)}
            >
              <FileInput size={14} />
              New File
            </button>
          )}
          {connected && creating && (
            <>
              <Input
                className="w-[180px]"
                placeholder="name.ts"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setCreating(false);
                    setNewName('');
                  }
                  if (e.key === 'Enter') void handleCreate();
                }}
                autoFocus
              />
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                onClick={() => void handleCreate()}
                disabled={!newName.trim()}
              >
                Create
              </button>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={() => {
                  setCreating(false);
                  setNewName('');
                }}
                aria-label="Cancel new file"
              >
                <X size={12} />
              </button>
            </>
          )}
          {hasDirty && (
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => void handleSaveAll()}
            >
              <Save size={14} />
              Save All
            </button>
          )}
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={() => void loadWorkspace()}
            aria-label="Reload workspace"
          >
            <RefreshCw size={12} />
          </button>
        </div>
      </div>
      {lastError && !connected && (
        <EmptyState
          title="Workspace unavailable"
          subtitle={lastError}
          action={
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              onClick={() => void loadWorkspace()}
            >
              Retry
            </button>
          }
        />
      )}
      {connected && (
        <div className="grid h-[calc(100vh-150px)] grid-cols-[280px_1fr] gap-3.5">
          <aside>
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex h-full flex-col">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border)] px-3 py-2">
                <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  Files
                </div>
                <span className="text-[11px] text-[var(--text-3)]">{cwd || '/'}</span>
              </div>
              <div className="flex-1 overflow-auto p-0">
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-1.5 py-1 pl-6 pr-2 text-left text-[13px]"
                  onClick={() => void setWorkspace('')}
                  title="workspace"
                >
                  <FolderOpen size={13} className="text-[var(--amber)]" />
                  <span className="min-w-0 flex-1 truncate">workspace</span>
                </button>
                {entries.length === 0 ? (
                  <div className="px-2 py-4 text-xs text-[var(--text-3)]">No files</div>
                ) : (
                  entries.map((entry) => (
                    <EntryRow
                      key={entry.path}
                      entry={entry}
                      cwd={cwd}
                      onDir={() => void setWorkspace(entry.path)}
                      onFile={() => void openFile(entry.path)}
                    />
                  ))
                )}
              </div>
            </div>
          </aside>
          <section>
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex h-full flex-col">
              {activeBuffer ? (
                <>
                  <div className="flex items-center gap-1 overflow-auto border-b border-[var(--border)] px-2 py-1">
                    {buffers.map((b) => (
                      <button
                        key={b.id}
                        className={`inline-flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors ${b.id === activeBufferId ? 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-[0_0_14px_-4px_var(--accent-glow)] hover:bg-[#8c6cff]' : 'border-transparent bg-transparent text-[var(--text-0)] hover:bg-[var(--bg-3)]'}`}
                        onClick={() => setActiveBuffer(b.id)}
                        title={b.path}
                      >
                        <FileText size={11} />
                        {b.name}
                        {b.modified && <span className="text-[var(--amber)]">●</span>}
                        <X
                          size={10}
                          onClick={(e) => {
                            e.stopPropagation();
                            closeBuffer(b.id);
                          }}
                          className="ml-0.5 text-[var(--text-3)]"
                        />
                      </button>
                    ))}
                  </div>
                  <CodeEditor
                    bufferKey={activeBuffer.id}
                    value={activeBuffer.content}
                    path={activeBuffer.path}
                    isDark={isDark}
                    onChange={(next) => updateBuffer(activeBuffer.id, next)}
                    onCursor={(line, column) => setCursor({ line, column })}
                    onSave={() => void handleSaveActive()}
                  />
                  <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border)] px-3 py-1 text-[11px] text-[var(--text-3)]">
                    <span>
                      {languageLabelForPath(activeBuffer.path)}
                      {' · '}Ln {cursor.line}, Col {cursor.column}
                      {' · '}
                      {activeBuffer.modified ? '● Unsaved' : 'Saved'}
                      {' · '}
                      {formatBytes(activeBuffer.content.length)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] text-[var(--red)]"
                        onClick={() => void handleDelete()}
                        title="Delete file"
                      >
                        <Trash2 size={11} />
                        Delete
                      </button>
                      <button
                        className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                        onClick={() => void handleSaveActive()}
                        disabled={!activeBuffer.modified}
                      >
                        <Save size={11} />
                        Save
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-8 text-center text-[var(--text-2)]">
                  <FileText size={32} />
                  <div className="mt-2 text-[13px]">No files open</div>
                  <div className="text-[11px]">Open a file from the explorer, or click "New File".</div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      {dialog.dialog}
    </div>
  );
}
