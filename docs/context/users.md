# Users, Roles & Organizations

How the Users console reports accounts, what each figure measures, which parts of the
design mock became real settings, and which are deliberately absent.

## Where it lives

| Concern | File |
| --- | --- |
| Panel root | `apps/web/src/components/panels/users/UsersPanel.tsx` |
| Panel-local types | `.../users/types.ts` |
| Claim tables (role/status/provider meta, risky capabilities, audit families) | `.../users/usersCatalog.ts` |
| Pure logic (filter, sort, rows, KPIs, access checks, invite parsing, bulk plan) | `.../users/usersHelpers.ts` |
| Draft ↔ payload rules (profile patch, membership plan, organization patch) | `.../users/usersEditorHelpers.ts` |
| Audit families + filtering | `.../users/auditHelpers.ts` |
| The `?tab=` contract | `.../users/usersPanelHelpers.ts` |
| Matrix derivations | `.../users/rolesHelpers.ts` |
| Reads (users, organizations, memberships, roles, sessions, policy, activity) | `.../users/hooks/useUsersData.ts` |
| The one write surface | `.../users/hooks/useUserActions.ts` |
| Keyboard (`/` search · `n` invite · Esc) | `.../users/hooks/useUsersHotkeys.ts` |
| View state (filters, selection, audit axes) | `apps/web/src/stores/usersStore.ts` |
| Queries | `apps/web/src/lib/queries/users.ts`, `.../queries/security.ts` |
| Parts | `.../users/parts/**` (header, KPIs, tabs, members, roles, organizations, security, audit, lightbox) |
| Shared types | `packages/shared/src/types/{users,organizations,auth,security}.ts` |
| Security policy (defaults, limits, validation) | `packages/shared/src/securityPolicy.ts` |
| The policy's storage + accessor | `apps/server/src/services/auth/securityPolicy.ts` |
| Users routes (CRUD, guard, sessions) | `apps/server/src/routes/api/users.ts` |
| Write guards (pure) | `apps/server/src/routes/api/userWriteGuards.ts` |
| Memberships read | `apps/server/src/routes/api/organizationMembers.ts` |
| Sessions read | `apps/server/src/routes/api/userSessions.ts` |
| Policy routes | `apps/server/src/routes/api/security.ts` |
| Auth routes (policy enforcement + audit) | `apps/server/src/routes/api/auth.ts` |
| Route | `/users` (`routes/routePaths.ts`), nav group **Admin**; `/roles` redirects to `/users?tab=roles` |

## Five tabs over one dataset

| Tab | Content |
| --- | --- |
| **Members** | filter bar (search, role, status, organization, sort), the accounts table, and the bulk bar |
| **Roles & permissions** | the matrix: capabilities down the side, the four roles across the top |
| **Organizations** | a card per organization, and the create/edit dialog |
| **Security** | the stored policy — editable, and enforced |
| **Audit log** | the recorded events for accounts, roles, organizations, sign-ins and the policy |

The active tab is **URL state** (`?tab=members|roles|organizations|security|audit`), which
is what makes `/roles` a real deep link rather than a bounce. The filters, the selection
and the audit axes live in `usersStore`; nothing there is persisted — a stale search that
hides every account is a worse greeting than the full list, and the tab is already in the
URL.

**Retired:** the `workers` tab (an empty placeholder) and the org-scoped `settings` tab
(organization settings are the organization dialog). A stale `?tab=workers` link now
lands on Members.

## What each figure measures

| Figure | Definition | Coverage rule |
| --- | --- | --- |
| Total users | rows in `/api/users` | always |
| Active / Invited / Disabled | the three stored states | always |
| Active sessions | live, unexpired, unrevoked rows across every account (`GET /api/userSessions`) | `—` until the read answers, never `0` |
| Access health | the checks below | "N of M checks pass" |

### Access health: only what can be evaluated

| Check | Reads | Fix |
| --- | --- | --- |
| An Owner is assigned | an account with `role: 'owner'` and `status: 'active'` | *Assign an owner* — open the account and set the role |
| Member role is least-privilege | the stored matrix: `member` must not hold Manage users / license / settings | *Apply recommended defaults* — `POST /api/roles/reset` |
| Every account holds a known role | every user's role is in the stored catalogue | *Open the matrix* |
| No expired invitations | no `invited` row whose stored `inviteExpiresAt` has passed | *Review invitations* |

