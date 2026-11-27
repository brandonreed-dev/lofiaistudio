# Socials

How the Socials panel connects a social network, why it is a **different domain from Chat
channels**, and — the part the panel is careful about — which platforms this build can
actually act on.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/socials/SocialsPanel.tsx` |
| Panel-local types | `.../socials/types.ts` |
| Platform/status display tables, the absence note | `.../socials/socialsCatalog.ts` |
| Pure logic (rows, filters, KPIs, coverage captions) | `.../socials/socialsHelpers.ts` |
| Pure logic (draft ↔ payload, required fields, the secret rule) | `.../socials/socialAccountEditorHelpers.ts` |
| The three reads, merged once | `.../socials/hooks/useSocialDirectory.ts` |
| The one write surface (connect / test / switch / save / remove) | `.../socials/hooks/useSocialActions.ts` |
| Keyboard (`/` search · `n` new · Esc) | `.../socials/hooks/useSocialsHotkeys.ts` |
| Parts (header, tabs, KPI row, filter bar, account card, grid) | `.../socials/parts/**` |
| The queue (row + list) | `.../socials/parts/queue/{PostCard,PostQueue}.tsx` |
| The connect/edit lightbox | `.../socials/parts/lightbox/SocialAccountLightbox.tsx` |
| The composer | `.../socials/parts/lightbox/SocialComposerLightbox.tsx` |
| The tab contract + the queue's derivations | `.../socials/socialsPanelHelpers.ts` |
| The composer's pure rules | `.../socials/socialComposerHelpers.ts` |
| The tab as URL state | `.../socials/hooks/useSocialsTab.ts` |
| The post write surface | `.../socials/hooks/useSocialComposer.ts` |
| The feed (list + card + its note) | `.../socials/parts/feed/{FeedTab,InboundCard}.tsx` |
| The feed's derivations (age, order, unread, search, reply draft) | `.../socials/socialFeedHelpers.ts` |
| The feed's two writes (sync, mark read) | `.../socials/hooks/useSocialFeed.ts` |
| The Analytics tab (window, three cards, the limits) | `.../socials/parts/analytics/{AnalyticsTab,FollowerGrowthCard,TopPostsCard,InboundHeatmapCard}.tsx` |
| The Analytics derivations (KPIs, the growth path, the grid, the CSV) | `.../socials/socialAnalyticsHelpers.ts` |
| View state (search, platform filter, the two overlays) | `apps/web/src/stores/socialsStore.ts` |
| Reads + the write calls | `apps/web/src/lib/queries/social.ts` |
| The platform catalogue (shared by server and web) | `packages/shared/src/socialPlatforms.ts` |
| Shared types | `packages/shared/src/types/social.ts` |
| Verification, encryption, masking, the summary | `apps/server/src/services/social/socialAccountService.ts` |
| The Bluesky client | `apps/server/src/services/social/blueskyClient.ts` |
| The Reddit client | `apps/server/src/services/social/redditClient.ts` |
| The X client (OAuth 1.0a, HMAC-SHA1, the PIN flow) | `apps/server/src/services/social/xClient.ts` |
| The publisher (fan-out, claim lock, per-target outcomes) | `apps/server/src/services/social/socialPublishService.ts` |
| The inbound pass (dedupe, audience snapshot, engagement re-read) | `apps/server/src/services/social/socialSyncService.ts` |
| Retention for the feed and the snapshots | `apps/server/src/services/social/socialRetention.ts` |
| The failure vocabulary | `apps/server/src/services/social/errors.ts` |
| The queue tick | `apps/server/src/scheduler/socialScheduler.ts` |
| The sync tick | `apps/server/src/scheduler/socialSyncScheduler.ts` |
| Routes | `apps/server/src/routes/api/social.ts` → `/api/social/*` |
| Route | `/socials` (`routes/routePaths.ts`), nav group **Tools**, under Inbox |

## Socials is not Chat channels

There is already a `Channel` (`docs/channels-telegram.md`), and the mock's "Connect account"
looks like it. It is not the same thing, and the two are deliberately separate records:

| | `Channel` (Chat panel) | `SocialAccount` (this panel) |
| --- | --- | --- |
| Direction | Bi-directional conversation with an agent | **Outbound broadcast + inbound audience response** |
| Transport | A long-lived relay the server owns (socket / long-poll) | Pull calls on a timer |
| Secrets | `botToken`, `appToken` | Per-platform: an app password, or a token obtained from one |
| Identity | A bot inside a workspace | A creator/brand account with an audience |
| Discovery | `getUpdates` / `conversations.list` | The platform's own account API |

Merging them would mean one row that has to be both a conversation and a publication, with two
different sets of credentials and two different failure modes. What the two **do** share is the
important part, and the panel reuses it rather than re-deriving it: verified-before-save,
AES-256-GCM at rest, masked on read, and "a blank secret means unchanged".

## The platform table, and why only one is implemented

`packages/shared/src/socialPlatforms.ts` lists eight platforms — the mock's eight — with a
credential spec, a post limit, whether the platform reports followers, and an `implemented`
flag. Every unimplemented entry carries a **blocker**: the reason this build cannot use it.

| Platform | Verdict | Why |
| --- | --- | --- |
| **Bluesky** | **implemented** | A handle and an **app password** is the whole sign-in: no OAuth app to register, no redirect URI, no review |
| **Reddit** | **implemented** | A "script" app needs a client id/secret and the account's own credentials — and **no redirect URI**, which is what makes it reachable from loopback |
| **X (Twitter)** | **implemented** | OAuth 1.0a with a **PIN**: `oauth_callback=oob` makes X show a 7-digit code instead of redirecting, so no callback is ever visited. Needs the user's own app (consumer key + secret) and an X developer account with write access |
| YouTube | **audit-gated** | Signing in works from loopback (Google's installed-app flow takes a loopback redirect). Uploads from a project that has **not passed YouTube's compliance audit** are restricted, and one upload costs ~1,600 of the 10,000 daily quota units |
| TikTok | **audit-gated** | Login Kit needs an **HTTPS** redirect, and *"all content posted by unaudited clients will be restricted to private viewing mode"*. It posts the **local file** (`source: FILE_UPLOAD`), so no public media URL is needed |
| Meta / Facebook | not from loopback | App review for `pages_manage_posts`, and OAuth needs a **public HTTPS redirect URI**; this build binds to loopback |
| Instagram | not from loopback | Meta **cURLs the media** it publishes — *"the media must be hosted on a publicly accessible server at the time of the attempt"* — which a loopback build cannot serve. Plus an HTTPS redirect, Advanced Access review and Page Publishing Authorization |
| LinkedIn | not from loopback | *"Add the redirect (callback) URL via HTTPS to your server"* — no localhost — plus an access request for the posting scope |

**Three categories, not two — and X moved out of all of them.** "Not possible" was wrong for three of
these when the table was first written: X turned out to be reachable (its PIN flow exists precisely for
apps without a browser), and YouTube and TikTok work except that their content stays restricted until an
audit. A tile that calls a merely-gated platform impossible is the same failure as an invented metric,
so the `blocker` strings say which kind of obstacle each one has, and `socialPlatforms.test.ts` pins the
distinction.

The table also carries an optional **`target`**: a destination the account has to name before anything
can be published. Reddit is the only platform that needs one — a submission goes to a **subreddit**
(`r/name`) or to your own profile (`u/name`), and there is no sensible default, because guessing one
would post into a stranger's community.

The rule behind the table is `docs/refactor/06-conventions.md` §8: *a control is rendered only
when it can act*. An unimplemented platform is **listed** (so a reader arriving from the design
finds the reason rather than a missing tile) and explains itself, which is the same shape as
`IMPLEMENTED_CHANNEL_PLATFORMS` and `CLOUD_PROVIDERS[].implemented`.

The catalogue is shared by the server and the web app, and the panel renders the server's copy
(`GET /api/social/platforms`) rather than bundling a second one — the `emailProviders.ts`
arrangement, for the same reason: the dialog and the enforcement cannot drift.

## Data model

Four collections of keyed-JSON rows in `collections`. **No migration**: a new collection is a new
name in the `CollectionName` union, which is how sessions, tokens and the calendar already work
(the F5 reasoning in `docs/refactor/10-feature-backlog.md`).

```ts
SocialAccount  { id, platform, name, handle, enabled, status,
                 instanceUrl?, externalId?,
                 accessToken?, refreshToken?, appSecret?,   // 🔒 encrypted, masked on read
                 followersCount?, followersReportedAt?, lastSyncAt?, lastError?, … }
SocialPost     { id, name, body, targetAccountIds[], status,
                 scheduledAt?, publishedAt?, results[], inReplyToInboundId?, origin, … }
SocialInboundItem { id, accountId, platformMessageId, kind, author, body, receivedAt, read, repliedAt? }
SocialMetricsSnapshot { id, accountId, capturedAt, followers?, following?, posts? }
```

`SocialPost` and `SocialInboundItem` are the contracts the **next** phases write; this phase
reads them only for the summary's queue depth. They are defined now so the summary, the schema
(`CrudCollection` includes `socialPosts`) and the store names land together rather than being
re-designed mid-feature.

Three field notes:

- **`name` is the label, not the handle.** The generic CRUD requires `name` and uses it in the
  activity message (`<name> was created`) — the `CalendarEvent` / `Task` convention. The connect
  dialog offers it as "Label" and defaults it to the verified identity.
- **`followersCount` absent ≠ zero.** Bluesky reports a follower count; Reddit reports karma. An
  absent value renders `—`, and the audience figure captions its coverage.
- **`results[]` on a post is per-target.** A fan-out to several networks genuinely produces
  mixed outcomes, which is what makes a `partial` status honest rather than a fudge.

## Connecting an account

Three rules, each one a real failure it prevents:

1. **Nothing is stored until the platform has accepted the credentials.** `POST
   /api/social/accounts` runs the same sign-in `POST /accounts/test` runs, and refuses with the
   platform's own message. The dialog's Save stays disabled until Test passes, so a typo cannot
   leave a half-configured row — the Channels dialog's rule.
2. **A secret is never returned.** Every read goes through `toAccountSummary`, which replaces
   `accessToken` / `refreshToken` / `appSecret` with a mask (`abcde•••`). A route must never
   serialise a repository row. Pinned by a test that asserts the whole activity collection
   contains no plaintext credential.
3. **A blank secret means "unchanged".** `PUT` merges, so a mask echoed back from a read is
   recognised and ignored; a genuinely empty field is ignored too. Without that rule a form which
   always submits every field would overwrite ciphertext with bullets.

**Only the long-lived credential is stored.** Bluesky's session JWTs are derived from the app
password on every call, so storing them would be a second secret that can go stale. The app
password is encrypted and is the one thing that round-trips.

The form asks for **the fields the platform needs**, not one generic "OAuth token" box (the
mock's). `socialCredentialFields(platform)` drives the inputs, and each spec declares whether it
is a secret — which is what makes rules 2 and 3 mechanical instead of per-platform judgement.

**A spec's `field` is the wire name, not a display name.** `draftPayload` posts `spec.field`
verbatim and `SocialAccountInput` reads exactly those keys, so `label` is the only half a user
ever reads ("App password") while `field` is the half a service can act on (Bluesky's is
`appSecret` — the name the account stores it under). A field declared under one name and read
under another is a credential the service never receives, which is how a correct Bluesky app
password once came back as *"Enter the app password."*.

**Opening a stored account prefills the identifiers it kept and never a secret.** The handle (and
a Reddit app's `clientId`) are stored in the clear, so they come back; the secrets do not, and the
field says a blank one keeps the stored value. Without the handle a required field reads blank —
which left Save disabled on every stored account, and made a replacement app password impossible
to re-prove.

Outbound calls go through `services/ssrfGuard.ts` via `safeFetch`, because `instanceUrl` is
user-supplied for a self-hosted PDS (`docs/refactor/06-conventions.md` §7). Tests inject
`fetchImpl`, so no suite touches the network.

## Signing in to X: two steps, and why

X is OAuth **1.0a**, so there is no bearer token to paste and no callback to receive. The dialog runs it
as two steps (`POST /api/social/x/authorize`, then `POST /api/social/x/complete`):

1. The user's **consumer key and secret** — their own app at developer.x.com — mint a request token with
   `oauth_callback=oob`. X answers with a request token and a secret.
2. The dialog shows **"Open X to approve"**; the user approves, reads a seven-digit PIN, and types it
   back. That PIN is the `oauth_verifier` for `POST oauth/access_token`, which returns the permanent
   token pair.

The request-token secret has to survive between the two steps, and it must not sit in the browser as
plaintext — so it travels back **encrypted** as an opaque `pending` handle and the server keeps no state.
A restart between the two steps costs nothing, which an in-memory map could not promise.

The stored account therefore holds four things, all but the consumer key encrypted and masked:
`clientId` (consumer key), `appSecret` (consumer secret), `accessToken` and `tokenSecret` — OAuth 1.0a
signs every request with all four, so a missing `tokenSecret` is an unusable account.

**The signature is the part worth testing.** `signOAuth` reproduces the RFC 5849 §3.4.1 worked example
exactly, which is how the first version's real bug surfaced: it signed a query string inside the URL
instead of joining it to the parameter set, so `/2/users/me?user.fields=public_metrics` would have
returned a 401 for a perfectly good token. That is the class of failure this protocol is famous for —
a wrong secret and a mis-escaped character look identical from the outside.

## The project scope

An **account** carries the project it was connected in (`projectId`, stamped by
`connectSocialAccount` from the Studio-wide scope). An account's project is set once: `updateAccount`
never reads the field, so renaming a handle or replacing a token cannot move it between projects.

The panel applies the scope **where `useSocialDirectory` builds its three lists**, because that is where
the three shapes differ:

| List | Scoped by | Why |
| --- | --- | --- |
| Accounts | the account's own `projectId` | it is the unit of attribution |
| Posts | **any** target account in scope | a post to two projects' accounts is a real thing; hiding it from one would make its status unreadable in the project that queued it |
| Inbound | the item's account | a reply belongs to the mailbox that received it |

`postRows`/`inboundRows` still receive the **full** account list for their labels, because a target
outside the scope has not been removed — calling it "Removed account" would be a different, false story.

One figure is still studio-wide: the **Audience** card reads the server's `summary`, whose caption
("Reported by 1 of 3 accounts") names its source honestly but whose denominator is not scoped. Scoping it
needs a per-account sum in `socialSummary()` (`docs/refactor/15-projects-sprint.md`, Phase 5).

## What each figure means

| Figure | Definition | Coverage rule |
| --- | --- | --- |
| Connected | accounts whose last call succeeded, over every account | The denominator is **all** accounts, so a `needs_reauth` one cannot hide; the caption names them |
| Audience | Σ `followersCount` | `—` unless one reports; caption *"Reported by N of M accounts"* — never an estimate |
| Platforms available | implemented platforms over the catalogue | `1/8` on this build; the caption names the connectable one |

Two rules the figures keep:

- **A missing measurement is not a zero.** The audience card is `—` with a reason, not `0`.
- **Only a figure with a denominator gets a bar.** "Connected 1/2" has one; "Audience" has
  nothing to divide by, so it is a number with a caption rather than a bar filled to an invented
  percentage.

The mock's other two cards are **absent, deliberately**: *Avg engagement* needs per-post
engagement (the publishing phase) and *Inbound queue* needs a sync (the feed phase). A card that
can only ever read zero measures nothing — the reasoning the Storage docs record for the vector
KPI.

## AI Assist in the composer

The post body has the shared **AI Assist** action: improve, shorten, add hashtags, conversational,
stronger opening and thread outline. It calls the same text model and parameters as Chat, and its
reply only changes the draft — Save and Publish remain the two explicit write actions.

## Publishing and the queue

A **post** is one piece of copy and the accounts it targets. Saving never publishes: a post with a
`datetime-local` time becomes `scheduled` and joins the queue, one without stays a `draft`. *Publish
now* saves first, then sends — so the row and the network agree about the copy that went out.

**A fan-out is not all-or-nothing.** Every target gets its own outcome, and the post's status is
derived from them: all published → `published`, none → `failed`, mixed → **`partial`**. That last one
is the state this panel exists to be honest about — a post that reached Bluesky and was refused by
Reddit is neither a success nor a failure, and either reading would be wrong.

**A post is claimed before it is sent.** `publishing` is written first, so two triggers (the queue
tick and a click, or two ticks) cannot double-post; a second attempt is a **409**. A failure is
recorded and **not retried automatically**: silently re-sending to a network that may have accepted
the first attempt is worse than a visibly failed row, so retrying is a user action.

**A retry is per target, and a target that accepted the post is never sent again.** The queue's
button says *Retry* on a `partial`, so this path is one a user reaches: `publishPost` carries the
`published` outcomes forward and only attempts the rest. Without that, retrying a two-network
fan-out would post a second copy to the network that already had it — the worst failure this panel
could produce, because it is the audience that sees it.

**The queue tick** (`scheduler/socialScheduler.ts`) runs every minute on
`startBackgroundTask`, and the due-rule is `duePosts` — pure, tested, and **fail-closed**: a post must
be `scheduled`, carry a parseable instant, and have reached it, so a malformed timestamp cannot
publish on every tick. One post's failure cannot stop the next one in the same pass.

**Each platform resolves its own credential**, which is why the two branches differ:

| | Credential kept | Before each publish |
| --- | --- | --- |
| Bluesky | the **app password** (the session JWTs are derived from it) | a fresh session — a stored JWT would be a second secret that expires unnoticed |
| Reddit | the **refresh token** plus the app id (clear) and secret (encrypted) | `grant_type=refresh_token`, because the access token lasts **an hour** |

A refused credential marks the **account** `needs_reauth` as well as failing the row, so the card
says what happened instead of only the post's error list. Refreshing on every publish rather than on
an expiry timer costs one request and makes "the token quietly expired overnight" impossible.

## The inbound feed

`SocialInboundItem` is what arrived **at** an account: a reply, a mention, a comment or a private
message. The **Feed** tab lists them newest first, with a `2 · 1` count in the tab strip (total, then
unread) so the number that decides whether to look is beside the number it belongs to.

**A sync is a pull, not a push.** `scheduler/socialSyncScheduler.ts` runs every **fifteen minutes** on
`startBackgroundTask` — its own interval rather than the queue's minute, because publishing is a
deadline and reading a feed is not, and a slow mailbox must not delay a post that is due. *Sync now*
runs the same pass immediately.

**`dueAccounts` is the rule, and it is pure.** An account is due when it is `enabled` and its
`lastSyncAt` is older than the interval (or absent, or unparseable). A **paused** account is never
polled: the user turned it off, and syncing it anyway would contradict a switch they can see.

**Dedupe is `(accountId, platformMessageId)`.** A platform re-delivers what it did not see
acknowledged, so a second pass over the same items adds nothing — `freshInbound` is pure and tested,
the same rule the IMAP and channel relays keep for the same reason.

**What each platform reports, and what it does not:**

| | Inbound | Audience |
| --- | --- | --- |
| Bluesky | notifications: `reply` and `mention` (never a DM — an app password cannot read those) | `followersCount`, so a `SocialMetricsSnapshot` is written per pass |
| Reddit | `/message/inbox`: `t1` → comment, `t4` → private message | karma, not followers — **no snapshot**, so the audience figure keeps saying `—` |

**Engagement is re-read, not estimated.** Publishing stores the platform's own id beside the URL
(`externalId`: an AT-URI, a Reddit fullname), because engagement is asked for by id and parsing an
AT-URI back out of a `bsky.app` link would be guesswork. Each sync re-reads up to 25 recent published
posts in **one** `getPosts` call and writes likes / replies / reposts onto the matching
`SocialPublishOutcome`. Bluesky only: a Reddit score is not comparable, so it is left absent rather
than mapped into a field that means something else.

**Retention** (`services/social/socialRetention.ts`): inbound items go at **90 days**, audience
snapshots at **180** — the two windows are different constants because they measure different things.
The prune keeps a row exactly at the cutoff, keeps a row whose clock cannot be parsed, and writes
nothing when nothing is old enough. `startSocialRetention()` runs it **at boot and once a day** with
the other sweeps (`usageEvents`, agent runs, skill runs, runtime events), because the sync pass grows
both collections and nothing else shrinks them; a failed prune is logged and retried tomorrow rather
than taking the server down.

**A reply is a new post, and it is traceable.** *Reply* opens the composer seeded with
`@handle `, that account selected, **and the item's id**. Saving the post carries
`inReplyToInboundId`; publishing stamps `repliedAt` on the item once anything reached a network. That
is what makes the feed's *"3 awaiting a reply"* a figure that can fall, and why a *failed* answer
leaves the item unanswered rather than marking the conversation handled.

**On Bluesky a reply threads; everywhere else it mentions.** AT Protocol needs both ends of the
thread — `root` and `parent`, each with a uri *and* a content hash. The notification carries them
inside the record, so the sync stores `replyTo` on the item and the publisher passes it through as
`record.reply`. An item whose refs were absent or half-reported falls back to a plain post, which is
what `SOCIALS_FEED_NOTE` told the user would happen.

## Analytics

The **Analytics** tab answers three questions and refuses four. `GET /api/social/analytics?window=30|90|180`
returns one payload (`SocialAnalytics`), built by a **pure** function (`socialAnalyticsService.ts`) from the
rows the app recorded — snapshots, posts, inbound items — so every figure is a count of something real.

**What it shows.**

| Card | Source | The rule it keeps |
| --- | --- | --- |
| Audience growth | `socialMetrics` snapshots | A recorded point is a dot; nothing is interpolated between them, so a week without a sync is a **gap**, and a one-point series says "a change needs two" instead of drawing a flat line |
| Net change | first vs last snapshot, per account | `change` is absent below two points, and `netChange` sums only the accounts that have one — `accountsWithHistory` is the figure's coverage |
| Top posts | `SocialPublishOutcome.engagement` | Summed per post across the targets that **reported**, with `reportingAccounts` on each row |
| When things arrive | inbound `receivedAt` | A local weekday × hour grid, because a UTC instant is not a weekday |

**What it refuses, in the payload's own words** (`limits`, printed verbatim on the tab):

- **Impressions, link clicks, conversions, sentiment** — the two reachable APIs expose none of them. The
  mock promises all four with a 1.84M figure and a "▲ 14.8%"; a panel that quietly dropped them would
  read as a panel that forgot, so the tab states the absence instead.
- **An engagement *rate*** — `likes / followers` is not a rate, it is a division of two unrelated
  measurements. The figure is a count, captioned "raw counts".

Three windows, not a free range: every point is a snapshot, and a seven-day window would normally hold
one. `?window=7` falls back to 30 and the payload says which window it answered for, so a stale bookmark
is not an error.

**Export.** *Export CSV* serialises **the rows the table is showing** (`topPostsCsv`), the rule the
Activity export set: a file that contains rows the screen hides was a real bug there.

## In the Integrations directory

Socials is the **seventh source** in `apps/web/src/components/panels/integrations` (see
`docs/context/integrations.md`): a `social:<accountId>` row per account, with the platform and handle as
its subtitle.

Two live controls, one deliberate omission:

- **Sync now** is the same `POST /api/social/accounts/:id/sync` this panel's button calls. A failed pass
  answers **502** with the platform's reason, so the row shows it rather than a green tick.
- **The switch** writes `enabled` — the flag `dueAccounts` reads, so pausing from the directory really
  does stop the fifteen-minute pull.
- **Open in Socials** (the row's ⋯ menu) is where the *editing* happens. The jump goes through
  `pathForView`, so a route rename cannot leave it pointing at a dead path; the same slot serves Inbox,
  Chat and Calendar for their kinds, and a kind with no routed panel offers no jump at all.
- **No editor and no remove.** Which fields a social account has depends on the platform, and this panel
  already owns that form; a second generic one would be worse at every platform. Disconnecting asks a
  question ("this deletes the credential") that the directory cannot ask, so it stays here.

A refused credential reads `Needs sign-in` (the same red state this panel's card shows), a paused account
reads `Paused`, and one that has never been called reads `Not checked` — the directory's four states, not
four new ones.

## Navigation and the badge

Socials sits in **Tools**, directly under Inbox and above Calendar: it is the audience half of
the same correspondence. The sidebar badge is **unread inbound items**, read from
`GET /api/social/summary` — the *same* read the panel's KPI row uses, so the badge cannot
disagree with the page it points at (`docs/navigation.md`, the `InboxSummary` arrangement).

`/posts` — a ComingSoon placeholder from the first route table — now redirects to
`/socials?tab=queue`, the way `/roles` redirects into the Users panel. The tab is URL state
(`?tab=accounts|queue|feed`) precisely so that redirect is a real destination rather than a bounce,
and switching tabs uses `replace` — it is not a navigation step worth a Back press.

## The editor is this panel's own lightbox

`QuickDrawer` is not used, and the reason is the one the Agents, Integrations, Jobs and Skills
panels record: the form is not a fixed set of fields. Which inputs exist depends on the platform,
Save means "verify then store", and the platform's refusal has to appear inline. A
`FormData`-driven drawer can express none of that.

Escape is owned twice on purpose: Radix closes the dialog, and the panel's hotkey hook handles
Escape **before** the editable-target guard so it also works from inside a field.

The platform `<select>` is the shared `Select` primitive, not a raw element: `Field` owns the
`<label htmlFor>` and only the primitive picks up the field id through context. A raw `<select>`
renders unlabelled, which `eslint-plugin-jsx-a11y` does **not** flag and axe's `select-name` rule
does — see *Tests*.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/social/platforms` | the catalogue, with `implemented` and each blocker |
| `GET /api/social/summary` | the one summary read (badge + KPI row) |
| `GET /api/social/accounts` | every account, **masked** |
| `GET /api/social/accounts/:id` | one account, masked (404 unknown) |
| `POST /api/social/accounts/test` | verify a draft's credentials **without storing them** |
| `POST /api/social/accounts` | connect: verifies first, then stores encrypted (400 on a refusal) |
| `PUT /api/social/accounts/:id` | label, handle, instance, **target**, the switch, a replacement secret |
| `DELETE /api/social/accounts/:id` | disconnect |
| `GET /api/social/posts` | the queue, newest first |
| `POST /api/social/posts` | save a post: a draft, or `scheduled` when a time is sent |
| `PUT /api/social/posts/:id` | edit; **409** while it is being published |
| `DELETE /api/social/posts/:id` | delete the record (a published post stays on the network) |
| `POST /api/social/posts/:id/publish` | publish now — **409** if already out or in flight |
| `POST /api/social/sync` | pull every enabled account; answers **one result per account** |
| `POST /api/social/accounts/:id/sync` | pull one account; **502** with its result when the pass failed |
| `GET /api/social/inbox` | the feed, newest first |
| `PUT /api/social/inbox/:id` | mark one item read / unread (`read` must be a boolean) |
| `POST /api/social/x/authorize` | X step one: mint the authorisation URL, answer `{ url, pending }` |
| `POST /api/social/x/complete` | X step two: trade the PIN for the token pair, verify, store |
| `GET /api/social/analytics?window=30\|90\|180` | the Analytics tab's one read |

`POST /accounts/test` answers **200** with `{ success: false, error, hint }` for a platform
refusal: it is a report about a draft, not a failed request, and a 400 would make the client treat
"wrong password" as a server fault. `PUT` refuses a non-boolean `enabled`, because `"false"` reads
as *on* to a human and as truthy to a check — the agent-capability rule.

`POST /sync` answers **200 even when accounts failed**: one mailbox being down is not a failed
request, and the per-account results are what the panel renders row by row. `POST
/accounts/:id/sync` is the narrower call, so a *single* failed pass is a **502** carrying the result
and its reason — the honest code for "we asked and it did not work", rather than a 200 that implies
it did.

## Not implemented (deliberate)

- **Automatic retry of a failed post.** Retrying is the row's button, and it re-attempts only the
  targets that did not accept the post — see *Publishing and the queue*.
- **Scheduling with a timezone.** A `datetime-local` value is read in the browser's own zone and
  stored as an instant; the queue compares instants, so a server in another zone is still correct.
- **Push notifications for the feed.** A sync runs on a fifteen-minute timer. Bluesky has a firehose
  and Reddit has none; polling is the honest mechanism for a loopback-only build.
- **Impressions, clicks, conversions, sentiment, and an engagement rate.** The APIs this build can reach
  expose none of them, so no figure claims them — the Analytics tab prints the reasons instead.
- **Threading outside Bluesky.** AT Protocol is the only one of the two platforms that reports a
  thread's `root` and `parent` (with content hashes), so a Reddit answer is a comment posted through
  the inbox rather than a nested reply. The composer says which it will be.
- **An inbound reader for X.** It publishes, and a sync pass still records its audience, but the mentions
  timeline needs a paid tier — so the pass reads nothing from it and says so in the code rather than
  failing the account on every tick.
- **YouTube and TikTok.** Both are audit-gated rather than impossible; their tiles say exactly what
  would have to happen before content is public.
- **A theme button.** The shell owns theming (`Layout`), so the mock's 🌓 is not duplicated.
- **Persisting the search or the tab.** The tab is URL state (`?tab=queue`, so `/posts` can deep-link
  into it) and a stale search that hides everything is a worse greeting than the full list.

## Composer AI Assistant

The body field carries the shared **AI Assist** with post-specific options: improve the post,
shorten, add hashtags, conversational, stronger opening and thread outline. The model and sampling
come from the same Chat → Parameters selection as every other AI Assist surface. The panel suite
checks that those options appear in the composer; account-level publishing still needs real
connected accounts to verify end to end.

## Tests

| Area | File |
| --- | --- |
| The catalogue: every unimplemented platform carries a reason, credential and secret specs, post limits, the destination spec, the guard | `packages/shared/src/socialPlatforms.test.ts` |
| The X client: RFC 3986 escaping, the RFC 5849 §3.4.1 signature vector, the `oob` request-token call, the PIN exchange, the identity call, JSON posting, and 403 staying `refused` | `apps/server/src/services/social/xClient.test.ts` |
| The Bluesky client: request shapes, `@`-stripping, the refusal → code map, timeout vs unreachable, inbound filtering, **thread refs (and a half-reported one dropped)**, engagement defaults | `apps/server/src/services/social/blueskyClient.test.ts` |
| The Reddit client: Basic on the token endpoint vs Bearer on the API, the required `User-Agent`, the refresh grant, the **soft refusal** (a 200 whose `errors` is non-empty), subreddit normalising | `apps/server/src/services/social/redditClient.test.ts` |
| The service: verify-before-store, encrypted at rest, masked on read, blank-secret-unchanged, the summary's coverage | `apps/server/src/services/social/socialAccountService.test.ts` |
| The publisher: one outcome per target, `partial`, the claim lock, a paused or removed account, `needs_reauth` on a refused credential, the due-rule, **a retry that skips the networks that already took it**, **a threaded Bluesky answer and the `repliedAt` stamp** | `apps/server/src/services/social/socialPublishService.test.ts` |
| The sync: dedupe per account, the due-rule, an audience snapshot only where the platform reports one, a refused credential marking the account, engagement re-read by the id publishing kept | `apps/server/src/services/social/socialSyncService.test.ts` |
| Retention: the boundary row survives, an unreadable clock survives, nothing written when nothing is old enough, the two windows really differ, **and the sweep runs at boot then daily until it is stopped** | `apps/server/src/services/social/socialRetention.test.ts` |
| Analytics: a gap stays a gap, one point is not a trend, counts are never rates, the publishing series is sparse, the limits travel with the numbers | `apps/server/src/services/social/socialAnalyticsService.test.ts` |
| The queue tick: what is due, one failure not stopping the rest, the interval, teardown | `apps/server/src/scheduler/socialScheduler.test.ts` |
| The routes: masking, the catalogue, the refusals, `enabled` must be a boolean, the draft/schedule split, the 409s, the feed's order and read flag, **no secret anywhere in the activity log** | `apps/server/src/routes/api/social.test.ts` |
| Rows, filters, KPIs and their coverage captions | `apps/web/src/components/panels/socials/socialsHelpers.test.ts` |
| The tab contract, the queue's rows, ordering and publish refusals | `apps/web/src/components/panels/socials/socialsPanelHelpers.test.ts` |
| The composer: draft ↔ payload, save vs publish strictness, the per-platform limit, the destination check | `apps/web/src/components/panels/socials/socialComposerHelpers.test.ts` |
| The connect dialog's rules: required fields, the secret rule | `apps/web/src/components/panels/socials/socialAccountEditorHelpers.test.ts` |
| The feed's derivations: the age (including an unreadable clock and a clock running fast), newest first, the unread count, the search, the reply draft | `apps/web/src/components/panels/socials/socialFeedHelpers.test.ts` |
| The analytics derivations: signed counts and their coverage captions, a single point refusing to be a line, a flat series not dividing by zero, the grid, the CSV and its download | `apps/web/src/components/panels/socials/socialAnalyticsHelpers.test.ts` |
| Panel over MSW: cards, figures, filtering, the switch's body, all four tabs, the deep link, the publish call, the feed's order and read call, the reply prefill **and the `inReplyToInboundId` it saves**, the replied chip, the analytics window switch, four axe scans | `apps/web/src/components/panels/socials/SocialsPanel.test.tsx` |
| The reads and the **cache contract**: which writes invalidate what, and that a closed analytics tab issues no request | `apps/web/src/lib/queries/social.test.tsx` |
| Placement and the badge mapping | `apps/web/src/components/layout/{navigation,navBadges}.test.ts` |
| The badge rendered in the shell | `apps/web/src/components/layout/Layout.test.tsx` |

```sh
npm test -w @lofiaistudio/shared -- src/socialPlatforms.test.ts
npm test -w @lofiaistudio/server -- src/services/social src/scheduler/socialScheduler.test.ts src/routes/api/social.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/socials src/components/layout src/lib/queries/social.test.tsx
```

The panel suite runs axe against `document.body` with the lightbox open as well as closed: the
dialog portals, and a container-scoped scan reports clean without seeing it. That second scan is
not ceremony — it found the platform `<select>` rendering with no accessible name, because the raw
element never picked up its `Field` label. The analytics scan earned its keep the same way, twice:
the heatmap's hour headers were empty `<th>`s (`empty-table-header`), and its card titles were `<h3>`
under a page `<h1>` (`heading-order`). Both are invisible in a browser and neither is an
`eslint-plugin-jsx-a11y` rule.


