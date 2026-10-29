# Shipped defaults

The content a fresh Studio starts with. It is **files, not code**: adding a default skill is adding
a file here, so the diff reads as content and a reviewer can see exactly what a new install gets.

```
defaults/
  bundle.json          ← the marker file. A directory without it is not a bundle.
  skills/              ← <id>.json, one skill record per file
  workflows/           ← <id>.json — the native workflow format only
  models/              ← optional weights; gitignored by default (see "Models")
```

## Nothing here is required

If this directory is missing, the Studio behaves exactly as it did before it existed: the
hand-written seed in `db/index.ts` (agents, schedules, projects, integrations) still runs, and no
default skills or workflows are imported. A packaged install that ships no bundle is a supported
configuration, not a broken one.

## Skills — `skills/<id>.json`

One record per file, named after the id it claims (`skills/seed.text.summarize.json`), in the same
shape the Skills panel exports, with two differences from the panel's **Import**:

| | Panel import | Bundle loader |
| --- | --- | --- |
| `id` | dropped; the server assigns one | **required**, must start with `seed.`, must match the filename |
| `source` | forced to `"user"` | forced to `"seed"` |
| validation | the route's validator | the same validator |

The `seed.` prefix is the safety property: a bundle file can never overwrite a row a user created,
because it cannot name it.

```json
{
  "id": "seed.text.summarize",
  "name": "text.summarize",
  "category": "Text & language",
  "description": "Summarise text to a chosen length.",
  "cost": "Free",
  "enabled": true,
  "executionType": "studio",
  "operation": "text.complete",
  "configSchema": { "type": "object", "properties": { "prompt": { "type": "string" } }, "required": ["prompt"] },
  "runInputDefaults": { "prompt": "Summarise this in five bullets." }
}
```

`executionType` is one of `http`, `workflow`, `studio` or `internal`. `studio` means "run one
operation inside this Studio" and needs `operation` from
`packages/shared/src/studioOperations.ts` — it is the kind that needs no endpoint, no workflow and
no network, so it is what most defaults use.

Markdown skill files are **not** supported yet: the record needs typed fields (`configSchema`,
`runInputDefaults`) that would need a second schema language to express, so every default is JSON.

## Workflows — `workflows/<id>.json`

The native workflow format (`name`, `description`, `category`, `enabled`, `nodes`, `edges`).
ComfyUI and n8n graphs are **refused**: importing one materialises skills as a side effect, and a
file drop should not write a dozen extra rows at boot.

## Reconciliation — what happens on the second boot

Every imported file's content hash is recorded. On each boot:

| Situation | Result |
| --- | --- |
| the id is absent | the row is **inserted** |
| the row still has the hash we wrote | **updated** if the file changed |
| the row's content differs from ours | **left alone**, reported as `kept-local-edits` |
| the row was deleted | **not resurrected** |

So editing a default in the panel is permanent: the bundle stops managing that row from then on. The
full report is at `GET /api/seed/status`, and a file that fails validation is skipped with its
reason (the server still boots).

## Models

`models/text/*.gguf`, `models/audio/<repo>/` and `models/embeddings/<repo>/` are read as a **second,
read-only** models root beside the user's own (`modelsRootsFor(modality)`). The built-in engines scan
the user's root **first**, so a copy you downloaded shadows a bundled one with the same name.

Downloads always land in the configured models directory, never here. Deleting is the user's to do: a
file in their root is removable **even when this bundle ships the same name** (theirs is the copy the
panel listed), and `DELETE /api/models/local/:modality/:fileName` answers **409** with the reason only
for a name that exists *here alone* — the file is real, just not ours to remove. The panel marks a
shipped model "Bundled with Studio" and does not offer to delete it.

Weights are gitignored by default — a single 4-bit 7B GGUF is several GB, which does not belong in a
git history. Ship them with Git LFS or as a release artifact; the loader does not care which, because
it only reads the directory.

## Turning it off, or pointing elsewhere

- `LOFIAISTUDIO_BUNDLE_DIR=<dir>` — use another bundle (it must contain `bundle.json`).
- `LOFIAISTUDIO_BUNDLE_DIR=` (empty) — load no defaults at all. The test suite sets this so its
  assertions cannot drift with this directory's contents.
- Unset — walk up from the server's own directory for `defaults/bundle.json`.
