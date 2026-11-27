import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { X } from 'lucide-react';
import { createEntity } from '@/lib/queries/collections';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { cn } from '@/lib/utils';
import { DEFAULT_PROJECT_COLOR, PROJECT_COLORS } from '../projectCatalog';

/**
 * New project.
 *
 * The shared drawer was the wrong shell for this: a project needs a name, a description and a
 * colour, and the drawer's generic form also carried fields for workflows, agents and skills.
 * A focused modal keeps the create path to the three fields the gallery actually shows, and the
 * card's top border is chosen before the project exists.
 */
export function ProjectCreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<string>(DEFAULT_PROJECT_COLOR);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await createEntity('projects', {
        name: name.trim(),
        description: description.trim(),
        status: 'active',
        color,
      });
      // `createEntity` already raises the success toast; a second one would duplicate it.
      onClose();
    } catch {
      pushToast('Could not create the project');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-[var(--shadow-lg)]">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-[16px] font-semibold">New project</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[var(--text-2)]">
                Name it and choose the accent its card will use.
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

          <form className="flex flex-col gap-3.5" onSubmit={(event) => void submit(event)}>
            <Field label="Name">
              <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} required />
            </Field>
            <Field label="Description">
              <Textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} />
            </Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[var(--text-1)]">Accent colour</span>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Accent colour">
                {PROJECT_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Use ${swatch}`}
                    aria-pressed={color === swatch}
                    onClick={() => setColor(swatch)}
                    className={cn(
                      'h-7 w-7 cursor-pointer rounded-full border-2 transition-transform',
                      color === swatch ? 'scale-110 border-[var(--text-0)]' : 'border-transparent',
                    )}
                    style={{ background: swatch }}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom accent colour"
                  value={color}
                  onChange={(event) => setColor(event.target.value)}
                  className="ml-1 h-7 w-10 cursor-pointer rounded border border-[var(--border-c)] bg-transparent p-0.5"
                />
              </div>
            </div>

            <div className="mt-1 flex justify-end gap-2">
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
                disabled={busy || !name.trim()}
                className="inline-flex h-8 cursor-pointer items-center rounded-md bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                Create project
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
