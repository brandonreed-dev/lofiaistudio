# Feature Backlog — v0.2.0

Each feature states the gap, the design, the files it touches, its acceptance criteria and its
risks. A feature that cannot meet its acceptance criteria ships with the honesty rule instead (a
stated absence), never with a switch that writes nothing.

---

## F10 — Desktop (Electron) — **in progress (v0.2.0)**

**Gap.** The Studio is a localhost web dashboard; there is no desktop app. Electron was a v0.1
roadmap item, deliberately deferred.

**Design.** A thin Electron shell (`apps/desktop`): the main process launches the **existing
server as a `utilityProcess` child**, waits on `/health`, and opens a hardened window on the
server's own origin. The server gains static serving of the built web app with a strict CSP
(`services/serveWeb.ts`); the per-launch token reaches the page through a `contextBridge`
preload. No telemetry, no auto-update, and `safeStorage` is not introduced (the OS keychain
already works).

**Files.** `apps/desktop/**`, `apps/server/src/services/serveWeb.ts`, `apps/web/index.html`
(fonts), `scripts/test-all.mjs`, root `tsconfig.json`.

**Acceptance.** `npm run dev -w @lofiaistudio/desktop` boots the server and opens a sandboxed,
isolated window; a packaged smoke asserts the token gate; first paint makes zero outbound
requests.

**Risk.** Medium — the native-module ABI under Electron's Node (`node-llama-cpp`,
`@napi-rs/keyring`, `onnxruntime-node`) is the one unverified step (E-3).

**Status: scaffold + privacy fixes shipped; the runtime launch and packaging are pending the
Electron binary download.** See `docs/refactor/14-electron-sprint.md`.

---

## F3 — Group-chat provider parity — **done (v0.2.0)**

**Gap (closed).** `groupChatOrchestrator` was typed to `OllamaAdapter`, so a room only worked when
Ollama was running. Each turn now resolves its own agent's model through `resolveChatTarget`; the
tool loop still needs Ollama's `chatCompleteRound`, and a turn without it records
`toolsEnabled: false`. See `08-completion.md` for the change list and the four new tests.

**Design.**

- Change the orchestrator's adapter field to a `ChatCapableAdapter` resolved once per run by the
  same `resolveChatTarget` the socket handler uses.
- Keep the agent **tool loop** Ollama-only (`runAgentToolChat`), and keep recording
  `toolsEnabled: false` for runs on other runtimes — the existing rule.
- Record one `AgentRun` per turn with `trigger: 'room'` (already implemented) and the resolved
  runtime, so the Agents panel's figures stay true.

**Files.** `groupChatOrchestrator.ts`, `websocket/groupChatHandler.ts`, `websocket/index.ts`
(resolution), `groupChatOrchestrator.test.ts`, the agent-run recorder path.

**Acceptance.** A room with a cloud provider answers; a room with an unreachable runtime refuses
with the resolver's own message; a llama.cpp room reports `toolsEnabled: false`; the existing
round-robin and judge/jury tests stay green.

**Risk.** Low — the chat handler's resolution is already tested; this reuses it.

---

## F4 — `email.needs_reply` — **done (v0.2.0)**

**Gap (closed).** The event existed with `implemented: false`; nothing could emit it. The smart-view
rule now lives in `packages/shared/src/inboxRules.ts` (one rule for the Priority tab and the event),
and `EmailAIService.classifyMessage` emits after caching — so the event costs no extra model call and
nothing classifies a mailbox in the background. See `08-completion.md`.

**Design.**

- Move the rule to `packages/shared` — today it is `smartViewForMessage` in
  `panels/inbox/inboxHelpers.ts` (`high urgency`, or an `action` tag). One rule, three readers:
  the picker, the badge and the emitter.
- Emit from `EmailSyncService` for a **newly stored** message that matches, with
  `{ messageId, accountId, subject, from, urgency, tags }`.
- **No model call in the emit path.** The rule reads what the AI already classified; a watcher
  that classified every synced message would spend the user's compute unasked.

