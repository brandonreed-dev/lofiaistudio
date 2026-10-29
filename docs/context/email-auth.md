# Email Accounts: Authentication & Provider Support

How the Inbox panel authenticates against mail providers, what each provider
requires, and how Modern Auth is wired.

## Provider support matrix

| Provider id | Preset              | Sign-in methods offered                      | Notes |
| ----------- | ------------------- | -------------------------------------------- | ----- |
| `outlook`   | Outlook / M365      | **OAuth2 only** — *Sign in with Microsoft*   | Basic auth for IMAP/SMTP was retired by Microsoft. A mailbox password or app password is refused with `AUTHENTICATE failed. Provided authentication mechanism is not supported.` |
| `gmail`     | Gmail / Workspace   | App password **or** *Sign in with Google*    | Google rejects the account password; an app password works and stays the **default** (no Google Cloud project needed). The device flow is offered second and needs a client id *and* client secret, because Google's TV / limited-input client is confidential. |
| `yahoo`     | Yahoo Mail          | App password only                            | Generate one under Account Security. |
| `icloud` / `apple-mail` | iCloud / Apple Mail | App-password only           | Apple has no IMAP OAuth for third-party apps. |
| `email`     | Generic IMAP/SMTP   | Password only — **never OAuth**              | Classic IMAP/SMTP setup. Supports `ssl` (993), `starttls` (143/587) and `none`. `none` trades security for very old servers. |

The list lives in `packages/shared/src/emailProviders.ts` (`EMAIL_PROVIDERS`,
`EMAIL_AUTH_GUIDANCE`, `emailSignInOptions`) and is imported by both the server
and the web UI, so the account modal and the server-side validation can never
disagree.

### Sign-in method availability (single source of truth)

`emailSignInOptions(provider)` returns the sign-in methods a provider can
**actually** use, and the account modal renders straight from it:

- a method exists only when the provider supports it — `outlook` has OAuth2 and
  no password, `gmail`/`yahoo`/`icloud`/`apple-mail` have a password only, and
  classic IMAP (`email`) never offers OAuth;
- the **Sign-in method toggle is rendered only when a provider has more than one
  method**; with a single method the modal shows a read-only caption instead
  (*Sign-in method: Sign in with Microsoft — Microsoft retired password
  authentication*). That is what stops the previous bug where every provider
  showed a "*Sign in with Microsoft* or app password" toggle;
- switching quick setup re-derives the method, clears any in-flight OAuth
  session, and the saved `oauthProvider` is taken from the selected option — so
  an account can no longer be stored as `authMethod: 'oauth2'` without a provider
  and a token to refresh from.

`EMAIL_OAUTH_DEVICE_CODE_SUPPORT` is the build flag for device-code sign-in, and both providers are
true. `EMAIL_OAUTH_REQUIRES_CLIENT_SECRET` says which of them is a **confidential** client:
`microsoft: false`, `google: true`. The server's `OAUTH_PROVIDERS` reads the same constants
(`apps/server/src/services/email/emailOAuth.ts`), so the modal asks for a client secret exactly when
the flow needs one, and the server refuses a Google sign-in without it — before the user is sent to a
code screen, not after.

The secret comes from the request, or from `GOOGLE_OAUTH_CLIENT_SECRET` when the deployment would
rather not paste it into a browser form. It is never stored on the account: it is a property of the
OAuth app, not of a mailbox.

### Server-side guardrail

`POST /api/inbox/accounts` (and `PUT /accounts/:id`) reconcile the auth fields
with that policy before saving: OAuth2 for a provider with no OAuth path is
downgraded to a password account and its orphaned token fields are dropped, and a
client-supplied `oauthProvider` that contradicts the provider is replaced by the
policy value. `validateEmailAccountConfig` also warns when `authMethod: 'oauth2'`
arrives without a completed sign-in.


## Microsoft (Modern Auth) sign-in

Outlook/M365 accounts use the **OAuth2 device authorization grant**, which is
the only flow a locally hosted app can complete (there is no redirect URI the
app can own).

1. `POST /api/inbox/oauth/microsoft/device/start` → `{ userCode, verificationUri, sessionId, intervalSeconds }`.
   The browser **never** receives tokens.
2. The user enters the code at `https://microsoft.com/devicelogin`.
3. `POST /api/inbox/oauth/microsoft/device/poll` with the `sessionId` reports
   `pending | slow_down | complete | expired | denied | error`. On `complete` the
   server has already stored the access + refresh tokens against the session and
   only reports the mailbox address.
