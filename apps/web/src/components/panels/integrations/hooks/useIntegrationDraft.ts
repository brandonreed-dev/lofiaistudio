import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createEntity, updateEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { api, ApiError } from '@/lib/api';
import { calendarKeys } from '@/lib/queries/calendar';
import { channelKeys } from '@/lib/queries/channels';
import { inboxKeys } from '@/lib/queries/inbox';
import { updateChannel, type ChannelInput } from '@/lib/services/channelsService';
import {
  EMPTY_DRAFT,
  integrationDirty,
  integrationDraft,
  integrationPatch,
  integrationProblem,
  integrationRecordKey,
} from '../integrationEditorHelpers';
import { cloudProviderKeys, craftKeys } from './useIntegrationSources';
import type { AccountDraft, IntegrationDraft, IntegrationSourceRecord } from '../types';

/**
 * The lightbox's one writable state.
 *
 * The form lives in a draft (not a `FormData`) because the live dirty marker, the
 * footer's problem message and `Ctrl+S` all need it in hand — the same reason
 * `useAgentEditorDraft` exists. The conversions to a payload are pure
 * (`integrationEditorHelpers`), so the *payload* is unit-tested rather than implied
 * by the markup.
 *
 * The record may be **synthetic** for a row that does not exist yet: the picker
 * hands over `{ kind: 'cloud', provider: { id, name, supportedModalities } }` for a
 * provider with no stored key, and `{ kind: 'third-party', integration: { id: '' } }`
 * for a brand-new integration. That is what lets one hook serve both create and
 * update without a second code path.
 */
export function useIntegrationDraft(record: IntegrationSourceRecord | undefined) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<IntegrationDraft>(() => (record ? integrationDraft(record) : EMPTY_DRAFT));
  const [saving, setSaving] = useState(false);
  /** The record signature the draft was seeded from, and whether the user has typed. */
  const seeded = useRef<string | null>(null);
  const touched = useRef(false);

  /**
   * Adopt the server's values — but never at the cost of an edit.
   *
   * A record is a fresh object on every refetch, and the catalogue's cloud rows exist
   * *before* their stored configs arrive (so the first seed is the keyless placeholder).
   * Re-seeding on every object identity would clobber the form; never re-seeding would
   * leave the form showing a placeholder after the data landed. So: re-seed when the
   * record's *content* changes, and only while the user has not typed.
   */
  useEffect(() => {
    if (!record) return;
    const signature = `${integrationRecordKey(record)}:${JSON.stringify(record)}`;
    if (signature === seeded.current) return;
    seeded.current = signature;
    if (touched.current) return;
    setDraft(integrationDraft(record));
  }, [record]);

  const patch = useCallback((partial: Partial<IntegrationDraft>) => {
    touched.current = true;
    setDraft((current) => ({ ...current, ...partial }));
  }, []);

  const patchAccount = useCallback((partial: Partial<AccountDraft>) => {
    touched.current = true;
    setDraft((current) => ({ ...current, account: { ...current.account, ...partial } }));
  }, []);

  const dirty = record ? integrationDirty(record, draft) : false;
  const problem = record ? integrationProblem(record, draft) : 'Nothing to edit.';

  const save = useCallback(async (): Promise<boolean> => {
    if (!record) return false;
    const issue = integrationProblem(record, draft);
    if (issue) {
      pushToast(issue);
      return false;
    }
    const payload = integrationPatch(record, draft);
    setSaving(true);
    try {
      switch (record.kind) {
        case 'cloud': {
          await api(`/api/cloud-providers/${record.provider.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          void queryClient.invalidateQueries({ queryKey: cloudProviderKeys.all });
          break;
        }
        case 'account': {
          await api(`/api/inbox/accounts/${record.account.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          void queryClient.invalidateQueries({ queryKey: inboxKeys.accounts });
          void queryClient.invalidateQueries({ queryKey: calendarKeys.sources });
          break;
        }
        case 'channel': {
          await updateChannel(record.channel.id, payload as ChannelInput);
          void queryClient.invalidateQueries({ queryKey: channelKeys.list });
          break;
        }
        case 'third-party': {
          if (record.integration.id) {
            await updateEntity('integrations', record.integration.id, payload);
          } else {
            await createEntity('integrations', payload);
          }
          break;
        }
        case 'craft': {
          // The route validates the same config this form did, and closes the session the old one
          // was running — so a save is never a half-applied argv.
          await api(`/api/craft/apps/${encodeURIComponent(record.app.id)}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          void queryClient.invalidateQueries({ queryKey: craftKeys.apps });
          break;
        }
        // Inspectors: there is nothing to write, and the footer says so.
        case 'runtime':
        case 'calendar':
          return false;
      }
      pushToast(record.kind === 'third-party' && !record.integration.id ? 'Integration created' : 'Saved changes');
      return true;
    } catch (error) {
      pushToast(error instanceof ApiError ? error.message : 'Could not save this integration');
      return false;
    } finally {
      setSaving(false);
    }
  }, [draft, pushToast, queryClient, record]);

  return { draft, patch, patchAccount, dirty, problem, saving, save };
}