**Files.** `packages/shared/src/inboxRules.ts` (new) + test, `inboxHelpers.ts` (re-export),
`services/email/EmailSyncService.ts`, `packages/shared/src/jobEvents.ts`
(`implemented: true`), `docs/context/jobs.md`.

**Acceptance.** A synced message matching the rule fires a listening job exactly once (dedupe on
message id); a message with no classification does not; the picker now offers the event;
`jobEvents.test.ts` still asserts "a flag is only true with a source".

**Risk.** Medium — the emit sits in the sync path, so it must never fail a sync (the
`emitJobEvent` contract already guarantees it does not reject).

---

## F1 — Cloud providers: implement, or say no

**Gap.** Nine providers are listed; four have adapters. The other five accept a key, validate it
and can never generate. There is also no `enabled` flag, so the Integrations panel has no switch.

**Design.**

| Provider | Outcome |
| --- | --- |
| `together-ai` | **Adapter** — OpenAI-compatible chat + models; extends the existing base |
| `elevenlabs` | **Adapter** — TTS (`POST /v1/text-to-speech/:voiceId`), returns audio bytes |
| `stability-ai` | **Adapter** — image generation (`/v2beta/stable-image/generate/*`), base64 response |
| `replicate` | **No adapter yet** — needs a job/polling model; the catalogue says so |
| `fal-ai` | **No adapter yet** — same reason |

- `CloudProviderConfig` gains `enabled?: boolean` (default true when absent); the catalogue gains
  `implemented: boolean`. `createCloudAdapters` filters on `enabled`.
- The Integrations panel renders the switch **only** where the flag exists, and prints “no
  adapter yet” for the two unimplemented providers instead of a Validate button that proves
  nothing about generation.

**Files.** the `CLOUD_PROVIDERS` catalogue + `types/modality.ts`,
`adapters/cloud/{togetherAi,elevenLabs,stabilityAi}.ts` + tests, `adapters/cloud/index.ts`,
`services/cloudProviderRegistry.ts`, `routes/api/cloudProviders.ts`,
`panels/integrations/{integrationHelpers,parts}`, `docs/context/integrations.md`.

**Acceptance.** Each new adapter answers its modality through `runStudioResponse`; a disabled
provider is absent from the registry; an unimplemented one never offers a switch or a Validate
that implies it can generate; keys stay encrypted and masked.

**Risk.** Medium — the image/audio paths must be exercised in the `responses.ts` dispatch, not
just in the adapter.

**Status: shipped (v0.2.0), with two additions and one bug found on the way.**

- The three planned adapters exist: `togetherAi.ts` (chat, on the shared base),
  `stabilityAi.ts` (image, `multipart` + `Accept: application/json` so the seed comes back) and
  `elevenLabs.ts` (TTS; the key rides in `xi-api-key`, and the request is addressed to a voice id
  with the model in the body).
- Two more providers were asked for and both turned out to have real OpenAI-compatible APIs, so
  both got adapters: **OpenCode** — Console (`/inference/openai/v1`) and Go (`/inference/go/v1`),
  one class parameterised by plan, sending the `User-Agent` and `x-opencode-session` header Go
  asks clients for — and **Cline** (`api.cline.bot/api/v1`), with the `X-Title`/`HTTP-Referer`
  attribution headers its docs specify. The catalogue is twelve rows, ten with adapters.
- **The bug:** `runStudioResponse` had a cloud opt-in for text, video and audio but **not for
  images**, so a registered Stability adapter was unreachable — every image request went to a
  local runtime. The image branch now takes the same opt-in, and `responses.test.ts` plus
  `image.test.ts` pin both the dispatch and the route (the panel sends its choice as `runtime`,
  which is the id the cloud lookup reads).
- `CloudProviderConfig.enabled` is honoured end to end: PUT validates it is a boolean, the
  registry drops a disabled provider, and the panel's switch writes it.
- The catalogue grew `implemented`, `baseUrl` and (for the two without adapters) `note`, which is
  what the panel renders instead of a key field. `stability-ai` no longer claims `video` and
  `together-ai` no longer claims `image`: neither adapter does that.

