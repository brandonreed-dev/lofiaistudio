import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppDialog } from '@/components/ui/dialog';
import { useCollection, createEntity, updateEntity, deleteEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useInboxStore } from '@/stores/inboxStore';
import { useCalendarStore } from '@/stores/calendarStore';
import { projectIdForCreate } from '@/stores/projectScopeStore';
import { ModelParamsDrawer } from '../shared/params/ModelParamsDrawer';
import { TextModelParams } from '../shared/params/TextModelParams';
import { useProjectScope } from '../shared/useProjectScope';
import { useCalendarSources, syncCalendars } from '@/lib/queries/calendar';
import { LOCAL_CALENDAR_ID, calendarSources } from './calendarCatalog';
import {
  calendarViews,
  defaultEventDraft,
  eventsForDay,
  findFreeSlot,
  formatMinutes,
  hasConflict,
  parseQuickAdd,
  suggestionsFromInbox,
  todayKey,
} from './calendarHelpers';
import { useCalendarHotkeys } from './hooks/useCalendarHotkeys';
import { AgendaList } from './parts/AgendaList';
import { CalendarHeader } from './parts/CalendarHeader';
import { CalendarRail } from './parts/CalendarRail';
import { EventDetailPanel } from './parts/EventDetailPanel';
import { EventModal } from './parts/EventModal';
import { MonthGrid } from './parts/MonthGrid';
import { WeekGrid, daysForView } from './parts/WeekGrid';
import type { CalendarEventView, EventDraft, InboxSuggestion } from './types';

/**
 * The Calendar panel root.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the header, the rail
 * and each view read the store themselves, and the derived event list is built
 * here once because four parts need the same list. What stays at the root is the
 * write side — create/update/delete, the free-slot move, the suggestion add — and
 * the view switch.
 *
 * Stored events come from the `calendarEvents` collection; the "Agents &
 * workflows" overlay is derived from the real scheduled tasks (read-only). No
 * email-account calendar carries events, because no calendar sync exists yet.
 *
 * **Both** collections are read through the project scope, because both carry attribution: an event is
 * stamped with the project it was created in, and so is a schedule. Filtering one and not the other
 * would show a team's scheduled agents on another project's calendar.
 */
