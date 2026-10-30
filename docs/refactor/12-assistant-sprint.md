# Assistant Sprint — the dock from `docs/redesign/lofi-assistant.html`

The plan for replacing the floating `ChatBox` with the assistant the mockup draws: a docked,
page-aware, tool-using agent surface that can _act_ in the Studio — and asks first.

Read with `07-refactor-plan.md` (the v0.2.0 foundation pass this builds on) and
`06-conventions.md` (the rules every phase is held to). The domain description is
`docs/context/assistant.md`, which records what exists **today** and what does not; `docs/context/chat.md`
follows in Phase 6, because the Chat panel's own domain still lives only inside
`panel-refactor-pattern.md`.

Status: `[x]` shipped · `[~]` in progress · `[ ]` not started.

| Phase | Theme                                                                | Size | Status |
| ----- | -------------------------------------------------------------------- | ---- | ------ |
| 0     | Seams: session tags, assistant store, shell wiring, retire `ChatBox` | S    | `[~]`  |
| 1     | The dock, sessions-backed                                            | M    | `[~]`  |
| 2     | Tool-round contract, skill trace, honest page context                | M    | `[x]`  |
| 3     | Actions with approval                                                | L    | `[x]`  |
| 4     | Tool loop for every chat-capable runtime                             | L    | `[x]`* |
| 5     | Modes, handoffs, slash commands                                      | M    | `[~]`  |
| 6     | Docs, coverage ratchet, gates                                        | S    | `[x]`  |

---

## Decisions this sprint is built on

| #   | Decision                                                                      | Why                                                                                                                                                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **The assistant's conversation is a real `ChatSession`**, tagged `assistant`. | The `ChatBox` thread was component state: lost on reload, invisible to History and search, and "Open in Text Panel" threw it away. A real session gets persistence, search, rename, branch and the agent-run correlation for free — one history, not two.                                          |
| D2  | **Every tool that writes is gated by an approval card.**                      | The mockup's central promise ("I'll ask before anything that sends or changes data") is the only reason a page-aware assistant that can start runtimes, write tasks and post to channels is acceptable. Today the only gate is a model-driven `confirm: true` re-call, which is not a UI approval. |
| D3  | **The trigger lives in the top bar only.**                                    | One control for one surface. The floating launcher and the `ChatBox` it opened are removed, and the notification bell's unconditional red dot (a dot backed by nothing) goes with them.                                                                                                            |
| D4  | **The tool loop stops being Ollama-only.**                                    | `allowTools` is `adapter.type === 'ollama'` today, so every action the mockup draws would be dead on llama.cpp, Unsloth and every cloud provider. Expansion is a contract change plus one adapter at a time.                                                                                       |
| D5  | **`ChatBox` is retired, not extended.**                                       | Its state model (a per-participant map in component state) cannot carry sessions, cards or a tool trace, and patching it in place leaves a 700-line component. Deletion is its own commit.                                                                                                         |

---

## Phase 0 — Seams `[~]`

| Step | State |
| --- | --- |
| `STORAGE_KEYS.assistant` (`view`, `sessionId`) | `[x]` |
| `assistantStore` — open, dock mode, width, tab, agent, session; persisted and **re-validated on read** | `[x]` |
| `createSession({ name, tags })` on `chatStore` + `chatService`, so an assistant session is identifiable in History | `[x]` |
| `useChatStream({ sessionId, agent, clearComposer, systemPrompt })` — one controller for the panel and the dock, and `sessionId` finally travels on the wire | `[x]` |
| `channelPendingApprovals` + `usePendingApprovals` — one sum for the Chat nav badge and the trigger | `[x]` |
| The Agents panel's **Chat** action opens the dock on that agent (it pointed at the deleted `ChatBox`) | `[x]` |
| `Layout`: `Ctrl+J`, top-bar trigger with a **real** badge, no floating launcher, no fake bell dot | `[x]` |
| Delete `components/chat/ChatBox.tsx` + its suite + its barrel export | `[x]` |

**Exit:** one chat implementation; the trigger opens a real dock; every number on screen has a source.

