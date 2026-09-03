import { useAppDialog } from '@/components/ui/dialog';
import { EmptyState, formatBytes } from '@/components/ui/feedback';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { FileText, Folder, FolderOpen, FileInput, Save, Trash2, X, RefreshCw } from 'lucide-react';
import { useCodeStore, getOpenBufferPaths } from '@/stores/codeStore';
import type { CodeFileNode } from '@/stores/codeStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

function EntryRow({ entry, cwd, onDir, onFile }: {
  entry: CodeFileNode; cwd: string; onDir: () => void; onFile: () => void;
}) {
  const Icon = entry.type === 'dir' ? (entry.name === cwd ? FolderOpen : Folder) : FileText;
  return (
    <div className="orch-field-row" style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px 4px 24px', cursor: 'pointer', fontSize: 13 }} onClick={() => (entry.type === 'dir' ? onDir() : onFile())} onDoubleClick={entry.type === 'dir' ? onDir : undefined} title={entry.path}>
      <Icon size={13} style={{ color: entry.type === 'dir' ? 'var(--amber)' : 'var(--text-2)' }} />
      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.name}</span>
      {entry.type === 'file' && entry.size != null && (
        <span style={{ fontSize: 10, color: 'var(--text-3)' }}>{formatBytes(entry.size)}</span>
      )}
      {entry.type === 'file' && (
        <button className="orch-btn xs ghost" onClick={(e) => { e.stopPropagation(); onFile(); }} title="Open">
        <FileText size={11} />
        </button>
      )}
    </div>
  );
}

export function CodePanel() {
  const store = useCodeStore();
  const { connected, root, cwd, entries, buffers, activeBufferId, mode, cursor, lastError, loadWorkspace, setWorkspace, openFile, newFile, updateBuffer, saveBuffer, saveAll, closeBuffer, deleteFile, setActiveBuffer, setCursor, } = store;
  const { pushToast } = useOrchestrationStore();
  const dialog = useAppDialog();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const activeBuffer = buffers.find((b) => b.id === activeBufferId) ?? null;
  const hasDirty = buffers.some((b) => b.modified);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);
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

const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault();
    void handleSaveActive();
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = e.currentTarget.selectionStart ?? 0;
    const end = e.currentTarget.selectionEnd ?? 0;
    if (!activeBuffer) return;
    const next = `${activeBuffer.content.slice(0, start)} ${activeBuffer.content.slice(end)}`;
    updateBuffer(activeBuffer.id, next);
    const at = start + 2;
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) el.setSelectionRange(at, at);
    });
  }
};

const handleCursor = () => {
  const el = textareaRef.current;
  if (!el || !activeBuffer) return;
    const { selectionStart: start } = el;
    const upTo = activeBuffer.content.slice(0, start);
    const line = upTo === '' ? 1 : upTo.split('\n').length;
    const column = upTo === '' ? 1 : start - upTo.lastIndexOf('\n');
    setCursor({ line, column });
};

const syncGutter = () => {
  if (gutterRef.current && textareaRef.current) {
    gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    gutterRef.current.scrollLeft = textareaRef.current.scrollLeft;
  }
};

const lines = activeBuffer ? activeBuffer.content.split('\n') : [];

