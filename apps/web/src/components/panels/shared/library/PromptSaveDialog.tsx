import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';

export interface PromptDraft {
  name: string;
  prompt: string;
  negativePrompt?: string;
}

/** The one save dialog for every panel's prompt library. */
export function PromptSaveDialog({
  open,
  withNegative = false,
  onSave,
  onClose,
}: {
  open: boolean;
  withNegative?: boolean;
  onSave: (draft: PromptDraft) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [negative, setNegative] = useState('');

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    onSave({
      name: name.trim(),
      prompt: prompt.trim(),
      ...(withNegative && negative.trim() ? { negativePrompt: negative.trim() } : {}),
    });
    onClose();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] w-[min(500px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-[var(--shadow-lg)]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-[15px] font-semibold">New prompt</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[var(--text-2)]">
                Save it once, then reuse it from this panel&apos;s Prompts tab.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>

          <form className="flex flex-col gap-3" onSubmit={submit}>
            <Field label="Name">
              <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} required />
            </Field>
            <Field label="Prompt">
              <Textarea
                rows={5}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                className="resize-y"
                required
              />
            </Field>
            {withNegative && (
              <Field label="Negative prompt" hint="Optional.">
                <Textarea
                  rows={2}
                  value={negative}
                  onChange={(event) => setNegative(event.target.value)}
                  className="resize-y"
                />
              </Field>
            )}
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 text-[13px] font-semibold"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                disabled={!name.trim() || !prompt.trim()}
                className="inline-flex h-8 cursor-pointer items-center rounded-md bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                Save prompt
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
