# Settings

How the Settings page stores what it edits, what each figure measures, why six of the
mock's seven sections are absent, and what the page deliberately does not offer.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/settings/SettingsPanel.tsx` |
| Panel-local types | `.../settings/types.ts` |
| Category / row / endpoint tables | `.../settings/settingsCatalog.ts` |
| Pure logic (draft, patch, dirty, reset, import, search, KPIs, diagnostics) | `.../settings/settingsHelpers.ts` |
| The one writable state (draft, save, discard, reset) | `.../settings/hooks/useSettingsDraft.ts` |
| The per-endpoint probe | `.../settings/hooks/useEndpointProbe.ts` |
| Diagnostics rows | `.../settings/hooks/useSettingsDiagnostics.ts` |
| Keyboard (`/` search · `Ctrl/Cmd+S` · Esc) | `.../settings/hooks/useSettingsHotkeys.ts` |
| Sections (appearance, runtimes, storage, cloud, about) | `.../settings/parts/sections/**` |
| Dialogs (diagnostics, export/import) | `.../settings/parts/dialogs/**` |
| View state (the open section) | `apps/web/src/stores/settingsStore.ts` |
| Reads + the one write | `apps/web/src/lib/queries/settings.ts` |
| Shared record type | `packages/shared/src/types/settings.ts` |
| Routes | `apps/server/src/routes/api/settings.ts` |
| Route | `/settings` (`routes/routePaths.ts`), nav group **Admin** |

## Stored, or only reported

This is the distinction the page is built around, and the reason it is smaller than the mock
it came from:

| Figure | Where it comes from | Writable here? |
| --- | --- | --- |
| `theme` | the settings record | **yes** |
| `runtimes.{ollama,comfyui,unsloth,unslothApiKey,qwen3Audio,openaiCompatible}` | the settings record | **yes** |
| `runtimeProcesses.<service>.{command,cwd,autoStart,restartOnCrash,healthIntervalSec}` | the settings record | **not on this page** — the Servers panel's Configure tab writes it (`docs/servers.md`). `PUT /api/settings` accepts and validates it, but this page's patch and import own three fields, so an imported config does not carry it. |
| `modelsDir` | the settings record | **yes** (an empty value means "the default") |
| `outputDir`, `dataDir`, `databaseDir`, `storePath`, `encryptionKeyPath`, the resolved `modelsDir` | `GET /api/settings/storage-paths` | no — the store cannot describe the directory it lives in, so the server reports it from its environment |
| Runtime health, versions, model counts | `GET /api/runtimes` | no |
| Host RAM, CPU and data-drive space | `GET /api/system/resources` | no |
| Cloud provider keys | the `cloudProviders` collection (via the Integrations panel) | no — **Configure** opens that panel's editor |

## What the mock's sections became

| Mock section | Outcome |
| --- | --- |
| General & Profile (studio name, environment, landing page, notifications, sound, tray) | **Absent.** No such fields exist. The one real "general" setting — the theme — is its own section. |
| Local Runtime & GPU (VRAM allocation, VRAM cap, CPU threads, max concurrency) | **Absent** as knobs. The real half of that section — the runtime endpoints — is **Runtime endpoints**, and the hardware half is a *figure* (host memory, CPU, data drive) rather than a setting. |
| Storage & Retention (cleanup days, vector threshold, WAL, backups) | **Absent.** Only `modelsDir` and the reported roots are real; there is no retention, cache or backup setting to write. |
| Privacy & Security (local-only, offline, telemetry, encryption standard) | **Absent.** Nothing is stored for any of them, and the encryption is not configurable — it is a fact about the implementation, so it is a caption in **About** rather than a switch or a score. |
| Agents & Workflows (sandbox level, isolation, timeouts, auto-approve) | **Absent.** An agent carries its own capabilities; there is no studio-wide default. |
| Voice & Audio Engine (TTS engine, sample rate, devices, latency) | **Absent.** Audio parameters live with the model in the Audio panel, where they travel with the request. |
| Advanced & Dev Tools (log level, gateway port, WS endpoint, hot reload, env vars) | **Absent.** The port and the log level come from the server's environment and are changed there. |
| Runtime endpoints · Storage locations · Cloud providers · About | **Kept**, re-sourced from what the app actually holds. |
| Four KPI cards | **Replaced** with four measured figures (below). |
| Diagnostics · Export/import · Reset · the unsaved-changes bar · the sidebar shell | **Kept**, and all real. |