**The mock's other two checks are absent**, and that is the point: it asks whether admins
use two-factor sign-in and whether invitations expire. This build has no second factor, so
a 2FA check would be permanently red with nothing to click; and an invitation's *expiry* is
now a stored stamp, so the check above is the part of it that can be judged. A failing
check offers an action only when there is something real to do.

## The security policy

The one part of the console that is a **setting** rather than a report. It lives in a keyed
setting (`settings.security`) behind `GET`/`PUT /api/security`, gated owner/admin when auth
is enforced — deliberately *not* a field on `AppSettings`, because `PUT /api/settings` is
not auth-gated and a policy that can lower the password floor must be.

| Setting | Enforced at | Notes |
| --- | --- | --- |
| `passwordMinLength` | register, password change | floor **8** — a policy cannot make the app weaker than it shipped |
| `passwordRequireMix` | register, password change | letter + number + symbol; **off by default**, because every password an existing install uses was accepted without it |
| `sessionTtlDays` | `createSession` | **new sessions only** — an existing row keeps its `expiresAt`, so shortening the policy cannot sign anybody out mid-use |
| `lockoutAttempts`, `lockoutMinutes` | the login handler | per account, checked **before** the password; **0 disables it, and that is the default** — a local single-user studio that can lock its own owner out is a worse failure than the IP rate limiter it already has |
| `inviteExpiryDays` | invite creation, and the register message | stamped as `User.inviteExpiresAt`; it decides whether the row counts as pending and which message a duplicate registration gets |
| `allowedEmailDomains` | public registration | blank allows any domain; an owner/admin may still invite any address |

The two fields a sign-in form needs (`passwordMinLength`, `passwordRequireMix`) are also
published on the public `AuthStatus`, so the sign-in and change-password forms hint and
validate with the numbers the server is enforcing — they used to read the shared constant,
which would promise 8 after somebody raised the policy to 12.

**Not implemented, and listed in the tab as such:** magic link, Google/Microsoft sign-in,
SSO (SAML/OIDC), and two-factor sign-in. Each would need a provider, a second factor or a
SAML client this build does not have, so a toggle would write nothing.

## The mock, and what happened to it

