import { useState } from 'react';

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
      onClick={(e) => e.stopPropagation()}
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
 * `window.prompt` and `window.confirm`. Render the returned `dialog` element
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

/** Shared trigger-download helper (replaces per-panel duplicates). */
export function triggerDownload(filename: string, content: unknown): void {
  const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}
