# Code

How the Code panel reads a workspace, what it will and will not do to a file, and why
`▶ Run` is absent.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/code/CodePanel.tsx` |
| Panel-local types | `.../code/types.ts` |
| Pure tree logic (filter, splice, counts, editable?) | `.../code/codeTreeHelpers.ts` |
| Pure buffer logic (problems, JSON tools, diff, outline, tree) | `.../code/codeEditorHelpers.ts` |
| Assistant prompts + context windowing | `.../code/codePromptHelpers.ts` |
| Domain state (tree, buffers, view) | `apps/web/src/stores/codeStore.ts` |
| Hooks (workspace, buffers, diagnostics, assistant, hotkeys) | `.../code/hooks/**` |
| Parts (header, explorer, editor, aside) | `.../code/parts/**` |
| CodeMirror host | `.../code/CodeEditor.tsx`, `apps/web/src/lib/editor/{theme,languages}.ts` |
| Workspace routes | `apps/server/src/routes/api/code.ts` |
| File classification (shared with Storage) | `apps/server/src/services/outputMimeTypes.ts`, `packages/shared/src/types/files.ts` |
| Import service (shared with Workflows) | `apps/web/src/lib/services/workflowImport.ts` |
| Route | `/code` (`routes/routePaths.ts`), nav group **Tools** |

## The workspaces

The panel browses **roots**, not one hard-coded directory. `GET /api/code/workspaces` enumerates them,
each with the project it belongs to, and the picker's list is narrowed by the Studio-wide scope:

| Workspace | Project | Serves media |
| --- | --- | --- |
| `storage:lofiaistudio`, `storage:comfyui`, `storage:unsloth` — the Storage sources' directories | `Internal`: a runtime writes them, not a project | yes, under `/api/files/:sourceId` |
| `repo:<LoFi AI Studio>` — this checkout, rooted at `dirname(bundleDir())` | the project that models the repository | **no** |

The first workspace **is** the Studio's outputs directory (`outputsDir()`), which is also the root of the
`/api/files/lofiaistudio` static mount. That is not a coincidence to rely on silently: it is what makes
the previews real, and why the other storage roots carry a `mediaUrl` while the repository does not.

`workspace` travels as a query parameter (`/tree`, `/files`, `/file`, `DELETE /file`) or a body field
(`POST /file`, `/rename`) on **every** call, so a save can never land in a root the panel is not showing.
No parameter means the first workspace, so an older client behaves exactly as it did before. A workspace
id the server does not know is a **400**, never a fall back to the default — a silent default is how a
file ends up in the wrong directory.

`GET /api/code/tree` returns the whole workspace in one request — the explorer renders the
full tree like the design does, and Quick open has to be able to find a file the user has
never expanded. The walk is bounded, and says so:

| Rule | Why |
| --- | --- |
| Depth ≤ 6, entries ≤ 2000 | A directory that has collected thousands of renders must not turn one request into a stall. The response carries `truncated`, and the explorer's footer says "showing the first entries only" — a listing that silently stops is indistinguishable from an empty folder. |
| Dotfiles, `node_modules`, `.git`, `dist`, `out`, `build` skipped | The filter the single-directory listing always had. |
| Symlinks skipped | The walk recurses; following a link could leave the workspace or loop for ever. |
| Dirs first, then by name | The order the explorer renders. |
| `GET /api/code/files?path=<dir>` | One directory, used to re-read **just** the folder that changed after a create, delete or rename. |

Each entry carries three things the panel branches on:

- **`category`** (`image` · `video` · `audio` · `model3d` · `json` · `text` · `other`),
  from the one classifier the Storage panel also uses. Source extensions are `text`, so a
  `.ts` file opens in the editor rather than being classified as unopenable.
- **`mediaUrl`** — present **only when the server can actually serve the file**, i.e. it
  sits under the static outputs mount. The panel renders an image or a media player from
  it, and says the file is not served when it is absent, instead of pointing an `<img>` at
  a URL that 404s. A repository workspace omits it for every entry, because the media mount
  does not serve that root.
- `size` / `modifiedAt`, on files only.

## The three surfaces

The editor area shows exactly one of these, and which one is **derived**, never stored:

| Surface | When | Notes |
| --- | --- | --- |
| Editor | the buffer is `text`/`json` and Changes is off | CodeMirror, one instance, state swapped per buffer |
| Diff (`± Changes`) | the buffer is `text`/`json` and Changes is on | a real line diff against `savedContent` (`diffLines`) |
| Preview | the buffer is anything else | image / video / audio / 3D / "not editable as text" |


## The editor

CodeMirror 6 stays. The design's textarea-plus-highlight-overlay editor is not rebuilt,
because the real one already provides what the mock hand-rolls: a gutter with the active
line marked, bracket and quote closing, auto-indent, Tab, undo history, comment toggling
(`Mod-/`) and search.

Two additions came with the redesign:

- **Find** is CodeMirror's own search panel (`search({ top: true })` + `searchKeymap`),
  reached from the toolbar's Find button, which focuses the editor and opens it. It does
  find *and* replace, regex and whole-word already; a second implementation would have
  been a second set of bugs.
- **Font size** (`A−` / `A+`) is real and persisted, applied through the editor's theme
  compartment (`editorTheme(isDark, { fontSize })`).

The status bar states only what the panel knows: the language from the same table the
grammar is loaded from, the caret and selection from CodeMirror, `Spaces: 2` from the
editor's own `indentUnit`, and the byte count from the buffer.

## Problems

`Problems` reads the active buffer with `jsonProblemAt`, which turns V8's two message
shapes (a byte offset, and a `line N column M` pair) into a line and a column — and
reports a problem whose message carries no position at all (Node 25's
`Unexpected token ']', "[1,2,]" is not valid JSON`) by pointing at the end of the buffer.

- The row jumps to the line, and the header's toggle carries the count.
- **The repair is deterministic when it can be.** A trailing comma is removed by
  `repairJsonProblem` and applied directly — no model in the loop, and no chance of the
  file being rewritten into something else. Only when no deterministic repair exists does
  the button hand the question to the assistant.
- **Every other language says there is no checker.** No linter or language server is
  bundled, so a `.ts` buffer reads "No checker for text files — Problems reads JSON buffers
  only" rather than a tick that would mean nothing.

### There is no `▶ Run`, and no Output tab

Running a workspace `.js` file would mean executing it with the page's own privileges — the
session token lives in `localStorage` — and this build has no sandbox to put it in. Rather
than shipping a button that quietly does something unsafe, the feature is absent, and the
design's **Output** tab is absent with it: nothing else in the panel produces output, so
the tab would have been empty.

## The right-hand column

| Tab | What it is |
| --- | --- |
| **Assistant** | a real conversation with the local text model about the open file |
| **Outline** | what the buffer declares, per language, with jump-to-line |
| **Tree** | the parsed JSON as collapsible nodes |

**The assistant is one request, not a stream.** It calls the same one-shot
`POST /api/text/complete` the Image panel's "Enhance" uses, with the model and sampling
from the shared selection (`modelStore.selectedModel.text` + `chatStore.parameters`) — the
footer is the shared `ModelParamsChip`, so the model chosen here is the model Chat, Inbox
and Calendar use. The Chat panel is the surface that streams over the WebSocket; holding a
stream open for a single answer would buy nothing.

The file is sent as context, **windowed at 12 000 characters**, cut at a line boundary,
with the number of omitted lines written into the prompt so the model can say it did not
see everything instead of guessing about the rest.

Two quick actions produce something the panel can write into the buffer, and their prompts
say so ("answer with the complete new contents … no fences"):

- **Convert to YAML** → `Replace the file`.
- **Add header comment** → `Add as header`, wrapped in the right comment marker for the
  language (`headerComment`). JSON has no comment syntax, so the panel says nothing was
  added rather than corrupting the file.

**The conversation lives in the store**, so switching to Outline and back does not wipe it.
It is session-only: nothing about a chat with a local model belongs in `localStorage`.

The **outline** is derived from the text, not from a parser, so it works on an unsaved
buffer with a syntax error in it — which is exactly when an outline is useful. Rules exist
for JSON (top-level keys plus one level of nesting), Markdown headings, Python
`def`/`class`, JS/TS declarations and CSS selectors; anything else reports that there is
nothing to outline rather than inventing entries. The **tree** is JSON-only for the same
reason, and its node count is capped so a huge run record cannot render thousands of
collapsed elements.

A non-textual file is **never fetched**: the route refuses to serve its bytes as text
(415), so the buffer is built from the tree entry's own `mediaUrl` and the preview renders
from that. That is also why a preview buffer has no content to edit, and why the status
bar's language and byte count are meaningless for one.

The diff is an LCS table, so it is capped at 1500 lines per side and **says so** when a
file exceeds it, rather than falling back to a coarser diff that would claim to be
complete.


## Cross-panel: Import to Workflows

A JSON buffer that `isImportableWorkflowJson` recognises (a native workflow, or a ComfyUI
or n8n graph) offers **Import to Workflows**. It hands the text to the Workflows panel
through `workflowsStore.requestImport` and navigates there; that panel consumes the request
in an effect and runs `lib/services/workflowImport.importWorkflowJson`, which is **the same
code its own Import button uses** — including the ComfyUI skill materialisation. The button
appears only when the importer could act on the buffer, so it never offers an import that
would end in "read-only JSON imports are discarded".

The shared format helpers (`detectFormat`, `isOrchestrationWorkflow`, the ComfyUI naming)
moved to `packages/shared/src/workflowFormat.ts` for this, with
`panels/workflows/workflowHelpers.ts` re-exporting them so the editor's call sites did not
churn — the same move `lib/keyboard.ts` and `textRuntimeParams.ts` made earlier.

## Keyboard

| Key | Action |
| --- | --- |
| `Ctrl/Cmd+P` | Quick open |
| `Ctrl/Cmd+S` | Save the active buffer |
| `Ctrl/Cmd+F` | Find (focuses the editor, then CodeMirror's search panel) |
| `Ctrl/Cmd+/` | Toggle comment (CodeMirror's `defaultKeymap`) |
| `Esc` | Quick open, else the parameters drawer |

The document-level handler bails on `defaultPrevented`, which is what stops a save from
running twice when CodeMirror's own `Mod-s` has already handled it.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/code/root` | The workspace root (shown in the header). |
| `GET /api/code/tree` | The whole workspace, nested, capped, with `truncated`. |
| `GET /api/code/files?path=` | One directory (used to refresh a single folder). |
| `GET /api/code/file?path=` | A text file's content, with its `category` and `mediaUrl`. |
| `POST /api/code/file` | Create or overwrite a file (creates parent directories). |
| `DELETE /api/code/file?path=` | Delete a file. Directories are refused. |
| `POST /api/code/rename` | Move a file; refuses an existing destination (409). |

Paths are resolved inside the workspace root, so a `..` in a query string or a body is a
400 rather than a read or write outside it.

## Not implemented (deliberate)

- **`▶ Run`, and the Output tab** (see above).
- **Folder creation and deletion.** The routes have no `mkdir`/`rmdir`, and the design asks
  for neither.
- **"Use as reference in Image".** The Image panel's reference slot takes the file's bytes;
  the existing cross-panel contract (which the Storage panel uses) registers the image in
  that panel's history and opens it. The button says **Open in Image** because that is what
  it does.
- **"Open in Audio".** There is no router-state contract for the Audio panel, so an audio
  file previews inline instead of deep-linking to a panel that would not know what to do
  with it.
- **Linting for anything but JSON.** No linter or language server is bundled.
- **Rename.** The store action and the route exist and are tested; the design has no
  affordance for it, so the panel does not offer one.
- **Renaming or deleting a directory**, and **search across files** — neither is in the
  design, and both would need routes the workspace does not have.

## Tests

| Area | File |
| --- | --- |
| Tree filter, dir splice, counts, editable rule | `apps/web/src/components/panels/code/codeTreeHelpers.test.ts` |
| JSON problems + repair, diff, outline, JSON tree | `apps/web/src/components/panels/code/codeEditorHelpers.test.ts` |
| Assistant prompts, context windowing, reply normalising | `apps/web/src/components/panels/code/codePromptHelpers.test.ts` |
| Panel wiring: explorer, tabs, toolbar, diff, problems, preview, Quick open, aside, a11y | `apps/web/src/components/panels/code/CodePanel.test.tsx` |
| Store: tree load/refresh, preview buffers, view state | `apps/web/src/stores/codeStore.test.ts` |
| Import service (shared with the Workflows panel) | `apps/web/src/lib/services/workflowImport.test.ts` |
| The handoff into the Workflows panel | `apps/web/src/components/panels/workflows/WorkflowsPanel.test.tsx` |
| Routes: traversal, caps, `mediaUrl`, CRUD | `apps/server/src/routes/api/code.test.ts` |
| Workspace routes end to end | `apps/server/src/integration/code.integration.test.ts` |
| File categories (shared with Storage) | `apps/server/src/services/outputMimeTypes.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/code
npm test -w @lofiaistudio/web -- src/stores/codeStore.test.ts
npm test -w @lofiaistudio/web -- src/lib/services/workflowImport.test.ts
npm test -w @lofiaistudio/server -- src/routes/api/code.test.ts src/integration/code.integration.test.ts
```

`CodePanel.test.tsx` stubs `CodeEditor` with a `forwardRef` textarea, so the panel's wiring
is covered without CodeMirror in jsdom — and the stub is a `forwardRef` because the real
editor is one: a plain function component would warn about the ref the surface attaches,
and the tests would then be measuring the mock.
