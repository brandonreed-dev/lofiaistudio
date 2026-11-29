# Security boundary

What actually stops what, per surface, and which module owns each rule. This is the page the
context set was missing: the boundary used to live only in code comments and inside `auth.md`.
The audit that produced it is `docs/refactor/16-security-audit.md`.

## Where it lives

| Concern | File |
| --- | --- |
| Launch token, Host/Origin allowlists, the two exemptions | `apps/server/src/services/transportSecurity.ts` |
| The native-app origins and the CORS factory (mounted before the gate) | `apps/server/src/services/mobileOrigins.ts`, `apps/server/src/services/apiCors.ts` |
| Where the guards are mounted (and in what order) | `apps/server/src/app.ts`, `apps/server/src/routes/api.ts` |
| The `/ws` upgrade | `apps/server/src/websocket/index.ts` |
| Sessions, API tokens, password hashing, the auth flag | `apps/server/src/services/auth/*` |
| The account/role/policy gate | `apps/server/src/routes/api/authMiddleware.ts` (`requireAdminWhenEnforced`) |
| File roots and their traversal guard | `apps/server/src/services/storageSources.ts` (+ `routes/api/code.ts` for workspaces) |
| Outbound guard (SSRF) | `apps/server/src/services/ssrfGuard.ts` |
| Secrets at rest | `apps/server/src/services/{keyProvider,cloudKeys}.ts` |
| Masking on read | the eight routes that return a stored credential |
| Client HTML | `apps/web/src/lib/htmlSanitizer.ts`, `apps/web/src/components/panels/chat/MarkdownRenderer.tsx` |

## The boundary, per surface

### Transport

Three independent controls, because "it is only localhost" is not one — **any page the user
visits can send requests to `127.0.0.1`**:

