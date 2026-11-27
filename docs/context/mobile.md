# Mobile

How a phone or tablet reaches a Studio running on a computer, what it can do, and what it
deliberately cannot.

## The split, first

The Studio's server needs `node:sqlite`, a writable filesystem, a bound port and three native
modules (`node-llama-cpp`, `onnxruntime-node`, `@napi-rs/keyring`). None of that exists on iOS or
Android, so **the phone is a client**. It opens the Studio's own web app from the server's origin
and drives it over the LAN; every model, file and agent turn happens on the computer.

That sentence is why there is no "on-device mode" switch, and why the PWA's offline screen says the
*host* is unreachable rather than pretending to work.

## Reaching it

1. Start the Studio with `LOFIAISTUDIO_LAN=1`. It binds `0.0.0.0` and prints the addresses.
2. **Settings → Mobile access** lists `http://<lan-address>:<port>` for each interface, plus a
   sentence when pairing is impossible — LAN off, no LAN address, or no account yet. A disabled
   button that says nothing would be the one thing this panel never does.
3. **Pair a device** mints a personal API token labelled with the device name (revocable in
   **Users → Sessions & tokens**). It is shown once, and the card then lists it under **Paired
   devices** from `GET /api/mobile/devices` — so a refresh or a server restart no longer makes a
   paired device look as though it was never paired. Revoking is a real write
   (`DELETE /api/mobile/devices/:id`).
4. On the phone: open the address, sign in, and use **Add to Home Screen**.

There is no QR code yet — a QR encoder is a dependency this build has not taken on, and a
hand-rolled one would be security-adjacent code with no test behind it. The address and token are
copyable text, and the card says so.

## The credential, and why it is not the launch token

The launch token (`X-LoFi-Studio-Token`) is minted per launch and only ever exists on the machine
running the Studio — correct for a browser the launcher opens, impossible for a phone.

A paired device therefore presents a **session or a `lofi_` API token** instead, and
`services/transportSecurity.ts` accepts it at the transport gate through an injected check
(`acceptsDeviceCredential`) that `routes/api.ts` supplies. `resolveBearerCredential` is the one
resolver both the HTTP gate and the `/ws` upgrade use, so the two cannot disagree about what counts
as a credential. `requireAuth` still decides what it may do: `read` tokens cannot make mutating
calls — enforced across the whole API by `enforceApiTokenScope`, because the collection routes do
not mount `requireAuth` — and the socket gate refuses a `read` token outright, since a socket
carries chat turns.

**Signing in needs no launcher token.** `/api/auth/status`, `/api/auth/login` and the two
password-reset routes are token-exempt for exactly this reason (a sign-in screen behind the launcher
token would 401 the client it exists for). `/api/auth/register` is not: the owner account is created
on the machine.

What still protects the surface:

- the **Host/Origin allowlists** — relaxed in LAN mode by design, since the app is reached by an
  address the process cannot predict;
- the **token itself**, constant-time compared and hashed at rest;
- **revocation**, which takes effect on the next request (and on the next socket).

## Plain HTTP, stated

LAN mode is HTTP. The bearer token and every reply cross the network unencrypted, so the rule is:
**only pair on a network you control**, and for anything else put the Studio behind a private
overlay network (Tailscale, WireGuard) and use that address. The Settings card says this in the
blocker sentence rather than burying it here; a self-signed TLS story with pinning is a real
follow-up, not a checkbox.


## The shell (PWA)

- `public/manifest.webmanifest` — name, icons, `display: standalone`, theme colours for both
  schemes.
- `public/sw.js` — **network-first for navigations** (a new build is never hidden behind a stale
  shell), cache-first for hashed assets, and **no `/api` caching at all**: a cache is data at rest
  outside the Studio, which this build refuses. When the host cannot be reached, the worker answers
  with a page that says so.
- `lib/pwa.ts` registers it in production only (in dev it would sit between Vite's HMR socket and
  the page).
- `index.html` carries `viewport-fit=cover`, `theme-color` for both schemes and the Apple standalone
  meta tags; `Layout.tsx` adds the safe-area insets and `100dvh`.

## What the UI does at phone widths

- **Navigation is a drawer.** Below 700 px the sidebar is off-canvas; the top-bar button opens it,
  the scrim closes it, navigation closes it, Escape closes it, and while closed it is `invisible`
  so its links leave the tab order. (Before this, the narrow layout translated the sidebar away and
  the only toggle flipped a desktop grid column — a phone had no navigation at all.)
- The breadcrumb trail, the `Ctrl K` chip, and the *Create* label are hidden rather than squeezed.
- Panels that need a pointer and a big viewport — Workflows/Projects graphs, Code, the model and
  runtime admin tables — are **not** reworked into phone layouts. They are reachable and legible,
  but the honest place to use them is the desktop; forcing them into 390 px would be a worse
  product than saying so.

## Not implemented

| Thing | Why |
| --- | --- |
| On-device inference | The stack cannot run on iOS/Android (see above) |
| Push notifications | Needs APNs/FCM credentials and a public relay; neither exists |
| Background sync / offline writes | A queue that replays writes would need conflict rules the API does not have |
| QR pairing | No dependency for it; text + copy ships instead |
| Capacitor / app-store builds | Next release: `apps/mobile`, keychain storage, cross-origin plumbing (`LOFIAISTUDIO_MOBILE_ORIGINS`, a CORS list, a runtime CSP) |
| Phone layouts for the graph and editor panels | A deliberate "use the desktop" rather than a cramped rework |

## Tests

| Rule | Where |
| --- | --- |
| The host answer explains itself (LAN off / no address / no account) | `routes/api/mobile.test.ts` |
| Pairing mints a revocable `lofi_` token, and never logs it | `routes/api/mobile.test.ts` |
| A device credential satisfies the transport gate, and only when the mount accepts it | `services/transportSecurity.test.ts` |
| A paired device opens a socket without the launch token; a `read` token is refused | `websocket/index.test.ts` |
| The drawer opens, closes and leaves the tab order when closed | `components/layout/Layout.test.tsx` |
| The card's copy is never empty and never prints the token | `panels/settings/mobileHelpers.test.ts` |
| The worker registers in production only | `lib/pwa.test.ts` |
| **The whole flow, over real HTTP and WebSocket** | `npm run test:mobile` — `scripts/mobile-smoke.mjs`, 17 checks, self-hosting |
