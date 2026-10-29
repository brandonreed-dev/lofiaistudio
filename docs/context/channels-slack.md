# Chat Channels: Slack

How the Channels tab connects an agent to Slack, and why it needs two tokens.

## Socket Mode, because the app has no public URL

Slack's Events API pushes events to a **public HTTPS endpoint**. This build binds to loopback, so
that is not available. Socket Mode turns it around: the app opens a websocket *out* to Slack
after asking for a one-time URL, and Slack pushes events down that socket.

| Step | Call | Token |
| --- | --- | --- |
| Ask for a socket URL | `apps.connections.open` | **app-level** `xapp-…` (scope `connections:write`) |
| Open the websocket | — | — |
| Post a reply | `chat.postMessage` | **bot** `xoxb-…` |
| Identify the app | `auth.test` | bot token |

That is why the add dialog asks for both: pasting one into the other's field fails at connect time
with a message that reads like a revoked token.

## The frame loop

`services/channels/slackRelay.ts` stays in one socket per channel:

| Frame | What the relay does |
| --- | --- |
| `hello` | The connection works — this is the "healthy pass" that clears the error and resets backoff |
| `events_api` | **Acks first** (`{ envelope_id }`), then handles the message. Slack redelivers anything unacknowledged within three seconds, and an agent turn takes longer |
| `disconnect` | Slack is restarting; the socket closes so the shared loop reconnects with backoff |

Only `message` events with text reach the agent. Our own posts come back as events (`bot_id`) and
are ignored — answering them would be a loop — as are edits, deletions and joins (`subtype`).

## Failures that stop instead of retrying

`invalid-token`, `webhook-conflict` (Socket Mode off) and `already-polling` stop the relay: each
needs a human to change a Slack setting or paste a new token, and retrying only burns the rate
limit while the row says "retrying" instead of naming the fix. Rate limits and network errors do
retry, on the shared 5 s → 10 min ladder with ±20 % jitter.

## Discover

Telegram adopts the chat of the first waiting message. Slack has no such queue — the app has to be
*in* a conversation already — so **Discover** lists what the bot can see
(`conversations.list`) and adopts the first one: the DM somebody opened with it, or the channel it
was invited to. If the list is empty, the result says to message the app first.

## Not supported

- **Events over HTTP** (the Events API) — needs a public endpoint.
- **Slash commands and interactivity** — the same webhook requirement.
- **Threads**: a reply goes to the channel the message arrived in, not into its thread.