---

## F2 — Channels: Slack, Discord, Matrix

**Gap.** Six platforms in the union, one relay.

**Design.** Extract the contract first:

```ts
interface ChannelRelay {
  start(channel): Promise<void>;      // open the transport, begin receiving
  stop(channelId): Promise<void>;     // tear down, unref every timer/socket
  status(channelId): ChannelRelayStatus;
  send(channel, chatId, text): Promise<void>;
  discover(channel): Promise<DiscoveredChat[]>;
}
```

| Platform | Transport | Secrets | Notes |
| --- | --- | --- | --- |
| Slack | Socket Mode (`apps.connections.open` → WS) | bot `xoxb-` + app `xapp-` | works from loopback; no public URL |
| Discord | Gateway WS + `MESSAGE_CREATE` | bot token + **Message Content intent** | intents must be enabled in the app |
| Matrix | `GET /sync?since=` long poll | homeserver URL + access token + room ids | E2EE rooms unsupported — state it |
| WhatsApp | — | — | Cloud API needs a public webhook: **not available in a loopback build** |
| Teams | — | — | Bot Framework needs a public endpoint: same |

Shared loop: backoff (5 s → 10 min, ±20 % jitter), watermark advanced **after** handling, dedupe
on the platform message id, a per-platform "another consumer" mapping, `unref()`ed timers, and
teardown on shutdown beside the IMAP sockets.

**Files.** `services/channels/relay.ts` (contract + shared loop), `telegramRelay.ts` (refactor
onto it), `slackRelay.ts`, `discordRelay.ts`, `matrixRelay.ts` (+ one client each with an
injectable `fetch`/socket), `types/channels.ts` (`ChannelPlatformConfig`),
`routes/api/channels.ts` (per-platform validation), `panels/chat/parts/channels/*`,
`docs/context/channels-*.md`.

**Acceptance.** Add → Test → Save → enable, per platform; an inbound message reaches the agent
and the transcript; `respond` / `approval` / `readonly` behave as they do for Telegram; the
approval badge counts drafts; no token is ever returned; every relay test injects transport.

**Risk.** High — three protocols, three auth shapes, and long-lived sockets that must not keep
the process alive. Mitigation: the contract lands first, Telegram is refactored onto it with its
existing tests unchanged, and each new relay is added behind that contract.

**Status: all four relays shipped (v0.2.0).** The contract, Telegram refactored onto it, Slack,
Discord and Matrix; WhatsApp and Teams are stated as unavailable rather than "soon".

- `services/channels/relay.ts` holds the `ChannelRelay` contract and `BaseChannelRelay`: the retry
  ladder (5 s doubling to **10 min**), ±20 % jitter so relays do not reconnect in lockstep, an
  `unref()`ed retry timer so a pending backoff cannot hold the process open, status bookkeeping, and
  the two guards a relay must keep — never connect to another platform's channel, and never start
  without a credential. A platform subclass supplies `runSession`, `transportFor`, `test` and
  `discover`; nothing else.
- **Telegram** was refactored onto it with its own behaviour intact: a 30 s long poll, the webhook
  cleared once per connection, `retry_after` honoured, `invalid-token`/`already-polling` fatal, and
  the watermark advanced **after** handling. Its 14 relay tests still pass; the ladder test now
  pins the pure ladder (`jitterRatio: 0`) while `relay.test.ts` pins the jitter itself.
- **Slack** shipped as the first genuinely different transport: Socket Mode, two tokens (bot
  `xoxb-` for `chat.postMessage`, app `xapp-` for `apps.connections.open`), the envelope acked
  before the agent runs, our own posts and edits filtered out, and `discover` via
  `conversations.list` because Slack has no waiting-update queue. `Channel.appToken` is encrypted
  and masked exactly like `botToken`.
- The wiring is a registry now: `RELAYS` / `relayFor(platform)`, so a route, the status list and the
  boot loop all ask the same question. The add dialog reads its credential fields from
  `credentialFields(platform)` and the platform list from `IMPLEMENTED_CHANNEL_PLATFORMS`
  (`telegram`, `slack`), so nothing offers a connection that does not exist.
