# Accounts & Authentication

How sign-in, account creation, sign-out, password changes and role permissions
work — what is enforced, what is deliberately not implemented, and where each
piece lives.

## Where it lives

| Concern | File |
| --- | --- |
| Sign-in / create-account page | `apps/web/src/components/panels/auth/AuthPage.tsx` |
| Pure form rules (mode, validation, copy) | `.../auth/authHelpers.ts` |
| Form controller (fields + submit) | `.../auth/hooks/useAuthForm.ts` |
| Card shell / form / password form | `.../auth/parts/{AuthCard,AuthForm,ChangePasswordCard}.tsx` |
| Session + auth status store | `apps/web/src/stores/authStore.ts` |
| Auth API client | `apps/web/src/lib/services/authService.ts` |
| Bearer-token persistence | `apps/web/src/lib/authToken.ts` |
| Remembered accounts ("switch user") | `apps/web/src/lib/authAccounts.ts` |
| Account menu (sidebar tile) | `apps/web/src/components/layout/AccountMenu.tsx` |
| Route gate | `RequireAuth` in `apps/web/src/routes/router.tsx` (`/login` is public) |
| Password hashing / sessions / auth flag | `apps/server/src/services/auth/{password,sessions,state}.ts` |
| Auth routes | `apps/server/src/routes/api/auth.ts` |
| Route guards | `apps/server/src/routes/api/authMiddleware.ts` (`requireAuth`, `requireRole`) |
| Shared account policy | `packages/shared/src/authPolicy.ts` |
| Roles catalogue + defaults | `packages/shared/src/roles.ts`, `types/roles.ts` |
| Roles routes | `apps/server/src/routes/api/roles.ts` |

## First run is forced setup

A fresh install has no users, and the router's auth gate now sends every visit to `/login` in that
state — the first screen is **create the owner account**, not an open workspace. Registering that
account bootstraps the owner and flips auth on, so every later visit follows the normal rule. A
studio that deliberately runs with auth off but already has accounts stays open.

After the first sign-in, `Layout` shows a four-step **first-run tour** (welcome, connect a runtime,
choose a model, make something) once per account per browser. Its completion flag is local
(`localai-onboarded:<userId>`), so a second account on the same machine still gets the tour.

## Auth is opt-in and local-first

The Studio runs **fully open** until the first account exists. Creating that
first account sets `settings.auth.enabled`, which:

- makes `RequireAuth` bounce an unauthenticated visit to `/login`;
- puts `requireAdminWhenEnforced` in front of `/users`, `/organizations`,
  `/organizationMembers`, `/userSessions`, `/roles` and `/security` — the gate reads the stored
  flag **per request**, so registering the owner closes those surfaces immediately rather than
  at the next restart (S-4 in `docs/refactor/16-security-audit.md`);
- hides the Users/Roles/Organizations entries from the sidebar for non-admins.

A single-user install therefore never sees a sign-in screen, and nothing about
that changes until the user chooses to create an account. That is a product
decision, not an oversight — and it is why `/login` stays reachable (with a
"Back to the Studio" link) while auth is off.

## Data model

`AuthStatus` (shared) is what the client gates on:

```ts
{ enabled: boolean; hasUsers: boolean; registrationOpen: boolean }
```

- `registrationOpen` is true on a fresh install (`!enabled || users.length === 0`).
  Once accounts exist, `POST /register` requires an owner/admin session, so the
  page hides the mode toggle and shows *"Registration is closed"* instead of
  offering a form whose submit would be a 403.

A **session** stores only a SHA-256 hash of its bearer token (`UserSession`), so
a leaked store cannot be replayed. The raw token is returned once, at creation,
and lives in `localStorage` under `localai-auth-token`. TTL is 30 days with a
sliding `lastActiveAt` touch on every authenticated request.

Passwords are hashed with Node's built-in **scrypt** (`scrypt$N$r$p$salt$hash`,
N=2¹⁴, r=8, p=1) and compared with `timingSafeEqual`. `MIN_PASSWORD_LENGTH` lives
in `packages/shared/src/authPolicy.ts` so the form's hint, its `minLength`, and
the server's guard are one number (they used to be three independent literals).

