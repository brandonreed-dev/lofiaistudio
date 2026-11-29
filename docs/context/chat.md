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

## Templates and Prompts

The **Templates** tab stores full setup snapshots — provider, model, sampling, system prompt, voice
models, summary format and memory. Clicking **Use** applies the snapshot and returns to the thread.
**New template** captures the current setup, while the pencil on a card opens an in-place editor for
the three free-text fields (name, description, system prompt); the captured runtime settings stay
untouched. The system prompt field carries the shared **AI Assist**, so a template can be rewritten
with the same local text model the rest of the panel uses. `chatStore.updateTemplate` is the single
write path and persists immediately.

The **Prompts** tab stores reusable prompt text, not a setup. **Use prompt** writes it into the
composer and returns to the thread so it can be edited before sending; the prompt menu in the composer
does the same without leaving the conversation and can save the current draft as a new prompt. The
two lists are separate stores (`chatStore.templates` and `chatStore.promptTemplates`), so a prompt can
never appear under Templates and a setup can never fill the message box.

## Tags

Tags replace the old emoji reactions. Every message has a compact tag row: existing tags render
as `#pills`, `+` opens a one-line input (Enter adds, Escape cancels), and a pill's × removes it.
`chatStore.addTag`/`removeTag` normalise the label (no leading `#`, trimmed), ignore duplicates
case-insensitively, and persist through `PUT /api/chat/sessions/:id/messages/:mid`; the server's
message allow-list includes `tags`.

The **Tags** tab (`TextTagsTab`) flattens every tagged message across the scoped conversations,
then offers a text search and one-click tag chips. Rows carry the session name, role and snippet;
clicking one selects that session and returns to the thread, and the × on a row removes the tag.
`chatTags.ts` owns the pure collection/filter logic so the tab itself only renders.

## File references

**Attach** and **Reference** are deliberately different. Attach reads a file into the transient
`contextDocs` slice; Reference sends only `(sourceId, relativePath, name)` with the turn.

- The composer's **Reference** button opens `ChatFileReferenceDialog`, which browses the real
  Storage sources/folders and only offers text/JSON files. Selections become removable chips and
  are cleared once the turn is sent.
- `useChatStream` puts the references on the outgoing user message and on the stream request.
  `ChatMessage.references` is persisted, so the transcript shows the paths that were read.
- `services/fileReferences.ts` resolves every path through `resolveInsideSource` (the same guard
  as the Storage routes), caps the turn at 8 files / 128 KB each, and folds readable contents
  into the system message. Traversal, missing files, binaries and oversized files are reported to
  the model as skipped rather than silently ignored.

## Rich media

A reply can carry media without a second message format:

- **Images** use markdown image syntax, e.g. `![A cat](/api/files/lofiaistudio/cat.png)`.
  `MarkdownRenderer` removes that syntax so it does not leave a stray `!`, and
  `ChatMediaGallery` renders the real `<img>`.
- **Video/audio** are markdown links ending in `.mp4`/`.webm`/`.mov` or
  `.mp3`/`.wav`/`.ogg`/`.m4a`/`.flac`; they become `<video controls>` / `<audio controls>`.
- **3D models** are `.glb`/`.gltf` links. The gallery lazy-loads `Model3DViewer`, so a text-only
  chat never imports model-viewer, and keeps a download link below the viewport.

`extractChatMedia` is pure and only reads markdown image/link syntax — a bare filename in prose is
not a URL. Only `http(s)`, `blob` and relative URLs are accepted, matching the link allow-list.

## Images

The composer's Attach accepts images for one turn. They travel as base64 data URLs in the stream
request and are never stored on the message. A vision-capable adapter (`openai-compatible` pointed
at `llama.cpp --server --mmproj`, OpenAI, or Anthropic) receives them on the last user message as
`image_url` / `image` content blocks; a runtime without vision keeps the plain prompt and is told
the images were attached but cannot see them. Tool rounds do not carry images in this build.

## RAG

The composer's **Knowledge** button opens `ChatRagDialog`, which lists the indexed vector
collections from Storage → Vectors. Only collections with chunks and no indexing run are
selectable. The chosen ids travel as `ragCollectionIds`; `services/chatRag.ts` queries each
collection with the current user prompt, keeps the top 5 hits, dedupes chunks across collections
and folds the excerpts into the system message. The turn is capped at 3 collections and 6,000
characters. A missing, empty or failing collection contributes nothing rather than failing the
answer, and a chat without a selection never loads the vector index.