4. `POST /api/inbox/accounts` (or `PUT /accounts/:id`) with `oauthSessionId`
   attaches the tokens, clears the password fields, and marks the account
   `authMethod: 'oauth2'`. The session is then spent (`releaseSession`).

Tokens are refreshed proactively before every sync and send
(`EmailOAuthService.ensureFreshToken`, refresh margin 5 minutes). A rejected
refresh token marks the account `needs_auth` with an actionable message instead
of failing the sync silently.

### Registering the app (one-time, per user)

1. Entra ID → App registrations → New registration.
2. Supported account types: "Accounts in any organizational directory and
   personal Microsoft accounts" (matches the `common` tenant).
3. Authentication → enable **Allow public client flows** (device code).
4. API permissions → add the delegated scopes the service requests:
   - `offline_access`
   - `https://outlook.office.com/IMAP.AccessAsUser.All`
   - `https://outlook.office.com/SMTP.Send`
5. Paste the application (client) ID into the account modal.

The required scopes are declared in `OAUTH_PROVIDERS.microsoft.scopes`
(`apps/server/src/services/email/emailOAuth.ts`).

### Microsoft 365 tenant gotchas

- **SMTP AUTH is disabled by default** for many tenants. Sending fails with
  `535 5.7.139 ... SmtpClientAuthentication is disabled`; the connection test
  reports that separately from IMAP auth so the message points at the mailbox
  policy (`Set-CASMailbox -SmtpClientAuthenticationDisabled $false`).