return (
  <div className="orch-view">
    <div className="orch-view-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <div>
        <h1 className="orch-view-title">Code Editor</h1>
        <p className="orch-view-subtitle">
          {connected ? (root ?? 'Workspace') : 'Connecting to workspace…'}
        </p>
      </div>
      <div className="orch-view-actions">
        {connected && !creating && (
          <button className="orch-btn" onClick={() => setCreating(true)}>
            <FileInput size={14} />New File
          </button>
        )}
        {connected && creating && (
          <>
          <input className="orch-input" style={{ width: 180 }} placeholder="name.ts" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => {
            if (e.key === 'Escape') { setCreating(false); setNewName(''); }
            if (e.key === 'Enter') void handleCreate();
          }} autoFocus />
          <button className="orch-btn" onClick={() => void handleCreate()} disabled={!newName.trim()}>Create</button>
          <button className="orch-btn xs ghost" onClick={() => { setCreating(false); setNewName(''); }}>
            <X size={12} />
          </button>
          </>
        )}
        {hasDirty && (
          <button className="orch-btn" onClick={() => void handleSaveAll()}>
            <Save size={14} />Save All
          </button>
        )}
        <button className="orch-btn xs ghost" onClick={() => void loadWorkspace()}>
          <RefreshCw size={12} />
        </button>
      </div>
    </div>
    {lastError && !connected && (
      <EmptyState title="Workspace unavailable" subtitle={lastError} action={
        <button className="orch-btn primary" onClick={() => void loadWorkspace()}>
          Retry
        </button>
      } />
    )}
    {connected && (
      <div className="orch-grid" style={{ gridTemplateColumns: '280px 1fr', gap: 14, height: 'calc(100vh - 150px)' }}>
        <aside>
          <div className="orch-card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <div className="orch-card-header" style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)' }}>
              <div className="orch-card-title">Files</div>
              <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{cwd || '/'}</span>
            </div>
            <div className="orch-card-body" style={{ flex: 1, overflow: 'auto', padding: 0 }}>
              <div className="orch-field-row" style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px 4px 24px', cursor: 'pointer', fontSize: 13 }} onClick={() => void setWorkspace('')} title="workspace">
                <FolderOpen size={13} style={{ color: 'var(--amber)' }} />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>workspace</span>
            </div>
            {entries.length === 0 ? (
              <div style={{ padding: '16px 8px', fontSize: 12, color: 'var(--text-3)' }}>No files</div>
            ) : ( entries.map((entry) => (
              <EntryRow key={entry.path} entry={entry} cwd={cwd} onDir={() => void setWorkspace(entry.path)} onFile={() => void openFile(entry.path)} />
            ))
            )}
            </div>
          </div>
        </aside>
        <section>
          <div className="orch-card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            {activeBuffer ? (
              <>
            <div className="orch-card-header" style={{padding: '4px 8px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 4, overflow: 'auto',}}>
              {buffers.map((b) => (
                <button key={b.id} className={`orch-btn xs ${b.id === activeBufferId ? 'primary' : 'ghost'}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }} onClick={() => setActiveBuffer(b.id)} title={b.path}>
                  <FileText size={11} />
                  {b.name}
                  {b.modified && <span style={{ color: 'var(--amber)' }}>●</span>}
                  <X size={10} onClick={(e) => { e.stopPropagation(); closeBuffer(b.id); }} style={{ marginLeft: 2, color: 'var(--text-3)' }} />
                </button>
              ))}
            </div>
            <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
              <div ref={gutterRef} style={{padding: '8px 6px', background: 'var(--bg-3)', color: 'var(--text-3)', fontSize: 12, lineHeight: 1.5, userSelect: 'none', minWidth: 42, textAlign: 'right', borderRight: '1px solid var(--border)',}}>
                {lines.map((_, i) => (
                  <div key={i} style={{ lineHeight: 1.5 }}>{i + 1}</div>
                ))}
              </div>
              <textarea ref={textareaRef} className="orch-textarea" value={activeBuffer.content} onChange={(e: ChangeEvent<HTMLTextAreaElement>) => updateBuffer(activeBuffer.id, e.target.value)} onKeyDown={handleKeyDown} onSelect={handleCursor} onClick={handleCursor} onKeyUp={handleCursor} onScroll={syncGutter} style={{flex: 1, resize: 'none', border: 'none', outline: 'none', background: 'transparent', color: 'var(--text-1)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 13, lineHeight: 1.5, padding: '8px 8px', minHeight: 0,}} spellCheck={false} />
            </div>
            <div className="orch-card-header" style={{padding: '4px 12px', fontSize: 11, color: 'var(--text-3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)',}}>
              <span>
                {mode === 'normal' ? 'NORMAL' : mode.toUpperCase()}
                {' · '}Ln {cursor.line}, Col {cursor.column}
                {' · '}{activeBuffer.modified ? '● Unsaved' : 'Saved'}
                {' · '}{formatBytes(activeBuffer.content.length)}
              </span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button className="orch-btn xs ghost" onClick={() => void handleDelete()} title="Delete file" style={{ color: 'var(--red)' }}>
                  <Trash2 size={11} />Delete
                </button>
                <button className="orch-btn xs ghost" onClick={() => void handleSaveActive()} disabled={!activeBuffer.modified}>
                  <Save size={11} />Save
                </button>
              </div>
            </div>
            </>
            ) : (
              <div className="orch-card-body" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
                <FileText size={32} />
                <div style={{ marginTop: 8, fontSize: 13 }}>No files open</div>
                <div style={{ fontSize: 11 }}>Open a file from the explorer, or click "New File".</div>
              </div>
            )}
          </div>
        </section>
      </div>
    )}
      {dialog.dialog}
  </div>
)};