- **Discord** shipped on the same contract: the Gateway handshake (`HELLO` starts a heartbeat,
  `IDENTIFY` carries the intents, `READY` is the healthy pass, `INVALID_SESSION` is fatal),
  `MESSAGE_CREATE` filtered for bots and blank text, and `discover` through the guilds' text
  channels. The Message Content intent is named as the cause when text arrives empty.
- **Matrix** shipped too: `/sync` long polling with the cursor primed before the first batch (so
  history is not replayed) and saved after each one, `joined_rooms` for discovery, and a
  `homeserverUrl` stored in the clear beside an encrypted access token. E2EE rooms are documented as
  unsupported rather than half-read.
- **WhatsApp** and **Teams** are stated as unavailable rather than "soon", because their APIs need
  a public webhook that a loopback build cannot provide (`platformBlocker`).


---

## F5 — Personal API tokens + password reset

**Gap.** No token subsystem, and no way to recover an account by mail although SMTP is already
configured for Inbox.

**Design.**

- `ApiToken { id, userId, name, prefix, tokenHash, scopes[], createdAt, lastUsedAt, expiresAt? }`.
  Show the raw token **once**; store SHA-256, like sessions. Accept `Authorization: Bearer lofi_…`
  in `requireAuth` beside the session token; `lastUsedAt` is throttled so a call does not write
  on every request.
- UI: the Users lightbox's Sessions tab gains a Tokens section (create, copy once, revoke).
- Reset: `POST /api/auth/password/reset/request` → a single-use token (hashed, 30 min) mailed
  through the existing `EmailSendService`; `POST …/reset/confirm` sets the password and revokes
  every session. No account enumeration: the response is identical for an unknown address.

**Files.** `db/schema.ts` + migration `0003_api_tokens`, `services/auth/apiTokens.ts`,
`services/auth/passwordReset.ts`, `routes/api/auth.ts`, `routes/api/users.ts`,
`routes/api/authMiddleware.ts`, the Users panel, `docs/context/{auth,users}.md`.

**Acceptance.** A token authenticates a request and is refused when revoked or expired; the raw
value never appears in a read; reset mail goes through the configured SMTP account, expires, and
cannot be reused; both flows are audit-logged without the secret.

**Risk.** Medium — a second credential path is a security surface. It reuses the session
hash-at-rest pattern and the existing audit rows, and both are integration-tested.

**Status: shipped (v0.2.0), with one plan correction.**

- **No `0003_api_tokens` migration was needed**, and none was written. This store keeps entities as
  keyed-JSON rows in `collections`, so a new collection is a new *name* in the `CollectionName`
  union — sessions, users and roles all work that way. The vector index needed real DDL because it
  is large and queried by collection; tokens are as few and as small as sessions. A no-op migration
  would have been worse than none: it would claim a schema change that did not happen.
- `services/auth/apiTokens.ts`: `lofi_…` tokens, SHA-256 at rest, 12-character prefix for the list,
  `lastUsedAt` throttled to one write a minute, lazy revocation on expiry, `read`/`write` scopes.
- `requireAuth` accepts a token beside a session token (the `lofi_` prefix decides which lookup to
  run) and enforces the scope at that one choke point: a `read` token gets a 403 on any non-safe
  method, with the message naming the scopes it holds.
- `services/auth/passwordReset.ts` + `POST /api/auth/password/reset/{request,confirm}`: single-use,
  30 minutes, hashed, mailed through the Inbox's connected SMTP account via `EmailSendService`. The
  response is identical for every address; a failed send drops the token; a reset revokes every
  session **and** every API token. The stored password policy is applied before the code is spent.
- `GET/POST /api/users/:id/tokens` and `POST /api/users/:id/tokens/:tokenId/revoke`, all audited
  (`users.token.created` / `users.token.revoked` / `auth.password.reset`) with the token itself and
  its hash absent from every row.
- The Users lightbox's *Sessions & tokens* tab lists tokens by prefix, mints one, reveals the raw
  value once with a copy button, and revokes per row.
