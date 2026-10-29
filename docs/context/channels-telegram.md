# Chat Channels: Telegram

How the Channels tab connects an agent to a chat platform, what the relay does
under the hood, and what to do when a connection is refused.

Four platforms have a relay — **Telegram** (long polling), **Slack** (Socket Mode),
**Discord** (Gateway) and **Matrix** (`/sync` long polling); each has its own page in this
directory. WhatsApp and Teams are listed as unavailable because their APIs deliver messages
through a public webhook, which a loopback build cannot provide — a permanent reason, not
"soon".

Since v0.2.0 both relays run on one contract — `services/channels/relay.ts` — so backoff,
teardown and status bookkeeping exist once:

| Piece | Where it lives |
| ----- | -------------- |
| The contract + the shared loop | `services/channels/relay.ts` (`BaseChannelRelay`) |
| Telegram's half | `services/channels/telegramRelay.ts` |
| Slack's half | `services/channels/slackRelay.ts` + `slackClient.ts` |
| Discord's half | `services/channels/discordRelay.ts` + `discordClient.ts` |
| Matrix's half | `services/channels/matrixRelay.ts` + `matrixClient.ts` |
| Which relay serves a channel | `RELAYS` / `relayFor(platform)` in `services/channels/index.ts` |

## What a channel is

A channel is a saved connection: a platform, a bot token, the agents allowed to
speak, and a **behaviour** that decides whether replies go out on their own. The
server owns the connection — the browser only ever reads channels and sends
tokens, never receives one.

| Piece | Where it lives |
| ----- | -------------- |
| Channel rows | `channels` collection (`Channel` in `packages/shared/src/types/channels.ts`) |
| Transcript | `channelMessages` — also the agent's rolling memory |
| Held drafts | `channelApprovals` |
| Poll loop | `apps/server/src/services/channels/telegramRelay.ts` |
| Storage, agent turn, approvals | `apps/server/src/services/channels/channelService.ts` |
| Routes | `apps/server/src/routes/api/channels.ts` → `/api/channels/*` |

The list response also carries `pendingApprovals` — drafts held for approval on
that channel. The sidebar's **Chat** counter sums it, so a channel waiting on a
human is visible from anywhere in the app; the Channels tab still shows the
per-channel count on its row. Inbound message totals are not exposed as a list
field: the transcript is the record, and the badge answers "does something need
me?" rather than "how much traffic is there?".

## Setting up a Telegram bot

1. Talk to **@BotFather** → `/newbot` → pick a name and a username ending in
   `bot`. BotFather replies with a token shaped `123456789:AAH…`.
2. In LoFi AI Studio → **Chat → Channels → Add channel**, paste the token, and
   press **Test connection**. The dialog shows `Connected as @your_bot` or the
   exact reason it was refused — **Save** stays disabled until the token works,
   so a typo never leaves a half-configured channel behind.
3. Give it a name, pick an agent and a behaviour, and save. Saving enables the
   channel, which starts the relay.
4. Send the bot a message in Telegram. The relay adopts that chat on first
   contact, answers it, and the exchange appears under **Transcript**.

Step 4 matters because **a bot cannot start a conversation**. Telegram only
delivers a chat to the bot once somebody has messaged it (or added it to a group
or channel).

## Why long polling, and not a webhook

The server binds to `127.0.0.1` and has no public URL, so Telegram has nowhere
to POST a webhook. The relay therefore **long-polls** `getUpdates` with a 30 s
window, exactly as the mail watcher holds an IMAP IDLE connection with polling
as its fallback.

Two consequences worth knowing:

- **Telegram allows one `getUpdates` consumer per bot token.** A second consumer
  gets `409 Conflict`, which the relay reports as *"another process is already
  polling this bot"* — not as a bad token, because sending the user to @BotFather
  would be a wild goose chase. The relay stops rather than retrying, since
  retrying makes the conflict worse.
- **A webhook blocks polling.** The relay calls `deleteWebhook` once per
  connection so a webhook left over from another tool cannot silently swallow
  every message.

The **Discover** action also calls `getUpdates`, so it runs with the relay paused
(`withRelayPaused`) — otherwise it would race the poll loop and earn the same
409. Discover deliberately does *not* advance the watermark, so the relay still
answers the message it just read.

