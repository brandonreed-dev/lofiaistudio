import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import type { Organization } from '@lofiaistudio/shared';
import type { OrganizationDraft } from '../../types';

/** The slug preview the dialog shows while the name is being typed. */
function slugPreview(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The create/edit dialog.
 *
 * `status` is offered because it is a real stored field; the slug is derived from the
 * name unless it is edited (`organizationPatchFromDraft`).
 */
export function OrganizationDialog({
  open,
  draft,
  isNew,
  busy,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean;
  draft: OrganizationDraft | null;
  isNew: boolean;
  busy: boolean;
  onChange: (patch: Partial<OrganizationDraft>) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const [touchedSlug, setTouchedSlug] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[480px] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 rounded-[16px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-lg focus:outline-none">
          <div className="mb-3 flex items-center gap-2">
            <Dialog.Title className="flex-1 text-[15px] font-semibold">
              {isNew ? 'New organization' : 'Edit organization'}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="cursor-pointer rounded-md px-2 py-1 text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)]"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>

          <div className="grid gap-3">
            <Field label="Name">
              <Input
                value={draft?.name ?? ''}
                onChange={(event) => {
                  const name = event.target.value;
                  onChange(touchedSlug ? { name } : { name, slug: slugPreview(name) });
                }}
              />
            </Field>
            <Field label="Slug" hint="Used as a stable label; derived from the name unless you edit it.">
              <Input
                value={draft?.slug ?? ''}
                onChange={(event) => {
                  setTouchedSlug(true);
                  onChange({ slug: event.target.value });
                }}
              />
            </Field>
            <Field label="Status">
              <Select
                value={draft?.status ?? 'active'}
                onChange={(event) => onChange({ status: event.target.value as Organization['status'] })}
              >
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="archived">Archived</option>
              </Select>
            </Field>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={busy || !(draft?.name ?? '').trim()} onClick={onSubmit}>
              {isNew ? 'Create organization' : 'Save changes'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
