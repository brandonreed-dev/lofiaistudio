# App Store metadata — LoFi Studio

- **Name:** LoFi Studio
- **Subtitle:** Your local AI Studio, on your phone
- **Bundle id:** `com.lofiaistudio.app`
- **Category:** Productivity
- **Support URL:** https://github.com/brandonreed-dev/lofiaistudio/issues
- **Privacy policy URL:** https://lofiaistudio.com/privacy (host `privacy-policy.md`)
- **Price:** Free; no ads; no in-app purchases

## Description

LoFi Studio is the phone client for your own LoFi AI Studio on your computer.

Your models, files and conversations stay on your computer. The phone connects over your own
network to the Studio you already run, so you can check a render, send a chat turn, review tasks
or listen to a generated track from anywhere on the network.

Chat with local models and agent groups, review images, video, audio and 3D, browse projects and
storage, download through the share sheet, and use voice input with the microphone permission
prompted only when you record.

The app is a client, not a second AI stack: it does not run models on the phone and does not send
your data to the developer. You need a running LoFi AI Studio with LAN access enabled and an
account on that Studio.

## Keywords

local AI, self-hosted, LLM, image generation, audio, video, 3D, studio, LAN, privacy

## Age rating

Complete the questionnaire. The app has no feed, ads or social features, but it displays
AI-generated and user-created content from the user's Studio; choose the rating your review
supports (typically 12+ or 17+ for unrestricted AI-generated content).

## TestFlight / App Store

The iOS project is generated and built by `.github/workflows/ios.yml` on a macOS runner with
signing disabled. Upload needs:

1. An Apple Developer account and an App Store Connect app record with bundle id
   `com.lofiaistudio.app`.
2. An Apple Distribution certificate and a provisioning profile (or automatic signing in Xcode).
3. An App Store Connect API key stored as repository secrets.
4. A macOS archive step (`xcodebuild archive` + `-exportArchive` or `xcrun altool`/`notarytool`)
   added to the workflow when those secrets exist.

The `Info.plist` purpose strings and the ATS exceptions (`NSAllowsLocalNetworking` plus
`NSAllowsArbitraryLoads` for a raw LAN IP and native downloads) are applied by the workflow; if the
iOS project is committed from a Mac, keep them there too. The arbitrary-loads key is the iOS
counterpart of Android's `usesCleartextTraffic`; prefer HTTPS through a tailnet and be ready to
explain the exception in App Review.
