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
| 2     | Tool-round contract, skill trace, honest page context                | M    | `[ ]`  |
| 3     | Actions with approval                                                | L    | `[ ]`  |
| 4     | Tool loop for every chat-capable runtime                             | L    | `[ ]`  |
| 5     | Modes, handoffs, slash commands                                      | M    | `[ ]`  |
| 6     | Docs, coverage ratchet, gates                                        | S    | `[ ]`  |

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
| Context documents in the composer (Attach is hidden until its chips render) | `[ ]` |
| Channels tab (list, transcript, reply, approvals) | `[ ]` |
| Page-context strip + "what the assistant can see" | `[ ]` |

**Exit:** a conversation in the dock is a real session that survives reload, appears in Chat
History and streams on the app-wide model, parameters and provider. The Channels and context
halves follow, and both are honest from the first commit: no figure the app cannot measure.

## Phase 2 — Contract, trace, context `[ ]`

1. `ToolRoundMessage` + `ToolCapableAdapter` + `asToolCapable` in `adapters/base.ts`; `runner.ts`
   stops depending on `Pick<OllamaAdapter, 'chatCompleteRound'>` and on `OllamaChatApiMessage`.
   `allowTools` becomes the capability probe.
2. An `onTool` seam in the loop → `tool_call` / `tool_result` frames on `/ws` → `ChatStreamCallbacks`
   → `ChatMessage.toolCalls` (already typed, already rendered by `ToolCallIndicator`).
3. `pageContext.ts`: per-view summaries from **cached reads only**, each with `sources[]` printed in
   the disclosure. `executionMode`'s "Local only" claim becomes a derivation of the selected
   provider.

**Exit:** a skill-using reply shows the real call count and rows that survive a reload; a runtime
that cannot run tools says so in words.

## Phase 3 — Actions with approval `[ ]`

A pure `toolPolicy.ts` (`STUDIO_OPERATIONS[op].writes`, `Skill.method !== 'GET'`, **all** workflow
skills, `MGMT_MUTATION_TOOL_IDS`), an `approval_request` / `tool_approval` frame pair, **fail-closed**
on timeout or a closed socket, activity rows (`agent.approval.requested|granted|skipped`) that never
carry arguments, and a run recorded with the skip reason.

**Exit:** a writing tool cannot run before a human decision; a skipped call is visible in the
transcript and the run; a lost client skips rather than strands a held call.

**Deliberately absent:** a per-agent "always allow this skill" policy. It needs a stored record, an
audit trail and a revocation story, and widening what may run unattended is not a decision this
sprint improvises.

## Phase 4 — Tool loop everywhere `[ ]`

| Step | Adapter                                                                                  | Risk                       |
| ---- | ---------------------------------------------------------------------------------------- | -------------------------- |
| 1    | Ollama re-expressed against `ToolRoundMessage` (its existing suite is the proof)         | Low                        |
| 2    | `openaiCompatible` (LM Studio, `llama.cpp --server`, vLLM) via a new `openAiToolRound()` | Medium                     |
| 3    | `cloud/openaiCompatible` — the base seven providers extend                               | Medium (wide blast radius) |
| 4    | Unsloth, once its chat surface is verified OpenAI-shaped                                 | Low                        |
| 5    | `llamaCpp` in-process (`node-llama-cpp` grammar/JSON schema)                             | High — last on purpose     |

**Exit:** an agent on each of those runtimes answers with tools and records `toolsEnabled: true`;
`docs/context/agents.md`'s "Ollama-only" paragraph is rewritten in the same change. If step 5 slips,
`asToolCapable` returns `undefined` and `toolsEnabled: false` stays true.

## Phase 5 — Modes and handoffs `[ ]`

Second opinion / Room through `groupChatService` into the dock; "Continue in Chat"
(`setCurrentSession` + navigate); "Create draft workflow"; "Save settings as a template" (the type is
a settings snapshot, so the label says so); Channels "Draft with agent"; `/summarize`, `/second`;
`/task` and `/run` as deterministic commands behind the same approval card; `/short` stated absent.

## Phase 6 — Docs and gates `[ ]`

`docs/context/assistant.md` and `docs/context/chat.md` (the Chat domain currently lives only inside
`panel-refactor-pattern.md`), a worked example there, a per-glob coverage ratchet for
`components/assistant/**`, and every gate.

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
| A-4 | `allowTools: adapter.type === 'ollama'` makes every studio action dead on four runtimes.                                                                                            | **open** — Phase 4                                                                               |
| A-5 | `ChatMessage.toolCalls` and `ToolCallIndicator` exist and have never been fed by a server frame.                                                                                    | **open** — Phase 2                                                                               |
| A-7 | The Agents panel's **Chat** action opened the deleted `ChatBox` through orchestration state (`agentChatOpen` / `selectedAgentChatId`), so it did nothing once the dock replaced it. | **closed** — the action selects the agent and opens the dock; the two dead slice fields are gone |

| A-6 | `createSession` could not tag a session, so an assistant conversation is indistinguishable from a chat. | **closed** — `createSession({ name, tags })` |
