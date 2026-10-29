# Chat Channels: Discord

How the Channels tab connects an agent to Discord, and the one setting to get right.

## The Gateway, and one privileged intent

Discord pushes events over a websocket the client opens *out*, so a loopback build can receive
messages without a public URL. What it cannot do without help is **read message text**:

> Developer Portal → your app → Bot → **Privileged Gateway Intents** → **Message Content**

Without that switch Discord still delivers `MESSAGE_CREATE`, but with an **empty** `content`. That
looks exactly like "the bot is connected and never answers", so the relay drops those events and
the docs name the fix rather than recording blank turns.

## The handshake

| Frame | What the relay does |
| --- | --- |
| `HELLO` (op 10) | Starts the heartbeat on `heartbeat_interval` (timer `unref()`ed), then sends `IDENTIFY` with the token and the intents |
| `READY` (op 0, `t: READY`) | The healthy pass — retries are cleared here |
| `MESSAGE_CREATE` | Handled after `READY` only; ignored from bots and for empty text |
| `RECONNECT` (op 7) | Closes, so the shared loop backs off and reconnects |
| `INVALID_SESSION` (op 9) | **Fatal**: the token or the intent is wrong, and retrying cannot fix it |

Intents sent: `GUILDS` (1), `GUILD_MESSAGES` (512), `DIRECT_MESSAGES` (4096), `MESSAGE_CONTENT`
(32768). The last one is privileged — see above.

## Discover

There is no "waiting messages" queue to read, so **Discover** lists the guilds the bot is in and
their **text** channels (type 0 — voice and forum channels cannot take a plain message) and adopts
the first. A bot invited to a server with no readable channel is told to fix that, not handed a
fabricated id.

## Not supported

- **Slash commands, buttons and modals** — they need an interactions endpoint (a public URL).
- **Threads**: a reply goes to the channel the message arrived in, not into its thread.
- **Sharding** — one shard is opened; a bot in 2,500+ guilds would need more.
