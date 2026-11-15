# License

How the License panel reports what this build's licence actually is, where every fact comes
from, and which parts of the design mock it deliberately does not do.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/license/LicensePanel.tsx` |
| Panel-local types | `.../license/types.ts` |
| The claim tables (editions, support channels, the absence notes) | `.../license/licenseCatalog.ts` |
| Pure logic (KPIs, the fallback, text normalising, the download blob) | `.../license/licenseHelpers.ts` |
| The one read | `.../license/hooks/useLicenseView.ts` |
| Parts (header, KPI row, editions, details, project, dialog) | `.../license/parts/**` |
| Query hook | `apps/web/src/lib/queries/license.ts` |
| The file reading | `apps/server/src/services/licenseInfo.ts` |
| Route | `apps/server/src/routes/api/license.ts` → `/api/license` |
| The shared project facts | `packages/shared/src/projectInfo.ts` (`PROJECT_INFO`) |
| Shared type | `packages/shared/src/types/license.ts` (`LicenseFacts`) |
| Route | `/license` (`routes/routePaths.ts`), nav group **Admin** |

## Reported, never stored

The panel owns **no** settings and keeps **no** store. Every fact is either read from the
repository by the server or is a fact about the project that lives in one shared table:

| Fact | Where it comes from | Writable? |
| --- | --- | --- |
| `spdx` (the licence) | the manifest's `license` field, falling back to `PROJECT_INFO.spdxLicense` | no |
| `version` | the manifest's `version` | no |
| `copyrightHolder` | **parsed from the opening line of `LICENSE`** | no |
| `licenseText`, `licensePath` | the `LICENSE` file itself | no |
| `name`, `homepageUrl` | the manifest | no |
| `repositoryUrl` | `PROJECT_INFO` — the one place the URL lives | no |
| Support channels, the commercial address, the edition copy | `licenseCatalog.ts` — panel tables | n/a |

Two rules carry the whole design:

- **A fact that could not be read is `'—'`, not a plausible value.** The server answers `null`
  for a manifest or a `LICENSE` it could not reach, and the panel prints the dash plus the
  reason. A version nobody read is exactly the kind of number this codebase refuses
  (`docs/models.md` on an unreported size; `docs/settings.md` on the version it will not invent).
- **The fallback is applied once.** `licenseFactsWithFallback` fills `spdx` and
  `repositoryUrl` from `PROJECT_INFO` when the read fails entirely — those are true of the
  project whatever is on disk — and leaves the rest `null`. No part decides this for itself.

`PROJECT_INFO` exists because the repository URL used to be a literal inside the Settings
panel's About section, and the License panel needs the same one. A second copy is how two
screens start to disagree, so the constant moved to `packages/shared` and both read it (the
`modelMetadata.ts` / `workflowFormat.ts` precedent).

## The read, and why it is on the server

`GET /api/license` → `LicenseFacts`. The browser cannot reach the repository root, and the
alternative — copying ~1 KB of MIT text into the web bundle — is a second copy of a document
that changes independently.

`services/licenseInfo.ts` walks up from its own directory (and the process's) looking for
`LICENSE`, then takes `package.json` from **beside it**. That second rule is load-bearing:
walking up for a manifest alone finds `apps/server/package.json`, which describes a workspace
package rather than the product. Every field that could not be read is `null`, and the function
never throws.

**`LOFIAISTUDIO_LICENSE_FILE`** replaces the walk-up when it is set. The desktop build ships
`LICENSE` at `<resources>/LICENSE` — beside `server/`, not above it — so a walk-up from
`resources/server/dist/services` cannot reach it; the launcher points the variable at the file.
The three states are deliberate and tested: unset means walk up (the dev and monorepo case), an
empty value means *ship no licence* (the panel prints its dash rather than guessing), and a
configured path that does not exist is reported as a miss **without** falling back to a
walk-up hit — otherwise a packaged build that lost its `LICENSE` would report the developer's
repository copy, which describes a different version of the product. When the variable is set,
the manifest is read from beside that file and never walked up for, for the same reason.

## The mock, and what happened to it

The design mock is a **pricing and sponsorship page**. This build has no pricing, no keys, no
billing and no sponsorship goal, so the panel keeps the mock's structure and refuses to draw
what the data cannot support — the rule every other redesign in this repo follows.

| Mock element | Outcome |
| --- | --- |
| Title + "Community Edition" badge | **Kept.** The badge is derived from the licence, not from a purchase |
| KPI: Active Software Tier / License Status / Local Workspaces / Monthly Support Contribution | **Re-sourced** into four provable figures (below). "Monthly support contribution $0/mo" has no source |
| Tier cards: Community $0 / **Pro $19/mo** / Enterprise "Custom" | Community **kept and re-sourced**; Enterprise **kept** as *by arrangement*; **Pro absent** — there is no Pro build, and a price the repo cannot charge is a claim |
| "Unlimited ComfyUI nodes", "ChromaDB, Qdrant & SQLite", "Discord" | **Corrected**: nothing is metered, the vector feature is **one local SQLite index** (`docs/vectors.md`), and there is no Discord invite in the repo |
| Enterprise "RBAC & SSO", "dual-licensing" | **Trimmed.** Local accounts and the role matrix exist; **SSO is explicitly not implemented** (`docs/auth.md`), and the LICENSE grants no dual licence |
| Support buttons (Patreon / Buy Coffee / GitHub Sponsor / PayPal) | **Three real ones kept**; GitHub Sponsors absent — there is no such page for this repository |
| "Current License Identifier: LOFI-MIT-…", Issued To, Issue Date, Expires, Telemetry | **Re-sourced**: SPDX id, the holder parsed from the file, "perpetual" (true of MIT), the real resolved path, and the no-telemetry fact. The **serial and the issue date are invented** |
| Offline `.lic` file verification box | **Absent** — nothing reads or verifies a `.lic` file |
| Stars / forks / contributors | **Absent** — reading them would mean this app calling GitHub, and it makes no outbound request you did not configure |
| Sponsorship goal progress | **Absent** — nothing measures it |
| Quick links: GitHub / Discord / "License FAQs" | Repository **kept**; Discord absent; the third becomes the in-app licence text |
| Modals: MIT text / Activate Key / Sponsor / Contact Sales | **MIT text dialog kept** (Copy + Download); Activate Key **absent**; Sponsor becomes the support card; Contact Sales becomes the existing `mailto:` (the mock's form has no destination) |
| Shell chrome (sidebar, Ctrl-K, bell, theme, "+ Activate Key" in the topbar) | **Out of scope** — the shell owns these (`Layout`, `CommandPalette`) |

## What each figure means

| Figure | Value | What it is |
| --- | --- | --- |
| Licence | the SPDX id (`MIT`) | from the manifest; the full text ships in the repo |
| Edition | `Community` | a **constant**: the build ships one edition and no code path could select another. If a second ever ships, `licenseKpis` is the line that changes |
| Build | the manifest version, or `—` | `—` when the manifest could not be read, with the reason in the caption |
| Outbound traffic | `None` | no telemetry or analytics; requests go only to the services you configure or ask it to reach |

There is **no progress bar** on any of them: none has a denominator, and a bar drawn against
nothing is the failure the Models and Jobs panels document.

## The sections

| Section | What it shows |
| --- | --- |
| Header | *Commercial enquiries* (`mailto:`), *View MIT licence*, *Support the project* (scrolls to and focuses the support buttons) |
| KPI row | The four figures above, each with its own caption |
| Editions | Community (current, with the three support buttons) and Commercial (by arrangement, with the email) |
| Licence details | SPDX id, the holder from the file, "perpetual", the resolved `LICENSE` path, where the third-party notices live, and the one-line statement of what the build has no key for |
| Community & governance | Repository, homepage (from the manifest), commercial address, and why there are no star/fork/contributor counters |
| Dialog | The licence text as the server read it, with Copy and Download — or, when nothing could be read, what happened and a link to the file on GitHub |

## Two decisions worth knowing

- **No store, and no hotkey hook.** Nothing here crosses a component boundary: the open-dialog
  flag is the root's own `useState`, and the dialog owns its Escape (the
  `SettingsDiagnosticsDialog` rule). A store with one field, or a `useLicenseHotkeys` handling a
  key no overlay needs, would be the "state nothing renders" failure
  `docs/panel-refactor-pattern.md` rule 6 forbids.
- **Download builds its own `text/plain` blob**, rather than reusing `ui/dialog.tsx`'s
  `triggerDownload`. That helper `JSON.stringify`s its content — correct for a settings export,
  and wrong for a licence, where it would wrap the text in quotes and escape every newline into
  `\n`. The panel test pins the mime type for exactly this reason.

## Not implemented (deliberate)

- **A licence key, activation, or a second edition.** There is no key format, no verifier and
  no Pro build. The panel says so in one line rather than leaving a reader who saw the mock to
  wonder where the field went.
- **An offline `.lic` file check.** Nothing parses one.
- **Edition, seat, workspace or GPU limits.** None is enforced anywhere in the code, which is
  why the community card can say "nothing metered" without a caveat.
- **GitHub Sponsors, stars, forks and contributor counts.** The first needs a sponsorship page
  that does not exist; the rest would need the app to call GitHub, and it makes no outbound
  request the user did not configure or ask for.
- **A sponsorship goal or a monthly contribution figure.** Nothing measures either.
- **A theme toggle, a search box and a notification bell.** The shell owns them.
- **A version shown without a source.** The panel shows the manifest's version *because* the
  server reads it; the Settings About row still shows none, and says why (`docs/settings.md`).

## A gap this panel exposed

`LICENSE` closes with *"For detailed attribution, see docs/credits.md"* — and **`docs/credits.md`
is a 0-byte stub**, as is `docs/contributors.md`. The panel therefore says the third-party
notices are in the `LICENSE` file's own NOTICE section rather than linking to a document that
would open empty. Populating `credits.md` is a separate, small piece of work.

## Tests

| Area | File |
| --- | --- |
| The claim tables: one current edition, no second edition behind a key, no ChromaDB/Qdrant/Discord claim, the real support URLs, no GitHub Sponsors | `.../license/licenseCatalog.test.ts` |
| The pure rules: `—` for an unread version, the one-place fallback, text normalising, the plain-text blob, the path label | `.../license/licenseHelpers.test.ts` |
| Panel wiring over MSW: the four figures, the holder and path, **no price and no key field**, the real hrefs, the support focus, the dialog + Escape, Copy, the download mime, the failed-read fallback, two axe scans | `.../license/LicensePanel.test.tsx` |
| The file reading: the holder parser's spellings, the walk-up, the manifest **beside** the LICENSE, nulls for a missing pair, a broken manifest, and this repository's own licence | `apps/server/src/services/licenseInfo.test.ts` |
| The route: the envelope, the null fields, the failure path | `apps/server/src/routes/api/license.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/license
npm test -w @lofiaistudio/server -- src/services/licenseInfo.test.ts src/routes/api/license.test.ts
```

Both axe scans run against `document.body`, not the render container: the licence dialog is an
overlay, and `test/axe.ts` documents that a container-scoped scan can pass silently. The
dialog's title is an `h2` because the Servers pass found a heading-order failure that only the
dialog-open scan could see.
