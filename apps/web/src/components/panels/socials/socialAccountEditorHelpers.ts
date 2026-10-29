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
 * The first reason this draft cannot be submitted, or `undefined`.
 *
 * Empty means "run the check against the platform", not "valid": a credential's *shape*
 * cannot be judged here, which is exactly why Test connection exists. This only reports a
 * field the form knows is required and the user left blank, so the Save button can explain
 * itself instead of failing a round trip.
 */
export function draftProblem(platform: SocialPlatform, draft: SocialAccountDraft): string | undefined {
  const def = socialPlatformDef(platform);
  if (!def) return 'Choose a platform first.';
  if (!def.implemented) return def.blocker ?? 'This platform is not implemented in this build.';

  for (const spec of def.credentials) {
    if (!spec.required) continue;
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
    // `appSecret` and `password` both carry a secret; the server decides which it stores.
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