| Control | Stops | Note |
| --- | --- | --- |
| **per-launch token** | a page that merely knows the port | `X-LoFi-Studio-Token`, deliberately not `Authorization` (that is the user's session) |
| **Host allowlist** | DNS rebinding | loopback names, the app's own origins, plus `LOFIAISTUDIO_ALLOWED_HOSTS` |
| **Origin allowlist** | cross-site `fetch`/XHR | a missing `Origin` is allowed, which is what lets `curl` and the scheduler work |

Exemptions, all deliberate and all narrow:

- `/health` — a supervisor probes liveness without a secret.
- `/api/files/**` — `<img>`/`<video>` cannot attach headers. It stays behind the Host check and
  rejects `Sec-Fetch-Site: cross-site`, except for a request whose `Origin` is a configured
  native-app origin (the shell's WebView is legitimately cross-origin, and its media elements set
  `crossOrigin`). A web page's cross-site media load is still refused.
- **The credential-establishing auth routes** — `/api/auth/status`, `/api/auth/login` and the two
  password-reset endpoints. A paired phone has no launcher token *before* it signs in, so a sign-in
  screen behind that token would answer 401 to the very client it exists for. They grant nothing
  without a password, are rate-limited per IP, answer identically for unknown addresses, and reveal
  only whether accounts are enforced. **`/api/auth/register` is deliberately not exempt**: the owner
  account is created by the machine's own browser, and an open register would let any page on the
  network claim a fresh install first.
- `/api/webhooks/trigger/**` — the one endpoint meant for an external caller. Its own per-webhook
  token is the credential; Host + Origin still apply (a browser sends `Origin`, a server does
  not), the compare is constant-time, unknown and disabled answer the same 404, the body is capped
  at 1 MB, and the rate limit stays. See `docs/context/jobs.md`.
- **A live device credential instead of the launch token** — a paired phone (or a script) presents
  a session or a `lofi_` personal API token in `Authorization`, because the launch token is minted
  per launch and only ever exists on the machine running the Studio. The check is **injected by the
  API mount**, not imported here, so this module stays free of the store; the same
  `resolveBearerCredential` answers the `/ws` upgrade, so the two gates cannot disagree. Scope and
  account status are still enforced by `requireAuth` (and a `read` token cannot open a socket — a
  socket carries chat turns). See `docs/context/mobile.md`.

**The native app shell is the second cross-origin client.** Its WebView origins
(`capacitor://localhost` on iOS, `https://localhost` on Android) are added to the Origin allowlist
by `services/mobileOrigins.ts`; `LOFIAISTUDIO_MOBILE_ORIGINS` replaces the list and `none`
disables it. Two details are load-bearing:

- **CORS is mounted before the token gate.** A preflight carries no credential by design, so a
  gate in front of CORS would answer 401 to the question and the real request would never be sent.
  The preflight reveals only the allowlist decision; the actual request still needs a session or
  `lofi_` token, and a 401 now carries the CORS header so the client can read it.
- **A custom-scheme origin is compared as a raw string.** `new URL('capacitor://localhost').origin`
  is `'null'` (the parser gives a non-special scheme an opaque origin), so a list built from
  `URL.origin` would never match a WebView's header.

These origins are not authentication — any native app can send an `Origin` it chooses. The token
remains the boundary. The sprint record is `docs/refactor/18-capacitor-sprint.md`.

**Downloads and the microphone are platform-mediated.** A downloaded file is written to the app's
cache and handed to the system share sheet; the app requests no broad storage permission, and the
user decides whether and where to keep it. The microphone permission is requested at record time,
not at launch, and recording stays in the WebView (`MediaRecorder`) — there is no native recorder.
Uploads use the system file picker (the Storage Access Framework), not a storage permission. The
connected shell's `/health` banner is the same unauthenticated liveness route and reveals only
reachability. **Unpairing** revokes the device token; **disconnecting** only forgets it locally, so
an app can leave a Studio without invalidating a credential the user may still need.

The token is checked **before any body is parsed** — an unauthenticated 50 MB upload attempt costs
a 401, not 50 MB of memory. `normalisedRequestPath` decodes and collapses `..` before any
exemption is decided, so a prefix cannot be borrowed.

### Scopes, and where they are enforced

An API token carries `read` or `write`. `requireAuth` refuses a `read` token on a mutating request,
but it is only mounted where authentication is required (admin surfaces, auth routes, mobile
pairing) — the collection routes are intentionally open on a loopback install. So the scope is
enforced **again** on the whole `/api` mount by `enforceApiTokenScope`, which refuses any mutating
request that presented a token without `write`. Without it, a `read` token could create tasks,
agents and workflows: the one promise a scope makes, false on most of the API.

### Identity

Auth is opt-in: the Studio runs open until the first account exists, and `POST /api/auth/register`
flips `settings.auth.enabled`. That flag is read **per request** (`requireAdminWhenEnforced`, the
WebSocket upgrade, `AuthStatus`) — a boot-time read would leave the admin surfaces open until a
restart, which is what S-4 was.

- Sessions are bearer tokens, SHA-256 at rest, 30-day TTL with a sliding touch; a password change
  revokes every session.
- API tokens are `lofi_…`, hashed at rest, shown once, scoped `read`/`write` (enforced at one choke
  point, `requireAuth`), and revoked by a password reset.
- Two write rules are enforced in the route, not the UI: never remove the last active
  owner/admin, never remove or disable yourself (`userWriteGuards.ts`).

### Filesystem

A request never names an absolute path. It names a **source** and a path *inside* it:

```
GET    /api/storage/read?sourceId=lofiaistudio&path=images/render.png
DELETE /api/storage/delete?sourceId=lofiaistudio&path=images/render.png
```

- `resolveInsideSource` is the one guard, and it compares with `path.relative` + a `..` segment
  check — never a string prefix, which would accept a sibling (`outputs-evil` beside `outputs`).
- An absolute path is a 403; an escaping path is a 403; a directory is a 409 (reading one has no
  text; deleting one is an action the panel does not offer).
- Uploads: one file, 512 MB cap declared **on the parser** (multer streams to a scratch file before
  the handler runs), and the scratch copy is removed on every exit including refusals.
- The Code panel's workspaces use the same rule (`safeCodePath`), and `workspace` travels on every
  call so a save cannot land in a root the panel is not showing. An unknown workspace is a 400 —
  never a silent fall back to the default.

### Outbound

`safeFetch` / `assertFetchableUrl` validate the scheme and **every** address a host resolves to, and
follow redirects by hand so each hop is validated. Blocked: loopback, RFC1918, link-local (which
covers `169.254.169.254`), CGNAT, unique-local, multicast and reserved, for v4 and v6. The app's own
origin is allowed, because a legacy `/api/...` skill endpoint is a self-call, and such a request
carries the launch token.

Known limit, stated rather than implied: the address is validated by a DNS lookup and `fetch` then
does its own, so a name whose answer changes in between could still land on a blocked address. True
pinning needs an `undici` `Agent`.

### Secrets

| Rule | Where |
| --- | --- |
| Encrypted at rest (AES-256-GCM, `enc:v1:` versioned) | `cloudKeys.ts` |
| The key from env → OS keychain → a `0600` file | `keyProvider.ts` |
| **Never returned** — a constant mask plus `hasKey` | every read; the cloud route is the reference |
| **A blank field means "unchanged"**, and an echoed mask is ignored | the cloud, channel, social and mailbox editors |
| A mask is never built from the stored value | S-7: slicing ciphertext leaked 12 characters and told the user nothing |
| The log never carries a token or a password | `logger.ts` redaction + the activity-row rule |
| **The Android release keystore and its passwords live only in the environment or CI secrets** | `apps/mobile/android/app/build.gradle`, `scripts/bundle-android.mjs`; `*.jks`/`*.keystore`/`keystore.properties` are ignored |

### Client HTML

Model output and mail bodies are the two places untrusted text becomes markup. `MarkdownRenderer`
escapes everything and allowlists link schemes (`http`/`https`/`mailto`/relative) before emitting an
`href`; `htmlSanitizer` parses into a detached document and keeps a fixed tag and attribute
allowlist (`<img>` is not in it, so a tracking pixel cannot load either). Both have suites.

## Rules worth not breaking

- **A new path-taking route must go through `resolveInsideSource` or `safeCodePath`.**
  `apps/server/src/security/filesystemBoundary.test.ts` is the inventory that catches one which does
  not.
- **A new read returning a stored credential must mask it with a constant.**
  `apps/server/src/security/secretBoundary.test.ts` seeds a canary into every secret-bearing
  collection and fails if any read returns it — plaintext *or* ciphertext.
- **A new exemption from the launch token needs the argument the webhook has**: its own credential,
  Host + Origin still applied, a body cap, and a normalised segment-exact prefix.
- **A custom-scheme origin is compared as a raw string.** `URL.origin` is `'null'` for a
  non-special scheme, so a list built from it never matches a WebView's `Origin`.
- **A store release is signed from the environment, never from the repo.** The Gradle release
  config only exists when `LOFIAISTUDIO_ANDROID_KEYSTORE` is set, and `bundle-android.mjs` refuses
  to write an unsigned AAB; a keystore or password in a commit is a leaked signing identity.
- **CORS stays in front of the token gate.** A preflight carries no credential; the actual request
  still must, and a refusal should carry the CORS header so the client can read it.
- **A gate that depends on a stored flag is read per request**, never captured at construction.
- **An error names the field and the reason, never the secret.**

## Not implemented (deliberate)

- **TLS.** The server binds loopback; a certificate for `127.0.0.1` protects nothing.
- **CSRF tokens.** There are no cookie-authenticated state-changing routes, so there is nothing for a
  token to protect; the launch token plus the Origin allowlist cover the browser case.
- **A sandbox for the Code panel's `▶ Run`.** Executing workspace JS needs an execution decision
  (`docs/context/code.md`), not a flag.
- **Content scanning of uploads.** A file is stored as given; the panel classifies by extension.
- **Rate limiting beyond the auth entry points and the webhook.** The rest is loopback traffic from
  the user's own machine.
- **Pinning the resolved IP** (above).

## Tests

| Area | File |
| --- | --- |
| Token, Host, Origin, the media exemption, the webhook exemption and its traversal spellings | `apps/server/src/services/transportSecurity.test.ts` |
| The native-app origin list: defaults, `none`, normalisation, the raw custom-scheme comparison | `apps/server/src/services/mobileOrigins.test.ts` |
| A shell preflight before the gate, a 401 that keeps its CORS header, and the shell media allowance | `apps/server/src/app.test.ts`, `.../transportSecurity.test.ts` |
| The shell origin on `/ws`, and its refusal when the list is off | `apps/server/src/websocket/index.test.ts` |
| The release version/signing wiring and the generated icons/splash | `apps/mobile/src/nativeProject.test.ts` (the signing test asserts the env-only config) |
| A signed AAB is built only with the four `LOFIAISTUDIO_ANDROID_KEYSTORE*` variables | `npm run mobile:bundle:android`; the workflow's `jarsigner` check |
| The cross-origin flow over real HTTP + WebSocket, without LAN mode | `npm run test:mobile:shell` (`scripts/capacitor-smoke.mjs`) |
| The **filesystem sweep**: every path-taking endpoint × three escape spellings | `apps/server/src/security/filesystemBoundary.test.ts` |
| The **secret sweep**: a canary in every secret-bearing collection, asserted absent from every read | `apps/server/src/security/secretBoundary.test.ts` |
| The admin gate follows the flag at runtime (proved against the pre-fix code) | `apps/server/src/security/adminGate.test.ts` |
| SSRF: every blocked range, redirect-to-metadata, every DNS answer, self-origin | `apps/server/src/services/ssrfGuard.test.ts` |
| The traversal guard itself, including the sibling-prefix case | `apps/server/src/services/storageSources.test.ts` |
| Upload cap, temp cleanup, directory refusals | `apps/server/src/routes/api/storage.test.ts` |
| Ordering: the token gate before the parser; the webhook reached without a token | `apps/server/src/app.test.ts` |
| Masking per route | `cloudProviders.test.ts`, the `channels` / `social` / `inbox` route suites |
| The auth flag and the stored policy (no shared defaults array) | `apps/server/src/services/auth/state.test.ts` |
| Every route write goes through the merge/clear contract | `apps/server/src/services/repositories/collection.test.ts` |
| The `/ws` upgrade refuses a foreign origin | `apps/server/src/websocket/index.test.ts` |
| The two HTML sinks | `apps/web/src/lib/htmlSanitizer.test.ts`, `.../chat/MarkdownRenderer.test.tsx` |

```sh
npm test -w @lofiaistudio/server -- src/security src/services/transportSecurity.test.ts src/services/ssrfGuard.test.ts
npm test -w @lofiaistudio/server -- src/services/storageSources.test.ts src/routes/api/storage.test.ts src/app.test.ts
npm test -w @lofiaistudio/web -- src/lib/htmlSanitizer.test.ts src/components/panels/chat/MarkdownRenderer.test.tsx
```