- `hashToken` moved to `services/auth/tokenHash.ts`: three credential types share it, and a test that
  stubbed the session module used to stub the hash out from under the other two.


---

## F6 — Google calendar sync

**Gap.** Microsoft (Graph) and CalDAV sync exist; Google's device-code sign-in is behind a build
flag and there is no Google calendar provider.

**Design.** Flip `EMAIL_OAUTH_DEVICE_CODE_SUPPORT.google`, add the client-secret field the
TV/limited-input flow needs, request the calendar scope, implement `GoogleCalendarProvider`
(list/create/update/delete) beside `caldavClient` and `graphCalendar`, and reuse
`calendarSyncPlan` unchanged — it is already provider-agnostic.

**Acceptance.** A Google account appears as a writable calendar after sign-in; a local edit
pushes; a remote edit pulls; a deleted remote event is removed locally unless it was edited
locally; a revoked token marks `needs_auth` with an actionable message.

**Risk.** Medium — scope review on Google's side; the provider interface is already proven twice.

**Status: shipped (v0.2.0), with one product decision worth recording.**

- `EMAIL_OAUTH_DEVICE_CODE_SUPPORT.google` is **true**, and a new
  `EMAIL_OAUTH_REQUIRES_CLIENT_SECRET` marks Google as the confidential client it is. The server takes
  the secret from the request or from `GOOGLE_OAUTH_CLIENT_SECRET`, and refuses a sign-in it cannot
  finish **before** the user is sent to a code screen.
- `services/calendar/googleCalendar.ts` is the client, and `resolveProvider` has a `google` branch
  beside `graph` and CalDAV. `calendarSyncMechanism('gmail')` is now `'google'`: Google's CalDAV
  refuses a password, so the REST API is the only path this build can take.
- **The decision:** Gmail now offers *both* sign-in methods, and the **app password stays the
default** (`defaultEmailSignInMethod` prefers it where both exist). Pushing every Gmail user through
  a Google Cloud project to connect a mailbox would be a worse first run; the OAuth option is there
  for the people who want it, and the calendar needs it either way.
- `calendarSyncPlan` was untouched, as designed — the seam held.


---

## F7 — Embeddings without an external runtime

**Gap.** `asEmbedCapable` is implemented only by Ollama and the OpenAI-compatible adapter, so a
vector index needs a server running.

**Design.**

- **transformers.js**: add an embedding family to `classifyModelDir` (`feature-extraction` models:
  `all-MiniLM-L6-v2`, `bge-*`, `nomic-embed-*`) and an `embedTexts` on the transformers adapter,
  using the models-directory convention the audio path already uses.
- **llama.cpp**: implement `embedTexts` with `LlamaEmbeddingContext` — a context separate from the
  chat context, created per model and disposed with it.
- The vector picker gains them automatically through `asEmbedCapable`; no `embedding` modality is
  added, because the capability is the contract.

**Acceptance.** `/api/vectors/models` lists an installed embedding model from either runtime; a
collection built on it indexes a folder and answers a query; an unusable model is absent from the
picker rather than listed and then failing.

**Risk.** Medium — a second llama.cpp context must respect the existing serialisation and
idle-unload watchdogs.

**Status: shipped (v0.2.0).**

- `classifyModelDir` gained an `embed` family (`BertModel`/`MPNetModel`/`NomicBertModel`, plus repo-name
  hints for checkpoints whose config says `{"model_type": "new"}`). Speech families are tested first,
  because a Whisper encoder is also a transformer encoder.
- The transformers adapter scans **two** directories: `models/audio` (stt/tts, modality `audio`) and
  `models/embeddings` (encoders, modality `text`, `type: 'embed'`). Listing encoders as *text* models is
  what makes the existing `embeddingModels` filter see them — no `embedding` modality was added.
- `embedTexts` on the transformers adapter builds a `feature-extraction` pipeline with
  `{ pooling: 'mean', normalize: true }`, and refuses a vector count that does not match the input
  count rather than indexing a document against a stranger's vector.