## API

| Route | Auth | Purpose |
| --- | --- | --- |
| `GET /api/auth/status` | public | `AuthStatus` — the boot check |
| `POST /api/auth/register` | public on a fresh install, else owner/admin | create an account; the first one becomes `owner` and flips auth on |
| `POST /api/auth/login` | public | exchange credentials for a bearer token |
| `POST /api/auth/logout` | session | revoke the current session |
| `GET /api/auth/me` | session | the current user (session restore on boot) |
| `PUT /api/auth/password` | session | change the password; **revokes every session** for the user |
| `GET/POST/PUT/DELETE /api/roles[/:id]` | owner/admin when enforced | the role matrix (see *Roles*) |
| `POST /api/roles/reset` | owner/admin when enforced | restore the built-in defaults |

Login and register are rate-limited (`authRateLimit`), and the failure messages
are deliberately identical for an unknown address and a wrong password.

## The account menu

The sidebar's studio tile is a menu (`AccountMenu`), not a static label with a
sign-out icon. It is state-aware:

| State | Items |
| --- | --- |
| signed in | name + address · **Switch user…** · **Users & Roles** · **Change password…** · **Sign out** |
| signed out / auth off | **Create account** · **Sign in** · **Users & Roles** |

- *Users & Roles* is hidden for a non-admin; *Create account* / *Sign in* only
  appear when nobody is signed in.
- *Change password…* is hidden when the account has no local password
  (`hasPassword === false`).
- It is built on `@radix-ui/react-dropdown-menu`, the same Radix family the app
  already uses for dialog/select/tabs/tooltip.

## Switching users is honest about its cost

A session is a bearer token for **exactly one user**, so there is no
password-less "switch account" to offer. *Switch user…* therefore:

1. calls `logout()` (revoking the session server-side),
2. navigates to `/login?switch=1`,
3. lists the accounts this browser has signed in as (email + display name only,
   capped at 5, key `localai-auth-known-accounts`) so the address does not have
   to be retyped.

The password is still required. The menu says so in the item's hint rather than
implying a one-click switch.

## Changing a password ends the session

`PUT /api/auth/password` calls `revokeAllSessions(userId)` — a leaked token
should die with the password. The client mirrors that: `authStore.changePassword`
clears the token and the user on success and sets a one-shot `notice`, so the
gate lands on `/login` showing *"Password changed. Sign in again with your new
password."* Reporting success while holding a dead token would make the next
request fail with a confusing 401.

## Personal API tokens

A script authenticates with `Authorization: Bearer lofi_…` instead of a session token.

| Fact | Where |
| --- | --- |
| Minted and revoked | `POST /api/users/:id/tokens`, `POST /api/users/:id/tokens/:tokenId/revoke` |
| Stored | `apiTokens` collection, SHA-256 hash only (`services/auth/apiTokens.ts`) |
| Shown | Once, in the response to `POST`; the list carries a 12-character prefix |
| Accepted | `requireAuth`, beside a session token, recognised by the `lofi_` prefix |
| Scoped | `read` refuses a non-safe method (403); `write` behaves like a session |
| Lifetime | Optional `expiresAt`; an expired token is revoked lazily on the next use |
| `lastUsedAt` | Written at most once a minute, so a busy client does not write per request |

Revoking is a write, not a delete: the row keeps its `revokedAt` so a list can explain what
happened. `hashToken` lives in `services/auth/tokenHash.ts` rather than `sessions.ts` because
three credential types share it (sessions, tokens, reset codes) and a test that stubbed the
session module used to stub the hash out from under the other two.

## Password reset by mail

`POST /api/auth/password/reset/request` mints a single-use code and mails it through the Inbox's
connected SMTP account (`services/auth/passwordReset.ts`). Three rules:

1. **No account enumeration.** The response is `{ ok: true }` for every address — unknown,
   disabled, passwordless, or a failed send. The real outcome goes to the server log.
2. **Single use, 30 minutes.** Hashed at rest, marked used in the same call that sets the
   password, and the token is dropped if the mail fails so nothing live exists that nobody can use.
3. **A reset revokes everything.** Every session *and* every API token for the account.

