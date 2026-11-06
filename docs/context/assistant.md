# Assistant (the dock)

How the assistant from `docs/redesign/lofi-assistant.html` is wired today: a docked surface over any
page whose conversation is a **real `ChatSession`**, streaming through the Chat panel's own controller.

The sprint that builds the rest of the mockup is `docs/refactor/12-assistant-sprint.md`. This page
describes what exists **now**, including what does not.

## Where it lives

| Concern | File |
| --- | --- |
| Dock root (shell-owned, not routed) | `apps/web/src/components/assistant/AssistantDock.tsx` |
| Panel-local types | `.../assistant/types.ts` |
| Tabs, dock modes, the session tag | `.../assistant/assistantCatalog.ts` |
| Pure logic (restore validation, recent list, export, frame/width) | `.../assistant/assistantHelpers.ts` |
| Page context: what each page says, and the sentence sent | `.../assistant/pageContext.ts` |
| The conversation resolver | `.../assistant/hooks/useAssistantSession.ts` |
| Header · menu · context strip · thread · Recent · Channels | `.../assistant/parts/**` |
| View state (open, mode, width, tab, agent, session, page context) | `apps/web/src/stores/assistantStore.ts` |
| Streaming | `apps/web/src/components/panels/chat/hooks/useChatStream.ts` (shared) |
| Message rendering | `apps/web/src/components/chat/ChatMessage.tsx` (shared) |
| Composer | `apps/web/src/components/chat/ChatInput.tsx` (shared) |
| Channel reads and approvals | `apps/web/src/lib/queries/channels.ts` (shared with Chat) |
| Trigger + `Ctrl+J` | `apps/web/src/components/layout/Layout.tsx` |
| The shell's counts (badges **and** page context) | `layout/hooks/useShellCounts.ts` |
| The Chat badge's sum, shared with the trigger | `layout/navBadges.ts` (`channelPendingApprovals`), `layout/hooks/usePendingApprovals.ts` |

## One conversation model, not two

The dock has **no thread of its own**. It opens a `ChatSession` tagged `assistant`
(`ASSISTANT_SESSION_TAG`), so:

- the conversation survives a reload and appears in **Chat → History**, labelled "Assistant" in the
  dock's Recent tab;
- it is searchable, renameable and branchable with the existing Chat machinery;
- **Open in Chat** is a real handoff (`setCurrentSession` + navigate), not a copy;
- the server records the session on the agent run every turn, because `sessionId` now travels on the
  chat stream request (it never did before).

`useAssistantSession` hydrates once (as the Chat panel does) and then guarantees the session exists —
creating one on first open, and replacing an id that was deleted in Chat rather than rendering an
empty thread against a session the server no longer has.

**The Chat panel's own session is never touched.** `useChatStream` takes an explicit `sessionId`, so
opening the dock does not swap what the panel is showing.

## The stream is shared, not copied

`useChatStream({ sessionId, agent, clearComposer, systemPrompt, pageContext })` drives both surfaces:

| Option | Why the dock passes it |
| --- | --- |
| `sessionId` | the dock's own session; the panel defaults to `currentSessionId` |
| `agent` | the dock's header selection — the agent's **own system prompt** is what "Ask JAYNE" means, and its model/skills are what run |
| `clearComposer: false` | the dock owns its draft; clearing `chatStore.input` would wipe a draft in the Chat panel |
| `pageContext` | the page sentence for this turn, or `null` when the strip's toggle is off |

The model, parameters and provider are the **app-wide** ones (`modelStore` + `chatStore.parameters`),
so the chip in the dock and the picker in Chat are the same selection. The retired `ChatBox` kept a
private copy of none of that: it sent `DEFAULT_TEXT_PARAMS`, no `provider`, and its own thread — the
three bugs this replaced.

## The trigger

The top bar carries one assistant button. Its badge is `channelPendingApprovals` — channel drafts
waiting for a human — from the same `usePendingApprovals()` hook the sidebar's **Chat** badge reads, so
"something needs me" cannot mean two numbers. With nothing waiting there is no badge at all.

The notification bell's old dot was **removed**: it was red unconditionally, backed by nothing. The
bell links to Activity, which has no read state, so there is no honest count to show.

`Ctrl+J` toggles the dock from anywhere; `Escape` closes its parameters overlay first, then the dock,
and skips any key a Radix menu already handled (`defaultPrevented`).

## Placement and persistence

`dock` (a fixed right column), `float` (hovering) and `full` (the whole right side). The width is
dragged from the left edge, clamped 340–720, and persisted with the mode, the tab and the selected
agent. Everything restored is re-validated: a stale tab or a width from an older layout falls back
instead of rendering nothing.

## Page context

The strip under the tabs says which page you are on and what the assistant knows about it — and it
decides, per turn, whether that sentence is sent:

