# v0.2.0 Release Checklist

Everything on this list is verifiable by a command or a link. Tick in the release commit.

## Versions & manifests

- [x] `package.json`, `apps/web`, `apps/server`, `packages/shared` all read `0.2.0`
- [x] `package-lock.json` root + three workspace entries read `0.2.0` (5 lines, nothing else)
- [x] `engines.node >=22.13.0`; `.nvmrc` = 24
- [ ] `CHANGELOG.md` dated and its "Unreleased" heading replaced with `## [0.2.0] — YYYY-MM-DD`
- [ ] The `0.1.0` section matches what actually shipped (it is a summary, not a commit log)

## Gates

- [ ] `npm ci` on Node 22 and Node 24
- [x] `npm run format:check`
- [x] `npm run lint` (`--max-warnings 0`)
- [x] `npm run typecheck` (all workspaces)
- [x] `npm run build` (shared → server → web) — all three emit; web 15.0 s, only the pre-existing
      zod/Rollup annotation warnings
- [ ] `npm run test:coverage` — **measured, not yet at target**: server 93.69/84.74/94.13/95.03
      (target 95/88/95/96), web 78.71/69.26/75.85/78.85 (target 80/72/78/80), shared 97.10/87.02/98.19/98.78
      (target 94/85/93/95 — met). The gates pass against the ratcheted floors; closing the gap to the
      release target is a further tranche of query-module and store branch coverage, not a blocker for
      the tag if the floors are the standard this release ships with
- [x] No file at 0 % outside the documented list in `09-test-coverage-plan.md` (one exclusion: `src/app.tsx`, the Vite bootstrap)
- [x] `npm run test:e2e` (opt-in) passes: boot → register owner → one chat message, with the
      per-launch token required on `/api` and `/ws` — 11 steps, including the session gate that
      registering the owner switches on for both

## Product surface

- [ ] Every `docs/context/*.md` **Tests** table names suites that exist
- [ ] Every panel's "Not implemented" copy matches its `docs/context` section (F8)
- [ ] The Integrations catalogue marks `replicate` and `fal-ai` as "no adapter yet"; every other
      provider either generates or is absent
- [ ] A channel can be added, tested and answered on Slack, Discord, Matrix **and** Telegram
- [ ] WhatsApp and Teams state the real reason (webhook-only), not "coming soon"
- [ ] A Google account syncs a calendar once each way and a revoked token reads `needs_auth`
- [ ] A vector collection can be built on a `transformers.js` or `llama.cpp` embedding model
- [ ] An API token authenticates a request; revoking it refuses the next one
- [ ] Password reset mails a single-use link through the configured SMTP account
- [ ] Group chat runs on a non-Ollama runtime and records `toolsEnabled: false`

## Security

- [ ] No secret is returned by any read (cloud keys, channel tokens, mail passwords, API tokens)
- [ ] A blank secret field leaves the stored value unchanged
- [x] The activity log contains no password and no token (pinned by the auth suite; the smoke also
      asserts the registration response never echoes the password)
- [ ] `LOFIAISTUDIO_LAN` is off by default; the token is required when it is on
- [ ] SSRF guard blocks loopback, private, link-local and metadata addresses, including redirects

## Documentation

- [ ] README: prerequisites, storage, runtime matrix, roadmap, API verbs, doc links all true
- [ ] `docs/refactor/08-completion.md` has an evidence row for every phase
- [x] `docs/refactor/04-issues.md`: every item closed or explicitly deferred with its reason
- [ ] `docs/credits.md` and `docs/contributors.md` are non-empty (LICENSE links to the first)
- [ ] `docs/refactor_old/` is untouched except for the note that it is historical

## Release

- [ ] Commit the working tree, then tag `v0.2.0` on that commit — the tag has to point at the
      change set these gates ran against, not at the commit before it
- [ ] GitHub release notes summarise the breaking change (Node floor), the features and the
      deliberate absences
