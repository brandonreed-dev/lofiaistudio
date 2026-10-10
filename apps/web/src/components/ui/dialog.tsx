import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { Button } from './button';

// ─── App dialog (replaces window.alert / window.prompt / window.confirm) ────
//
// Rendered with Radix Dialog so the modal gets a focus trap, Escape handling and a
// portal for free; the `useAppDialog` promise API is unchanged, so every existing
// `dialog.confirm(...)` / `dialog.prompt(...)` call site keeps working.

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
  state,
  input,
  setInput,
  onConfirm,
  onCancel,
}: {
  state: DialogState;
  input: string;
  setInput: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[70vh] w-[420px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border bg-card text-card-foreground shadow-lg focus:outline-none">
          <div className="border-b px-4 py-3">
            <Dialog.Title className="text-sm font-semibold">{state.title}</Dialog.Title>
            <Dialog.Description className="sr-only">{state.message ?? state.title}</Dialog.Description>
          </div>
          <div className="flex flex-col gap-3 overflow-y-auto px-4 py-3">
            {state.message && (
              <div className="whitespace-pre-wrap break-words text-[13px] text-muted-foreground">{state.message}</div>
            )}
            {state.mode === 'prompt' && (
              <input
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                autoFocus
                value={input}
                placeholder={state.placeholder}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onConfirm();
                }}
              />
            )}
            <div className="flex justify-end gap-2">
              {state.mode !== 'info' && (
                <Button variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
              )}
              <Button variant={state.danger ? 'destructive' : 'default'} onClick={onConfirm}>
                {state.confirmLabel ?? (state.mode === 'confirm' ? 'Confirm' : 'OK')}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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

  const info = async (options: AppDialogOptions) => {
    await open('info', options);
  };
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
