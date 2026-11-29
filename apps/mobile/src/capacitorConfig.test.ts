import { describe, expect, it } from 'vitest';
import { APP_ID, APP_NAME, WEB_DIR, capacitorConfig } from './capacitorConfig';

/**
 * The shell's identity table.
 *
 * The two things that must never drift: the app id/name a store listing shows, and the
 * WebView schemes the server's origin allowlist accepts. `server.url` being absent is just
 * as important — it is the difference between a bundled app and a browser wrapper.
 */
describe('capacitorConfig', () => {
  it('keeps the app identity', () => {
    expect(capacitorConfig.appId).toBe(APP_ID);
    expect(capacitorConfig.appName).toBe(APP_NAME);
    expect(APP_ID).toBe('com.lofiaistudio.app');
  });

  it('bundles its own assets rather than pointing at a server', () => {
    expect(capacitorConfig.webDir).toBe(WEB_DIR);
    expect(capacitorConfig.server?.url).toBeUndefined();
  });

  it('uses the two WebView schemes the server allows', () => {
    expect(capacitorConfig.server?.androidScheme).toBe('https');
    expect(capacitorConfig.server?.iosScheme).toBe('capacitor');
  });

  it('lets the https WebView load plain-HTTP LAN media and sockets', () => {
    expect(capacitorConfig.android?.allowMixedContent).toBe(true);
  });

  it('leaves the safe-area insets to the app CSS', () => {
    expect(capacitorConfig.ios?.contentInset).toBe('never');
  });

  it('configures the native chrome without hiding the splash forever', () => {
    expect(capacitorConfig.plugins?.SplashScreen).toMatchObject({
      launchAutoHide: true,
      showSpinner: false,
    });
    expect(capacitorConfig.plugins?.StatusBar?.style).toBe('LIGHT');
    expect(capacitorConfig.plugins?.Keyboard?.resize).toBe('body');
  });
});