**`defaultParams` was removed** rather than kept. The old page wrote
`settings.defaultParams.{text,image,audio,video}` and **nothing read them**: each generator
panel seeds its own parameters from the shared `DEFAULT_*_PARAMS` constants
(`chatStore`, `imageStore`, `videoStore`, `model3dStore`). A setting nothing consumes is the
failure `docs/agents.md` documents for `TaskSchedule.agentId`, so the field went from
`AppSettings`, from the seed and from this page — and with it the seed's
`defaultParams.chat` / `defaultParams.text` mismatch, which meant a fresh install had no text
defaults at all. An existing store keeps the leftover key, which is ignored.

## What each figure means

| Figure | Definition | Coverage rule |
| --- | --- | --- |
| Runtimes connected | `connected / total` from `/api/runtimes` | Offline runtimes are **in the denominator**, so one that stopped answering cannot hide by being left out |
| Host memory | `used / total` from `/api/system/resources`, with the CPU busy share and free bytes | VRAM is **not** shown: only ComfyUI reports it, and a host figure is not a VRAM figure |
| Data drive | `used / total` on the outputs directory's filesystem | Absent when `statfs` cannot answer → `—` and "Not reported by this platform" |
| Models on disk | Σ `modelSizeBytes` over every modality's list | Only the sizes the runtimes reported, captioned "N of M reported a size" |

A read that has not arrived is `—` with a caption saying so — never a zero, because
"0 installed" and "not read yet" are different claims.

`modelSizeBytes` moved to `packages/shared/src/modelMetadata.ts` for this: it is the same
number the Models panel shows, and a panel importing another panel's internals is how two
copies of a rule start to drift (`docs/models.md`).

## The write

`PUT /api/settings` **merges** (`{ ...current, ...patch }`), so `settingsPatchFromDraft`
sends:

- **only the fields this page owns** — `theme`, `modelsDir`, `runtimes` — and never
  `outputDir` or `cloudProviders`, which belong to the server and to the Integrations panel.
  A full-body write would silently revert them;
- **only the fields that changed**, so a save cannot undo an edit made elsewhere while the
  page was open;
- **`runtimes` whole** whenever any of its five fields changed, because the server replaces
  that object rather than merging into it — a partial patch would drop the other four.

Values are trimmed and compared trimmed, so a stray trailing space is not a change, and a save
with nothing to send does not happen at all (the Save button is disabled).

**The endpoints are read, and this is where they are set.** `runtimes.*` resolves through
`services/runtimes/endpoints.ts` as **environment → this record → the shared default**, and the
runtimes route re-points the adapters before every status read, so an edit here takes effect on
the next refresh rather than after a restart. Before that module existed the adapters were built
from environment variables alone, which made these five fields a stored intention — the failure
this page's own `defaultParams` note describes. `docs/servers.md` has the detail, including the
per-service process supervision the Servers panel configures through the same record.

`openaiCompatible` is the one endpoint with **no default**: absent means "not configured", which is
why the generic runtime makes no network call until it is pointed somewhere (`docs/servers.md`).

The page keeps a **draft**: the theme previews immediately through the shell while the stored
value waits for Save, `Ctrl/Cmd+S` saves, `Discard` reverts (including the theme), and a
refetch cannot overwrite an edit the user has started.

**The stored theme is hydrated on boot.** `useThemeSync` (`layout/hooks/useThemeSync.ts`) reads
`settings.theme` once, applies it to `appStore`, and caches it under `localai-theme` so the first
paint is already correct (`public/theme-init.js`). The header's theme button writes the same
value through `PUT /api/settings`, so a refresh and a server restart both land on the chosen
theme. **Dark is the default** — in the server seed, the store and the reset draft — rather than
`system`, which made a light OS look nothing like the design on a fresh install.

**System accent.** While the theme is `system`, Appearance offers a custom accent colour
(`settings.customTheme.accent`, a 6-digit hex value, or `null` for the built-in accent). The shell
applies it as inline `--accent`/`--accent-glow` variables and removes them when the theme leaves
`system`, so it cannot leak into Light or Dark. The server validates the hex value and stores
`null` as a real "clear".

`Reset to defaults` fills the form from the shared `DEFAULT_RUNTIME_ENDPOINTS` plus
`theme: 'system'` and clears `modelsDir` to the server's own "use the default" value. It is a
draft action — nothing is written until Save — and `outputDir` is deliberately left alone,
because the server resolves it.

## The validator

`PUT /api/settings` refuses what this page could not render: a `theme` outside the union, a
`runtimes` that is not an object of strings, an unknown field inside `runtimes`, a non-string
`modelsDir`/`outputDir`, a body that is not an object, and any **top-level key the route does
not own**. That last rule is what makes the import path safe: an imported config JSON can no
longer inject arbitrary keys into the stored record.

