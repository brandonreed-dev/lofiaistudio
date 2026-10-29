import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { SocialAccount, SocialAccountTestResult, SocialPlatform, SocialPlatformDef } from '@lofiaistudio/shared';
import { socialCredentialFields, socialPlatformDef } from '@lofiaistudio/shared';
import { Field, Input, Select } from '@/components/ui';
import { btnDanger, btnPrimary, btnSecondary } from '../shared/buttons';
import {
  draftPayload,
  draftProblem,
  emptyDraft,
  secretForWire,
  secretPlaceholder,
  type SocialAccountDraft,
} from '../../socialAccountEditorHelpers';

/**
 * The connect / edit lightbox.
 *
 * **Why this panel owns its editor rather than using the shared `QuickDrawer`.** The form
 * is not a fixed set of fields: which inputs exist, whether they are secret, and what
 * "Save" means all depend on the platform (`socialCredentialFields`), and the dialog has to
 * **verify the credentials before storing them** and show the platform's own refusal inline.
 * A `FormData`-driven drawer can express none of that.
 *
 * **Three rules the form keeps:**
 *
 * 1. **Save stays disabled until the credentials have been proven.** A typo cannot leave a
 *    half-configured account behind — the Channels dialog's rule.
 * 2. **A blank secret means "keep the stored one".** The field's placeholder says so, and
 *    `secretForWire` is what makes it true on the wire.
 * 3. **An unimplemented platform is listed, not offered.** Its option is disabled and
 *    carries its blocker, so a reader arriving from the design finds the reason.
 */
