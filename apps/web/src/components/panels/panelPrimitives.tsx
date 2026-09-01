import { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * Standard page header: title, subtitle, and optional action buttons.
 * Every routed page renders one of these at the top (see `routes/router.tsx`).
 */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="orch-view-header">
      <div>
        <h1 className="orch-view-title">{title}</h1>
        {subtitle && <p className="orch-view-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="orch-view-actions">{actions}</div>}
    </div>
  );
}

// Reusable sub-tab primitive
export function SubTab({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: React.ReactNode }) {
  return <button className={`orch-subtab${active ? ' active' : ''}`} onClick={onClick}>{children}</button>;
}

// Reusable field primitive
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>{label}</label>
      {children}
    </div>
  );
}

// Generic local storage state hook
export function useLocalStorageState<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }, [key, value]);

  return [value, setValue] as const;
}

// Shared starred ids state
export function useStarredIds(prefix: string) {
  const [starredIds, setStarredIds] = useLocalStorageState<string[]>(`localai-${prefix}-starredIds`, []);
  const toggle = useCallback((id: string) => {
    setStarredIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      return next;
    });
  }, [setStarredIds]);
  const isStarred = useCallback((id: string) => starredIds.includes(id), [starredIds]);
  return { starredIds, toggle, isStarred };
}

// Shared tags state
export function useItemTags(prefix: string) {
  const [tagsByItem, setTagsByItem] = useLocalStorageState<Record<string, string[]>>(`localai-${prefix}-tags`, {});
  const addTag = useCallback((itemId: string, tag: string) => {
    setTagsByItem((prev) => {
      const existing = prev[itemId] || [];
      if (existing.includes(tag)) return prev;
      return { ...prev, [itemId]: [...existing, tag] };
    });
  }, [setTagsByItem]);
  const removeTag = useCallback((itemId: string, tag: string) => {
    setTagsByItem((prev) => {
      const existing = prev[itemId] || [];
      const next = existing.filter((t) => t !== tag);
      return { ...prev, [itemId]: next };
    });
  }, [setTagsByItem]);
  const getTags = useCallback((itemId: string) => tagsByItem[itemId] || [], [tagsByItem]);
  return { tagsByItem, addTag, removeTag, getTags };
}

// Shared empty state
export function EmptyState({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
      <div style={{ fontSize: 14, marginBottom: 6 }}>{title}</div>
      {subtitle && <div style={{ fontSize: 12 }}>{subtitle}</div>}
      {action && <div style={{ marginTop: 12 }}>{action}</div>}
    </div>
  );
}

// Shared loading state
export function LoadingState() {
  return (
    <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
      <div style={{ fontSize: 14, marginBottom: 6 }}>Loading...</div>
      <div style={{ fontSize: 12 }}>Fetching data from server</div>
    </div>
  );
}

// Shared error state
export function ErrorState({ title, message, onRetry }: { title: string; message?: string; onRetry?: () => void }) {
  return (
    <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--red)' }}>
      <div style={{ fontSize: 14, marginBottom: 6 }}>{title}</div>
      {message && <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{message}</div>}
      {onRetry && (
        <button className="orch-btn primary" style={{ marginTop: 12 }} onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

// Shared relative time helper (replaces per-panel duplicates)
export function relativeTime(value: string): string {
  const delta = Date.parse(value) - Date.now();
  const abs = Math.abs(delta);
  const suffix = delta >= 0 ? 'from now' : 'ago';
  const minutes = Math.round(abs / 60000);
  if (minutes < 1) return delta >= 0 ? 'now' : 'just now';
  if (minutes < 60) return `${minutes}m ${suffix}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ${suffix}`;
  return new Date(value).toLocaleDateString();
}

// Shared byte formatter (replaces per-panel duplicates)
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n;
  let unit = -1;
  do {
    value /= 1024;
    unit += 1;
  } while (value >= 1024 && unit < units.length - 1);
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

// ─── App dialog (replaces window.alert / window.prompt / window.confirm) ────

export interface AppDialogOptions {
  title: string;
  message?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
  danger?: boolean;
}

interface DialogState extends AppDialogOptions {
  mode: 'info' | 'confirm' | 'prompt';
  resolve: (value: unknown) => void;
}

function AppDialog({
  state, input, setInput, onConfirm, onCancel,
}: {
  state: DialogState;
  input: string;
  setInput: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.5)',
      }}
      onClick={onCancel}
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); if (e.key === 'Enter' && e.target === e.currentTarget) onConfirm(); }}
    >
      <div
        className="orch-card"
        style={{ width: 420, maxHeight: '70vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="orch-card-header">
          <div className="orch-card-title">{state.title}</div>
        </div>
        <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
          {state.message && (
            <div style={{ fontSize: 13, color: 'var(--text-1)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {state.message}
            </div>
          )}
          {state.mode === 'prompt' && (
            <input
              className="orch-input"
              autoFocus
              value={input}
              placeholder={state.placeholder}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') onConfirm(); }}
            />
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            {state.mode !== 'info' && <button className="orch-btn" onClick={onCancel}>Cancel</button>}
            <button
              className={state.danger ? 'orch-btn' : 'orch-btn primary'}
              style={state.danger ? { background: 'var(--red)', color: '#fff' } : undefined}
              onClick={onConfirm}
            >
              {state.confirmLabel ?? (state.mode === 'confirm' ? 'Confirm' : 'OK')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Promise-based dialog hook — the in-app replacement for `window.alert`,
 * `window.prompt` and `window.confirm`. Render the returned `element`
 * once per component; the `info` / `confirm` / `prompt` helpers await
 * the user's response.
 */
export function useAppDialog() {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [input, setInput] = useState('');

  const open = (mode: DialogState['mode'], options: AppDialogOptions): Promise<unknown> =>
    new Promise((resolve) => setDialog({ ...options, mode, resolve }));

  const info = async (options: AppDialogOptions) => { await open('info', options); };
  const confirm = (options: AppDialogOptions) => open('confirm', options) as Promise<boolean>;
  const prompt = (options: AppDialogOptions) => {
    setInput(options.defaultValue ?? '');
    return open('prompt', options) as Promise<string | null>;
  };

  const close = (value: unknown) => {
    dialog?.resolve(value);
    setDialog(null);
  };

  const element = dialog ? (
    <AppDialog
      state={dialog}
      input={input}
      setInput={setInput}
      onConfirm={() => close(dialog.mode === 'confirm' ? true : dialog.mode === 'prompt' ? input : undefined)}
      onCancel={() => close(dialog.mode === 'confirm' ? false : dialog.mode === 'prompt' ? null : undefined)}
    />
  ) : null;

  return { dialog: element, info, confirm, prompt };
}

// Shared trigger download helper (replaces per-panel duplicates)
export function triggerDownload(filename: string, content: unknown): void {
  const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}
