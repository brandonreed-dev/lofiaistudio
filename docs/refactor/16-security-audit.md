# Security & Bug-Fix Sprint — the v0.2.0 release pass

The plan and record for the audit that takes the v0.2.0 change set from "gates green" to
"safe to tag": a boundary review, the fixes it found, the supply-chain closure, and the test
net that stops the same class of mistake coming back.

This sprint adds to the v0.2.0 change set. It does **not** open a 0.3.0 branch — the release
has not been tagged yet (`CHANGELOG.md` still reads `## [Unreleased]`), so this is the last
pass before the tag.

Read with `06-conventions.md` (the rules every phase is held to), `04-issues.md` (the live
register this sprint writes into) and `11-release-checklist.md` (what "released" means).
`08-completion.md` is the evidence record; this file is the audit's own.

Status: `[x]` shipped · `[~]` in progress · `[ ]` not started.

| Phase | Theme | Size | Status |
| --- | --- | --- | --- |
| S0 | Baseline & findings freeze | S | `[x]` |
| S1 | Boundary fixes | L | `[x]` |
| S2 | Hardening & surface reduction | M | `[x]` |
| S3 | Supply chain | M | `[x]` |
| S4 | Boundary test net + Tier B | L | `[x]` |
| S5 | Documentation truth | S | `[x]` |
| S6 | Release | S | `[ ]` — the commit and the tag are the owner's to make |

---

## How the audit was performed

Not a tool run and a shrug. Seven surfaces, each reviewed by reading the code that implements
it, then written down as a *property* so a test can hold it:

| Surface | Question asked | Where it lives |
| --- | --- | --- |
| Transport | Can a page that merely knows the port drive the API? | `services/transportSecurity.ts`, `app.ts`, `routes/api.ts`, `websocket/index.ts` |
| Identity | Can a caller become something it is not? | `routes/api/authMiddleware.ts`, `services/auth/*`, `routes/api/auth.ts` |
| Filesystem | Can a request read or write outside the directory it named? | `routes/api/{storage,code,models,vectors}.ts`, `services/storageSources.ts` |
| Outbound | Can a stored URL make this server probe its own network? | `services/ssrfGuard.ts`, `httpSkillExecutor.ts`, `adapters/**` |
| Secrets | Does any read return a secret, and does a blank field erase one? | `services/{cloudKeys,keyProvider}.ts`, the eight masking routes |
| Supply chain | What does the installed tree actually contain? | `package-lock.json`, `npm audit --omit=dev` |
| Client HTML | Can model or mail content execute in the page? | `chat/MarkdownRenderer.tsx`, `inbox/MessagePreview.tsx` |

The severity scale used below:

| Severity | Meaning |
| --- | --- |
| **Critical** | Reaches data the user never pointed the app at, or escalates privilege, with the token and nothing else in the way |
| **High** | The boundary the docs claim is not the boundary the code enforces |
| **Medium** | A real weakness that needs a condition to bite (a size, a client echo, a hostile origin) |
| **Low** | Defence in depth, or a claim in the docs that has drifted |

---

## Decisions this sprint is built on

