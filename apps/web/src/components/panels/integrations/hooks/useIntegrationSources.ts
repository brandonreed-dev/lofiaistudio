import { useCallback, useMemo } from 'react';
import { useCollection } from '@/lib/queries/collections';
import { useCalendarSources } from '@/lib/queries/calendar';
import { useChannels } from '@/lib/queries/channels';
import { useEmailAccounts } from '@/lib/queries/inbox';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useSocialAccounts } from '@/lib/queries/social';
import { api } from '@/lib/api';
import { useQuery } from '@tanstack/react-query';
import type {
  CalendarSyncState,
  ChannelWithStatus,
  CloudProviderConfig,
  EmailAccountConfig,
  Integration,
  RuntimeStatus,
  SocialAccount,
} from '@lofiaistudio/shared';
import {
  applyValidationResults,
  buildIntegrationDirectory,
  type CloudValidation,
  type IntegrationDirectory,
  type IntegrationSourcesInput,
} from '../integrationHelpers';

/**
 * The Integrations panel's one read surface.
 *
 * Seven sources, seven queries — each is the query its own panel already uses, so
 * opening Integrations costs no new endpoint and React Query dedupes whatever is
 * already cached. A source that fails contributes nothing rather than blanking the
 * page: the panel is a directory, and one unreachable source is not a reason to
 * hide the other six.
 */

export const cloudProviderKeys = {
  all: ['cloud-providers'] as const,
};

/** Stored cloud provider configs, keys masked by the server. */
export function useCloudProviders() {
  return useQuery({
    queryKey: cloudProviderKeys.all,
    queryFn: () => api<CloudProviderConfig[]>('/api/cloud-providers'),
  });
}

/** Stable empties, so a source that has not loaded yet does not churn the memo. */
const NO_CLOUD: CloudProviderConfig[] = [];
const NO_RUNTIMES: RuntimeStatus[] = [];
const NO_ACCOUNTS: EmailAccountConfig[] = [];
const NO_CALENDAR: CalendarSyncState[] = [];
const NO_CHANNELS: ChannelWithStatus[] = [];
const NO_SOCIAL: SocialAccount[] = [];
const NO_INTEGRATIONS: Integration[] = [];

export function useIntegrationSources(validations: Record<string, CloudValidation> = {}): {
  directory: IntegrationDirectory;
  loading: boolean;
  /** Re-read every source — what the empty state's Retry does. */
  refetch: () => Promise<void>;
} {
  const cloud = useCloudProviders();
  const runtimes = useRuntimes();
  const accounts = useEmailAccounts();
  const calendar = useCalendarSources();
  const channels = useChannels({ poll: false });
  const social = useSocialAccounts();
  const integrations = useCollection('integrations');

  const inputs: IntegrationSourcesInput = {
    cloudProviders: cloud.data ?? NO_CLOUD,
    runtimes: runtimes.data ?? NO_RUNTIMES,
    accounts: accounts.data ?? NO_ACCOUNTS,
    calendarSync: calendar.data ?? NO_CALENDAR,
    channels: channels.data ?? NO_CHANNELS,
    socialAccounts: social.data ?? NO_SOCIAL,
    integrations: integrations.data ?? NO_INTEGRATIONS,
  };

  // Destructured so the memo depends on the seven arrays rather than on a fresh
  // object every render (the rule the Agents and Models panels follow).
  const { cloudProviders, calendarSync, integrations: integrationRows } = inputs;
  const runtimeList = inputs.runtimes;
  const accountList = inputs.accounts;
  const channelList = inputs.channels;
  const socialList = inputs.socialAccounts;

  const directory = useMemo(() => {
    const built = buildIntegrationDirectory({
      cloudProviders,
      runtimes: runtimeList,
      accounts: accountList,
      calendarSync,
      channels: channelList,
      socialAccounts: socialList,
      integrations: integrationRows,
    });
    return { rows: applyValidationResults(built.rows, validations), records: built.records };
  }, [accountList, calendarSync, channelList, cloudProviders, integrationRows, runtimeList, socialList, validations]);

  const loading =
    cloud.isLoading ||
    runtimes.isLoading ||
    accounts.isLoading ||
    calendar.isLoading ||
    channels.isLoading ||
    social.isLoading ||
    integrations.isLoading;

  const refetch = useCallback(async () => {
    await Promise.all([
      cloud.refetch(),
      runtimes.refetch(),
      accounts.refetch(),
      calendar.refetch(),
      channels.refetch(),
      social.refetch(),
      integrations.refetch(),
    ]);
  }, [accounts, calendar, channels, cloud, integrations, runtimes, social]);

  return { directory, loading, refetch };
}