- `embedTexts` on llama.cpp uses a **second** model instance and `createEmbeddingContext`
  (`contextSize: 'auto'`), because the chat model is disposed by Unload and by every load of a
  different model. The load runs inside the existing `runExclusive` queue; the embedding loop runs
  outside it on its own context. `unloadModel` releases it, so Unload really frees the weights.
- A GGUF needs no special metadata to be offered as an embedder (any llama.cpp model can produce a
  vector), which matches how Ollama's models are listed; the picker's note says embedding-trained
  models work best.


---

## F8 — Documentation truth for what is not built

Small, but part of the release: remove the Inbox's "connected social account pulls" promise
(0.3), and make every `docs/context/*.md` "Not implemented" list match the panel's own copy. A
reader who arrives from a mock must find the reason, not a missing control.

---

## F9 — Socials panel

**Gap.** The roadmap promised "basic Socials functionality" (v0.3) and the sidebar had once
carried a stale `socials` breadcrumb, but no panel existed: `/posts` was a ComingSoon
placeholder and the Inbox rail's *"Add account or social feed"* opened the **email** account
modal — a promise nothing could keep. `SOCIAL_INBOX_PROVIDERS` sat in `emailProviders.ts`
declared and read by nothing.

**Design.** A panel under Inbox in the navigation, with the audience surface of the same
correspondence: connect a network, see its real state, and (in later phases) publish, read the
inbound feed and measure the audience.

The hard part is not the panel — it is **which platforms a loopback-only build can honestly
support**. The mock draws eight and offers one generic "OAuth token" field; both are wrong:

| Platform | Outcome | Why |
| --- | --- | --- |
| Bluesky | **implemented** | handle + app password: no OAuth app, no redirect URI, no review |
| Reddit | listed, no client | script-app sign-in not implemented here yet |
| X | listed, no client | posting needs a paid API tier |
| YouTube | listed, no client | `youtube.upload` needs Google's verification |
| Meta / Instagram / LinkedIn / TikTok | not possible | public HTTPS redirect URI, and Instagram needs a public media URL |

So `packages/shared/src/socialPlatforms.ts` carries the eight with `implemented` + `blocker` +
a **per-platform credential spec**, and the panel renders the server's copy. A tile that cannot
act states why, which is the `IMPLEMENTED_CHANNEL_PLATFORMS` / `CLOUD_PROVIDERS[].implemented`
shape.

**Files.** `packages/shared/src/socialPlatforms.ts` + test, `types/social.ts`,
`schemas/entities.ts` (`socialPosts`), `db/index.ts` (`CollectionName` ×4),
`services/repositories/index.ts` ×4, `services/social/{blueskyClient,socialAccountService,errors}.ts`
+ tests, `routes/api/social.ts` + test, `services/backgroundTask.ts` (see below), and the panel
folder (`SocialsPanel`, `types`, `socialsCatalog`, `socialsHelpers`, `socialAccountEditorHelpers`,
three hooks, six parts), `stores/socialsStore.ts`, `lib/queries/social.ts`, plus the nav / route /
badge / Layout wiring.

**Acceptance.** An account connects only after the platform has accepted it; the secret is
encrypted at rest, masked on read and absent from every activity row; a blank secret leaves the
stored one alone; an unimplemented platform states its reason instead of offering a form; the
sidebar badge reads the same summary the panel's KPI row does.

**Risk.** Medium — a third-party credential is a real security surface. It reuses the channels
masking rule, the `encrypt()` path and the SSRF guard (a self-hosted PDS URL is user-supplied),
and each is asserted in the service and route suites.

**Status: accounts, publishing, the inbound feed and analytics shipped.** All four tabs are real.

- The **navigation** entry is real (Tools, between Inbox and Calendar), `/posts` redirects into the
  queue, and the sidebar badge reads `SocialSummary.unreadInbound`.
- **Two platforms connect and publish: Bluesky and Reddit.** Bluesky's sign-in is a handle and an
  app password. Reddit's is a *script* app — client id/secret plus the account's credentials, and no
  redirect URI — which is what makes it reachable from loopback. Its password is used once and never
  stored; the refresh token is.
