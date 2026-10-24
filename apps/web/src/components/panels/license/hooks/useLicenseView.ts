import { useMemo } from 'react';
import { useLicenseFacts } from '@/lib/queries/license';
import { licenseFactsWithFallback } from '../licenseHelpers';
import type { LicenseView } from '../types';

/**
 * The panel's one read.
 *
 * The query is the server's answer; this hook turns it into the shape the panel renders —
 * always-populated facts plus whether they were actually reported. The fallback is applied
 * **once**, here, so no part has to decide what to show when the read failed (`spdx` and the
 * repository are facts about the project; the version, holder and text are not).
 */
export function useLicenseView(): LicenseView {
  const query = useLicenseFacts();
  const facts = useMemo(() => licenseFactsWithFallback(query.data), [query.data]);

  return {
    facts,
    reported: query.data !== undefined,
    loading: query.isLoading,
  };
}
