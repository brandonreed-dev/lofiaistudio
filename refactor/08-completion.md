# Refactor Completion Record

Steps 0–14 of `07-refactor-plan.md` are **complete**. This file records what
landed, how each step was verified, and what is deliberately still open — so the
Phase-3 analysis in `04-issues.md` and `05-duplication.md` is not mistaken for a
current to-do list. Those two files are the **pre-refactor** snapshot; where they
describe something as broken, check here first.

## Step status

| Step | Status | Evidence |
|---|---|---|
| 0 — characterization tests + web review | **Done** | `cronParser.test.ts`, `cloudKeys.test.ts`, `db/index.{test,corruption.test,legacyImport.test}.ts`, `workflowRunner.test.ts`, `adapters/sse.test.ts` all exist |
| 1 — `KeyProvider` (AES-256-GCM, versioned) | **Done** | `services/keyProvider.ts`, `services/cloudKeys.ts`; `@napi-rs/keyring ^2` |
| 2 — zod config, `env-paths`, shared utils | **Done** | `config.ts`, `services/paths.ts`, `services/selfOrigin.ts`; `env-paths ^4` |
| 3 — shared type consolidation | **Done** | one `Role` (`types/auth.ts`); `seed.ts`; `Model3DJob` added; `ModelStatusState` gone; `WorkflowVersion` carries a single `versionNumber` |
| 4 — zod validation at the API boundary | **Done** | `packages/shared/src/schemas/*`, used via `createApiRouteHelpers` |
| 5 — SQLite via Drizzle + repositories | **Done** | `db/{schema,migrations,index}.ts`; `drizzle-orm`; `services/repositories/*`; corruption is a hard error, not a silent reset |
| 6 — localhost security | **Done** | `services/transportSecurity.ts`; `127.0.0.1` bind; per-launch token; Host/Origin allowlists; SSRF limits |
| 7 — observability + hardening | **Done** | `pino ^10`, `helmet ^8`, `express-rate-limit ^8`; `passwordHash` off the public `User` |
| 8 — route layer unification | **Done** | every router uses `respond`/`fail`; `routes/api/workflowComfyUI.ts` **deleted** |
| 9 — single model resolution + cloud parity | **Done** | `routes/api/modelResolver.ts`; video/audio route through `runStudioResponse` |
| 10 — adapter deduplication | **Done** | `adapters/sse.ts` shared parser; `SttAdapter`/`TtsAdapter` split |
| 11 — output archiver + full cron | **Done** | `services/outputs.ts`; `scheduler/cronParser.ts` wraps `cron-parser ^5` (5-field only, unsupported expressions throw) |
| 12 — TanStack Query + MSW | **Done** | `@tanstack/react-query ^5`, `msw ^2`, `lib/services/ws.ts`, `stores/shared/comfyWorkflowSlice.ts` |
| 13 — styling migration + dead code | **Done** | ~20 per-panel Tailwind commits; `safeLinkUrl` allowlist in `MarkdownRenderer`; legacy hooks retired |
| 14 — tooling | **Done** | see below |

## Duplication clusters (`05-duplication.md`)

All 17 are closed. Spot-verified: `Role` (one definition), `respond`/`fail` (no
local copies), `lib/services/ws.ts`, `createComfyWorkflowSlice`, `ModelStatus`,
`WorkflowVersion`, `services/outputs.ts`, `adapters/sse.ts`, `selfOrigin.ts`,
`seed.ts` (JAYNE).

## Step 14 detail

Six commits on `refactor/foundation`:

| Commit | What |
|---|---|
| `2f550b4` | ESLint 9 flat config (replacing `.eslintrc.cjs`), Prettier, `lint-staged`, husky pre-commit, **blocking** CI, `.gitattributes` pinning LF |
| `2271056` | `style:` — Prettier across 435 files |
| `05de6bf` | `noImplicitOverride` + `noUncheckedIndexedAccess` (97 sites) |
| `c8b0c90` | `@typescript-eslint/naming-convention` |
| `355c784` | `exactOptionalPropertyTypes` (150 sites) |
| `444ade7` | `npm run test:coverage` made to work at all |

