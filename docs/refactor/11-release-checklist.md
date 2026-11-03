# v0.2.0 Release Checklist

Everything on this list is verifiable by a command or a link. Tick in the release commit.

**Status: not tagging yet.** The gates below are green on this tree, but more features are landing before
0.2.0 is cut, so the versions/CHANGELOG rows stay open until the last of them is in. Anything added
between now and then has to keep this list true — the two rows that were red for most of the pass
(`npm ci` and the branch floor) are now ticked, and a regression there is a gate failure, not a note.

## Versions & manifests

- [x] `package.json`, `apps/web`, `apps/server`, `packages/shared` all read `0.2.0`
- [x] `package-lock.json` root + three workspace entries read `0.2.0` (5 lines, nothing else)
- [x] `engines.node >=22.13.0`; `.nvmrc` = 24
- [ ] `CHANGELOG.md` dated and its "Unreleased" heading replaced with `## [0.2.0] — YYYY-MM-DD`
- [ ] The `0.1.0` section matches what actually shipped (it is a summary, not a commit log)

## Gates

- [x] `npm ci` on Node 22 and Node 24 — run on 24 (Windows); `npm ls --depth=0` is clean afterwards:
      no `invalid`, no `missing`, no `extraneous`, so the lockfile and the manifests agree
- [x] `npm run format:check`
- [x] `npm run lint` (`--max-warnings 0`)
- [x] `npm run typecheck` (all workspaces)
- [x] `npm run build` (shared → server → web) — all three emit; web 15.0 s, only the pre-existing
      zod/Rollup annotation warnings. The three `dist/` trees are gitignored (`.gitignore:5`), and
      `git status` shows no untracked artifact afterwards
- [x] The **built** server boots: `node apps/server/dist/index.js` applies the migrations, resolves the
      shipped bundle (**`seed bundle: 32 imported`** — 26 skills + 6 workflows, from `dist`, which is
      the packaged path the `findUp('defaults/bundle.json')` rule was written for), loads the llama.cpp
      engine and listens on `:3001`. The only error lines are `ECONNREFUSED` from Qwen3 TTS and Unsloth,
      which are not installed on this machine — the adapters report "not connected" instead of failing
- [ ] `npm run test:coverage` — **measured 93.51 / 84.10 / 94.43 / 94.93 (server, 3 158 tests),
      78.74 / 69.51 / 75.97 / 78.90 (web, 2 872), 97.39 / 88.32 / 98.46 / 98.91 (shared, 334)** — all
      three exit **0** against the ratcheted floors, which this release ships with. The branch floor is
      green for the first time (I-33 closed by coverage, not by lowering it). The last "target" (95/88/95/96
      for the server) is still a tranche of query-module and store branches away, and is not a blocker
      for the tag while the floors are the standard.
- [x] No file at 0 % outside the documented list in `09-test-coverage-plan.md` (one exclusion: `src/app.tsx`, the Vite bootstrap)
- [x] `npm run test:e2e` (opt-in) passes: boot → register owner → one chat message, with the
      per-launch token required on `/api` and `/ws` — **12 steps**, including the session gate that
      registering the owner switches on for both, a fresh boot that imports the shipped bundle
      (`seed.text.summarize`, `seed.workflow.runtime-health`, a `seed.bundle.applied` activity row),
      and a refusal for an unknown model asserted as a **404** rather than a 500 (I-29)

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

## Desktop (Electron)

Folded into this release (`docs/context/electron.md`, `docs/refactor/14-electron-sprint.md`).

- [ ] `npm ci` then `npm run dev -w @lofiaistudio/desktop` boots the server and opens the window —
      the empirical spike E-3 needs a networked machine (the Electron binary fetches from `github.com`)
- [ ] The `utilityProcess` child loads the server's native modules (`node-llama-cpp`,
      `@napi-rs/keyring`, `onnxruntime-node`) under Electron's Node 22 — or the bundled-Node fallback is
      adopted and recorded
- [ ] The window is sandboxed/isolated (`contextIsolation`/`sandbox`, no Node integration), denies
      external navigation and permissions, and loads only `http://127.0.0.1:<port>`
- [ ] The server serves the web app with the strict CSP (`script-src 'self'`), and first paint makes
      zero outbound requests (Google Fonts removed)
- [ ] `electron-builder` produces unsigned artifacts in CI plus a packaged smoke; signed/notarized
      distribution is a follow-up once certificates exist (Phase 3)

## Release

- [ ] Commit the working tree, then tag `v0.2.0` on that commit — the tag has to point at the
      change set these gates ran against, not at the commit before it
- [ ] GitHub release notes summarise the breaking change (Node floor), the features and the
      deliberate absences
