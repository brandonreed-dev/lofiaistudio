import { useMemo } from 'react';
import { useStoragePaths } from '@/lib/queries/settings';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useSystemResources } from '@/lib/queries/system';
import { settingsDiagnostics } from '../settingsHelpers';
import type { SettingsDraft } from '../types';

/**
 * The diagnostics dialog's data.
 *
 * It reads **three queries the panel already reads** — the runtime list, the host sample and
 * the resolved storage paths — so opening Diagnostics costs no new endpoint, and *Re-run*
 * refetches the same three rather than probing anything new.
 *
 * The endpoint and directory checks read the **draft**, so what the dialog reports is what is
 * about to be saved rather than what is currently stored. The dialog says so.
 */
export function useSettingsDiagnostics(draft: SettingsDraft) {
  const runtimes = useRuntimes();
  const resources = useSystemResources();
  const storagePaths = useStoragePaths();

  const rows = useMemo(
    () => settingsDiagnostics({ runtimes: runtimes.data, resources: resources.data }, draft, storagePaths.data),
    [draft, resources.data, runtimes.data, storagePaths.data],
  );

  const busy = runtimes.isFetching || resources.isFetching || storagePaths.isFetching;

  const rerun = () => {
    void Promise.all([runtimes.refetch(), resources.refetch(), storagePaths.refetch()]);
  };

  return { rows, busy, rerun };
}
