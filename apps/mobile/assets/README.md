# Mobile brand sources

`logo.svg` is the Studio mark used by the PWA icon (`apps/web/public/icons/icon.svg`), copied here so
the native store assets are generated from the same drawing.

```sh
npm run mobile:assets       # Android: 74 icon/splash resources into apps/mobile/android/.../res
npm run mobile:assets:ios   # iOS: run on macOS with apps/mobile/ios present (the CI workflow does)
```

`@capacitor/assets` Easy Mode uses the Studio background `#0a0b10` and a 0.25 splash scale. The
generated files in `android/app/src/main/res` are committed; edit the SVG and regenerate rather than
editing the PNGs. The script also reformats `AndroidManifest.xml`; keep the manifest's permissions
and `usesCleartextTraffic` when reviewing that diff.