## Phase 1 — The dock `[~]`

Header (agent switcher, the shared model chip, new conversation, open in Chat, close), the tab strip
(Assistant · Recent), the hero, the thread (the shared `ChatMessage`, so markdown, copy/retry and the
tool indicator are not reimplemented), the composer (`ChatInput`), dock / float / expand with a
persisted width, and a markdown export.

| Step | State |
| --- | --- |
| Header + agent switcher + `ModelParamsChip` into the shared parameters drawer | `[x]` |
| Thread + hero + composer, streaming through `useChatStream` | `[x]` |
| Recent tab: real sessions, newest first, assistant sessions labelled, resume in the dock | `[x]` |
| Dock / float / expand, resize, persistence | `[x]` |
| Export (markdown); **clear** is the header's New conversation, not a second control | `[x]` |
| Channels tab: list, transcript, reply, Approve & send / Discard — a reader, not a second manager | `[x]` |
| Page-context strip: page + measured summary, the disclosure naming its reads, the toggle that really omits it, and the derived locality caption | `[x]` |
| Context documents in the composer (Attach is hidden until its chips render) | `[ ]` |

**Exit:** a conversation in the dock is a real session that survives reload, appears in Chat
History and streams on the app-wide model, parameters and provider. The Channels and context
halves follow, and both are honest from the first commit: no figure the app cannot measure.

## Phase 2 — Contract, trace, context `[x]`

1. `ToolRoundMessage` + `ToolRoundResult` + `ToolCapableAdapter` + `asToolCapable` in
   `adapters/base.ts`; `runner.ts` depends on the contract instead of `Pick<OllamaAdapter, …>`, and
   `OllamaAdapter` translates its own wire spelling (`tool_calls` / `tool_name`) in and out. The
   orchestrator's duck-typed `canRunToolRounds` + cast are gone: `allowTools` **is** the capability
   probe, at both chat targets.
2. An `onTool` seam in the loop → `tool_call` / `tool_result` frames on `/ws` → `ChatToolEvent` in
   `chatService` → `applyToolEvent` in `useChatStream` → `chatStore.setToolCalls` → the
   `ToolCallIndicator` that had been waiting since it was written. One PUT per reply, after the
   message itself is saved; the frames carry **no arguments**.
3. ~~`pageContext.ts`~~ **shipped in Phase 1** — see below for what is genuinely left.

