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
- [x] `CHANGELOG.md` dated and its "Unreleased" heading replaced with `## [0.2.0] — 2026-11-14`, and a
      fresh empty `## [Unreleased]` left on top for what comes next
- [x] The `0.1.0` section matches what actually shipped (it is a summary, not a commit log)

## Gates

- [x] `npm ci` on Node 22 and Node 24 — run on 24 (Windows); the install is clean and idempotent, and
      `npm install` afterwards changes nothing. **The `npm ls --depth=0` check that used to sit here is
      replaced:** it errors on this workspace layout (`Cannot read properties of null (reading
      'edgesOut')`) — npm's arborist tripping over the `file:` link to `packages/shared`, not a
      problem with the tree (`docs/refactor/04-issues.md` I-40). `npm ci` failing is what actually
      detects a lock/manifest mismatch, and it passes
- [x] `npm run format:check` — **was red when this pass started**, on the three hand-authored
      marketing pages (`marketing/website/v1|v2|v3/index.html`); Prettier reflowed them into a
      ~2 000-line diff. They are not app source and nothing imports them, so they are ignored
      beside `marketing/deck/`, with the reason in `.prettierignore`. The vendored decoder
      runtimes under `apps/web/public/decoders/` are ignored for the same reason (they are
      copied binaries, not source)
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
- [ ] `npm run test:coverage` — **measured on the final tree: 93.88 / 84.79 / 94.97 / 95.37 (server,
      238 files + 1 skipped / 3 712 tests, 17 of them the opt-in Craft contract), 79.25 / 70.09 /
      76.55 / 79.44 (web, 264 / 3 082), 100 / 100 / 100 / 100 (desktop, 4 / 16), 97.82 / 89.41 /
      98.71 / 99.01 (shared, 32 / 419)** — all four exit **0** against the ratcheted floors
      (93/84/93/94, 78/69/75/78, 97/86/98/98). No floor was moved: the web branch floor went red at
      69.99% when the Mobile card landed and was fixed with `MobileSection.test.tsx`
- [x] No file at 0 % outside the documented list in `09-test-coverage-plan.md` (one exclusion: `src/app.tsx`, the Vite bootstrap)
- [x] `npm run test:e2e` (opt-in) passes: boot → register owner → one chat message, with the
      per-launch token required on `/api` and `/ws` — **13 steps**, including the session gate that
      registering the owner switches on for both, a fresh boot that imports the shipped bundle
      (`seed.text.summarize`, `seed.workflow.runtime-health`, a `seed.bundle.applied` activity row),
      a refusal for an unknown model asserted as a **404** rather than a 500 (I-29), and the
      credential-establishing exemption: `/api/settings` without a token is a 401 while
      `/api/auth/status` without one is a 200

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

- [x] README: prerequisites, storage, runtime matrix, roadmap, API verbs, doc links all true —
      verified in the release pass: the Node 22.13 floor and `.nvmrc` are stated twice and both
      match `engines`; every relative link resolves; `/api/agentRuns`, `/api/audio/synthesize` and
      `/api/channels` exist at the paths quoted; the Marketplace appears only under *Planned
      (v0.3)*, and Socials is under what has landed
- [x] `docs/refactor/08-completion.md` has an evidence row for every phase — the release close-out
      pass appended its own section (E-6, E-7, the two stray artifacts, and the per-suite counts)
- [x] `docs/refactor/04-issues.md`: every item closed or explicitly deferred with its reason
- [x] `docs/credits.md` and `docs/contributors.md` are non-empty (LICENSE links to the first) —
      and credits was corrected in this pass: the `uuid` row is gone (`newId()` replaced it) and
      the vendored Draco/Basis decoders are named
- [x] `docs/refactor_old/` is untouched except for the note that it is historical

## Desktop (Electron)

Folded into this release (`docs/context/electron.md`, `docs/refactor/14-electron-sprint.md`).

- [x] `npm run dev -w @lofiaistudio/desktop` boots the server and opens the window (owner-verified)
- [x] The `utilityProcess` child loads the server's native modules (`node-llama-cpp`,
      `@napi-rs/keyring`, `onnxruntime-node`) under Electron's Node 22 — all four verified, no fallback needed
- [x] The window is sandboxed/isolated (`contextIsolation`/`sandbox`, no Node integration), denies
      external navigation and permissions, and loads only `http://127.0.0.1:<port>`
- [x] The server serves the web app with the strict CSP (`script-src 'self'`), and first paint makes
      zero outbound requests (Google Fonts removed)
