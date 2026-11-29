import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_ID } from './capacitorConfig';

/**
 * The generated Android project is committed, so it is part of the app's source of truth.
 *
 * These assertions are deliberately about the **files on disk**, not about a Capacitor
 * object: they catch the case where a later `cap sync` or a hand edit drops the LAN
 * transport or the microphone, which no TypeScript check would see.
 */
const read = (relative: string): string => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('the generated Android project', () => {
  const manifest = read('../android/app/src/main/AndroidManifest.xml');
  const gradle = read('../android/app/build.gradle');
  const pkg = JSON.parse(read('../package.json')) as { version: string };

  it('uses the app id from the one config table', () => {
    expect(gradle).toContain(`namespace = "${APP_ID}"`);
    expect(gradle).toContain(`applicationId "${APP_ID}"`);
  });

  it('stamps the workspace version into the APK', () => {
    expect(gradle).toContain(`versionName "${pkg.version}"`);
  });

  it('allows the plain-HTTP LAN transport', () => {
    expect(manifest).toContain('android.permission.INTERNET');
    expect(manifest).toContain('android:usesCleartextTraffic="true"');
  });

  it('declares the audio permissions the WebChromeClient requests', () => {
    // Capacitor's BridgeWebChromeClient launches the runtime request for both strings when
    // the WebView asks for audio capture; an undeclared normal permission would make that
    // request fail even after the user grants the dangerous one.
    expect(manifest).toContain('android.permission.RECORD_AUDIO');
    expect(manifest).toContain('android.permission.MODIFY_AUDIO_SETTINGS');
  });

  it('has a MainActivity at the app id path', () => {
    const activity = `../android/app/src/main/java/${APP_ID.replaceAll('.', '/')}/MainActivity.java`;

    expect(existsSync(fileURLToPath(new URL(activity, import.meta.url)))).toBe(true);
  });
});
