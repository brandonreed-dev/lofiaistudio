# Privacy policy — LoFi Studio

**Effective 28 November 2026.**

LoFi Studio is a phone client for a LoFi AI Studio that you run on your own computer. This
policy describes the app; it does not describe the Studio you connect to, which you or its
operator control.

## What the app does not do

- It does **not** include analytics, crash reporting, advertising or tracking SDKs.
- It does **not** send data to the developer. The developer does not operate a server for the
  app and receives no messages, files, prompts or usage data.
- It does **not** require an account with the developer. The account it uses is one you create
  on your own Studio.

## What the app stores on your device

- The **Studio address** you enter, in the app's private storage.
- The **device credential** (a paired `lofi_…` token or a session), in the platform
  Keychain/Keystore, with a synchronous app-private mirror used by the transport layer.
- Ordinary **UI preferences** (theme and layout choices) in the app.

There is no developer-side copy of any of this. **Disconnect** forgets the Studio and the
credential on the device; **Unpair** also revokes the paired token on the Studio. A Studio
operator can revoke a paired token at any time in Users → Sessions & tokens.

## What the app sends, and where

The app sends the requests you make — chat turns, prompts, uploaded files, task changes and
similar — **only to the Studio address you configured**. That Studio may be on your own computer,
another computer you trust, or a server its operator runs. If that Studio is configured to use a
third-party model or service, the Studio may forward a request under its operator's terms; the
app does not contact those providers directly.

A Studio on a trusted LAN may be reached over plain HTTP, which is not encrypted in transit.
Use HTTPS/WSS (for example through a tailnet) when the network is not trusted. This is the same
trade documented in the project's `docs/context/mobile.md`.

## Microphone and files

- The **microphone** is used only while you are recording a voice input, after Android/iOS
  shows its permission prompt. The recording is sent to the Studio you chose for the
  transcription or generation you requested; it is not sent to the developer.
- **Uploads** use the system file picker; the app requests no broad storage permission. The file
  goes to the Studio you chose.
- **Downloads** are written to the app's cache and handed to the system share sheet, so you
  choose whether and where to keep them.

## Children

The app is a client for a self-hosted creative tool and is not directed to children under 13.
The Studio operator is responsible for the content generated or stored there.

## Changes and contact

If this policy changes, the updated version will be published at the same URL with a new
effective date. Questions: open an issue at
https://github.com/brandonreed-dev/lofiaistudio/issues.
