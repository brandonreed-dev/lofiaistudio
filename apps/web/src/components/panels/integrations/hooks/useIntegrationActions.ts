import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { deleteEntity, refreshCollections, updateEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { api, ApiError } from '@/lib/api';
import { syncCalendar } from '@/lib/queries/calendar';
import { channelKeys } from '@/lib/queries/channels';
import { inboxKeys } from '@/lib/queries/inbox';
import { runtimeKeys } from '@/lib/queries/runtimes';
import { deleteChannel, discoverChannel, testChannel, updateChannel } from '@/lib/services/channelsService';
import { socialKeys, updateSocialAccount } from '@/lib/queries/social';
import { cloudProviderKeys, craftKeys } from './useIntegrationSources';
import type { CloudValidation } from '../integrationHelpers';
import type { CraftAppState } from '@lofiaistudio/shared';
import type { IntegrationActionResult, IntegrationRow } from '../types';

/**
 * The row-level actions, in one place.
 *
 * Cards, list rows and the ⋯ menu all call this, so the endpoint, the toast and the
 * failure message for "validate a key" exist once. The lightbox's *form* writes live
 * in `useIntegrationDraft` — this hook deliberately knows nothing about drafts.
 *
 * Every action here is one the source can actually perform:
 *
 * | action | endpoint |
 * | --- | --- |
 * | validate | `POST /api/cloud-providers/:id/validate` |
 * | reconnect | `POST /api/runtimes/connect` (re-probes; it does not launch anything) |
 * | sync (account) | `POST /api/inbox/accounts/:id/sync` |
 * | sync (calendar) | `POST /api/calendarEvents/sync/:accountId` |
 * | sync (social) | `POST /api/social/accounts/:id/sync` — answers **502** with the reason when the pass failed |
 * | test / discover | `POST /api/channels/:id/{test,discover}` |
 * | toggle | `PUT /api/channels/:id` · `PUT /api/integrations/:id` · `PUT /api/cloud-providers/:id` · `PUT /api/social/accounts/:id` |
 * | remove | `DELETE /api/channels/:id` · `/api/integrations/:id` · `/api/cloud-providers/:id` |
 */
export function useIntegrationActions() {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  /** The last validation result per cloud row — what turns "Key stored" into "valid"/"rejected". */
  const [validations, setValidations] = useState<Record<string, CloudValidation>>({});
  const [results, setResults] = useState<Record<string, IntegrationActionResult>>({});

  const record = useCallback((rowId: string, result: IntegrationActionResult) => {
    setResults((previous) => ({ ...previous, [rowId]: result }));
  }, []);

  const report = useCallback(
    (row: IntegrationRow, result: IntegrationActionResult) => {
      record(row.id, result);
      pushToast(result.message);
    },
    [pushToast, record],
  );

  const fail = useCallback(
    (row: IntegrationRow, error: unknown, verb: string) => {
      const message = error instanceof ApiError ? error.message : `${verb} failed`;
      report(row, { ok: false, message: `${row.name}: ${message}` });
    },
    [report],
  );

  /** Run an action, timing it in the browser — the only latency figure this panel can honestly show. */
  const timed = useCallback(async <T>(work: () => Promise<T>): Promise<{ value: T; latencyMs: number }> => {
    const started = Date.now();
    const value = await work();
    return { value, latencyMs: Date.now() - started };
  }, []);

  const validate = useCallback(
    async (row: IntegrationRow) => {
      setBusyId(row.id);
      try {
        const { value, latencyMs } = await timed(() =>
          api<{ valid: boolean }>(`/api/cloud-providers/${row.sourceId}/validate`, { method: 'POST' }),
        );
        setValidations((previous) => ({ ...previous, [row.id]: { valid: value.valid, latencyMs } }));
        report(row, {
          ok: value.valid,
          latencyMs,
          message: value.valid
            ? `${row.name} accepted the key (${latencyMs} ms)`
            : `${row.name} refused the key — check it`,
        });
        void queryClient.invalidateQueries({ queryKey: cloudProviderKeys.all });
      } catch (error) {
        setValidations((previous) => ({ ...previous, [row.id]: { valid: false } }));
        fail(row, error, 'Validation');
      } finally {
        setBusyId(null);
      }
    },
    [fail, queryClient, report, timed],
  );

  const reconnect = useCallback(
    async (row: IntegrationRow) => {
      setBusyId(row.id);
      try {
        const { latencyMs } = await timed(() => api<unknown[]>('/api/runtimes/connect', { method: 'POST' }));
        void queryClient.invalidateQueries({ queryKey: runtimeKeys.all });
        report(row, { ok: true, latencyMs, message: `Re-probed the runtimes (${latencyMs} ms)` });
      } catch (error) {
        fail(row, error, 'Reconnect');
      } finally {
        setBusyId(null);
      }
    },
    [fail, queryClient, report, timed],
  );

  const sync = useCallback(
    async (row: IntegrationRow) => {
      setBusyId(row.id);
      try {
        const { value, latencyMs } = await timed(async () => {
          if (row.kind === 'calendar') return syncCalendar(row.sourceId);
          // The social route answers 502 with the reason when the pass failed, so a refusal lands in
          // the `catch` below and the row shows the platform's own words.
          if (row.kind === 'social')
            return api<{ newInbound: number; error?: string }>(`/api/social/accounts/${row.sourceId}/sync`, {
              method: 'POST',
            });
          return api(`/api/inbox/accounts/${row.sourceId}/sync`, { method: 'POST' });
        });
        if (row.kind === 'account') void queryClient.invalidateQueries({ queryKey: inboxKeys.accounts });
        if (row.kind === 'social') {
          // A pass records an audience snapshot and reads engagement, so three reads move at once —
          // and the figures are built from exactly those, so they move too.
          void queryClient.invalidateQueries({ queryKey: socialKeys.accounts });
          void queryClient.invalidateQueries({ queryKey: socialKeys.inbound });
          void queryClient.invalidateQueries({ queryKey: socialKeys.summary });
          void queryClient.invalidateQueries({ queryKey: socialKeys.analytics });
        }
        const arrived =
          row.kind === 'social' && value && typeof value === 'object' && 'newInbound' in value
            ? ` — ${value.newInbound} new item${value.newInbound === 1 ? '' : 's'}`
            : '';
        report(row, { ok: true, latencyMs, message: `Synced ${row.name}${arrived} (${latencyMs} ms)` });
      } catch (error) {
        fail(row, error, 'Sync');
      } finally {
        setBusyId(null);
      }
    },
    [fail, queryClient, report, timed],
  );

  const test = useCallback(
    async (row: IntegrationRow, options: { discover?: boolean } = {}) => {
      setBusyId(row.id);
      try {
        const { value, latencyMs } = await timed(() =>
          options.discover ? discoverChannel(row.sourceId) : testChannel(row.sourceId),
        );
        void queryClient.invalidateQueries({ queryKey: channelKeys.list });
        report(row, {
          ok: value.success,
          latencyMs,
          message: value.success
            ? `${row.name}: ${value.identity ?? 'the relay answered'} (${latencyMs} ms)`
            : `${row.name}: ${value.error ?? 'the relay did not answer'}`,
        });
      } catch (error) {
        fail(row, error, options.discover ? 'Discover' : 'Test');
      } finally {
        setBusyId(null);
      }
    },
    [fail, queryClient, report, timed],
  );

  /**
   * Open a Craft session: `initialize` + `tools/list`, which is what makes the row's tool count real.
   *
   * A refusal is the app's own sentence (a 409 from the route), so a row that cannot start says
   * "PhotoCraft is not installed on this machine" rather than "connect failed".
   */
  const connect = useCallback(
    async (row: IntegrationRow) => {
      if (row.kind !== 'craft') return;
      setBusyId(row.id);
      try {
        const { value, latencyMs } = await timed(() =>
          api<CraftAppState>(`/api/craft/apps/${encodeURIComponent(row.sourceId)}/connect`, { method: 'POST' }),
        );
        void queryClient.invalidateQueries({ queryKey: craftKeys.apps });
        report(row, {
          ok: true,
          latencyMs,
          message: `${row.name}: connected — ${value.session.toolCount} tools (${latencyMs} ms)`,
        });
      } catch (error) {
        fail(row, error, 'Connect');
        // The state the refusal produced is real, so the row must re-read it.
        void queryClient.invalidateQueries({ queryKey: craftKeys.apps });
      } finally {
        setBusyId(null);
      }
    },
    [fail, queryClient, report, timed],
  );

  const disconnect = useCallback(
    async (row: IntegrationRow) => {
      if (row.kind !== 'craft') return;
      setBusyId(row.id);
      try {
        await api(`/api/craft/apps/${encodeURIComponent(row.sourceId)}/disconnect`, { method: 'POST' });
        void queryClient.invalidateQueries({ queryKey: craftKeys.apps });
        report(row, { ok: true, message: `${row.name} disconnected` });
      } catch (error) {
        fail(row, error, 'Disconnect');
      } finally {
        setBusyId(null);
      }
    },
    [fail, queryClient, report],
  );

  /** The switch, where a stored flag exists: channel `enabled`, integration `status`, cloud `enabled`. */
  const toggle = useCallback(
    async (row: IntegrationRow, checked: boolean) => {
      setBusyId(row.id);
      try {
        if (row.kind === 'channel') {
          await updateChannel(row.sourceId, { enabled: checked });
          void queryClient.invalidateQueries({ queryKey: channelKeys.list });
        } else if (row.kind === 'third-party') {
          await updateEntity('integrations', row.sourceId, { status: checked ? 'connected' : 'disconnected' });
        } else if (row.kind === 'cloud') {
          // A real off switch: `createCloudAdapters` leaves a disabled provider out of the
          // registry, so its key stops being used rather than being hidden.
          await api(`/api/cloud-providers/${encodeURIComponent(row.sourceId)}`, {
            method: 'PUT',
            body: JSON.stringify({ enabled: checked }),
          });
          void queryClient.invalidateQueries({ queryKey: cloudProviderKeys.all });
        } else if (row.kind === 'social') {
          // `enabled` is a stored flag the sync pass reads (`dueAccounts` skips a paused account),
          // so this is a real switch rather than a hidden row.
          await updateSocialAccount(row.sourceId, { enabled: checked });
        } else if (row.kind === 'craft') {
          // The app's own switch, which is what `agentApps()` and the registry both read: off means
          // no chat can call it, even with a session still open.
          await api(`/api/craft/apps/${encodeURIComponent(row.sourceId)}`, {
            method: 'PUT',
            body: JSON.stringify({ enabled: checked }),
          });
          void queryClient.invalidateQueries({ queryKey: craftKeys.apps });
        } else {
          return;
        }
        report(row, { ok: true, message: `${row.name} ${checked ? 'enabled' : 'disabled'}` });
      } catch (error) {
        fail(row, error, 'Update');
      } finally {
        setBusyId(null);
      }
    },
    [fail, queryClient, report],
  );

  /** Removal, offered only for the three kinds whose lifecycle this panel owns. */
  const remove = useCallback(
    async (row: IntegrationRow) => {
      setBusyId(row.id);
      try {
        if (row.kind === 'cloud') {
          await api(`/api/cloud-providers/${row.sourceId}`, { method: 'DELETE' });
          void queryClient.invalidateQueries({ queryKey: cloudProviderKeys.all });
        } else if (row.kind === 'channel') {
          await deleteChannel(row.sourceId);
          void queryClient.invalidateQueries({ queryKey: channelKeys.list });
        } else if (row.kind === 'third-party') {
          await deleteEntity('integrations', row.sourceId);
        } else {
          return;
        }
        setResults((previous) => {
          const next = { ...previous };
          delete next[row.id];
          return next;
        });
        refreshCollections();
        pushToast(row.kind === 'cloud' ? `Removed the ${row.name} key` : `Removed ${row.name}`);
      } catch (error) {
        fail(row, error, 'Removal');
      } finally {
        setBusyId(null);
      }
    },
    [fail, pushToast, queryClient],
  );

  return { validate, reconnect, sync, test, toggle, remove, connect, disconnect, validations, results, busyId };
}