An update is handled before the `update_id` watermark is advanced, and inbound
messages are de-duplicated on the platform message id. Telegram re-sends anything
it did not see acknowledged, so that pair is what stops a restart between
"replied" and "watermark saved" from answering the same message twice.

## Behaviours

| Behaviour | What happens |
| --------- | ------------ |
| **Respond automatically** | The agent's reply is sent as soon as it is generated. |
| **Ask approval** | The reply is drafted and held. Nothing leaves the machine until you press *Approve & send* in the Pending approvals card — where the wording is editable first. |
| **Read only** | Messages are recorded in the transcript; the agent never answers. |

The approval queue is per channel, and the row shows how many drafts are waiting.

## Replies, and what the agent sees

`channelAgentRunner` resolves the model the same way the chat panel does — the
agent's `model` through the adapter registry, narrowed to a chat-capable adapter —
so a channel can answer from a local runtime or a cloud provider without either
being special-cased. The first agent on the channel that still exists speaks; if
none do, the default text model answers with no system prompt.

The transcript *is* the agent's memory: the last messages are replayed as
conversation context. It is also the honest record — an agent that cannot answer
writes `⚠️ The agent could not answer: …` into the transcript instead of going
quiet, and a transport failure is reported on the channel row.

## The token

The bot token is a password:

- it is stored with `encrypt()` (AES-256-GCM, keyed by `KeyProvider` — see
  `docs/refactor/06-conventions.md` §4) in the `channels` collection;
- reads return **only the bot id** plus a mask (`123456789:•••`) — the id is
  public, the secret half never leaves the server;
- sending that mask back on an update is harmless: the server recognises it and
  keeps the stored ciphertext rather than overwriting it with a bullet;
- confirming *which* bot a token belongs to is what **Test connection** is for,
  not the stored value.

## Troubleshooting

| What you see | What it means |
| ------------ | ------------- |
| `invalid-token` — *"Telegram refused the token"* | The token was revoked or mistyped. Copy it again from @BotFather; it does not change unless you revoke it. |
| `already-polling` — 409 Conflict | Another process is polling this bot. Stop the other app, or make a second bot. |
| `chat-not-found` — *"No messages waiting for this bot"* | Nobody has messaged the bot yet. Send it a message, then run Discover. |
| `webhook-conflict` | A webhook is set for this bot. The relay clears it on connect; if it persists, delete it in @BotFather. |
| `rate-limited` | Telegram asked us to wait; the relay honours its `retry_after` instead of its own backoff. |
| `unreachable` / `timeout` | `api.telegram.org` could not be reached. The relay backs off and retries. |
| Nothing happens in a group | A bot in a group only sees plain messages with **privacy mode off** (@BotFather → `/setprivacy`), or as an admin. |
| A post in a Telegram *channel* is ignored | Channel posts arrive as `channel_post`, which the relay does consume — but the bot must be an administrator of that channel. |

## Tests

| Area | File |
| ---- | ---- |
| Request shapes, error mapping, abort/timeout semantics | `apps/server/src/services/channels/telegramClient.test.ts` |
| Poll loop: watermark, dedupe, backoff, fatal stops, teardown | `apps/server/src/services/channels/telegramRelay.test.ts` |
| Record / reply / hold-for-approval decisions | `apps/server/src/services/channels/channelInbound.test.ts` |
| Model resolution, system prompt, empty-reply fallback | `apps/server/src/services/channels/channelAgentRunner.test.ts` |
| Route surface with a fake Telegram API | `apps/server/src/integration/channels.integration.test.ts` |
| Web service (MSW) | `apps/web/src/lib/services/channelsService.test.ts` |
| Panel: list, approvals, transcript, add dialog | `apps/web/src/components/panels/chat/parts/channels/*.test.tsx` |

```sh
npm test -w @lofiaistudio/server -- src/services/channels
npm test -w @lofiaistudio/server -- src/integration/channels.integration.test.ts
npm test -w @lofiaistudio/web -- src/components/panels/chat/parts/channels
```

No test touches the network: the client takes an injectable `fetchImpl`, and the
service takes an injectable `createApi`.