## Thinking

Local runtimes that reason (llama-cpp reasoning models) stream their chain of thought as a
literal think block. `splitThinking` separates it from the visible answer while tokens are still
arriving; `ThinkingBlock` renders a collapsed Thinking bar (Thinking… with a spinner while
streaming) that the user opens to follow the reasoning. The full text is stored unchanged — the
llama-cpp adapter deliberately returns the `<think>` block plus the reply, so the collapsible
reasoning stays available after streaming ends instead of vanishing with the last token. Agent
turns run through the tool loop, so the tool round uses the lower-level `LlamaChat.generateResponse`
(which forwards reasoning segments and hands finished function calls back instead of running them);
the round streams the reasoning live through the loop's `onToken`, returns the block inside the
stored reply, and marks the result `streamed` so the loop does not send the text twice. The
parse is display-only and never touches the tool protocol. Copy, read-aloud, media and the
choices card all operate on the answer half.

## Subagents

An agent can delegate a scoped task to another agent it has been granted. The Configure →
Integrations section writes `Agent.subagentIds`; the chat handler resolves that allow-list to
enabled agents and gives the tool loop `_subagent_run` plus a dispatch function. The call requires
approval (it can use the subagent's own skills and integrations), and it runs through
`POST /api/agents/:id/run` rather than re-entering the loop in-process — so the subagent keeps its
own model, runtime, skills, permissions and run record.

## Multiple choice

A model can end a reply with a fenced `choices` block (2–5 short lines). `extractChoices` removes
the block from the markdown and `ChoiceCard` renders the options as buttons. Choosing one sends
that label as the next user turn through the same `useChatStream.submit` path. The instruction is
only added when the web client sends `allowChoices`, so a plain API caller's system prompt is
unchanged.

The composer's **Choices** toggle owns that flag (`chatStore.allowChoices`, default off). It is
opt-in because models over-obey: with the instruction permanently in the system prompt they append
the block to *every* reply. Toggle it on for turns that actually ask the user to pick, and the
block only appears when the model is answering that kind of question.

## Plan mode

The composer's **Plan** toggle is server-enforced, not just a prompt hint. `chatStore.planMode`
travels as `planMode` on the stream request; `chatHandler` adds `PLAN_MODE_PROMPT` to the system
message **and skips the tool branch**, so a plan turn cannot run a skill, workflow or Craft app
even when an agent is mentioned. The model is asked for a numbered plan, the decisions it needs
and what it would verify, then for approval to execute. Toggle it off to run the plan normally.

## Agent capability awareness

An agent's system message names everything it can do, not just its persona. `chatHandler` builds
`agentCapabilitiesContext` (`agentTools/agentCapabilities.ts`) for agent turns and appends it after
the agent's own prompt: its skills (name + description), workflows, Craft apps and their tools, MCP
servers and their tools, the subagents it can delegate to, and its Studio permissions
(skill/project read-write flags). The tool definitions themselves still reach the model through the
tool loop — this section is what lets it answer "what do you have access to?" and pick the right
tool on the first round instead of guessing. Descriptions are clamped (220 chars per line, ~2,400
chars total) so a heavily equipped agent cannot bloat its own system prompt.

**Unavailable integrations are named first, with the reason.** The section starts with
`Integration status`, before the long skill/workflow lists, because a truncated tail is
indistinguishable from "not there". A granted Craft app that is not connected, an MCP server that
could not start, and a disabled or uninstalled app all produce a sentence the model can relay
("WordCraft — enabled but not connected…") instead of an absent paragraph and a confident "I don't
have that tool". Only the tools `buildCraftTools` would actually expose are listed, so a
`read-only` app is never described as if it could write. The approval card's kind union includes
`craft` and `mcp`, so a held WordCraft or Unity call is labelled instead of rendering `undefined`.

The bundled llama-cpp engine also sizes its context window from the GGUF's declared
`<arch>.context_length` (floored at 4,096, capped at 32,768 by default): tool rounds document every
callable function in the prompt, and the old flat 4,096-token window could not fit a 26-skill agent's
tool table at all ("the default context shift strategy did not return a history that fits the context
size").

## Context length

Local engines allocate their context window themselves, and both surfaces can set it:

- The Parameters panel (Chat, Inbox, Calendar share `TextModelParams`) shows a **Context Length**
  slider for local providers — 4,096 to 262,144 tokens, or Auto (the engine default). It writes
  `params.contextLength` on every request.
- An agent's Configure → **Brain → Context length** writes `Agent.contextLength`; the chat handler
  puts it into `params.contextLength` for that agent's turns, so each agent can keep its own window
  (Auto = the chat's value).

The bundled llama-cpp engine resizes its context **in place** (dispose session + context, allocate at
the new size, keep the weights resident) when a request names a different window, and clamps every
request to the model's declared limit. Cloud APIs ignore the field — they manage their own context.

## Where the pieces live

| Piece | File |
| --- | --- |
| State, persistence, prompts, memory | `apps/web/src/stores/chatStore.ts` |
| HTTP + `/ws` for this domain | `apps/web/src/lib/services/chatService.ts` |
| The one controller both surfaces use | `apps/web/src/components/panels/chat/hooks/useChatStream.ts` |
| Pure helpers (context preamble, tool-event folding, code blocks) | `apps/web/src/components/chat/chatHelpers.ts` |
| Rendering a message | `apps/web/src/components/chat/ChatMessage.tsx` |
| Message tags | `apps/web/src/components/chat/MessageTags.tsx` |
| Tags tab (pure collection/filter + view) | `apps/web/src/components/panels/chat/chatTags.ts`, `parts/TextTagsTab.tsx` |
| File-reference picker | `apps/web/src/components/panels/chat/parts/ChatFileReferenceDialog.tsx` |
| Server-side reference reader | `apps/server/src/services/fileReferences.ts` |
| RAG picker + retrieval | `apps/web/src/components/panels/chat/parts/ChatRagDialog.tsx`, `apps/server/src/services/chatRag.ts` |
| Rich-media extraction + gallery | `apps/web/src/components/chat/chatMedia.ts`, `ChatMediaGallery.tsx` |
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
| The store's writes, prompts, memory, tool calls, held calls | `apps/web/src/stores/chatStore.test.ts` |
| Template cards, apply/delete, editable popup | `apps/web/src/components/panels/chat/parts/TextTemplatesTab.test.tsx` |
| Prompt library, Use fills the composer, add/delete | `apps/web/src/components/panels/chat/parts/TextPromptsTab.test.tsx` |
| Composer Prompts menu: choose/save/delete/manage | `apps/web/src/components/panels/chat/parts/ChatPromptMenu.test.tsx` |
| Tag rows, search/filter, session jump | `apps/web/src/components/panels/chat/parts/TextTagsTab.test.tsx`, `chatTags.test.ts` |
| Reference picker and server read guard | `apps/web/src/components/panels/chat/parts/ChatFileReferenceDialog.test.tsx`, `apps/server/src/services/fileReferences.test.ts` |
| Media extraction and image rendering | `apps/web/src/components/chat/chatMedia.test.ts`, `ChatMessage.test.tsx` |
| Frames → callbacks, approval answering, a foreign request id | `apps/web/src/lib/services/chatService.test.ts` |
| Submit → stream → persist, the tool trace, a held call | `apps/web/src/components/panels/chat/hooks/useChatStream.test.ts` |
| Context preamble, tool-event folding, code blocks | `apps/web/src/components/chat/chatHelpers.test.ts` |
| The `/` popover and its commands | `apps/web/src/components/chat/ChatInput.test.tsx` |
| Plan mode skips tools | `apps/server/src/websocket/chatHandler.test.ts` |
| Choices parsing and card | `apps/web/src/components/chat/chatChoices.test.ts`, `ChatMessage.test.tsx` |
| Thinking split + collapsible block | `apps/web/src/components/chat/chatThinking.test.ts`, `ChatMessage.test.tsx` |
| Image attachments and vision bodies | `apps/web/src/components/panels/chat/parts/ChatThread.test.tsx`, `apps/server/src/adapters/openaiCompatible.test.ts`, `cloud/anthropic.test.ts` |
| RAG selection and retrieval | `apps/web/src/components/panels/chat/parts/ChatRagDialog.test.tsx`, `apps/server/src/services/chatRag.test.ts` |
| Rendering a message, its trace and its actions | `apps/web/src/components/chat/ChatMessage.test.tsx` |
| The stream, the run record, the tool frames, the approval round trip | `apps/server/src/websocket/chatHandler.test.ts` |
