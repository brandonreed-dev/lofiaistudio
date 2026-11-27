# Chat

How a message becomes a reply, where its state lives, and which file owns which part. Two surfaces draw
this domain — the **Chat panel** and the **assistant dock** (`docs/context/assistant.md`) — and they share
every piece below, which is why neither has its own copy.

## The project scope

A conversation is stamped with the project it was **created** in (`projectId`, from the Studio-wide scope
at creation). The Chat panel then reads that through the scope picker in its header:

| Surface | Scoped |
| --- | --- |
| The session rail (Pinned / Today / Earlier) | yes — and its "View all N" count |
| The History tab's list, its caption and its in-place search | yes |
| The History badge on the tab strip | yes |
| The session auto-selected after a reload | yes (`hydrateFromServer` skips to the first in-scope session) |

The empty states are three different sentences on purpose: *"No conversations yet."* (nothing exists),
*"No matches."* (the search found nothing) and *"No conversations in {project}."* (the scope hid them) —
each answered by a different action, and only the middle one by typing.

An already-open session **stays open** when the scope changes — closing a conversation mid-sentence is the
worse outcome — and `ChatScopeNotice` says so above the thread: *"This conversation is in AI Clips, and the
panel is scoped to LoFi AI Studio."* with **Show AI Clips** (move the scope to where the conversation lives)
and **All projects** (stop filtering). The strip picks neither for the user, and renders nothing when the
session is in scope.

## One conversation, one record

A conversation is a `ChatSession` with `ChatMessage`s, stored server-side in the `chatSessions` /
`chatMessages` collections. The dock's thread is a session like any other, tagged `assistant`; the
Recent tab lists real sessions, and **Continue in Chat** hands one to the panel
(`setCurrentSession` + navigate) rather than copying it.

Persistence is the **store's** job, not the component's: `chatStore` owns `sessions`, `sessionMeta` and
every write. `addMessage(…, { persist: false })` exists for the streaming placeholder, and
`persistMessageUpdate` is the fire-and-forget PUT behind edits and reactions. A surface that wrote to the
API directly would be a second write path — the thing `docs/refactor/05-duplication.md` keeps removing.

## The wire

`POST /ws` with `{ type: 'chat', payload }` — `chatService.openChatStream` sends it and maps frames back
(`ChatStreamRequest` → `ChatStreamCallbacks`). The request carries the model, the **provider** (a model id
can exist on two runtimes), the `agentId`, the `sessionId`, the params, the system prompt and a
`requestId` that every reply frame echoes.

| Frame | Means |
| --- | --- |
| `token` | a chunk of the reply |
| `tool_call` / `tool_result` | a tool call started / finished (with a measured duration) |
| `approval_request` | a writing call is held until `tool_approval` answers it |
| `complete` / `error` | the reply, or why there is none |

Frames for another `requestId` are ignored — several surfaces share the socket.

## What a reply can carry

- **Content** — streamed into the placeholder, then persisted in one PUT once the message exists.
- **Tool calls** — `applyToolEvent` folds the two frames per call id; the list renders under the reply
  (`ToolCallIndicator`) and is written once with the reply. **No arguments**: a skill input can be a
  mailbox body, and these rows are persisted.
- **Approvals** — a held call stops the loop; the card above the composer answers it
  (`chatStore.answerApproval` → `sendToolApproval` on the request's own socket). Every way of not
  answering is a **no** (`docs/context/assistant.md`).
- **Agent attribution** — `agentId`, `agentName`, `agentColor` on the message, from the agent the run was
  for. This is *not* model attribution: a message cannot say which model answered, which is why "second
  opinion" is listed as blocked in the assistant sprint.

## Layout and history paging

Below `lg` the session rail is an **overlay**, not a fixed 250 px column: a phone gets the whole
width for the thread and opens *Previous chats* on demand. The rail pages **15 conversations at a
time** (pinned conversations stay visible); the History tab keeps its own in-place search.

## Memory modes

Chat memory has three explicit modes besides the window: **First message only**, **Last message
only** and **First and last message**. They apply to the *prior* turns only; the new user prompt is
always appended, so a mode can never make the model answer the previous question. The window mode
reserves one slot for the new prompt, which is why a window of 3 sends two prior turns plus the
new one. `priorMessagesForMemory` is pure and unit-tested.

## Where the pieces live

| Piece | File |
| --- | --- |
| State, persistence, templates, memory | `apps/web/src/stores/chatStore.ts` |
| HTTP + `/ws` for this domain | `apps/web/src/lib/services/chatService.ts` |
| The one controller both surfaces use | `apps/web/src/components/panels/chat/hooks/useChatStream.ts` |
| Pure helpers (context preamble, tool-event folding, code blocks) | `apps/web/src/components/chat/chatHelpers.ts` |
| Rendering a message | `apps/web/src/components/chat/ChatMessage.tsx` |
| The composer, its `/` popover and append-only context chips | `apps/web/src/components/chat/ChatInput.tsx` |
| Server side: CRUD, search, summarize | `apps/server/src/routes/api/chat.ts` |
| Server side: the stream, the tool loop, approvals | `apps/server/src/websocket/chatHandler.ts` → `agentTools/runner.ts` |

`useChatStream` takes options (`sessionId`, `agent`, `clearComposer`, `systemPrompt`, `pageContext`) so the
panel and the dock run the *same* code: the dock changes what is sent, not how.

## Rules worth not breaking

- **Nothing is invented to fill a gap.** A summary the model did not return leaves the composer untouched
  and says so; a tool trace with no frames renders nothing.
- **One write per thing.** The live tool list is local until the reply is saved; the finished list is one
  PUT (a PUT for a message the server does not have yet would 404).
- **`/` commands appear only where they act.** `ChatInput` lists a command when the surface passes its
  handler — `/clear` everywhere, `/summarize` in the dock.
- **Memory is a window over what is sent**, not a second store: `enabled && mode === 'window'` slices the
  messages handed to the stream.

## Tests

| What | Where |
| --- | --- |
| The store's writes, templates, memory, tool calls, held calls | `apps/web/src/stores/chatStore.test.ts` |
| Frames → callbacks, approval answering, a foreign request id | `apps/web/src/lib/services/chatService.test.ts` |
| Submit → stream → persist, the tool trace, a held call | `apps/web/src/components/panels/chat/hooks/useChatStream.test.ts` |
| Context preamble, tool-event folding, code blocks | `apps/web/src/components/chat/chatHelpers.test.ts` |
| The `/` popover and its commands | `apps/web/src/components/chat/ChatInput.test.tsx` |
| Rendering a message, its trace and its actions | `apps/web/src/components/chat/ChatMessage.test.tsx` |
| The stream, the run record, the tool frames, the approval round trip | `apps/server/src/websocket/chatHandler.test.ts` |