| # | Decision | Why |
| --- | --- | --- |
| D1 | **The Storage read/delete routes take `sourceId` + a relative path.** No transitional shim accepting absolute paths. | Both paths ship in the same artifact (the web bundle is served by the same origin, and Electron hosts one app), so a shim would only keep a vulnerability alive behind a branch. `06-conventions.md` §10: the client and its tests move in the same commit. |
| D2 | **One `newId()` in `packages/shared`, producing a UUIDv7.** `uuid` is deleted rather than bumped. | `05-duplication.md` §4 already called for `newId()`; the advisory on `uuid@9` makes it urgent rather than tidy. v7 also gives new rows a sortable id for free. |
| D3 | **A webhook trigger is reachable by an external tool, and its own token is the credential.** | It is the only endpoint whose purpose is to be called by something that is not this app. A per-launch secret cannot serve that, because it changes every launch and is never shown to a third party. |
| D4 | **The exemption is one exact, normalised path prefix — and Host + Origin still apply.** | A browser cross-site request always sends `Origin`, so the browser attack stays shut; a server-to-server caller sends none, which is what makes the endpoint usable. |
| D5 | **Admin gates are evaluated per request, not at boot.** | "Auth turned on" is a runtime state change (`register` flips it). A boot-time constant means the gates `docs/context/auth.md` describes do not exist until a restart. |
| D6 | **One suite per boundary, named after the property it protects.** | Coverage is a ratchet at ~93 % and still missed S-1/S-2, because the suites asserted the happy path the panel happens to send. A named property fails when it regresses; a percentage does not. |
| D7 | **No feature work, no redesign, no rename that is not the fix.** | A release pass that also changes product surface cannot be reviewed as a security change. |
| D8 | **Every fix lands with the test that fails on the pre-fix code.** | The repo's definition of done; stated here because three findings were *pinned as known behaviour* by an existing suite. |

---

## S0 — Baseline & findings freeze `[~]`

| Step | State | Evidence |
| --- | --- | --- |
| `format:check`, `lint`, `typecheck` on the tree as found | `[~]` | recorded in *Verification* below |
| Coverage measured on all four workspaces | `[~]` | `test:coverage`, in *Verification* |
| Opt-in smoke | `[ ]` | `test:e2e` |
| Audit artifact committed | `[x]` | `docs/refactor/audit-0.2.0.json` — **10 advisories: 2 critical, 4 high, 4 moderate** |
| Register frozen | `[x]` | the tables below |
| `npm ls --depth=0` truth | `[ ]` | **errors on this tree** (`Cannot read properties of null (reading 'edgesOut')`) — the checklist row claiming it is clean is currently false |

### What the freeze found besides the register

Two documents disagree about the same measurement, and three issues are already fixed in the tree:

| Claim | Where | Reality |
| --- | --- | --- |
| server coverage `93.69 / 84.74 / 94.13 / 95.03` | `09-test-coverage-plan.md` | `11-release-checklist.md` says `93.51 / 84.10 / 94.43 / 94.93` for the same run |
| `drizzle-kit` is a production dependency (I-6) | `04-issues.md` | **already gone** — the issue is stale |
| `@types/multer` is a runtime dependency (I-27) | `04-issues.md` | **already in `devDependencies`** |
| `npm ls --depth=0` is clean | `11-release-checklist.md` | it errors here |

Those rows are why S5 exists: a tag has to point at a record that is true.

---

## Findings register

State: **closed** · **open** · **deferred** (with the reason). Every row names the file and
line it was found at, so a reviewer can check the claim rather than trust it.

> The detailed rows below record each finding **as discovered**. This table is the live state.