- **A post fans out per target.** Each network gets its own outcome and the status is derived from
  them, so `partial` exists as a real state rather than being rounded into a success or a failure. A
  post is **claimed** before it is sent, so two triggers cannot double-post, and a failure is
  recorded rather than silently retried.
- **The queue tick** runs every minute on `startBackgroundTask`, with a pure, fail-closed due-rule.
- **`services/backgroundTask.ts`** was extracted here. It is the sixth copy of "interval, `unref()`,
  run once immediately, log a failure and survive it" that `docs/refactor/05-duplication.md` §8
  predicted, so the helper landed with the panel that would have been the sixth copy, and
  `emailScheduler` moved onto it with its tests unchanged.
- **The composer saves before it publishes**, so the row and the network agree about the copy. It
  shows the length limit **per network**, because 300 characters reaches Bluesky and overflows a
  Reddit title at the same time.
- **Three tabs, and the tab is the URL** (`?tab=accounts|queue|feed`), so `/posts` deep-links into
  the queue.
- **The inbound feed is real and deduped.** `socialSyncScheduler` pulls on a fifteen-minute tick for
  the accounts that are **due** (`dueAccounts`: enabled, and not synced within the interval — a paused
  account is never polled), *Sync now* runs the same pass immediately, and items are deduped on
  `(accountId, platformMessageId)` so a re-delivered notification cannot appear twice. Bluesky
  supplies replies and mentions and a follower count; Reddit supplies comments and private messages
  and **no** follower count, so that panel keeps printing `—` rather than inventing a figure.
- **Engagement is re-read from the platforms, not estimated.** Publishing keeps the platform's own
  id (`externalId`) beside the URL, and each sync asks for up to 25 recent posts in one call. Bluesky
  only — a Reddit score is not the same measurement.
- **A reply is a new post.** It opens the composer seeded with the mention and that account selected,
  and the tab says plainly that it is not threaded; the platform's page is where the thread is.
- **Analytics answers three questions and refuses four.** Follower growth from recorded snapshots (a gap
  stays a gap, and one point is not a trend), top posts by summed engagement counts, and inbound volume
  by local weekday and hour. Impressions, clicks, conversions, sentiment and an engagement *rate* are
  absent from both APIs, so the payload carries `limits` and the tab prints them verbatim rather than
  quietly omitting the mock's 1.84M figure.
- **Not implemented:** threaded replies, push delivery, automatic retry, and the six platforms that need
  a public endpoint. Each is stated in `docs/context/socials.md`.
- **Socials is the seventh source in the Integrations directory** (`social:<id>` rows): its *sync* and its
  *switch* are live there, because both are real endpoints/flags, but its *form* and its *removal* stay
  here — the platform-specific editor and the "this deletes the credential" question belong to the panel
  that owns them.

**Bug found on the way (by the second axe scan).** The platform `<select>` rendered with no
accessible name: `Field` owns the `<label htmlFor>`, and only the shared `Select` primitive picks
the id up through context — a raw `<select>` inside a `Field` is unlabelled, which
`eslint-plugin-jsx-a11y` does not flag and axe's `select-name` rule does. That is the exact case
`test/axe.ts` and `ui/field.tsx` document, found the way they said it would be.

**Two more, by the analytics scan.** The heatmap's hour headers were empty `<th>`s
(`empty-table-header`) and the three analytics cards used `<h3>` straight under the page's `<h1>`
(`heading-order`). Neither is visible in a browser and neither is an eslint rule — the third and
fourth time the `document.body` scan paid for itself.

