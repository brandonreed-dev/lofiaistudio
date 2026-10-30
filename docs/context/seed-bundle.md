# Seed bundle (`defaults/`)

How a new install gets its default skills and workflows, why they are **files** rather than rows in
`db/index.ts`, and the rule that stops the bundle from overwriting a person's edits.

## Where it lives

| Concern | File |
| --- | --- |
| Where the bundle is | `apps/server/src/services/bundleDir.ts` |
| Reading and validating it | `apps/server/src/seed/bundleLoader.ts` |
| Deciding what each file does | `apps/server/src/seed/seedReconciler.ts` |
| The boot pass + activity rows | `apps/server/src/seed/importer.ts` |
| The report, as a read… and as a card | `apps/server/src/routes/api/seed.ts` (`GET /api/seed`), `panels/skills/parts/DefaultsCard.tsx` |
| The content | `defaults/{bundle.json,README.md,skills/,workflows/,models/}` |
| The skill rule reused | `apps/server/src/services/skills/skillValidator.ts` |

## Why files

The hand-written seed in `db/index.ts` covers the app's **scaffolding** — the spokesperson agent, the
starter projects, the integrations — and it runs only when a collection is empty. Content does not
belong there: adding a default skill meant editing a 900-line database module, and a shipped default
could not be read, reviewed or replaced as a document.

So content lives in `defaults/`, and a boot pass applies it. Two properties follow, and both are the
point:

- **Adding a default is adding a file.** The diff is content.
- **A bundle is optional.** No `defaults/` directory, or `LOFIAISTUDIO_BUNDLE_DIR=''`, and the Studio
  behaves exactly as it did before the feature existed.

The four legacy rows (`skill-reddit-*`, `workflow-daily-shorts`, `workflow-runtime-check`) stay in
`db/index.ts` on purpose. Bundle ids must start with `seed.` and match their filename, so *moving*
them would rename them for every existing install and leave a duplicate beside the old row.

## Resolution

