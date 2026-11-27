import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { AiAssist } from '@/components/panels/shared/AiAssist';
import { useChatStore } from '@/stores/chatStore';
import type { TextTemplate } from '../types';

/**
 * Edit a saved prompt/template in place.
 *
 * The Templates tab used to be apply-or-delete only; the only way to change a prompt was to
 * recreate it from the current setup. This dialog edits the three free-text fields a user
 * actually rewrites (name, description, system prompt) and leaves the captured provider/model/
 * parameters untouched — those are what "New from current setup" is for.
 */
export function TextTemplateEditDialog({ template, onClose }: { template: TextTemplate; onClose: () => void }) {
  const updateTemplate = useChatStore((state) => state.updateTemplate);
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description ?? '');
  const [systemPrompt, setSystemPrompt] = useState(template.systemPrompt);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) return;
    updateTemplate(template.id, { name, description, systemPrompt });
    onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] w-[min(620px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-[var(--shadow-lg)]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-[15px] font-semibold">Edit prompt</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[var(--text-2)]">
                The saved model and parameters stay as they are.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close prompt editor"
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-3)]"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>

          <form className="flex flex-col gap-3" onSubmit={submit}>
            <Field label="Name">
              <Input value={name} onChange={(event) => setName(event.target.value)} required />
            </Field>
            <Field label="Description" hint="Optional.">
              <Input value={description} onChange={(event) => setDescription(event.target.value)} />
            </Field>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-1)]">System prompt</span>
                <AiAssist
                  value={systemPrompt}
                  onChange={setSystemPrompt}
                  context="a reusable chat prompt's system prompt"
                />
              </div>
              <Textarea
                rows={9}
                value={systemPrompt}
                onChange={(event) => setSystemPrompt(event.target.value)}
                aria-label="System prompt"
                className="resize-y"
              />
            </div>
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
                disabled={!name.trim()}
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
