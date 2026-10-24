import type { AuthStatus, SecurityPolicy } from '@lofiaistudio/shared';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { SECURITY_OPTIONS } from '../../usersCatalog';
import { securityDraftChanges } from '../../usersEditorHelpers';

/**
 * The security tab.
 *
 * Every control here is **enforced**, and the caption beside each one names where:
 * the password rules in the auth routes, the session length in `createSession`, the
 * lock-out in the login handler, the invitation expiry at invite time and in the
 * register message, and the domain allowlist on public registration.
 *
 * The mock's other half — magic link, Google/Microsoft sign-in, SSO, 2FA — is listed
 * as **not implemented** rather than drawn as a switch: there is no provider, no
 * second factor and no SAML/OIDC client in this build, so a toggle would write
 * nothing (`docs/context/users.md`).
 */
export function SecurityTab({
  policy,
  draft,
  authStatus,
  busy,
  onChange,
  onSave,
  onDiscard,
}: {
  policy: SecurityPolicy;
  draft: SecurityPolicy;
  authStatus: AuthStatus | null;
  busy: boolean;
  onChange: (patch: Partial<SecurityPolicy>) => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const changes = securityDraftChanges(policy, draft);

  return (
    <div className="grid gap-3.5 xl:grid-cols-2">
      <section className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
        <h2 className="text-sm font-semibold">Sign-in</h2>
        <p className="mb-3 text-xs text-[var(--text-2)]">How people prove who they are.</p>

        <div className="mb-2 flex items-center gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2">
          <div className="flex-1">
            <b className="text-[13px]">Email &amp; password</b>
            <div className="text-xs text-[var(--text-2)]">Local accounts stored on this machine</div>
          </div>
          <span
            className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
              authStatus?.enabled
                ? 'bg-[rgba(16,185,129,0.12)] text-[var(--green)]'
                : 'bg-[var(--bg-3)] text-[var(--text-2)]'
            }`}
          >
            {authStatus?.enabled ? 'enforced' : 'off until the first account'}
          </span>
        </div>

        <p className="text-xs text-[var(--text-2)]">
          Registration is {authStatus?.registrationOpen ? 'open' : 'closed'} — once accounts exist, only an owner or
          admin can create another.
        </p>

        <ul className="mt-3 flex flex-col gap-1 text-xs text-[var(--text-3)]">
          <li>Magic link — not implemented (no mailer is wired to sign-in).</li>
          <li>Google / Microsoft sign-in — not implemented.</li>
          <li>SSO (SAML / OIDC) — not implemented.</li>
          <li>Two-factor sign-in — not implemented, so no 2FA column or check is shown.</li>
        </ul>

        <Field label="Allowed email domains" hint="Blank allows any domain. Public registration only.">
          <Input
            value={draft.allowedEmailDomains.join(', ')}
            placeholder="example.com, company.org"
            onChange={(event) =>
              onChange({
                allowedEmailDomains: event.target.value
                  .split(/[\s,;]+/)
                  .map((entry) => entry.trim().toLowerCase().replace(/^@+/, ''))
                  .filter(Boolean),
              })
            }
          />
        </Field>
      </section>

      <section className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
        <h2 className="text-sm font-semibold">Passwords &amp; sessions</h2>
        <p className="mb-3 text-xs text-[var(--text-2)]">Defaults that apply to everyone.</p>

        <div className="grid gap-3">
          <Field
            label="Minimum password length"
            hint={`Enforced on sign-up and on password change. The floor is ${SECURITY_OPTIONS.passwordMinLength.min}.`}
          >
            <Input
              type="number"
              min={SECURITY_OPTIONS.passwordMinLength.min}
              max={SECURITY_OPTIONS.passwordMinLength.max}
              value={draft.passwordMinLength}
              onChange={(event) => onChange({ passwordMinLength: Number(event.target.value) })}
            />
          </Field>

          <Field
            label="Require a mix of letters, numbers and symbols"
            hint="Off by default: every password an existing install uses was accepted without it."
          >
            <Switch
              label="Require a password mix"
              checked={draft.passwordRequireMix}
              onChange={(checked) => onChange({ passwordRequireMix: checked })}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Session length" hint="Applies to new sign-ins.">
              <Select
                value={String(draft.sessionTtlDays)}
                onChange={(event) => onChange({ sessionTtlDays: Number(event.target.value) })}
              >
                {SECURITY_OPTIONS.sessionTtlDays.map((days) => (
                  <option key={days} value={days}>
                    {days === 1 ? '1 day' : `${days} days`}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Invitations expire after" hint="Stamped on each new invitation.">
              <Select
                value={String(draft.inviteExpiryDays)}
                onChange={(event) => onChange({ inviteExpiryDays: Number(event.target.value) })}
              >
                {SECURITY_OPTIONS.inviteExpiryDays.map((days) => (
                  <option key={days} value={days}>
                    {days === 1 ? '24 hours' : `${days} days`}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Lock after failed attempts"
              hint="0 disables lock-out. Off by default: a local studio can lock its own owner out."
            >
              <Input
                type="number"
                min={0}
                max={SECURITY_OPTIONS.maxLockoutAttempts}
                value={draft.lockoutAttempts}
                onChange={(event) => onChange({ lockoutAttempts: Number(event.target.value) })}
              />
            </Field>
            <Field label="Lock-out window (minutes)">
              <Input
                type="number"
                min={1}
                max={1440}
                disabled={draft.lockoutAttempts === 0}
                value={draft.lockoutMinutes}
                onChange={(event) => onChange({ lockoutMinutes: Number(event.target.value) })}
              />
            </Field>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 xl:col-span-2">
        <span className="text-xs text-[var(--text-2)]">
          {changes.length === 0 ? 'No unsaved changes.' : changes.join('; ')}
        </span>
        <span className="flex-1" />
        <Button variant="outline" disabled={busy || changes.length === 0} onClick={onDiscard}>
          Discard
        </Button>
        <Button disabled={busy || changes.length === 0} onClick={onSave}>
          Save security settings
        </Button>
      </div>
    </div>
  );
}