**What remains for richer context** (not this sprint's): the page's focused entity (the project being
edited, the run being inspected) and a text selection — both need contracts the panels do not have yet.

**Exit met:** a skill-using reply shows the real call count, the rows survive a reload, and a runtime
that cannot answer a tool round shows nothing rather than an empty trace.

## Phase 3 — Actions with approval `[x]`

A pure `toolPolicy.ts` (`STUDIO_OPERATIONS[op].writes`, `Skill.method !== 'GET'`, **all** workflow
skills, `MGMT_MUTATION_TOOL_IDS`), an `approval_request` / `tool_approval` frame pair, **fail-closed**
on timeout or a closed socket, activity rows (`agent.approval.requested|granted|skipped`) that never
carry arguments, and a run recorded with the skip reason.

**Exit met:** a writing tool cannot run before a human decision (no approver ⇒ no run), a skipped call is
visible in the transcript (`N skipped` in the trace) and in the activity log, and a lost client skips
rather than strands a held call.

Four decisions worth recording, because each narrows what the phase's one-line brief implied:

1. **The interception is gated too.** `handleUserMgmtIntent` matched "create skill X" in the user's own
   words and wrote to the repository *before the model was asked anything* — a write path behind the
   loop's back. `managementIntentToolName` is a **dry run of the same detector** (`execute: false`), so
   the gate asks what an interception *would* do and only then lets it run. Two passes over the same
   regexes beats a second copy of them drifting.
2. **Rooms and schedules cannot approve, so they cannot write.** `runAgentToolChat` takes `approve` per
   call site; the socket supplies it, and a group room, a schedule or a task does not. A held call there
   is skipped with "This run has nothing to ask" — which is the correct outcome, not a regression: an
   unattended mutation is the thing the gate exists to prevent. The activity row and `toolsEnabled` still
   tell the truth about what the turn had.
3. **The skip reason lands on the activity row, not `AgentRun.error`.** A completed run with an `error`
   reads as a failure in the panel, and this run *succeeded* — it answered, and declined to act. So
   `agent.approval.skipped` carries the reason, the transcript's row says `skipped`, and the run stays
   `completed`.
4. **The card has no "Edit".** Editing tool arguments needs a form per tool; a button that opens one for
   two families and not the rest is the kind of promise this build does not make. Allow once, or skip.

**Deliberately absent:** a per-agent "always allow this skill" policy. It needs a stored record, an
audit trail and a revocation story, and widening what may run unattended is not a decision this
sprint improvises.

## Phase 4 — Tool loop everywhere `[x]` (step 5 deferred)

| Step | Adapter                                                                                  | Risk                       |
| ---- | ---------------------------------------------------------------------------------------- | -------------------------- |
| 1    | Ollama re-expressed against `ToolRoundMessage` (its existing suite is the proof)         | Low                        |
| 2    | `openaiCompatible` (LM Studio, `llama.cpp --server`, vLLM) via a new `openAiToolRound()` | Medium                     |
| 3    | `cloud/openaiCompatible` — the base seven providers extend                               | Medium (wide blast radius) |
| 4    | Unsloth, once its chat surface is verified OpenAI-shaped                                 | Low                        |
| 5    | `llamaCpp` in-process (`node-llama-cpp` grammar/JSON schema)                             | High — last on purpose     |

**Exit met for steps 1–4.** `asToolCapable` now answers yes for Ollama, the local OpenAI-compatible
runtime (LM Studio, `llama.cpp --server`, vLLM), Unsloth and all six OpenAI-compatible cloud providers —
so an agent on any of those runs its skills and records `toolsEnabled: true`. `agents.md`'s "Ollama-only"
paragraph was rewritten in this same change, and `adapters/toolCapability.test.ts` pins the table so a
later adapter cannot lose the method silently. **Step 5 did not ship**, exactly as the table's risk note
allowed: an in-process tool round is a JSON-schema grammar plus a parser for what the model emits, and a
half-working grammar would be worse than none (it would produce calls nobody validated). `llamaCpp`
still returns `undefined` from `asToolCapable`, so `toolsEnabled: false` there stays true — and the test
above asserts it, rather than leaving it to be discovered.

Two things the phase changed beyond the adapters:

- **`allowTools` is gone**, from `ChatTarget` and `GroupChatTarget`. It was a boolean beside the adapter
  it described, and a room's resolver could set it while handing over an adapter that could not answer a
  tool round. `asToolCapable` is the only answer now.
- **A cloud tool round discloses more.** The provider receives the agent's skill/workflow definitions on
  every round; `agents.md` records that beside the existing "Sent to <provider>" strip.

## Phase 5 — Modes and handoffs `[~]` (the handoffs shipped)

Second opinion / Room through `groupChatService` into the dock; "Continue in Chat"
(`setCurrentSession` + navigate); "Create draft workflow"; "Save settings as a template" (the type is
a settings snapshot, so the label says so); Channels "Draft with agent"; `/summarize`, `/second`;
`/task` and `/run` as deterministic commands behind the same approval card; `/short` stated absent.

**Shipped:** "Continue in Chat" (Phase 1), "Save settings as a template", and `/summarize`. The summary
lands in the composer rather than being sent — the reader edits or sends it, and nothing runs on their
behalf. `/summarize` obeys the composer's existing rule, so it appears only on a surface that passes a
handler (the dock does; the Chat panel does not).

**Not shipped, and why** — each needs a contract this build does not have, and a control that produces
nothing is worse than an honest gap:

| Item | Blocked on |
| --- | --- |
| Second opinion / `/second` | `ChatMessage` has no model attribution, so a second model's answer could not say who gave it; the honest version adds that field, a picker, and a transcript that shows two answers to one prompt |
| Room | the room store and roster live in their own panel; duplicating them in the dock would drift |
| `/run`, `/task` | a picker for which workflow/column, and a "here is what will run" step before the approval card |
| Create draft workflow | a workflow is a typed graph; "a draft from the reply" has no contract, and a row the Workflows panel cannot edit is not a draft |
| Channels "Draft with agent" | drafting is an agent run whose output is not posted — a different endpoint from the reply box's send |
| `/short` | no such workflow ships |

## Phase 6 — Docs and gates `[x]`

`docs/context/chat.md` (the Chat domain currently lived only inside `panel-refactor-pattern.md`), a
worked example there, and the remaining gates.

**Done:** `docs/context/chat.md` now exists — the session/message record, the `/ws` frame table, what a
reply can carry (content, tool trace, held call, agent attribution and the *absence* of model
attribution), which file owns which piece, the rules worth not breaking, and the test table. It is linked
from `README.md`'s Chat feature list, next to the dock's page.

The rest of this phase shipped early, in the Phase 0/1 changes that earned it: `docs/context/assistant.md`
exists and describes what is built **and** what is not, and `vite.config.ts` now carries a
`src/components/assistant/**` ratchet (82/80/81/82 against the glob's measured 83.9/80.4/81.4/82.5), so a
later phase cannot drop the context strip, the Channels tab or the session wiring out of the net.

---

## What the mockup draws that this build will not

| Mockup                                             | Here                                                                                                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `⏻ Start runtime` / "Start everything"             | **Reconnect runtimes** — `POST /api/runtimes/connect` re-probes; it launches nothing (the Image/Video/3D/Servers precedent)                                                    |
| "Monthly requests", "vault security" style figures | Absent — nothing measures per-integration traffic, and encryption is a fact, not a score                                                                                       |
| `/short` (Idea → YouTube Short)                    | Stated absent: no such workflow ships                                                                                                                                          |
| Approve / **Edit** on a held call                  | Approve / Skip first. Editing tool arguments needs a per-tool form; the button is absent rather than misleading                                                                |
| "Save as template" (a prompt)                      | **Save settings as a template** — `TextTemplate` is a provider/model/params/system-prompt snapshot                                                                             |
| **Clear conversation**                             | **New conversation** — a dock thread is a real `ChatSession`, so clearing would either delete history or duplicate the header's New button                                     |
| Attach in the composer                             | Absent until the dock renders context chips: `ChatInput` now hides the button when the surface passes no file handler, rather than opening a picker whose result nothing reads |

## Issue rows opened by this sprint

| #   | Finding                                                                                                                                                                             | State                                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A-1 | `ChatBox` was a second chat implementation: no shared model/params, no `provider` on the wire, no persistence, no tool trace.                                                       | **closed** — deleted; the dock uses `chatStore` + `useChatStream`                                |
| A-2 | `sessionId` never travelled on the chat stream request, so an agent run's `sessionId` was never recorded for a web chat.                                                            | **closed** — `ChatStreamRequest.sessionId`                                                       |
| A-3 | The top bar's notification dot was unconditional — a red dot backed by nothing.                                                                                                     | **closed** — removed (the bell links to Activity, which has no read state)                       |
| A-4 | `allowTools: adapter.type === 'ollama'` makes every studio action dead on four runtimes.                                                                                            | **closed** — Phase 4: seven runtimes answer a tool round; `llama-cpp` and `anthropic` do not, and `toolCapability.test.ts` pins both |
| A-5 | `ChatMessage.toolCalls` and `ToolCallIndicator` exist and have never been fed by a server frame.                                                                                    | **closed** — Phase 2: `onTool` → `tool_call`/`tool_result` → persisted |
| A-7 | The Agents panel's **Chat** action opened the deleted `ChatBox` through orchestration state (`agentChatOpen` / `selectedAgentChatId`), so it did nothing once the dock replaced it. | **closed** — the action selects the agent and opens the dock; the two dead slice fields are gone |

| A-6 | `createSession` could not tag a session, so an assistant conversation is indistinguishable from a chat. | **closed** — `createSession({ name, tags })` |