Two helpers in `packages/shared/src/defined.ts` carry the strictness ergonomics:
`defined(key, value)` (spread-to-nothing when undefined) and `Patch<T>` +
`applyPatch` (a merge patch that can *clear* a key — something `Partial<T>` cannot
express under the flag).

## Close-out commits (post-Step-14)

| Commit | What |
|---|---|
| `444ade7` | installed `@vitest/coverage-v8`; coverage thresholds became ratchets at the measured baseline in all three workspaces; `coverage/` gitignored |
| `faaf19d` | all 12 component `fetch('/api/…')` sites routed through `lib/api`; the 2 legitimate exemptions documented |
| `68f9d51` | `CommandPalette` + `QuickDrawer` moved onto the Radix dialog (1/4) |
| `3679e7f` | the five chat modals moved onto the Radix dialog (2/4) |
| `3bb782f` | the three template dialogs + StoragePanel's confirm moved onto Radix (3/4) |
| `fdb4787` | the two inbox modals moved onto Radix (4/4) — migration complete |
| `121175f` | hardcoded `Brandon` replaced with the signed-in user's first name |
| `cd0ee92` | `a1111` / `svd` / `animatediff` removed — runtime ids with no adapter |

## Deliberately still open

Not regressions; scope decisions or deferred work.

**Accessibility (the next phase).** The refactor never touched it, and the roadmap
lists it under v0.2.0 Foundation. Measured:

- no a11y tooling at all — `eslint-plugin-jsx-a11y`, `axe-core` and `vitest-axe`
  are all absent
- **focus indicators are effectively missing**: 282 elements use `outline-none`,
  only 2 pair it with a `focus-visible:ring`, and `index.css` has no global
  `:focus`/`:focus-visible` rule
- `ui/field.tsx` renders a `<label>` with no `htmlFor`/`id`, so it is not
  associated with its control — one fix, many panels
- no skip link, no `prefers-reduced-motion`
- **All 13 hand-rolled modals are now on Radix** — this was the largest single
  a11y win in the close-out, in four commits (`68f9d51`, `3679e7f`, `3bb782f`,
  `fdb4787`). No component outside `components/ui/` renders a `fixed inset-0`
  modal any more, so every dialog now has `role="dialog"`, `aria-modal`, Escape
  handling and a focus trap, plus a real accessible name. One concrete bug fixed
  on the way: `ConversationSearch`'s footer had always said "Press Esc to close"
  while nothing handled Escape.

**Coverage gap.** The ratchets sit at the measured baseline, not the original
70/60/70/70 target. The gap is dominated by files with no tests: `GroupChatPanel.tsx`
(613 lines), `TextParamsPanel.tsx` (481), `TextPanel.tsx`, `TextHistoryTab.tsx`,
`VoiceOutput.tsx` and the group-chat dialogs are all at 0%.

**Small duplications left in place** — each has a behaviour question, not just a
move:

- `formatBytes`: `ModelsPanel.tsx` returns `'—'` for 0/undefined and uses `'kB'`,
  while `ui/feedback.tsx` returns `'0 B'` and `'KB'`, and its behaviour is pinned
  by tests. Merging means choosing one display for 0 bytes.
- the two time formatters (`ui/feedback.relativeTime` vs `lib/format.formatTime`)
  are genuinely different — relative vs absolute
- four blob-download helpers

**Deferred by decision.** `RolesPanel` is routed and reachable but has no
persistence at all — to be fixed in a future Auth/sign-in sprint.
`agentChatTools.ts` stays as a façade (2 importers).

**Housekeeping.** `docs/contributors.md` and `docs/credits.md` are empty.
`docs/panel-refactor-pattern.md` and `apps/web/src/stores/README.md` were
refreshed after Step 13.