One rule is deliberately *not* enforced: a runtime endpoint's **URL shape**.
`new URL('localhost:11434')` throws, and refusing it would block saving a section midway
through an edit and would reject values already in an existing store, because the page writes
`runtimes` wholesale. A scheme-less endpoint cannot be fetched anyway, and **Test** is what
reports that.

### The read has to obey the write

`GET` serves the stored record reduced to the keys `PUT` accepts (`servedSettings` in
`routes/api/settings.ts`), for `runtimes` and for `runtimeProcesses`.

Without that rule the two halves disagree, and the disagreement is a lockout: a page that edits one
endpoint has to send the whole `runtimes` object back (the `PUT` merges shallowly, so sending one key would
drop its siblings), so a store holding a key this version does not know — `runtimes.whisper`, from an older
build — was echoed into every save and refused with `runtimes has no field "whisper"`, whatever the user had
actually edited. Reducing on **read** keeps the write strict (a typo is still refused rather than silently
dropped) while making the round trip closed; the stale key stays in the store, where nothing reads it.

The regression test seeds exactly that store and asserts the served record can be saved again
(`routes/api/settings.test.ts`).

## Search

One box, client-side, over a static table. Every whitespace-separated term must appear in the
row's **section name**, label, description or keywords — so "storage path" finds the storage
rows, "port" and "11434" find the Ollama endpoint, and "vram" finds nothing (which the empty
state says rather than pretending). The searchable text is derived from the same tables the
sections render, so a row cannot exist without being findable.

## Diagnostics

A dialog over the last runtime probe, the resolved paths, the host sample and the values in
the form — no new endpoint, and no score. Runtime rows are the server's own answer; the
endpoint, directory and host rows say when they are still reading. A blank endpoint is a
*warning* rather than a failure: an install with no Unsloth is a normal install.

## Test connection

Per endpoint, and unchanged from the page it replaced: a **raw `fetch`** straight to the
address the user typed, never through this app's `api()`. The target is frequently a different
origin, and `api()` would attach this app's session and launch tokens to it — a credential
leak to a third party. The only header sent is the runtime's own bearer key, and only for
Unsloth, which is also the one runtime probed at `/v1/models` (its root has no probe path and
it requires the key).

## Not implemented (deliberate)

- **Studio identity** (name, environment label, landing page) — no fields, and a landing page
  would duplicate the URL-as-source-of-truth rule in `routes/router.tsx`.
- **A version number in About.** Nothing exposes one: `/health` answers
  `{ status, timestamp }` and there is no build-time define, so a version would be a
  hard-coded string that goes stale.
- **A security score or vault level.** AES-256-GCM is a fact about the implementation, not a
  measurement (the `docs/integrations.md` precedent).
- **GPU allocation, VRAM caps, CPU threads, concurrency limits.** No runtime reads them.
- **Retention, cache limits, backups, WAL mode.** No such fields; the store is one SQLite file
  the operator can copy.
- **Telemetry switches.** There is no telemetry to switch off, so a toggle would be theatre.
- **Per-section save buttons.** One draft, one Save — the mock's own unsaved-changes bar.
- **Theme persistence outside this page.** The shell's theme button (`Layout`) changes the
  running theme without writing the record; this page is where the stored value is set.

## Tests

| Area | File |
| --- | --- |
| Draft ↔ record, the patch rules (owned-only, changed-only, `runtimes` whole, trimmed), dirty compare, reset, import sanitising, search, KPIs, diagnostics | `apps/web/src/components/panels/settings/settingsHelpers.test.ts` |
| Panel wiring: figures, sections, search, dirty/save **body**, discard, a refused save, Test, reset, diagnostics, export/import, the embedded cloud rows, axe | `apps/web/src/components/panels/settings/SettingsPanel.test.tsx` |
| Route shape, the retired `defaultParams` key, every validator branch, merge semantics | `apps/server/src/routes/api/settings.test.ts` |
| The moved `modelSizeBytes` (shared with the Models panel) | `apps/web/src/components/panels/models/modelPanelHelpers.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/settings
npm test -w @lofiaistudio/server -- src/routes/api/settings.test.ts
```

`SettingsPanel.test.tsx` drives the wire with MSW (`@/test/msw`), so the reads are the real
contract — including the cloud grid's six source reads, which is why a panel that stopped
asking for one of them fails here instead of rendering an empty section. The write is asserted
by **body**, because "the endpoints went whole and nothing else went at all" is the rule that
keeps a merged PUT from clobbering another panel's field.