| Environment | Result |
| --- | --- |
| `LOFIAISTUDIO_BUNDLE_DIR=<dir>` | that directory, if it holds `bundle.json`; otherwise nothing, with a log line |
| `LOFIAISTUDIO_BUNDLE_DIR=` (empty) | **no bundle** — the flag the test suite sets, so no suite inherits real content |
| unset | walk up for `defaults/bundle.json` (dev, built `dist/`, and the e2e smoke all find the repository's own) |

An **empty** value and an **absent** one mean different things, which is why the check is `=== ''`
rather than `!value`.

## The file format

`skills/<id>.json` and `workflows/<id>.json`, where `<id>` is the id the file claims and starts with
`seed.`. A skill is the same shape the Skills panel exports, forced to `source: 'seed'` and validated
by **the route's own `validateSkill`** — a default cannot exist that a user could not have saved. A
workflow is the native graph format; ComfyUI and n8n are refused, because importing one materialises
skills as a side effect and a file drop must not write a dozen extra rows at boot.

Two rules that catch the mistakes people actually make:

- **The id must match the filename.** Two sources of truth for one id is how a deleted default comes
  back under a second name.
- **A `skill` node may only point at a skill in the same bundle.** The store is not visible to the
  loader, and a skill node whose skill is missing records a **skip** on every run — a default that
  looks wired up and does nothing.

A file that fails any rule is **skipped with a reason**: an Activity row names the file, and
`GET /api/seed` carries the full report. A malformed bundle never stops the boot and never
half-loads.

## Reconciliation

Every imported entity's content hash is recorded in a keyed `settings.seed` record. On each boot:

| id in the store | recorded hash | outcome |
| --- | --- | --- |
| absent | absent | **imported** |
| absent | present | **removed-locally** — the row we wrote was deleted, so it stays deleted |
| present | equals the row | **updated** when the file changed, otherwise **unchanged** |
| present | differs | **kept-local-edits** — somebody edited it, so the bundle stops managing it |

The recorded hash doubles as the tombstone: it is the only way to tell "never imported" from
"imported and then deleted by the user". A hash rather than `updatedAt` because
`collectionRepository.update` does not stamp that field — the caller does — and rather than the file's
mtime because a checkout touches every file without changing any.

Editing a default in the panel is therefore permanent: the bundle stops managing that row from then
on, and `GET /api/seed` says so.

## What a boot writes

At most two kinds of Activity row, and none when nothing happened:

| Row | When |
| --- | --- |
| `seed.file.invalid` | one per skipped file, naming the file and the reason |
| `seed.bundle.applied` | once, when anything was imported or updated, with the counts |

A boot with no bundle writes nothing at all — not a log line, not a settings key.

## The current content

Twenty-six skills and six workflows, every one of them a `studio` operation or an existing HTTP skill
(see `packages/shared/src/studioOperations.ts`): the `text.*` family (`summarize`, `rewrite`,
`translate`, `extract`, `classify`, `proofread`, `redact_pii`, `diff_explain`, `outline`), `ai.ask` /
`ai.plan`, the four `studio.*` reads and writes, `board.create_task` / `board.update_task`, `calendar.*`,
`channel.post_message`, `inbox.recent`, `knowledge.search` / `knowledge.index_folder`,
`audio.transcribe`, `voice.speak` and `image.generate`. Nothing here needs ffmpeg, a vision model or an
outside account, which is what makes "zero setup" true rather than aspirational — with one deliberate
exception: **`image.generate` needs an image runtime**, and it says so in its description rather than
failing obscurely, because a user with ComfyUI running should not have to write that skill by hand.

`bundleLoader.test.ts` asserts the shipped bundle parses with **no issues** *and* that it ships a skill
for **every studio operation that can stand alone** (`text.complete` excepted, since it is the raw
prompt operation the others are built on). That is the invariant that keeps the operation table and the
shipped content describing the same feature set — a new operation now fails a test until it has a
default, which is the cheapest possible reminder.

The workflows are where the runner's newer capabilities get their first shipped example:
`runtime-health` and `ask` are the originals; `batch-summarise` (+ its body `summarise-one`) is the only
shipped use of `logic.loop`; `digest-if-anything` is the only shipped use of `logic.branch`;
`voice-memo-to-minutes` chains `model.audio.stt` into `model.text`. `workflowRunner.test.ts` runs the
last three from these *files* rather than from a fixture — the way hand-written content breaks is a
template naming a key the runner never writes, and only a real run notices that.

The bundle also carries **model weights** when you put them there (`models/<modality>/`). They are read
as a second, read-only models root — see `docs/context/models.md`, *Bundled weights*.

## Not implemented (deliberate)

- **Markdown skills.** A record needs typed fields (`configSchema`, `runInputDefaults`) that would
  need a second schema language to express.
- **ComfyUI and n8n bundles.** See above: they materialise skills as a side effect.
- **A per-install drop zone** (`<dataDir>/skills`, `<dataDir>/workflows`). The loader supports one
  root today; a second, user-owned root needs a read-only-in-panel treatment and a "detach from file"
  action first, or one skill ends up with two editable copies.
- **Re-running the import from the UI.** The status is readable (`GET /api/seed`) and shown, but the
  pass runs at boot only: a "run it now" action would need a write endpoint plus a decision about what
  a mid-session reconcile does to the `models` and `skills` collections open in other panels.

## Tests

| Area | File |
| --- | --- |
| Resolution: env, marker, empty-vs-absent, repository discovery | `apps/server/src/services/bundleDir.test.ts` |
| Parsing and every refusal, plus **this repository's own bundle parses clean** | `apps/server/src/seed/bundleLoader.test.ts` |
| The five outcomes against a real store | `apps/server/src/seed/seedReconciler.test.ts` |
| The boot pass: activity rows, silence, the status read | `apps/server/src/seed/importer.test.ts` |
| A real boot imports the defaults | `apps/server/src/e2e/smoke.e2e.test.ts` |

```sh
npm test -w @lofiaistudio/server -- src/seed src/services/bundleDir.test.ts
npm run test:e2e
```