| Piece | Rule |
| --- | --- |
| The pill (`📍 Jobs · 3 scheduled jobs`) | a real toggle (`aria-pressed`). Off means the prompt carries **no** page sentence — a behaviour change, not a greyed-out chip |
| The summary | built from `useShellCounts()` — the same reads the sidebar badges use, so the dock makes **no request of its own** and a figure cannot disagree with the badge beside it |
| A page with nothing measured | says so: `null` summary, not `0`. The prompt tells the model to ask rather than assume |
| The eye | a `<details>` disclosure listing the page, the summary **and the reads behind it** (`task schedules collection`, `runtime status`), plus what is *not* sent |
| The right-hand caption | derived from the selected provider: `Local only` for a local runtime, `Sent to OpenAI` for a cloud one |
| The scope sentence | when a project is in scope, the prompt names it **and** says the quoted counts are Studio-wide — both facts together, because the shell's badges are not scoped |

`pageContextFor(view, counts, { scopeLabel })` is pure and tested; `pageContextPrompt(context)` is the exact
string prepended to the user's turn, before any attached documents. `useChatStream` takes it as a per-turn
option (`pageContext`), which is what keeps the switch honest: nothing is threaded through hook state
that could be restored out of step with the toggle.

## The Channels tab

A **reader** for the relays: the list (platform, behaviour, real relay phase, pending count), one
transcript, a reply box, and the drafts held for a human with **Approve & send** / **Discard**.

It is not a second manager. Connecting, tokens, Discover and per-channel settings stay in Chat →
Channels, and the footer says so rather than offering a form that would duplicate them. The two writes
it does make are the ones its own badge points at — `POST /api/channels/:id/messages` and the approve /
reject mutations — so it is a second view of one write path.

## The skill trace ("Used N skills")

A reply that ran tools shows them. The chain, end to end:

| Leg | Where |
| --- | --- |
| The call starts and ends | `agentTools/runner.ts`'s `onTool` seam (`started` / `completed` / `failed`, with a measured duration and no arguments) |
| The frames | `websocket/chatHandler.ts` → `tool_call` / `tool_result`, tagged with the request id |
| The client | `chatService` maps both onto one `ChatToolEvent`; `useChatStream` folds them through `applyToolEvent` |
| The record | `chatStore.setToolCalls` — live rows while it runs, **one** PUT after the reply is saved |
| The render | `ToolCallIndicator`, under the assistant message |

Two rules make it honest:

- **No frame, no claim.** The trace renders what arrived, so a runtime that cannot answer a tool round
  shows nothing rather than an empty header — and `toolsEnabled: false` on the run says why.
- **No arguments.** A skill input can carry a mailbox body, and the rows are persisted; the event shape
  (`ChatToolEvent`) has no field for them.

The ⋯ menu's **Show which skills were used** hides the trace. It is a display toggle only: the calls are
recorded and persisted either way, and the item says so.

## Approvals: it asks before it writes

The dock's claim — *"I'll ask before anything that changes data"* — is true of this build, end to end:

| Leg | Where |
| --- | --- |
| The rule | `agentTools/toolPolicy.ts` — pure, total, and read from the declaration each family already has: `MGMT_MUTATION_TOOL_IDS`, `STUDIO_OPERATIONS[op].writes`, `Skill.method !== 'GET'` (absent = POST), **every** workflow |
| The gate | `runner.ts` awaits `approve` before anything the rule calls a write; a missing approver, a refusal, a throw or a timeout is a no |
| The wire | `websocket/toolApprovals.ts` → `approval_request`, answered by `tool_approval`; timeout (5 min), `close`, abort and `dispose` all settle **no** |
| The card | `components/chat/ApprovalCard.tsx`, above the composer in the dock **and** the Chat panel; reads `chatStore.pendingApproval` |
| The record | `agent.approval.requested` / `granted` / `skipped` in the Activity log, with the tool in `attributes` and no arguments |
| The trace | a refused call is a `skipped` row (`Tools: 1 skipped`), never a completion |

What the card can and cannot say:

- It names the action in the **policy's** words ("“Board task” — Add a card to the task board…"), not the
  model's. The model never gets to describe what it is about to do to you.
- It offers **Allow once** and **Skip** — no Edit (a per-tool form does not exist) and no "always allow"
  (a stored, revocable policy is more than this advance should invent).
- It never shows arguments: they are not sent. Approving is "allow this action", not "approve this text".

Two consequences worth knowing:

- **A held call stops the run**, because the loop is awaiting the answer. A lost client — a closed tab, a
  Stop, a dropped socket — skips the call rather than leaving it stranded, so nothing can be left waiting
  forever and nothing runs unattended.
- **Rooms and schedules have no card, so they cannot write.** Their held calls are skipped with
  "This run has nothing to ask". Reads, workflows-that-only-read and plain chat still work there.

## Handoffs: leaving the dock

A dock that traps a conversation is worse than no dock, so three exits are wired:

| Handoff | Where | What it really does |
| --- | --- | --- |
| **Continue in Chat** | header | `setCurrentSession(sessionId)` + navigate to the Chat view — the conversation *is* a `ChatSession`, so this is the same thread, not a copy |
| **Save settings as a template** | ⋯ menu | `chatStore.saveTemplate` — a provider/model/parameters/system-prompt snapshot (`TextTemplate`), which is why the label says *settings*; Export, directly below it, is what saves the conversation |
| **`/summarize`** | composer | `POST /api/chat/sessions/:id/summarize` and the summary goes **into the composer**, not out to the model — the reader edits or sends it |

`/summarize` follows the composer's rule: it is listed in the `/` popover **only** on a surface that
passes a handler, so the Chat panel (which does not) never shows it. `/clear` is the other entry.

## Not implemented (deliberate, for now)

Each of these is a Phase 5 item that shipped **not at all** rather than half: a control that produces
nothing is the failure this project keeps writing down.

- **Second opinion (`/second`) and Room.** Both need something the dock does not have. A second opinion
  would have to say *which model* answered, and `ChatMessage` carries no model attribution — the honest
  version needs that field, a second-model picker and a transcript that can show two answers to one
  prompt. Room needs the room store and roster in the dock; today rooms are their own panel with their
  own state, and a second implementation inside the dock would drift from it.
- **`/run` and `/task`.** The approval card exists and the gate honours it, but both commands need a
  picker (which workflow, which column) and a way to show what will run before it runs. A `/run` that
  guesses the workflow is worse than typing the panel's name.
- **Create draft workflow.** A workflow is a graph of typed nodes; "a draft from the last reply" has no
  contract to write into, and inventing one would produce a row the Workflows panel cannot edit.
- **Channels "Draft with agent".** The Channels tab's reply box is a real send; drafting means an agent
  run whose output is *not* posted, which is a different endpoint from the one the tab uses.
- **`/short`.** No such workflow ships — stated rather than offered.
- **Edit on a held call, and a per-agent "always allow".** The first needs a form per tool; the second
  needs a stored record, an audit trail and a revocation story.
- **Attach.** `ChatInput` hides the button when the surface passes no file handler, and the dock passes
  none: a picker whose result no chip renders would be a control that cannot act.
- **Clear conversation.** A dock thread is a persisted session, so "clear" would either delete history
  or duplicate the header's **New conversation**. The menu offers Export and the template snapshot.
- **A per-page selection** ("what I have highlighted"). The app has no selection contract, so the
  disclosure promises only the page and its measured summary.

## Tests

| Area | File |
| --- | --- |
| Restore validation, recent ordering, export text, frame/width, session tag | `apps/web/src/components/assistant/assistantHelpers.test.ts` |
| Page context: every measured page, the singular/plural, `null` counts, unmeasured pages, the prompt sentence | `.../assistant/pageContext.test.ts` |
| Dock over stubbed wire: session creation + tag, the stream body (model/provider/session/agent prompt/page sentence), the toggle actually omitting it, the panel draft untouched, no-model refusal, Recent + resume, the Channels tab (list, transcript, approve, reply), the derived locality caption, close/Escape, axe on `document.body` | `.../assistant/AssistantDock.test.tsx` |
| The view store: defaults, persistence, clamping, the retired tab, page context restored as a boolean | `apps/web/src/stores/assistantStore.test.ts` |
| Session tags forwarded to the server and kept in metadata | `apps/web/src/stores/chatStore.test.ts` |
| The shared controller's options (`sessionId`, `agent`, `clearComposer`, `pageContext`), and the tool frames landing on the reply with one PUT | `apps/web/src/components/panels/chat/hooks/useChatStream.test.ts` |
| The two tool frames → one event, and a foreign request id being ignored | `apps/web/src/lib/services/chatService.test.ts` |
| `applyToolEvent`: start/update, order, a failure's reason | `apps/web/src/components/chat/chatHelpers.test.ts` |
| `decideToolCall`: every family, and the arms that make each *not* a write | `apps/server/src/agentTools/toolPolicy.test.ts` |
| The broker: a no on timeout, close, abort, dispose, a lost frame and a non-boolean answer | `apps/server/src/websocket/toolApprovals.test.ts` |
| The gate: a write with no approver does not run, an interception is held, a read is not asked about | `apps/server/src/agentTools/runner.test.ts` |
| The whole round trip over a socket, and the two activity rows it leaves | `apps/server/src/websocket/chatHandler.test.ts` |
| The card: the policy's words, two answers, and it clearing itself | `apps/web/src/components/chat/ApprovalCard.test.tsx` |
| The trigger's badge and its sum | `apps/web/src/components/layout/{Layout,navBadges}.test.tsx` |

```sh
npm test -w @lofiaistudio/web -- src/components/assistant src/stores/assistantStore.test.ts
npm test -w @lofiaistudio/web -- src/components/layout src/stores/chatStore.test.ts
```