- A refresh token is a long-lived secret: it is held server-side and is not
  returned by `GET /api/inbox/accounts` (see the redaction work planned in the
  sprint's Phase 3).

## Connection diagnostics

`POST /api/inbox/accounts/test` returns one result per protocol plus a hint:

```json
{
  "success": false,
  "imap": { "success": false, "error": "AUTHENTICATE failed. Provided authentication mechanism is not supported." },
  "smtp": { "success": false, "error": "535 5.7.139 ..." },
  "hint": "Microsoft retired basic authentication for IMAP and SMTP. ...",
  "warnings": ["An SMTP password is required to send mail, or connect with OAuth."]
}
```

`normalizeEmailError` classifies raw failures into stable codes
(`modern-auth-required`, `imap-login-disabled`, `mailbox-imap-disabled`,
`invalid-credentials`, `smtp-auth-disabled`, `host-not-found`, `unreachable`,
`timeout`, `tls-certificate`, `unknown`) with provider-specific advice, and
`validateEmailAccountConfig` reports configuration problems before any
connection is attempted.

The IMAP diagnostics also carry the **capability list the server advertised**
(`capabilities`, `serverSupportsXoauth2`, `logindisabledAdvertised`) — the fact
that settles "which authentication is even possible here" in one run:

```
XOAUTH2 · outlook.office365.com:993 (TLS)
server advertised: AUTH=XOAUTH2 · LOGINDISABLED
```

## Mailbox folders, flags and actions

A sync pass visits the inbox first and then the special folders as the server
names them (Exchange "Sent Items"/"Deleted Items", Gmail "[Gmail]/Sent Mail").
Which mailbox means what comes from the server's SPECIAL-USE attributes
(RFC 6154) when it advertises them and falls back to name matching otherwise
(`apps/server/src/services/email/imapFolders.ts`), so a localized server still
lands in the right tab.

Two rules keep the stored data honest:

- **`starred` is a flag, not a folder.** Outlook has no Starred mailbox at all,
  so the Starred tab asks the server for `starred=true` and the sync writes
  IMAP `\Flagged` into the message's `starred`/`flagged` fields.
- **Mirrors are skipped.** `\All` ("[Gmail]/All Mail") holds a copy of every
  message in every other mailbox, so syncing it would store the whole account
  twice. Messages are matched by `Message-ID` (falling back to mailbox + UID,
  because a UID is only unique inside one mailbox), and a duplicate found under a
  different folder only adopts that folder when the same pass did *not* see it
  where it lives — which is how a message filed into Archive moves, while one
  that is legitimately in two mailboxes stays where it was.

Actions write back to the mailbox (`apps/server/src/services/email/imapActions.ts`).
Marking read (`\Seen`), starring (`\Flagged`) and moving (`MOVE`, or
copy-then-delete when the server has no MOVE extension) all address the exact
`providerFolder` + `providerUid` the sync stored, with a freshly refreshed
token. The local copy is updated first and kept: a mailbox that refuses the
change returns `{ applied: false, warning }` and the UI reports the reason
instead of letting the next sync silently revert the click.

Attachment bytes are never cached — `GET /api/inbox/messages/:id/attachments/:i`
re-fetches the message over IMAP, parses it and streams the one file, so the
local database does not grow with every PDF anybody sends.

"Scheduled" mail is a queue with a sender: `POST /api/inbox/schedule` stores it,
`PUT /api/inbox/scheduled/:id` changes the time or the wording while it is still
pending, `DELETE` cancels it, and `startEmailScheduler()` (30s tick, unref'd)
actually sends what is due — including anything that came due while the server
was off.

## Live updates (IMAP IDLE)

New mail no longer waits for the next poll. Each account gets **one long-lived
IMAP connection** (`apps/server/src/services/email/imapWatcher.ts`):

1. The connection is opened with a freshly refreshed token, then `INBOX` is
   selected. imapflow enters **IMAP IDLE** by itself once the connection goes
   quiet (`autoIdleDelay`, 5 s) and emits `exists` whenever the message count
   changes.
2. A `count > prevCount` event schedules a sync **debounced by 15 s** — a mailbox
   receiving a burst of mail produces one sync, not one per message. Deletions are
   ignored (they need no fetch; flag/state changes still arrive with the poll).
3. Only one sync runs per account at a time: an event that arrives mid-sync is
   queued and runs when the current sync finishes.
4. The **poll stays as the fallback** (`syncIntervalMinutes`, `startPeriodicSync`),
   so a server without IDLE, a flaky network or a closed laptop still syncs on
   schedule. Both paths skip nothing — they just cannot overlap per account.

Reconnection is deliberately boring: every attempt builds a fresh client and asks
for a fresh token, failures back off exponentially (5 s → 10 s → … capped at
10 min, ±20% jitter), and a successful connect resets the counter. An account
whose refresh token is rejected (`needs_auth`) **stops instead of retrying** —
signing in again restarts the watch through the save route.

Lifecycle: watches start for every sync-enabled mailbox when the server boots,
restart on save/update (`POST`/`PUT /api/inbox/accounts`), stop on delete
(`DELETE /api/inbox/accounts/:id`) and on shutdown (`SIGTERM`/`SIGINT`, which also
clears the poll timers — an IDLE socket otherwise keeps the event loop alive).
All background timers are `unref()`ed so tests and CLI runs exit cleanly.

`GET /api/inbox/watchers` reports the phase per account (`connecting`,
`watching`, `retrying`, `stopped` with `attempts`, `lastError`, `watchingSince`,
`lastMailAt`, `nextRetryAt`), and the account rail shows a small **Live** badge
while a watch is connected and **Reconnecting** while it is retrying.

## Outlook: three failures that look alike and are not

| Server/client answer | Code | What it means |
| -------------------- | ---- | ------------- |
| `AUTHENTICATE failed. Provided authentication mechanism is not supported.` | `modern-auth-required` | Basic auth is retired for this mailbox — connect with **Sign in with Microsoft**. |
| `Logging in is disabled on this server` | `imap-login-disabled` | The server advertises `LOGINDISABLED`, i.e. it refuses the plaintext `LOGIN` command. A *password* account is a dead end; use the OAuth sign-in. |
| `User is authenticated but not connected.` | `mailbox-imap-disabled` | The token was **accepted**, then the mailbox refused IMAP. Not a credential problem — see below. |

### `Logging in is disabled on this server` (why the client mattered)

This text was produced by **our own client**, not by Microsoft. `node-imap@0.9`
stopped whenever the server advertised `LOGINDISABLED`, *before* looking for a
SASL mechanism — so `AUTHENTICATE XOAUTH2` was never sent and every Outlook
OAuth account failed even with a perfect token. Microsoft's IMAP service
advertises the plaintext-login block *and* SASL OAuth (observed live against
`outlook.office365.com:993`):

```
IMAP4 IMAP4rev1 AUTH=XOAUTH2 LOGINDISABLED SASL-IR UIDPLUS MOVE ID UNSELECT CHILDREN IDLE NAMESPACE LITERAL+
```

The IMAP client is now **imapflow**, which implements RFC 2595/3501 correctly
(`LOGINDISABLED` only forbids the `LOGIN` command) and sends SASL XOAUTH2
whenever `AUTH=XOAUTH2` is advertised. The account's bearer token is passed as
`auth.accessToken` (`apps/server/src/services/email/imapClient.ts`), and no
password is ever attached to an OAuth account.

### `User is authenticated but not connected.` (the mailbox, not the token)

Exchange signs the session in and then refuses the mailbox. Work through:

1. **IMAP is off for the mailbox.** Microsoft 365: mailbox features / *Manage
   email apps* for the user, or `Set-CASMailbox -Identity <mbx> -ImapEnabled $true`
   (tenant-wide: `Set-OrganizationConfig -ImapEnabled $true`). Outlook.com:
   *Settings → Mail → Sync email → "Let devices and apps use IMAP/POP"*.
2. **Consent.** `IMAP.AccessAsUser.All` must be **Delegated** on **Office 365
   Exchange Online** and granted for the whole tenant (admin consent), not just
   the admin's own account.
3. **Conditional access / authentication policies** that block IMAP or legacy
   clients for the mailbox or the tenant.
4. **Mailbox/licence state** — a mailbox with no licence (or a shared mailbox the
   app-only flow was not granted) can authenticate yet never open IMAP.
5. If all of the above are correct and it **still** refuses, this matches an open
   report about **consumer Outlook.com accounts** with correct scopes
   (`learn.microsoft.com/.../answers/questions/5673167`). Nothing client-side can
   work around a server-side regression like that; the escape hatch is a
   Microsoft 365 mailbox, or reading Outlook mail through **Microsoft Graph**
   instead of IMAP (which also removes the SMTP AUTH requirement below).

### SMTP AUTH is a tenant/mailbox policy (never a client bug)

`535 5.7.139 ... SmtpClientAuthentication is disabled for the Mailbox` means the
sign-in succeeded and **sending** is blocked. The account owner or an admin has
to enable it; the app has no way to change it:

- Microsoft 365 admin center → *Users → Active users → <user> → Mail → Manage
  email apps* → tick **Authenticated SMTP**;
- or `Set-CASMailbox -Identity <mbx> -SmtpClientAuthenticationDisabled $false`
  (tenant-wide: `Set-TransportConfig -SmtpClientAuthenticationDisabled $false`);
- Entra **security defaults** disable SMTP AUTH on their own, and an
  authentication policy that blocks basic auth for SMTP keeps SMTP AUTH off even
  with the mailbox toggle on.

The connection test reports this on its own line (`smtpHint`) so it is never
hidden behind the IMAP message when both legs fail.


## Troubleshooting: signed in, but IMAP says `AUTHENTICATE failed`

A successful device-code sign-in does **not** guarantee the token is usable for
mail. The connection test now decodes the token and reports the cause, in this
order:

1. **`token audience: https://graph.microsoft.com`** — the decisive case. The
   `IMAP.AccessAsUser.All` permission was added under **Microsoft Graph**, so the
   token is Graph-scoped and Exchange refuses it. Move it (and `SMTP.Send`) to the
   **Office 365 Exchange Online** API as **Delegated** permissions, click *Grant
   admin consent*, then sign in again. The app now blocks this at sign-in time
   rather than letting a broken account look healthy.
2. **`token audience: https://outlook.office.com` but still refused** — check, in
   order:
   - **IMAP is enabled on the mailbox.** For Outlook.com: *Settings → Mail →
     Forwarding and IMAP → "Let devices and apps use IMAP"*. This per-mailbox
     toggle is a very common cause for personal accounts.
   - **Account type / authority.** A registration limited to personal accounts
     needs the `consumers` account type in the modal; a registration that allows
     both needs *Multitenant + personal Microsoft accounts* and `common`.
   - **Username.** The SASL `user=` must be the full mailbox address (the primary
     address, not an alias).
   - **Microsoft 365 tenants:** SMTP AUTH is often disabled per mailbox
     (`535 5.7.139 ... SmtpClientAuthentication is disabled`); an admin can enable
     it with `Set-CASMailbox -SmtpClientAuthenticationDisabled $false`.
3. **No `AUTH=XOAUTH2` in the capability list** — the diagnostics print what the
   server advertised. Microsoft's IMAP service normally advertises
   `AUTH=PLAIN AUTH=XOAUTH2 SASL-IR … LOGINDISABLED`; if a tenant hides
   `AUTH=XOAUTH2` entirely, no SASL OAuth is possible over IMAP and the account
   needs Graph (or a mailbox policy change), not a different client setting.

The account row shows the analysed error, and the modal's *Test connection*
result shows a diagnostics block (`XOAUTH2 · host:port (TLS)`, the advertised
capabilities, token audience, token scopes, and the server's own wording) so a
failure can be diagnosed without guessing.

### Automatic recovery

On a credential refusal the sync path refreshes the token once and retries
(`attempts: 2`). The refresh is **also** forced when the stored token is
time-valid but unusable (wrong audience/scope), so fixing the app registration
and syncing again is enough — no need to sign in a second time.

If the refresh itself is rejected (`invalid_grant`), the account is marked
`needs_auth` with "The saved sign-in is no longer valid. Connect the account
again with "Sign in with Microsoft".".

## In the account modal

The modal derives its sign-in controls from `emailSignInOptions(provider)` (see
*Sign-in method availability* above), which is why picking a quick setup can no
longer produce a flow the provider will refuse:

- **Outlook** — no toggle: the form shows *Sign-in method: Sign in with
  Microsoft* and only the device-code section, because Microsoft retired
  password authentication. No password field is rendered at all.
- **Gmail / Yahoo / iCloud / Apple Mail** — no toggle: only the password field
  (labelled *App password*), because those providers have no OAuth path in this
  build. The app-password register link points at the provider's own help page.
- **Classic IMAP (no quick setup, or the *Custom IMAP* chip)** — only the
  password field; there is no OAuth section anywhere on the form.

A toggle appears **only** for a provider with more than one available method
(e.g. once Google's device-code sign-in is enabled), and switching quick setup
clears any half-finished sign-in so the previous provider's session cannot leak.

While the selected method is not yet usable, the footer states why *Test
connection* / *Save account* are disabled (`Sign in with Microsoft to enable
testing and saving.`, `Enter the mailbox address.`, …) instead of leaving the
buttons silently inert.

The mailbox address is filled from the sign-in itself. The scope list requests
`openid profile email` so Microsoft returns an `id_token`, and the address falls
back to the access token's own `upn` / `preferred_username` claims — a missing
`id_token` therefore no longer leaves the modal "signed in" with an empty address
(which blocked testing and saving).

## Tests

| Area | File |
| ---- | ---- |
| Provider sign-in policy (`emailSignInOptions`) | `packages/shared/src/emailProviders.test.ts` |
| IMAP client options + capability reporting | `apps/server/src/services/email/imapClient.test.ts` |
| Live watch: debounce, overlap, backoff, teardown | `apps/server/src/services/email/imapWatcher.test.ts` |
| Folder mapping, SPECIAL-USE roles, sync planner | `apps/server/src/services/email/imapFolders.test.ts` |
| Connection builders + error mapping | `apps/server/src/services/email/emailAuth.test.ts` |
| OAuth device-code service | `apps/server/src/services/email/emailOAuth.test.ts` |
| Inbox routes with a fake mailbox (sync, flags, move, attachments, scheduled) | `apps/server/src/integration/inbox.integration.test.ts` |
| Panel wiring, sidebar (folders + smart views + accounts), list tabs, summary card, reply box | `apps/web/src/components/panels/inbox/InboxPanel.test.tsx` |
| Add/edit/repair account modal | `apps/web/src/components/panels/inbox/EmailAccountModal.test.tsx` |
| Attachment download URL + error handling | `apps/web/src/lib/emailAttachments.test.ts` |
| Panel + helpers | `apps/web/src/components/panels/inbox/{inboxHelpers,InboxPanel,EmailAccountModal}.test.tsx` |

Run everything with `npm test`, or one workspace / one file directly (always from
that workspace's directory):

```sh
npm test -w @lofiaistudio/web -- src/components/panels/inbox
npm test -w @lofiaistudio/server -- src/integration/inbox.integration.test.ts
```

The workspace scripts go through `scripts/vitest.mjs`, which normalises the
Windows drive-letter casing of the working directory and of the vitest entry
point (npm/`cmd.exe` hand over `c:\…`, which makes vitest's module URLs disagree
with its workers and every file fail with *"Vitest failed to find the runner"*).

`vi.stubGlobal('fetch', ...)` drives the OAuth tests, so the suite never talks to
Microsoft.