export function CalendarPanel() {
  const navigate = useNavigate();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const dialog = useAppDialog();

  const { data: storedEvents = [] } = useCollection('calendarEvents');
  const { data: tasks = [] } = useCollection('taskSchedules');
  const { data: calendarStates = [] } = useCalendarSources();
  const { isVisible } = useProjectScope();

  const scopedEvents = useMemo(() => storedEvents.filter((event) => isVisible(event)), [storedEvents, isVisible]);
  const scopedTasks = useMemo(() => tasks.filter((task) => isVisible(task)), [tasks, isVisible]);

  const emailAccounts = useInboxStore((state) => state.emailAccounts);
  const messages = useInboxStore((state) => state.messages);
  const aiTags = useInboxStore((state) => state.aiTags);
  const aiSummaries = useInboxStore((state) => state.aiSummaries);
  const loadEmailAccounts = useInboxStore((state) => state.loadEmailAccounts);
  const loadMessages = useInboxStore((state) => state.loadMessages);
  const requestOpenMessage = useInboxStore((state) => state.requestOpenMessage);

  const view = useCalendarStore((state) => state.view);
  const cursor = useCalendarStore((state) => state.cursor);
  const visibleCalendarIds = useCalendarStore((state) => state.visibleCalendarIds);
  const selectedEventId = useCalendarStore((state) => state.selectedEventId);
  const dismissedSuggestionIds = useCalendarStore((state) => state.dismissedSuggestionIds);
  const modal = useCalendarStore((state) => state.modal);
  const setView = useCalendarStore((state) => state.setView);
  const setCursor = useCalendarStore((state) => state.setCursor);
  const selectEvent = useCalendarStore((state) => state.selectEvent);
  const dismissSuggestion = useCalendarStore((state) => state.dismissSuggestion);
  const openEventModal = useCalendarStore((state) => state.openEventModal);
  const closeEventModal = useCalendarStore((state) => state.closeEventModal);

  const quickAddRef = useRef<HTMLInputElement>(null);
  const [showParams, setShowParams] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [railOpen, setRailOpen] = useState(false);

  useEffect(() => {
    void loadEmailAccounts();
    void loadMessages();
  }, [loadEmailAccounts, loadMessages]);

  const sources = useMemo(() => calendarSources(emailAccounts, calendarStates), [emailAccounts, calendarStates]);

  /** Calendars an event may be written to. Account calendars are not synced yet. */
  const writableSources = useMemo(
    () => sources.filter((source) => source.kind === 'local' || (source.kind === 'account' && source.connected)),
    [sources],
  );

  const views = useMemo<CalendarEventView[]>(
    () => calendarViews(scopedEvents, scopedTasks),
    [scopedEvents, scopedTasks],
  );

  const suggestions = useMemo(
    () => suggestionsFromInbox(messages['all'] ?? [], aiSummaries, aiTags, dismissedSuggestionIds),
    [messages, aiSummaries, aiTags, dismissedSuggestionIds],
  );

  const eventsOn = useCallback(
    (dateKey: string) => eventsForDay(views, dateKey, visibleCalendarIds),
    [views, visibleCalendarIds],
  );

  const selectedEvent = useMemo(
    () => views.find((event) => event.id === selectedEventId) ?? null,
    [views, selectedEventId],
  );

  const selectedSource = selectedEvent ? sources.find((source) => source.id === selectedEvent.calendarId) : undefined;

  const selectedConflicts = useMemo(
    () => (selectedEvent ? hasConflict(selectedEvent, eventsOn(selectedEvent.date)) : false),
    [selectedEvent, eventsOn],
  );

  const openNewEvent = useCallback(() => openEventModal(defaultEventDraft(cursor)), [cursor, openEventModal]);

  const handleQuickAdd = useCallback(
    (text: string) => openEventModal(parseQuickAdd(text, new Date())),
    [openEventModal],
  );

  const handleCreateAt = useCallback(
    (dateKey: string, startMinutes: number) => openEventModal(defaultEventDraft(dateKey, startMinutes)),
    [openEventModal],
  );

  const handleEditSelected = useCallback(() => {
    if (!selectedEvent || selectedEvent.readOnly) return;
    openEventModal({
      id: selectedEvent.id,
      name: selectedEvent.name,
      date: selectedEvent.date,
      startMinutes: selectedEvent.startMinutes,
      endMinutes: selectedEvent.endMinutes,
      calendarId: selectedEvent.calendarId,
      ...(selectedEvent.notes !== undefined ? { notes: selectedEvent.notes } : {}),
      ...(selectedEvent.linkedMessageId !== undefined ? { linkedMessageId: selectedEvent.linkedMessageId } : {}),
      ...(selectedEvent.linkedMessageSubject !== undefined
        ? { linkedMessageSubject: selectedEvent.linkedMessageSubject }
        : {}),
    });
  }, [openEventModal, selectedEvent]);

  const saveEvent = useCallback(
    async (draft: EventDraft) => {
      const payload = {
        name: draft.name,
        date: draft.date,
        startMinutes: draft.startMinutes,
        endMinutes: draft.endMinutes,
        calendarId: draft.calendarId,
      };
      if (draft.id) await updateEntity('calendarEvents', draft.id, payload);
      // A new event belongs to the Studio-wide scope (All projects → Internal); an edit leaves the
      // attribution alone, because `PUT` merges and an edit is not a re-scope.
      else await createEntity('calendarEvents', { ...payload, projectId: projectIdForCreate() });
      closeEventModal();
    },
    [closeEventModal],
  );

  const handleDeleteSelected = useCallback(async () => {
    if (!selectedEvent || selectedEvent.readOnly) return;
    const confirmed = await dialog.confirm({
      title: 'Delete event',
      message: `Delete “${selectedEvent.name}”?`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    await deleteEntity('calendarEvents', selectedEvent.id);
    selectEvent(null);
  }, [dialog, selectEvent, selectedEvent]);

  const handleFindFreeSlot = useCallback(async () => {
    if (!selectedEvent || selectedEvent.readOnly) return;
    const duration = Math.max(15, selectedEvent.endMinutes - selectedEvent.startMinutes);
    const others = eventsOn(selectedEvent.date).filter((event) => event.id !== selectedEvent.id);
    const slot = findFreeSlot(others, duration);
    if (slot === null) {
      pushToast('No free slot that day');
      return;
    }
    await updateEntity('calendarEvents', selectedEvent.id, { startMinutes: slot, endMinutes: slot + duration });
    pushToast(`Moved to ${formatMinutes(slot)}`);
  }, [eventsOn, pushToast, selectedEvent]);

  const handleAddSuggestion = useCallback(
    async (suggestion: InboxSuggestion) => {
      // A suggestion lands on the focused day, or today when the focus is in the past.
      const date = cursor >= todayKey() ? cursor : todayKey();
      await createEntity('calendarEvents', {
        name: suggestion.title,
        date,
        startMinutes: 9 * 60,
        endMinutes: 9 * 60 + suggestion.durationMinutes,
        calendarId: LOCAL_CALENDAR_ID,
        linkedMessageId: suggestion.id,
        linkedMessageSubject: suggestion.sourceSubject,
        projectId: projectIdForCreate(),
      });
      pushToast('Added · linked to the email');
    },
    [cursor, pushToast],
  );

  const handleOpenInbox = useCallback(
    (messageId: string) => {
      // Ask the Inbox to open this message, then go there: the request survives
      // the navigation and the Inbox consumes it once the message is loaded.
      requestOpenMessage(messageId);
      void navigate('/inbox');
    },
    [navigate, requestOpenMessage],
  );

  const handleAddAccount = useCallback(() => {
    void navigate('/inbox');
    pushToast('Connect an email account in Inbox');
  }, [navigate, pushToast]);

  const handleSyncCalendars = useCallback(async () => {
    setSyncing(true);
    try {
      const states = await syncCalendars();
      const connected = states.filter((state) => state.connected).length;
      const failed = states.filter((state) => state.lastError).length;
      pushToast(
        failed > 0
          ? `Synced ${connected} calendar${connected === 1 ? '' : 's'} · ${failed} could not sync`
          : `Synced ${connected} calendar${connected === 1 ? '' : 's'}`,
      );
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Calendar sync failed');
    } finally {
      setSyncing(false);
    }
  }, [pushToast]);

  const handleFocusQuickAdd = useCallback(() => quickAddRef.current?.focus(), []);

  const handleEscape = useCallback(() => {
    if (showParams) setShowParams(false);
    else if (modal.open) closeEventModal();
    else selectEvent(null);
  }, [closeEventModal, modal.open, selectEvent, showParams]);

  useCalendarHotkeys({
    onFocusQuickAdd: handleFocusQuickAdd,
    onToday: () => setCursor(todayKey()),
    onNewEvent: openNewEvent,
    onView: setView,
    onEscape: handleEscape,
  });

  return (
    <div className="mx-auto flex h-full flex-col px-7 pb-12 pt-6">
      <CalendarHeader
        inputRef={quickAddRef}
        onQuickAdd={handleQuickAdd}
        onNewEvent={openNewEvent}
        onOpenParams={() => setShowParams(true)}
      />

      {/* Below md the rail is an overlay: a fixed 250px column left the grid too narrow to read. */}
      <button
        type="button"
        onClick={() => setRailOpen(true)}
        className="mb-2 inline-flex h-8 w-fit cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-xs font-semibold text-[var(--text-1)] md:hidden"
      >
        Calendars &amp; suggestions
      </button>

      <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)]">
        {railOpen && (
          <button
            type="button"
            aria-label="Close calendars"
            onClick={() => setRailOpen(false)}
            className="absolute inset-0 z-10 cursor-default bg-black/40 md:hidden"
          />
        )}
        <div
          className={
            railOpen
              ? 'absolute inset-y-0 left-0 z-20 flex w-[280px] max-w-[85vw] bg-[var(--bg-1)] md:static md:z-auto md:w-auto md:max-w-none'
              : 'hidden md:flex'
          }
        >
          <CalendarRail
            sources={sources}
            suggestions={suggestions}
            onAddSuggestion={(suggestion) => void handleAddSuggestion(suggestion)}
            onDismissSuggestion={dismissSuggestion}
            onAddAccount={handleAddAccount}
            onSync={() => void handleSyncCalendars()}
            syncing={syncing}
          />
        </div>

        <div className="relative flex min-w-0 flex-1 flex-col">
          {view === 'day' || view === 'week' ? (
            <WeekGrid
              days={daysForView(view, cursor)}
              views={views}
              sources={sources}
              onSelectEvent={selectEvent}
              onCreateAt={handleCreateAt}
            />
          ) : view === 'month' ? (
            <MonthGrid
              views={views}
              sources={sources}
              onSelectEvent={selectEvent}
              onOpenDay={(dateKey) => {
                setCursor(dateKey);
                setView('day');
              }}
            />
          ) : (
            <AgendaList views={views} sources={sources} onSelectEvent={selectEvent} />
          )}

          {selectedEvent && (
            <EventDetailPanel
              event={selectedEvent}
              source={selectedSource}
              conflicting={selectedConflicts}
              onClose={() => selectEvent(null)}
              onEdit={handleEditSelected}
              onDelete={() => void handleDeleteSelected()}
              onFindFreeSlot={() => void handleFindFreeSlot()}
              onOpenInbox={handleOpenInbox}
            />
          )}

          {showParams && (
            <ModelParamsDrawer label="Model & parameters" onClose={() => setShowParams(false)}>
              <p className="mb-3 text-[12px] text-[var(--text-2)]">
                Used for the on-device prep brief and for turning inbox suggestions into events.
              </p>
              <TextModelParams />
            </ModelParamsDrawer>
          )}
        </div>
      </div>

      {modal.open && modal.draft && (
        <EventModal
          draft={modal.draft}
          writableSources={writableSources}
          eventsOn={eventsOn}
          onSave={(draft) => void saveEvent(draft)}
          onClose={closeEventModal}
        />
      )}

      {dialog.dialog}
    </div>
  );
}
