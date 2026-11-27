# Navigation

How the sidebar is grouped, where each counter comes from, and which views
deliberately show none.

## Where it lives

| Concern | File |
| --- | --- |
| Group order and items | `apps/web/src/components/layout/navigation.ts` |
| The counter mapping (pure) | `apps/web/src/components/layout/navBadges.ts` |
| The counter sources (queries) | `apps/web/src/components/layout/hooks/useShellCounts.ts` |
| Badge rendering | `apps/web/src/components/layout/Layout.tsx` |
| Route paths | `apps/web/src/routes/routePaths.ts` |

`Layout` renders whatever `NAV` says and takes each badge from
`useNavBadges()`; it no longer computes a count itself.

## Groups

| Group | Items |
| --- | --- |
| **Workspace** | Dashboard · Activity |
| **Tools** | Inbox · **Socials** · Calendar · **Tasks** · Chat · Image · Audio · Video · 3D Models · Code |
| **Manage** | Agents · Workflows · Skills · Jobs · Projects · Servers · Models · Storage · Integrations |
| **Admin** | Settings · Users · License |

**Socials sits in Tools**, directly under Inbox and above Calendar. It is the audience half of
the same correspondence: Inbox is mail you read, Socials is the networks you broadcast to and the
comments and DMs that come back. It is *not* Chat — a channel there is a conversation an agent
holds, while a social account is a broadcast identity with its own audience (see
`docs/context/socials.md`). It has four tabs — Accounts, Queue, Feed and Analytics — and `/posts`
redirects into the Queue (`/socials?tab=queue`); the tab is URL state so that redirect is a real
destination rather than a bounce.

The Inbox rail's *"Add account or social feed"* row was renamed **"Add email account"**: it opens
the mailbox dialog, and a social account is a different record with a different form in a different
panel. The row promised something the dialog could not deliver, and Socials already has its own
entry one line below Inbox.

**Tasks sits in Tools**, directly under Calendar and above Chat. The board is a
daily planning surface, so it belongs with the calendar rather than the Manage
group it used to live in. Jobs is the *other* domain: Tasks is the Kanban board
(`tasks`), Jobs is the cron scheduler (`taskSchedules`) — see
`docs/tasks-board.md`.

## Counters

Every counter reads the same query its panel reads, so a badge cannot disagree
with the page it points at:

| View | Badge | Source |
| --- | --- | --- |
| Inbox | unread messages | `GET /api/inbox/summary` → `totalUnread` |
| Socials | unread inbound items | `GET /api/social/summary` → `unreadInbound` |
| Calendar | agenda items **today** | `calendarEvents` + `taskSchedules` overlays, via `agendaItemCountForDay` |
| Agents | total agents | `GET /api/agents` (`useCollection('agents')`) |
| Workflows | total workflows | `GET /api/workflows` |
| Skills | total skills | `GET /api/skills` |
| Tasks | cards **not** in `done` | `GET /api/tasks` — in-flight, not the backlog |
| Jobs | total cron schedules | `GET /api/taskSchedules` |
| Chat | drafts awaiting approval | `GET /api/channels`, Σ `pendingApprovals` |
| Projects | total projects | `GET /api/projects` |
| Servers | `running/total` runtimes | `GET /api/runtimes` (`3/7`, offline included) |
| Models | installed models, all modalities | `GET /api/models/:modality` × 5 |

Five of those figures are deliberate rather than the obvious number:

- **Inbox counts unread mail only.** It is the same `totalUnread` the account rail
  and the Dashboard's "Today across your studio" card read, so the three cannot
  disagree. Opening a message refreshes the summary immediately rather than
  leaving the badge on the pre-click number.
- **Socials counts unread inbound items**, from `SocialSummary.unreadInbound` — the same read
  the panel's own KPI row uses, so the badge and the page cannot disagree. It is a count of
  rows, so `0` is a real zero.
