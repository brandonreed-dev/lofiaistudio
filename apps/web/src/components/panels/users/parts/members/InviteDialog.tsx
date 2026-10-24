import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Select, Textarea } from '@/components/ui/input';
import type { Organization, Role, User } from '@lofiaistudio/shared';
import { parseInviteEmails } from '../../usersHelpers';
import { ROLE_META } from '../../usersCatalog';

/**
 * The invite dialog.
 *
 * One step, because that is what the endpoint does: it creates an `invited` row per
 * address. The mock's second step hands out per-address invite links, which this
 * build has no token for and no mailer to send — so the dialog says plainly that
 * nothing was emailed rather than showing links that would not work.
 */
export function InviteDialog({
  open,
  users,
  organizations,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  open: boolean;
  users: readonly User[];
  organizations: readonly Organization[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: { emails: string[]; role: Role; organizationIds: string[] }) => void;
}) {
  const [text, setText] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [organizationIds, setOrganizationIds] = useState<string[]>([]);
  const parsed = parseInviteEmails(text, users);

  const submit = () => {
    if (parsed.valid.length === 0) return;
    onSubmit({ emails: parsed.valid, role, organizationIds });
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[560px] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-[16px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-lg focus:outline-none">
          <div className="mb-3 flex items-start gap-2">
            <div className="flex-1">
              <Dialog.Title className="text-[15px] font-semibold">Invite people</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[var(--text-2)]">
                Each address gets an account in the <b>invited</b> state. Nothing is emailed — share the sign-in address
                yourself, and they register with it.
              </Dialog.Description>
            </div>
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

          <Field label="Email addresses" hint="Comma, semicolon or line separated">
            <Textarea
              className="min-h-[80px]"
              value={text}
              placeholder="alex@example.com, sam@example.com"
              onChange={(event) => setText(event.target.value)}
            />
          </Field>

          {parsed.invalid.length > 0 && (
            <p className="mt-1.5 text-xs text-[var(--red)]">Not a valid address: {parsed.invalid.join(', ')}</p>
          )}
          {parsed.duplicates.length > 0 && (
            <p className="mt-1.5 text-xs text-[var(--amber)]">
              Already in this studio: {parsed.duplicates.map((entry) => `${entry.email} (${entry.status})`).join(', ')}
            </p>
          )}

          <div className="mt-3">
            <Field label="Role">
              <Select value={role} onChange={(event) => setRole(event.target.value as Role)}>
                {Object.entries(ROLE_META).map(([value, meta]) => (
                  <option key={value} value={value}>
                    {meta.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Add to organizations">
            <div className="flex flex-wrap gap-1.5">
              {organizations.length === 0 && (
                <span className="text-xs text-[var(--text-3)]">No organizations yet.</span>
              )}
              {organizations.map((organization) => {
                const on = organizationIds.includes(organization.id);
                return (
                  <button
                    key={organization.id}
                    type="button"
                    aria-pressed={on}
                    className={`cursor-pointer rounded-lg border px-2 py-1 text-xs font-semibold transition-colors ${
                      on
                        ? 'border-[var(--accent)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]'
                        : 'border-[var(--border-c)] text-[var(--text-2)]'
                    }`}
                    onClick={() =>
                      setOrganizationIds((previous) =>
                        on ? previous.filter((id) => id !== organization.id) : [...previous, organization.id],
                      )
                    }
                  >
                    {on ? '✓ ' : ''}
                    {organization.name}
                  </button>
                );
              })}
            </div>
          </Field>

          {error && (
            <p className="mt-3 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 py-2 text-[13px] text-[var(--red)]">
              {error}
            </p>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={busy || parsed.valid.length === 0} onClick={submit}>
              {parsed.valid.length === 0
                ? 'Invite'
                : `Invite ${parsed.valid.length} ${parsed.valid.length === 1 ? 'person' : 'people'}`}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