**Measured (after the X client).** shared **271 tests**; server **190 files / 2 998 tests**; web
**246 files / 2 852 tests**. Web coverage is **78.76 / 69.48 / 76.02 / 78.94**, and the floors moved with
it: the global branch floor went **69 → 69.3**, and `src/components/panels/socials/**` now has its own
per-glob ratchet (77 / 72 / 77 / 77 against a measured 77.58 / 72.02 / 77.86 / 77.81), so a regression in
any one of the four phases fails on its own. That glob covers the subfolders, which is why it reads lower
than the folder alone (88.76 / 83.38 / 82.35 / 89.20) — the drag is `hooks/` at 60.68 / 42.35 / 76.66 /
59.54, where `useSocialActions`, `useSocialFeed` and `useSocialsHotkeys` are exercised only through the
panel test. **That is the next coverage target**, and it is stated here rather than papered over.
`lib/queries/social.ts` — the I-24 gap the earlier phases kept mentioning — has a suite at last
(80 / 100 / 83.33 / 80).

**The wrap-up pass found four things worth recording**, each of which is now pinned by a test:

- **Retrying a `partial` duplicated the post.** The publisher looped over every target, so pressing
  *Retry* re-sent to the network that already had it. It now carries the `published` outcomes forward.
- **`pruneSocialHistory` had no caller** — retention was written, tested and never ran.
  `startSocialRetention()` schedules it at boot and daily.
- **`awaitingReply` could only grow**, because nothing wrote `repliedAt`. The reply link
  (`inReplyToInboundId`) is what makes the figure real, and Bluesky now threads the answer.
- **Three of the six blockers overstated their case.** YouTube and TikTok are *audit-gated* rather than
  impossible, and only Meta/LinkedIn are genuinely out of reach from loopback. X was in a fourth
  category — **reachable and merely unbuilt** — and is now **implemented**: OAuth 1.0a with a PIN
  (`oauth_callback=oob`), so no callback is ever needed. `signOAuth` reproduces the RFC 5849 §3.4.1
  vector exactly, which is how its one real bug surfaced: it signed a query string inside the URL
  instead of joining it to the parameter set, so `/2/users/me?user.fields=public_metrics` would have
  returned a 401 for a valid token.

---

## F11 — The Craft suite as an MCP integration — **in progress (v0.2.0)**

**Gap.** The Craft suite (13 ArtCraft apps plus `Craft Anything`, `TextureCraft`, `MaterialCraft` and
`SolidCraft`) ships an `mcp` subcommand on every CLI — a JSON-RPC 2.0 server over stdio, headless or
bridged to the running app. LoFi AI Studio had **no MCP client at all**, so 17 installed creative tools
were invisible to it and to every agent.

**Design.** The Studio becomes an MCP *client host*: one directory row per app (the eighth Integrations
source), one server-side session per app, and the app's tools offered to agents behind the existing
approval gate. The catalogue is a **table of verified contracts**, not one flag formula — the CLIs print
four different vocabularies (`--bridge` / `--attach` / `--connect`, `--automation-*` / `--read-root` /
`--allow-path` / none), and `craftArgv` builds each argv from its row.

**Files.** `packages/shared/src/{craftApps.ts,types/craft.ts}`, `apps/server/src/{services/craft/*,
routes/api/craft.ts,agentTools/craftTools.ts}`, `apps/web/src/components/panels/integrations/**`.
Plan and record: `docs/refactor/17-artcraft-sprint.md`.

**Acceptance.** An installed app shows as a row with its real state; Connect lists its tools; a read-only
tool answers an agent's call; a writing tool is held for approval and skipped where there is no approver
(rooms, schedules); the grants a session was started with are the only folders it can touch; and no token
ever reaches the browser.

**Risk.** Medium — it spawns third-party binaries and hands an agent document-editing tools. Mitigated by
the off-by-default flag, grants as the boundary, `read-only` as the agent default, and approval derived
from each tool's own MCP annotations (an unannotated tool counts as a write).

**Status: shipped (v0.2.0), behind `LOFIAISTUDIO_CRAFT`.** 17 contracts + `craftArgv`; the MCP client
(JSON-RPC over an injected line transport, spawned with tree kill, CLI + `instance.json` discovery, lazy
sessions); the `/api/craft` routes and the `craftTools` family behind the existing approval gate; the
eighth Integrations source with a `tools` tab; docs in `docs/context/artcraft.md`. Server 236 files /
3 652 tests, web 260 files / 3 063 tests, all green.



