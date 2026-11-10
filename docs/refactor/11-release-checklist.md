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

- [x] `npm ci` on Node 22 and Node 24 — run on 24 (Windows); the install is clean and idempotent, and
      `npm install` afterwards changes nothing. **The `npm ls --depth=0` check that used to sit here is
      replaced:** it errors on this workspace layout (`Cannot read properties of null (reading
      'edgesOut')`) — npm's arborist tripping over the `file:` link to `packages/shared`, not a
      problem with the tree (`docs/refactor/04-issues.md` I-40). `npm ci` failing is what actually
      detects a lock/manifest mismatch, and it passes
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
- [ ] `npm run test:coverage` — **measured 93.51 / 84.11 / 94.55 / 94.99 (server, 202 files / 3 298
      tests), 79.26 / 70.11 / 76.52 / 79.41 (web, 260 / 3 035), 100 / 100 / 100 / 100 (desktop, 4 /
      16), 97.55 / 88.98 / 98.59 / 98.96 (shared, 30 / 357)** at the start of the security pass, all
      four exit **0** against the ratcheted floors. *Those are the numbers this checklist and
      `09-test-coverage-plan.md` now both cite* — the two files previously disagreed (93.69/84.74 vs
      93.51/84.10) and neither matched a measurement. The security pass added tests (server is now
      203 files / 3 319) and moved no floor; re-measure with `npm run test:coverage` in the release
      commit, because a ratchet is only honest at the measurement it was set from.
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

- [x] **No arbitrary file read or write outside a source root** — `read`/`delete` take a `sourceId`
      and a relative path; absolute, escaping and sibling paths are refused, and the refusals assert
      the target is untouched (`routes/api/storage.test.ts`)
- [x] **The admin gate follows the auth flag at runtime** — registering the owner closes
      `/users`, `/roles`, `/security`, `/userSessions` without a restart (`security/adminGate.test.ts`,
      proved against the pre-fix code)
- [x] **The token gate runs before any body parser** — a malformed anonymous body is a 401, not a
      parser 400 (`app.test.ts`)
- [x] **The one token exemption is narrow** — normalised, segment-exact, Host + Origin still enforced,
      constant-time compare, 404 parity, 1 MB body cap (`transportSecurity.test.ts`, `app.test.ts`)
- [x] No secret is returned by any read (cloud keys, channel tokens, mail passwords, API tokens) —
      and the cloud key mask is a constant, never a slice of ciphertext (`cloudProviders.test.ts`)
- [x] A blank secret field leaves the stored value unchanged, and an echoed mask is ignored
- [x] The activity log contains no password and no token (pinned by the auth suite; the smoke also
      asserts the registration response never echoes the password)
- [x] `LOFIAISTUDIO_LAN` is off by default; the token is required when it is on
- [x] `LOFIAISTUDIO_CRAFT` is off by default; no CLI is spawned and no route acts until it is set, and
      a folder grant may not contain the Studio's data directory (`craft.test.ts`, `craftRoots.test.ts`)
- [x] No Craft bridge token reaches the browser — `bridgeAvailable` is a boolean, and the argv a session
      reports has the token redacted (`craft.test.ts`)
- [x] SSRF guard blocks loopback, private, link-local and metadata addresses, including redirects
- [x] The `/ws` upgrade applies the same Host/Origin allowlists as the HTTP surface
- [x] The document CSP is `connect-src 'self'` (no bare `ws:`/`wss:`)
- [ ] `npm audit --omit=dev --audit-level=high` — **passes**: 10 advisories → 1 moderate (`qs`, whose
      `stringify` path nothing in this tree calls). Recorded as a CI gate in `.github/workflows/ci.yml`

## Documentation

- [ ] README: prerequisites, storage, runtime matrix, roadmap, API verbs, doc links all true
- [ ] `docs/refactor/08-completion.md` has an evidence row for every phase
- [x] `docs/refactor/04-issues.md`: every item closed or explicitly deferred with its reason
- [ ] `docs/credits.md` and `docs/contributors.md` are non-empty (LICENSE links to the first)
- [ ] `docs/refactor_old/` is untouched except for the note that it is historical

## Desktop (Electron)

Folded into this release (`docs/context/electron.md`, `docs/refactor/14-electron-sprint.md`).

- [x] `npm run dev -w @lofiaistudio/desktop` boots the server and opens the window (owner-verified)
- [x] The `utilityProcess` child loads the server's native modules (`node-llama-cpp`,
      `@napi-rs/keyring`, `onnxruntime-node`) under Electron's Node 22 — all four verified, no fallback needed
- [x] The window is sandboxed/isolated (`contextIsolation`/`sandbox`, no Node integration), denies
      external navigation and permissions, and loads only `http://127.0.0.1:<port>`
- [x] The server serves the web app with the strict CSP (`script-src 'self'`), and first paint makes
      zero outbound requests (Google Fonts removed)
- [ ] `electron-builder` produces unsigned artifacts plus a packaged smoke — the config landed
      (`electron-builder.yml`), but the run downloads its code-signing tools from `github.com`

## Release

- [ ] Commit the working tree, then tag `v0.2.0` on that commit — the tag has to point at the
      change set these gates ran against, not at the commit before it
- [ ] GitHub release notes summarise the breaking change (Node floor), the features and the
      deliberate absences
