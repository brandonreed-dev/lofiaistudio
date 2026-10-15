# Calendar

How the Calendar panel stores events, where its "calendars" come from, and which
parts are honest about not being synced yet.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/calendar/CalendarPanel.tsx` |
| Pure logic (dates, layout, conflicts, free slots, quick-add, suggestions) | `.../calendar/calendarHelpers.ts` |
| Calendars (sources) + colours | `.../calendar/calendarCatalog.ts` |
| UI state (view, focused date, visible calendars, selection, modal) | `apps/web/src/stores/calendarStore.ts` |
| Shared type | `packages/shared/src/types/calendar.ts` |
| Server CRUD + validator | `apps/server/src/routes/api/calendar.ts` |
| Route | `/calendar` (`routes/routePaths.ts`), nav group **Tools** |

## Data model

`CalendarEvent` (in `@lofiaistudio/shared`) is the stored shape:

```ts
{
  id: string;
  name: string;          // the event title (the UI labels the field "Title")
  date: string;          // 'YYYY-MM-DD', a local calendar day
  startMinutes: number;  // 0–1439, minutes from local midnight
  endMinutes: number;    // > startMinutes, ≤ 1440
  calendarId: string;    // 'local' | 'agents' | <email account id>
  notes?: string;
  linkedMessageId?: string;
  linkedMessageSubject?: string;
  createdAt: string;
  updatedAt: string;
}
```

**Why minutes from midnight.** A locally hosted, single-user studio does not need
timezone math to draw a week grid, and this representation makes the lane layout,
conflict detection and free-slot search plain integer arithmetic — which is why
those three live in `calendarHelpers.ts` as pure, unit-tested functions. Timezones,
all-day events and recurrence are **not** implemented.

**Why the field is `name`, not `title`.** Events ride the same generic CRUD surface
as every other collection (`createCrudRoutes`), which requires `name` on create for
the collections the UI always names and uses it in the activity message
(`<name> was created`). The panel labels it "Title".

## Calendars (sources)

Sources are **derived, never stored** (`calendarCatalog.calendarSources`):

| id | Name | Subtitle | Editable |
| --- | --- | --- | --- |
| `local` | Local | *Stays on this machine* | yes |
| `agents` | Agents & workflows | *Scheduled runs* | no — read-only overlay |
| `<account id>` | the account's address | `<Provider> · calendar sync not connected` | no — not synced |

The **`agents` overlay** is computed from the real `tasks` collection:
`eventFromTask` turns an enabled task's `nextRunAt` into a 15-minute read-only
entry on the `agents` calendar. A disabled task, or one with no computed next run,
produces nothing — the grid never shows a run that will not happen.

The **email-account calendars** are listed because the accounts exist, but they
are marked `connected: false` and start unticked: this build has **no CalDAV or
Microsoft Graph calendar sync**, so the panel says so instead of claiming "live".
Creating an event there is not offered — the modal's calendar select lists only
writable sources, which today is just Local.

## Inbox suggestions and the prep brief

Both reuse inbox data that already exists; neither invents content.

- **"From your inbox · AI"** (`suggestionsFromInbox`) derives a card per inbox
  message that the AI has already read — either a summary deadline
  (`EmailAISummary.deadlines[0]`) or a classification tag in
  `deadline | meeting | calendar | action`. Dismissals are remembered client-side
  (`calendarStore.dismissedSuggestionIds`). With nothing classified the section
  reads "No new suggestions." rather than showing placeholders.
- **"Prep me"** (`EventDetailPanel`) calls the inbox store's existing
  `summarizeMessage` for the event's linked message and renders the returned
  bullets/action items/deadlines. An event with no linked email says so and the
  button is disabled — there is no canned brief text.

## Rules the panel computes

- **Lanes** (`layoutDayEvents`) — a transitively overlapping cluster splits its
  column into `laneCount` lanes; events that do not overlap take the full width.
- **Conflict** (`hasConflict`) — any other event on the same day whose range
  overlaps. Flagged with a `!` on the grid and a "Find a free slot" action in the
  detail panel.
- **Free slot** (`findFreeSlot`) — the first slot of the working window
  (09:00–18:00, 15-minute steps) that nothing overlaps. Used by both the modal and
  the detail panel, so the two agree.
- **Quick add** (`parseQuickAdd`) — "Focus block tomorrow 2-4pm" → a prefilled
  draft (day word, one range or single time, the rest becomes the title).

## Keyboard

| Key | Action |
| --- | --- |
| `/` | focus the quick-add box |
| `t` | today |
| `n` | new event |
| `d` `w` `m` `a` | Day / Week / Month / Agenda |
| `Esc` | close the modal, else clear the selection |

## API

`GET/POST /api/calendarEvents`, `GET/PUT/DELETE /api/calendarEvents/:id` — the
generic CRUD surface (`createCrudRoutes`), plus a validator that rejects an event
the panel could never draw: a malformed date, a non-integer or out-of-range
minute, or an end that is not after the start. On update the stored record is
merged in, so a partial update is validated against the row it would produce.

## Not implemented (deliberate)

- Calendar sync (CalDAV / Microsoft Graph). Account calendars are listed as *not
  connected* and cannot receive events.
- Timezones, all-day events and recurrence.
- Deep-linking to a specific message: "Open in Inbox" navigates to `/inbox`; it
  does not yet pre-select the message.
- Click-to-create in the **Month** view (the mock's behaviour): the month is for
  overview and navigation (the date button focuses the day, chips select an event,
  "+N more" opens the day). Creating happens in Day/Week or from "New event", which
  uses the focused date — it avoids nesting interactive elements in a clickable cell.

## Tests

| Area | File |
| --- | --- |
| Dates, layout, conflicts, free slots, quick-add, agenda, task overlay, suggestions | `apps/web/src/components/panels/calendar/calendarHelpers.test.ts` |
| Sources, colours, honest account status | `apps/web/src/components/panels/calendar/calendarCatalog.test.ts` |
| Panel wiring: views, detail, delete, modal, quick-add, suggestions, hotkeys | `apps/web/src/components/panels/calendar/CalendarPanel.test.tsx` |
| CRUD + validator | `apps/server/src/routes/api/calendar.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/calendar
npm test -w @lofiaistudio/server -- src/routes/api/calendar.test.ts
```