| # | Sev | State | Evidence of the fix |
| --- | --- | --- | --- |
| S-1 | Critical | **closed** | `GET /api/storage/read` takes `sourceId` + a relative path through `resolveInsideSource`; an absolute path is a 403. `storage.test.ts` — "403s an absolute path, even one that points inside the source" |
| S-2 | Critical | **closed** | Same contract on `DELETE /api/storage/delete`; the refusal tests assert the file is **still on disk** |
| S-3 | High | **closed** | `resolveInsideSource` uses `path.relative` + a `..` segment check (`isInsideRoot`); the previously *pinned* hole now asserts a refusal. `storageSources.test.ts` — "refuses a sibling whose name merely starts with the root's" |
| S-4 | High | **closed** | `requireAdminWhenEnforced` reads `settings.auth.enabled` per request. `security/adminGate.test.ts` fails on the pre-fix code (`expected 401, got 200`) and passes after |
| S-5 | Medium | **closed** | `MAX_UPLOAD_BYTES` (512 MB) + `files: 1` on the parser, a 413 for `LIMIT_FILE_SIZE`, and a `finally` that removes the scratch file on **every** exit |
| S-6 | Medium | **closed** | `app.use('/api', transportSecurity())` before any body parser; `app.test.ts` proves a **malformed** body gets 401 (not the parser's 400) — the ordering, asserted |
| S-7 | Medium | **closed** | A constant `MASKED_KEY` + `hasKey`; `enc:v1:` is absent from every read, and an echoed mask is ignored instead of being encrypted over the key |
| S-8 | Medium | **closed** | `isHostAllowed` + `isOriginAllowed` on the `/ws` upgrade; `websocket/index.test.ts` closes a foreign-origin socket 1008 |
| S-9 | Low | **closed** | `connect-src 'self'` (CSP3 covers the app's own `ws://` on the same host/port) |
| S-10 | Low | **closed** | `credentials` dropped from CORS, with the reason in the comment |
| S-11 | Medium | **closed** | A normalised, segment-exact `TOKEN_EXEMPT_PREFIXES`; Host + Origin still apply; a 1 MB body cap; constant-time token compare; 404 parity. `app.test.ts` reaches the trigger with **no** launch token and gets 404 (not 401), and 413 for an oversized body |
| S-12 | Low | **closed — already covered** | `htmlSanitizer.test.ts` and `MarkdownRenderer.test.tsx` already strip `<script>`, `onerror` and `javascript:` hrefs. The audit's premise ("nothing pins it") was wrong, and it is recorded rather than papered over |
| D-4 | Medium | **closed (source)** | `newId()` in `packages/shared/src/ids.ts` (+ `ids.test.ts`, 6 tests); 23 server modules, 18 web modules and both hand-rolled generators migrated; `uuid` and `@types/uuid` removed from the manifest. The lockfile entry clears on the next install run |
| B-6 | Low | **closed** | The typo'd media mount is gone; `app.test.ts` asserts the correct path serves and the typo path 404s |

### Security

| # | Sev | Finding | Evidence | Fix | State |
| --- | --- | --- | --- | --- | --- |
| **S-1** | **Critical** | `GET /api/storage/read?path=<absolute>` reads **any file the server user can read** and returns it as UTF-8 — `encryption.key`, `.env`, the SQLite store, SSH keys. No source check of any kind. | `routes/api/storage.ts:131-151` (`readFileSync(filePath)`) | `sourceId` + relative path through `resolveInsideSource` (D1) | **open** |
| **S-2** | **Critical** | `DELETE /api/storage/delete?path=<absolute>` **deletes any file** the server user can delete. Same shape as S-1, same missing guard. | `routes/api/storage.ts:154-166` (`unlinkSync(filePath)`) | as S-1 | **open** |
| **S-3** | **High** | `resolveInsideSource` compares **string prefixes with no separator**, so a *sibling* of the root is "inside" it — `<config>/outputs-evil` passes for `<config>/outputs`. Reaches `list`, `upload`, `mkdir` and the vector indexer. | `services/storageSources.ts:113-119`; pinned as a known hole at `storageSources.test.ts:132-147` | `relative()` + `isAbsolute` + `..` — the rule `routes/api/code.ts:143` already uses | **open** |
| **S-4** | **High** | The admin gates are decided **once at boot**: `const enforceAuth = settingsRepository.get('auth.enabled')` runs inside `createApiRouter`, so a fresh install that then registers its owner keeps `/users`, `/organizations`, `/organizationMembers`, `/userSessions`, `/roles` and `/security` **ungated until a restart** — contradicting `docs/context/auth.md`. | `routes/api.ts:109-117`; compare the dynamic read in `services/auth/state.ts` and at `websocket/index.ts:210` | a per-request `requireAdminWhenEnforced` (D5) | **open** |
| **S-5** | **Medium** | Uploads have **no `limits`** — unbounded size, and the multer temp file leaks when the copy throws. | `routes/api/storage.ts:171` (`multer({ dest })`), `:193-196` | `limits: { fileSize, files: 1 }`, 413 on overflow, `finally` unlink | **open** |
| **S-6** | **Medium** | `express.json({ limit: '50mb' })` runs **before** the `/api` token gate, so an unauthenticated caller makes the server buffer 50 MB per request. | `app.ts:77` vs the gate at `routes/api.ts:49` | mount the token gate for `/api` in `app.ts` **before** the parsers; document the ordering rule | **open** |
| **S-7** | **Medium** | The cloud-key "mask" is **built from the stored ciphertext** (`enc:v1:…`), so every provider reads `enc:v1:...xxxx`: it discloses 12 characters of ciphertext, tells a user nothing, and a client that echoed it would have the mask **encrypted over** the real key. | `routes/api/cloudProviders.ts:18-22,34,58`; format at `services/cloudKeys.ts:7` | a constant mask + `hasKey`, and a `•`-containing value refused on write — the rule channels/social already keep | **open** |
| **S-8** | **Medium** | The `/ws` upgrade validates the launch token and (when enabled) a session, but **never `Origin`** — WS is exempt from CORS, and the token travels in a query parameter, the weakest place it can be. | `websocket/index.ts:196-216` | reuse `isHostAllowed` / `isOriginAllowed` on the upgrade | **open** |
| **S-9** | **Low** | The document CSP allows `connect-src … ws: wss:` — a socket to **any** host, contradicting the License panel's "Outbound traffic: None". | `services/serveWeb.ts:44` | `connect-src 'self'` (the dev server gets its own documented exception) | **open** |
| **S-10** | **Low** | `cors({ origin, credentials: true })` — the app authenticates with **bearer headers**, never cookies, so `credentials` grants nothing and widens what a mis-set `FRONTEND_URL` would allow. | `app.ts:71-76` | drop `credentials`, and say why in the comment | **open** |
| **S-11** | **Medium** | `POST /api/webhooks/trigger/:token` is documented as "the only endpoint meant to be called by other tools" but sits behind the per-launch token, which a third-party caller cannot know. The feature cannot work as described. | `routes/api.ts:49` + `routes/api/webhooks.ts:44-48` | a narrow, normalised token exemption; Host/Origin stay (D3/D4) | **open** |
| **S-12** | **Low** | The two `dangerouslySetInnerHTML` sinks are sanitised today, but **nothing pins it** — the next edit to either sanitizer is unobserved. | `chat/MarkdownRenderer.tsx:98`, `inbox/MessagePreview.tsx:147` | one suite per sink with a script/handler payload | **open** |

### Supply chain

| # | Sev | Finding | State |
| --- | --- | --- | --- |
| D-1 | **Critical / High** | `npm audit --omit=dev` reports **10 advisories in the production closure**: `@simple-git/argv-parser` + `simple-git` (**critical**, via `node-llama-cpp`), `body-parser` (trailing-byte DoS), `zod@4.6.5` (memory exhaustion — the boundary validator), `nodemailer@9` (a process-global DNS cache reusing TLS `servername` across transports — exactly this app's two-mailbox shape), `uuid@9`, `qs`, `ip-address`, `mailparser`. The payload is `audit-0.2.0.json`. | **closed except one** — 10 → **1 moderate**. Bumped: `node-llama-cpp` 3.22.1 → **3.22.3** (takes `simple-git` 4.0.2 and `@simple-git/argv-parser` 2.x with it, clearing both criticals), `zod` 4.6.5 → **4.6.7**, `nodemailer` 9 → **10.3.1** (bundled types, so `@types/nodemailer` was dropped), `mailparser` 3.9.37 → **3.14.2**, `body-parser` → 1.20.9, `ip-address` → 10.7.6, and `uuid` **removed** entirely (D-4). The residue is **`qs` 6.16.0**, which `express` pins with `~6.16.0`; its advisory is in `qs.stringify({ arrayFormat: 'comma' })`, and nothing in this tree calls `qs` at all (grep: no import, no `arrayFormat`) — so it is recorded as a **deferred** moderate with that reasoning rather than forced past a tilde range. An `overrides` entry is in the root manifest so a clean `npm ci` on a future Express will take it |
| **D-2** | **Medium** | `npm ls --depth=0` **errors** on this tree while the checklist claims it is clean. | **open** |
| **D-3** | **Medium** | CI has **no dependency gate and no e2e job**: `ci.yml` runs format/lint/typecheck/build/coverage — never `npm audit`, never `test:e2e`. | **open** |
| **D-4** | **Medium** | `uuid` is imported in **23 production modules across 51 call sites**, and the web hand-rolls `crypto.randomUUID()` in ~12 more places; two suites stub `crypto` to get deterministic ids. | **open** |

### Bugs, gaps and stale records

| # | Finding | Evidence | State |
| --- | --- | --- | --- |
| **B-1** | **16 of the 31 Tier B files still have no sibling test** — the security pass wrote 9 (`auth.ts`, `modelResolver.ts`, `registerApiRoutes.ts`, `runSchedule.ts`, `vectorRepository.ts`, `imapActions.ts`, `securityPolicy.ts`, `state.ts`, `collection.ts`), and the audit leaned on those hardest. | `01-file-notes.md` Tier B (I-21) | **closed except one** — 143 tests across 19 suites; 30 of 31 rows are `[x]`. The single row still `[ ]` is `channelService` (its storage/redaction/approval half is driven through `channels.test.ts`; the agent turn and the platform transports are not). The barrels and `test-utils` were **decided**, not skipped |
| **B-2** | `test-utils/**` sits inside the server's coverage denominator while the web excludes `src/test/**` (I-19). | the vitest configs | **open** |
| **B-3** | Vitest config comments carry stale measured figures (I-20). | same | **open** |
| **B-4** | 11 query modules have no direct test (I-24). | `01-file-notes.md` | **open** |
| **B-5** | `emailThreadParser` under-counts space-separated quote levels (`> >` reads as one) (I-28). | pinned in its suite | **deferred** — changing it changes what the Inbox renders |
| **B-6** | A typo mount serves the outputs directory at a **second** path (`/files/lofoaistudio`); the comment claims bookmark compatibility that never described a real URL. | `routes/api.ts:143-146` | **open** — deleted (owner decision) |
| **B-7** | I-6 and I-27 are **already fixed in the tree**; I-7 needs re-scoping to what `npm ls` actually says. | `04-issues.md` | **open** |
| **B-8** | Packaged-build gaps remain: E-6 (`LICENSE` resolution) and E-7 (`model-viewer`'s CDN decoders). | `04-issues.md` | **closed** — both fixed in the release pass: `LOFIAISTUDIO_LICENSE_FILE` (set by the launcher) and the self-hosted decoders under `apps/web/public/decoders/`. The only packaged step still unrun is `electron-builder` itself, which needs its code-signing tools from `github.com` |
| **B-9** | **A suite opened the user's real store.** `agentTools/skillTools.test.ts` stubs every repository, but `db` sits on the import path of the module under test, so the real SQLite file opened — a write hazard, and a lock race that surfaced as `disk I/O error` when another process held it. Found by the full run *after* the dependency install. | `agentTools/skillTools.test.ts` (pre-fix) | **closed** — the temp `LOFIAISTUDIO_CONFIG_DIR` is set before a **dynamic** import (a static import is hoisted above the statement), the P-1 pattern from `15-projects-sprint.md`; green in isolation and beside the whole 203-file run |
| **B-10** | The `npm ls --depth=0` claim, and three stale issue rows (I-6, I-27, I-7), disagree with the tree. | `04-issues.md`, `11-release-checklist.md` | **open** — S5 closes the rows |


---

## S1 — Boundary fixes `[ ]`

Blocking for the tag. Four commits, in this order, each with the test that fails before it.

### S1.1 — S-1 / S-2: the Storage read and delete contract

```
GET    /api/storage/read?sourceId=&path=<relative>
DELETE /api/storage/delete?sourceId=&path=<relative>
```

| Change | File |
| --- | --- |
| Both routes resolve through `resolveInsideSource`; unknown source **400**, escaping path **403**, a directory **409** | `apps/server/src/routes/api/storage.ts` |
| A directory is refused because "delete a folder" is a different action the panel does not have | same |
| Client sends the source and the relative path (both already on `StorageFileInfo`) | `apps/web/src/lib/queries/storage.ts` |
| Suite: absolute path refused, `..` refused, sibling root refused, unknown source refused, a real read works, a real delete works, a folder refused | `routes/api/storage.test.ts` |
| Panel still reads a JSON buffer and deletes a file (bodies asserted) | `StoragePanel.test.tsx` |

### S1.2 — S-3: the traversal guard

`resolveInsideSource` adopts the rule `routes/api/code.ts:143` already uses:

```ts
const rel = relative(resolve(root), target);
if (!rel || rel.startsWith('..') || isAbsolute(rel)) return undefined;
```

The pinned hole in `storageSources.test.ts` **becomes a refusal** — the comment is replaced with
the reason it now refuses, not deleted (the contract-change rule in
`docs/context/panel-refactor-pattern.md`). One indexer test proves the walk cannot leave the
source either.

### S1.3 — S-4: the admin gate

`requireAdminWhenEnforced` replaces the boot-time branch: auth off ⇒ open (single-user install,
as designed); auth on ⇒ `requireAuth` + `requireRole('owner','admin')`, evaluated **per
request**. Proven twice: a middleware unit test, and a route test that registers the owner and
then asserts `/api/users` is 401 for a caller with the launch token but no session — in the same
process, which is the regression S-4 describes.

### S1.4 — S-11: the webhook exemption

| Rule | Implementation |
| --- | --- |
| The webhook's own token is the credential | `POST /api/webhooks/trigger/:token` |
| The exemption is one **normalised, segment-exact prefix** | `TOKEN_EXEMPT_PREFIXES` in `transportSecurity.ts`; decoded, collapsed, and required to end in `/` |
| Host + Origin still apply — and that is what keeps the browser out | a cross-site page sends `Origin` ⇒ **403**; a server-to-server caller sends none ⇒ allowed |
| Constant-time compare, 404 parity for unknown/disabled | `routes/api/webhooks.ts` |
| Its own 1 MB body cap (not the global 50 MB) — the body becomes a stored run `input` | the route |
| Rate limit stays | `webhookRateLimit()` |

**Reachability, told truthfully** (`docs/context/jobs.md`): with LAN mode off the server binds
loopback, so "external" means a process **on this machine**, a **tunnel** forwarding to loopback
*and* named in `LOFIAISTUDIO_ALLOWED_HOSTS`, or **LAN mode**. The webhook card prints the
callable URL and that caveat.

## S2 — Hardening & surface reduction `[ ]`

S-5 (upload `limits` + temp cleanup), S-6 (token gate before the body parsers), S-7 (constant
mask + `hasKey` + refuse a `•` on write), S-8 (`Origin`/`Host` on the `/ws` upgrade), S-9
(`connect-src 'self'`), S-10 (drop `credentials`), S-12 (pin both HTML sinks), B-6 (delete the
typo mount).

## S3 — Supply chain `[ ]`

1. **D-4** — `newId()` (UUIDv7, monotonic counter, `getRandomValues` with a `randomUUID`
   fallback so the two stubbing suites stay deterministic); 23 server modules / 51 sites, ~12
   web sites, both hand-rolled generators deleted; `uuid` + `@types/uuid` removed.
2. **D-1** — `node-llama-cpp` (the critical advisory), `body-parser`, `zod` ≥ 4.6.6, `qs`,
   `ip-address`, `mailparser`, and `nodemailer` 10 (one module, three call sites).
3. **D-2 / D-3** — `npm ls` truth, plus `npm audit --omit=dev --audit-level=high` and the e2e
   job in CI.

## S4 — Boundary test net + Tier B `[x]`

The boundary properties are now suites rather than comments:

| Suite | Tests | What it pins |
| --- | --- | --- |
| `src/security/filesystemBoundary.test.ts` | 36 | **the inventory**: every path-taking endpoint (12) × three escape spellings (POSIX `..`, Windows `..\`, single-level) — refused as a client error, and the canary outside the root never returned |
| `src/security/secretBoundary.test.ts` | 4 | a canary seeded into every secret-bearing collection (cloud key, channel token, social secret) is absent from every read — plaintext **and** `enc:v1:` |
| `src/security/adminGate.test.ts` | 1 | the gate follows the flag at runtime, in one process, without a restart |
| `services/auth/state.test.ts` | 6 | the flag is off unless `true`; the stored policy coerces a hand-edited value and does not share the defaults array (the recorded bug) |
| `services/repositories/collection.test.ts` | 5 | every route write goes through merge semantics, and a `Patch` key set to `undefined` **clears** |
| `routes/api/auth.test.ts` | 12 | owner bootstrap; registration **closed** to a stranger once an account exists; an unknown address and a wrong password answer **identically**; lock-out refused before the password is checked; a password change revokes every session |
| `routes/api/modelResolver.test.ts` | 10 | the strict check (model modality **and** adapter capability), runtime narrowing, local-first order, `stt` vs `tts` |
| `routes/api/registerApiRoutes.test.ts` | 2 | the whole **34-prefix mount table**, once each — a router that is written but never mounted is invisible otherwise |
| `services/jobs/runSchedule.test.ts` | 8 | agent vs workflow, the **job's own** trigger, both `lastRunAt` fallbacks, the 400/404 refusals |
| `services/vectors/vectorRepository.test.ts` | 12 | totals derived from chunks, **transactional** per-file replace (a shorter re-index leaves nothing stale), touch-without-re-embed, cascade delete |
| `services/email/imapActions.test.ts` | 11 | a failure is an **outcome, not a throw**; `MOVE` vs copy-then-delete; a refused copy never deletes the only copy |

The SSRF boundary already had its own 15-test suite (`services/ssrfGuard.test.ts`), and the HTML
sinks their two; S4 recorded those rather than duplicating them.

**Coverage held, not lowered.** Adding guards and branches tripped four per-file pins — which is
what they are for. Three were covered (the upload mapper's refusals, the two cloud-mask shapes, the
webhook's tokenless row); two arms are genuinely unreachable in a suite and are now **named in the
config** with the reason: `storageSources`' different-drive `isAbsolute` arm, and `storage`'s
`read`/`delete` catch (every filesystem failure those routes can produce is a 4xx now).

## S5 — Documentation truth `[x]`

- **`docs/context/security.md`** — new: the boundary per surface, the rules worth not breaking, what
  is deliberately absent, and the test map.
- Corrected measurements in `09-test-coverage-plan.md` and `11-release-checklist.md` (they disagreed
  with each other), the `04-issues.md` rows (I-6 / I-7 / I-27 closed as stale, I-40 recorded, I-36 …
  I-39 added for this pass), the webhook reachability table in `docs/context/jobs.md`, the runtime
  gate in `docs/context/auth.md`, the file-action contract in `docs/context/storage.md`, and the
  "Ids" rule in `06-conventions.md` §10a.
- `CHANGELOG.md` gained **Security**, **Changed** (the storage route contract, UUIDv7) and
  **Removed** (`uuid`, `@types/nodemailer`).

## S6 — Release `[ ]`

Date the changelog, run the six gates, `npm ci` + build on Node 22 and 24, tick the checklist
**in the release commit**, then tag `v0.2.0` on that commit.

---

## Verification

Baseline on the tree as found (`0f3fc8f`), **before** any fix:

| Check | Result |
| --- | --- |
| `npm run format:check` | **clean**, exit 0 |
| `npm run lint` (`--max-warnings 0`) | **clean**, exit 0 |
| `npm run typecheck` (all workspaces) | **clean**, exit 0 |
| `npm run test:coverage` | exit **0** — server **93.51 / 84.11 / 94.55 / 94.99** (202 files, 3 298 tests); web **79.26 / 70.11 / 76.52 / 79.41** (260 files, 3 035 tests); desktop **100 / 100 / 100 / 100** (4 files, 16 tests); shared **97.55 / 88.98 / 98.59 / 98.96** (30 files, 357 tests) |
| `npm run test:e2e` | recorded below |
| `npm audit --omit=dev` | **10 advisories** — 2 critical, 4 high, 4 moderate (`audit-0.2.0.json`) |
| `npm ls --depth=0` | **errors** — recorded as D-2 |

**These four coverage figures supersede both existing sets.** `09-test-coverage-plan.md`
(93.69 / 84.74) and `11-release-checklist.md` (93.51 / 84.10) disagree with each other and with
this run; S5 replaces both with the numbers above, cited once.

### After the fixes (this session)

| Check | Result |
| --- | --- |
| `npm test -w @lofiaistudio/server` | **228 files / 3 519 tests**, exit 0 (baseline 3 298 — **221 added**, 78 boundary + 143 Tier B) |
| `npm test -w @lofiaistudio/web` | **260 files / 3 035 tests**, exit 0 |
| `npm test -w @lofiaistudio/shared` | **31 files / 363 tests**, exit 0 (6 are the new `ids.test.ts`) |
| `npm run test:coverage` (all four) | exit **0** — server **93.88 / 84.75 / 95.14 / 95.27**, web **79.26 / 70.10 / 76.51 / 79.42**, desktop **100** across the board, shared **97.53 / 88.85 / 98.61 / 98.88** |
| `npm run lint` (`--max-warnings 0`) | exit **0** |
| `npm run format:check` | exit **0** |
| `npm run typecheck` (all workspaces) | exit **0** |
| `npm run build` (shared → server → web) | exit **0** |
| `npm run test:e2e` | exit **0** — 12 steps |
| `npm audit --omit=dev --audit-level=high` | exit **0** — 10 advisories → **1** moderate (`qs`; see D-1) |
| `npm ls --depth=0` | **errors** — recorded as I-40 (an npm CLI limitation on this workspace layout) |

Two tests were **proved to fail on the pre-fix code** before being accepted, because a test that
cannot fail is not evidence: `security/adminGate.test.ts` (`expected 401, got 200`) and the
app-level ordering test for the body parser (a malformed body would have been a 400 from
`express.json` rather than a 401 from the gate).

#### The Tier B tranche (2)

The fifteen suites that closed the rest of the list found **three behaviours by running them that
reading had not**:

- **`seed/lofiaistudio-project.ts` returned its module arrays by reference.** A caller that edited
  the project it was handed (a test popped a node) corrupted the template for every later call — the
  same aliasing hazard as `securityPolicy`'s shared defaults array. It now returns copies, and the
  suite asserts it.
- **`openAiToolRound` reports a tool-call turn as `content: undefined`, not `''`.** `content: null`
  on the wire is "no prose", and the two are different to the loop that feeds the next round.
- **`EmailSyncService` reports capabilities as a `string[]`,** not a Set — `describeCapabilities`
  calls `.includes`, so the fake session had to answer in the real shape before the failure path
  could even be reached.

Two more were **already recorded and confirmed, not newly fixed**: the app's folder vocabulary
(`providerFolder: 'INBOX'` mapped to `folder: 'inbox'`) is applied on the way in, and the channel
route drops an invalid `platform` rather than coercing it, leaving the service's documented default.

---

## What this sprint will not do

SSO / 2FA / SAML / OIDC; social inbox pushes; per-org permission matrices; a sandbox for the
Code panel's `▶ Run`; recurrence expansion; the in-process llama.cpp rebuild
(`13-llamacpp-lfm3.md`); packaging and signing (`14-electron-sprint.md` Phase 3); a marketplace
registry. Each is a decision the release does not make, and each stays a recorded absence rather
than a gap.

