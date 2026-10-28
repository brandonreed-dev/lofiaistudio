# Feature Backlog — v0.2.0

Each feature states the gap, the design, the files it touches, its acceptance criteria and its
risks. A feature that cannot meet its acceptance criteria ships with the honesty rule instead (a
stated absence), never with a switch that writes nothing.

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

---

## F8 — Documentation truth for what is not built

Small, but part of the release: remove the Inbox's "connected social account pulls" promise
(0.3), and make every `docs/context/*.md` "Not implemented" list match the panel's own copy. A
reader who arrives from a mock must find the reason, not a missing control.