export function SocialAccountLightbox({
  account,
  platforms,
  busy,
  onTest,
  onConnect,
  onUpdate,
  onRemove,
  onClose,
}: {
  /** The account being edited; absent means "connect a new one". */
  account?: SocialAccount;
  platforms: SocialPlatformDef[];
  busy: boolean;
  onTest: (input: Record<string, unknown>) => Promise<SocialAccountTestResult>;
  onConnect: (input: Record<string, unknown>) => Promise<SocialAccount | undefined>;
  onUpdate: (account: SocialAccount, patch: Record<string, unknown>) => Promise<SocialAccount | undefined>;
  onRemove: (account: SocialAccount) => void;
  onClose: () => void;
}) {
  const connectable = platforms.filter((platform) => platform.implemented);
  const initialPlatform = account?.platform ?? connectable[0]?.id ?? 'bluesky';

  const [platform, setPlatform] = useState<SocialPlatform>(initialPlatform);
  const [draft, setDraft] = useState<SocialAccountDraft>(() =>
    account ? { name: account.name } : emptyDraft(initialPlatform),
  );
  const [result, setResult] = useState<SocialAccountTestResult | null>(null);
  const [testing, setTesting] = useState(false);

  const def = socialPlatformDef(platform);
  const problem = draftProblem(platform, draft);
  const fields = socialCredentialFields(platform);
  const platformHint = def && !def.implemented ? def.blocker : undefined;

  /**
   * A **new** account always has to be tested. An **existing** one only has to be re-tested
   * when a replacement secret was typed — replacing a working credential with an unproven
   * one is exactly the mistake this guard exists for.
   */
  const typedSecret = fields.some((spec) => spec.secret && secretForWire(draft[spec.field]));
  const mustTest = !account || typedSecret;
  const canSave = !busy && !testing && !problem && (!mustTest || result?.success === true);

  const setField = (field: string, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    // Any edit invalidates a previous pass: what was proven is not this form any more.
    setResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      setResult(await onTest(draftPayload(platform, draft)));
    } catch (error) {
      setResult({ success: false, error: error instanceof Error ? error.message : 'The test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (account) {
      const patch: Record<string, unknown> = {};
      if (draft.name?.trim() && draft.name.trim() !== account.name) patch.name = draft.name.trim();
      for (const spec of fields) {
        if (!spec.secret) continue;
        const value = secretForWire(draft[spec.field]);
        if (value) patch[spec.field] = value;
      }
      if (await onUpdate(account, patch)) onClose();
      return;
    }
    if (await onConnect(draftPayload(platform, draft))) onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" data-testid="social-account-overlay" />
        <Dialog.Content asChild>
          <div
            className="fixed top-1/2 left-1/2 z-[91] flex max-h-[92vh] w-[min(560px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
            data-testid="social-account-lightbox"
          >
            <header className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <Dialog.Title asChild>
                  <h2 className="truncate text-[15px] font-semibold">
                    {account ? account.name : 'Connect a social account'}
                  </h2>
                </Dialog.Title>
                <Dialog.Description className="truncate text-[11.5px] text-[var(--text-3)]">
                  {account
                    ? 'Rename the account, or replace its credential. A blank secret keeps the stored one.'
                    : 'Credentials are encrypted on this machine and are never read back.'}
                </Dialog.Description>
              </div>
              <button type="button" aria-label="Close" className={btnSecondary} onClick={onClose}>
                <X size={14} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="flex flex-col gap-3">
                <Field label="Platform" {...(platformHint ? { hint: platformHint } : {})}>
                  {/* `Select`, not a raw `<select>`: `Field` owns the `<label htmlFor>`, and only
                      the primitive picks up the field's id through context. A raw element here
                      renders an unlabelled select — which `eslint-plugin-jsx-a11y` does not flag
                      and axe's `select-name` rule does, as this panel's own suite found. */}
                  <Select
                    value={platform}
                    disabled={Boolean(account)}
                    onChange={(event) => {
                      const next = event.target.value as SocialPlatform;
                      setPlatform(next);
                      setDraft(emptyDraft(next));
                      setResult(null);
                    }}
                  >
                    {platforms.length === 0 && <option value={platform}>{platform}</option>}
                    {platforms.map((option) => (
                      <option key={option.id} value={option.id} disabled={!option.implemented}>
                        {option.label}
                        {option.implemented ? '' : ' — not available in this build'}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Label" hint="How the account is listed here. Defaults to the handle.">
                  <Input
                    value={draft.name ?? ''}
                    onChange={(event) => setField('name', event.target.value)}
                    placeholder={account?.handle ?? 'LoFi AI Studio'}
                  />
                </Field>

                {fields.map((spec) => (
                  <Field key={spec.field} label={spec.label} {...(spec.hint ? { hint: spec.hint } : {})}>
                    <Input
                      type={spec.secret ? 'password' : 'text'}
                      autoComplete="off"
                      value={draft[spec.field] ?? ''}
                      onChange={(event) => setField(spec.field, event.target.value)}
                      placeholder={spec.secret && account ? secretPlaceholder(account) : spec.placeholder}
                    />
                  </Field>
                ))}

                {result && (
                  <div
                    role="status"
                    className={`rounded-lg border px-3 py-2 text-[12px] ${
                      result.success
                        ? 'border-[var(--green)] text-[var(--green)]'
                        : 'border-[var(--red)] text-[var(--red)]'
                    }`}
                  >
                    {result.success ? (
                      <>
                        Signed in{result.identity ? ` as ${result.identity}` : ''}.
                        {typeof result.followersCount === 'number' && ` ${result.followersCount} followers reported.`}
                      </>
                    ) : (
                      <>
                        {result.error ?? 'The platform refused these credentials.'}
                        {result.hint && <div className="mt-1 text-[11.5px] opacity-80">{result.hint}</div>}
                      </>
                    )}
                  </div>
                )}

                {problem && <p className="text-[11.5px] text-[var(--text-3)]">{problem}</p>}
              </div>
            </div>

            <footer className="flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] px-5 py-3">
              {account && (
                <button type="button" className={btnDanger} onClick={() => onRemove(account)} disabled={busy}>
                  Disconnect
                </button>
              )}
              <span className="flex-1" />
              <button type="button" className={btnSecondary} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className={btnSecondary}
                onClick={() => void handleTest()}
                disabled={testing || busy || Boolean(problem)}
              >
                {testing ? 'Testing…' : 'Test connection'}
              </button>
              <button
                type="button"
                className={btnPrimary}
                onClick={() => void handleSave()}
                disabled={!canSave}
                title={
                  canSave
                    ? undefined
                    : mustTest && !result?.success
                      ? 'Test the connection first — nothing is stored until the platform accepts it.'
                      : (problem ?? 'Saving…')
                }
              >
                {account ? 'Save' : 'Connect'}
              </button>
            </footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
