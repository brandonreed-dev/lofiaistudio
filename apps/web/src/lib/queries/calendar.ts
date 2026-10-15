import { useQuery } from '@tanstack/react-query';
import type { CalendarSyncState } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';

/**
 * Calendar-sync state: server state, so it lives in the query cache.
 *
 * The rail reads it to decide whether an account's calendar is connected (and why
 * not, when it is not); the sync actions invalidate it along with the events.
 */

export const calendarKeys = {
  sources: ['calendar-sources'] as const,
};

/** Per-account calendar-sync state. */
export function useCalendarSources() {
  return useQuery({
    queryKey: calendarKeys.sources,
    queryFn: () => api<CalendarSyncState[]>('/api/calendarEvents/sources'),
  });
}

/** Refresh the caches a sync pass can change. */
async function refreshAfterSync(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: calendarKeys.sources });
  await queryClient.invalidateQueries({ queryKey: ['collection'] });
}

/** Sync every account that has a calendar. */
export async function syncCalendars(): Promise<CalendarSyncState[]> {
  const states = await api<CalendarSyncState[]>('/api/calendarEvents/sync', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  await refreshAfterSync();
  return states;
}

/** Sync one account's calendar. */
export async function syncCalendar(accountId: string): Promise<CalendarSyncState> {
  const state = await api<CalendarSyncState>(`/api/calendarEvents/sync/${accountId}`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  await refreshAfterSync();
  return state;
}
