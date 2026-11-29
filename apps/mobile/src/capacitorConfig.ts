import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The native shell's identity and WebView configuration.
 *
 * Kept as data (and out of `capacitor.config.ts`) so it can be unit-tested: a silent change
 * to `appId`, `webDir` or a WebView scheme is not something a build error would catch, and
 * the two schemes are exactly the origins the server's `mobileOrigins` list allows.
 *
 * Two rules are load-bearing:
 * - **No `server.url`.** The app ships its own assets; the Studio is chosen on the connect
 *   screen. Pointing the config at a remote URL would make the app a browser wrapper.
 * - **Android mixed content + the https shell.** The WebView's origin is
 *   `https://localhost`, while the Studio on a LAN is plain `http://`; without
 *   `allowMixedContent` the shell could not load a single image or socket from it. That is
 *   the same trade `docs/context/mobile.md` documents for LAN mode.
 */
export const APP_ID = 'com.lofiaistudio.app';
export const APP_NAME = 'LoFi Studio';
export const WEB_DIR = 'www';

export const capacitorConfig: CapacitorConfig = {
  appId: APP_ID,
  appName: APP_NAME,
  webDir: WEB_DIR,
  server: {
    // Capacitor's defaults, stated so a future edit cannot silently attach to a running
    // desktop app (VectorCraft has that failure mode; the Studio does not want it).
    androidScheme: 'https',
    iosScheme: 'capacitor',
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#0a0b10',
  },
  ios: {
    // The app's own CSS owns the safe-area insets (`Layout.tsx`, `100dvh`), so the WebView
    // must not add a second inset on top.
    contentInset: 'never',
    backgroundColor: '#0a0b10',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      launchAutoHide: true,
      showSpinner: false,
      backgroundColor: '#0a0b10',
    },
    StatusBar: {
      // Light text on the dark default; a theme-aware switch can follow in the lifecycle work.
      style: 'LIGHT',
      backgroundColor: '#0a0b10',
      overlaysWebView: false,
    },
    Keyboard: {
      resize: 'body',
      style: 'DARK',
    },
  },
};
