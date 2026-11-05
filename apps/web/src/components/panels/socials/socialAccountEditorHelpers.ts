import type { SocialAccount, SocialPlatform, SocialCredentialField } from '@lofiaistudio/shared';
import { socialCredentialFields, socialPlatformDef } from '@lofiaistudio/shared';

/**
 * The connect form's pure rules.
 *
 * Extracted for the reason `integrationEditorHelpers` exists: a payload built inside JSX
 * is a payload nobody can test, and the checks below are the ones the server will repeat —
 * so they must agree with it, in one place, with a test.
 */

/** The draft the lightbox edits. Every field a platform might ask for, all optional. */
export type SocialAccountDraft = Partial<Record<SocialCredentialField, string>> & {
  name?: string;
  instanceUrl?: string;
};

/** An empty draft for a platform: every field it asks for starts blank. */
export function emptyDraft(platform: SocialPlatform): SocialAccountDraft {
  const draft: SocialAccountDraft = {};
  for (const spec of socialCredentialFields(platform)) draft[spec.field] = '';
  return draft;
}

/**
 * The draft an **existing** account opens with.
 *
 * The identifiers a platform asked for when connecting are already stored (`handle`, `clientId`), so
 * they are prefilled. Without that, `draftProblem` reports a blank required field — which left Save
 * disabled on every stored Bluesky account — and Test cannot re-prove a replacement secret, because
 * the server needs the handle alongside it.
 *
 * **Secrets are never prefilled.** The read hands back a mask, and the field's placeholder says what
 * a blank one does ("leave blank to keep the stored one").
 */
export function draftFromAccount(account: SocialAccount): SocialAccountDraft {
  const draft: SocialAccountDraft = { name: account.name };
  for (const spec of socialCredentialFields(account.platform)) {
    if (spec.secret) continue;
    const stored = storedCredential(account, spec.field);
    if (stored) draft[spec.field] = stored;
  }
  return draft;
}

/**
 * A non-secret credential field as the account stores it.
 *
 * A total `switch` rather than an index cast: the union also holds the secrets (`appSecret`,
 * `clientSecret`, `tokenSecret`) and the transient credentials (`username`, `password` — used once
 * to obtain a token, never stored), and this is the one place that says which is which.
 */
function storedCredential(account: SocialAccount, field: SocialCredentialField): string | undefined {
  switch (field) {
    case 'handle':
      return account.handle;
    case 'clientId':
      return account.clientId;
    case 'instanceUrl':
      return account.instanceUrl;
    default:
      return undefined;
  }
}

/**
 * The first reason this draft cannot be submitted, or `undefined`.
 *
 * Empty means "run the check against the platform", not "valid": a credential's *shape*
 * cannot be judged here, which is exactly why Test connection exists. This only reports a
 * field the form knows is required and the user left blank, so the Save button can explain
 * itself instead of failing a round trip.
 *
 * **Editing an account satisfies a required secret with the stored one.** A blank secret field
 * means "keep the stored credential" (`secretForWire`), so demanding one here would contradict the
 * field's own placeholder and leave Save disabled on every connected account — nothing could be
 * renamed, and no replacement password could be saved. A connected account always holds the
 * secret it was connected with, which is what `account` says.
 */
export function draftProblem(
  platform: SocialPlatform,
  draft: SocialAccountDraft,
  account?: SocialAccount,
): string | undefined {
  const def = socialPlatformDef(platform);
  if (!def) return 'Choose a platform first.';
  if (!def.implemented) return def.blocker ?? 'This platform is not implemented in this build.';

  for (const spec of def.credentials) {
    if (!spec.required) continue;
    // A stored secret is not a missing field: blank means unchanged, so the mask on file stands in.
    if (account && spec.secret) continue;
    const value = (draft[spec.field] ?? '').trim();
    if (!value) return `Enter the ${spec.label.toLowerCase()}.`;
  }
  return undefined;
}

/**
 * The value to send for a secret field.
 *
 * **Blank means "leave the stored one alone"** — the rule that makes a form which always
 * submits every field safe. A mask echoed back from a read is blank as far as the wire is
 * concerned, for the same reason.
 */
export function secretForWire(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? '';
  if (!trimmed || trimmed.includes('•••')) return undefined;
  return trimmed;
}

/**
 * The payload a draft submits.
 *
 * Only the platform's own fields travel, so an account cannot be written with a credential
 * its platform never asks for. `name` is optional: the server falls back to the verified
 * identity, which is the better label anyway.
 */
export function draftPayload(platform: SocialPlatform, draft: SocialAccountDraft): Record<string, unknown> {
  const payload: Record<string, unknown> = { platform };
  const name = draft.name?.trim();
  if (name) payload.name = name;

  for (const spec of socialCredentialFields(platform)) {
    const value = (draft[spec.field] ?? '').trim();
    if (!value) continue;
    // Each field travels under the name the platform's spec declares, which is the name the server
    // reads — the form and the service cannot disagree about a credential's key.
    payload[spec.field] = value;
  }

  const instance = draft.instanceUrl?.trim();
  if (instance) payload.instanceUrl = instance;
  return payload;
}

/**
 * The secret placeholder shown when editing an existing account.
 *
 * It says what a blank field *does*, because "leave blank to keep" that the user cannot see
 * is the same as no explanation at all.
 */
export function secretPlaceholder(account: SocialAccount | undefined): string {
  return account ? 'Leave blank to keep the stored one' : '';
}
