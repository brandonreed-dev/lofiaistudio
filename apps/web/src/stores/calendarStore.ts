import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from './shared';
import type { CalendarView, EventDraft } from '@/components/panels/calendar/types';

/**
 * The Calendar panel's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the view (the
 * header sets it, the grid/month/agenda read it), the focused date (the header,
 * the mini month and every view read and write it), which calendars are ticked
 * (the rail sets them, every view filters by them), the selected event (the grid
 * highlights it and the detail panel shows it) and the event modal (opened from
 * the header, the rail, the grid and the detail panel — one store action beats
 * threading a callback through four parts).
 *
 * The view, the focused date, the visible calendars and the dismissed inbox
 * suggestions are persisted, so reopening the panel returns where you left it.
 *
 * Server state (the events themselves) is *not* here — that is react-query's
 * (`lib/queries/collections.ts`).
 */
interface CalendarModalState {
  open: boolean;
  draft: EventDraft | null;
}

interface PersistedView {
  view: CalendarView;
  cursor: string;
  visibleCalendarIds: string[];
  dismissedSuggestionIds: string[];
}

interface CalendarState extends PersistedView {
  selectedEventId: string | null;
  modal: CalendarModalState;
  setView: (view: CalendarView) => void;
  setCursor: (cursor: string) => void;
  toggleCalendar: (id: string) => void;
  selectEvent: (id: string | null) => void;
  dismissSuggestion: (id: string) => void;
  openEventModal: (draft: EventDraft) => void;
  closeEventModal: () => void;
}

/** The two built-in calendars are on by default; account calendars are not synced. */
const DEFAULT_VISIBLE = ['local', 'agents'];

/** Today as a local `YYYY-MM-DD` key, matching `calendarHelpers.toDateKey`. */
function todayKey(): string {
  const now = new Date();
  const month = `0${now.getMonth() + 1}`.slice(-2);
  const day = `0${now.getDate()}`.slice(-2);
  return `${now.getFullYear()}-${month}-${day}`;
}

function readPersistedView(): PersistedView {
  const view = readJsonStorage<CalendarView>(STORAGE_KEYS.calendar.view, 'week');
  const cursor = readJsonStorage<string>(STORAGE_KEYS.calendar.cursor, todayKey());
  const visible = readJsonStorage<string[]>(STORAGE_KEYS.calendar.visible, DEFAULT_VISIBLE);
  const dismissed = readJsonStorage<string[]>(STORAGE_KEYS.calendar.dismissed, []);
  return {
    view: ['day', 'week', 'month', 'agenda'].includes(view) ? view : 'week',
    cursor: typeof cursor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cursor) ? cursor : todayKey(),
    visibleCalendarIds: Array.isArray(visible) ? visible : DEFAULT_VISIBLE,
    dismissedSuggestionIds: Array.isArray(dismissed) ? dismissed : [],
  };
}

const persisted = readPersistedView();

export const useCalendarStore = create<CalendarState>((set, get) => {
  const persist = (): void => {
    const state = get();
    writeJsonStorage(STORAGE_KEYS.calendar.view, state.view);
    writeJsonStorage(STORAGE_KEYS.calendar.cursor, state.cursor);
    writeJsonStorage(STORAGE_KEYS.calendar.visible, state.visibleCalendarIds);
    writeJsonStorage(STORAGE_KEYS.calendar.dismissed, state.dismissedSuggestionIds);
  };

  return {
    view: persisted.view,
    cursor: persisted.cursor,
    visibleCalendarIds: persisted.visibleCalendarIds,
    dismissedSuggestionIds: persisted.dismissedSuggestionIds,
    selectedEventId: null,
    modal: { open: false, draft: null },

    setView: (view) => {
      set({ view });
      persist();
    },

    setCursor: (cursor) => {
      set({ cursor });
      persist();
    },

    toggleCalendar: (id) => {
      const visibleCalendarIds = get().visibleCalendarIds.includes(id)
        ? get().visibleCalendarIds.filter((candidate) => candidate !== id)
        : [...get().visibleCalendarIds, id];
      set({ visibleCalendarIds });
      persist();
    },

    selectEvent: (selectedEventId) => set({ selectedEventId }),

    dismissSuggestion: (id) => {
      set((state) => ({
        dismissedSuggestionIds: state.dismissedSuggestionIds.includes(id)
          ? state.dismissedSuggestionIds
          : [...state.dismissedSuggestionIds, id],
      }));
      persist();
    },

    openEventModal: (draft) => set({ modal: { open: true, draft } }),

    closeEventModal: () => set({ modal: { open: false, draft: null } }),
  };
});
