# Mobile store release

The Android app is the first store target. iOS is generated and built in macOS CI
(`.github/workflows/ios.yml`); TestFlight and App Store upload are credential-gated steps.

## One-time signing setup

Generate the release keystore **outside the repository** and back it up. Losing it means the
app can never be updated on Play under the same listing.

```sh
keytool -genkeypair -v \
  -keystore lofiaistudio-release.jks \
  -alias lofiaistudio \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -storetype PKCS12
```

`*.jks`, `*.keystore` and `keystore.properties` are ignored by Git. Never add the keystore or a
password to the repo, an issue or a screenshot.

For the release workflow, add these repository secrets:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `openssl base64 -A -in lofiaistudio-release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `lofiaistudio` |
| `ANDROID_KEY_PASSWORD` | the key password |

## Before every upload

1. **Bump the store version.** `npm run mobile:version -- 0.2.1 2` — `versionCode` must be
   strictly greater than the last upload; `versionName` is what users see.
2. **Regenerate assets** if the mark or splash changed: `npm run mobile:assets` (Android) and,
   on macOS with the iOS project, `npm run mobile:assets:ios`.
3. **Build the signed bundle** locally or via the workflow:
   ```sh
   export LOFIAISTUDIO_ANDROID_KEYSTORE=/absolute/path/lofiaistudio-release.jks
   export LOFIAISTUDIO_ANDROID_KEYSTORE_PASSWORD=…
   export LOFIAISTUDIO_ANDROID_KEY_ALIAS=lofiaistudio
   export LOFIAISTUDIO_ANDROID_KEY_PASSWORD=…
   npm run mobile:bundle:android
   ```
   The AAB is `apps/mobile/android/app/build/outputs/bundle/release/app-release.aab`; the script
   refuses to run without the four variables, and the workflow verifies the signature.
4. **Update the listing's “What's new”** and capture screenshots if the UI changed.
5. **Upload** the AAB to the Play Console (internal testing → closed → production).
6. **iOS:** run the iOS build workflow; once Apple credentials/App Store Connect are configured,
   add the TestFlight upload step. The privacy policy and metadata are the same.

## Store forms

- **Privacy policy** — host `privacy-policy.md` at `https://lofiaistudio.com/privacy` (or your
  own URL) and use that URL in both consoles.
- **Data Safety** — `data-safety.md` has the answers, including the honest note that a LAN link
  may be plain HTTP.
- **Content rating** — the app itself has no feed or ads; it displays AI-generated content the
  user creates in their own Studio. Complete the questionnaire accordingly.
- **Screenshots** — `screenshots/README.md` lists the required sizes and what to capture.

## Checklist

- [ ] `versionCode` increased and `versionName` updated
- [ ] Icons/splash regenerated, if changed
- [ ] Signed AAB built with the real keystore and signature verified
- [ ] Play listing copy and “What's new” updated
- [ ] Privacy policy hosted and reachable
- [ ] Data Safety and content rating submitted
- [ ] Screenshots captured (no tokens or personal data visible)
- [ ] Internal testing track installed on a real phone against a real Studio
- [ ] iOS CI green; TestFlight when Apple credentials exist