`POST /api/auth/password/reset/confirm` applies the stored password policy **before** spending the
code, so a rejected weak password does not cost the user their link. Invalid, expired and
used codes answer with one message.

## Roles

`Role` (`owner | admin | member | viewer`) is the single union the app compares
against — `requireRole(...)`, the sidebar's admin gate, and organization member
rows all use it.

The permission matrix is real data, not UI state. It used to be a `useState`
prototype in `panels/roles/RolesPanel.tsx` that reset on every navigation; it now
lives in a `roles` collection served by `apps/server/src/routes/api/roles.ts`.

- **The catalogue is shared.** `ROLE_CAPABILITY_GROUPS` / `ROLE_CAPABILITIES` /
  `DEFAULT_ROLE_PERMISSIONS` live in `packages/shared/src/roles.ts`, so the
  server's seed, its validator and the tab's checkboxes cannot drift.
- **The four built-ins are seeded lazily.** A middleware inserts any missing role
  before serving a `/roles` request, so a fresh install is never empty and a
  future catalogue addition appears without a migration. `ensureBuiltInRoles`
  only ever *adds* — an edited row is kept, never overwritten with defaults.
- **The validator refuses what the UI could not render.** A name outside the
  union, an unknown capability key, or a non-boolean grant is a 400. The
  non-boolean case matters: `"false"` would read as checked.
- **On update the stored row is merged in**, so a partial patch is judged against
  the row it would produce. A patch that names no stored row falls through to the
  404 rather than a misleading 400.
- `POST /roles/reset` backs the tab's *Reset defaults*.

The tab is app-wide, not per-organization: the `Role` union is not scoped to an
org, so the tab is available whether or not an organization is selected.
**Org-scoped roles are not implemented** — organization member rows carry a
`Role` but no separate matrix.

### Where the tab lives

`/roles` **redirects to `/users?tab=roles`**. The Users panel's tab is URL state
(`usersPanelHelpers.parseUsersTab`), which is what makes the redirect a real deep
link instead of a bounce. The route, the `View` union entry and `VIEW_LABELS`
all survive, so `pathForView('roles')` and existing bookmarks keep working.

## Security policy

The password, session, lock-out, invitation and registration rules are **stored** and
enforced, edited from the Users console's **Security** tab (`docs/users.md`).

- The record lives in a keyed setting (`settings.security`) behind
  `GET`/`PUT /api/security`, gated owner/admin when auth is enforced. It is deliberately
  *not* a field on `AppSettings`: `PUT /api/settings` is not auth-gated, and a policy that
  can lower the password floor must be.
- `packages/shared/src/securityPolicy.ts` owns the defaults, the limits and the validator,
  so the panel's editor and the server's route refuse the same values.
- The two fields a sign-in form needs are published on the public `AuthStatus`
  (`passwordMinLength`, `passwordRequireMix`), and both the sign-in page and the
  change-password card hint and validate with those numbers. They used to read the shared
  `MIN_PASSWORD_LENGTH` constant, which would promise 8 after somebody raised the policy.
- The defaults reproduce the behaviour this build had before the policy was storable: an
  8-character minimum, no mix rule, a 30-day session, **no lock-out**, a 7-day invitation
  and any domain. An install that never opens the tab behaves exactly as it did.

| Setting | Enforced at |
| --- | --- |
| `passwordMinLength`, `passwordRequireMix` | `POST /api/auth/register`, `PUT /api/auth/password` |
| `sessionTtlDays` | `createSession` — **new** sessions only, so shortening it cannot sign anybody out mid-use |
| `lockoutAttempts`, `lockoutMinutes` | the login handler, checked **before** the password |
| `inviteExpiryDays` | `POST /api/users` (stamps `User.inviteExpiresAt`) and the register route's duplicate-address message |
| `allowedEmailDomains` | public registration only — an admin may still invite any address |

Lock-out is **per account and off by default**. A local single-user studio that can lock its
own owner out is a worse failure than the IP rate limiter the login route already has, and
the field's own hint says so.

## Sessions

A session is listed, and revocable, per account:

| Route | Purpose |
| --- | --- |
| `GET /api/users/:id/sessions` | that account's live sessions, plus `currentSessionId` when the caller is the account |
| `POST /api/users/:id/sessions/:sessionId/revoke` | end one |
| `POST /api/users/:id/sessions/revoke-all` | end all of them |
| `GET /api/userSessions` | every live session, for the panel's studio-wide figure |

`toSessionSummary` never serializes `tokenHash`, and disabling or removing an account
revokes its sessions — a disabled token already failed `requireAuth`'s status filter, but
revoking makes the revocation visible rather than implied.

**There are no API tokens.** Nothing issues one, nothing accepts one, and the lightbox says
so rather than listing an empty table.

## The audit log

The auth routes write one `ActivityEvent` per sign-in outcome, so the Users console's Audit
tab has real rows: `auth.login.succeeded`, `auth.login.failed`, `auth.login.blocked`,
`auth.logout`, `auth.register`, `auth.password.changed`, and `security.updated` from the
policy route. A **password is never recorded**, in any form — pinned by a test that asserts
the whole activity collection contains neither the correct nor the wrong password.

## Not implemented (deliberate)

- **OAuth / SSO sign-in.** `AuthProviderConfig` exists in `types/organizations.ts`
  but nothing reads it. Local accounts only.
- **Email verification, password reset by email, MFA, invite emails.** An
  "invite" creates a user row with `status: 'invited'`; it does not send mail.
- **Per-organization permission matrices** (see *Roles*).
- **A password-less user switcher** (see *Switching users*).

## Tests

| Area | File |
| --- | --- |
| Session restore, login/register/logout, password change, remembered accounts | `apps/web/src/stores/authStore.test.ts` |
| Pure form rules (mode, validation, copy) | `apps/web/src/components/panels/auth/authHelpers.test.ts` |
| Page wiring: modes, submit, `?email=` / `?switch=1`, notice, a11y | `apps/web/src/components/panels/auth/AuthPage.test.tsx` |
| Account menu: items per state, switch user, sign out, a11y | `apps/web/src/components/layout/AccountMenu.test.tsx` |
| Remembered-account storage (cap, normalisation, no credentials) | `apps/web/src/lib/authAccounts.test.ts` |
| Tab parsing / URL contract | `apps/web/src/components/panels/users/usersPanelHelpers.test.ts` |
| Matrix derivations | `apps/web/src/components/panels/users/rolesHelpers.test.ts` |
| Users panel: tabs, Roles matrix, write payload, a11y | `apps/web/src/components/panels/users/UsersPanel.test.tsx` |
| Catalogue, defaults, seed reconciliation, validator | `packages/shared/src/roles.test.ts` |
| Policy defaults, limits, validation, change summary | `packages/shared/src/securityPolicy.test.ts` |
| Password rules with and without a policy | `packages/shared/src/authPolicy.test.ts` |
| Password hashing + the shared minimum length | `apps/server/src/services/auth/password.test.ts` |
| Roles routes: seed, CRUD, validator, reset | `apps/server/src/routes/api/roles.test.ts` |
| The security policy route: defaults, refusals, audit row, coercion | `apps/server/src/routes/api/security.test.ts` |
| Policy enforcement: passwords, domains, session TTL, lock-out, invites, audit rows | `apps/server/src/integration/authPolicy.integration.test.ts` |
| Guards, register/login/logout/password, roles behind owner/admin | `apps/server/src/integration/auth.integration.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/auth
npm test -w @lofiaistudio/web -- src/components/layout/AccountMenu.test.tsx
npm test -w @lofiaistudio/web -- src/components/panels/users
npm test -w @lofiaistudio/shared -- src/securityPolicy.test.ts src/authPolicy.test.ts
npm test -w @lofiaistudio/server -- src/routes/api/roles.test.ts src/routes/api/security.test.ts
npm test -w @lofiaistudio/server -- src/integration/auth.integration.test.ts src/integration/authPolicy.integration.test.ts
```

The web tests drive the wire with MSW (`@/test/msw`), and the account-menu test
opens the Radix menu with `ArrowDown` rather than a pointer event — Radix listens
for `pointerdown`, which is the flakiest part of the interaction under jsdom.
