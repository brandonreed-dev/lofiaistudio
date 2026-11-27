# Calendar

How the Calendar panel stores events, where its "calendars" come from, and which
parts are honest about not being synced yet.


### Google, specifically

Google's CalDAV endpoint exists but refuses an app password, so Gmail is not a CalDAV account here.
It uses the **Calendar REST API** with the token from the account's calendar sign-in
(`calendarOAuthAccessToken`), and the provider lives beside `caldavClient` and `graphCalendar`:

| Concern | How it is handled |
| --- | --- |
| Listing | `singleEvents=true` (a recurring series becomes its occurrences) + `orderBy=startTime`, paged |
| Timed events | `start.dateTime` is an RFC3339 instant **with an offset**; it is read through `Date` and stored as local day + minutes |
| All-day events | `start.date` is taken verbatim and covers the whole day — converting it would move it a day |
| Writing | `POST` to insert, `PATCH` to update (only the fields sent change), `DELETE` by id |
| Ref | the Google `id`, with the `iCalUID` in the href slot so a re-created event still matches its old UID |
| Failures | 401 asks for a new sign-in, 403 names the calendar scope, 404/410 mean the event is gone, 412 means it changed remotely |

The sign-in itself needs a **client secret** as well as a client id, because Google's device flow is a
TV / limited-input (confidential) client. The account modal asks for it when the provider requires
one, and the server also accepts `GOOGLE_OAUTH_CLIENT_SECRET` so a deployment can keep it out of a
browser form.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/calendar/CalendarPanel.tsx` |
| Pure logic (dates, layout, conflicts, free slots, quick-add, suggestions) | `.../calendar/calendarHelpers.ts` |
| Calendars (sources) + colours | `.../calendar/calendarCatalog.ts` |
| UI state (view, focused date, visible calendars, selection, modal) | `apps/web/src/stores/calendarStore.ts` |
| Shared type | `packages/shared/src/types/calendar.ts` |
| Server CRUD + validator | `apps/server/src/routes/api/calendar.ts` |
| Sidebar counter | `apps/web/src/components/layout/hooks/useNavBadges.ts` (`agendaItemCountForDay`) |
| Route | `/calendar` (`routes/routePaths.ts`), nav group **Tools** |

## The project scope

Both collections the panel reads carry `projectId` — the stored events in `calendarEvents` and the
`taskSchedules` that draw the read-only "Agents & workflows" overlay. Both are filtered by the scope
picker in the top bar, because filtering one and not the other would put another project's scheduled
agents on this project's calendar. An event created under a scope is stamped with that project
(`projectIdForCreate()`), and an edit never rewrites the stamp — `PUT` merges.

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

The **`agents` overlay** is computed from the real `taskSchedules` collection (the cron
schedules the Jobs panel edits — it was called `tasks` until migration 0001 gave that name
to the Kanban board, see `docs/tasks-board.md`): `eventFromTask` turns an enabled schedule's
`nextRunAt` into a 15-minute read-only entry on the `agents` calendar. A disabled schedule,
or one with no computed next run, produces nothing — the grid never shows a run that will
not happen.

The **email-account calendars** are listed because the accounts exist, but they
are marked `connected: false` and start unticked: this build has **no CalDAV or
Microsoft Graph calendar sync**, so the panel says so instead of claiming "live".
Creating an event there is not offered — the modal's calendar select lists only
writable sources, which today is just Local.

## The sidebar counter

The sidebar's **Calendar** badge shows how many agenda items fall on **today** —
stored events plus the scheduled-run overlay, across every calendar. It uses the
Agenda view's rule rather than the grid's: the rail's visibility checkboxes filter
the grids, and the agenda lists every source.

Both the panel and the badge build their list through `calendarViews()`, and the
count is `agendaItemCountForDay(events, tasks, todayKey())` — one rule, so the
badge cannot disagree with the rows the Agenda view opens on. See
`docs/navigation.md`.

## Calendar sync

Two-way sync with the calendars of the email accounts connected in Inbox.

### Which mechanism, and why

| Provider | Mechanism | Why |
| --- | --- | --- |
| iCloud / Apple Mail | CalDAV | `https://caldav.icloud.com`, authenticated with the account's app password |
| Yahoo | CalDAV | `https://caldav.calendar.yahoo.com` |
| Generic IMAP | CalDAV | the account supplies a URL (`EmailAccountConfig.calendarUrl`) |
| Gmail | Google Calendar API | Google's CalDAV endpoint refuses an app password, so the account's **calendar sign-in** token is used against `https://www.googleapis.com/calendar/v3` instead |
| Outlook / M365 | Microsoft Graph | Microsoft publishes no CalDAV endpoint |