- **Calendar counts today's agenda items**, using the Agenda view's rule: stored
  events plus the read-only scheduled-run overlay, across every calendar. The
  rail's visibility checkboxes filter the grids, not the agenda, so the badge
  counts what "Agenda" lists. `agendaItemCountForDay` is the same pure helper the
  panel builds its views with (`calendarViews`), so the two cannot drift.
- **Chat counts drafts waiting for a human**, not inbound traffic. The badge
  answers "does something need me?" — a message that has already been answered
  is noise in the sidebar. Inbound totals live in each channel's transcript (see
  `docs/channels-telegram.md`).
- **Tasks counts in-flight cards.** A board with a large done column should not
  advertise that backlog as work to do.
- **Servers includes offline runtimes in the total**, so a runtime that stopped
  answering cannot hide by being left out of the denominator. The same figure is
  used by the Models pill and the Projects health popover.

Badge values are strings because the nav renders them verbatim (`3/7`, `0`). A
view with no entry in `navBadges()` renders no badge.

## Live updates

`useNavBadges` reads the shared query cache, so most counters move when the thing
they count changes: a write invalidates `['collection']`, a load/unload
invalidates the model list it changed, and a `download_complete` frame
invalidates every model list.

Two sources **poll**:

- the channel list (5 s), because a Telegram message can put a draft in the
  approval queue while the Chat panel is closed;
- the inbox summary (30 s), because the server syncs mail on its own schedule.
  The Inbox panel also writes its own summary back into that query after a sync
  or a read-state change, so reading a message moves the badge immediately.

## Not counted (deliberate)

- **Activity unseen.** The activity feed has no read state, so an "unseen" badge
  would be invented. The top bar instead has a **Notifications** menu: it lists the toasts the
  app actually raised (persisted in `orchestrationStore`), marks them read when opened, and
  shows a red dot only while an unread one exists. Its footer links to Activity for the events
  behind the messages; the sidebar's Activity item is unchanged.
- **Per-account unread.** The Inbox rail shows each account's count; the badge is
  the studio-wide total (`InboxSummary.totalUnread`), which is what the Dashboard
  card also reports.
- **Storage.** There is no badge, because there is no "needs attention" count to
  give: the panel's own source tabs carry each source's file total
  (`GET /api/storage/stats`), which is where "how much is in there?" is actually
  asked. See `docs/storage.md`.

## Tests

| Area | File |
| --- | --- |
| Group order, the Tasks placement, route/label integrity | `apps/web/src/components/layout/navigation.test.ts` |
| The counter mapping (pure: values, `3/7`, zeros, uncounted views) | `apps/web/src/components/layout/navBadges.test.ts` |
| Calendar's agenda count (stored + overlay, disabled runs, every calendar) | `apps/web/src/components/panels/calendar/calendarHelpers.test.ts` |
| Shell wiring: hydrate, every badge rendered, axe | `apps/web/src/components/layout/Layout.test.tsx` |
| Store summary refresh (the Inbox badge's write path) | `apps/web/src/stores/inboxStore.test.ts` |

## Narrow viewports

Below **700 px** the sidebar is off-canvas and the top bar's button opens it as a drawer:

- the scrim is a real button (`Close navigation`), so a tap outside closes it and it is announced;
- navigating closes it (the drawer must not cover the panel it just opened), and Escape closes it;
- while closed it is `visibility: hidden`, so its links leave the tab order and the accessibility
  tree — an off-canvas drawer that is still tabbable is a keyboard trap on a phone;
- the breadcrumb trail, the `Ctrl K` chip and the *Create* label are hidden rather than squeezed.

The shell also honours `env(safe-area-inset-*)` and `100dvh`, because a phone's address bar moves
and a notch is not part of the layout. Before this existed the narrow layout translated the sidebar
away and the only toggle flipped `collapsed` — a desktop grid column — so **a phone had no way to
reach navigation at all**. `Layout.test.tsx` pins the drawer with a stubbed `matchMedia`.

```sh
npm test -w @lofiaistudio/web -- src/components/layout
npm test -w @lofiaistudio/web -- src/components/panels/calendar
npm test -w @lofiaistudio/web -- src/stores/inboxStore.test.ts
```
