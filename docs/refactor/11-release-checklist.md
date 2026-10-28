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
- [ ] `npm run format:check`
- [ ] `npm run lint` (`--max-warnings 0`)
- [ ] `npm run typecheck` (all workspaces)
- [ ] `npm run build` (shared → server → web)
- [ ] `npm run test:coverage` — server ≥ 95/88/95/96, web ≥ 80/72/78/80, shared ≥ 94/85/93/95
- [ ] No file at 0 % outside the documented list in `09-test-coverage-plan.md`
- [ ] `npm run test:e2e` (opt-in) passes: boot → register owner → one chat message, with the
      per-launch token required on `/api` and `/ws`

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
- [ ] The activity log contains no password and no token (pinned by the auth suite)
- [ ] `LOFIAISTUDIO_LAN` is off by default; the token is required when it is on
- [ ] SSRF guard blocks loopback, private, link-local and metadata addresses, including redirects

## Documentation

- [ ] README: prerequisites, storage, runtime matrix, roadmap, API verbs, doc links all true
- [ ] `docs/refactor/08-completion.md` has an evidence row for every phase
- [ ] `docs/refactor/04-issues.md`: every item closed or explicitly deferred with its reason
- [ ] `docs/credits.md` and `docs/contributors.md` are non-empty (LICENSE links to the first)
- [ ] `docs/refactor_old/` is untouched except for the note that it is historical

## Release

- [ ] Tag `v0.2.0`
- [ ] GitHub release notes summarise the breaking change (Node floor), the features and the
      deliberate absences