**Microsoft needs a second consent.** AAD issues one access token per *resource*:
the mail sign-in asks for `https://outlook.office.com/IMAP.AccessAsUser.All`, and
Graph refuses that token. So the calendar is a separate device-code sign-in with
`Calendars.ReadWrite`, reached from **Inbox → edit the account → Calendar**. Its
tokens live in the account's `calendarOAuth*` fields, beside — never instead of —
the mail ones. `validateCalendarToken` rejects a Graph token issued without the
scope, so a misconfigured app registration fails with an actionable message
rather than an empty calendar.

### How a pass reconciles

`calendarSyncPlan.planSync` is pure and unit-tested; the rule is per event:

- edited locally **since the last sync** (`updatedAt > lastSyncedAt`) → pushed;
- otherwise the **remote wins**, so a change made on a phone appears here;
- a remote etag that differs from the stored one → pulled;
- a local event whose remote counterpart has vanished → removed, *unless* it was
  edited locally since the last sync, in which case it is recreated remotely
  rather than silently dropped;
- before the first sync everything counts as locally edited.

Failures are recorded, never swallowed: the account's `CalendarSyncState` carries
`lastError` (and `connected: false`), and an event whose push was refused carries
`syncError`, which the detail panel shows. A delete is local-first — an
unreachable provider must not make an event undeletable.

### API

| Route | Purpose |
| --- | --- |
| `GET /api/calendarEvents/sources` | per-account sync state (the rail's source of truth) |
| `POST /api/calendarEvents/sync` | sync every account |
| `POST /api/calendarEvents/sync/:accountId` | sync one account |
| `POST/PUT/DELETE /api/calendarEvents[/:id]` | CRUD, with the write pushed to the provider |

### Not implemented (deliberate)

- Recurrence (`RRULE`) is not expanded: the master event is stored as-is.
- A `TZID` timestamp is read at face value (resolving a real timezone needs a tz
  database); a UTC (`…Z`) timestamp is converted to local time, and writes always
  emit floating local time so a round trip never shifts an event.
- A second Google calendar. The primary one is what syncs; choosing a different calendar is a
  later change (the id is stored, so nothing has to be re-designed for it).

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

## AI Assist on an event

The New/Edit event modal has a **Notes** field and an **AI Assist** action. It uses the shared
`AiAssist` control and the same text model/parameters as Chat; the options are agenda, context,
action items, shorten, friendly and professional. The model's reply replaces the notes field, and
nothing is sent anywhere until Save writes the event.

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

- Timezones, all-day events and recurrence are limited as described under
  *Calendar sync → Not implemented*.
- Deep-linking to a specific message is **done**: "Open in Inbox" calls
  `inboxStore.requestOpenMessage(id)` and the Inbox consumes the request — it
  clears the filters that could hide the message, looks it up by id (so it works
  for a message in any folder) and selects it.
- Click-to-create in the **Month** view (the mock's behaviour): the month is for
  overview and navigation (the date button focuses the day, chips select an event,
  "+N more" opens the day). Creating happens in Day/Week or from "New event", which
  uses the focused date — it avoids nesting interactive elements in a clickable cell.

## Tests

| Area | File |
| --- | --- |
| Dates, layout, conflicts, free slots, quick-add, agenda, agenda count, task overlay, suggestions | `apps/web/src/components/panels/calendar/calendarHelpers.test.ts` |
| Sources, colours, honest account status | `apps/web/src/components/panels/calendar/calendarCatalog.test.ts` |
| Panel wiring: views, detail, delete, modal, quick-add, suggestions, hotkeys | `apps/web/src/components/panels/calendar/CalendarPanel.test.tsx` |
| CRUD + validator | `apps/server/src/routes/api/calendar.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/calendar
npm test -w @lofiaistudio/server -- src/routes/api/calendar.test.ts
```

`CalendarPanel.test.tsx` **pins the clock** to the day its fixtures live on
(`vi.useFakeTimers({ toFake: ['Date'] })` + `vi.setSystemTime`). Two assertions read
the clock through the panel rather than through a prop: quick-add resolves "tomorrow"
with `parseQuickAdd(text, new Date())`, and a suggestion's day is
`cursor >= todayKey() ? cursor : todayKey()`. Unpinned, both drift with the run date —
the first becomes "the day after whenever the suite runs", and a cursor that has
fallen into the past sends the second to today instead of the focused day. That is
exactly how those two tests broke; `lands an inbox suggestion on today when the
focused day is in the past` now covers the fallback branch deliberately.