| Mock element | Outcome |
| --- | --- |
| 5 KPI cards | **Kept.** Active sessions is a real studio-wide count, not a per-account guess |
| Access health with a fix per failing check | **Kept**, re-sourced to the four evaluable checks |
| Members table with a **2FA** column | The column is **Provider** — the real stored field. A "2FA off" chip would be a warning nobody can clear |
| Per-row role select | **Kept**, and shown as a badge instead of a select for the last active admin (the server refuses that write) |
| Bulk toolbar | **Kept** (change role, add to organization, disable, remove), with the two refusals named |
| **Resend** an invitation | **Absent** — nothing is emailed, so there is nothing to resend |
| Roles matrix | **Kept**, orientation included. **New role** is absent: `RoleDefinition.name` *is* the `Role` union `requireRole` compares against |
| Owner column locked | **Kept** as a UI rule (the app's gates assume the owner holds everything) |
| Organization description, project chips, default role | **Absent** — not on `Organization`, and a field nothing reads is not a setting |
| Security toggles (magic link, OAuth, SSO, 2FA) | **Absent**, replaced by the enforced policy above |
| API tokens | **Present** — `GET/POST /api/users/:id/tokens`, shown once at creation and revocable per row |
| Audit log with an **IP** column | The column is the event's own message: nothing records an IP |
| Invite dialog with a second step handing out links | **One step** — the endpoint creates `invited` rows and nothing is emailed |
| Per-account permission overrides, per-account project access | **Absent.** `User` has neither field and nothing in the app would enforce an override, so a checkbox would be a setting with no effect |
| Lightbox: Profile / Access / Sessions & tokens / Activity | **Kept**, with Access read-only and the Tokens half of the third tab real |

## The rules the writes keep

Two rules are enforced **server-side** (`userWriteGuards.ts`, wired into the users router
through `createCrudRoutes`'s guard), because a UI guard is a courtesy and not a boundary:

- **Never remove or disable the last active owner/admin.** It fires on a delete, a role
  change away from an admin role, and disabling the account.
- **Never remove or disable your own account.** Demoting yourself is allowed — the rule
  above is what makes that safe.

The panel mirrors both so a control is disabled *with the reason* rather than failing the
whole batch with a 400.

Three more payload rules live in `usersEditorHelpers.ts`, each because a `PUT` **merges**:

- **A profile save sends only the changed fields**, so a rename cannot re-send a status a
  second editor changed meanwhile.
- **A membership change is adds and removes**, not a field write — memberships are their own
  collection keyed by `orgId` + `userId`.
- **An organization's slug is re-derived when the name changes and the slug was not
  edited**, while an explicitly edited slug is respected.

## API

| Route | Purpose |
| --- | --- |
| `GET/POST /api/users`, `GET/PUT/DELETE /api/users/:id` | the generic CRUD surface plus the validator, the guard and invite stamping |
| `GET /api/users/:id/sessions` | one account's live sessions, plus `currentSessionId` when the caller is that account |
| `POST /api/users/:id/sessions/:sessionId/revoke` · `POST /api/users/:id/sessions/revoke-all` | end one session, or all of them |
| `GET /api/userSessions` | every live session — the panel's studio-wide figure |
| `GET /api/organizationMembers` | every membership, so each account's organizations render in one read |
| `GET/PUT /api/security` | the stored policy (owner/admin when auth is enforced) |
| `GET/POST/PUT/DELETE /api/roles[/:id]`, `POST /api/roles/reset` | the matrix (unchanged) |
| `GET /api/activity?type=…` | the audit log's rows, filtered to the console's event types |

`toSessionSummary` never serializes `tokenHash`, and the users route revokes a user's
sessions when the account is disabled or removed — a disabled token already failed
`requireAuth`'s status filter, but revoking makes the revocation visible instead of implied.

`toApiTokenSummary` follows the same rule for API tokens, which are stored (hashed) in the
`apiTokens` collection and listed by prefix. The raw value is returned by `POST` and never by a
read; `requireAuth` accepts `lofi_…` beside a session token and enforces the scope at that one
choke point (a `read` token cannot make a mutating request). Disabling or removing an account
revokes its tokens along with its sessions, and a password reset revokes both sets.

## Not implemented (deliberate)

- **2FA, magic link, OAuth sign-in and SSO.** No provider, no second factor, no SAML/OIDC.
- **Token expiry UI.** `expiresAt` is stored and enforced, and the row shows it, but the panel
  always mints a token without one — a date picker that nobody asked for.
- **Per-account permission overrides and per-account project access.** No field, and nothing
  would enforce them.
- **Invitation emails and invite links.** An invitation is a row with a status.
- **Organization description, projects and default role.** Not on the record.
- **Custom roles.** The stored role name is the `Role` union.
- **An IP column, and a per-integration request count.** Nothing records either.

## Tests

| Area | File |
| --- | --- |
| Tab contract (`?tab=`), the retired tabs, the `/roles` redirect | `apps/web/src/components/panels/users/usersPanelHelpers.test.ts` |
| Rows, KPIs, filters, sort, access checks, invite parsing, bulk plan | `.../users/usersHelpers.test.ts` |
| Claim tables pinned (risky capabilities, audit families, labels) | `.../users/usersCatalog.test.ts` |
| Draft ↔ payload, membership plan, slug derivation | `.../users/usersEditorHelpers.test.ts` |
| Audit families, counts and filtering | `.../users/auditHelpers.test.ts` |
| Matrix derivations | `.../users/rolesHelpers.test.ts` |
| Panel wiring over MSW: tabs, accounts, organizations, `?tab=roles`, axe | `.../users/UsersPanel.test.tsx` |
| Policy defaults, limits, validation, change summary | `packages/shared/src/securityPolicy.test.ts` |
| Password rules with and without a policy | `packages/shared/src/authPolicy.test.ts` |
| The write guards (pure) | `apps/server/src/routes/api/userWriteGuards.test.ts` |
| The users route: invite stamping, validator, guards, sessions | `apps/server/src/routes/api/users.test.ts` |
| The policy route: defaults, refusals, audit row, coercion | `apps/server/src/routes/api/security.test.ts` |
| Policy enforcement end to end: passwords, domains, TTL, lock-out, invites, audit | `apps/server/src/integration/authPolicy.integration.test.ts` |
| Auth integration (register/login/enforcement), status shape | `apps/server/src/integration/auth.integration.test.ts` |

```sh
npm test -w @lofiaistudio/web -- src/components/panels/users
npm test -w @lofiaistudio/shared -- src/securityPolicy.test.ts src/authPolicy.test.ts
npm test -w @lofiaistudio/server -- src/routes/api/users.test.ts src/routes/api/security.test.ts src/routes/api/userWriteGuards.test.ts
npm test -w @lofiaistudio/server -- src/integration/authPolicy.integration.test.ts
```



