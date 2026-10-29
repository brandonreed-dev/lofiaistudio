import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parseSocialsTab, socialsTabSearch } from '../socialsPanelHelpers';
import type { SocialsTab } from '../types';

/**
 * The panel's tab, read from and written to the URL.
 *
 * The URL is the source of truth for navigation in this app (`routes/routePaths.ts`), and the queue
 * is reachable from elsewhere — `/posts` redirects into it — so the tab has to be a real link rather
 * than store state. The Users console's `?tab=` contract is the precedent.
 *
 * `replace` is deliberate: switching tabs is not a navigation step worth a Back press.
 */
export function useSocialsTab(): [SocialsTab, (tab: SocialsTab) => void] {
  const [params, setParams] = useSearchParams();
  const tab = parseSocialsTab(params.get('tab'));

  const setTab = useCallback(
    (next: SocialsTab) => {
      const search = socialsTabSearch(next);
      setParams(new URLSearchParams(search.startsWith('?') ? search.slice(1) : search), { replace: true });
    },
    [setParams],
  );

  return [tab, setTab];
}