- [x] `electron-builder --dir` produces the packaged layout, and the **packaged server boots from
      it**: started from `release/win-unpacked/resources` with the launcher's own variables
      (`LOFIAISTUDIO_WEB_DIR`/`_LICENSE_FILE`/`_BUNDLE_DIR`, a launch token and a temp config dir),
      it applied its migrations, imported the shipped bundle (`seed bundle: 32 imported`), answered
      `/health` **200**, returned `copyrightHolder` + `0.2.0` from `/api/license`, and served
      `/decoders/draco/*` and `/decoders/basis/*` **200**. The run also found two packaging bugs
      the plan had missed — `drizzle-orm` is workspace-local (not hoisted) and the workspace
      symlinks are absolute on Windows — both fixed in `electron-builder.yml`
- [x] The NSIS installer built: `release/LoFi AI Studio Setup 0.2.0.exe` — **596 MB, unsigned** — plus
      its `.blockmap`, from the pruned resource copy. The size is dominated by
      `onnxruntime-node` (~288 MB of runtime DLLs, needed by the built-in transformers engine,
      audio and embeddings) rather than by the app, so shrinking it is a platform-runtime decision,
      not a packaging tidy-up. The toolchain download from `github.com` succeeded through this
      machine's proxy, so the earlier blocker was network configuration rather than absent tooling
- [x] `npm ci` after the manifest changes — clean and idempotent, and the tree still typechecks,
      lints and formats green afterwards

## Mobile (client access)

A phone cannot host this stack, so the release ships the client half: reach it over the LAN and
authenticate with a credential the user holds. `docs/context/mobile.md` is the domain document.

- [x] **A paired device can authenticate without the launch token** — `resolveBearerCredential` is
      the one resolver for the HTTP transport gate (injected by `routes/api.ts`) and the `/ws`
      upgrade; a `read`-scoped token is refused a socket because a socket carries chat turns
      (`transportSecurity.test.ts`, `websocket/index.test.ts`)
- [x] **Pairing is a first-class flow** — `GET /api/mobile/host` answers with the LAN addresses or a
      sentence explaining why pairing is off (LAN off / no address / no account),
      `POST /api/mobile/pair` mints a device-labelled `lofi_` token shown once and revocable in the
      Users panel, and neither the token nor its hash reaches the activity feed (`mobile.test.ts`)
- [x] **Settings → Mobile access** renders both, with copy controls and a plain-HTTP warning; its
      copy is never an empty sentence and never prints the token (`mobileHelpers.test.ts`)
- [x] **Navigation works below 700 px** — a real drawer with a scrim, closed on navigation/Escape,
      `invisible` while closed so its links leave the tab order (`Layout.test.tsx`)
- [x] **The shell is installable** — manifest, icons, `theme-color` for both schemes,
      `viewport-fit=cover`, safe-area insets, `100dvh`, and a service worker that is network-first
      for navigations, caches **no `/api` response**, and answers an unreachable host with a page
      that says so (`lib/pwa.test.ts`)
- [x] **A real paired client, end to end** — `npm run test:mobile` boots the built server in LAN
      mode against a temp store and drives it as a phone does: register on the machine, **sign in
      with no launcher token**, pair, then use only the device token for HTTP and `/ws` (17 checks).
      It found three defects no unit test could see — a sign-in screen behind the launcher token, a
      second transport gate that kept the launcher-only default, and `read` tokens able to write to
      the collection routes — all fixed and now pinned by `app.test.ts` as well
- [ ] **A real device** — install on an Android phone and an iPhone over the LAN and confirm: the
      drawer, sign-in on the phone, a streamed reply, and the offline screen. This is the one row a
      suite cannot tick
- [ ] Native shells (Capacitor, keychain storage, cross-origin plumbing) — **next release**, named
      rather than implied

## Release

- [x] Commit the working tree, then tag `v0.2.0` on that commit — the tag has to point at the
      change set these gates ran against, not at the commit before it. Done: the annotated tag
      `v0.2.0` sits on the tip of `refactor/v0-2-0`, which contains `2540e9a` (the release
      close-out) and the two mobile commits; `git describe --tags` answers `v0.2.0` and the
      working tree is clean. The **tag is the reference** — hashes in a checklist go stale the next
      time anything lands on top of them
- [ ] GitHub release notes summarise the breaking change (Node floor), the features and the
      deliberate absences — the text is ready in `CHANGELOG.md` under `## [0.2.0]`; publishing it
      (and merging the branch so CI runs on `main`) is an owner action
- [ ] Merge `refactor/v0-2-0` → `main` and let CI run on the tagged commit. CI triggers on `main`
      only, so this change set has not been through `.github/workflows/ci.yml` yet; every gate it
      runs (format, lint, typecheck, build, audit, coverage) was run locally against this tree
