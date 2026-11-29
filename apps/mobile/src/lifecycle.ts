import { App } from '@capacitor/app';

/**
 * The native lifecycle the shell cannot get from the web platform.
 *
 * Android's back gesture must walk the shell's **hash history**, not fall through to the
 * activity underneath: at `#/agents` back should return to the previous screen, and at the
 * root it should minimize the app (not close the Studio and lose the session). The
 * `historyBack` callback is supplied by the web entry, which is the only place that knows
 * the `window`; this module stays DOM-free so it can be tested in Node.
 *
 * Status bar, splash and theme defaults are configuration (`src/capacitorConfig.ts`), and
 * resume-time reconnection belongs with the Phase 4 connection banner.
 */
export interface NativeLifecycleOptions {
  historyBack: () => void;
}

export async function installNativeLifecycle({ historyBack }: NativeLifecycleOptions): Promise<void> {
  await App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) {
      historyBack();
      return;
    }

    // The root is the connect screen or the dashboard; minimizing keeps the Studio session
    // warm and matches what Android users expect from back at the top of an app.
    void App.minimizeApp().catch(() => undefined);
  });
}
