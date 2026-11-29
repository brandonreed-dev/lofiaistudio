import { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';
import { applyShellInitialHash, bootstrapMobileShell } from './bootstrap';
import { MobileShell } from './MobileShell';
import { installNativeLifecycle } from '../../../mobile/src/lifecycle';
import { createSecureStorage } from '../../../mobile/src/secureStore';
import { createNativeDownloader } from '../../../mobile/src/downloads';
import { registerDownloadHandler } from '@/lib/services/downloadFile';
import '@/index.css';
import '@xyflow/react/dist/style.css';

/**
 * The Capacitor entry point.
 *
 * It is a **second entry**, not a second app: `MobileShell` renders the same `StudioApp`
 * the web entry does, with a hash router and a connect gate in front. The only things this
 * entry does differently are the ones a bundled WebView requires:
 *
 * - `bootstrapMobileShell` installs the fetch interceptor, restores the Keychain-backed
 *   token into the synchronous mirror, and marks the shell;
 * - the download seam is handed its native implementation before the first render (the web
 *   package only owns the seam, not the Capacitor imports);
 * - the starting hash is chosen before the router is created (no credential → `/login`);
 * - Android's back gesture is wired to the shell's history (the native module lives in
 *   `apps/mobile`, so Capacitor imports stay out of the web package);
 * - the PWA service worker is deliberately not registered (the assets are already local).
 */
async function start(): Promise<void> {
  await bootstrapMobileShell({ secureStore: createSecureStorage() });
  registerDownloadHandler(createNativeDownloader());
  applyShellInitialHash();

  const root = document.getElementById('root');
  if (!root) return;

  ReactDOM.createRoot(root).render(
    <StrictMode>
      <MobileShell />
    </StrictMode>,
  );

  void installNativeLifecycle({ historyBack: () => window.history.back() }).catch(() => undefined);
}

void start();
