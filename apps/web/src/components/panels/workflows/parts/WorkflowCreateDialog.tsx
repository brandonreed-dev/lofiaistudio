import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { X } from 'lucide-react';
import { createEntity } from '@/lib/queries/collections';
import { projectIdForCreate } from '@/stores/projectScopeStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useWorkflowsStore } from '@/stores/workflowsStore';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { DEFAULT_WORKFLOW_CATEGORY } from '@lofiaistudio/shared';

/**
 * New workflow.
 *
 * The shared drawer was a side panel with fields for every entity kind; a workflow only needs a
 * name, a description and a category before its graph exists. The modal creates the empty graph
 * and lands the editor on it, which is the next thing the user needs.
 */
export function WorkflowCreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const openWorkflow = useWorkflowsStore((state) => state.openWorkflow);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>(DEFAULT_WORKFLOW_CATEGORY);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const created = await createEntity('workflows', {
        name: name.trim(),
        description: description.trim(),
        project: 'Internal',
        projectId: projectIdForCreate(),
        category: category.trim() || DEFAULT_WORKFLOW_CATEGORY,
        enabled: true,
        nodes: [],
        edges: [],
      });
      openWorkflow(created.id);
      onClose();
    } catch {
      pushToast('Could not create the workflow');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] w-[min(460px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-[var(--shadow-lg)]">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-[16px] font-semibold">New workflow</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[var(--text-2)]">
                Start with an empty graph, then add nodes in the editor.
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
            <Field label="Category" hint="Groups the workflow on the Categories tab.">
              <Input
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                placeholder={DEFAULT_WORKFLOW_CATEGORY}
              />
            </Field>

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
                Create workflow
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
