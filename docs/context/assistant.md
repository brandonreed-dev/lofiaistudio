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
| The conversation resolver | `.../assistant/hooks/useAssistantSession.ts` |
| Header · menu · thread · Recent tab | `.../assistant/parts/**` |
| View state (open, mode, width, tab, agent, session) | `apps/web/src/stores/assistantStore.ts` |
| Streaming | `apps/web/src/components/panels/chat/hooks/useChatStream.ts` (shared) |
| Message rendering | `apps/web/src/components/chat/ChatMessage.tsx` (shared) |
| Composer | `apps/web/src/components/chat/ChatInput.tsx` (shared) |
| Trigger + `Ctrl+J` | `apps/web/src/components/layout/Layout.tsx` |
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

`useChatStream({ sessionId, agent, clearComposer, systemPrompt })` drives both surfaces:

| Option | Why the dock passes it |
| --- | --- |
| `sessionId` | the dock's own session; the panel defaults to `currentSessionId` |
| `agent` | the dock's header selection — the agent's **own system prompt** is what "Ask JAYNE" means, and its model/skills are what run |
| `clearComposer: false` | the dock owns its draft; clearing `chatStore.input` would wipe a draft in the Chat panel |

The model, parameters and provider are the **app-wide** ones (`modelStore` + `chatStore.parameters`),
so the chip in the dock and the picker in Chat are the same selection. The retired `ChatBox` kept a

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

## Not implemented (deliberate, for now)

- **Page context** ("You're on Jobs · 2 scheduled"). The page pill, the summary and the "what the
  assistant can see" disclosure are Phase 1/2; a summary is drawn only from reads the page already
  made, and a figure that cannot be measured is omitted rather than invented.
- **Action cards and approvals.** No tool call is held for a human yet, so no card is drawn. The gate,
  the frames and the audit rows are Phase 3 — until then the mockup's "I'll ask before anything that
  changes data" is **not** true of this build, and the dock claims nothing of the sort.
- **Skill trace ("Used N skills").** `ChatMessage.toolCalls` and `ToolCallIndicator` exist; the server
  emits no tool frames yet, so the indicator has nothing to render (Phase 2).
- **The Channels tab.** The list/transcript/reply surfaces are Phase 1's remainder; the full manager
  stays in Chat → Channels.
- **Second opinion / Room.** `groupChatService` already runs both; wiring them into the dock is Phase 5.
- **Slash commands.** `ChatInput`'s `/` popover offers `/clear` only; `/task` and `/run` are planned as
  deterministic client actions behind the same approval card (Phase 3/5).
- **Attach.** `ChatInput` hides the button when the surface passes no file handler, and the dock passes
  none: a picker whose result no chip renders would be a control that cannot act.
- **Clear conversation.** A dock thread is a persisted session, so "clear" would either delete history
  or duplicate the header's **New conversation**. The menu offers Export only.
- **Multi-agent modes, `Edit` on a held call, `/short`** — see the sprint document's mockup table.

## Tests

| Area | File |
| --- | --- |
| Restore validation, recent ordering, export text, frame/width, session tag | `apps/web/src/components/assistant/assistantHelpers.test.ts` |
| Dock over stubbed wire: session creation + tag, the stream body (model/provider/session/agent prompt), the panel draft untouched, no-model refusal, Recent + resume, close/Escape, axe on `document.body` | `.../assistant/AssistantDock.test.tsx` |
| The view store: defaults, persistence, clamping, the retired tab | `apps/web/src/stores/assistantStore.test.ts` |
| Session tags forwarded to the server and kept in metadata | `apps/web/src/stores/chatStore.test.ts` |
| The shared controller's options (`sessionId`, `agent`, `clearComposer`) | `apps/web/src/components/panels/chat/hooks/useChatStream.test.ts` |
| The trigger's badge and its sum | `apps/web/src/components/layout/{Layout,navBadges}.test.tsx` |

```sh
npm test -w @lofiaistudio/web -- src/components/assistant src/stores/assistantStore.test.ts
npm test -w @lofiaistudio/web -- src/components/layout src/stores/chatStore.test.ts
```

private copy of none of that, which is the bug this replaced.
