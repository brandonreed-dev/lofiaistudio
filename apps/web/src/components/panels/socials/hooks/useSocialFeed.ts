import { useCallback, useState } from 'react';
import { setInboundRead, syncSocialAccounts } from '@/lib/queries/social';
import type { InboundRow } from '../types';

/**
 * The feed's writes: one sync, and one flag.
 *
 * `busy` is a single flag for the sync only — marking an item read is instant and per row, so gating
 * the whole feed on it would make the list flicker while a checkbox is being flipped. The failed
 * sentence is kept rather than thrown: a sync that fails is a state the tab shows, with the reason.
 */
export function useSocialFeed() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  /** A one-line result: how many accounts ran and how much was new. */
  const [outcome, setOutcome] = useState<string | undefined>(undefined);

  const sync = useCallback(async () => {
    setBusy(true);
    setError(undefined);
    try {
      const results = await syncSocialAccounts();
      const failed = results.filter((result) => !result.ok);
      const added = results.reduce((total, result) => total + result.newInbound, 0);

      if (results.length === 0) {
        setOutcome('Nothing to sync — no account is enabled.');
      } else if (failed.length === results.length) {
        // Every pass failed, so this is an error rather than a quiet outcome.
        setError(failed[0]?.error ?? 'The sync failed.');
        setOutcome(undefined);
      } else {
        setOutcome(
          `${added} new item${added === 1 ? '' : 's'} from ${results.length} account${results.length === 1 ? '' : 's'}` +
            (failed.length ? ` · ${failed.length} failed` : ''),
        );
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The sync failed.');
      setOutcome(undefined);
    } finally {
      setBusy(false);
    }
  }, []);

  const toggleRead = useCallback(async (row: InboundRow) => {
    try {
      await setInboundRead(row.item.id, !row.item.read);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not mark the item.');
    }
  }, []);

  return { busy, error, outcome, sync, toggleRead };
}
