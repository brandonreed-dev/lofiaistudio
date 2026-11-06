# Conventions — decisions for v0.2.0

Authoritative list. `docs/context/panel-refactor-pattern.md` and `docs/context/testing.md`
point here. Where this file and an older document disagree, this one wins and the older one is
corrected in the same change.

Each decision states the rule, then why — because "it was already like that" is not a reason.

## 1. Runtime & engine

**Node 22.13+, 24 LTS recommended; `.nvmrc` pins 24; CI tests 22 and 24.**

The store is `node:sqlite` (`DatabaseSync`) through `drizzle-orm/node-sqlite`. Before 22.13 the
module needs `--experimental-sqlite`; before 22.5 it does not exist. Declaring a lower floor
produces a crash at import time, not a helpful error. `engines` is the contract; CI is what
proves it.

- Do not add a dependency that needs a newer engine without updating `engines`, `.nvmrc`, the
  CI matrix and this file.
- `npm ci` must stay able to install on both versions.

## 2. Layering

```
route → service → adapter / repository
```

- A route validates (zod), calls a service, and answers with `respond`/`fail`. It never touches
  `dbOperations` or an adapter directly when a service exists.
- A service never imports Express types.
- An adapter speaks one protocol and knows nothing about HTTP routes or UI concepts.
- `responses.ts` is the one dispatch surface for generation requests; a modality that bypasses
  it is a behaviour difference, not an optimisation.

## 3. Validation

**zod at every boundary**: HTTP bodies (`packages/shared/src/schemas/*`), environment
(`config.ts`), and anything read back from the wire before it is trusted.

- A validator refuses what the UI could never render: a status outside the union, a
  non-boolean flag (`"false"` reads as *checked*), a cron that cannot parse, a minute outside
  the day.
- On update the **stored row is merged in first**, so a partial patch is judged against the
  record it would produce.
- An error names the field and the reason, not just "invalid".

## 4. Typing

`strict`, `noImplicitOverride`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.

- Wire data is zod-derived. Domain data is a shared type.
- `Partial<T>` cannot express "clear this key". Use `Patch<T>` + `applyPatch` from
  `packages/shared/src/defined.ts`.
- `defined(key, value)` keeps an absent key out of a patch; `applyPatch` deletes a key set to
  `undefined`. Use both only where you mean them — the two rules conflict, and that conflict
  has caused a real bug (`judgeAgentId` could not be cleared; `refactor_old/08` records it).
- No `as any` in production. Narrow with a type guard or a zod schema. The four remaining sites
  are listed in `04-issues.md` (I-16) and are this pass's to remove.

## 5. State

| Kind of state | Where |
| --- | --- |
| Server data (fetch, cache, invalidation) | TanStack Query (`lib/queries/*`) |
| Client/UI state (layout, filters, selection) | Zustand store (`stores/*`) |
| Ephemeral UI state (one component) | `useState` in that component |
| Cross-panel UI (drawer, toasts) | `orchestrationStore` / `orchestrationUi` |

- A store persists only what is worth restoring, and **re-validates what it reads**
  (`isWorkflowTab`). A stale value must fall back, not render nothing.
- Every kind of write has one surface (one hook or one store action), so error handling exists
  once rather than per component.
- Nothing fetches inline in a component; it goes through a service or a query hook.

## 6. I/O & errors

- Web: `api<T>()` only. It attaches the transport token, throws `ApiError`, and omits
  `Content-Type` for `FormData`.
- Server: `respond`/`fail` from `createApiRouteHelpers`; a failure carries the status that
  matches the cause (400 invalid, 403 forbidden, 404 unknown, 409 wrong state, 503 unavailable).
- An expected failure returns a result object (`{ success, error }`) — the email module's rule.
- **Never swallow**: an empty `catch` is a bug. Log with the component's logger, or rethrow. A
  background listener that must not fail its caller logs and returns (the `onAfterWrite`,
  `onOutputCreated`, `onAgentRunFinished` rule).

## 7. Security

- The server binds loopback. LAN mode is explicit (`LOFIAISTUDIO_LAN`), and it is documented as
  trading the boundary for the token alone.
- Every `/api` and `/ws` request carries the per-launch token; `/health` and `/api/files/**`
  are the documented exceptions.
- A secret is encrypted at rest, **never** returned (mask only), and **never sent when blank**
  (a blank field means "unchanged", not "erase").
- Outbound requests to user-supplied URLs go through the SSRF guard, redirects included.
- A test never contains a real credential, and an activity row never contains a password.

## 8. The feature-honesty rule

**A control is rendered only when it can act, and a figure only when it is measured.**

- No switch without a stored flag it writes.
- No percentage without a denominator.
- No `0` where the truth is "not measured" — show `—` with a caption.
- A count of links ("0 schedules") is a real zero and may render as `0`.
- A capability that is not implemented says so in one line, with the reason, and the panel's
  list agrees with `docs/context/<domain>.md`.
- A fixture is never rendered as if it were data. If a feature needs a registry, the tab waits.

This is the rule that removed the Skills marketplace, the cloud-spend card, the agent memory
chip, the licence-key field and — in this pass — the Workflows marketplace tab.

## 9. Coverage & tests

- Floors are **ratchets at the measured baseline**. Raise one in the change that earns it.
- Per-file pins beat a global average: a gain in one file cannot hide a regression in another.
- Assert behaviour: the request body, the refusal code, the recorded row. A test that asserts a
  mock was called has not tested the feature.
- Pin the clock when an assertion reads it; build timezone expectations from local day keys.
- Web fakes the wire with MSW; server uses `vi.stubGlobal('fetch', …)` with a real
  `ReadableStream` body. No duck-typed `Response` doubles.
- A component suite runs axe against `document.body` when anything portals.
- An unreachable arm is named in the suite and reflected in the pin — not excluded silently.

## 10. Naming & layout

- Components `PascalCase.tsx`; hooks `useThing.ts`; pure logic `<domain>Helpers.ts` with a
  colocated test; stores `useXxxStore` in `xxxStore.ts`.
- Server files are lowerCamel (`usageRecorder.ts`); routers are `routes/api/<resource>.ts` with
  one `createXxxRouter(deps)` export.
- A panel follows the folder shape in `docs/context/panel-refactor-pattern.md`.
- A rename never shares a diff with a feature.

## 10a. Ids

**One factory: `newId()` from `packages/shared/src/ids.ts`.** It returns a UUIDv7 — canonical
shape, monotonic inside a millisecond, so new rows sort by creation without a second column.

- Never `crypto.randomUUID()` (v4, unsortable) and never the `uuid` package (removed in this
  release; the dependency carried an advisory and its v4 output was no better than the
  built-in one).
- **Never sort by `id`.** Rows written before the v7 change hold v4 ids, so a mixed collection
  orders randomly by that column. Chronological order comes from the record's own timestamp
  (`createdAt`, `startedAt`, `at`).
- A test that needs a deterministic id stubs `crypto` with `{ randomUUID }`; `newId()` falls
  back to it when no CSPRNG is present, which is why those two suites still pass unchanged.

## 11. Documentation

- `docs/context/<domain>.md` describes what the code does **today**, including what it does not
  do and why. Its **Tests** table must stay true as suites land.
- `docs/refactor/` is this pass's plan and record; `docs/refactor_old/` is the completed v0.1
  pass and is historical.
- A comment explains *why* — especially where the code looks wrong but is not (the clamp that
  returns the default for `limit=0`; the L2 metric that sorts ascending).

