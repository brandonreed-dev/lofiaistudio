# Chat Channels: Matrix

How the Channels tab connects an agent to Matrix, and what it cannot read.

## Long polling, so no public URL is needed

Matrix is the easiest transport to host here: `GET /_matrix/client/v3/sync` **long-polls**. With
`since=<cursor>&timeout=30000` the homeserver holds the request until something happens, then
answers with everything new and a `next_batch` cursor. That cursor is the relay's watermark.

| Step | Call |
| --- | --- |
| Prime | `sync?timeout=0` with no `since` — returns the current cursor, so history is not replayed |
| Poll | `sync?since=<cursor>&timeout=30000` |
| Reply | `PUT /rooms/{roomId}/send/m.room.message/{txnId}` |
| Discover | `GET /joined_rooms` |
| Identify | `GET /account/whoami` |

The cursor is saved **after** a batch is handled. A crash mid-batch replays it, and the inbound
handler's de-duplication on the event id drops the repeats — which is why the answers are not sent
twice.

## Two fields, and only one is secret

The add dialog asks for the **homeserver URL** (`https://matrix.org`) and an **access token**
(Element → Settings → Help & About → Access token). The URL is stored in the clear — it is an
address, not a credential — and the token is encrypted like every other platform's.

## What the relay will not do

- **Encrypted rooms (E2EE).** An encrypted room delivers `m.room.encrypted`, which this client
  cannot decrypt. Those rooms are skipped rather than guessed at, so an E2EE-only setup shows a
  connected channel that never answers — by design, and stated here instead of in a bug report.
- **Non-text messages.** Images, files and emoji-only events have a `body` too; only `m.text` (or a
  body with no `msgtype`) becomes a turn.
- **Room names.** `joined_rooms` returns ids only, so the transcript names the room by id.
